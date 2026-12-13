import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { useAuth } from "../context/AuthContext";

type AuthMode = "login" | "register" | "forgot";

const QUICK_PROFILES = [
  { uid: "student_demo_1", name: "Mandev", role: "Student", email: "mandev@learnmind.edu" },
  { uid: "student_demo_2", name: "Samir", role: "Student", email: "samir@learnmind.edu" },
  {
    uid: "teacher_demo_1",
    name: "Prof. Nityanand Sarma",
    role: "Professor",
    email: "nityanand.sarma@learnmind.edu",
  },
  {
    uid: "teacher_demo_2",
    name: "Prof. Sarat Saharia",
    role: "Professor",
    email: "sarat.saharia@learnmind.edu",
  },
];

export default function LoginScreen() {
  const router = useRouter();
  const {
    loginWithEmail,
    registerAccount,
    requestPasswordReset,
    confirmPasswordReset,
    switchDemoUser,
  } = useAuth();

  const [mode, setMode] = useState<AuthMode>("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("mandev@learnmind.edu");
  const [password, setPassword] = useState("learnmind123");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<"student" | "teacher">("student");

  // Forgot password state
  const [resetRequested, setResetRequested] = useState(false);
  const [resetCode, setResetCode] = useState("");
  const [newPassword, setNewPassword] = useState("");

  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [infoMsg, setInfoMsg] = useState("");

  async function handleSignIn() {
    if (!email.trim() || !password) {
      setErrorMsg("Please enter your email and password.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setInfoMsg("");
    try {
      await loginWithEmail(email, password);
      router.replace("/(tabs)");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRegister() {
    if (!displayName.trim() || !email.trim() || password.length < 6) {
      setErrorMsg("Enter your full name, email, and a password (at least 6 characters).");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setInfoMsg("");
    try {
      await registerAccount(displayName, email, password, role);
      router.replace("/(tabs)");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Could not create account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleForgotStep() {
    if (!email.trim()) {
      setErrorMsg("Enter your account email first.");
      return;
    }
    setBusy(true);
    setErrorMsg("");
    setInfoMsg("");
    try {
      if (!resetRequested) {
        const res = await requestPasswordReset(email);
        setResetRequested(true);
        if (res.demoResetCode) {
          setResetCode(res.demoResetCode);
        }
        setInfoMsg(res.message);
      } else {
        if (!resetCode.trim() || newPassword.length < 6) {
          setErrorMsg("Enter the verification code and a new password (at least 6 characters).");
          setBusy(false);
          return;
        }
        const msg = await confirmPasswordReset(email, resetCode, newPassword);
        setInfoMsg(msg);
        setPassword(newPassword);
        setMode("login");
        setResetRequested(false);
        setNewPassword("");
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Password reset failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleQuickProfile(uid: string) {
    setBusy(true);
    setErrorMsg("");
    try {
      await switchDemoUser(uid);
      router.replace("/(tabs)");
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.container}>
      <View style={styles.card}>
        {/* Brand Header */}
        <View style={styles.brandRow}>
          <View style={styles.logoCircle}>
            <Ionicons name="sparkles" size={26} color="#FFFFFF" />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.brandTag}>PERSONALIZED LEARNING PLATFORM</Text>
            <Text style={styles.title}>
              {mode === "login"
                ? "Welcome back"
                : mode === "register"
                  ? "Create your account"
                  : "Reset your password"}
            </Text>
          </View>
        </View>

        <Text style={styles.subtitle}>
          {mode === "login"
            ? "Sign in to continue your lessons, quizzes, AI tutor, and revision schedule."
            : mode === "register"
              ? "Join as a student or professor to track personalized progress."
              : "Recover access to your learning account in two quick steps."}
        </Text>

        {/* Mode Switcher */}
        <View style={styles.tabRow}>
          <Pressable
            style={[styles.tabBtn, mode === "login" && styles.tabBtnActive]}
            onPress={() => {
              setMode("login");
              setErrorMsg("");
              setInfoMsg("");
            }}
          >
            <Text style={[styles.tabText, mode === "login" && styles.tabTextActive]}>
              Sign In
            </Text>
          </Pressable>
          <Pressable
            style={[styles.tabBtn, mode === "register" && styles.tabBtnActive]}
            onPress={() => {
              setMode("register");
              setErrorMsg("");
              setInfoMsg("");
            }}
          >
            <Text style={[styles.tabText, mode === "register" && styles.tabTextActive]}>
              Create Account
            </Text>
          </Pressable>
        </View>

        {errorMsg !== "" && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={16} color="#DC2626" />
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        )}

        {infoMsg !== "" && (
          <View style={styles.infoBox}>
            <Ionicons name="checkmark-circle" size={16} color="#059669" />
            <Text style={styles.infoText}>{infoMsg}</Text>
          </View>
        )}

        {/* Form Fields */}
        {mode === "register" && (
          <>
            <Text style={styles.fieldLabel}>Full Name</Text>
            <TextInput
              style={styles.input}
              value={displayName}
              onChangeText={setDisplayName}
              placeholder="e.g., Mandev"
              placeholderTextColor="#94A3B8"
            />
            <Text style={styles.fieldLabel}>Role</Text>
            <View style={styles.roleRow}>
              {(["student", "teacher"] as const).map((r) => (
                <Pressable
                  key={r}
                  style={[styles.roleChip, role === r && styles.roleChipActive]}
                  onPress={() => setRole(r)}
                >
                  <Text style={[styles.roleText, role === r && styles.roleTextActive]}>
                    {r === "student" ? "Student" : "Professor"}
                  </Text>
                </Pressable>
              ))}
            </View>
          </>
        )}

        <Text style={styles.fieldLabel}>Email or Username</Text>
        <TextInput
          style={styles.input}
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          keyboardType="email-address"
          placeholder="mandev@learnmind.edu"
          placeholderTextColor="#94A3B8"
        />

        {mode !== "forgot" && (
          <>
            <Text style={styles.fieldLabel}>Password</Text>
            <View style={styles.passwordWrap}>
              <TextInput
                style={styles.passwordInput}
                value={password}
                onChangeText={setPassword}
                secureTextEntry={!showPassword}
                placeholder="Enter password"
                placeholderTextColor="#94A3B8"
              />
              <Pressable
                style={styles.eyeBtn}
                onPress={() => setShowPassword((prev) => !prev)}
              >
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={19}
                  color="#64748B"
                />
              </Pressable>
            </View>
          </>
        )}

        {mode === "forgot" && resetRequested && (
          <>
            <Text style={styles.fieldLabel}>Verification Code</Text>
            <TextInput
              style={styles.input}
              value={resetCode}
              onChangeText={setResetCode}
              keyboardType="numeric"
              placeholder="6-digit code (e.g., 482910)"
              placeholderTextColor="#94A3B8"
            />
            <Text style={styles.fieldLabel}>New Password</Text>
            <TextInput
              style={styles.input}
              value={newPassword}
              onChangeText={setNewPassword}
              secureTextEntry
              placeholder="At least 6 characters"
              placeholderTextColor="#94A3B8"
            />
          </>
        )}

        {mode === "login" && (
          <Pressable
            style={styles.forgotLink}
            onPress={() => {
              setMode("forgot");
              setResetRequested(false);
              setErrorMsg("");
              setInfoMsg("");
            }}
          >
            <Text style={styles.forgotLinkText}>Forgot password?</Text>
          </Pressable>
        )}

        {/* Primary Submit Button */}
        <Pressable
          style={[styles.primaryBtn, busy && { opacity: 0.7 }]}
          disabled={busy}
          onPress={() => {
            if (mode === "login") void handleSignIn();
            else if (mode === "register") void handleRegister();
            else void handleForgotStep();
          }}
        >
          {busy ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <Text style={styles.primaryBtnText}>
              {mode === "login"
                ? "Sign In"
                : mode === "register"
                  ? "Create Account"
                  : resetRequested
                    ? "Save New Password"
                    : "Send Verification Code"}
            </Text>
          )}
        </Pressable>

        {mode === "forgot" && (
          <Pressable
            style={styles.backToLogin}
            onPress={() => {
              setMode("login");
              setResetRequested(false);
              setErrorMsg("");
            }}
          >
            <Text style={styles.backToLoginText}>← Back to Sign In</Text>
          </Pressable>
        )}
      </View>

      {/* Quick 1-Tap Sign In for Students & Professors */}
      <View style={styles.quickCard}>
        <Text style={styles.quickTitle}>Quick Sign-In (Ready Profiles)</Text>
        <Text style={styles.quickSub}>
          Tap any student or professor profile to enter directly (default password: learnmind123)
        </Text>
        <View style={styles.quickGrid}>
          {QUICK_PROFILES.map((p) => (
            <Pressable
              key={p.uid}
              style={styles.quickBtn}
              onPress={() => void handleQuickProfile(p.uid)}
            >
              <View style={styles.avatar}>
                <Text style={styles.avatarText}>{p.name[0]}</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.quickName} numberOfLines={1}>
                  {p.name}
                </Text>
                <Text style={styles.quickRole}>{p.role}</Text>
              </View>
              <Ionicons name="arrow-forward" size={16} color="#4F46E5" />
            </Pressable>
          ))}
        </View>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F4F7FB" },
  container: {
    padding: 20,
    paddingTop: 42,
    paddingBottom: 44,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 20,
    padding: 22,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 18,
  },
  brandRow: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 10 },
  logoCircle: {
    width: 48,
    height: 48,
    borderRadius: 14,
    backgroundColor: "#4F46E5",
    justifyContent: "center",
    alignItems: "center",
  },
  brandTag: {
    color: "#4F46E5",
    fontSize: 10,
    fontWeight: "bold",
    letterSpacing: 1.4,
  },
  title: { color: "#0F172A", fontSize: 23, fontWeight: "bold", marginTop: 2 },
  subtitle: { color: "#64748B", fontSize: 13, lineHeight: 19, marginBottom: 16 },
  tabRow: {
    flexDirection: "row",
    backgroundColor: "#F1F5F9",
    borderRadius: 12,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 9, alignItems: "center" },
  tabBtnActive: { backgroundColor: "#FFFFFF" },
  tabText: { color: "#64748B", fontSize: 13, fontWeight: "600" },
  tabTextActive: { color: "#0F172A", fontWeight: "bold" },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  errorText: { color: "#991B1B", fontSize: 12, flex: 1 },
  infoBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#ECFDF5",
    borderWidth: 1,
    borderColor: "#A7F3D0",
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
  },
  infoText: { color: "#065F46", fontSize: 12, flex: 1 },
  fieldLabel: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
    marginBottom: 6,
  },
  input: {
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: "#0F172A",
    fontSize: 14,
    marginBottom: 12,
  },
  roleRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  roleChip: {
    flex: 1,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 10,
    paddingVertical: 9,
    alignItems: "center",
  },
  roleChipActive: { backgroundColor: "#EEF2FF", borderColor: "#4F46E5" },
  roleText: { color: "#475569", fontSize: 13, fontWeight: "600" },
  roleTextActive: { color: "#4F46E5", fontWeight: "bold" },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#CBD5E1",
    borderRadius: 12,
    marginBottom: 8,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: "#0F172A",
    fontSize: 14,
  },
  eyeBtn: { paddingHorizontal: 12 },
  forgotLink: { alignSelf: "flex-end", marginBottom: 14 },
  forgotLinkText: { color: "#4F46E5", fontSize: 12, fontWeight: "600" },
  primaryBtn: {
    backgroundColor: "#4F46E5",
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "bold" },
  backToLogin: { marginTop: 12, alignItems: "center" },
  backToLoginText: { color: "#4F46E5", fontSize: 13, fontWeight: "600" },
  quickCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: "#E2E8F0",
  },
  quickTitle: { color: "#0F172A", fontSize: 15, fontWeight: "bold" },
  quickSub: { color: "#64748B", fontSize: 12, marginTop: 3, marginBottom: 12 },
  quickGrid: { gap: 8 },
  quickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: "#F8FAFC",
    borderWidth: 1,
    borderColor: "#E2E8F0",
    borderRadius: 12,
    padding: 11,
  },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: "#EEF2FF",
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { color: "#4F46E5", fontWeight: "bold", fontSize: 14 },
  quickName: { color: "#0F172A", fontSize: 13, fontWeight: "700" },
  quickRole: { color: "#64748B", fontSize: 11 },
});
