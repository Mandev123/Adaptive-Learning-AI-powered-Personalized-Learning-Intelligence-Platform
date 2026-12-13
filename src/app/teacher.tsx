import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn, ScalePressable } from "../components/MotionPrimitives";
import { getCourseTopics } from "../config/lessonService";
import { CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";
import { apiClient, ApiClientError } from "../services/apiClient";
import { readPickedAssetAsBase64 } from "../services/filePick";
import type { Topic } from "../types/domain";

interface StudentOption {
  uid: string;
  displayName: string;
  email: string;
}

interface BatchItem {
  batchId: string;
  courseId: string;
  name: string;
  inviteCode: string;
  inviteLink: string;
  webInviteLink: string;
  memberCount: number;
  members: StudentOption[];
}

const DEFAULT_STUDENT_OPTIONS: StudentOption[] = [
  { uid: "student_demo_1", displayName: "Mandev", email: "mandev@learnmind.edu" },
  { uid: "student_demo_2", displayName: "Samir", email: "samir@learnmind.edu" },
];

export default function TeacherDashboardScreen() {
  const router = useRouter();
  const { user, backendOnline, switchDemoUser, refreshSession } = useAuth();
  const { palette, isDark } = useThemeMode();

  const [courseId, setCourseId] = useState(
    user.assignedCourseIds?.[0] ?? "course_networks"
  );
  const [courseTopics, setCourseTopics] = useState<Topic[]>([]);
  const [students, setStudents] = useState<StudentOption[]>(DEFAULT_STUDENT_OPTIONS);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [statusIsError, setStatusIsError] = useState(false);

  // Student Group / Batch state
  const [batchName, setBatchName] = useState("");
  const [selectedBatchUids, setSelectedBatchUids] = useState<string[]>([
    "student_demo_1",
    "student_demo_2",
  ]);
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [addEmailByBatch, setAddEmailByBatch] = useState<Record<string, string>>({});

  // Lesson Publish state
  const [lessonTitle, setLessonTitle] = useState("");
  const [selectedTopicId, setSelectedTopicId] = useState<string>("__new__");
  const [newTopicTitle, setNewTopicTitle] = useState("");
  const [lessonDifficulty, setLessonDifficulty] = useState<"Beginner" | "Intermediate" | "Advanced">(
    "Intermediate"
  );
  const [lessonMinutes, setLessonMinutes] = useState("20");
  const [lessonContent, setLessonContent] = useState("");
  const [targetAudienceMode, setTargetAudienceMode] = useState<"all" | "batch" | "students">("all");
  const [targetBatchId, setTargetBatchId] = useState<string>("");
  const [targetStudentUids, setTargetStudentUids] = useState<string[]>([]);
  const [attachedFile, setAttachedFile] = useState<{
    filename: string;
    mimeType: string;
    fileBase64: string;
  } | null>(null);
  const [publishingLesson, setPublishingLesson] = useState(false);

  useEffect(() => {
    const primaryCourse = user.assignedCourseIds?.[0];
    if (primaryCourse) {
      setCourseId(primaryCourse);
    }
  }, [user.uid, user.assignedCourseIds]);

  const loadTeacherData = useCallback(async () => {
    if (user.role !== "teacher" && user.role !== "admin") {
      setLoading(false);
      return;
    }
    if (!backendOnline) {
      setStudents(DEFAULT_STUDENT_OPTIONS);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      if (!apiClient.getToken()) {
        await refreshSession();
      }
      const [topicsRes, studentsRes, batchesRes] = await Promise.allSettled([
        getCourseTopics(courseId),
        apiClient.request<{ students: StudentOption[] }>("/api/v1/teacher/students", {
          timeoutMs: 20000,
        }),
        apiClient.request<{ batches: BatchItem[] }>("/api/v1/batches", {
          timeoutMs: 20000,
        }),
      ]);

      if (topicsRes.status === "fulfilled") {
        const fetchedTopics = topicsRes.value.topics ?? [];
        setCourseTopics(fetchedTopics);
        setSelectedTopicId((prev) =>
          prev === "__new__" || fetchedTopics.some((t) => t.topicId === prev)
            ? prev
            : fetchedTopics[0]?.topicId ?? "__new__"
        );
      }

      if (studentsRes.status === "fulfilled" && (studentsRes.value.students?.length ?? 0) > 0) {
        setStudents(studentsRes.value.students);
      } else {
        setStudents(DEFAULT_STUDENT_OPTIONS);
      }

      if (batchesRes.status === "fulfilled") {
        const fetchedBatches = batchesRes.value.batches ?? [];
        setBatches(fetchedBatches);
        setTargetBatchId((prev) =>
          fetchedBatches.some((b) => b.batchId === prev)
            ? prev
            : fetchedBatches[0]?.batchId ?? ""
        );
      }
    } finally {
      setLoading(false);
    }
  }, [backendOnline, courseId, refreshSession, user.role]);

  useFocusEffect(
    useCallback(() => {
      void loadTeacherData();
    }, [loadTeacherData])
  );

  function toggleUid(list: string[], setList: (next: string[]) => void, uid: string) {
    setList(list.includes(uid) ? list.filter((x) => x !== uid) : [...list, uid]);
  }

  function showStatus(msg: string, isError: boolean) {
    setStatusIsError(isError);
    setStatusMsg(msg);
  }

  async function handleCreateBatch() {
    if (!batchName.trim() || creatingBatch) {
      showStatus("Please enter a group name first.", true);
      return;
    }
    setCreatingBatch(true);
    setStatusMsg("");
    try {
      if (!apiClient.getToken()) {
        await refreshSession();
      }
      const created = await apiClient.request<BatchItem>("/api/v1/batches", {
        method: "POST",
        timeoutMs: 25000,
        body: {
          name: batchName.trim(),
          courseId,
          studentUids: selectedBatchUids,
        },
      });
      setBatchName("");
      setBatches((prev) => [created, ...prev.filter((b) => b.batchId !== created.batchId)]);
      setTargetBatchId(created.batchId);
      showStatus(
        `Created group "${created.name}" (${created.memberCount} students). Invite Code: ${created.inviteCode}`,
        false
      );
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        showStatus(
          "Group service is waiting for backend update. Push your latest backend code to GitHub or start the local server.",
          true
        );
      } else {
        showStatus(err instanceof Error ? err.message : "Could not create student group.", true);
      }
    } finally {
      setCreatingBatch(false);
    }
  }

  async function handleAddStudentEmail(batchId: string) {
    const email = (addEmailByBatch[batchId] ?? "").trim();
    if (!email) return;
    try {
      const updated = await apiClient.request<BatchItem>(`/api/v1/batches/${batchId}/members`, {
        method: "POST",
        timeoutMs: 20000,
        body: { addEmails: [email] },
      });
      setAddEmailByBatch((prev) => ({ ...prev, [batchId]: "" }));
      setBatches((prev) => prev.map((b) => (b.batchId === batchId ? updated : b)));
      showStatus(`Added student to "${updated.name}".`, false);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Could not add student.", true);
    }
  }

  async function shareInvite(batch: BatchItem) {
    const text = `Join "${batch.name}" on LEARNMIND AI!\nInvite Code: ${batch.inviteCode}\nLink: ${batch.inviteLink}`;
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showStatus(`Copied invite link for "${batch.name}" (${batch.inviteCode}).`, false);
        return;
      }
      await Share.share({ message: text, title: `Join ${batch.name}` });
    } catch {
      showStatus(`Invite Code: ${batch.inviteCode}`, false);
    }
  }

  async function pickLessonAttachment() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        base64: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) return;
      const asset = picked.assets[0];
      const fileBase64 = await readPickedAssetAsBase64(asset, picked.output?.[0] ?? null);
      setAttachedFile({
        filename: asset.name || "lesson_notes.txt",
        mimeType: asset.mimeType || "text/plain",
        fileBase64,
      });
      showStatus(`Attached "${asset.name}".`, false);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Could not attach file.", true);
    }
  }

  async function handlePublishLesson() {
    if (!lessonTitle.trim() || publishingLesson) {
      showStatus("Enter a lesson title first.", true);
      return;
    }
    if (selectedTopicId === "__new__" && !newTopicTitle.trim()) {
      showStatus("Enter a topic name.", true);
      return;
    }
    if (!lessonContent.trim() && !attachedFile) {
      showStatus("Write lesson notes or attach a file.", true);
      return;
    }

    setPublishingLesson(true);
    setStatusMsg("");
    try {
      const res = await apiClient.request<{ published: boolean; lesson: { title: string } }>(
        "/api/v1/teacher/lessons",
        {
          method: "POST",
          timeoutMs: 35000,
          body: {
            courseId,
            topicId: selectedTopicId || "__new__",
            newTopicTitle: selectedTopicId === "__new__" ? newTopicTitle.trim() : undefined,
            title: lessonTitle.trim(),
            difficulty: lessonDifficulty,
            estimatedMinutes: Math.max(5, Number(lessonMinutes) || 15),
            contentMarkdown: lessonContent.trim(),
            targetBatchId: targetAudienceMode === "batch" ? targetBatchId || null : null,
            targetStudentUids: targetAudienceMode === "students" ? targetStudentUids : [],
            filename: attachedFile?.filename,
            mimeType: attachedFile?.mimeType,
            fileBase64: attachedFile?.fileBase64,
          },
        }
      );
      setLessonTitle("");
      setNewTopicTitle("");
      setLessonContent("");
      setAttachedFile(null);
      showStatus(`Published "${res.lesson.title}" to your students.`, false);
      await loadTeacherData();
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to publish lesson.", true);
    } finally {
      setPublishingLesson(false);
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
            <Text style={styles.heroEyebrow}>FACULTY WORKSPACE</Text>
            <Text style={styles.heading}>Professor Dashboard</Text>
            <Text style={styles.subtitle}>
              {user.role === "teacher" || user.role === "admin"
                ? `${user.displayName} · Manage student groups and publish lessons`
                : "Create student groups, share invite links, and publish lessons"}
            </Text>
          </View>
        </FadeSlideIn>

        {user.role === "student" ? (
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.warning, { color: palette.amber }]}>
              Switch to a Professor profile to create student groups and upload lessons:
            </Text>
            <View style={styles.actionRow}>
              <ScalePressable
                style={[styles.actionBtn, { backgroundColor: palette.primary }]}
                onPress={() => void switchDemoUser("teacher_demo_1")}
              >
                <Text style={styles.actionText}>Prof. Nityanand Sarma</Text>
              </ScalePressable>
              <ScalePressable
                style={[styles.actionBtn, { backgroundColor: palette.primaryBlue }]}
                onPress={() => void switchDemoUser("teacher_demo_2")}
              >
                <Text style={styles.actionText}>Prof. Sarat Saharia</Text>
              </ScalePressable>
            </View>
          </View>
        ) : (
          <>
            {statusMsg !== "" && (
              <View
                style={[
                  styles.statusBox,
                  {
                    backgroundColor: statusIsError
                      ? isDark
                        ? "#3B1B22"
                        : "#FEF2F2"
                      : isDark
                        ? "#132E27"
                        : "#ECFDF5",
                    borderColor: statusIsError ? "#FCA5A5" : "#86EFAC",
                  },
                ]}
              >
                <Text
                  style={[
                    styles.statusText,
                    { color: statusIsError ? "#DC2626" : palette.emeraldDark },
                  ]}
                >
                  {statusMsg}
                </Text>
              </View>
            )}

            {loading ? (
              <ActivityIndicator color={palette.primary} style={{ marginTop: 20 }} />
            ) : (
              <>
                {/* 1. Student Groups / Batches */}
                <FadeSlideIn delay={50}>
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.label, { color: palette.primary }]}>
                      STUDENT GROUPS &amp; INVITE LINKS
                    </Text>

                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: palette.surfaceSoft,
                          borderColor: palette.borderStrong,
                          color: palette.text,
                        },
                      ]}
                      value={batchName}
                      onChangeText={setBatchName}
                      placeholder="Group Name (e.g., MCA 2026 - Batch A)"
                      placeholderTextColor={palette.textMuted}
                    />

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>
                      Select Students:
                    </Text>
                    <View style={styles.chipRow}>
                      {students.map((st) => {
                        const chosen = selectedBatchUids.includes(st.uid);
                        return (
                          <Pressable
                            key={st.uid}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: chosen
                                  ? palette.surfaceTintIndigo
                                  : palette.surfaceSoft,
                                borderColor: chosen ? palette.primary : palette.borderStrong,
                              },
                            ]}
                            onPress={() => toggleUid(selectedBatchUids, setSelectedBatchUids, st.uid)}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: chosen ? palette.primary : palette.textSecondary },
                              ]}
                            >
                              {chosen ? "✓ " : "+ "}
                              {st.displayName}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    <ScalePressable
                      style={[styles.primaryBtn, { backgroundColor: palette.primary }]}
                      onPress={() => void handleCreateBatch()}
                    >
                      <Ionicons name="people" size={16} color="#FFFFFF" />
                      <Text style={styles.actionText}>
                        {creatingBatch ? "Creating Group..." : "Create Student Group"}
                      </Text>
                    </ScalePressable>

                    {batches.map((b) => (
                      <View
                        key={b.batchId}
                        style={[
                          styles.batchCard,
                          { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                        ]}
                      >
                        <View style={styles.batchHeader}>
                          <View style={{ flex: 1 }}>
                            <Text style={[styles.topicTitle, { color: palette.text }]}>
                              {b.name} ({b.memberCount})
                            </Text>
                            <Text style={[styles.topicMeta, { color: palette.textMuted }]}>
                              Code: {b.inviteCode}
                            </Text>
                            <Text style={[styles.topicMeta, { color: palette.textSecondary }]}>
                              {b.members.map((m) => m.displayName).join(", ") || "No students yet"}
                            </Text>
                          </View>
                          <ScalePressable
                            style={[styles.shareBtn, { backgroundColor: palette.primary }]}
                            onPress={() => void shareInvite(b)}
                          >
                            <Ionicons name="share-social" size={15} color="#FFFFFF" />
                            <Text style={styles.shareBtnText}>Send Link</Text>
                          </ScalePressable>
                        </View>

                        <View style={styles.addMemberRow}>
                          <TextInput
                            style={[
                              styles.addMemberInput,
                              {
                                backgroundColor: palette.surface,
                                borderColor: palette.borderStrong,
                                color: palette.text,
                              },
                            ]}
                            value={addEmailByBatch[b.batchId] ?? ""}
                            onChangeText={(txt) =>
                              setAddEmailByBatch((prev) => ({ ...prev, [b.batchId]: txt }))
                            }
                            placeholder="Add student by email..."
                            placeholderTextColor={palette.textMuted}
                            autoCapitalize="none"
                          />
                          <Pressable
                            style={[styles.addMemberBtn, { backgroundColor: palette.navy }]}
                            onPress={() => void handleAddStudentEmail(b.batchId)}
                          >
                            <Text style={styles.actionText}>Add</Text>
                          </Pressable>
                        </View>
                      </View>
                    ))}
                  </View>
                </FadeSlideIn>

                {/* 2. Publish Lesson with Topic & Student Targeting */}
                <FadeSlideIn delay={90}>
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.label, { color: palette.primary }]}>
                      PUBLISH LESSON
                    </Text>

                    <TextInput
                      style={[
                        styles.input,
                        {
                          backgroundColor: palette.surfaceSoft,
                          borderColor: palette.borderStrong,
                          color: palette.text,
                        },
                      ]}
                      value={lessonTitle}
                      onChangeText={setLessonTitle}
                      placeholder="Lesson Title"
                      placeholderTextColor={palette.textMuted}
                    />

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>Topic:</Text>
                    <View style={styles.chipRow}>
                      {courseTopics.map((tp) => {
                        const active = selectedTopicId === tp.topicId;
                        return (
                          <Pressable
                            key={tp.topicId}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? palette.primary : palette.surfaceSoft,
                                borderColor: active ? palette.primary : palette.borderStrong,
                              },
                            ]}
                            onPress={() => setSelectedTopicId(tp.topicId)}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: active ? "#FFFFFF" : palette.textSecondary },
                              ]}
                            >
                              {tp.title}
                            </Text>
                          </Pressable>
                        );
                      })}
                      <Pressable
                        style={[
                          styles.chip,
                          {
                            backgroundColor:
                              selectedTopicId === "__new__"
                                ? palette.purple
                                : palette.surfaceTintPurple,
                            borderColor: palette.purple,
                          },
                        ]}
                        onPress={() => setSelectedTopicId("__new__")}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            { color: selectedTopicId === "__new__" ? "#FFFFFF" : palette.purple },
                          ]}
                        >
                          + New Topic
                        </Text>
                      </Pressable>
                    </View>

                    {selectedTopicId === "__new__" && (
                      <TextInput
                        style={[
                          styles.input,
                          {
                            backgroundColor: palette.surfaceSoft,
                            borderColor: palette.purple,
                            color: palette.text,
                          },
                        ]}
                        value={newTopicTitle}
                        onChangeText={setNewTopicTitle}
                        placeholder="New Topic Name"
                        placeholderTextColor={palette.textMuted}
                      />
                    )}

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>
                      Visible To:
                    </Text>
                    <View style={styles.chipRow}>
                      {(
                        [
                          { id: "all", label: "All Students" },
                          { id: "batch", label: "Student Group" },
                          { id: "students", label: "Selected Students" },
                        ] as const
                      ).map((opt) => {
                        const active = targetAudienceMode === opt.id;
                        return (
                          <Pressable
                            key={opt.id}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active
                                  ? palette.surfaceTintIndigo
                                  : palette.surfaceSoft,
                                borderColor: active ? palette.primary : palette.borderStrong,
                              },
                            ]}
                            onPress={() => setTargetAudienceMode(opt.id)}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: active ? palette.primary : palette.textSecondary },
                              ]}
                            >
                              {opt.label}
                            </Text>
                          </Pressable>
                        );
                      })}
                    </View>

                    {targetAudienceMode === "batch" && (
                      <View style={styles.chipRow}>
                        {batches.length === 0 ? (
                          <Text style={[styles.topicMeta, { color: palette.amber }]}>
                            Create a student group above first.
                          </Text>
                        ) : (
                          batches.map((b) => {
                            const active = targetBatchId === b.batchId;
                            return (
                              <Pressable
                                key={b.batchId}
                                style={[
                                  styles.chip,
                                  {
                                    backgroundColor: active ? palette.primary : palette.surfaceSoft,
                                    borderColor: active ? palette.primary : palette.borderStrong,
                                  },
                                ]}
                                onPress={() => setTargetBatchId(b.batchId)}
                              >
                                <Text
                                  style={[
                                    styles.chipText,
                                    { color: active ? "#FFFFFF" : palette.textSecondary },
                                  ]}
                                >
                                  {b.name}
                                </Text>
                              </Pressable>
                            );
                          })
                        )}
                      </View>
                    )}

                    {targetAudienceMode === "students" && (
                      <View style={styles.chipRow}>
                        {students.map((st) => {
                          const chosen = targetStudentUids.includes(st.uid);
                          return (
                            <Pressable
                              key={st.uid}
                              style={[
                                styles.chip,
                                {
                                  backgroundColor: chosen ? palette.primary : palette.surfaceSoft,
                                  borderColor: chosen ? palette.primary : palette.borderStrong,
                                },
                              ]}
                              onPress={() =>
                                toggleUid(targetStudentUids, setTargetStudentUids, st.uid)
                              }
                            >
                              <Text
                                style={[
                                  styles.chipText,
                                  { color: chosen ? "#FFFFFF" : palette.textSecondary },
                                ]}
                              >
                                {chosen ? "✓ " : ""}
                                {st.displayName}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    )}

                    <View style={styles.chipRow}>
                      {(["Beginner", "Intermediate", "Advanced"] as const).map((diff) => {
                        const active = lessonDifficulty === diff;
                        return (
                          <Pressable
                            key={diff}
                            style={[
                              styles.chip,
                              {
                                backgroundColor: active ? palette.navy : palette.surfaceSoft,
                                borderColor: active ? palette.navy : palette.borderStrong,
                              },
                            ]}
                            onPress={() => setLessonDifficulty(diff)}
                          >
                            <Text
                              style={[
                                styles.chipText,
                                { color: active ? "#FFFFFF" : palette.textSecondary },
                              ]}
                            >
                              {diff}
                            </Text>
                          </Pressable>
                        );
                      })}
                      <TextInput
                        style={[
                          styles.minInput,
                          {
                            backgroundColor: palette.surfaceSoft,
                            borderColor: palette.borderStrong,
                            color: palette.text,
                          },
                        ]}
                        value={lessonMinutes}
                        onChangeText={setLessonMinutes}
                        keyboardType="numeric"
                        placeholder="Min"
                        placeholderTextColor={palette.textMuted}
                      />
                    </View>

                    <TextInput
                      style={[
                        styles.input,
                        styles.textArea,
                        {
                          backgroundColor: palette.surfaceSoft,
                          borderColor: palette.borderStrong,
                          color: palette.text,
                        },
                      ]}
                      value={lessonContent}
                      onChangeText={setLessonContent}
                      multiline
                      placeholder="Write lesson material or attach a PDF/PPTX/TXT file below..."
                      placeholderTextColor={palette.textMuted}
                    />

                    <View style={styles.actionRow}>
                      <ScalePressable
                        style={[
                          styles.attachBtn,
                          {
                            backgroundColor: palette.surfaceTintIndigo,
                            borderColor: palette.primary,
                          },
                        ]}
                        onPress={() => void pickLessonAttachment()}
                      >
                        <Ionicons name="attach" size={17} color={palette.primary} />
                        <Text style={[styles.attachBtnText, { color: palette.primary }]}>
                          {attachedFile ? attachedFile.filename : "Attach File"}
                        </Text>
                      </ScalePressable>

                      <ScalePressable
                        style={[styles.publishBtn, { backgroundColor: palette.emeraldDark }]}
                        onPress={() => void handlePublishLesson()}
                      >
                        <Ionicons name="cloud-upload" size={16} color="#FFFFFF" />
                        <Text style={styles.actionText}>
                          {publishingLesson ? "Publishing..." : "Publish Lesson"}
                        </Text>
                      </ScalePressable>
                    </View>
                  </View>
                </FadeSlideIn>
              </>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: { padding: 18, paddingTop: 34, paddingBottom: 46 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  backLinkText: { fontSize: 15, fontWeight: "700" },
  heroBanner: {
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
  statusBox: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginBottom: 12,
  },
  statusText: { fontSize: 12.5, fontWeight: "700", lineHeight: 18 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 12 },
  chip: {
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
  },
  chipText: { fontSize: 12, fontWeight: "700" },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
    ...CardShadow,
  },
  label: { fontSize: 11, fontWeight: "800", marginBottom: 10, letterSpacing: 1 },
  smallLabel: { fontSize: 11.5, fontWeight: "700", marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13,
    marginBottom: 10,
  },
  textArea: { minHeight: 82, textAlignVertical: "top" },
  minInput: {
    width: 68,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 12,
    textAlign: "center",
  },
  primaryBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 12,
    marginBottom: 8,
  },
  batchCard: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 12,
    marginTop: 10,
  },
  batchHeader: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  shareBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 9,
  },
  shareBtnText: { color: "#FFFFFF", fontSize: 11.5, fontWeight: "800" },
  addMemberRow: { flexDirection: "row", gap: 8, marginTop: 10 },
  addMemberInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
  },
  addMemberBtn: {
    paddingHorizontal: 14,
    borderRadius: 9,
    justifyContent: "center",
    alignItems: "center",
  },
  attachBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 5,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 11,
    paddingVertical: 11,
    paddingHorizontal: 10,
  },
  attachBtnText: { fontSize: 12, fontWeight: "700", flexShrink: 1 },
  publishBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderRadius: 11,
    paddingVertical: 11,
  },
  warning: { fontSize: 13, lineHeight: 19, marginBottom: 8 },
  topicTitle: { fontSize: 14, fontWeight: "700" },
  topicMeta: { fontSize: 12, marginTop: 2 },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 12 },
});
