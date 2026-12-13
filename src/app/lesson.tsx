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

import { getLessonById, type Lesson } from "../config/lessonService";
import { enqueueLearningEvent } from "../services/offlineQueue";

export default function LessonScreen() {
  const router = useRouter();

  const { lessonId, title, difficulty, progress } = useLocalSearchParams<{
    lessonId?: string;
    title?: string;
    difficulty?: string;
    progress?: string;
  }>();

  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [loading, setLoading] = useState(true);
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
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Pressable onPress={() => router.back()} style={styles.backLink}>
        <Text style={styles.backLinkText}>← Back</Text>
      </Pressable>

      {loading ? (
        <ActivityIndicator color="#38BDF8" style={{ marginTop: 40 }} />
      ) : (
        <>
          <Text style={styles.heading}>
            {lesson?.title ?? title ?? "Lesson Details"}
          </Text>
          <Text style={styles.info}>
            {lesson?.subject ?? "Course"} · {lesson?.difficulty ?? difficulty ?? "Beginner"} ·{" "}
            {lesson?.estimatedMinutes ?? 15} min
          </Text>
          <Text style={styles.info}>
            Topic Mastery Estimate:{" "}
            {lesson?.topicMastery !== undefined && lesson?.topicMastery !== null
              ? `${Math.round(lesson.topicMastery * 100)}%`
              : `${progress ?? "0"}%`}
          </Text>

          <View style={styles.lessonBox}>
            <Text style={styles.sectionTitle}>Learning Material</Text>
            <Text style={styles.content}>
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

          {completionNotice !== "" && (
            <Text style={styles.notice}>{completionNotice}</Text>
          )}

          <Pressable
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
            <Text style={styles.primaryBtnText}>Take Topic Quiz (Update Twin)</Text>
          </Pressable>

          <Pressable style={styles.secondaryBtn} onPress={() => void handleComplete()}>
            <Text style={styles.secondaryBtnText}>Mark Lesson Completed</Text>
          </Pressable>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  container: { flexGrow: 1, padding: 22, paddingTop: 34, paddingBottom: 40 },
  backLink: { marginBottom: 12 },
  backLinkText: { color: "#4F46E5", fontSize: 15, fontWeight: "600" },
  heading: { fontSize: 25, fontWeight: "bold", marginBottom: 8, color: "#0F172A" },
  info: { fontSize: 13, marginBottom: 4, color: "#64748B" },
  lessonBox: {
    backgroundColor: "#FFFFFF",
    padding: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginVertical: 20,
  },
  sectionTitle: { fontSize: 17, fontWeight: "bold", color: "#4F46E5", marginBottom: 10 },
  content: { fontSize: 15, lineHeight: 23, color: "#1E293B" },
  checkpointBox: {
    marginTop: 18,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  checkpointTitle: { color: "#059669", fontWeight: "bold", fontSize: 14, marginBottom: 6 },
  checkpointText: { color: "#334155", fontSize: 13, lineHeight: 20, marginBottom: 4 },
  notice: { color: "#059669", fontSize: 13, marginBottom: 12 },
  primaryBtn: {
    backgroundColor: "#4F46E5",
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: "center",
    marginBottom: 12,
  },
  primaryBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 15 },
  secondaryBtn: {
    backgroundColor: "#FFFFFF",
    paddingVertical: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    alignItems: "center",
  },
  secondaryBtnText: { color: "#334155", fontWeight: "600", fontSize: 14 },
});
