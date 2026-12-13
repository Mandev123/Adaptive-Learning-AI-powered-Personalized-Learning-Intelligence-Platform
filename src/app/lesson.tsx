import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn, ScalePressable } from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { getLessonById, type Lesson } from "../config/lessonService";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";
import { apiClient } from "../services/apiClient";
import { enqueueLearningEvent } from "../services/offlineQueue";
import type { AIGeneration } from "../types/domain";

export default function LessonScreen() {
  const router = useRouter();
  const { backendOnline } = useAuth();
  const { palette, isDark } = useThemeMode();

  const { lessonId, title, difficulty, progress } = useLocalSearchParams<{
    lessonId?: string;
    title?: string;
    difficulty?: string;
    progress?: string;
  }>();

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [loading, setLoading] = useState(true);
  const [generatingQuiz, setGeneratingQuiz] = useState(false);
  const [completionNotice, setCompletionNotice] = useState("");

  useEffect(() => {
    async function load() {
      setLoading(true);
      const id = lessonId || "react-native-basics";
      const fetched = await getLessonById(id);
      setLesson(fetched);
      setLoading(false);

      if (fetched) {
        void enqueueLearningEvent({
          eventType: "lesson_viewed",
          courseId: fetched.courseId,
          topicId: fetched.topicId,
          lessonId: fetched.lessonId,
        });
      }
    }
    void load();
  }, [lessonId]);

  async function handleGenerateTopicQuiz() {
    if (!lesson || generatingQuiz) return;
    if (!backendOnline) {
      setCompletionNotice("Connect to backend to generate an AI quiz for this lesson topic.");
      return;
    }
    setGeneratingQuiz(true);
    setCompletionNotice("");
    try {
      const gen = await apiClient.request<AIGeneration>("/api/v1/ai/generate-quiz", {
        method: "POST",
        timeoutMs: 25000,
        body: {
          courseId: lesson.courseId,
          topicId: lesson.topicId,
          prompt: `${lesson.title}: ${(lesson.contentMarkdown || lesson.description || "").slice(0, 1200)}`,
          numMcq: 3,
          numTrueFalse: 2,
          numFlashcards: 2,
        },
      });
      const combined = [
        ...(gen.payload.mcqs ?? []).map((q) => ({
          questionId: q.questionId,
          courseId: lesson.courseId,
          topicId: lesson.topicId,
          questionType: "mcq",
          prompt: q.prompt,
          options: q.options ?? [q.correctAnswer, "Option B", "Option C", "Option D"],
          correctAnswer: q.correctAnswer,
          explanation: q.explanation ?? "Generated from this lesson topic.",
          difficulty: q.difficulty ?? "Intermediate",
          difficultyBand: "intermediate",
        })),
        ...(gen.payload.trueFalse ?? []).map((q) => ({
          questionId: q.questionId,
          courseId: lesson.courseId,
          topicId: lesson.topicId,
          questionType: "true_false",
          prompt: q.prompt,
          options: q.options ?? ["True", "False"],
          correctAnswer: q.correctAnswer,
          explanation: q.explanation ?? "Generated from this lesson topic.",
          difficulty: q.difficulty ?? "Beginner",
          difficultyBand: "basic",
        })),
      ];
      router.push({
        pathname: "/quiz",
        params: {
          assessmentId: `lesson_ai_${lesson.lessonId}`,
          topicId: lesson.topicId,
          courseId: lesson.courseId,
          title: `AI Quiz · ${lesson.title}`,
          customQuestionsJson: JSON.stringify(combined),
        },
      });
    } catch (err) {
      setCompletionNotice(
        err instanceof Error ? err.message : "Could not generate quiz for this topic."
      );
    } finally {
      setGeneratingQuiz(false);
    }
  }

  async function handleComplete() {
    const resolvedId = lesson?.lessonId ?? lessonId ?? "react-native-basics";
    const result = await enqueueLearningEvent({
      eventType: "lesson_completed",
      courseId: lesson?.courseId ?? "course_networks",
      topicId: lesson?.topicId ?? "topic_net_fundamentals",
      lessonId: resolvedId,
    });
    setCompletionNotice(
      result.synced
        ? "Lesson completion synced. Note: mastery is updated through topic quizzes."
        : "Saved offline. Will sync automatically when backend is reachable."
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backLink}>
          <Ionicons name="arrow-back" size={18} color={palette.primary} />
          <Text style={[styles.backLinkText, { color: palette.primary }]}>Back</Text>
        </Pressable>

        {loading ? (
          <ActivityIndicator color={palette.primary} style={{ marginTop: 40 }} />
        ) : (
          <>
            <FadeSlideIn delay={0}>
              <View style={[styles.heroCard, { backgroundColor: palette.navy }]}>
                <AuroraDecor dark />
                <Text style={styles.heroEyebrow}>STUDY MODULE</Text>
                <Text style={styles.heading}>
                  {lesson?.title ?? title ?? "Lesson Details"}
                </Text>
                <Text style={styles.info}>
                  {lesson?.subject ?? "Course"} · {lesson?.difficulty ?? difficulty ?? "Beginner"} ·{" "}
                  {lesson?.estimatedMinutes ?? 15} min
                </Text>
                <View style={styles.masteryPill}>
                  <Text style={styles.masteryPillText}>
                    Topic Mastery Estimate:{" "}
                    {lesson?.topicMastery !== undefined && lesson?.topicMastery !== null
                      ? `${Math.round(lesson.topicMastery * 100)}%`
                      : `${progress ?? "0"}%`}
                  </Text>
                </View>
              </View>
            </FadeSlideIn>

            <FadeSlideIn delay={80}>
              <View
                style={[
                  styles.lessonBox,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.sectionTitle, { color: palette.primary }]}>
                  Learning Material
                </Text>
                <Text style={[styles.content, { color: palette.text }]}>
                  {lesson?.contentMarkdown ??
                    lesson?.description ??
                    "Study the core concepts carefully and test your understanding with the topic quiz."}
                </Text>

                {(lesson?.checkpoints?.length ?? 0) > 0 && (
                  <View style={styles.checkpointBox}>
                    <Text style={styles.checkpointTitle}>Self-Checkpoints</Text>
                    {lesson?.checkpoints?.map((cp, idx) => (
                      <Text key={idx} style={styles.checkpointText}>
                        • {cp}
                      </Text>
                    ))}
                  </View>
                )}
              </View>
            </FadeSlideIn>

            {completionNotice !== "" && (
              <Text style={styles.notice}>{completionNotice}</Text>
            )}

            <ScalePressable
              style={styles.primaryBtn}
              onPress={() =>
                router.push({
                  pathname: "/quiz",
                  params: {
                    assessmentId: lesson?.lessonId ?? lessonId ?? "react-native-basics",
                    topicId: lesson?.topicId ?? "",
                    courseId: lesson?.courseId ?? "",
                    title: lesson?.title ?? title ?? "Topic Quiz",
                  },
                })
              }
            >
              <Text style={styles.primaryBtnText}>Take Topic Quiz (Update Twin) →</Text>
            </ScalePressable>

            <ScalePressable
              style={[
                styles.secondaryBtn,
                { marginBottom: 10, borderColor: palette.primary, backgroundColor: palette.surfaceTintIndigo },
                generatingQuiz && { opacity: 0.7 },
              ]}
              disabled={generatingQuiz}
              onPress={() => void handleGenerateTopicQuiz()}
            >
              <Text style={[styles.secondaryBtnText, { color: palette.primary }]}>
                {generatingQuiz ? "Generating AI Quiz..." : "Generate AI Quiz for This Topic"}
              </Text>
            </ScalePressable>

            <ScalePressable style={styles.secondaryBtn} onPress={() => void handleComplete()}>
              <Text style={styles.secondaryBtnText}>Mark Lesson Completed</Text>
            </ScalePressable>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  container: { flexGrow: 1, padding: 18, paddingTop: 34, paddingBottom: 44 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  backLinkText: { color: AppPalette.primary, fontSize: 15, fontWeight: "700" },
  heroCard: {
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
  heading: { fontSize: 23, fontWeight: "800", marginBottom: 6, color: "#FFFFFF" },
  info: { fontSize: 12.5, color: "#CBD5E1" },
  masteryPill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(59, 91, 219, 0.35)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginTop: 10,
  },
  masteryPillText: { color: "#DBEAFE", fontSize: 11.5, fontWeight: "700" },
  lessonBox: {
    backgroundColor: AppPalette.surface,
    padding: 18,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 18,
    ...CardShadow,
  },
  sectionTitle: { fontSize: 17, fontWeight: "800", color: AppPalette.primary, marginBottom: 10 },
  content: { fontSize: 15, lineHeight: 23, color: "#1E293B" },
  checkpointBox: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  checkpointTitle: { color: "#059669", fontWeight: "bold", fontSize: 14, marginBottom: 6 },
  checkpointText: { color: "#334155", fontSize: 13, lineHeight: 20, marginBottom: 4 },
  notice: { color: "#059669", fontSize: 13, marginBottom: 12, fontWeight: "600" },
  primaryBtn: {
    backgroundColor: AppPalette.primary,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: "center",
    marginBottom: 12,
  },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 15 },
  secondaryBtn: {
    backgroundColor: AppPalette.surface,
    paddingVertical: 13,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    alignItems: "center",
  },
  secondaryBtnText: { color: "#334155", fontWeight: "700", fontSize: 14 },
});
