import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { AuroraDecor, FadeSlideIn } from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { apiClient } from "../services/apiClient";
import type { UserProfile } from "../types/domain";

export default function ProfileScreen() {
  const router = useRouter();
  const { user, backendOnline, signOut, refreshSession } = useAuth();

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
    <View style={styles.screen}>
      <AuroraDecor />
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.back()} style={styles.backLink}>
          <Ionicons name="arrow-back" size={18} color={AppPalette.primary} />
          <Text style={styles.backLinkText}>Back</Text>
        </Pressable>

        {/* Profile Header Card */}
        <FadeSlideIn delay={0}>
          <View style={styles.profileHero}>
            <AuroraDecor dark />
            <View style={styles.avatar}>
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

      {/* Study Preferences */}
      <View style={styles.card}>
        <Text style={styles.label}>STUDY PREFERENCES</Text>
        <Text style={styles.goalLabel}>Daily Study Goal</Text>
        <View style={styles.goalRow}>
          {[30, 45, 60].map((mins) => {
            const active = dailyGoal === mins;
            return (
              <Pressable
                key={mins}
                style={[styles.goalChip, active && styles.goalChipActive]}
                onPress={() => void savePreferences(collectConfidence, researchConsent, mins)}
              >
                <Text style={[styles.goalChipText, active && { color: "#FFFFFF" }]}>
                  {mins} min/day
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchTitle}>Confidence Check-in</Text>
            <Text style={styles.switchDesc}>
              Ask how sure you feel after answering quiz questions
            </Text>
          </View>
          <Switch
            value={collectConfidence}
            onValueChange={(v) => void savePreferences(v, researchConsent)}
          />
        </View>

        <View style={[styles.switchRow, { marginTop: 14 }]}>
          <View style={{ flex: 1 }}>
            <Text style={styles.switchTitle}>Share Anonymized Study Progress</Text>
            <Text style={styles.switchDesc}>
              Help improve adaptive lesson recommendations
            </Text>
          </View>
          <Switch
            value={researchConsent}
            onValueChange={(v) => void savePreferences(collectConfidence, v)}
          />
        </View>
      </View>

      {/* My Study Data */}
      <View style={styles.card}>
        <Text style={styles.label}>MY STUDY DATA</Text>
        <Pressable style={styles.secondaryBtn} onPress={() => void exportMyData()}>
          <Ionicons name="download-outline" size={16} color="#334155" />
          <Text style={styles.secondaryBtnText}>View My Study Summary</Text>
        </Pressable>
        {statusMsg !== "" && <Text style={styles.status}>{statusMsg}</Text>}
        {exportSummary && (
          <View style={styles.summaryGrid}>
            <View style={styles.summaryBox}>
              <Text style={styles.summaryVal}>{exportSummary.events}</Text>
              <Text style={styles.summaryLbl}>Activities</Text>
            </View>
            <View style={styles.summaryBox}>
              <Text style={styles.summaryVal}>{exportSummary.topics}</Text>
              <Text style={styles.summaryLbl}>Topics Tracked</Text>
            </View>
            <View style={styles.summaryBox}>
              <Text style={styles.summaryVal}>{exportSummary.quizzes}</Text>
              <Text style={styles.summaryLbl}>Quizzes Taken</Text>
            </View>
          </View>
        )}
      </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  container: { padding: 18, paddingTop: 34, paddingBottom: 46 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  backLinkText: { color: AppPalette.primary, fontSize: 15, fontWeight: "700" },
  profileHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: AppPalette.navy,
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
    backgroundColor: AppPalette.primary,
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
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 16,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  label: { color: AppPalette.primary, fontSize: 11, fontWeight: "800", marginBottom: 10, letterSpacing: 1 },
  goalLabel: { color: "#334155", fontSize: 13, fontWeight: "600", marginBottom: 8 },
  goalRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  goalChip: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: "center",
  },
  goalChipActive: { backgroundColor: "#4F46E5", borderColor: "#4F46E5" },
  goalChipText: { color: "#334155", fontSize: 12, fontWeight: "700" },
  switchRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  switchTitle: { color: "#0F172A", fontSize: 14, fontWeight: "600" },
  switchDesc: { color: "#64748B", fontSize: 12, marginTop: 2 },
  secondaryBtn: {
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#F8FAFC",
    paddingVertical: 12,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: "#CBD5E1",
  },
  secondaryBtnText: { color: "#334155", fontWeight: "600", fontSize: 13 },
  status: { color: "#059669", fontSize: 12, marginTop: 10, fontWeight: "600" },
  summaryGrid: { flexDirection: "row", gap: 8, marginTop: 12 },
  summaryBox: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 10,
    padding: 10,
    alignItems: "center",
  },
  summaryVal: { color: "#4F46E5", fontSize: 18, fontWeight: "bold" },
  summaryLbl: { color: "#64748B", fontSize: 11, marginTop: 2 },
});
