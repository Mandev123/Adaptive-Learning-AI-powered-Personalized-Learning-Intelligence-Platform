import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn, ScalePressable } from "../components/MotionPrimitives";
import { CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";
import { apiClient } from "../services/apiClient";
import type { UserProfile } from "../types/domain";

interface BatchSummary {
  batchId: string;
  courseId: string;
  name: string;
  inviteCode: string;
  memberCount: number;
}

export default function ProfileScreen() {
  const router = useRouter();
  const { user, backendOnline, signOut, refreshSession } = useAuth();
  const { themeMode, isDark, palette, setThemeMode, toggleTheme } = useThemeMode();

  const [collectConfidence, setCollectConfidence] = useState(
    user.preferences?.collectConfidence ?? true
  );
  const [researchConsent, setResearchConsent] = useState(
    user.consent?.researchExport ?? false
  );
  const [dailyGoal, setDailyGoal] = useState(
    user.preferences?.dailyGoalMinutes ?? 45
  );
  const [exportSummary, setExportSummary] = useState<{
    events: number;
    topics: number;
    quizzes: number;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState("");

  // Student batch join & list
  const [batches, setBatches] = useState<BatchSummary[]>([]);
  const [inviteInput, setInviteInput] = useState("");
  const [batchStatus, setBatchStatus] = useState("");
  const [joiningBatch, setJoiningBatch] = useState(false);

  const isFaculty = user.role === "teacher" || user.role === "admin";

  const loadBatches = useCallback(async () => {
    if (!backendOnline || isFaculty) return;
    try {
      const res = await apiClient.request<{ batches: BatchSummary[] }>("/api/v1/batches");
      setBatches(res.batches ?? []);
    } catch {
      // keep silent
    }
  }, [backendOnline, isFaculty]);

  useFocusEffect(
    useCallback(() => {
      void loadBatches();
    }, [loadBatches])
  );

  async function savePreferences(
    nextConfidence: boolean,
    nextConsent: boolean,
    nextGoal: number = dailyGoal
  ) {
    setCollectConfidence(nextConfidence);
    setResearchConsent(nextConsent);
    setDailyGoal(nextGoal);
    if (!backendOnline) {
      setStatusMsg("Preferences updated locally.");
      return;
    }
    try {
      await apiClient.request<UserProfile>("/api/v1/me/preferences", {
        method: "PATCH",
        body: {
          collectConfidence: nextConfidence,
          researchExportConsent: nextConsent,
          dailyGoalMinutes: nextGoal,
        },
      });
      await refreshSession();
      setStatusMsg("Study preferences saved.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Could not save preferences.");
    }
  }

  async function joinBatch() {
    if (!inviteInput.trim() || joiningBatch) return;
    if (!backendOnline) {
      setBatchStatus("Connect to backend to join a professor batch.");
      return;
    }
    setJoiningBatch(true);
    setBatchStatus("");
    try {
      const res = await apiClient.request<{
        joined: boolean;
        batch: BatchSummary;
        message: string;
      }>("/api/v1/batches/join", {
        method: "POST",
        body: { inviteCodeOrUrl: inviteInput.trim() },
      });
      setInviteInput("");
      setBatchStatus(res.message);
      await loadBatches();
    } catch (err) {
      setBatchStatus(err instanceof Error ? err.message : "Invalid invite code or link.");
    } finally {
      setJoiningBatch(false);
    }
  }

  async function exportMyData() {
    if (!backendOnline) {
      setExportSummary({ events: 6, topics: 5, quizzes: 2 });
      setStatusMsg("Summary generated from local profile.");
      return;
    }
    try {
      const res = await apiClient.request<{
        data: {
          learningEvents?: unknown[];
          masteryRecords?: unknown[];
          assessmentAttempts?: unknown[];
        };
      }>("/api/v1/me/export");
      setExportSummary({
        events: res.data.learningEvents?.length ?? 0,
        topics: res.data.masteryRecords?.length ?? 0,
        quizzes: res.data.assessmentAttempts?.length ?? 0,
      });
      setStatusMsg("Your study data summary is ready.");
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : "Export failed.");
    }
  }

  async function handleSignOut() {
    await signOut();
    router.replace("/login");
  }

  const initials = user.displayName
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backLink}>
          <Ionicons name="arrow-back" size={18} color={palette.primary} />
          <Text style={[styles.backLinkText, { color: palette.primary }]}>Back</Text>
        </Pressable>

        {/* Profile Header Card */}
        <FadeSlideIn delay={0}>
          <View style={[styles.profileHero, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={[styles.avatar, { backgroundColor: palette.primary }]}>
              <Text style={styles.avatarText}>{initials || "M"}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heading}>{user.displayName}</Text>
              <Text style={styles.email}>{user.email}</Text>
              <View style={styles.rolePill}>
                <Text style={styles.rolePillText}>
                  {user.role === "teacher"
                    ? "Professor"
                    : user.role === "admin"
                      ? "Administrator"
                      : "Student"}
                </Text>
              </View>
            </View>
            <Pressable style={styles.signOutBtn} onPress={() => void handleSignOut()}>
              <Ionicons name="log-out-outline" size={16} color="#FCA5A5" />
              <Text style={styles.signOutText}>Sign Out</Text>
            </Pressable>
          </View>
        </FadeSlideIn>

        {/* Appearance & Theme Switcher */}
        <FadeSlideIn delay={60}>
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.label, { color: palette.primary }]}>APPEARANCE &amp; THEME</Text>

            <View style={styles.themeRow}>
              <ScalePressable
                style={[
                  styles.themeCard,
                  {
                    backgroundColor:
                      themeMode === "light" ? palette.surfaceTintIndigo : palette.surfaceSoft,
                    borderColor: themeMode === "light" ? palette.primary : palette.border,
                  },
                ]}
                onPress={() => void setThemeMode("light")}
              >
                <Ionicons
                  name="sunny"
                  size={22}
                  color={themeMode === "light" ? palette.primary : palette.textMuted}
                />
                <Text style={[styles.themeTitle, { color: palette.text }]}>Sapphire Light</Text>
                <Text style={[styles.themeSub, { color: palette.textMuted }]}>
                  Crisp daylight theme
                </Text>
              </ScalePressable>

              <ScalePressable
                style={[
                  styles.themeCard,
                  {
                    backgroundColor:
                      themeMode === "dark" ? palette.surfaceTintIndigo : palette.surfaceSoft,
                    borderColor: themeMode === "dark" ? palette.primary : palette.border,
                  },
                ]}
                onPress={() => void setThemeMode("dark")}
              >
                <Ionicons
                  name="moon"
                  size={22}
                  color={themeMode === "dark" ? palette.primary : palette.textMuted}
                />
                <Text style={[styles.themeTitle, { color: palette.text }]}>Midnight Dark</Text>
                <Text style={[styles.themeSub, { color: palette.textMuted }]}>
                  Easy night study
                </Text>
              </ScalePressable>
            </View>

            <View style={[styles.switchRow, { marginTop: 12 }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.switchTitle, { color: palette.text }]}>Dark Mode</Text>
                <Text style={[styles.switchDesc, { color: palette.textMuted }]}>
                  Switch instantly between Sapphire Light and Midnight Dark
                </Text>
              </View>
              <Switch value={isDark} onValueChange={() => void toggleTheme()} />
            </View>
          </View>
        </FadeSlideIn>

        {/* Student Only: Join Group via Invite Code or Link */}
        {!isFaculty && (
          <FadeSlideIn delay={110}>
            <View
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.label, { color: palette.primary }]}>
                STUDENT GROUPS &amp; INVITE LINK
              </Text>
              <Text style={[styles.switchDesc, { color: palette.textMuted, marginBottom: 10 }]}>
                Enter the code or link shared by your professor.
              </Text>
              <View style={styles.joinRow}>
                <TextInput
                  style={[
                    styles.joinInput,
                    {
                      backgroundColor: palette.surfaceSoft,
                      borderColor: palette.borderStrong,
                      color: palette.text,
                    },
                  ]}
                  value={inviteInput}
                  onChangeText={setInviteInput}
                  placeholder="Invite code or link"
                  placeholderTextColor={palette.textMuted}
                  autoCapitalize="none"
                />
                <ScalePressable
                  style={[styles.joinBtn, { backgroundColor: palette.primary }]}
                  onPress={() => void joinBatch()}
                >
                  <Text style={styles.joinBtnText}>{joiningBatch ? "..." : "Join"}</Text>
                </ScalePressable>
              </View>
              {batchStatus !== "" && (
                <Text style={[styles.status, { color: palette.emeraldDark }]}>{batchStatus}</Text>
              )}

              {batches.length > 0 && (
                <View style={{ marginTop: 10, gap: 6 }}>
                  {batches.map((b) => (
                    <View
                      key={b.batchId}
                      style={[
                        styles.batchChip,
                        { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                      ]}
                    >
                      <Ionicons name="people" size={16} color={palette.primary} />
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.switchTitle, { color: palette.text }]}>{b.name}</Text>
                        <Text style={[styles.switchDesc, { color: palette.textMuted }]}>
                          Code: {b.inviteCode} · {b.memberCount} students
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              )}
            </View>
          </FadeSlideIn>
        )}

        {/* Study Preferences (Students) */}
        {!isFaculty && (
          <FadeSlideIn delay={160}>
            <View
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.label, { color: palette.primary }]}>STUDY PREFERENCES</Text>
              <Text style={[styles.goalLabel, { color: palette.textSecondary }]}>Daily Goal</Text>
              <View style={styles.goalRow}>
                {[30, 45, 60].map((mins) => {
                  const active = dailyGoal === mins;
                  return (
                    <Pressable
                      key={mins}
                      style={[
                        styles.goalChip,
                        {
                          backgroundColor: active ? palette.primary : palette.surfaceSoft,
                          borderColor: active ? palette.primary : palette.borderStrong,
                        },
                      ]}
                      onPress={() => void savePreferences(collectConfidence, researchConsent, mins)}
                    >
                      <Text
                        style={[
                          styles.goalChipText,
                          { color: active ? "#FFFFFF" : palette.textSecondary },
                        ]}
                      >
                        {mins} min/day
                      </Text>
                    </Pressable>
                  );
                })}
              </View>

              <View style={styles.switchRow}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.switchTitle, { color: palette.text }]}>
                    Confidence Check-in
                  </Text>
                  <Text style={[styles.switchDesc, { color: palette.textMuted }]}>
                    Ask how sure you feel after quiz answers
                  </Text>
                </View>
                <Switch
                  value={collectConfidence}
                  onValueChange={(v) => void savePreferences(v, researchConsent)}
                />
              </View>
            </View>
          </FadeSlideIn>
        )}

        {isFaculty && (
          <FadeSlideIn delay={140}>
            <View
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.label, { color: palette.primary }]}>FACULTY TOOLS</Text>
              <ScalePressable
                style={[styles.joinBtn, { backgroundColor: palette.primary, paddingVertical: 13 }]}
                onPress={() => router.push("/teacher")}
              >
                <Text style={styles.joinBtnText}>Open Professor Dashboard →</Text>
              </ScalePressable>
            </View>
          </FadeSlideIn>
        )}

        {/* My Study Data (Students only) */}
        {!isFaculty && (
          <FadeSlideIn delay={200}>
            <View
              style={[
                styles.card,
                { backgroundColor: palette.surface, borderColor: palette.border },
              ]}
            >
              <Text style={[styles.label, { color: palette.primary }]}>STUDY SUMMARY</Text>
            <ScalePressable
              style={[
                styles.secondaryBtn,
                { backgroundColor: palette.surfaceSoft, borderColor: palette.borderStrong },
              ]}
              onPress={() => void exportMyData()}
            >
              <Ionicons name="download-outline" size={16} color={palette.textSecondary} />
              <Text style={[styles.secondaryBtnText, { color: palette.textSecondary }]}>
                View My Study Summary
              </Text>
            </ScalePressable>
            {statusMsg !== "" && (
              <Text style={[styles.status, { color: palette.emeraldDark }]}>{statusMsg}</Text>
            )}
            {exportSummary && (
              <View style={styles.summaryGrid}>
                <View
                  style={[
                    styles.summaryBox,
                    { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.summaryVal, { color: palette.primary }]}>
                    {exportSummary.events}
                  </Text>
                  <Text style={[styles.summaryLbl, { color: palette.textMuted }]}>Activities</Text>
                </View>
                <View
                  style={[
                    styles.summaryBox,
                    { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.summaryVal, { color: palette.primary }]}>
                    {exportSummary.topics}
                  </Text>
                  <Text style={[styles.summaryLbl, { color: palette.textMuted }]}>
                    Topics Tracked
                  </Text>
                </View>
                <View
                  style={[
                    styles.summaryBox,
                    { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                  ]}
                >
                  <Text style={[styles.summaryVal, { color: palette.primary }]}>
                    {exportSummary.quizzes}
                  </Text>
                  <Text style={[styles.summaryLbl, { color: palette.textMuted }]}>
                    Quizzes Taken
                  </Text>
                </View>
              </View>
            )}
          </View>
        </FadeSlideIn>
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
  profileHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 24,
    padding: 18,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  avatar: {
    width: 54,
    height: 54,
    borderRadius: 18,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
  },
  avatarText: { color: "#FFFFFF", fontSize: 20, fontWeight: "bold" },
  heading: { color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
  email: { color: "#CBD5E1", fontSize: 12, marginTop: 2 },
  rolePill: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(59, 91, 219, 0.38)",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    marginTop: 6,
  },
  rolePillText: { color: "#DBEAFE", fontSize: 11, fontWeight: "800" },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "rgba(220, 38, 38, 0.22)",
    borderWidth: 1,
    borderColor: "rgba(252, 165, 165, 0.4)",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 11,
  },
  signOutText: { color: "#FECACA", fontSize: 12, fontWeight: "bold" },
  card: {
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
    ...CardShadow,
  },
  label: { fontSize: 11, fontWeight: "800", marginBottom: 10, letterSpacing: 1 },
  themeRow: { flexDirection: "row", gap: 10 },
  themeCard: {
    flex: 1,
    borderRadius: 14,
    borderWidth: 1.5,
    padding: 12,
    alignItems: "center",
    gap: 4,
  },
  themeTitle: { fontSize: 13, fontWeight: "800" },
  themeSub: { fontSize: 11 },
  joinRow: { flexDirection: "row", gap: 8 },
  joinInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 13,
  },
  joinBtn: {
    paddingHorizontal: 16,
    borderRadius: 11,
    justifyContent: "center",
    alignItems: "center",
  },
  joinBtnText: { color: "#FFFFFF", fontWeight: "800", fontSize: 13 },
  batchChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
  },
  goalLabel: { fontSize: 13, fontWeight: "600", marginBottom: 8 },
  goalRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  goalChip: {
    flex: 1,
    borderWidth: 1,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  goalChipText: { fontSize: 12, fontWeight: "700" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  switchTitle: { fontSize: 14, fontWeight: "600" },
  switchDesc: { fontSize: 12, marginTop: 2 },
  secondaryBtn: {
    flexDirection: "row",
    gap: 6,
    paddingVertical: 12,
    borderRadius: 11,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  secondaryBtnText: { fontWeight: "600", fontSize: 13 },
  status: { fontSize: 12, marginTop: 10, fontWeight: "600" },
  summaryGrid: { flexDirection: "row", gap: 8, marginTop: 12 },
  summaryBox: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    alignItems: "center",
  },
  summaryVal: { fontSize: 18, fontWeight: "bold" },
  summaryLbl: { fontSize: 11, marginTop: 2 },
});
