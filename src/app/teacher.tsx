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
import type {
  AIGeneration,
  ClassTrapItem,
  TeacherClassAnalytics,
  Topic,
} from "../types/domain";

const COURSE_LABELS: Record<string, string> = {
  course_networks: "Computer Networks",
  course_cs_ai: "CS, AI & Deep Learning",
  course_databases: "Database Systems & SQL",
  course_calculus_la: "Math for AI",
  course_rn_basics: "Mobile Engineering",
};

interface StudentOption {
  uid: string;
  displayName: string;
  email: string;
}

interface BatchMaterial {
  lessonId: string;
  title: string;
  courseId: string;
  topicId: string;
  difficulty: string;
  attachmentFilename?: string | null;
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
  materials?: BatchMaterial[];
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
  const [analytics, setAnalytics] = useState<TeacherClassAnalytics | null>(null);
  const [drafts, setDrafts] = useState<AIGeneration[]>([]);
  const [classTraps, setClassTraps] = useState<ClassTrapItem[]>([]);
  const [courseTopics, setCourseTopics] = useState<Topic[]>([]);
  const [students, setStudents] = useState<StudentOption[]>(DEFAULT_STUDENT_OPTIONS);
  const [batches, setBatches] = useState<BatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState("");
  const [statusIsError, setStatusIsError] = useState(false);

  // Student Batch creation & direct group file upload state
  const [batchName, setBatchName] = useState("");
  const [selectedBatchUids, setSelectedBatchUids] = useState<string[]>([
    "student_demo_1",
    "student_demo_2",
  ]);
  const [creatingBatch, setCreatingBatch] = useState(false);
  const [uploadingToBatchId, setUploadingToBatchId] = useState<string | null>(null);
  const [addEmailByBatch, setAddEmailByBatch] = useState<Record<string, string>>({});

  // Professor Lesson Upload / Publish state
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
    const allowed = user.assignedCourseIds ?? [];
    if (allowed.length > 0 && !allowed.includes(courseId)) {
      setCourseId(allowed[0]);
    }
  }, [courseId, user.assignedCourseIds, user.uid]);

  function showStatus(msg: string, isError: boolean) {
    setStatusIsError(isError);
    setStatusMsg(msg);
  }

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
      const [classRes, genRes, trapRes, topicsRes, studentsRes, batchesRes] =
        await Promise.allSettled([
          apiClient.request<TeacherClassAnalytics>(`/api/v1/teacher/classes/${courseId}/analytics`, {
            timeoutMs: 45000,
          }),
          apiClient.request<{ generations: AIGeneration[] }>(
            `/api/v1/ai/generations?courseId=${courseId}`,
            { timeoutMs: 45000 }
          ),
          apiClient.request<{ traps: ClassTrapItem[] }>(
            `/api/v1/novel/class-traps?courseId=${courseId}`,
            { timeoutMs: 45000 }
          ),
          getCourseTopics(courseId),
          apiClient.request<{ students: StudentOption[] }>("/api/v1/teacher/students", {
            timeoutMs: 45000,
          }),
          apiClient.request<{ batches: BatchItem[] }>("/api/v1/batches", {
            timeoutMs: 45000,
          }),
        ]);

      if (classRes.status === "fulfilled") {
        setAnalytics(classRes.value);
      }
      if (genRes.status === "fulfilled") {
        setDrafts(genRes.value.generations ?? []);
      }
      if (trapRes.status === "fulfilled") {
        setClassTraps(trapRes.value.traps ?? []);
      }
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

  async function handleCreateBatch() {
    if (!batchName.trim() || creatingBatch) {
      showStatus("Enter a batch name first (e.g., MCA 2026 Batch A).", true);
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
        timeoutMs: 45000,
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
        `Created batch "${created.name}" (${created.memberCount} students). Invite code: ${created.inviteCode}`,
        false
      );
      await loadTeacherData();
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 404) {
        showStatus(
          "Backend needs latest code deployed (git push origin main) so /api/v1/batches is live.",
          true
        );
      } else {
        showStatus(err instanceof Error ? err.message : "Could not create batch.", true);
      }
    } finally {
      setCreatingBatch(false);
    }
  }

  async function handleAddStudentEmail(batchId: string) {
    const email = (addEmailByBatch[batchId] ?? "").trim();
    if (!email) return;
    try {
      const updated = await apiClient.request<BatchItem>(
        `/api/v1/batches/${batchId}/members`,
        {
          method: "POST",
          timeoutMs: 20000,
          body: { addEmails: [email] },
        }
      );
      setAddEmailByBatch((prev) => ({ ...prev, [batchId]: "" }));
      setBatches((prev) => prev.map((b) => (b.batchId === batchId ? updated : b)));
      showStatus(`Added student to "${updated.name}".`, false);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Could not add student.", true);
    }
  }

  async function handleUploadFileToBatch(batch: BatchItem) {
    if (uploadingToBatchId) return;
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        base64: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) return;

      setUploadingToBatchId(batch.batchId);
      const asset = picked.assets[0];
      const fileBase64 = await readPickedAssetAsBase64(asset, picked.output?.[0] ?? null);
      const res = await apiClient.request<{ uploaded: boolean; batch: BatchItem }>(
        `/api/v1/batches/${batch.batchId}/files`,
        {
          method: "POST",
          timeoutMs: 35000,
          body: {
            filename: asset.name || "group_notes.txt",
            mimeType: asset.mimeType || "application/octet-stream",
            fileBase64,
            title: asset.name || "Group Study Notes",
          },
        }
      );
      setBatches((prev) => prev.map((b) => (b.batchId === batch.batchId ? res.batch : b)));
      showStatus(
        `Uploaded "${asset.name}" to group "${batch.name}" — now visible on students' profile & lessons!`,
        false
      );
    } catch (err) {
      showStatus(
        err instanceof Error ? err.message : "Could not upload file to batch.",
        true
      );
    } finally {
      setUploadingToBatchId(null);
    }
  }

  async function shareInvite(batch: BatchItem) {
    const text = `Join "${batch.name}" on LEARNMIND AI!\nInvite Code: ${batch.inviteCode}\nLink: ${batch.inviteLink}`;
    try {
      if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showStatus(`Copied invite link for "${batch.name}" (${batch.inviteCode})!`, false);
        return;
      }
      await Share.share({ message: text, title: `Join ${batch.name}` });
    } catch {
      showStatus(`Share Code: ${batch.inviteCode} (${batch.inviteLink})`, false);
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
      showStatus(`Attached "${asset.name}" to lesson.`, false);
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Could not attach file.", true);
    }
  }

  async function handlePublishLesson() {
    if (!lessonTitle.trim() || publishingLesson) {
      showStatus("Enter a lesson title before publishing.", true);
      return;
    }
    const isCreatingNewTopic = selectedTopicId === "__new__" || newTopicTitle.trim().length > 0;
    if (selectedTopicId === "__new__" && !newTopicTitle.trim()) {
      showStatus("Enter a name for the new topic.", true);
      return;
    }
    if (!lessonContent.trim() && !attachedFile) {
      showStatus("Write lesson content or attach a PDF/PPTX/TXT/MD file.", true);
      return;
    }

    setPublishingLesson(true);
    setStatusMsg("");
    try {
      const res = await apiClient.request<{
        published: boolean;
        lesson: { title: string };
        questionsCreated?: number;
      }>("/api/v1/teacher/lessons", {
        method: "POST",
        timeoutMs: 50000,
        body: {
          courseId,
          topicId: isCreatingNewTopic ? "__new__" : selectedTopicId || "__new__",
          newTopicTitle: isCreatingNewTopic ? newTopicTitle.trim() : undefined,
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
      });
      setLessonTitle("");
      setNewTopicTitle("");
      setLessonContent("");
      setAttachedFile(null);
      showStatus(
        `Published lesson "${res.lesson.title}" with ${res.questionsCreated ?? 5} tailored topic quiz questions!`,
        false
      );
      await loadTeacherData();
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Failed to publish lesson.", true);
    } finally {
      setPublishingLesson(false);
    }
  }

  async function reviewDraft(genId: string, decision: "approved" | "rejected") {
    try {
      await apiClient.request(`/api/v1/ai/generations/${genId}/review`, {
        method: "POST",
        body: { decision, notes: `Reviewed by ${user.displayName}` },
      });
      showStatus(
        decision === "approved"
          ? "Quiz published to student practice bank."
          : "Quiz draft declined.",
        false
      );
      await loadTeacherData();
    } catch (err) {
      showStatus(err instanceof Error ? err.message : "Review failed.", true);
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
            <Text style={styles.heroEyebrow}>FACULTY WORKSPACE · BATCHES &amp; LESSONS</Text>
            <Text style={styles.heading}>Professor Dashboard</Text>
            <Text style={styles.subtitle}>
              {user.role === "teacher" || user.role === "admin"
                ? `Signed in as ${user.displayName} · Publish lessons, manage batches & approve quizzes`
                : "Class analytics, batch groups, and lesson publishing for professors"}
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
              Professor access is required to publish lessons, manage batches, and approve quizzes.
              Switch to a professor profile below:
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
            <View style={styles.chipRow}>
              {(user.assignedCourseIds.length > 0
                ? user.assignedCourseIds
                : ["course_networks", "course_cs_ai", "course_databases"]
              ).map((cid) => (
                <Pressable
                  key={cid}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: courseId === cid ? palette.primary : palette.surface,
                      borderColor: courseId === cid ? palette.primary : palette.borderStrong,
                    },
                  ]}
                  onPress={() => setCourseId(cid)}
                >
                  <Text
                    style={[
                      styles.chipText,
                      { color: courseId === cid ? "#FFFFFF" : palette.textSecondary },
                    ]}
                  >
                    {COURSE_LABELS[cid] ?? cid}
                  </Text>
                </Pressable>
              ))}
            </View>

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
                {/* 1. Student Batches, Invite Links & Shared Files */}
                <FadeSlideIn delay={50}>
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.label, { color: palette.primary }]}>
                      STUDENT GROUPS / BATCHES &amp; INVITE LINKS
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
                      placeholder="New Batch Name (e.g., MCA 2026 - Batch A)"
                      placeholderTextColor={palette.textMuted}
                    />

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>
                      Select Students to Add:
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
                        {creatingBatch ? "Creating Batch..." : "Create Batch & Generate Invite Link"}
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
                              {b.name} ({b.memberCount} students)
                            </Text>
                            <Text style={[styles.topicMeta, { color: palette.textMuted }]}>
                              Invite Code: {b.inviteCode} · Link: {b.inviteLink}
                            </Text>
                            <Text style={[styles.topicMeta, { color: palette.textSecondary }]}>
                              Members: {b.members.map((m) => m.displayName).join(", ") || "None yet"}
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
                            placeholder="Add student by email (e.g., samir@learnmind.edu)"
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

                        <ScalePressable
                          style={[
                            styles.uploadGroupBtn,
                            {
                              backgroundColor: palette.surfaceTintIndigo,
                              borderColor: palette.primary,
                            },
                          ]}
                          onPress={() => void handleUploadFileToBatch(b)}
                        >
                          <Ionicons name="cloud-upload-outline" size={15} color={palette.primary} />
                          <Text style={[styles.attachBtnText, { color: palette.primary }]}>
                            {uploadingToBatchId === b.batchId
                              ? "Uploading to Group..."
                              : "Upload Study File to This Group"}
                          </Text>
                        </ScalePressable>

                        {(b.materials?.length ?? 0) > 0 && (
                          <View style={{ marginTop: 8, gap: 4 }}>
                            <Text style={[styles.smallLabel, { color: palette.primary, marginBottom: 2 }]}>
                              Shared in Group ({b.materials?.length}):
                            </Text>
                            {b.materials?.map((mat) => (
                              <Text
                                key={mat.lessonId}
                                style={[styles.topicMeta, { color: palette.textSecondary }]}
                                numberOfLines={1}
                              >
                                • {mat.title}
                                {mat.attachmentFilename ? ` (${mat.attachmentFilename})` : ""}
                              </Text>
                            ))}
                          </View>
                        )}
                      </View>
                    ))}
                  </View>
                </FadeSlideIn>

                {/* 2. Upload / Publish Lesson with Topic & Batch/Student Targeting */}
                <FadeSlideIn delay={90}>
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.label, { color: palette.primary }]}>
                      UPLOAD LESSON FOR TOPIC, BATCH OR STUDENTS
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
                      placeholder="Lesson Title (e.g., BGP Interdomain Routing)"
                      placeholderTextColor={palette.textMuted}
                    />

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>
                      Choose Topic (or Create New Topic):
                    </Text>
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
                        placeholder="Enter New Topic Name"
                        placeholderTextColor={palette.textMuted}
                      />
                    )}

                    <Text style={[styles.smallLabel, { color: palette.textMuted }]}>
                      Assign Lesson Audience:
                    </Text>
                    <View style={styles.chipRow}>
                      {(
                        [
                          { id: "all", label: "All Course Students" },
                          { id: "batch", label: "Specific Batch" },
                          { id: "students", label: "Specific Students" },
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
                            Create a batch above first to assign a lesson to it.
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
                      placeholder="Write lesson material or notes (or attach a PDF/PPTX/TXT file below)..."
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
                          {attachedFile ? attachedFile.filename : "Attach PDF/PPTX/Notes"}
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

                {/* 3. Class Overview (Restored) */}
                <View
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.label, { color: palette.primary }]}>
                    {(analytics?.courseTitle ?? COURSE_LABELS[courseId] ?? "Course").toUpperCase()} ·
                    CLASS OVERVIEW
                  </Text>
                  <View style={styles.kpiRow}>
                    <View
                      style={[
                        styles.kpiBox,
                        { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                      ]}
                    >
                      <Text style={[styles.kpiVal, { color: palette.primary }]}>
                        {analytics?.enrolledStudents ?? 2}
                      </Text>
                      <Text style={[styles.kpiLbl, { color: palette.textMuted }]}>Students</Text>
                    </View>
                    <View
                      style={[
                        styles.kpiBox,
                        { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                      ]}
                    >
                      <Text style={[styles.kpiVal, { color: palette.primary }]}>
                        {analytics?.assessmentAttempts ?? 3}
                      </Text>
                      <Text style={[styles.kpiLbl, { color: palette.textMuted }]}>Quizzes</Text>
                    </View>
                    <View
                      style={[
                        styles.kpiBox,
                        { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                      ]}
                    >
                      <Text style={[styles.kpiVal, { color: palette.primary }]}>
                        {analytics?.pendingAIDrafts ??
                          drafts.filter((d) => d.status === "draft").length}
                      </Text>
                      <Text style={[styles.kpiLbl, { color: palette.textMuted }]}>
                        Pending Quizzes
                      </Text>
                    </View>
                  </View>

                  <Text style={[styles.rosterLine, { color: palette.textSecondary }]}>
                    Active Students: {students.map((s) => s.displayName).join(", ") || "Mandev, Samir"}
                  </Text>

                  {analytics?.topicSummaries.map((t) => (
                    <View
                      key={t.topicId}
                      style={[styles.topicRow, { borderTopColor: palette.border }]}
                    >
                      <Text style={[styles.topicTitle, { color: palette.text }]}>{t.title}</Text>
                      <Text style={[styles.topicMeta, { color: palette.textMuted }]}>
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
                  <View
                    style={[
                      styles.card,
                      { backgroundColor: palette.surface, borderColor: palette.border },
                    ]}
                  >
                    <Text style={[styles.label, { color: palette.primary }]}>
                      TOP ANONYMIZED CLASS MISCONCEPTION TRAPS
                    </Text>
                    {classTraps.map((tr) => (
                      <View
                        key={tr.trapId}
                        style={[styles.topicRow, { borderTopColor: palette.border }]}
                      >
                        <Text style={[styles.topicTitle, { color: palette.text }]}>
                          {tr.topicTitle} · {tr.mistakeFrequencyPct}% trap rate
                        </Text>
                        <Text style={[styles.topicMeta, { color: palette.textMuted }]}>
                          {tr.flawedClaim}
                        </Text>
                      </View>
                    ))}
                  </View>
                )}

                <View
                  style={[
                    styles.card,
                    { backgroundColor: palette.surface, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.label, { color: palette.primary }]}>
                    AI QUIZ APPROVAL QUEUE
                  </Text>
                  {drafts.length === 0 ? (
                    <Text style={[styles.meta, { color: palette.textMuted }]}>
                      All quiz drafts for this subject have been reviewed.
                    </Text>
                  ) : (
                    drafts.map((g) => (
                      <View
                        key={g.generationId}
                        style={[styles.draftBox, { borderTopColor: palette.border }]}
                      >
                        <Text style={[styles.topicTitle, { color: palette.text }]}>
                          AI Quiz Draft · {g.status.toUpperCase()}
                        </Text>
                        <Text style={[styles.topicMeta, { color: palette.textMuted }]}>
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
  uploadGroupBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    borderWidth: 1,
    borderStyle: "dashed",
    borderRadius: 10,
    paddingVertical: 9,
    marginTop: 10,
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
  kpiRow: { flexDirection: "row", gap: 8, marginBottom: 10 },
  kpiBox: {
    flex: 1,
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    alignItems: "center",
  },
  kpiVal: { fontSize: 20, fontWeight: "bold" },
  kpiLbl: { fontSize: 11, marginTop: 2 },
  rosterLine: { fontSize: 12, fontWeight: "600", marginBottom: 8 },
  meta: { fontSize: 12, marginBottom: 4 },
  topicRow: { paddingVertical: 8, borderTopWidth: 1 },
  topicTitle: { fontSize: 14, fontWeight: "700" },
  topicMeta: { fontSize: 12, marginTop: 2 },
  draftBox: { paddingVertical: 10, borderTopWidth: 1 },
  actionRow: { flexDirection: "row", gap: 10, marginTop: 8 },
  actionBtn: { flex: 1, paddingVertical: 10, borderRadius: 9, alignItems: "center" },
  actionText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 12 },
});
