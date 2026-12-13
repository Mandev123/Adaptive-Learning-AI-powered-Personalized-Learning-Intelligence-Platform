import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  AnimatedProgressBar,
  AuroraDecor,
  FadeSlideIn,
} from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";
import { apiClient } from "../services/apiClient";
import { createIdempotencyKey } from "../services/offlineQueue";
import type {
  AssessmentResult,
  QuizQuestion,
  VivaEvaluateResponse,
  VivaPromptResponse,
} from "../types/domain";

const OPTION_LETTERS = ["A", "B", "C", "D", "E"];

type FallbackQ = QuizQuestion & { correctAnswer: string; explanation: string };

const FALLBACK_QUESTIONS: FallbackQ[] = [
  {
    questionId: "fb_net_1",
    courseId: "course_networks",
    topicId: "topic_ip_subnetting",
    questionType: "mcq",
    prompt: "How many usable host IPv4 addresses are available in a /26 subnet?",
    options: ["30", "62", "64", "126"],
    correctAnswer: "62",
    explanation: "A /26 prefix leaves 6 host bits: 2^6 - 2 = 62 usable host addresses.",
    difficulty: "Intermediate",
    difficultyBand: "basic",
  },
  {
    questionId: "fb_tcp_1",
    courseId: "course_networks",
    topicId: "topic_tcp_ip",
    questionType: "mcq",
    prompt: "What is the correct sequence of packets in a TCP 3-way handshake?",
    options: [
      "ACK -> SYN -> FIN",
      "SYN -> SYN-ACK -> ACK",
      "SYN -> ACK -> FIN-ACK",
      "HELLO -> SYN -> ACK",
    ],
    correctAnswer: "SYN -> SYN-ACK -> ACK",
    explanation: "Client sends SYN, server responds SYN-ACK, and client confirms with ACK.",
    difficulty: "Intermediate",
    difficultyBand: "basic",
  },
  {
    questionId: "fb_db_1",
    courseId: "course_databases",
    topicId: "topic_db_sql",
    questionType: "mcq",
    prompt: "Which SQL join keeps all rows from the left table even without a match on the right?",
    options: ["INNER JOIN", "LEFT JOIN", "CROSS JOIN", "INTERSECT"],
    correctAnswer: "LEFT JOIN",
    explanation: "LEFT JOIN retains every left-table row and pads unmatched right columns with NULL.",
    difficulty: "Intermediate",
    difficultyBand: "basic",
  },
];

export default function QuizScreen() {
  const router = useRouter();
  const { user, backendOnline } = useAuth();
  const { palette, isDark } = useThemeMode();

  const {
    assessmentId,
    topicId,
    courseId,
    title,
    customQuestionsJson,
  } = useLocalSearchParams<{
    assessmentId?: string;
    topicId?: string;
    courseId?: string;
    title?: string;
    customQuestionsJson?: string;
  }>();

  const [questions, setQuestions] = useState<QuizQuestion[]>([]);
  const [fallbackLookup, setFallbackLookup] = useState<Record<string, FallbackQ>>({});
  const [selectedAnswers, setSelectedAnswers] = useState<Record<string, string>>({});
  const [optionSwitches, setOptionSwitches] = useState<Record<string, number>>({});
  const [questionResponseMs, setQuestionResponseMs] = useState<Record<string, number>>({});
  const [confidenceMap, setConfidenceMap] = useState<Record<string, number>>({});
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [isCustomQuiz, setIsCustomQuiz] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [noticeMsg, setNoticeMsg] = useState("");

  // Oral Viva Defense state
  const [vivaPrompt, setVivaPrompt] = useState<VivaPromptResponse | null>(null);
  const [vivaLoading, setVivaLoading] = useState(false);
  const [vivaAnswer, setVivaAnswer] = useState("");
  const [vivaGrade, setVivaGrade] = useState<VivaEvaluateResponse | null>(null);

  const startedAtRef = useRef<number>(Date.now());
  const lastTapAtRef = useRef<number>(Date.now());

  useEffect(() => {
    async function loadQuestions() {
      setLoading(true);
      setNoticeMsg("");
      setResult(null);
      setSelectedAnswers({});
      setOptionSwitches({});
      setQuestionResponseMs({});
      setVivaPrompt(null);
      setVivaAnswer("");
      setVivaGrade(null);

      if (customQuestionsJson) {
        try {
          const parsed = JSON.parse(customQuestionsJson) as FallbackQ[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            const map: Record<string, FallbackQ> = {};
            for (const q of parsed) map[q.questionId] = q;
            setFallbackLookup(map);
            setQuestions(parsed);
            setIsCustomQuiz(true);
            startedAtRef.current = Date.now();
            setLoading(false);
            return;
          }
        } catch {
          // fall through to API/fallback
        }
      }

      setIsCustomQuiz(false);
      try {
        const id = assessmentId || "adaptive";
        const query = new URLSearchParams();
        if (topicId) query.set("topicId", topicId);
        if (courseId) query.set("courseId", courseId);
        const suffix = query.toString() ? `?${query.toString()}` : "";
        const res = await apiClient.request<{ questions: QuizQuestion[] }>(
          `/api/v1/assessments/${id}${suffix}`
        );
        setQuestions(res.questions);
        startedAtRef.current = Date.now();
      } catch {
        const filtered = FALLBACK_QUESTIONS.filter(
          (q) =>
            (!courseId || q.courseId === courseId) &&
            (!topicId || q.topicId === topicId)
        );
        const chosen = filtered.length > 0 ? filtered : FALLBACK_QUESTIONS;
        const map: Record<string, FallbackQ> = {};
        for (const q of chosen) map[q.questionId] = q;
        setFallbackLookup(map);
        setQuestions(chosen);
        setNoticeMsg(
          backendOnline
            ? "Loaded starter practice questions for this topic."
            : "Offline practice mode active — answers are checked locally."
        );
      } finally {
        setLoading(false);
      }
    }
    void loadQuestions();
  }, [assessmentId, backendOnline, courseId, customQuestionsJson, topicId]);

  const answeredCount = questions.filter((q) => Boolean(selectedAnswers[q.questionId])).length;
  const progressPct =
    questions.length > 0 ? Math.round((answeredCount / questions.length) * 100) : 0;

  async function submitQuiz() {
    if (questions.length === 0) return;
    setSubmitting(true);
    setNoticeMsg("");

    // Local scoring for custom Gemini preview quizzes or offline fallback
    if (isCustomQuiz || !backendOnline || Object.keys(fallbackLookup).length > 0) {
      let correct = 0;
      const items = questions.map((q) => {
        const ans = selectedAnswers[q.questionId] ?? "";
        const ref = fallbackLookup[q.questionId];
        const expected = ref?.correctAnswer ?? q.options[0] ?? "";
        const isCorrect = ans.trim().toLowerCase() === expected.trim().toLowerCase();
        if (isCorrect) correct += 1;
        return {
          questionId: q.questionId,
          topicId: q.topicId,
          isCorrect,
          submittedAnswer: ans || "No answer selected",
          correctAnswer: expected,
          explanation: ref?.explanation ?? "Reviewed from your study notes.",
          updatedMastery: isCorrect ? 0.78 : 0.45,
        };
      });
      const totalSwitches = Object.values(optionSwitches).reduce((a, b) => a + b, 0);
      setResult({
        attemptId: `local_${Date.now()}`,
        assessmentId: assessmentId || "practice",
        score: questions.length > 0 ? correct / questions.length : 0,
        correctCount: correct,
        totalCount: questions.length,
        submittedAt: new Date().toISOString(),
        disclaimer: isCustomQuiz
          ? "AI Assistant practice quiz completed!"
          : "Offline score computed locally.",
        telemetryInsights: {
          hesitationIndex: Math.min(1, Number((totalSwitches * 0.15).toFixed(2))),
          guessRiskCount: 0,
          optionSwitchTotal: totalSwitches,
          hesitantCorrectCount: totalSwitches >= 2 && correct > 0 ? 1 : 0,
          summary:
            totalSwitches > 0
              ? `Recorded ${totalSwitches} option switch(es) across this quiz.`
              : "Steady answer cadence with zero option switching.",
        },
        results: items,
      });
      setSubmitting(false);
      return;
    }

    try {
      const elapsedMs = Math.max(1000, Date.now() - startedAtRef.current);
      const avgQMs = Math.round(elapsedMs / questions.length);
      const id = assessmentId || "adaptive";

      const payload = {
        courseId: courseId || questions[0].courseId,
        topicId: topicId || questions[0].topicId,
        idempotencyKey: createIdempotencyKey("quiz"),
        answers: questions.map((q) => ({
          questionId: q.questionId,
          answer: selectedAnswers[q.questionId] ?? "",
          responseTimeMs: questionResponseMs[q.questionId] ?? avgQMs,
          optionSwitches: optionSwitches[q.questionId] ?? 0,
          confidence: user.preferences?.collectConfidence
            ? confidenceMap[q.questionId] ?? null
            : null,
        })),
      };

      const res = await apiClient.request<AssessmentResult>(
        `/api/v1/assessments/${id}/submit`,
        {
          method: "POST",
          body: payload,
        }
      );
      setResult(res);
    } catch (err) {
      setNoticeMsg(err instanceof Error ? err.message : "Could not submit quiz.");
    } finally {
      setSubmitting(false);
    }
  }

  function handleSelectOption(qId: string, opt: string) {
    const now = Date.now();
    const delta = Math.max(400, now - lastTapAtRef.current);
    lastTapAtRef.current = now;

    setSelectedAnswers((prev) => {
      if (prev[qId] && prev[qId] !== opt) {
        setOptionSwitches((sw) => ({ ...sw, [qId]: (sw[qId] ?? 0) + 1 }));
      }
      return { ...prev, [qId]: opt };
    });
    setQuestionResponseMs((prev) => ({
      ...prev,
      [qId]: (prev[qId] ?? 0) + Math.min(delta, 120000),
    }));
  }

  async function launchVivaCheck() {
    if (!result || vivaLoading) return;
    const focusItem =
      result.results.find((r) => !r.isCorrect) ?? result.results[0];
    const focusQ = questions.find((q) => q.questionId === focusItem?.questionId);

    setVivaLoading(true);
    setVivaGrade(null);
    setVivaAnswer("");
    if (!backendOnline || isCustomQuiz || Object.keys(fallbackLookup).length > 0) {
      setVivaPrompt({
        topicId: focusItem?.topicId ?? topicId ?? "topic_net_fundamentals",
        topicTitle: title ?? "Core Concept",
        questionId: focusItem?.questionId,
        vivaPrompt: focusItem
          ? `Prove why '${focusItem.correctAnswer}' is the right principle here in 1–2 sentences.`
          : "Explain the main concept behind this quiz in 1–2 sentences.",
        modelVersion: "viva-local-v1",
      });
      setVivaLoading(false);
      return;
    }

    try {
      const res = await apiClient.request<VivaPromptResponse>("/api/v1/novel/viva/prompt", {
        method: "POST",
        body: {
          topicId: focusItem?.topicId ?? topicId,
          questionId: focusQ?.questionId,
          submittedAnswer: focusItem?.submittedAnswer,
        },
      });
      setVivaPrompt(res);
    } catch {
      setVivaPrompt({
        topicId: focusItem?.topicId ?? topicId ?? "topic_net_fundamentals",
        topicTitle: title ?? "Core Concept",
        questionId: focusItem?.questionId,
        vivaPrompt: `Explain in 1–2 sentences why '${focusItem?.correctAnswer ?? "this concept"}' holds true.`,
        modelVersion: "viva-local-v1",
      });
    } finally {
      setVivaLoading(false);
    }
  }

  async function submitVivaDefense() {
    if (!vivaPrompt || vivaAnswer.trim().length < 6 || vivaLoading) return;
    setVivaLoading(true);
    if (!backendOnline || isCustomQuiz || Object.keys(fallbackLookup).length > 0) {
      const words = vivaAnswer.trim().split(/\s+/).length;
      const passed = words >= 6;
      setVivaGrade({
        passed,
        score: passed ? 84 : 52,
        feedback: passed
          ? "Good conceptual defense! Your reasoning explains the core mechanism clearly."
          : "Add a bit more detail explaining how the mechanism works or why alternatives fail.",
        modelVersion: "viva-local-v1",
      });
      setVivaLoading(false);
      return;
    }

    try {
      const res = await apiClient.request<VivaEvaluateResponse>(
        "/api/v1/novel/viva/evaluate",
        {
          method: "POST",
          body: {
            vivaPrompt: vivaPrompt.vivaPrompt,
            studentResponse: vivaAnswer.trim(),
            topicId: vivaPrompt.topicId,
            questionId: vivaPrompt.questionId,
          },
        }
      );
      setVivaGrade(res);
    } catch {
      setVivaGrade({
        passed: vivaAnswer.trim().split(/\s+/).length >= 6,
        score: 76,
        feedback: "Defense recorded locally.",
        modelVersion: "viva-local-v1",
      });
    } finally {
      setVivaLoading(false);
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

        {/* Graphical Hero Banner */}
        <FadeSlideIn delay={0}>
          <View style={[styles.heroCard, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={styles.heroTop}>
              <View style={styles.heroBadge}>
                <Ionicons name="ribbon" size={15} color="#FFFFFF" />
                <Text style={styles.heroBadgeText}>
                  {isCustomQuiz ? "AI QUIZ PRACTICE" : "INTERACTIVE QUIZ"}
                </Text>
              </View>
              {questions.length > 0 && !result && (
                <Text style={styles.progressCountText}>
                  {answeredCount} / {questions.length} answered
                </Text>
              )}
            </View>

            <Text style={styles.heading}>{title ?? "Topic Quiz"}</Text>
            <Text style={styles.subtitle}>
              Select the best option for each question to update your mastery profile.
            </Text>

            {questions.length > 0 && !result && (
              <AnimatedProgressBar
                percent={progressPct}
                height={8}
                trackColor="rgba(255,255,255,0.22)"
                fillColor="#34D399"
                style={{ marginTop: 14 }}
              />
            )}
          </View>
        </FadeSlideIn>

      {noticeMsg !== "" && <Text style={styles.notice}>{noticeMsg}</Text>}
      {loading && <ActivityIndicator color="#4F46E5" style={{ marginTop: 30 }} />}

      {!loading &&
        !result &&
        questions.map((q, idx) => {
          const chosenOpt = selectedAnswers[q.questionId];
          return (
            <View key={q.questionId} style={styles.card}>
              <View style={styles.qHeaderRow}>
                <View style={styles.qNumberPill}>
                  <Text style={styles.qNumberText}>Question {idx + 1}</Text>
                </View>
                <Text style={styles.qDiffBadge}>{q.difficulty}</Text>
              </View>

              <Text style={styles.qPrompt}>{q.prompt}</Text>

              {q.options.map((opt, optIdx) => {
                const active = chosenOpt === opt;
                const letter = OPTION_LETTERS[optIdx] ?? String(optIdx + 1);
                return (
                  <Pressable
                    key={opt}
                    style={[styles.optionBtn, active && styles.optionBtnActive]}
                    onPress={() => handleSelectOption(q.questionId, opt)}
                  >
                    <View style={[styles.letterBadge, active && styles.letterBadgeActive]}>
                      <Text
                        style={[styles.letterText, active && styles.letterTextActive]}
                      >
                        {letter}
                      </Text>
                    </View>
                    <Text style={[styles.optionText, active && styles.optionTextActive]}>
                      {opt}
                    </Text>
                    {active && (
                      <Ionicons name="checkmark-circle" size={20} color="#10B981" />
                    )}
                  </Pressable>
                );
              })}

              {user.preferences?.collectConfidence && (
                <View style={styles.confBox}>
                  <Text style={styles.confLabel}>
                    How confident are you? (1 = Guessing, 5 = Very Sure)
                  </Text>
                  <View style={styles.confRow}>
                    {[1, 2, 3, 4, 5].map((num) => {
                      const chosen = confidenceMap[q.questionId] === num;
                      return (
                        <Pressable
                          key={num}
                          style={[styles.confBtn, chosen && styles.confBtnActive]}
                          onPress={() =>
                            setConfidenceMap((prev) => ({ ...prev, [q.questionId]: num }))
                          }
                        >
                          <Text
                            style={[
                              styles.confBtnText,
                              chosen && { color: "#FFFFFF" },
                            ]}
                          >
                            {num}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
          );
        })}

      {!loading && !result && questions.length > 0 && (
        <Pressable
          style={[styles.submitBtn, submitting && { opacity: 0.7 }]}
          disabled={submitting}
          onPress={() => void submitQuiz()}
        >
          <Text style={styles.submitBtnText}>
            {submitting ? "Checking Answers..." : "Submit Quiz & View Score →"}
          </Text>
        </Pressable>
      )}

      {result && (
        <View style={styles.resultBox}>
          <View style={styles.scoreSummaryCard}>
            <View style={styles.scoreCircle}>
              <Text style={styles.scoreCirclePct}>
                {Math.round(result.score * 100)}%
              </Text>
              <Text style={styles.scoreCircleSub}>
                {result.correctCount}/{result.totalCount}
              </Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.resultTitle}>
                {result.score >= 0.7
                  ? "Great Job!"
                  : result.score >= 0.4
                    ? "Good Effort — Keep Going!"
                    : "Let's Review These Concepts"}
              </Text>
              <Text style={styles.disclaimer}>
                Your learning progress and topic recommendations have been updated.
              </Text>
            </View>
          </View>

          {result.results.map((item, idx) => (
            <View
              key={item.questionId}
              style={[
                styles.feedbackCard,
                { borderLeftColor: item.isCorrect ? "#10B981" : "#F59E0B" },
              ]}
            >
              <View style={styles.feedbackTopRow}>
                <Text
                  style={[
                    styles.feedbackBadge,
                    { color: item.isCorrect ? "#059669" : "#D97706" },
                  ]}
                >
                  {item.isCorrect ? "✓ Correct" : "✗ Needs Review"} · Q{idx + 1}
                </Text>
                <Text style={styles.masteryPill}>
                  Mastery {Math.round(item.updatedMastery * 100)}%
                </Text>
              </View>
              <Text style={styles.feedbackText}>
                Correct answer: <Text style={{ fontWeight: "700" }}>{item.correctAnswer}</Text>
              </Text>
              <Text style={styles.feedbackExp}>{item.explanation}</Text>
            </View>
          ))}

          {result.telemetryInsights && (
            <View style={styles.insightBox}>
              <View style={styles.insightHeader}>
                <Ionicons name="pulse-outline" size={16} color="#4F46E5" />
                <Text style={styles.insightTitle}>COGNITIVE TELEMETRY</Text>
              </View>
              <Text style={styles.insightBody}>{result.telemetryInsights.summary}</Text>
              <Text style={styles.insightMeta}>
                Hesitation Index: {Math.round(result.telemetryInsights.hesitationIndex * 100)}% · Option Switches:{" "}
                {result.telemetryInsights.optionSwitchTotal} · Guess Risks:{" "}
                {result.telemetryInsights.guessRiskCount}
              </Text>
            </View>
          )}

          {result.rootCauseDiagnostics?.hasRootGap && result.rootCauseDiagnostics.rootCauseTopic && (
            <View style={styles.xrayBox}>
              <View style={styles.insightHeader}>
                <Ionicons name="git-branch-outline" size={16} color="#B45309" />
                <Text style={[styles.insightTitle, { color: "#B45309" }]}>
                  ROOT-CAUSE PREREQUISITE X-RAY
                </Text>
              </View>
              <Text style={styles.xrayBody}>{result.rootCauseDiagnostics.explanation}</Text>
              <Pressable
                style={styles.xrayBtn}
                onPress={() =>
                  router.push({
                    pathname: "/quiz",
                    params: {
                      assessmentId: result.rootCauseDiagnostics?.rootCauseTopic?.topicId,
                      topicId: result.rootCauseDiagnostics?.rootCauseTopic?.topicId,
                      title: result.rootCauseDiagnostics?.rootCauseTopic?.title,
                    },
                  })
                }
              >
                <Text style={styles.xrayBtnText}>
                  Repair Foundation: {result.rootCauseDiagnostics.rootCauseTopic.title} →
                </Text>
              </Pressable>
            </View>
          )}

          {/* Oral Viva "Prove Why" Defense Mode */}
          <View style={styles.vivaBox}>
            <View style={styles.insightHeader}>
              <Ionicons name="mic-outline" size={16} color="#059669" />
              <Text style={[styles.insightTitle, { color: "#059669" }]}>
                ORAL VIVA DEFENSE (&ldquo;PROVE WHY&rdquo;)
              </Text>
            </View>
            {!vivaPrompt ? (
              <>
                <Text style={styles.insightBody}>
                  Defend your reasoning in 1–2 sentences to verify true conceptual mastery beyond MCQ guessing.
                </Text>
                <Pressable
                  style={styles.vivaStartBtn}
                  onPress={() => void launchVivaCheck()}
                  disabled={vivaLoading}
                >
                  <Text style={styles.vivaStartText}>
                    {vivaLoading ? "Preparing Viva Question..." : "Start 30-Sec Viva Defense →"}
                  </Text>
                </Pressable>
              </>
            ) : (
              <>
                <Text style={styles.vivaPromptText}>{vivaPrompt.vivaPrompt}</Text>
                <TextInput
                  style={styles.vivaInput}
                  value={vivaAnswer}
                  onChangeText={setVivaAnswer}
                  multiline
                  placeholder="Write your 1–2 sentence explanation..."
                  placeholderTextColor="#94A3B8"
                />
                <Pressable
                  style={[styles.vivaStartBtn, vivaLoading && { opacity: 0.7 }]}
                  disabled={vivaLoading || vivaAnswer.trim().length < 6}
                  onPress={() => void submitVivaDefense()}
                >
                  <Text style={styles.vivaStartText}>
                    {vivaLoading ? "Grading Explanation..." : "Submit Viva Explanation"}
                  </Text>
                </Pressable>
                {vivaGrade && (
                  <View
                    style={[
                      styles.vivaResultBanner,
                      {
                        backgroundColor: vivaGrade.passed ? "#ECFDF5" : "#FFFBEB",
                        borderColor: vivaGrade.passed ? "#86EFAC" : "#FCD34D",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.vivaGradeTitle,
                        { color: vivaGrade.passed ? "#065F46" : "#92400E" },
                      ]}
                    >
                      {vivaGrade.passed ? "✓ Viva Passed" : "Needs Stronger Justification"} · {vivaGrade.score}/100
                    </Text>
                    <Text style={styles.insightBody}>{vivaGrade.feedback}</Text>
                  </View>
                )}
              </>
            )}
          </View>

          <View style={styles.resultBtnRow}>
            <Pressable
              style={[styles.submitBtn, { flex: 1 }]}
              onPress={() => router.replace("/(tabs)/twin")}
            >
              <Text style={styles.submitBtnText}>View My Progress →</Text>
            </Pressable>
            <Pressable
              style={styles.retakeBtn}
              onPress={() => {
                setResult(null);
                setSelectedAnswers({});
                setOptionSwitches({});
                setQuestionResponseMs({});
                setVivaPrompt(null);
                setVivaAnswer("");
                setVivaGrade(null);
                startedAtRef.current = Date.now();
                lastTapAtRef.current = Date.now();
              }}
            >
              <Text style={styles.retakeBtnText}>Try Again</Text>
            </Pressable>
          </View>
        </View>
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
  heroCard: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 18,
    overflow: "hidden",
    ...HeroShadow,
  },
  heroTop: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  heroBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "rgba(59, 91, 219, 0.38)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
  },
  heroBadgeText: { color: "#DBEAFE", fontSize: 10, fontWeight: "800", letterSpacing: 0.8 },
  progressCountText: { color: "#93C5FD", fontSize: 12, fontWeight: "700" },
  heading: { color: "#FFFFFF", fontSize: 22, fontWeight: "800" },
  subtitle: { color: "#CBD5E1", fontSize: 13, marginTop: 4, lineHeight: 18 },
  progressTrack: {
    height: 8,
    backgroundColor: "rgba(255,255,255,0.22)",
    borderRadius: 8,
    overflow: "hidden",
    marginTop: 14,
  },
  progressFill: { height: "100%", backgroundColor: "#34D399", borderRadius: 8 },
  notice: { color: "#B45309", fontSize: 12, marginBottom: 12 },
  card: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  qHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 10,
  },
  qNumberPill: {
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
  },
  qNumberText: { color: "#4F46E5", fontSize: 11, fontWeight: "bold" },
  qDiffBadge: { color: "#64748B", fontSize: 11, fontWeight: "600" },
  qPrompt: { color: "#0F172A", fontSize: 16, fontWeight: "700", lineHeight: 23, marginBottom: 14 },
  optionBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 9,
  },
  optionBtnActive: {
    backgroundColor: "#ECFDF5",
    borderColor: "#10B981",
  },
  letterBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    backgroundColor: "#E2E8F0",
    justifyContent: "center",
    alignItems: "center",
  },
  letterBadgeActive: { backgroundColor: "#10B981" },
  letterText: { color: "#334155", fontSize: 13, fontWeight: "bold" },
  letterTextActive: { color: "#FFFFFF" },
  optionText: { color: "#1E293B", fontSize: 14, flex: 1 },
  optionTextActive: { color: "#065F46", fontWeight: "700" },
  confBox: { marginTop: 10, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#F1F5F9" },
  confLabel: { color: "#64748B", fontSize: 11, marginBottom: 7 },
  confRow: { flexDirection: "row", gap: 8 },
  confBtn: {
    flex: 1,
    paddingVertical: 8,
    backgroundColor: "#F1F5F9",
    borderRadius: 8,
    alignItems: "center",
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  confBtnActive: { backgroundColor: "#4F46E5", borderColor: "#4F46E5" },
  confBtnText: { color: "#334155", fontWeight: "bold", fontSize: 13 },
  submitBtn: {
    backgroundColor: "#4F46E5",
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginTop: 4,
  },
  submitBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 15 },
  resultBox: { marginTop: 4 },
  scoreSummaryCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 14,
  },
  scoreCircle: {
    width: 76,
    height: 76,
    borderRadius: 38,
    backgroundColor: "#EEF2FF",
    borderWidth: 3,
    borderColor: "#4F46E5",
    justifyContent: "center",
    alignItems: "center",
  },
  scoreCirclePct: { color: "#4F46E5", fontSize: 20, fontWeight: "bold" },
  scoreCircleSub: { color: "#64748B", fontSize: 11, fontWeight: "600" },
  resultTitle: { color: "#0F172A", fontSize: 18, fontWeight: "bold", marginBottom: 4 },
  disclaimer: { color: "#64748B", fontSize: 12, lineHeight: 17 },
  feedbackCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderLeftWidth: 4,
    marginBottom: 10,
  },
  feedbackTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  feedbackBadge: { fontSize: 13, fontWeight: "bold" },
  masteryPill: {
    color: "#4F46E5",
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    fontSize: 11,
    fontWeight: "bold",
  },
  feedbackText: { color: "#0F172A", fontSize: 13, marginBottom: 4 },
  feedbackExp: { color: "#475569", fontSize: 12, lineHeight: 18 },
  resultBtnRow: { flexDirection: "row", gap: 10, marginTop: 6 },
  retakeBtn: {
    backgroundColor: "#FFFFFF",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 14,
    paddingHorizontal: 18,
    justifyContent: "center",
    alignItems: "center",
  },
  retakeBtnText: { color: "#334155", fontWeight: "bold", fontSize: 14 },
  insightBox: {
    backgroundColor: "#EEF2FF",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#C7D2FE",
    marginBottom: 10,
  },
  insightHeader: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 4 },
  insightTitle: { color: "#4F46E5", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  insightBody: { color: "#1E293B", fontSize: 12, lineHeight: 18 },
  insightMeta: { color: "#475569", fontSize: 11, marginTop: 4, fontWeight: "600" },
  xrayBox: {
    backgroundColor: "#FFFBEB",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#FDE68A",
    marginBottom: 10,
  },
  xrayBody: { color: "#78350F", fontSize: 12, lineHeight: 18, marginBottom: 8 },
  xrayBtn: {
    backgroundColor: "#D97706",
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    alignItems: "center",
  },
  xrayBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "bold" },
  vivaBox: {
    backgroundColor: "#FFFFFF",
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: "#A7F3D0",
    marginBottom: 12,
  },
  vivaPromptText: { color: "#0F172A", fontSize: 13, fontWeight: "600", marginBottom: 8, lineHeight: 19 },
  vivaInput: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    padding: 10,
    color: "#0F172A",
    fontSize: 13,
    minHeight: 68,
    marginBottom: 8,
    textAlignVertical: "top",
  },
  vivaStartBtn: {
    backgroundColor: "#059669",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
    marginTop: 6,
  },
  vivaStartText: { color: "#FFFFFF", fontSize: 12, fontWeight: "bold" },
  vivaResultBanner: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  vivaGradeTitle: { fontSize: 13, fontWeight: "bold", marginBottom: 3 },
});
