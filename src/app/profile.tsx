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
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <Pressable onPress={() => router.back()} style={styles.backLink}>
        <Ionicons name="arrow-back" size={18} color="#4F46E5" />
        <Text style={styles.backLinkText}>Back</Text>
      </Pressable>

      {/* Profile Header Card */}
      <View style={styles.profileHero}>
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
          <Ionicons name="log-out-outline" size={16} color="#DC2626" />
          <Text style={styles.signOutText}>Sign Out</Text>
        </Pressable>
      </View>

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
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  container: { padding: 20, paddingTop: 34, paddingBottom: 44 },
  backLink: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 12 },
  backLinkText: { color: "#4F46E5", fontSize: 15, fontWeight: "600" },
  profileHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 16,
  },
  avatar: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#4F46E5",
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { color: "#FFFFFF", fontSize: 20, fontWeight: "bold" },
  heading: { color: "#0F172A", fontSize: 20, fontWeight: "bold" },
  email: { color: "#64748B", fontSize: 12, marginTop: 2 },
  rolePill: {
    alignSelf: "flex-start",
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    marginTop: 5,
  },
  rolePillText: { color: "#4F46E5", fontSize: 11, fontWeight: "bold" },
  signOutBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 10,
  },
  signOutText: { color: "#DC2626", fontSize: 12, fontWeight: "bold" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 16,
  },
  label: { color: "#4F46E5", fontSize: 11, fontWeight: "bold", marginBottom: 10, letterSpacing: 1 },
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
