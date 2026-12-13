import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import {
  AnimatedProgressBar,
  AuroraDecor,
  FadeSlideIn,
  ScalePressable,
} from "../../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../../constants/theme";
import { getLessons, type Lesson } from "../../config/lessonService";
import { useAuth } from "../../context/AuthContext";
import { useThemeMode } from "../../context/ThemeContext";
import { apiClient } from "../../services/apiClient";
import { enqueueLearningEvent } from "../../services/offlineQueue";
import type { Recommendation, StudentTwin } from "../../types/domain";
import LessonCard from "../components/LessonCard";

const FALLBACK_RECOMMENDATION: Recommendation = {
  activityId: "sample_rec_1",
  type: "prerequisite_review",
  topicId: "topic_tcp_ip",
  courseId: "course_networks",
  lessonId: "lesson_net_fundamentals",
  title: "Review Networking & TCP/IP Foundations",
  estimatedMinutes: 15,
  reason: "Starter recommendation: strengthen TCP/IP foundations before advanced congestion control.",
  signals: {
    masteryEstimate: 0.45,
    threshold: 0.75,
    dueReview: true,
  },
  modelVersion: "adaptive-v1",
  alternatives: [],
};

export default function HomeScreen() {
  const router = useRouter();
  const { user, backendOnline, queuedEventsCount, refreshSession } = useAuth();
  const { palette, isDark } = useThemeMode();

  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [twin, setTwin] = useState<StudentTwin | null>(null);
  const [recommendation, setRecommendation] = useState<Recommendation>(FALLBACK_RECOMMENDATION);
  const [dueCount, setDueCount] = useState(0);
  const [showAlternatives, setShowAlternatives] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const loadedLessons = await getLessons();
      setLessons(loadedLessons);

      if (backendOnline) {
        const [twinRes, recRes, dueRes] = await Promise.all([
          apiClient.request<{ twin: StudentTwin }>("/api/v1/twin"),
          apiClient.request<Recommendation>("/api/v1/recommendations/next"),
          apiClient.request<{ dueCount: number }>("/api/v1/revision/due"),
        ]);
        setTwin(twinRes.twin);
        setRecommendation(recRes);
        setDueCount(dueRes.dueCount);
      } else {
        setTwin(null);
        setRecommendation(FALLBACK_RECOMMENDATION);
        setDueCount(3);
      }
    } catch {
      setRecommendation(FALLBACK_RECOMMENDATION);
    } finally {
      setLoading(false);
    }
  }, [backendOnline]);

  useFocusEffect(
    useCallback(() => {
      void loadDashboard();
    }, [loadDashboard])
  );

  async function openRecommendedActivity(rec: Recommendation) {
    await enqueueLearningEvent({
      eventType: "recommendation_accepted",
      courseId: rec.courseId,
      topicId: rec.topicId,
      lessonId: rec.lessonId,
      metadata: { activityId: rec.activityId, type: rec.type },
    });

    if (rec.type === "due_review") {
      router.push("/flashcards");
    } else if (rec.type === "topic_practice" || rec.type === "challenge") {
      router.push({
        pathname: "/quiz",
        params: {
          assessmentId: rec.topicId,
          topicId: rec.topicId,
          courseId: rec.courseId ?? "course_networks",
          title: rec.title,
        },
      });
    } else if (rec.lessonId) {
      router.push({
        pathname: "/lesson",
        params: { lessonId: rec.lessonId },
      });
    } else {
      router.push("/lessons");
    }
  }

  const overallPercent = twin
    ? Math.round(twin.overallMastery * 100)
    : lessons.length > 0
      ? Math.round(
          lessons.reduce((sum, l) => sum + (l.progress ?? 0), 0) / lessons.length
        )
      : 0;

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* Midnight Sapphire Hero Header */}
        <FadeSlideIn delay={0}>
          <View style={[styles.heroBanner, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={styles.headerTopRow}>
              <View style={{ flex: 1 }}>
                <View style={styles.eyebrowPill}>
                  <Text style={styles.eyebrow}>LEARNMIND AI</Text>
                </View>
                <Text style={styles.greeting}>
                  Hi,{" "}
                  {user.displayName.startsWith("Prof.")
                    ? user.displayName.split(" ").slice(0, 2).join(" ")
                    : user.displayName.split(" ")[0]}
                </Text>
                <Text style={styles.subtitle}>
                  Adaptive learning pace tailored to your Digital Twin
                </Text>
              </View>

              <View style={styles.headerActions}>
                <ScalePressable
                  accessibilityLabel="Study Planner"
                  style={styles.heroIconBtn}
                  onPress={() => router.push("/planner")}
                >
                  <Ionicons name="calendar-outline" size={20} color="#FFFFFF" />
                </ScalePressable>
                {(user.role === "teacher" || user.role === "admin") && (
                  <ScalePressable
                    accessibilityLabel="Teacher Dashboard"
                    style={[styles.heroIconBtn, styles.heroProfBtn]}
                    onPress={() => router.push("/teacher")}
                  >
                    <Ionicons name="school-outline" size={20} color="#A7F3D0" />
                  </ScalePressable>
                )}
                <ScalePressable
                  accessibilityLabel="Profile and Privacy Settings"
                  style={styles.heroIconBtn}
                  onPress={() => router.push("/profile")}
                >
                  <Ionicons name="person-outline" size={20} color="#FFFFFF" />
                </ScalePressable>
              </View>
            </View>
          </View>
        </FadeSlideIn>

        {/* Subtle Offline Sync Pill */}
        {!backendOnline && (
          <FadeSlideIn delay={40}>
            <Pressable style={styles.offlineBanner} onPress={() => void refreshSession()}>
              <Ionicons name="cloud-offline-outline" size={16} color="#B45309" />
              <Text style={styles.offlineText}>
                Offline Study Mode{queuedEventsCount > 0 ? ` (${queuedEventsCount} queued)` : ""} · Tap to sync
              </Text>
            </Pressable>
          </FadeSlideIn>
        )}

        {/* Explainable Adaptive Recommendation */}
        <FadeSlideIn delay={70}>
          <View
            style={[
              styles.recCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={[styles.recAccentStrip, { backgroundColor: palette.primary }]} />
            <View style={styles.recTopRow}>
              <Text style={[styles.cardLabel, { color: palette.textMuted }]}>
                RECOMMENDED NEXT ACTIVITY
              </Text>
              <View style={[styles.recBadge, { backgroundColor: palette.surfaceTintIndigo }]}>
                <Text style={[styles.recBadgeText, { color: palette.primary }]}>
                  {recommendation.type.replace("_", " ").toUpperCase()}
                </Text>
              </View>
            </View>

            <Text style={[styles.recTitle, { color: palette.text }]}>{recommendation.title}</Text>
            <Text style={[styles.recReason, { color: palette.textSecondary }]}>
              {recommendation.reason}
            </Text>

            <View style={styles.signalRow}>
              <Text style={styles.signalChip}>
                Est. Mastery: {Math.round(recommendation.signals.masteryEstimate * 100)}%
              </Text>
              <Text style={styles.signalChip}>
                Target: {Math.round(recommendation.signals.threshold * 100)}%
              </Text>
              <Text style={styles.signalChip}>{recommendation.estimatedMinutes} min</Text>
            </View>

            <View style={styles.recButtonsRow}>
              <ScalePressable
                style={styles.primaryBtn}
                onPress={() => void openRecommendedActivity(recommendation)}
              >
                <Text style={styles.primaryBtnText}>Start Activity →</Text>
              </ScalePressable>

              {(recommendation.alternatives?.length ?? 0) > 0 && (
                <ScalePressable
                  style={styles.secondaryBtn}
                  onPress={() => setShowAlternatives((prev) => !prev)}
                >
                  <Text style={styles.secondaryBtnText}>
                    {showAlternatives ? "Hide Options" : "Choose Another"}
                  </Text>
                </ScalePressable>
              )}
            </View>

            {showAlternatives &&
              recommendation.alternatives?.map((alt) => (
                <Pressable
                  key={alt.activityId}
                  style={styles.altRow}
                  onPress={() => void openRecommendedActivity(alt)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.altTitle}>{alt.title}</Text>
                    <Text style={styles.altReason}>{alt.reason}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={AppPalette.primary} />
                </Pressable>
              ))}
          </View>
        </FadeSlideIn>

        {/* Digital Twin Summary */}
        <FadeSlideIn delay={130}>
          <ScalePressable
            style={[
              styles.progressCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
            onPress={() => router.push("/twin")}
          >
            <View style={styles.progressHeader}>
              <View>
                <Text style={[styles.cardLabel, { color: palette.textMuted }]}>
                  DIGITAL TWIN ESTIMATE
                </Text>
                <Text style={[styles.progressNumber, { color: palette.primary }]}>
                  {overallPercent}%
                </Text>
                <Text style={[styles.progressDescription, { color: palette.textMuted }]}>
                  {twin
                    ? `${twin.topicsTracked} topics tracked`
                    : "Starter estimate · Take a quiz to personalize"}
                </Text>
              </View>
              <View
                style={[
                  styles.progressIcon,
                  { backgroundColor: palette.surfaceTintBlue, borderColor: palette.border },
                ]}
              >
                <Ionicons name="analytics" size={28} color={palette.primary} />
              </View>
            </View>

            <AnimatedProgressBar
              percent={overallPercent}
              height={10}
              trackColor={palette.border}
              fillColor={palette.primary}
              style={{ marginTop: 14 }}
            />

            <View style={styles.statsRow}>
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, { color: palette.text }]}>{dueCount}</Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>Due reviews</Text>
              </View>
              <View style={[styles.statDivider, { backgroundColor: palette.border }]} />
              <View style={styles.statBox}>
                <Text style={[styles.statNumber, { color: palette.text }]}>{lessons.length}</Text>
                <Text style={[styles.statLabel, { color: palette.textMuted }]}>
                  Available lessons
                </Text>
              </View>
            </View>
          </ScalePressable>
        </FadeSlideIn>

        {/* Quick Flashcards & Branching Simulator Cards */}
        <FadeSlideIn delay={180}>
          <ScalePressable
            style={[styles.flashcardCard, { backgroundColor: palette.navy }]}
            onPress={() => router.push("/flashcards")}
          >
            <View style={[styles.flashcardIcon, { backgroundColor: palette.primary }]}>
              <Ionicons name="layers" size={25} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.flashcardTitle}>Flashcards</Text>
              <Text style={styles.flashcardDescription}>
                {dueCount} due cards · Tap to flip &amp; mark flashcards complete.
              </Text>
            </View>
            <Ionicons name="arrow-forward-circle" size={28} color="#93C5FD" />
          </ScalePressable>

          <ScalePressable
            style={[
              styles.simLaunchCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
            onPress={() => router.push("/simulate")}
          >
            <View style={[styles.simLaunchIcon, { backgroundColor: palette.surfaceTintPurple }]}>
              <Ionicons name="git-branch" size={24} color={palette.purple} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.simLaunchTitle, { color: palette.text }]}>
                Branching Topic Simulator
              </Text>
              <Text style={[styles.simLaunchDescription, { color: palette.textSecondary }]}>
                Explore subject topic trees &amp; test what-if progress across 5 subjects.
              </Text>
            </View>
            <Ionicons name="arrow-forward-circle" size={26} color={palette.purple} />
          </ScalePressable>
        </FadeSlideIn>

        {/* Continue Learning */}
        <FadeSlideIn delay={230}>
          <View style={styles.sectionHeader}>
            <Text style={[styles.sectionTitle, { color: palette.text }]}>Continue Learning</Text>
            <Text style={[styles.sectionSubtitle, { color: palette.textMuted }]}>
              Lessons with stable IDs and topic quizzes
            </Text>
          </View>

          {loading ? (
            <ActivityIndicator color={AppPalette.primary} style={{ marginVertical: 20 }} />
          ) : (
            lessons.slice(0, 4).map((lesson) => (
              <View key={lesson.lessonId || lesson.id} style={styles.lessonWrapper}>
                <LessonCard
                  title={lesson.title}
                  difficulty={lesson.difficulty}
                  progress={lesson.progress ?? 0}
                  onPress={() =>
                    router.push({
                      pathname: "/lesson",
                      params: {
                        lessonId: lesson.lessonId || lesson.id,
                        title: lesson.title,
                        difficulty: lesson.difficulty,
                        progress: String(lesson.progress ?? 0),
                      },
                    })
                  }
                />
              </View>
            ))
          )}
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  container: { padding: 18, paddingTop: 32, paddingBottom: 44 },
  heroBanner: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  headerTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  eyebrowPill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(59, 91, 219, 0.35)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
    marginBottom: 8,
  },
  eyebrow: {
    color: "#DBEAFE",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.8,
  },
  greeting: { color: "#FFFFFF", fontSize: 26, fontWeight: "800" },
  subtitle: { color: "#CBD5E1", fontSize: 13, marginTop: 4, lineHeight: 18 },
  headerActions: { flexDirection: "row", gap: 8 },
  heroIconBtn: {
    width: 40,
    height: 40,
    borderRadius: 14,
    backgroundColor: "rgba(255, 255, 255, 0.12)",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.18)",
  },
  heroProfBtn: {
    backgroundColor: "rgba(16, 185, 129, 0.22)",
    borderColor: "rgba(167, 243, 208, 0.35)",
  },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFBEB",
    borderColor: "#FCD34D",
    borderWidth: 1,
    borderRadius: 13,
    padding: 12,
    marginBottom: 16,
  },
  offlineText: { color: "#92400E", fontSize: 12, flex: 1, fontWeight: "600" },
  recCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 22,
    padding: 18,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    overflow: "hidden",
    ...CardShadow,
  },
  recAccentStrip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 4,
    backgroundColor: AppPalette.primary,
  },
  recTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
    marginTop: 2,
  },
  recBadge: {
    backgroundColor: AppPalette.surfaceTintIndigo,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 10,
  },
  recBadgeText: {
    color: AppPalette.primary,
    fontSize: 10,
    fontWeight: "800",
  },
  recTitle: { color: AppPalette.text, fontSize: 19, fontWeight: "800", marginBottom: 6 },
  recReason: { color: AppPalette.textSecondary, fontSize: 13, lineHeight: 19, marginBottom: 12 },
  signalRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  signalChip: {
    color: "#1E293B",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 9,
    fontSize: 11,
    fontWeight: "700",
  },
  recButtonsRow: { flexDirection: "row", gap: 10 },
  primaryBtn: {
    flex: 1,
    backgroundColor: AppPalette.primary,
    paddingVertical: 13,
    paddingHorizontal: 16,
    borderRadius: 13,
    alignItems: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 14 },
  secondaryBtn: {
    backgroundColor: AppPalette.surfaceSoft,
    paddingHorizontal: 14,
    paddingVertical: 13,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    justifyContent: "center",
  },
  secondaryBtnText: { color: "#334155", fontWeight: "700", fontSize: 13 },
  altRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  altTitle: { color: AppPalette.text, fontSize: 14, fontWeight: "700" },
  altReason: { color: AppPalette.textMuted, fontSize: 12, marginTop: 2 },
  progressCard: {
    backgroundColor: AppPalette.surface,
    padding: 18,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  cardLabel: {
    color: AppPalette.textMuted,
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.3,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressNumber: { color: AppPalette.primary, fontSize: 34, fontWeight: "800", marginTop: 2 },
  progressDescription: { color: AppPalette.textMuted, fontSize: 12, marginTop: 2 },
  progressIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: AppPalette.surfaceTintBlue,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  statsRow: { flexDirection: "row", alignItems: "center", marginTop: 16 },
  statBox: { flex: 1 },
  statNumber: { color: AppPalette.text, fontSize: 19, fontWeight: "800" },
  statLabel: { color: AppPalette.textMuted, fontSize: 12, marginTop: 2 },
  statDivider: { width: 1, height: 32, backgroundColor: "#E2E8F0", marginHorizontal: 18 },
  flashcardCard: {
    backgroundColor: AppPalette.navy,
    padding: 17,
    borderRadius: 20,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 12,
    ...HeroShadow,
  },
  flashcardIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: AppPalette.primary,
    justifyContent: "center",
    alignItems: "center",
  },
  flashcardTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "800" },
  flashcardDescription: { color: "#CBD5E1", fontSize: 12, marginTop: 3, lineHeight: 17 },
  simLaunchCard: {
    backgroundColor: AppPalette.surface,
    padding: 17,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#DDD6FE",
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 22,
    gap: 12,
    ...CardShadow,
  },
  simLaunchIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#F5F3FF",
    justifyContent: "center",
    alignItems: "center",
  },
  simLaunchTitle: { color: AppPalette.text, fontSize: 16, fontWeight: "800" },
  simLaunchDescription: { color: AppPalette.textSecondary, fontSize: 12, marginTop: 3, lineHeight: 17 },
  sectionHeader: { marginBottom: 8 },
  sectionTitle: { color: AppPalette.text, fontSize: 20, fontWeight: "800" },
  sectionSubtitle: { color: AppPalette.textMuted, fontSize: 12, marginTop: 3 },
  lessonWrapper: { marginBottom: 6 },
});
