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

import { AuroraDecor, FadeSlideIn } from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { apiClient } from "../services/apiClient";
import type { AIGeneration, ClassTrapItem, TeacherClassAnalytics } from "../types/domain";

const COURSE_LABELS: Record<string, string> = {
  course_networks: "Computer Networks",
  course_cs_ai: "CS, AI & Deep Learning",
  course_databases: "Database Systems & SQL",
  course_calculus_la: "Math for AI",
  course_rn_basics: "Mobile Engineering",
};

export default function TeacherDashboardScreen() {
  const router = useRouter();
  const { user, backendOnline, switchDemoUser } = useAuth();

  const [courseId, setCourseId] = useState(
    user.assignedCourseIds?.[0] ?? "course_networks"
  );
  const [analytics, setAnalytics] = useState<TeacherClassAnalytics | null>(null);
  const [drafts, setDrafts] = useState<AIGeneration[]>([]);
  const [classTraps, setClassTraps] = useState<ClassTrapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");

  const loadTeacherData = useCallback(async () => {
    if (!backendOnline || (user.role !== "teacher" && user.role !== "admin")) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [classRes, genRes, trapRes] = await Promise.all([
        apiClient.request<TeacherClassAnalytics>(
          `/api/v1/teacher/classes/${courseId}/analytics`
        ),
        apiClient.request<{ generations: AIGeneration[] }>(
          `/api/v1/ai/generations?courseId=${courseId}`
        ),
        apiClient.request<{ traps: ClassTrapItem[] }>(
          `/api/v1/novel/class-traps?courseId=${courseId}`
        ),
      ]);
      setAnalytics(classRes);
      setDrafts(genRes.generations);
      setClassTraps(trapRes.traps ?? []);
      setStatusMsg("");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Could not load class overview.");
    } finally {
      setLoading(false);
    }
  }, [backendOnline, courseId, user.role]);

  useFocusEffect(
    useCallback(() => {
      void loadTeacherData();
    }, [loadTeacherData])
  );

  async function reviewDraft(genId: string, decision: "approved" | "rejected") {
    try {
      await apiClient.request(`/api/v1/ai/generations/${genId}/review`, {
        method: "POST",
        body: { decision, notes: `Reviewed by ${user.displayName}` },
      });
      setStatusMsg(
        decision === "approved"
          ? "Quiz published to student practice bank."
          : "Quiz draft declined."
      );
      await loadTeacherData();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Review failed.");
    }
  }

  return (
    <View style={styles.screen}>
      <AuroraDecor />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backLink}>
          <Ionicons name="arrow-back" size={18} color={AppPalette.primary} />
          <Text style={styles.backLinkText}>Back</Text>
        </Pressable>

        <FadeSlideIn delay={0}>
          <View style={styles.heroBanner}>
            <AuroraDecor dark />
            <Text style={styles.heroEyebrow}>FACULTY ANALYTICS &amp; MODERATION</Text>
            <Text style={styles.heading}>Professor Dashboard</Text>
            <Text style={styles.subtitle}>
              {user.role === "teacher" || user.role === "admin"
                ? `Signed in as ${user.displayName} · Class progress & AI quiz approvals`
                : "Class analytics and quiz review workspace for professors"}
            </Text>
          </View>
        </FadeSlideIn>

      {user.role === "student" ? (
        <View style={styles.card}>
          <Text style={styles.warning}>
            Professor access is required to view class analytics and approve quizzes. Switch to a professor profile below:
          </Text>
          <View style={styles.actionRow}>
            <Pressable
              style={[styles.actionBtn, { backgroundColor: "#4F46E5" }]}
              onPress={() => void switchDemoUser("teacher_demo_1")}
            >
              <Text style={styles.actionText}>Prof. Nityanand Sarma</Text>
            </Pressable>
            <Pressable
              style={[styles.actionBtn, { backgroundColor: "#2563EB" }]}
              onPress={() => void switchDemoUser("teacher_demo_2")}
            >
              <Text style={styles.actionText}>Prof. Sarat Saharia</Text>
            </Pressable>
          </View>
        </View>
      ) : (
        <>
          <View style={styles.chipRow}>
            {(user.assignedCourseIds.length > 0
              ? user.assignedCourseIds
              : ["course_networks", "course_cs_ai", "course_databases"]
            ).map((cid) => (
              <Pressable
                key={cid}
                style={[styles.chip, courseId === cid && styles.chipActive]}
                onPress={() => setCourseId(cid)}
              >
                <Text style={[styles.chipText, courseId === cid && { color: "#FFFFFF" }]}>
                  {COURSE_LABELS[cid] ?? cid}
                </Text>
              </Pressable>
            ))}
          </View>

          {statusMsg !== "" && <Text style={styles.status}>{statusMsg}</Text>}

          {loading ? (
            <ActivityIndicator color="#4F46E5" style={{ marginTop: 20 }} />
          ) : (
            <>
              <View style={styles.card}>
                <Text style={styles.label}>
                  {(analytics?.courseTitle ?? COURSE_LABELS[courseId] ?? "Course").toUpperCase()} · CLASS OVERVIEW
                </Text>
                <View style={styles.kpiRow}>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiVal}>{analytics?.enrolledStudents ?? 2}</Text>
                    <Text style={styles.kpiLbl}>Students</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiVal}>{analytics?.assessmentAttempts ?? 3}</Text>
                    <Text style={styles.kpiLbl}>Quizzes</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiVal}>
                      {analytics?.pendingAIDrafts ?? drafts.filter((d) => d.status === "draft").length}
                    </Text>
                    <Text style={styles.kpiLbl}>Pending Quizzes</Text>
                  </View>
                </View>

                <Text style={styles.rosterLine}>
                  Active Students: Mandev, Samir
                </Text>

                {analytics?.topicSummaries.map((t) => (
                  <View key={t.topicId} style={styles.topicRow}>
                    <Text style={styles.topicTitle}>{t.title}</Text>
                    <Text style={styles.topicMeta}>
                      Class avg:{" "}
                      {t.averageMasteryEstimate !== null
                        ? `${Math.round(t.averageMasteryEstimate * 100)}%`
                        : "Ready for first quiz"}{" "}
                      · Needs support: {t.studentsBelowThreshold}
                    </Text>
                  </View>
                ))}
              </View>

              {classTraps.length > 0 && (
                <View style={styles.card}>
                  <Text style={styles.label}>TOP ANONYMIZED CLASS MISCONCEPTION TRAPS</Text>
                  {classTraps.map((tr) => (
                    <View key={tr.trapId} style={styles.topicRow}>
                      <Text style={styles.topicTitle}>
                        {tr.topicTitle} · {tr.mistakeFrequencyPct}% trap rate
                      </Text>
                      <Text style={styles.topicMeta}>{tr.flawedClaim}</Text>
                    </View>
                  ))}
                </View>
              )}

              <View style={styles.card}>
                <Text style={styles.label}>AI QUIZ APPROVAL QUEUE</Text>
                {drafts.length === 0 ? (
                  <Text style={styles.meta}>
                    All quiz drafts for this subject have been reviewed.
                  </Text>
                ) : (
                  drafts.map((g) => (
                    <View key={g.generationId} style={styles.draftBox}>
                      <Text style={styles.topicTitle}>
                        AI Quiz Draft · {g.status.toUpperCase()}
                      </Text>
                      <Text style={styles.topicMeta}>
                        {g.payload.mcqs?.length ?? 0} multiple-choice ·{" "}
                        {g.payload.trueFalse?.length ?? 0} true/false questions
                      </Text>
                      {g.status === "draft" && (
                        <View style={styles.actionRow}>
                          <Pressable
                            style={[styles.actionBtn, { backgroundColor: "#059669" }]}
                            onPress={() => void reviewDraft(g.generationId, "approved")}
                          >
                            <Text style={styles.actionText}>Approve &amp; Publish</Text>
                          </Pressable>
                          <Pressable
                            style={[styles.actionBtn, { backgroundColor: "#DC2626" }]}
                            onPress={() => void reviewDraft(g.generationId, "rejected")}
                          >
                            <Text style={styles.actionText}>Decline</Text>
                          </Pressable>
                        </View>
                      )}
                    </View>
                  ))
                )}
              </View>
            </>
          )}
        </>
      )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  container: { padding: 18, paddingTop: 34, paddingBottom: 46 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  backLinkText: { color: AppPalette.primary, fontSize: 15, fontWeight: "700" },
  heroBanner: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  heroEyebrow: {
    color: "#93C5FD",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.5,
    marginBottom: 4,
  },
  heading: { color: "#FFFFFF", fontSize: 24, fontWeight: "800" },
  subtitle: { color: "#CBD5E1", fontSize: 12.5, marginTop: 4, lineHeight: 18 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 14 },
  chip: {
    backgroundColor: AppPalette.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
  },
  chipActive: { backgroundColor: AppPalette.primary, borderColor: AppPalette.primary },
  chipText: { color: "#334155", fontSize: 12, fontWeight: "700" },
  card: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  label: { color: AppPalette.primary, fontSize: 11, fontWeight: "800", marginBottom: 10, letterSpacing: 1 },
  warning: { color: "#B45309", fontSize: 13, lineHeight: 19, marginBottom: 8 },
  status: { color: "#059669", fontSize: 12, marginBottom: 10, fontWeight: "600" },
  kpiRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  kpiBox: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    alignItems: "center",
  },
  kpiVal: { color: "#4F46E5", fontSize: 20, fontWeight: "bold" },
  kpiLbl: { color: "#64748B", fontSize: 11, marginTop: 2 },
  rosterLine: { color: "#334155", fontSize: 12, fontWeight: "600", marginBottom: 8 },
  meta: { color: "#475569", fontSize: 12, marginBottom: 4 },
  topicRow: { paddingVertical: 8, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  topicTitle: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  topicMeta: { color: "#64748B", fontSize: 12, marginTop: 2 },
  draftBox: { paddingVertical: 10, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 8, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 12 },
});
