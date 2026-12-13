import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useMemo, useState } from "react";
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
import { useAuth } from "../../context/AuthContext";
import { useThemeMode } from "../../context/ThemeContext";
import { apiClient } from "../../services/apiClient";
import type {
  MasteryRecord,
  StudentAnalytics,
  StudentTwin,
} from "../../types/domain";

interface TopicDisplayRow {
  topicId: string;
  title: string;
  mastery: number;
  threshold: number;
  evidenceCount: number;
  suggestedDifficulty: string;
}

const STARTER_TOPICS: TopicDisplayRow[] = [
  {
    topicId: "topic_net_fundamentals",
    title: "Networking Fundamentals",
    mastery: 0.72,
    threshold: 0.7,
    evidenceCount: 0,
    suggestedDifficulty: "medium",
  },
  {
    topicId: "topic_tcp_ip",
    title: "TCP/IP & Transport Layer",
    mastery: 0.58,
    threshold: 0.7,
    evidenceCount: 0,
    suggestedDifficulty: "medium",
  },
  {
    topicId: "topic_ip_subnetting",
    title: "IPv4 & Subnetting",
    mastery: 0.44,
    threshold: 0.7,
    evidenceCount: 0,
    suggestedDifficulty: "easy",
  },
  {
    topicId: "topic_prog_fundamentals",
    title: "Programming & Data Structures",
    mastery: 0.8,
    threshold: 0.7,
    evidenceCount: 0,
    suggestedDifficulty: "hard",
  },
  {
    topicId: "topic_db_sql",
    title: "Databases & SQL",
    mastery: 0.64,
    threshold: 0.7,
    evidenceCount: 0,
    suggestedDifficulty: "medium",
  },
];

function getStatusMeta(mastery: number, threshold = 0.7) {
  if (mastery >= threshold) {
    return {
      label: "Strong",
      color: "#059669",
      bg: "#ECFDF5",
      border: "#A7F3D0",
      bar: "#10B981",
    };
  }
  if (mastery >= 0.5) {
    return {
      label: "Growing",
      color: "#4F46E5",
      bg: "#EEF2FF",
      border: "#C7D2FE",
      bar: "#4F46E5",
    };
  }
  return {
    label: "Needs Practice",
    color: "#D97706",
    bg: "#FFFBEB",
    border: "#FDE68A",
    bar: "#F59E0B",
  };
}

function getCalibrationSummary(twin: StudentTwin | null) {
  const cal = twin?.confidenceCalibration;
  if (!cal || cal.ratedCount === 0) {
    return {
      badge: "Waiting for Check-ins",
      toneColor: "#4F46E5",
      toneBg: "#EEF2FF",
      explanation:
        "Rate how sure you feel during quizzes to see if your confidence matches your actual accuracy.",
    };
  }
  if (cal.status === "overconfident") {
    return {
      badge: "Overconfident",
      toneColor: "#D97706",
      toneBg: "#FFFBEB",
      explanation: `You felt very sure on ${cal.overconfidentCount} question(s) that were missed. Slow down and double-check steps before submitting.`,
    };
  }
  if (cal.status === "underconfident" || cal.status === "uncertain") {
    return {
      badge: "Building Confidence",
      toneColor: "#2563EB",
      toneBg: "#EFF6FF",
      explanation: `You answered better than you expected (${cal.uncertainCount} uncertain win(s)). Trust your preparation a bit more.`,
    };
  }
  return {
    badge: "Well Calibrated",
    toneColor: "#059669",
    toneBg: "#ECFDF5",
    explanation: `Your confidence aligns closely with your quiz results across ${cal.ratedCount} rated answer(s).`,
  };
}

export default function DigitalTwinScreen() {
  const router = useRouter();
  const { user, backendOnline } = useAuth();
  const { palette, isDark } = useThemeMode();
  const [twin, setTwin] = useState<StudentTwin | null>(null);
  const [topics, setTopics] = useState<MasteryRecord[]>([]);
  const [analytics, setAnalytics] = useState<StudentAnalytics | null>(null);
  const [loading, setLoading] = useState(true);

  const loadTwin = useCallback(async () => {
    setLoading(true);
    try {
      if (backendOnline) {
        const [twinRes, analyticsRes] = await Promise.all([
          apiClient.request<{ twin: StudentTwin; topics: MasteryRecord[] }>("/api/v1/twin"),
          apiClient.request<StudentAnalytics>("/api/v1/analytics/me"),
        ]);
        setTwin(twinRes.twin);
        setTopics(twinRes.topics ?? []);
        setAnalytics(analyticsRes);
      } else {
        setTwin(null);
        setTopics([]);
        setAnalytics(null);
      }
    } catch {
      // Fallback to starter preview data if request fails
    } finally {
      setLoading(false);
    }
  }, [backendOnline]);

  useFocusEffect(
    useCallback(() => {
      void loadTwin();
    }, [loadTwin])
  );

  const usingStarterPreview = topics.length === 0;

  const displayTopics = useMemo<TopicDisplayRow[]>(() => {
    if (topics.length === 0) {
      return STARTER_TOPICS;
    }
    return topics
      .map((t) => ({
        topicId: t.topicId,
        title: t.topicTitle || t.topicId.replace("topic_", "").replace(/_/g, " "),
        mastery: t.masteryProbability,
        threshold: t.threshold ?? 0.7,
        evidenceCount: t.evidenceCount,
        suggestedDifficulty: t.suggestedDifficulty,
      }))
      .sort((a, b) => a.mastery - b.mastery);
  }, [topics]);

  const strengths = useMemo(
    () => displayTopics.filter((t) => t.mastery >= t.threshold),
    [displayTopics]
  );

  const focusAreas = useMemo(
    () =>
      displayTopics
        .filter((t) => t.mastery < t.threshold)
        .sort((a, b) => a.mastery - b.mastery),
    [displayTopics]
  );

  const overallPct = useMemo(() => {
    if (!usingStarterPreview && twin) {
      return Math.round(twin.overallMastery * 100);
    }
    const avg =
      displayTopics.reduce((acc, item) => acc + item.mastery, 0) /
      Math.max(1, displayTopics.length);
    return Math.round(avg * 100);
  }, [usingStarterPreview, twin, displayTopics]);

  const readiness = useMemo(() => {
    if (overallPct >= 70) {
      return { label: "Strong Progress", color: "#059669", bg: "#ECFDF5" };
    }
    if (overallPct >= 45) {
      return { label: "Building Momentum", color: "#4F46E5", bg: "#EEF2FF" };
    }
    return { label: "Needs Practice", color: "#D97706", bg: "#FFFBEB" };
  }, [overallPct]);

  const weakestTopic = focusAreas[0] ?? displayTopics[0];
  const dueReviews = analytics?.dueRevisionCount ?? 2;
  const calibration = getCalibrationSummary(twin);

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <FadeSlideIn delay={0}>
          <View style={[styles.topHeroBanner, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <Text style={styles.topEyebrow}>COGNITIVE DIGITAL TWIN</Text>
            <Text style={styles.heading}>My Digital Twin</Text>
            <Text style={styles.sub}>
              {user.displayName}&apos;s live learning profile — what you know well, what to practice next, and how ready you are.
            </Text>
          </View>
        </FadeSlideIn>

        {loading ? (
          <View style={styles.loadingCard}>
            <ActivityIndicator color={AppPalette.primary} size="large" />
            <Text style={styles.loadingText}>Updating your learning snapshot...</Text>
          </View>
        ) : (
          <>
            {/* Overall Readiness & Plain-English Summary */}
            <FadeSlideIn delay={70}>
              <View
                style={[
                  styles.heroCard,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <View style={styles.heroTop}>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.kicker, { color: palette.primary }]}>
                      OVERALL READINESS
                    </Text>
                    <View style={styles.scoreRow}>
                      <Text style={[styles.bigMetric, { color: palette.text }]}>{overallPct}%</Text>
                      <View style={[styles.readinessBadge, { backgroundColor: readiness.bg }]}>
                        <Text style={[styles.readinessText, { color: readiness.color }]}>
                          {readiness.label}
                        </Text>
                      </View>
                    </View>
                  </View>
                  <Ionicons name="analytics" size={30} color={AppPalette.primary} />
                </View>

                <AnimatedProgressBar
                  percent={Math.max(6, Math.min(100, overallPct))}
                  height={10}
                  trackColor="#E2E8F0"
                  fillColor={AppPalette.primary}
                  style={{ marginTop: 12 }}
                />

            <Text style={[styles.plainSummary, { color: palette.textSecondary }]}>
              {usingStarterPreview
                ? `Starter preview shown until you finish your first quiz. Focus first on ${weakestTopic.title} (${Math.round(weakestTopic.mastery * 100)}%) to reach the 70% mastery goal.`
                : focusAreas.length > 0
                  ? `You are strong in ${strengths.length} topic(s). Reviewing ${weakestTopic.title} (${Math.round(weakestTopic.mastery * 100)}%) will give you the fastest boost.`
                  : `Great work! Every tracked topic is currently at or above your 70% mastery target.`}
            </Text>

            <View style={styles.statGrid}>
              <View style={styles.statBox}>
                <Text style={styles.statVal}>{strengths.length}</Text>
                <Text style={styles.statLbl}>Strong Topics</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, { color: "#D97706" }]}>
                  {focusAreas.length}
                </Text>
                <Text style={styles.statLbl}>Need Practice</Text>
              </View>
              <View style={styles.statBox}>
                <Text style={[styles.statVal, { color: "#2563EB" }]}>
                  {dueReviews}
                </Text>
                <Text style={styles.statLbl}>Due Reviews</Text>
              </View>
            </View>

            <View style={styles.heroActions}>
              <Pressable
                style={styles.primaryBtn}
                onPress={() =>
                  router.push({
                    pathname: "/quiz",
                    params: { topicId: weakestTopic.topicId },
                  })
                }
              >
                <Ionicons name="flash" size={16} color="#FFFFFF" />
                <Text style={styles.primaryBtnText}>Practice Weakest Topic</Text>
              </Pressable>
              <Pressable
                style={styles.secondaryBtn}
                onPress={() => router.push("/simulate")}
              >
                <Ionicons name="git-branch-outline" size={16} color={AppPalette.primary} />
                <Text style={styles.secondaryBtnText}>Branch Tree</Text>
              </Pressable>
            </View>
          </View>
          </FadeSlideIn>

          {/* What to Focus On Next */}
          <FadeSlideIn delay={140}>
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Ionicons name="alert-circle-outline" size={18} color="#D97706" />
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Focus Areas (Goal: 70%+)</Text>
            </View>
            {focusAreas.length === 0 ? (
              <Text style={styles.emptyGood}>
                No weak areas right now — try a mixed quiz or explore harder concepts in the Branch Tree.
              </Text>
            ) : (
              focusAreas.map((item) => {
                const pct = Math.round(item.mastery * 100);
                const gap = Math.max(1, Math.round(item.threshold * 100) - pct);
                return (
                  <View key={item.topicId} style={styles.focusRow}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.focusTitle}>{item.title}</Text>
                      <Text style={styles.focusMeta}>
                        {pct}% right now • Needs +{gap}% to reach strong level
                      </Text>
                    </View>
                    <Pressable
                      style={styles.practicePill}
                      onPress={() =>
                        router.push({
                          pathname: "/quiz",
                          params: { topicId: item.topicId },
                        })
                      }
                    >
                      <Text style={styles.practicePillText}>Practice →</Text>
                    </Pressable>
                  </View>
                );
              })
            )}
          </View>

          {/* Your Strengths */}
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.sectionHeader}>
              <Ionicons name="checkmark-circle-outline" size={18} color="#059669" />
              <Text style={[styles.sectionTitle, { color: palette.text }]}>Your Strengths</Text>
            </View>
            {strengths.length === 0 ? (
              <Text style={styles.mutedText}>
                Complete a lesson or quiz to unlock your mastered topic badges here.
              </Text>
            ) : (
              <View style={styles.strengthWrap}>
                {strengths.map((item) => (
                  <View key={item.topicId} style={styles.strengthChip}>
                    <Ionicons name="checkmark-circle" size={15} color="#059669" />
                    <Text style={styles.strengthChipText}>
                      {item.title} ({Math.round(item.mastery * 100)}%)
                    </Text>
                  </View>
                ))}
              </View>
            )}
          </View>

          {/* Topic-by-Topic Progress */}
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <View style={styles.sectionHeaderBetween}>
              <Text style={[styles.kicker, { color: palette.primary }]}>
                {usingStarterPreview ? "STARTER TOPIC SNAPSHOT" : "TOPIC-BY-TOPIC PROGRESS"}
              </Text>
              <Text style={[styles.legendText, { color: palette.textMuted }]}>
                {usingStarterPreview ? "Sample baseline" : `${displayTopics.length} tracked`}
              </Text>
            </View>

            {displayTopics.map((item) => {
              const pct = Math.round(item.mastery * 100);
              const status = getStatusMeta(item.mastery, item.threshold);
              return (
                <View key={item.topicId} style={styles.topicBlock}>
                  <View style={styles.topicTopRow}>
                    <Text style={styles.topicTitle}>{item.title}</Text>
                    <View
                      style={[
                        styles.statusBadge,
                        { backgroundColor: status.bg, borderColor: status.border },
                      ]}
                    >
                      <Text style={[styles.statusBadgeText, { color: status.color }]}>
                        {status.label} • {pct}%
                      </Text>
                    </View>
                  </View>
                  <View style={styles.track}>
                    <View
                      style={[
                        styles.fill,
                        {
                          width: `${Math.max(5, Math.min(100, pct))}%`,
                          backgroundColor: status.bar,
                        },
                      ]}
                    />
                  </View>
                  <Text style={styles.topicMeta}>
                    {item.evidenceCount > 0
                      ? `${item.evidenceCount} learning check(s) recorded • Recommended level: ${item.suggestedDifficulty}`
                      : `Starter preview • Recommended start: ${item.suggestedDifficulty} practice`}
                  </Text>
                </View>
              );
            })}
          </View>

          {/* Confidence vs Accuracy */}
          <View style={styles.card}>
            <View style={styles.sectionHeaderBetween}>
              <Text style={styles.kicker}>CONFIDENCE CHECK-IN</Text>
              <View style={[styles.calBadge, { backgroundColor: calibration.toneBg }]}>
                <Text style={[styles.calBadgeText, { color: calibration.toneColor }]}>
                  {calibration.badge}
                </Text>
              </View>
            </View>
            <Text style={styles.calText}>{calibration.explanation}</Text>
          </View>

          {/* Next Study Suggestions */}
          <View style={styles.card}>
            <Text style={styles.kicker}>NEXT RECOMMENDED STEPS</Text>
            {analytics?.recommendationHistory?.length ? (
              analytics.recommendationHistory.slice(0, 3).map((rec) => (
                <View key={rec.recId} style={styles.histRow}>
                  <Ionicons name="sparkles-outline" size={16} color="#4F46E5" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.histTitle}>{rec.title}</Text>
                    <Text style={styles.histReason}>{rec.reason}</Text>
                  </View>
                </View>
              ))
            ) : (
              <View style={styles.nextStepsList}>
                <Pressable
                  style={styles.nextStepRow}
                  onPress={() => router.push("/flashcards")}
                >
                  <Ionicons name="layers-outline" size={18} color="#2563EB" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.histTitle}>Review Due Flashcards</Text>
                    <Text style={styles.histReason}>
                      Keep key formulas and concepts fresh before they fade.
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                </Pressable>
                <Pressable
                  style={styles.nextStepRow}
                  onPress={() => router.push("/(tabs)/tutor")}
                >
                  <Ionicons name="chatbubbles-outline" size={18} color="#4F46E5" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.histTitle}>Ask AI Tutor or Build a Custom Quiz</Text>
                    <Text style={styles.histReason}>
                      Type any topic prompt or upload class notes for instant practice.
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                </Pressable>
              </View>
            )}
          </View>
          </FadeSlideIn>
        </>
      )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  container: { padding: 18, paddingTop: 32, paddingBottom: 46 },
  topHeroBanner: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  topEyebrow: {
    color: "#93C5FD",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  headerRow: { flexDirection: "row", alignItems: "center", marginBottom: 14 },
  heading: { color: "#FFFFFF", fontSize: 25, fontWeight: "800" },
  sub: { color: "#CBD5E1", fontSize: 12.5, marginTop: 4, lineHeight: 18 },
  loadingCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 18,
    padding: 28,
    alignItems: "center",
    borderWidth: 1,
    borderColor: AppPalette.border,
    ...CardShadow,
  },
  loadingText: { color: AppPalette.textMuted, marginTop: 10, fontSize: 13 },
  heroCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 14,
    ...CardShadow,
  },
  heroTop: { flexDirection: "row", alignItems: "flex-start", gap: 12 },
  kicker: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1,
  },
  scoreRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 6,
  },
  bigMetric: { color: "#0F172A", fontSize: 36, fontWeight: "bold" },
  readinessBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  readinessText: { fontSize: 12, fontWeight: "700" },
  heroTrack: {
    height: 10,
    backgroundColor: "#E2E8F0",
    borderRadius: 5,
    overflow: "hidden",
    marginTop: 12,
  },
  heroFill: {
    height: "100%",
    backgroundColor: "#4F46E5",
    borderRadius: 5,
  },
  plainSummary: {
    color: "#334155",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 12,
  },
  statGrid: {
    flexDirection: "row",
    gap: 8,
    marginTop: 14,
  },
  statBox: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingVertical: 10,
    alignItems: "center",
  },
  statVal: { color: "#059669", fontSize: 18, fontWeight: "bold" },
  statLbl: { color: "#64748B", fontSize: 11, marginTop: 2, fontWeight: "600" },
  heroActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 14,
  },
  primaryBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#4F46E5",
    paddingVertical: 11,
    borderRadius: 10,
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "700" },
  secondaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 10,
  },
  secondaryBtnText: { color: "#4F46E5", fontSize: 13, fontWeight: "700" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 14,
  },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 12,
  },
  sectionHeaderBetween: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 12,
  },
  sectionTitle: { color: "#0F172A", fontSize: 15, fontWeight: "700" },
  legendText: { color: "#64748B", fontSize: 11, fontWeight: "600" },
  focusRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#FFFBEB",
    borderWidth: 1,
    borderColor: "#FDE68A",
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  focusTitle: { color: "#0F172A", fontSize: 14, fontWeight: "700" },
  focusMeta: { color: "#92400E", fontSize: 12, marginTop: 2 },
  practicePill: {
    backgroundColor: "#D97706",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  practicePillText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  emptyGood: { color: "#059669", fontSize: 13, lineHeight: 19 },
  mutedText: { color: "#64748B", fontSize: 13, lineHeight: 19 },
  strengthWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  strengthChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 999,
  },
  strengthChipText: { color: "#065F46", fontSize: 12, fontWeight: "700" },
  topicBlock: { marginBottom: 14 },
  topicTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  topicTitle: { color: "#0F172A", fontSize: 14, fontWeight: "600", flex: 1 },
  statusBadge: {
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 999,
  },
  statusBadgeText: { fontSize: 11, fontWeight: "700" },
  track: {
    height: 8,
    backgroundColor: "#E2E8F0",
    borderRadius: 4,
    overflow: "hidden",
  },
  fill: { height: "100%", borderRadius: 4 },
  topicMeta: { color: "#64748B", fontSize: 11, marginTop: 4 },
  calBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
  },
  calBadgeText: { fontSize: 11, fontWeight: "700" },
  calText: { color: "#475569", fontSize: 13, lineHeight: 19 },
  histRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    paddingTop: 10,
    marginTop: 10,
  },
  nextStepsList: { marginTop: 6, gap: 8 },
  nextStepRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 12,
  },
  histTitle: { color: "#0F172A", fontSize: 13, fontWeight: "700" },
  histReason: { color: "#64748B", fontSize: 12, marginTop: 2, lineHeight: 17 },
});
