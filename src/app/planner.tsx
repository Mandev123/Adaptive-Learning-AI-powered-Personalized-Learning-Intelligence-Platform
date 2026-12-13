import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn } from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";
import { apiClient } from "../services/apiClient";
import type { ExamForecastResponse, StudyPlan } from "../types/domain";

const STARTER_PLAN: StudyPlan = {
  planId: "starter_plan",
  uid: "student_demo_1",
  title: "Weekly Mastery Prep (Starter Schedule)",
  examDate: "2026-12-24",
  dailyMinutes: 45,
  subjects: ["course_networks", "course_cs_ai"],
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
  tasks: [
    {
      taskId: "st_1",
      topicId: "topic_ip_subnetting",
      courseId: "course_networks",
      title: "Practice CIDR Subnetting (/26 & /27 masks)",
      estimatedMinutes: 15,
      masteryAtPlan: 0.45,
      priorityScore: 95,
      status: "pending",
      scheduledDate: "Today",
    },
    {
      taskId: "st_2",
      topicId: "topic_tcp_congestion",
      courseId: "course_networks",
      title: "Review TCP Slow Start & AIMD",
      estimatedMinutes: 20,
      masteryAtPlan: 0.35,
      priorityScore: 88,
      status: "pending",
      scheduledDate: "Tomorrow",
    },
    {
      taskId: "st_3",
      topicId: "topic_db_sql",
      courseId: "course_databases",
      title: "SQL LEFT JOIN & B-Tree Indexing Check",
      estimatedMinutes: 15,
      masteryAtPlan: 0.60,
      priorityScore: 76,
      status: "completed",
      scheduledDate: "Completed",
    },
  ],
};

export default function PlannerScreen() {
  const router = useRouter();
  const { palette, isDark } = useThemeMode();
  const { backendOnline } = useAuth();

  const [plans, setPlans] = useState<StudyPlan[]>([STARTER_PLAN]);
  const [title, setTitle] = useState("Semester Exam Prep");
  const [examDate, setExamDate] = useState("2026-12-24");
  const [dailyMinutes, setDailyMinutes] = useState("45");
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [forecast, setForecast] = useState<ExamForecastResponse | null>(null);
  const [showPracticeBoost, setShowPracticeBoost] = useState(false);

  const loadPlans = useCallback(async () => {
    if (!backendOnline) {
      setPlans([STARTER_PLAN]);
      setForecast({
        courseId: "course_networks",
        daysUntilExam: 7,
        currentReadinessPct: 58,
        projectedExamScorePct: 49,
        counterfactualWithPracticePct: 76,
        expectedGainPct: 27,
        recommendedPracticeTopics: [
          {
            topicId: "topic_ip_subnetting",
            title: "IP Addressing & CIDR Subnetting",
            currentMasteryPct: 45,
            projectedRetentionPct: 52,
            projectedExamMasteryPct: 38,
          },
        ],
        topicForecasts: [],
        headline:
          "Exam in 7 day(s): projected score 49% without revision; practicing weak topics raises forecast to 76% (+27%).",
      });
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const targetDays = Math.max(
        1,
        Math.min(
          45,
          Math.ceil((new Date(examDate).getTime() - Date.now()) / 86400000) || 7
        )
      );
      const [res, fcRes] = await Promise.all([
        apiClient.request<{ studyPlans: StudyPlan[] }>("/api/v1/study-plans"),
        apiClient.request<ExamForecastResponse>(
          `/api/v1/novel/exam-forecast?courseId=course_networks&daysUntilExam=${targetDays}`
        ),
      ]);
      setPlans(res.studyPlans.length > 0 ? res.studyPlans : [STARTER_PLAN]);
      setForecast(fcRes);
    } finally {
      setLoading(false);
    }
  }, [backendOnline, examDate]);

  useFocusEffect(
    useCallback(() => {
      void loadPlans();
    }, [loadPlans])
  );

  async function createPlan() {
    if (!backendOnline) {
      const customPlan: StudyPlan = {
        ...STARTER_PLAN,
        planId: `local_${Date.now()}`,
        title: title.trim() || "Study Plan",
        examDate: examDate.trim() || "2026-12-24",
        dailyMinutes: Math.max(15, Number(dailyMinutes) || 45),
      };
      setPlans((prev) => [customPlan, ...prev]);
      setStatusMsg("Created personalized offline study plan.");
      return;
    }

    setStatusMsg("Building your study plan...");
    try {
      const plan = await apiClient.request<StudyPlan>("/api/v1/study-plans", {
        method: "POST",
        body: {
          title: title.trim() || "Study Plan",
          examDate: examDate.trim() || "2026-12-24",
          dailyMinutes: Math.max(15, Number(dailyMinutes) || 45),
          courseIds: ["course_networks", "course_cs_ai"],
          priorityTopicIds: ["topic_tcp_congestion"],
        },
      });
      setPlans((prev) => [plan, ...prev.filter((p) => p.planId !== "starter_plan")]);
      setStatusMsg(`Created plan with ${plan.tasks.length} study tasks.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Could not create plan.");
    }
  }

  async function toggleTaskCompleted(plan: StudyPlan, taskId: string) {
    if (plan.planId === "starter_plan" || plan.planId.startsWith("local_") || !backendOnline) {
      setPlans((prev) =>
        prev.map((p) =>
          p.planId === plan.planId
            ? {
                ...p,
                tasks: p.tasks.map((t) =>
                  t.taskId === taskId ? { ...t, status: "completed" } : t
                ),
              }
            : p
        )
      );
      setStatusMsg("Task marked complete!");
      return;
    }
    try {
      const updated = await apiClient.request<StudyPlan>(
        `/api/v1/study-plans/${plan.planId}/recalculate`,
        {
          method: "POST",
          body: { completedTaskIds: [taskId] },
        }
      );
      setPlans((prev) => prev.map((p) => (p.planId === plan.planId ? updated : p)));
      setStatusMsg("Study plan updated based on your progress.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Update failed.");
    }
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backLink}>
          <Ionicons name="arrow-back" size={18} color={palette.primary} />
          <Text style={[styles.backLinkText, { color: palette.primary }]}>Back</Text>
        </Pressable>

        <FadeSlideIn delay={0}>
          <View style={[styles.heroBanner, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <Text style={styles.heroEyebrow}>EXAM READINESS &amp; SCHEDULE</Text>
            <Text style={styles.heading}>Study Planner</Text>
            <Text style={styles.subtitle}>
              Personalized daily tasks tailored to your exam dates and topic progress.
            </Text>
          </View>
        </FadeSlideIn>

      {forecast && (
        <View
          style={[
            styles.forecastCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.label, { color: palette.primary }]}>COUNTERFACTUAL EXAM-DAY SCORE FORECAST</Text>
          <View style={styles.forecastRow}>
            <View style={styles.forecastStat}>
              <Text style={styles.forecastVal}>{forecast.currentReadinessPct}%</Text>
              <Text style={styles.forecastLbl}>Today</Text>
            </View>
            <View style={styles.forecastStat}>
              <Text style={[styles.forecastVal, { color: "#D97706" }]}>
                {forecast.projectedExamScorePct}%
              </Text>
              <Text style={styles.forecastLbl}>In {forecast.daysUntilExam}d (Decay)</Text>
            </View>
            <View style={styles.forecastStat}>
              <Text style={[styles.forecastVal, { color: "#059669" }]}>
                {forecast.counterfactualWithPracticePct}%
              </Text>
              <Text style={styles.forecastLbl}>If Practiced (+{forecast.expectedGainPct}%)</Text>
            </View>
          </View>
          <Text style={styles.forecastHeadline}>{forecast.headline}</Text>
          <Pressable
            style={styles.forecastToggleBtn}
            onPress={() => setShowPracticeBoost((p) => !p)}
          >
            <Text style={styles.forecastToggleText}>
              {showPracticeBoost ? "Hide Highest-Impact Topics" : "See Highest-Impact Topics to Boost Score"}
            </Text>
          </Pressable>
          {showPracticeBoost &&
            forecast.recommendedPracticeTopics.map((tp) => (
              <Text key={tp.topicId} style={styles.forecastTopicLine}>
                • {tp.title}: {tp.currentMasteryPct}% now → drops to {tp.projectedExamMasteryPct}% without review
              </Text>
            ))}
        </View>
      )}

      <View
        style={[
          styles.card,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.label, { color: palette.primary }]}>CREATE A STUDY PLAN</Text>
        <TextInput
          style={styles.input}
          value={title}
          onChangeText={setTitle}
          placeholder="Plan title"
          placeholderTextColor="#94A3B8"
        />
        <View style={styles.row}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            value={examDate}
            onChangeText={setExamDate}
            placeholder="YYYY-MM-DD"
            placeholderTextColor="#94A3B8"
          />
          <TextInput
            style={[styles.input, { width: 110 }]}
            value={dailyMinutes}
            onChangeText={setDailyMinutes}
            keyboardType="numeric"
            placeholder="Min/day"
            placeholderTextColor="#94A3B8"
          />
        </View>
        <Pressable style={styles.primaryBtn} onPress={() => void createPlan()}>
          <Text style={styles.primaryBtnText}>Generate Study Plan</Text>
        </Pressable>
        {statusMsg !== "" && <Text style={styles.status}>{statusMsg}</Text>}
      </View>

      {loading ? (
        <ActivityIndicator color="#4F46E5" />
      ) : (
        plans.map((plan) => (
          <View key={plan.planId} style={styles.card}>
            <Text style={styles.planTitle}>{plan.title}</Text>
            <Text style={styles.planMeta}>
              Exam: {plan.examDate} · {plan.dailyMinutes} min/day
            </Text>
            {plan.tasks.map((task) => {
              const done = task.status === "completed";
              return (
                <Pressable
                  key={task.taskId}
                  style={styles.taskRow}
                  onPress={() => !done && void toggleTaskCompleted(plan, task.taskId)}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.taskTitle, done && styles.taskDone]}>
                      {done ? "✓ " : "○ "}
                      {task.title}
                    </Text>
                    <Text style={styles.taskMeta}>
                      {task.scheduledDate} · {task.estimatedMinutes}m · Current mastery{" "}
                      {Math.round(task.masteryAtPlan * 100)}%
                    </Text>
                  </View>
                  <Text style={styles.taskAction}>{done ? "Done" : "Mark Done"}</Text>
                </Pressable>
              );
            })}
          </View>
        ))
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
  input: {
    backgroundColor: AppPalette.surfaceSoft,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    color: AppPalette.text,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 10,
    fontSize: 13,
  },
  row: { flexDirection: "row", gap: 10 },
  primaryBtn: {
    backgroundColor: AppPalette.primary,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 14 },
  status: { color: "#059669", fontSize: 12, marginTop: 8, fontWeight: "600" },
  planTitle: { color: AppPalette.text, fontSize: 17, fontWeight: "800" },
  planMeta: { color: AppPalette.textMuted, fontSize: 12, marginTop: 2, marginBottom: 10 },
  taskRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    gap: 10,
  },
  taskTitle: { color: AppPalette.text, fontSize: 13, fontWeight: "600" },
  taskDone: { color: "#059669", textDecorationLine: "line-through" },
  taskMeta: { color: AppPalette.textMuted, fontSize: 11, marginTop: 2 },
  taskAction: { color: AppPalette.primary, fontSize: 12, fontWeight: "bold" },
  forecastCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  forecastRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  forecastStat: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  forecastVal: { color: "#4F46E5", fontSize: 20, fontWeight: "bold" },
  forecastLbl: { color: "#64748B", fontSize: 10, marginTop: 2, fontWeight: "600" },
  forecastHeadline: { color: "#334155", fontSize: 12, lineHeight: 18, marginBottom: 8 },
  forecastToggleBtn: {
    backgroundColor: "#EEF2FF",
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: "center",
  },
  forecastToggleText: { color: "#4F46E5", fontSize: 12, fontWeight: "bold" },
  forecastTopicLine: { color: "#0F172A", fontSize: 12, marginTop: 6 },
});
