import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useFocusEffect } from "expo-router";
import { useCallback, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  getMemoryDecayDashboard,
  SAMPLE_FLASHCARDS,
  submitFlashcardRating,
  type Flashcard,
} from "../../config/flashcardService";
import { SAMPLE_COURSES } from "../../config/lessonService";
import { useAuth } from "../../context/AuthContext";
import { enqueueLearningEvent } from "../../services/offlineQueue";
import type { RevisionItem } from "../../types/domain";

const COMPLETED_CARDS_KEY_PREFIX = "learnmind_completed_flashcards_";

function revisionItemToCard(item: RevisionItem, idx: number): Flashcard {
  return {
    id: item.itemId,
    itemId: item.itemId,
    topicId: item.topicId,
    topicTitle: item.topicTitle,
    courseId: item.courseId,
    courseTitle: item.courseTitle,
    question: item.question,
    answer: item.answer,
    difficulty: item.difficulty,
    order: idx + 1,
    isAIGenerated: false,
    dueAt: item.dueAt,
    intervalDays: item.intervalDays,
    easeFactor: item.easeFactor,
    repetitionCount: item.repetitionCount,
    lastRating: item.lastRating,
  };
}

function getDifficultyColor(diff: string): string {
  const low = diff.toLowerCase();
  if (low.includes("easy") || low.includes("beginner")) return "#34D399";
  if (low.includes("hard") || low.includes("advanced")) return "#FBBF24";
  return "#60A5FA";
}

export default function FlashcardsScreen() {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const storageKey = `${COMPLETED_CARDS_KEY_PREFIX}${user.uid}`;

  const [courseFilter, setCourseFilter] = useState<string>("all");
  const [cards, setCards] = useState<Flashcard[]>(SAMPLE_FLASHCARDS);
  const [completedIds, setCompletedIds] = useState<string[]>([]);
  const [activeIndex, setActiveIndex] = useState(0);
  const [isFlipped, setIsFlipped] = useState(false);
  const [loading, setLoading] = useState(true);
  const [savingComplete, setSavingComplete] = useState(false);

  const flipAngle = useRef(new Animated.Value(0)).current;
  const isAnimating = useRef(false);
  const flipCountsRef = useRef<Record<string, number>>({});
  const cardShownAtRef = useRef<number>(Date.now());

  const loadFlashcards = useCallback(
    async (selectedCourse: string) => {
      setLoading(true);
      try {
        const courseParam = selectedCourse === "all" ? undefined : selectedCourse;
        const [res, savedRaw] = await Promise.all([
          getMemoryDecayDashboard(courseParam),
          AsyncStorage.getItem(storageKey),
        ]);
        const loadedCards =
          res.dashboard.items.length > 0
            ? res.dashboard.items.map(revisionItemToCard)
            : SAMPLE_FLASHCARDS;
        setCards(loadedCards);

        if (savedRaw) {
          try {
            const parsed = JSON.parse(savedRaw);
            if (Array.isArray(parsed)) {
              setCompletedIds(parsed.map(String));
            }
          } catch {
            // ignore corrupt cache
          }
        }
      } finally {
        setLoading(false);
      }
    },
    [storageKey]
  );

  useFocusEffect(
    useCallback(() => {
      void loadFlashcards(courseFilter);
    }, [courseFilter, loadFlashcards])
  );

  const filteredCards = useMemo(() => {
    if (courseFilter === "all") return cards;
    return cards.filter((c) => c.courseId === courseFilter);
  }, [cards, courseFilter]);

  const safeIndex =
    filteredCards.length > 0 ? Math.min(activeIndex, filteredCards.length - 1) : 0;
  const currentCard = filteredCards[safeIndex];

  function triggerCardFlip() {
    if (isAnimating.current) return;
    isAnimating.current = true;
    if (currentCard) {
      flipCountsRef.current[currentCard.itemId] =
        (flipCountsRef.current[currentCard.itemId] ?? 0) + 1;
    }
    flipAngle.setValue(0);

    Animated.timing(flipAngle, {
      toValue: 90,
      duration: 150,
      easing: Easing.in(Easing.ease),
      useNativeDriver: true,
    }).start(() => {
      setIsFlipped((prev) => !prev);
      flipAngle.setValue(-90);
      Animated.timing(flipAngle, {
        toValue: 0,
        duration: 170,
        easing: Easing.out(Easing.ease),
        useNativeDriver: true,
      }).start(() => {
        isAnimating.current = false;
      });
    });
  }

  function goPrev() {
    if (filteredCards.length === 0 || isAnimating.current) return;
    flipAngle.setValue(0);
    setIsFlipped(false);
    cardShownAtRef.current = Date.now();
    setActiveIndex((prev) => (prev - 1 + filteredCards.length) % filteredCards.length);
  }

  function goNext() {
    if (filteredCards.length === 0 || isAnimating.current) return;
    flipAngle.setValue(0);
    setIsFlipped(false);
    cardShownAtRef.current = Date.now();
    setActiveIndex((prev) => (prev + 1) % filteredCards.length);
  }

  async function handleMarkComplete() {
    if (!currentCard || savingComplete || completedIds.includes(currentCard.itemId)) {
      return;
    }

    const nextIds = [...completedIds, currentCard.itemId];
    setCompletedIds(nextIds);
    await AsyncStorage.setItem(storageKey, JSON.stringify(nextIds));

    setSavingComplete(true);
    try {
      const flips = flipCountsRef.current[currentCard.itemId] ?? 0;
      const elapsedMs = Math.max(500, Date.now() - cardShownAtRef.current);
      await Promise.all([
        submitFlashcardRating(currentCard.itemId, "Good"),
        enqueueLearningEvent({
          eventType: "flashcard_reviewed",
          courseId: currentCard.courseId,
          topicId: currentCard.topicId,
          responseTimeMs: elapsedMs,
          recallRating: "Good",
          metadata: { flipCount: flips },
        }),
      ]);
    } catch {
      // local completion still preserved
    } finally {
      setSavingComplete(false);
    }

    if (filteredCards.length > 1) {
      flipAngle.setValue(0);
      setIsFlipped(false);
      cardShownAtRef.current = Date.now();
      setActiveIndex((prev) => (prev + 1) % filteredCards.length);
    }
  }

  const isCurrentCompleted = currentCard
    ? completedIds.includes(currentCard.itemId)
    : false;

  const rotateY = flipAngle.interpolate({
    inputRange: [-90, 0, 90],
    outputRange: ["-90deg", "0deg", "90deg"],
  });

  return (
    <View
      style={[
        styles.screen,
        {
          paddingTop: Math.max(insets.top, 10),
          paddingBottom: 10,
        },
      ]}
    >
      {/* Minimal Top Bar: Title Left + Card Counter Right Top Only */}
      <View style={styles.topBar}>
        <Text style={styles.heading}>Flashcards</Text>
        <View style={styles.counterPill}>
          <Text style={styles.counterText}>
            {filteredCards.length > 0 ? `${safeIndex + 1} / ${filteredCards.length}` : "0 / 0"}
          </Text>
        </View>
      </View>

      {/* Compact Subject Filter Strip */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.filterRow}
        contentContainerStyle={{ gap: 6 }}
      >
        <Pressable
          style={[styles.filterChip, courseFilter === "all" && styles.filterChipActive]}
          onPress={() => {
            setCourseFilter("all");
            setActiveIndex(0);
            setIsFlipped(false);
            flipAngle.setValue(0);
          }}
        >
          <Text
            style={[
              styles.filterChipText,
              courseFilter === "all" && styles.filterChipTextActive,
            ]}
          >
            All
          </Text>
        </Pressable>
        {SAMPLE_COURSES.map((c) => {
          const active = courseFilter === c.courseId;
          return (
            <Pressable
              key={c.courseId}
              style={[styles.filterChip, active && styles.filterChipActive]}
              onPress={() => {
                setCourseFilter(c.courseId);
                setActiveIndex(0);
                setIsFlipped(false);
                flipAngle.setValue(0);
              }}
            >
              <Text
                style={[styles.filterChipText, active && styles.filterChipTextActive]}
              >
                {c.title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Full-Screen Card Body */}
      {loading ? (
        <View style={styles.centerBox}>
          <ActivityIndicator color="#172238" size="large" />
          <Text style={styles.loadingText}>Loading flashcards...</Text>
        </View>
      ) : !currentCard ? (
        <View style={styles.centerBox}>
          <Ionicons name="layers-outline" size={38} color="#94A3B8" />
          <Text style={styles.emptyTitle}>No flashcards in this subject</Text>
          <Text style={styles.emptySub}>
            Select All above to view available cards.
          </Text>
        </View>
      ) : (
        <View style={styles.mainBody}>
          <Animated.View
            style={[
              styles.cardAnimWrap,
              { transform: [{ perspective: 1000 }, { rotateY }] },
            ]}
          >
            <View style={styles.flashcard}>
              {/* Card Header */}
              <View style={styles.cardTopRow}>
                <View style={styles.topicTag}>
                  <Ionicons name="book-outline" size={12} color="#93C5FD" />
                  <Text style={styles.topicTagText} numberOfLines={1}>
                    {currentCard.courseTitle ?? currentCard.topicTitle ?? "Study Card"}
                  </Text>
                </View>
                <View style={styles.diffPill}>
                  <View
                    style={[
                      styles.diffDot,
                      { backgroundColor: getDifficultyColor(currentCard.difficulty) },
                    ]}
                  />
                  <Text style={styles.diffText}>{currentCard.difficulty}</Text>
                </View>
              </View>

              <View style={styles.cardDivider} />

              {/* Center Question / Answer Content */}
              <View style={styles.cardBody}>
                <View
                  style={[
                    styles.sideBadge,
                    isFlipped ? styles.sideBadgeAnswer : styles.sideBadgeQuestion,
                  ]}
                >
                  <Ionicons
                    name={isFlipped ? "bulb-outline" : "help-circle-outline"}
                    size={14}
                    color={isFlipped ? "#6EE7B7" : "#93C5FD"}
                  />
                  <Text
                    style={[
                      styles.sideBadgeText,
                      { color: isFlipped ? "#6EE7B7" : "#93C5FD" },
                    ]}
                  >
                    {isFlipped ? "ANSWER" : "QUESTION"}
                  </Text>
                </View>

                <Text style={styles.cardMainText}>
                  {isFlipped ? currentCard.answer : currentCard.question}
                </Text>
              </View>

              {/* Subtle Edge Navigation & Bottom Flip Hint */}
              <View style={styles.edgeIndicators} pointerEvents="none">
                <Ionicons name="chevron-back" size={20} color="rgba(255,255,255,0.28)" />
                <Ionicons name="chevron-forward" size={20} color="rgba(255,255,255,0.28)" />
              </View>

              <View style={styles.cardFooter}>
                <View style={styles.flipHintPill}>
                  <Ionicons name="sync-outline" size={14} color="rgba(255,255,255,0.9)" />
                  <Text style={styles.flipHintText}>
                    {isFlipped ? "Tap bottom for question" : "Tap bottom to flip"}
                  </Text>
                </View>
              </View>

              {/* Invisible Touch Zones: Left = Previous, Right = Next, Bottom = Flip */}
              <View style={styles.touchLayer}>
                <View style={styles.upperTouchRow}>
                  <Pressable
                    style={styles.leftTouchZone}
                    onPress={goPrev}
                    accessibilityLabel="Previous card"
                  />
                  <Pressable
                    style={styles.rightTouchZone}
                    onPress={goNext}
                    accessibilityLabel="Next card"
                  />
                </View>
                <Pressable
                  style={styles.bottomFlipZone}
                  onPress={triggerCardFlip}
                  accessibilityLabel="Flip card"
                />
              </View>
            </View>
          </Animated.View>

          {/* Downside Mark as Complete Button */}
          <Pressable
            style={({ pressed }) => [
              styles.completeBtn,
              isCurrentCompleted && styles.completeBtnDone,
              savingComplete && { opacity: 0.75 },
              pressed && !isCurrentCompleted && styles.btnPressed,
            ]}
            disabled={savingComplete || isCurrentCompleted}
            onPress={() => void handleMarkComplete()}
          >
            <Ionicons
              name={isCurrentCompleted ? "checkmark-circle" : "checkmark-done-outline"}
              size={20}
              color="#FFFFFF"
            />
            <Text style={styles.completeBtnText}>
              {isCurrentCompleted ? "Completed" : "Mark as Complete"}
            </Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 12,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 8,
  },
  heading: {
    color: "#0F172A",
    fontSize: 22,
    fontWeight: "800",
  },
  counterPill: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 999,
  },
  counterText: {
    color: "#0F172A",
    fontSize: 13,
    fontWeight: "800",
  },
  filterRow: {
    flexGrow: 0,
    marginBottom: 10,
  },
  filterChip: {
    backgroundColor: "#F1F5F9",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
  },
  filterChipActive: {
    backgroundColor: "#172238",
    borderColor: "#172238",
  },
  filterChipText: { color: "#475569", fontSize: 12, fontWeight: "600" },
  filterChipTextActive: { color: "#FFFFFF" },
  centerBox: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    padding: 24,
  },
  loadingText: { color: "#64748B", marginTop: 10, fontSize: 13 },
  emptyTitle: { color: "#0F172A", fontSize: 16, fontWeight: "bold", marginTop: 10 },
  emptySub: { color: "#64748B", fontSize: 13, textAlign: "center", marginTop: 4 },
  mainBody: {
    flex: 1,
  },
  cardAnimWrap: {
    flex: 1,
    marginBottom: 10,
  },
  flashcard: {
    flex: 1,
    position: "relative",
    backgroundColor: "#172238",
    borderRadius: 24,
    padding: 20,
    justifyContent: "space-between",
    borderWidth: 1.5,
    borderColor: "#253554",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 16,
    elevation: 8,
    overflow: "hidden",
  },
  cardTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
  },
  topicTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 10,
    maxWidth: "68%",
  },
  topicTagText: { color: "#E2E8F0", fontSize: 11, fontWeight: "700" },
  diffPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(255, 255, 255, 0.08)",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  diffDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
  },
  diffText: {
    color: "#E2E8F0",
    fontSize: 11,
    fontWeight: "600",
    textTransform: "capitalize",
  },
  cardDivider: {
    height: 1,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    marginTop: 12,
  },
  cardBody: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  sideBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 18,
  },
  sideBadgeQuestion: {
    backgroundColor: "rgba(59, 130, 246, 0.18)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.3)",
  },
  sideBadgeAnswer: {
    backgroundColor: "rgba(16, 185, 129, 0.2)",
    borderWidth: 1,
    borderColor: "rgba(110, 231, 183, 0.35)",
  },
  sideBadgeText: {
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.5,
  },
  cardMainText: {
    color: "#FFFFFF",
    fontSize: 22,
    fontWeight: "700",
    textAlign: "center",
    lineHeight: 32,
  },
  edgeIndicators: {
    position: "absolute",
    top: "48%",
    left: 10,
    right: 10,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  cardFooter: {
    alignItems: "center",
  },
  flipHintPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255, 255, 255, 0.1)",
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  flipHintText: {
    color: "rgba(255, 255, 255, 0.9)",
    fontSize: 12,
    fontWeight: "600",
  },
  touchLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 10,
  },
  upperTouchRow: {
    flex: 2,
    flexDirection: "row",
  },
  leftTouchZone: {
    flex: 1,
  },
  rightTouchZone: {
    flex: 1,
  },
  bottomFlipZone: {
    flex: 1,
  },
  completeBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#172238",
    paddingVertical: 15,
    borderRadius: 14,
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
    elevation: 4,
  },
  completeBtnDone: {
    backgroundColor: "#16A34A",
    shadowColor: "#15803D",
  },
  completeBtnText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "bold",
  },
  btnPressed: {
    opacity: 0.85,
    transform: [{ scale: 0.99 }],
  },
});
