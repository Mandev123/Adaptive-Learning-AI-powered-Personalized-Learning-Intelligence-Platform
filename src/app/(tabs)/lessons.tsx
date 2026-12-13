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
  AuroraDecor,
  FadeSlideIn,
  ScalePressable,
} from "../../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../../constants/theme";
import { useThemeMode } from "../../context/ThemeContext";
import {
  getCourseLessons,
  getCourses,
  getCourseTopics,
} from "../../config/lessonService";
import type { Course, Lesson, Topic, TopicEdge } from "../../types/domain";
import LessonCard from "../components/LessonCard";

export default function LessonsScreen() {
  const router = useRouter();
  const { palette, isDark } = useThemeMode();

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
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <FadeSlideIn delay={0}>
          <View style={[styles.heroHeader, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <Text style={styles.eyebrow}>CURRICULUM &amp; GRAPH</Text>
            <Text style={styles.heading}>My Learning</Text>
            <Text style={styles.subtitle}>
              Explore courses, prerequisite topic maps, lessons, and adaptive quizzes.
            </Text>
          </View>
        </FadeSlideIn>

        {isSample && (
          <Text style={styles.warning}>
            Offline / Sample Mode: showing saved curriculum data.
          </Text>
        )}

        {/* Course Selector */}
        <FadeSlideIn delay={60}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.courseRow}
            contentContainerStyle={{ gap: 8 }}
          >
            {courses.map((course) => {
              const active = course.courseId === selectedCourseId;
              return (
                <ScalePressable
                  key={course.courseId}
                  style={[styles.courseChip, active && styles.courseChipActive]}
                  onPress={() => setSelectedCourseId(course.courseId)}
                >
                  <Text style={[styles.courseChipText, active && styles.courseChipTextActive]}>
                    {course.title}
                  </Text>
                </ScalePressable>
              );
            })}
          </ScrollView>
        </FadeSlideIn>

        {/* Prerequisite Topic Map */}
        {topics.length > 0 && (
          <FadeSlideIn delay={110}>
            <View
              style={[
                styles.mapCard,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <View style={styles.mapHeaderRow}>
                <Text style={[styles.sectionLabel, { color: palette.primary }]}>
                  PREREQUISITE KNOWLEDGE GRAPH
                </Text>
                <ScalePressable
                  style={[
                    styles.simLinkBtn,
                    { backgroundColor: palette.surfaceTintIndigo, borderColor: palette.border },
                  ]}
                  onPress={() =>
                    router.push({
                      pathname: "/simulate",
                      params: { courseId: selectedCourseId },
                    })
                  }
                >
                  <Ionicons name="git-branch-outline" size={14} color={palette.primary} />
                  <Text style={[styles.simLinkText, { color: palette.primary }]}>
                    Branch Simulator →
                  </Text>
                </ScalePressable>
              </View>
              {topics.map((topic, idx) => {
                const masteryPct = Math.round((topic.masteryEstimate ?? 0.25) * 100);
                const prereqEdges = edges.filter((e) => e.toTopicId === topic.topicId);
                const topicLesson = lessons.find((l) => l.topicId === topic.topicId);
                return (
                  <View
                    key={topic.topicId}
                    style={[styles.topicNode, { borderTopColor: palette.border }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.topicTitle, { color: palette.text }]}>
                        {idx + 1}. {topic.title}
                      </Text>
                      {prereqEdges.length > 0 && (
                        <Text style={[styles.topicPrereq, { color: palette.textMuted }]}>
                          Requires: {prereqEdges.map((e) => e.fromTopicId.replace("topic_", "")).join(", ")}
                        </Text>
                      )}
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      {topicLesson && (
                        <ScalePressable
                          style={[
                            styles.quizMiniBtn,
                            {
                              backgroundColor: palette.surfaceTintIndigo,
                              borderColor: palette.border,
                            },
                          ]}
                          onPress={() =>
                            router.push({
                              pathname: "/lesson",
                              params: {
                                lessonId: topicLesson.lessonId || topicLesson.id,
                                title: topicLesson.title,
                                difficulty: topicLesson.difficulty,
                                progress: String(topicLesson.progress ?? 0),
                              },
                            })
                          }
                        >
                          <Text style={[styles.quizMiniText, { color: palette.primary }]}>
                            Lesson
                          </Text>
                        </ScalePressable>
                      )}
                      <ScalePressable
                        style={[
                          styles.quizMiniBtn,
                          { backgroundColor: palette.surfaceTintBlue, borderColor: palette.border },
                        ]}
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
                        <Text style={[styles.quizMiniText, { color: palette.primary }]}>
                          {masteryPct}% · Quiz
                        </Text>
                      </ScalePressable>
                    </View>
                  </View>
                );
              })}
            </View>
          </FadeSlideIn>
        )}

        {/* Lessons List */}
        <FadeSlideIn delay={160}>
          <Text style={[styles.sectionHeading, { color: palette.text }]}>Lessons</Text>

          {loading ? (
            <ActivityIndicator color={AppPalette.primary} style={{ marginTop: 20 }} />
          ) : lessons.length === 0 ? (
            <Text style={styles.emptyText}>No lessons available for this course yet.</Text>
          ) : (
            lessons.map((lesson) => {
              const topicLabel = topics.find((t) => t.topicId === lesson.topicId)?.title;
              return (
                <View key={lesson.lessonId || lesson.id} style={styles.lessonBlock}>
                  <LessonCard
                    title={lesson.title}
                    difficulty={`${topicLabel ? `${topicLabel} · ` : ""}${lesson.difficulty} · ${lesson.estimatedMinutes} min`}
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
                      <Ionicons name="checkmark-circle" size={14} color="#059669" />
                      <Text style={styles.completedText}>Lesson viewed/completed</Text>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppPalette.bg },
  content: { padding: 18, paddingTop: 32, paddingBottom: 44 },
  heroHeader: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  eyebrow: {
    color: "#93C5FD",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.6,
    marginBottom: 4,
  },
  heading: { fontSize: 26, fontWeight: "800", color: "#FFFFFF", marginBottom: 4 },
  subtitle: { fontSize: 13, color: "#CBD5E1", lineHeight: 19 },
  warning: { color: "#B45309", fontSize: 12, marginBottom: 12 },
  courseRow: { marginBottom: 16 },
  courseChip: {
    backgroundColor: AppPalette.surface,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: AppPalette.border,
  },
  courseChipActive: { backgroundColor: AppPalette.primary, borderColor: AppPalette.primary },
  courseChipText: { color: "#334155", fontSize: 13, fontWeight: "700" },
  courseChipTextActive: { color: "#FFFFFF" },
  mapCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 20,
    ...CardShadow,
  },
  sectionLabel: {
    color: AppPalette.primary,
    fontSize: 11,
    fontWeight: "800",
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
    backgroundColor: AppPalette.surfaceTintIndigo,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  simLinkText: { color: AppPalette.primary, fontSize: 11, fontWeight: "800" },
  topicNode: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
    gap: 10,
  },
  topicTitle: { color: AppPalette.text, fontSize: 14, fontWeight: "700" },
  topicPrereq: { color: AppPalette.textMuted, fontSize: 11, marginTop: 2 },
  quizMiniBtn: {
    backgroundColor: AppPalette.surfaceTintBlue,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: "#BFDBFE",
  },
  quizMiniText: { color: AppPalette.primary, fontSize: 12, fontWeight: "800" },
  sectionHeading: { color: AppPalette.text, fontSize: 20, fontWeight: "800", marginBottom: 4 },
  emptyText: { color: AppPalette.textMuted, marginTop: 12 },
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
