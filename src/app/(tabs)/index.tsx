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

import { getLessons, type Lesson } from "../../config/lessonService";
import { useAuth } from "../../context/AuthContext";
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
    <ScrollView
      style={styles.screen}
      contentContainerStyle={styles.container}
      showsVerticalScrollIndicator={false}
    >
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>LEARNMIND AI</Text>
          <Text style={styles.greeting}>Hi, {user.displayName.split(" ")[0]}</Text>
          <Text style={styles.subtitle}>
            Adaptive pace tailored to your Digital Twin
          </Text>
        </View>

        <View style={styles.headerActions}>
          <Pressable
            accessibilityLabel="Study Planner"
            style={styles.iconBtn}
            onPress={() => router.push("/planner")}
          >
            <Ionicons name="calendar-outline" size={22} color="#4F46E5" />
          </Pressable>
          {(user.role === "teacher" || user.role === "admin") && (
            <Pressable
              accessibilityLabel="Teacher Dashboard"
              style={styles.iconBtn}
              onPress={() => router.push("/teacher")}
            >
              <Ionicons name="school-outline" size={22} color="#059669" />
            </Pressable>
          )}
          <Pressable
            accessibilityLabel="Profile and Privacy Settings"
            style={styles.iconBtn}
            onPress={() => router.push("/profile")}
          >
            <Ionicons name="person-outline" size={22} color="#4F46E5" />
          </Pressable>
        </View>
      </View>

      {/* Subtle Offline Sync Pill */}
      {!backendOnline && (
        <Pressable style={styles.offlineBanner} onPress={() => void refreshSession()}>
          <Ionicons name="cloud-offline-outline" size={16} color="#B45309" />
          <Text style={styles.offlineText}>
            Offline Study Mode{queuedEventsCount > 0 ? ` (${queuedEventsCount} queued)` : ""} · Tap to sync
          </Text>
        </Pressable>
      )}

      {/* Explainable Adaptive Recommendation */}
      <View style={styles.recCard}>
        <View style={styles.recTopRow}>
          <Text style={styles.cardLabel}>RECOMMENDED NEXT ACTIVITY</Text>
          <Text style={styles.recBadge}>{recommendation.type.replace("_", " ").toUpperCase()}</Text>
        </View>

        <Text style={styles.recTitle}>{recommendation.title}</Text>
        <Text style={styles.recReason}>{recommendation.reason}</Text>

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
          <Pressable
            style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
            onPress={() => void openRecommendedActivity(recommendation)}
          >
            <Text style={styles.primaryBtnText}>Start Activity →</Text>
          </Pressable>

          {(recommendation.alternatives?.length ?? 0) > 0 && (
            <Pressable
              style={styles.secondaryBtn}
              onPress={() => setShowAlternatives((prev) => !prev)}
            >
              <Text style={styles.secondaryBtnText}>
                {showAlternatives ? "Hide Options" : "Choose Another"}
              </Text>
            </Pressable>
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
              <Ionicons name="chevron-forward" size={18} color="#4F46E5" />
            </Pressable>
          ))}
      </View>

      {/* Digital Twin Summary */}
      <Pressable style={styles.progressCard} onPress={() => router.push("/twin")}>
        <View style={styles.progressHeader}>
          <View>
            <Text style={styles.cardLabel}>DIGITAL TWIN ESTIMATE</Text>
            <Text style={styles.progressNumber}>{overallPercent}%</Text>
            <Text style={styles.progressDescription}>
              {twin
                ? `${twin.topicsTracked} topics tracked`
                : "Starter estimate · Take a quiz to personalize"}
            </Text>
          </View>
          <View style={styles.progressIcon}>
            <Ionicons name="analytics" size={28} color="#2563EB" />
          </View>
        </View>

        <View style={styles.progressBackground}>
          <View style={[styles.progressFill, { width: `${Math.min(100, overallPercent)}%` }]} />
        </View>

        <View style={styles.statsRow}>
          <View>
            <Text style={styles.statNumber}>{dueCount}</Text>
            <Text style={styles.statLabel}>Due reviews</Text>
          </View>
          <View style={styles.statDivider} />
          <View>
            <Text style={styles.statNumber}>{lessons.length}</Text>
            <Text style={styles.statLabel}>Available lessons</Text>
          </View>
        </View>
      </Pressable>

      {/* Quick Flashcards Card */}
      <Pressable
        style={({ pressed }) => [styles.flashcardCard, pressed && styles.pressed]}
        onPress={() => router.push("/flashcards")}
      >
        <View style={styles.flashcardIcon}>
          <Ionicons name="layers" size={26} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.flashcardTitle}>Flashcards</Text>
          <Text style={styles.flashcardDescription}>
            {dueCount} due cards · Tap to flip &amp; mark flashcards complete.
          </Text>
        </View>
        <Ionicons name="arrow-forward-circle" size={28} color="#FFFFFF" />
      </Pressable>

      {/* Branching Topic Simulator Quick Launch */}
      <Pressable
        style={({ pressed }) => [styles.simLaunchCard, pressed && styles.pressed]}
        onPress={() => router.push("/simulate")}
      >
        <View style={styles.simLaunchIcon}>
          <Ionicons name="git-branch" size={24} color="#7C3AED" />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.simLaunchTitle}>Branching Topic Simulator</Text>
          <Text style={styles.simLaunchDescription}>
            Explore subject topic trees &amp; test what-if progress across 5 subjects.
          </Text>
        </View>
        <Ionicons name="arrow-forward-circle" size={26} color="#7C3AED" />
      </Pressable>

      {/* Continue Learning */}
      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Continue Learning</Text>
        <Text style={styles.sectionSubtitle}>Lessons with stable IDs and topic quizzes</Text>
      </View>

      {loading ? (
        <ActivityIndicator color="#4F46E5" style={{ marginVertical: 20 }} />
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
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  container: { padding: 20, paddingTop: 32, paddingBottom: 40 },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 20,
  },
  eyebrow: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 2,
    marginBottom: 4,
  },
  greeting: { color: "#0F172A", fontSize: 25, fontWeight: "bold" },
  subtitle: { color: "#475569", fontSize: 13, marginTop: 4 },
  headerActions: { flexDirection: "row", gap: 8 },
  iconBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "#FFFFFF",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  offlineBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFBEB",
    borderColor: "#FCD34D",
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 18,
  },
  offlineText: { color: "#92400E", fontSize: 12, flex: 1 },
  recCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    marginBottom: 20,
    shadowColor: "#4F46E5",
    shadowOpacity: 0.06,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 3 },
  },
  recTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 8,
  },
  recBadge: {
    color: "#4F46E5",
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    fontSize: 10,
    fontWeight: "bold",
  },
  recTitle: { color: "#0F172A", fontSize: 19, fontWeight: "bold", marginBottom: 6 },
  recReason: { color: "#475569", fontSize: 13, lineHeight: 19, marginBottom: 12 },
  signalRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  signalChip: {
    color: "#1E293B",
    backgroundColor: "#F1F5F9",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    fontSize: 11,
    fontWeight: "600",
  },
  recButtonsRow: { flexDirection: "row", gap: 10 },
  primaryBtn: {
    flex: 1,
    backgroundColor: "#4F46E5",
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 14 },
  secondaryBtn: {
    backgroundColor: "#F8FAFC",
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    justifyContent: "center",
  },
  secondaryBtnText: { color: "#334155", fontWeight: "600", fontSize: 13 },
  altRow: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  altTitle: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  altReason: { color: "#64748B", fontSize: 12, marginTop: 2 },
  progressCard: {
    backgroundColor: "#FFFFFF",
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 18,
  },
  cardLabel: {
    color: "#64748B",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1.3,
  },
  progressHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  progressNumber: { color: "#2563EB", fontSize: 32, fontWeight: "bold", marginTop: 4 },
  progressDescription: { color: "#64748B", fontSize: 12, marginTop: 2 },
  progressIcon: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: "#EFF6FF",
    justifyContent: "center",
    alignItems: "center",
  },
  progressBackground: {
    height: 8,
    backgroundColor: "#E2E8F0",
    borderRadius: 10,
    overflow: "hidden",
    marginTop: 16,
  },
  progressFill: { height: "100%", backgroundColor: "#2563EB", borderRadius: 10 },
  statsRow: { flexDirection: "row", alignItems: "center", marginTop: 16 },
  statNumber: { color: "#0F172A", fontSize: 18, fontWeight: "bold" },
  statLabel: { color: "#64748B", fontSize: 12, marginTop: 2 },
  statDivider: { width: 1, height: 30, backgroundColor: "#E2E8F0", marginHorizontal: 28 },
  flashcardCard: {
    backgroundColor: "#4F46E5",
    padding: 16,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 14,
    gap: 12,
  },
  flashcardIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#6366F1",
    justifyContent: "center",
    alignItems: "center",
  },
  flashcardTitle: { color: "#FFFFFF", fontSize: 16, fontWeight: "bold" },
  flashcardDescription: { color: "#E0E7FF", fontSize: 12, marginTop: 4, lineHeight: 17 },
  simLaunchCard: {
    backgroundColor: "#FFFFFF",
    padding: 16,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#DDD6FE",
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 24,
    gap: 12,
  },
  simLaunchIcon: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#F5F3FF",
    justifyContent: "center",
    alignItems: "center",
  },
  simLaunchTitle: { color: "#0F172A", fontSize: 16, fontWeight: "bold" },
  simLaunchDescription: { color: "#475569", fontSize: 12, marginTop: 4, lineHeight: 17 },
  sectionHeader: { marginBottom: 10 },
  sectionTitle: { color: "#0F172A", fontSize: 20, fontWeight: "bold" },
  sectionSubtitle: { color: "#64748B", fontSize: 12, marginTop: 4 },
  lessonWrapper: { marginBottom: 8 },
  pressed: { opacity: 0.85 },
});
