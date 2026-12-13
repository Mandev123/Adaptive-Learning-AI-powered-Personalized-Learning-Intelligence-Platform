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
  getCourseLessons,
  getCourses,
  getCourseTopics,
} from "../../config/lessonService";
import type { Course, Lesson, Topic, TopicEdge } from "../../types/domain";
import LessonCard from "../components/LessonCard";

export default function LessonsScreen() {
  const router = useRouter();

  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>("course_networks");
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [topics, setTopics] = useState<Topic[]>([]);
  const [edges, setEdges] = useState<TopicEdge[]>([]);
  const [isSample, setIsSample] = useState(false);
  const [loading, setLoading] = useState(true);

  const loadCourseData = useCallback(async (courseId: string) => {
    setLoading(true);
    try {
      const [coursesRes, lessonsRes, topicsRes] = await Promise.all([
        getCourses(),
        getCourseLessons(courseId),
        getCourseTopics(courseId),
      ]);
      setCourses(coursesRes.courses);
      setLessons(lessonsRes.lessons);
      setTopics(topicsRes.topics);
      setEdges(topicsRes.edges);
      setIsSample(coursesRes.isSample || lessonsRes.isSample);
    } finally {
      setLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadCourseData(selectedCourseId);
    }, [loadCourseData, selectedCourseId])
  );

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <Text style={styles.heading}>My Learning</Text>
      <Text style={styles.subtitle}>
        Explore courses, prerequisite topic map, lessons, and quizzes.
      </Text>

      {isSample && (
        <Text style={styles.warning}>
          Offline / Sample Mode: showing saved curriculum data.
        </Text>
      )}

      {/* Course Selector */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.courseRow}
        contentContainerStyle={{ gap: 8 }}
      >
        {courses.map((course) => {
          const active = course.courseId === selectedCourseId;
          return (
            <Pressable
              key={course.courseId}
              style={[styles.courseChip, active && styles.courseChipActive]}
              onPress={() => setSelectedCourseId(course.courseId)}
            >
              <Text style={[styles.courseChipText, active && styles.courseChipTextActive]}>
                {course.title}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Prerequisite Topic Map */}
      {topics.length > 0 && (
        <View style={styles.mapCard}>
          <View style={styles.mapHeaderRow}>
            <Text style={styles.sectionLabel}>PREREQUISITE KNOWLEDGE GRAPH</Text>
            <Pressable
              style={styles.simLinkBtn}
              onPress={() =>
                router.push({
                  pathname: "/simulate",
                  params: { courseId: selectedCourseId },
                })
              }
            >
              <Ionicons name="git-branch-outline" size={14} color="#4F46E5" />
              <Text style={styles.simLinkText}>Branch Simulator →</Text>
            </Pressable>
          </View>
          {topics.map((topic, idx) => {
            const masteryPct = Math.round((topic.masteryEstimate ?? 0.25) * 100);
            const prereqEdges = edges.filter((e) => e.toTopicId === topic.topicId);
            return (
              <View key={topic.topicId} style={styles.topicNode}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.topicTitle}>
                    {idx + 1}. {topic.title}
                  </Text>
                  {prereqEdges.length > 0 && (
                    <Text style={styles.topicPrereq}>
                      Requires: {prereqEdges.map((e) => e.fromTopicId.replace("topic_", "")).join(", ")}
                    </Text>
                  )}
                </View>
                <Pressable
                  style={styles.quizMiniBtn}
                  onPress={() =>
                    router.push({
                      pathname: "/quiz",
                      params: {
                        assessmentId: topic.topicId,
                        topicId: topic.topicId,
                        courseId: topic.courseId,
                        title: topic.title,
                      },
                    })
                  }
                >
                  <Text style={styles.quizMiniText}>{masteryPct}% · Quiz</Text>
                </Pressable>
              </View>
            );
          })}
        </View>
      )}

      {/* Lessons List */}
      <Text style={styles.sectionHeading}>Lessons</Text>

      {loading ? (
        <ActivityIndicator color="#4F46E5" style={{ marginTop: 20 }} />
      ) : lessons.length === 0 ? (
        <Text style={styles.emptyText}>No lessons available for this course yet.</Text>
      ) : (
        lessons.map((lesson) => (
          <View key={lesson.lessonId || lesson.id} style={styles.lessonBlock}>
            <LessonCard
              title={lesson.title}
              difficulty={`${lesson.difficulty} · ${lesson.estimatedMinutes} min`}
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
            {lesson.completed && (
              <View style={styles.completedBadge}>
                <Ionicons name="checkmark-circle" size={14} color="#34D399" />
                <Text style={styles.completedText}>Lesson viewed/completed</Text>
              </View>
            )}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#F4F7FB" },
  content: { padding: 20, paddingTop: 32, paddingBottom: 40 },
  heading: { fontSize: 28, fontWeight: "bold", color: "#0F172A", marginBottom: 6 },
  subtitle: { fontSize: 14, color: "#475569", marginBottom: 16 },
  warning: { color: "#B45309", fontSize: 12, marginBottom: 12 },
  courseRow: { marginBottom: 18 },
  courseChip: {
    backgroundColor: "#FFFFFF",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  courseChipActive: { backgroundColor: "#4F46E5", borderColor: "#4F46E5" },
  courseChipText: { color: "#334155", fontSize: 13, fontWeight: "600" },
  courseChipTextActive: { color: "#FFFFFF" },
  mapCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 20,
  },
  sectionLabel: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1.2,
  },
  mapHeaderRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
    gap: 8,
  },
  simLinkBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  simLinkText: { color: "#4F46E5", fontSize: 11, fontWeight: "bold" },
  topicNode: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    gap: 10,
  },
  topicTitle: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  topicPrereq: { color: "#64748B", fontSize: 11, marginTop: 2 },
  quizMiniBtn: {
    backgroundColor: "#EFF6FF",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  quizMiniText: { color: "#2563EB", fontSize: 12, fontWeight: "bold" },
  sectionHeading: { color: "#0F172A", fontSize: 20, fontWeight: "bold", marginBottom: 6 },
  emptyText: { color: "#64748B", marginTop: 12 },
  lessonBlock: { marginBottom: 8 },
  completedBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 6,
    paddingLeft: 4,
  },
  completedText: { color: "#059669", fontSize: 12, fontWeight: "600" },
});
