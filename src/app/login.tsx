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

import { AuroraDecor, FadeSlideIn, ScalePressable } from "../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../constants/theme";
import { useAuth } from "../context/AuthContext";
import { useThemeMode } from "../context/ThemeContext";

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

  const { palette, isDark } = useThemeMode();
  const [mode, setMode] = useState<AuthMode>("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("mandev@learnmind.edu");
  const [password, setPassword] = useState("learnmind123");
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<"student" | "teacher">("student");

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
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView
        contentContainerStyle={styles.container}
        showsVerticalScrollIndicator={false}
      >
        {/* Graphical Midnight Sapphire Hero */}
        <FadeSlideIn delay={0}>
          <View style={[styles.heroHeader, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={styles.heroBadgeRow}>
              <View style={styles.logoCircle}>
                <Ionicons name="school" size={24} color="#FFFFFF" />
              </View>
              <View style={styles.heroPill}>
                <Text style={styles.heroPillText}>LEARNMIND AI · SMART CAMPUS</Text>
              </View>
            </View>
            <Text style={styles.heroTitle}>
              {mode === "login"
                ? "Welcome back"
                : mode === "register"
                  ? "Create your account"
                  : "Reset your password"}
            </Text>
            <Text style={styles.heroSubtitle}>
              {mode === "login"
                ? "Sign in to continue your adaptive lessons, quizzes, flashcards, and Digital Twin."
                : mode === "register"
                  ? "Join as a student or professor to track personalized mastery."
                  : "Recover access to your learning account in two quick steps."}
            </Text>
          </View>
        </FadeSlideIn>

        {/* Elevated Glass-White Auth Card */}
        <FadeSlideIn delay={80}>
          <View
            style={[
              styles.card,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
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
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                  6-Digit Email OTP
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
                  value={resetCode}
                  onChangeText={setResetCode}
                  keyboardType="numeric"
                  placeholder="Enter 6-digit OTP from email"
                  placeholderTextColor={palette.textMuted}
                />
                <Text style={[styles.fieldLabel, { color: palette.textSecondary }]}>
                  New Password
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
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  placeholder="At least 6 characters"
                  placeholderTextColor={palette.textMuted}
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

            <ScalePressable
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
                    ? "Sign In →"
                    : mode === "register"
                      ? "Create Account →"
                      : resetRequested
                        ? "Verify OTP & Save Password"
                        : "Send OTP to Email"}
                </Text>
              )}
            </ScalePressable>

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
        </FadeSlideIn>

        {/* Quick 1-Tap Sign In */}
        <FadeSlideIn delay={160}>
          <View
            style={[
              styles.quickCard,
              { backgroundColor: palette.surface, borderColor: palette.border },
            ]}
          >
            <Text style={[styles.quickTitle, { color: palette.text }]}>
              Quick Sign-In (Ready Profiles)
            </Text>
            <Text style={[styles.quickSub, { color: palette.textMuted }]}>
              Tap any student or professor profile to enter directly (password: learnmind123)
            </Text>
            <View style={styles.quickGrid}>
              {QUICK_PROFILES.map((p) => {
                const isProf = p.role === "Professor";
                return (
                  <ScalePressable
                    key={p.uid}
                    style={[
                      styles.quickBtn,
                      { backgroundColor: palette.surfaceSoft, borderColor: palette.border },
                    ]}
                    onPress={() => void handleQuickProfile(p.uid)}
                  >
                    <View
                      style={[
                        styles.avatar,
                        { backgroundColor: isProf ? palette.navy : palette.primary },
                      ]}
                    >
                      <Text style={styles.avatarText}>{p.name[0]}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.quickName, { color: palette.text }]} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={[styles.quickRole, { color: palette.textMuted }]}>{p.role}</Text>
                    </View>
                    <View style={styles.quickArrowPill}>
                      <Ionicons name="arrow-forward" size={14} color={palette.primary} />
                    </View>
                  </ScalePressable>
                );
              })}
            </View>
          </View>
        </FadeSlideIn>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  container: {
    padding: 18,
    paddingTop: 38,
    paddingBottom: 46,
    maxWidth: 520,
    width: "100%",
    alignSelf: "center",
  },
  heroHeader: {
    borderRadius: 24,
    padding: 20,
    marginBottom: 16,
    overflow: "hidden",
    ...HeroShadow,
  },
  heroBadgeRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 12 },
  heroPill: {
    backgroundColor: "rgba(59, 91, 219, 0.32)",
    borderColor: "rgba(147, 197, 253, 0.35)",
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 20,
  },
  logoCircle: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: "#3B5BDB",
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.35)",
  },
  heroPillText: {
    color: "#DBEAFE",
    fontSize: 10,
    fontWeight: "800",
    letterSpacing: 1.1,
  },
  heroTitle: { color: "#FFFFFF", fontSize: 24, fontWeight: "800" },
  heroSubtitle: { color: "#CBD5E1", fontSize: 13, lineHeight: 19, marginTop: 4 },
  card: {
    backgroundColor: AppPalette.surface,
    borderRadius: 22,
    padding: 20,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 16,
    ...CardShadow,
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: "#EEF2F9",
    borderRadius: 13,
    padding: 4,
    marginBottom: 16,
  },
  tabBtn: { flex: 1, paddingVertical: 9, borderRadius: 10, alignItems: "center" },
  tabBtnActive: { backgroundColor: "#FFFFFF", ...CardShadow },
  tabText: { color: "#64748B", fontSize: 13, fontWeight: "600" },
  tabTextActive: { color: AppPalette.navy, fontWeight: "800" },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FEF2F2",
    borderWidth: 1,
    borderColor: "#FECACA",
    borderRadius: 11,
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
    borderRadius: 11,
    padding: 10,
    marginBottom: 12,
  },
  infoText: { color: "#065F46", fontSize: 12, flex: 1 },
  fieldLabel: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "700",
    marginBottom: 6,
  },
  input: {
    backgroundColor: AppPalette.surfaceSoft,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: AppPalette.text,
    fontSize: 14,
    marginBottom: 12,
  },
  roleRow: { flexDirection: "row", gap: 8, marginBottom: 12 },
  roleChip: {
    flex: 1,
    backgroundColor: AppPalette.surfaceSoft,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    borderRadius: 11,
    paddingVertical: 9,
    alignItems: "center",
  },
  roleChipActive: { backgroundColor: AppPalette.surfaceTintIndigo, borderColor: AppPalette.primary },
  roleText: { color: "#475569", fontSize: 13, fontWeight: "600" },
  roleTextActive: { color: AppPalette.primary, fontWeight: "800" },
  passwordWrap: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: AppPalette.surfaceSoft,
    borderWidth: 1,
    borderColor: AppPalette.borderStrong,
    borderRadius: 12,
    marginBottom: 8,
  },
  passwordInput: {
    flex: 1,
    paddingHorizontal: 14,
    paddingVertical: 11,
    color: AppPalette.text,
    fontSize: 14,
  },
  eyeBtn: { paddingHorizontal: 12 },
  forgotLink: { alignSelf: "flex-end", marginBottom: 14 },
  forgotLinkText: { color: AppPalette.primary, fontSize: 12, fontWeight: "700" },
  primaryBtn: {
    backgroundColor: AppPalette.primary,
    paddingVertical: 13,
    borderRadius: 13,
    alignItems: "center",
  },
  primaryBtnText: { color: "#FFFFFF", fontSize: 15, fontWeight: "bold" },
  backToLogin: { marginTop: 12, alignItems: "center" },
  backToLoginText: { color: AppPalette.primary, fontSize: 13, fontWeight: "700" },
  quickCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 20,
    padding: 18,
    borderWidth: 1,
    borderColor: AppPalette.border,
    ...CardShadow,
  },
  quickTitle: { color: AppPalette.text, fontSize: 15, fontWeight: "800" },
  quickSub: { color: AppPalette.textMuted, fontSize: 12, marginTop: 3, marginBottom: 12 },
  quickGrid: { gap: 9 },
  quickBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: AppPalette.surfaceSoft,
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 14,
    padding: 11,
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: 12,
    justifyContent: "center",
    alignItems: "center",
  },
  avatarText: { color: "#FFFFFF", fontWeight: "bold", fontSize: 14 },
  quickName: { color: AppPalette.text, fontSize: 13, fontWeight: "700" },
  quickRole: { color: AppPalette.textMuted, fontSize: 11 },
  quickArrowPill: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(59, 91, 219, 0.14)",
    justifyContent: "center",
    alignItems: "center",
  },
});
