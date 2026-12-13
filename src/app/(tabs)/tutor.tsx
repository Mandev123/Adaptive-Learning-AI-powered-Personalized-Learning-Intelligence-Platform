import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn } from "../../components/MotionPrimitives";
import { getCourseTopics } from "../../config/lessonService";
import { AppPalette, CardShadow, HeroShadow } from "../../constants/theme";
import { useAuth } from "../../context/AuthContext";
import { useThemeMode } from "../../context/ThemeContext";
import { apiClient } from "../../services/apiClient";
import type {
  AIGeneration,
  ClassTrapItem,
  ExplanationLevel,
  SyllabusGapResponse,
  TutorChatResponse,
} from "../../types/domain";

type ChatTurn = {
  id: string;
  role: "user" | "assistant";
  text: string;
  attachmentName?: string;
  sources?: TutorChatResponse["sources"];
};

type StoredDocument = {
  documentId: string;
  filename: string;
  courseId: string;
  topicId?: string | null;
  pageCount: number;
  chunkCount: number;
  status: string;
  createdAt?: string;
};

const DEFAULT_TOPIC_OPTIONS = [
  { c: "course_networks", t: "topic_ip_subnetting", label: "CIDR Subnetting" },
  { c: "course_networks", t: "topic_tcp_congestion", label: "TCP Congestion" },
  { c: "course_cs_ai", t: "topic_machine_learning", label: "Machine Learning" },
  { c: "course_databases", t: "topic_db_indexing", label: "DB Indexing" },
  { c: "course_calculus_la", t: "topic_math_eigen", label: "SVD & Eigenvalues" },
];

export default function TutorScreen() {
  const router = useRouter();
  const { backendOnline, user, refreshSession } = useAuth();
  const { palette, isDark } = useThemeMode();
  const firstName = user.displayName.split(" ")[0] || "Mandev";

  const [topicOptions, setTopicOptions] = useState(DEFAULT_TOPIC_OPTIONS);
  const [courseId, setCourseId] = useState("course_networks");
  const [topicId, setTopicId] = useState("topic_ip_subnetting");
  const [level, setLevel] = useState<ExplanationLevel>(
    user.preferences?.explanationLevel ?? "intermediate"
  );

  // Real-time AI Assistant Chat
  const [question, setQuestion] = useState("");
  const [attachedChatDoc, setAttachedChatDoc] = useState<StoredDocument | null>(null);
  const [attachingChatFile, setAttachingChatFile] = useState(false);
  const [messages, setMessages] = useState<ChatTurn[]>([
    {
      id: "welcome",
      role: "assistant",
      text: `Hi ${firstName}! I am your AI Tutor & Learning Assistant. Ask me any question, tap the paperclip in the text box to attach a file, or create a quiz below.`,
    },
  ]);
  const [asking, setAsking] = useState(false);

  // Easy Quiz Creator (Prompt OR Uploaded File in Database)
  const [quizPrompt, setQuizPrompt] = useState("");
  const [documents, setDocuments] = useState<StoredDocument[]>([]);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [noteStatus, setNoteStatus] = useState("");
  const [noteIsError, setNoteIsError] = useState(false);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [deletingDocId, setDeletingDocId] = useState<string | null>(null);
  const [creatingQuiz, setCreatingQuiz] = useState(false);
  const [generatedDraft, setGeneratedDraft] = useState<AIGeneration | null>(null);
  const [checkingGaps, setCheckingGaps] = useState(false);
  const [syllabusGaps, setSyllabusGaps] = useState<SyllabusGapResponse | null>(null);
  const [classTraps, setClassTraps] = useState<ClassTrapItem[]>([]);
  const [trapChoice, setTrapChoice] = useState<Record<string, string>>({});
  const [trapFeedback, setTrapFeedback] = useState<
    Record<string, { isCorrect: boolean; explanation: string }>
  >({});

  const loadDocuments = useCallback(async () => {
    if (!backendOnline) return;
    try {
      const [docRes, trapRes, topicsRes] = await Promise.all([
        apiClient.request<{ documents: StoredDocument[] }>("/api/v1/documents"),
        apiClient.request<{ traps: ClassTrapItem[] }>(
          `/api/v1/novel/class-traps?courseId=${courseId}`
        ),
        getCourseTopics(courseId),
      ]);
      setDocuments(docRes.documents);
      setSelectedDocId((prev) => {
        if (prev && docRes.documents.some((d) => d.documentId === prev)) return prev;
        return docRes.documents[0]?.documentId ?? null;
      });
      setClassTraps(trapRes.traps ?? []);
      const extraTopics = (topicsRes.topics ?? []).map((tp) => ({
        c: tp.courseId,
        t: tp.topicId,
        label: tp.title,
      }));
      const merged = [...DEFAULT_TOPIC_OPTIONS];
      for (const item of extraTopics) {
        if (!merged.some((m) => m.t === item.t)) {
          merged.push(item);
        }
      }
      setTopicOptions(merged);
    } catch {
      // ignore quietly
    }
  }, [backendOnline, courseId]);

  useFocusEffect(
    useCallback(() => {
      void loadDocuments();
    }, [loadDocuments])
  );

  async function readUriAsBase64(uri: string): Promise<string> {
    const response = await fetch(uri);
    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
        } else {
          reject(new Error("Could not read file bytes"));
        }
      };
      reader.onerror = () => reject(new Error("Failed to read selected file"));
      reader.readAsDataURL(blob);
    });
  }

  async function uploadPickedAssetToDatabase(
    asset: DocumentPicker.DocumentPickerAsset,
    webFileFallback?: File | null
  ): Promise<StoredDocument> {
    if (!apiClient.getToken()) {
      await refreshSession();
    }

    const fileName = asset.name || "uploaded_file";
    const fileMime = asset.mimeType || "application/octet-stream";

    const formData = new FormData();
    if (Platform.OS === "web") {
      const webFile =
        asset.file ??
        webFileFallback ??
        (asset.uri ? await (await fetch(asset.uri)).blob() : null);
      if (!webFile) {
        throw new Error("Selected file data could not be read on web.");
      }
      formData.append("file", webFile, fileName);
    } else {
      formData.append("file", {
        uri: asset.uri,
        name: fileName,
        type: fileMime,
      } as unknown as Blob);
    }
    formData.append("courseId", courseId);
    formData.append("topicId", topicId);
    formData.append("visibility", "private");

    let doc: StoredDocument;
    try {
      doc = await apiClient.request<StoredDocument>("/api/v1/documents", {
        method: "POST",
        formData,
        timeoutMs: 35000,
      });
    } catch (multipartErr) {
      // Mobile React Native FormData fallback via JSON base64 upload
      if (Platform.OS === "web") {
        throw multipartErr;
      }
      const b64Payload =
        asset.base64 ?? (asset.uri ? await readUriAsBase64(asset.uri) : "");
      if (!b64Payload) {
        throw multipartErr;
      }
      doc = await apiClient.request<StoredDocument>("/api/v1/documents/base64", {
        method: "POST",
        timeoutMs: 35000,
        body: {
          filename: fileName,
          mimeType: fileMime,
          base64Content: b64Payload,
          courseId,
          topicId,
          visibility: "private",
        },
      });
    }

    setSelectedDocId(doc.documentId);
    await loadDocuments();
    return doc;
  }

  async function pickAndAttachToChat() {
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        base64: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) {
        return;
      }
      setAttachingChatFile(true);
      const doc = await uploadPickedAssetToDatabase(
        picked.assets[0],
        picked.output?.[0] ?? null
      );
      setAttachedChatDoc(doc);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text: `Could not attach file: ${err instanceof Error ? err.message : "Upload failed"}`,
        },
      ]);
    } finally {
      setAttachingChatFile(false);
    }
  }

  async function askTutor(customPrompt?: string) {
    const activeAttachment = customPrompt ? null : attachedChatDoc;
    const rawTrimmed = (customPrompt ?? question).trim();
    if (!rawTrimmed && !activeAttachment) return;
    const trimmed =
      rawTrimmed ||
      `Summarize and explain "${activeAttachment?.filename ?? "attached file"}".`;
    if (!customPrompt) {
      setQuestion("");
      setAttachedChatDoc(null);
    }

    const nextHistory = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setMessages((prev) => [
      ...prev,
      {
        id: `u_${Date.now()}`,
        role: "user",
        text: trimmed,
        attachmentName: activeAttachment?.filename,
      },
    ]);

    if (!backendOnline) {
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: `Offline Study Preview: Reconnect to ask the AI Assistant live questions on "${trimmed}" or search your uploaded notes.`,
        },
      ]);
      return;
    }

    setAsking(true);
    try {
      const res = await apiClient.request<TutorChatResponse>("/api/v1/tutor/chat", {
        method: "POST",
        timeoutMs: 25000,
        body: {
          question: trimmed,
          courseId,
          topicId,
          documentId: activeAttachment?.documentId,
          explanationLevel: level,
          mode: "assistant",
          history: nextHistory,
        },
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: res.answer,
          sources: res.sources,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e_${Date.now()}`,
          role: "assistant",
          text: `Could not reach AI Assistant: ${err instanceof Error ? err.message : "Unknown error"}`,
        },
      ]);
    } finally {
      setAsking(false);
    }
  }

  async function pickAndUploadDocument() {
    setNoteStatus("");
    setNoteIsError(false);
    try {
      const picked = await DocumentPicker.getDocumentAsync({
        type: "*/*",
        copyToCacheDirectory: true,
        base64: false,
      });
      if (picked.canceled || !picked.assets || picked.assets.length === 0) {
        return;
      }

      const asset = picked.assets[0];
      setUploadingFile(true);
      setNoteStatus(`Uploading ${asset.name} to database...`);

      const doc = await uploadPickedAssetToDatabase(
        asset,
        picked.output?.[0] ?? null
      );
      setNoteIsError(false);
      setNoteStatus(
        `Uploaded "${doc.filename}" to database (${doc.chunkCount} sections ready).`
      );
    } catch (err) {
      setNoteIsError(true);
      setNoteStatus(
        err instanceof Error
          ? `Upload error: ${err.message}`
          : "File upload failed. Check backend connection."
      );
    } finally {
      setUploadingFile(false);
    }
  }

  async function createQuizFromPrompt(overridePrompt?: string) {
    const cleanPrompt = (overridePrompt ?? quizPrompt).trim();
    if (!cleanPrompt) {
      setNoteStatus("Enter a topic or prompt first (e.g., 'TCP Congestion Control').");
      return;
    }
    if (!backendOnline) {
      setNoteStatus("Connect to backend to generate quizzes.");
      return;
    }

    setCreatingQuiz(true);
    setNoteStatus(`AI Assistant is creating a quiz for "${cleanPrompt}"...`);
    try {
      const gen = await apiClient.request<AIGeneration>("/api/v1/ai/generate-quiz", {
        method: "POST",
        timeoutMs: 25000,
        body: {
          courseId,
          topicId,
          prompt: cleanPrompt,
          numMcq: 3,
          numTrueFalse: 2,
          numFlashcards: 2,
        },
      });
      setGeneratedDraft(gen);
      setNoteIsError(false);
      setNoteStatus("Quiz created! Tap Practice This Quiz Now below.");
    } catch (err) {
      setNoteIsError(true);
      setNoteStatus(err instanceof Error ? err.message : "Could not generate quiz.");
    } finally {
      setCreatingQuiz(false);
    }
  }

  async function checkSelectedNoteSyllabusGaps() {
    if (!backendOnline) {
      setNoteIsError(true);
      setNoteStatus("Connect to backend to compare notes against the syllabus.");
      return;
    }
    const chosenDoc = documents.find((d) => d.documentId === selectedDocId);
    if (!chosenDoc) {
      setNoteIsError(true);
      setNoteStatus("Upload or select a saved note first.");
      return;
    }
    setCheckingGaps(true);
    try {
      const gaps = await apiClient.request<SyllabusGapResponse>(
        `/api/v1/documents/${chosenDoc.documentId}/syllabus-gaps`,
        {
          method: "POST",
          body: { courseId: chosenDoc.courseId || courseId },
        }
      );
      setSyllabusGaps(gaps);
    } catch (err) {
      setNoteIsError(true);
      setNoteStatus(err instanceof Error ? err.message : "Could not analyze syllabus gaps.");
    } finally {
      setCheckingGaps(false);
    }
  }

  async function submitTrapChoice(trap: ClassTrapItem, chosenOption: string) {
    setTrapChoice((prev) => ({ ...prev, [trap.trapId]: chosenOption }));
    if (!backendOnline) {
      const ok = chosenOption.trim().toLowerCase() === trap.correctOption.trim().toLowerCase();
      setTrapFeedback((prev) => ({
        ...prev,
        [trap.trapId]: { isCorrect: ok, explanation: trap.explanation },
      }));
      return;
    }
    try {
      const res = await apiClient.request<{ isCorrect: boolean; explanation: string }>(
        "/api/v1/novel/class-traps/check",
        {
          method: "POST",
          body: { courseId, trapId: trap.trapId, chosenOption },
        }
      );
      setTrapFeedback((prev) => ({ ...prev, [trap.trapId]: res }));
    } catch {
      const ok = chosenOption.trim().toLowerCase() === trap.correctOption.trim().toLowerCase();
      setTrapFeedback((prev) => ({
        ...prev,
        [trap.trapId]: { isCorrect: ok, explanation: trap.explanation },
      }));
    }
  }

  async function createQuizFromSelectedNote() {
    if (!backendOnline) {
      setNoteStatus("Connect to backend to generate quizzes from saved notes.");
      return;
    }

    const chosenDoc = documents.find((d) => d.documentId === selectedDocId);
    if (!chosenDoc) {
      setNoteStatus("Upload or select a saved note first.");
      return;
    }

    setCreatingQuiz(true);
    setNoteStatus(`AI Assistant is creating a quiz from "${chosenDoc.filename}"...`);

    try {
      const gen = await apiClient.request<AIGeneration>("/api/v1/ai/generate-quiz", {
        method: "POST",
        timeoutMs: 25000,
        body: {
          courseId: chosenDoc.courseId,
          topicId: chosenDoc.topicId ?? topicId,
          documentId: chosenDoc.documentId,
          numMcq: 3,
          numTrueFalse: 2,
          numFlashcards: 2,
        },
      });
      setGeneratedDraft(gen);
      setNoteStatus(
        `Quiz ready from "${chosenDoc.filename}"! Tap Practice This Quiz Now below.`
      );
    } catch (err) {
      setNoteStatus(err instanceof Error ? err.message : "Could not generate quiz.");
    } finally {
      setCreatingQuiz(false);
    }
  }

  async function deleteDocument(doc: StoredDocument) {
    if (deletingDocId) return;
    setDeletingDocId(doc.documentId);
    setNoteStatus("");
    try {
      if (backendOnline) {
        await apiClient.request<{ deleted: boolean }>(
          `/api/v1/documents/${doc.documentId}`,
          { method: "DELETE" }
        );
      }
      const nextDocs = documents.filter((d) => d.documentId !== doc.documentId);
      setDocuments(nextDocs);
      if (selectedDocId === doc.documentId) {
        setSelectedDocId(nextDocs[0]?.documentId ?? null);
        setSyllabusGaps(null);
      }
      if (attachedChatDoc?.documentId === doc.documentId) {
        setAttachedChatDoc(null);
      }
      setNoteIsError(false);
      setNoteStatus(`Deleted "${doc.filename}".`);
    } catch (err) {
      setNoteIsError(true);
      setNoteStatus(err instanceof Error ? err.message : "Could not delete note.");
    } finally {
      setDeletingDocId(null);
    }
  }

  function launchGeneratedQuiz() {
    if (!generatedDraft) return;
    const chosenDoc = documents.find((d) => d.documentId === generatedDraft.documentId);
    const combined = [
      ...(generatedDraft.payload.mcqs ?? []).map((q) => ({
        questionId: q.questionId,
        courseId: generatedDraft.courseId,
        topicId: generatedDraft.topicId ?? topicId,
        questionType: "mcq",
        prompt: q.prompt,
        options: q.options ?? [q.correctAnswer, "Throughput", "Latency", "Bandwidth"],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation ?? "Generated by your AI Assistant.",
        difficulty: q.difficulty ?? "Intermediate",
        difficultyBand: "intermediate",
      })),
      ...(generatedDraft.payload.trueFalse ?? []).map((q) => ({
        questionId: q.questionId,
        courseId: generatedDraft.courseId,
        topicId: generatedDraft.topicId ?? topicId,
        questionType: "true_false",
        prompt: q.prompt,
        options: q.options ?? ["True", "False"],
        correctAnswer: q.correctAnswer,
        explanation: q.explanation ?? "Generated by your AI Assistant.",
        difficulty: q.difficulty ?? "Beginner",
        difficultyBand: "basic",
      })),
    ];

    router.push({
      pathname: "/quiz",
      params: {
        title: chosenDoc
          ? `Quiz: ${chosenDoc.filename}`
          : quizPrompt.trim()
            ? `Quiz: ${quizPrompt.trim()}`
            : "AI Assistant Quiz",
        courseId: generatedDraft.courseId,
        topicId: generatedDraft.topicId ?? topicId,
        customQuestionsJson: JSON.stringify(combined),
      },
    });
  }

  return (
    <View style={[styles.container, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Hero Banner */}
        <FadeSlideIn delay={0}>
          <View style={[styles.heroBanner, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={{ flex: 1 }}>
              <Text style={styles.heroEyebrow}>AI TUTOR &amp; ASSISTANT</Text>
              <Text style={styles.heading}>Hello, {user.displayName}</Text>
              <Text style={styles.subtitle}>
                Ask any study question or create a custom quiz from a prompt or uploaded notes.
              </Text>
            </View>
          </View>
        </FadeSlideIn>

      {/* Topic & Explanation Level */}
      <View
        style={[
          styles.controlsCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.label, { color: palette.textMuted }]}>ACTIVE SUBJECT CONTEXT</Text>
        <View style={styles.chipRow}>
          {topicOptions.map((item) => {
            const active = topicId === item.t;
            return (
              <Pressable
                key={item.t}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => {
                  setCourseId(item.c);
                  setTopicId(item.t);
                }}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <Text style={[styles.label, { marginTop: 12 }]}>EXPLANATION STYLE</Text>
        <View style={styles.chipRow}>
          {(["beginner", "intermediate", "advanced"] as ExplanationLevel[]).map((lv) => (
            <Pressable
              key={lv}
              style={[styles.chip, level === lv && styles.chipActive]}
              onPress={() => setLevel(lv)}
            >
              <Text style={[styles.chipText, level === lv && styles.chipTextActive]}>
                {lv[0].toUpperCase() + lv.slice(1)}
              </Text>
            </Pressable>
          ))}
        </View>
      </View>

      {/* Real-Time Chat */}
      <View
        style={[
          styles.chatBox,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.label, { color: palette.textMuted }]}>ASK AI ASSISTANT</Text>
        {messages.map((m) => (
          <View
            key={m.id}
            style={[
              styles.bubble,
              m.role === "user" ? styles.userBubble : styles.assistantBubble,
            ]}
          >
            {m.attachmentName && (
              <View style={styles.bubbleAttachment}>
                <Ionicons
                  name="attach"
                  size={13}
                  color={m.role === "user" ? "#E0E7FF" : "#4F46E5"}
                />
                <Text
                  style={[
                    styles.bubbleAttachmentText,
                    m.role === "user" && { color: "#E0E7FF" },
                  ]}
                  numberOfLines={1}
                >
                  {m.attachmentName}
                </Text>
              </View>
            )}
            <Text
              style={[
                styles.bubbleText,
                m.role === "user" && { color: "#FFFFFF" },
              ]}
            >
              {m.text}
            </Text>
            {m.sources && m.sources.length > 0 && (
              <View style={styles.sourcesWrap}>
                <Text style={styles.sourcesLabel}>Referenced Notes:</Text>
                {m.sources.map((s) => (
                  <Text key={s.chunkId} style={styles.sourceItem}>
                    • {s.filename} ({s.pageOrSlide})
                  </Text>
                ))}
              </View>
            )}
          </View>
        ))}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={{ marginBottom: 8 }}
          contentContainerStyle={{ gap: 6 }}
        >
          {[
            "How many usable hosts are in a /26 CIDR subnet?",
            "Explain TCP Slow Start and AIMD",
            "What is the difference between SQL INNER and LEFT JOIN?",
            "Explain recursion with a simple example",
          ].map((prompt) => (
            <Pressable
              key={prompt}
              style={styles.quickPrompt}
              onPress={() => void askTutor(prompt)}
            >
              <Text style={styles.quickPromptText}>{prompt}</Text>
            </Pressable>
          ))}
        </ScrollView>

        {asking && <ActivityIndicator color="#4F46E5" style={{ marginVertical: 10 }} />}

        {attachedChatDoc && (
          <View style={styles.attachedChipRow}>
            <View style={styles.attachedChip}>
              <Ionicons name="document-attach-outline" size={14} color="#4F46E5" />
              <Text style={styles.attachedChipText} numberOfLines={1}>
                {attachedChatDoc.filename}
              </Text>
              <Pressable onPress={() => setAttachedChatDoc(null)} hitSlop={8}>
                <Ionicons name="close-circle" size={16} color="#64748B" />
              </Pressable>
            </View>
          </View>
        )}

        <View style={styles.inputRow}>
          <View
            style={[
              styles.inputWrap,
              { backgroundColor: palette.surfaceSoft, borderColor: palette.borderStrong },
            ]}
          >
            <Pressable
              style={styles.attachIconBtn}
              disabled={attachingChatFile}
              onPress={() => void pickAndAttachToChat()}
              accessibilityLabel="Attach file"
            >
              {attachingChatFile ? (
                <ActivityIndicator size="small" color={palette.primary} />
              ) : (
                <Ionicons name="attach" size={19} color={palette.primary} />
              )}
            </Pressable>
            <TextInput
              style={[styles.inputInner, { color: palette.text }]}
              value={question}
              onChangeText={setQuestion}
              placeholder={
                attachedChatDoc
                  ? `Ask about ${attachedChatDoc.filename}...`
                  : "Ask AI Assistant anything..."
              }
              placeholderTextColor={palette.textMuted}
            />
          </View>
          <Pressable style={styles.sendBtn} onPress={() => void askTutor()}>
            <Ionicons name="send" size={18} color="#FFFFFF" />
          </Pressable>
        </View>
      </View>

      {/* Easy Quiz Maker (By Prompt OR From Uploaded Notes) */}
      <View
        style={[
          styles.controlsCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <View style={styles.quizGenHeader}>
          <Text style={[styles.quizGenTitle, { color: palette.text }]}>Easy Quiz Maker</Text>
        </View>
        <Text style={[styles.quizGenSub, { color: palette.textMuted }]}>
          Create a custom quiz instantly by typing a prompt or choosing an uploaded file.
        </Text>

        {/* Option 1: Make Quiz with Prompt */}
        <Text style={[styles.label, { color: palette.primary }]}>CREATE QUIZ WITH A PROMPT</Text>
        <TextInput
          style={[
            styles.textField,
            {
              marginBottom: 8,
              backgroundColor: palette.surfaceSoft,
              borderColor: palette.borderStrong,
              color: palette.text,
            },
          ]}
          value={quizPrompt}
          onChangeText={setQuizPrompt}
          placeholder="e.g., Quiz me on TCP Congestion Control and CIDR Subnetting"
          placeholderTextColor={palette.textMuted}
        />
        <Pressable
          style={[styles.promptQuizBtn, creatingQuiz && { opacity: 0.7 }]}
          disabled={creatingQuiz}
          onPress={() => void createQuizFromPrompt()}
        >
          <Ionicons name="flash" size={16} color="#FFFFFF" />
          <Text style={styles.actionBtnText}>
            {creatingQuiz ? "Creating Quiz..." : "Create Quiz from Prompt"}
          </Text>
        </Pressable>

        {/* Option 2: Upload Any File & Select from Database */}
        <Text style={[styles.label, { marginTop: 18, color: palette.primary }]}>
          OR UPLOAD ANY FILE TO DATABASE
        </Text>
        <Pressable
          style={[
            styles.fileUploadBtn,
            {
              backgroundColor: palette.surfaceTintIndigo,
              borderColor: palette.primary,
            },
            uploadingFile && { opacity: 0.7 },
          ]}
          disabled={uploadingFile}
          onPress={() => void pickAndUploadDocument()}
        >
          <Ionicons name="cloud-upload-outline" size={20} color={palette.primary} />
          <Text style={[styles.fileUploadText, { color: palette.primary }]}>
            {uploadingFile
              ? "Uploading to Database..."
              : "Upload Any File (PDF, Docs, Images, Code, Notes)"}
          </Text>
        </Pressable>

        {noteStatus !== "" && (
          <View
            style={[
              styles.noteStatusBox,
              noteIsError ? styles.noteStatusBoxError : styles.noteStatusBoxOk,
            ]}
          >
            <Text
              style={[
                styles.noteStatus,
                noteIsError && { color: "#B91C1C" },
              ]}
            >
              {noteStatus}
            </Text>
          </View>
        )}

        {documents.length > 0 && (
          <>
            <Text style={[styles.label, { marginTop: 14, color: palette.primary }]}>
              SAVED NOTES IN DATABASE ({documents.length}) · TAP TO SELECT
            </Text>
            <View style={styles.docList}>
              {documents.map((doc) => {
                const isSelected = doc.documentId === selectedDocId;
                const isDeleting = deletingDocId === doc.documentId;
                return (
                  <View
                    key={doc.documentId}
                    style={[
                      styles.docItem,
                      {
                        backgroundColor: isSelected
                          ? palette.surfaceTintIndigo
                          : palette.surfaceSoft,
                        borderColor: isSelected ? palette.primary : palette.border,
                      },
                    ]}
                  >
                    <Pressable
                      style={styles.docSelectArea}
                      onPress={() => setSelectedDocId(doc.documentId)}
                    >
                      <Ionicons
                        name={isSelected ? "checkmark-circle" : "document-text-outline"}
                        size={18}
                        color={isSelected ? palette.primary : palette.textMuted}
                      />
                      <View style={{ flex: 1 }}>
                        <Text
                          style={[
                            styles.docTitle,
                            { color: isSelected ? palette.primary : palette.text },
                          ]}
                          numberOfLines={1}
                        >
                          {doc.filename}
                        </Text>
                        <Text style={[styles.docMeta, { color: palette.textMuted }]}>
                          {doc.pageCount} page(s) · {doc.chunkCount} sections
                        </Text>
                      </View>
                    </Pressable>

                    <Pressable
                      style={[
                        styles.deleteDocBtn,
                        { backgroundColor: isDark ? "#3F1D26" : "#FEE2E2" },
                      ]}
                      disabled={isDeleting}
                      onPress={() => void deleteDocument(doc)}
                      accessibilityLabel={`Delete ${doc.filename}`}
                      hitSlop={8}
                    >
                      {isDeleting ? (
                        <ActivityIndicator size="small" color="#DC2626" />
                      ) : (
                        <Ionicons name="trash-outline" size={16} color="#DC2626" />
                      )}
                    </Pressable>
                  </View>
                );
              })}
            </View>

            <View style={styles.noteActionRow}>
              <Pressable
                style={[
                  styles.primaryActionBtn,
                  { flex: 1 },
                  creatingQuiz && { opacity: 0.7 },
                ]}
                disabled={creatingQuiz}
                onPress={() => void createQuizFromSelectedNote()}
              >
                <Ionicons name="document-text-outline" size={16} color="#FFFFFF" />
                <Text style={styles.actionBtnText}>
                  {creatingQuiz ? "Generating..." : "Quiz from Note"}
                </Text>
              </Pressable>
              <Pressable
                style={[
                  styles.gapActionBtn,
                  checkingGaps && { opacity: 0.7 },
                ]}
                disabled={checkingGaps}
                onPress={() => void checkSelectedNoteSyllabusGaps()}
              >
                <Ionicons name="scan-outline" size={16} color="#4F46E5" />
                <Text style={styles.gapActionText}>
                  {checkingGaps ? "Checking..." : "Syllabus Gaps"}
                </Text>
              </Pressable>
            </View>

            {syllabusGaps && (
              <View style={styles.gapResultBox}>
                <Text style={styles.gapResultHeader}>
                  Syllabus Coverage: {syllabusGaps.coveragePct}% ({syllabusGaps.coveredTopics.length}/{syllabusGaps.totalTopics} topics)
                </Text>
                <Text style={styles.gapResultSummary}>{syllabusGaps.summary}</Text>
                {syllabusGaps.missingTopics.length > 0 && (
                  <>
                    <Text style={styles.gapMissingLabel}>MISSING TOPICS IN YOUR NOTES:</Text>
                    {syllabusGaps.missingTopics.slice(0, 4).map((mt) => (
                      <Text key={mt.topicId} style={styles.gapMissingItem}>
                        • {mt.title}
                        {mt.missingKeywords.length > 0
                          ? ` (${mt.missingKeywords.slice(0, 3).join(", ")})`
                          : ""}
                      </Text>
                    ))}
                    <Pressable
                      style={styles.catchupBtn}
                      onPress={() => {
                        setQuizPrompt(syllabusGaps.recommendedCatchupPrompt);
                        void createQuizFromPrompt(syllabusGaps.recommendedCatchupPrompt);
                      }}
                    >
                      <Text style={styles.catchupBtnText}>
                        Create Catch-Up Quiz for Missing Topics →
                      </Text>
                    </Pressable>
                  </>
                )}
              </View>
            )}
          </>
        )}

        {generatedDraft && (
          <View style={styles.draftPreview}>
            <Text style={styles.draftHeader}>
              AI Quiz Ready · {(generatedDraft.payload.mcqs?.length ?? 0) + (generatedDraft.payload.trueFalse?.length ?? 0)} Questions &amp; {generatedDraft.payload.flashcards?.length ?? 0} Flashcards
            </Text>

            {generatedDraft.payload.mcqs?.map((q, idx) => (
              <Text key={q.questionId} style={styles.draftItem}>
                {idx + 1}. {q.prompt}
              </Text>
            ))}

            <Pressable style={styles.practiceNowBtn} onPress={launchGeneratedQuiz}>
              <Text style={styles.practiceNowText}>Practice This Quiz Now →</Text>
            </Pressable>
          </View>
        )}
      </View>

      {/* Quick Concept Check */}
      {classTraps.length > 0 && (
        <View
          style={[
            styles.controlsCard,
            { backgroundColor: palette.surface, borderColor: palette.border },
          ]}
        >
          <Text style={[styles.label, { color: palette.primary }]}>
            SPOT THE CLASS TRAP (ANONYMIZED PEER MISTAKES)
          </Text>
          {classTraps.slice(0, 1).map((trap) => {
            const chosen = trapChoice[trap.trapId];
            const fb = trapFeedback[trap.trapId];
            return (
              <View key={trap.trapId}>
                <Text style={styles.trapMeta}>
                  {trap.topicTitle} · {trap.mistakeFrequencyPct}% of peers fell for this
                </Text>
                <Text style={styles.trapClaim}>&ldquo;{trap.flawedClaim}&rdquo;</Text>
                {trap.options.map((opt) => {
                  const active = chosen === opt;
                  return (
                    <Pressable
                      key={opt}
                      style={[styles.trapOptBtn, active && styles.trapOptBtnActive]}
                      onPress={() => void submitTrapChoice(trap, opt)}
                    >
                      <Text style={[styles.trapOptText, active && { color: "#312E81", fontWeight: "700" }]}>
                        {opt}
                      </Text>
                    </Pressable>
                  );
                })}
                {fb && (
                  <View
                    style={[
                      styles.trapFeedbackBox,
                      {
                        backgroundColor: fb.isCorrect ? "#ECFDF5" : "#FFFBEB",
                        borderColor: fb.isCorrect ? "#86EFAC" : "#FCD34D",
                      },
                    ]}
                  >
                    <Text
                      style={[
                        styles.trapFeedbackTitle,
                        { color: fb.isCorrect ? "#065F46" : "#92400E" },
                      ]}
                    >
                      {fb.isCorrect ? "✓ Trap Spotted!" : "Almost — Here Is Why"}
                    </Text>
                    <Text style={styles.trapFeedbackBody}>{fb.explanation}</Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppPalette.bg },
  content: { padding: 18, paddingTop: 32, paddingBottom: 46 },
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
  heading: { fontSize: 24, fontWeight: "800", color: "#FFFFFF", marginTop: 2 },
  subtitle: { fontSize: 12.5, color: "#CBD5E1", marginTop: 4, lineHeight: 18 },
  controlsCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  label: { color: AppPalette.primary, fontSize: 11, fontWeight: "800", letterSpacing: 1.1, marginBottom: 8 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: {
    backgroundColor: AppPalette.surfaceSoft,
    paddingHorizontal: 11,
    paddingVertical: 7,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
  },
  chipActive: { backgroundColor: AppPalette.primary, borderColor: AppPalette.primary },
  chipText: { color: "#334155", fontSize: 12, fontWeight: "700" },
  chipTextActive: { color: "#FFFFFF" },
  chatBox: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 15,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  bubble: { padding: 12, borderRadius: 14, marginBottom: 10, maxWidth: "92%" },
  userBubble: { backgroundColor: AppPalette.primary, alignSelf: "flex-end" },
  assistantBubble: { backgroundColor: "#EEF2F9", alignSelf: "flex-start" },
  bubbleAttachment: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 4,
    opacity: 0.9,
  },
  bubbleAttachmentText: { color: "#4F46E5", fontSize: 11, fontWeight: "700" },
  bubbleText: { color: "#0F172A", fontSize: 13, lineHeight: 19 },
  sourcesWrap: { marginTop: 8, paddingTop: 8, borderTopWidth: 1, borderTopColor: "#CBD5E1" },
  sourcesLabel: { color: "#4F46E5", fontSize: 11, fontWeight: "bold", marginBottom: 4 },
  sourceItem: { color: "#334155", fontSize: 11 },
  quickPrompt: {
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
  },
  quickPromptText: { color: "#4338CA", fontSize: 11, fontWeight: "600" },
  attachedChipRow: { flexDirection: "row", marginTop: 4, marginBottom: 6 },
  attachedChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    maxWidth: "100%",
  },
  attachedChipText: { color: "#312E81", fontSize: 12, fontWeight: "600", flexShrink: 1 },
  inputRow: { flexDirection: "row", gap: 8, marginTop: 4 },
  inputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingLeft: 6,
    paddingRight: 10,
  },
  attachIconBtn: {
    width: 30,
    height: 32,
    borderRadius: 8,
    justifyContent: "center",
    alignItems: "center",
  },
  inputInner: {
    flex: 1,
    color: "#0F172A",
    paddingHorizontal: 6,
    paddingVertical: 10,
    fontSize: 13,
  },
  sendBtn: {
    backgroundColor: "#4F46E5",
    width: 44,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  quizGenHeader: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 4 },
  quizGenTitle: { color: "#0F172A", fontSize: 16, fontWeight: "bold" },
  quizGenSub: { color: "#64748B", fontSize: 12, lineHeight: 17, marginBottom: 12 },
  textField: {
    backgroundColor: "#F8FAFC",
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#CBD5E1",
    color: "#0F172A",
    padding: 11,
    fontSize: 13,
  },
  promptQuizBtn: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#2563EB",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  fileUploadBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: "#4F46E5",
    borderRadius: 12,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  fileUploadText: { color: "#4F46E5", fontSize: 13, fontWeight: "bold" },
  docList: { gap: 8 },
  docItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    paddingVertical: 10,
    paddingLeft: 12,
    paddingRight: 10,
  },
  docSelectArea: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
  },
  deleteDocBtn: {
    width: 34,
    height: 34,
    borderRadius: 10,
    justifyContent: "center",
    alignItems: "center",
  },
  docItemActive: {
    backgroundColor: "#EEF2FF",
    borderColor: "#4F46E5",
  },
  docTitle: { color: "#0F172A", fontSize: 13, fontWeight: "700" },
  docMeta: { color: "#64748B", fontSize: 11, marginTop: 2 },
  primaryActionBtn: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#7C3AED",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionBtnText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 13 },
  noteStatusBox: {
    marginTop: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
  },
  noteStatusBoxOk: { backgroundColor: "#ECFDF5", borderColor: "#A7F3D0" },
  noteStatusBoxError: { backgroundColor: "#FEF2F2", borderColor: "#FECACA" },
  noteStatus: { color: "#059669", fontSize: 12, fontWeight: "600" },
  draftPreview: {
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    backgroundColor: "#F5F3FF",
    borderWidth: 1,
    borderColor: "#DDD6FE",
  },
  draftHeader: { color: "#5B21B6", fontSize: 13, fontWeight: "bold", marginBottom: 8 },
  draftItem: { color: "#1E293B", fontSize: 12, marginBottom: 5, lineHeight: 17 },
  practiceNowBtn: {
    marginTop: 8,
    backgroundColor: "#4F46E5",
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: "center",
  },
  practiceNowText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 13 },
  noteActionRow: { flexDirection: "row", gap: 8, marginTop: 12 },
  gapActionBtn: {
    flexDirection: "row",
    gap: 5,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  gapActionText: { color: "#4F46E5", fontWeight: "bold", fontSize: 12 },
  gapResultBox: {
    marginTop: 12,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    padding: 12,
  },
  gapResultHeader: { color: "#0F172A", fontSize: 13, fontWeight: "bold", marginBottom: 4 },
  gapResultSummary: { color: "#475569", fontSize: 12, lineHeight: 17, marginBottom: 6 },
  gapMissingLabel: { color: "#D97706", fontSize: 10, fontWeight: "800", letterSpacing: 0.8, marginBottom: 4 },
  gapMissingItem: { color: "#92400E", fontSize: 12, marginBottom: 2 },
  catchupBtn: {
    marginTop: 8,
    backgroundColor: "#2563EB",
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: "center",
  },
  catchupBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "bold" },
  trapMeta: { color: "#D97706", fontSize: 11, fontWeight: "700", marginBottom: 4 },
  trapClaim: { color: "#0F172A", fontSize: 13, fontWeight: "700", lineHeight: 19, marginBottom: 10 },
  trapOptBtn: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    padding: 10,
    marginBottom: 7,
  },
  trapOptBtnActive: { backgroundColor: "#EEF2FF", borderColor: "#4F46E5" },
  trapOptText: { color: "#334155", fontSize: 12, lineHeight: 17 },
  trapFeedbackBox: { borderWidth: 1, borderRadius: 10, padding: 10, marginTop: 4 },
  trapFeedbackTitle: { fontSize: 12, fontWeight: "bold", marginBottom: 3 },
  trapFeedbackBody: { color: "#334155", fontSize: 12, lineHeight: 17 },
});
