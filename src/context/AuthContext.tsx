import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { apiClient, ApiClientError, DEFAULT_BASE_URL } from "../services/apiClient";
import { flushOfflineEvents, getQueuedEvents } from "../services/offlineQueue";
import type { UserProfile } from "../types/domain";

const STORAGE_UID_KEY = "learnmind_active_demo_uid";
const STORAGE_SIGNED_IN_KEY = "learnmind_signed_in";
const STORAGE_API_URL_KEY = "learnmind_api_url";

export const FALLBACK_DEMO_USERS: Record<string, UserProfile> = {
  student_demo_1: {
    uid: "student_demo_1",
    email: "mandev@learnmind.edu",
    displayName: "Mandev",
    role: "student",
    assignedCourseIds: [],
    preferences: {
      collectConfidence: true,
      explanationLevel: "intermediate",
      dailyGoalMinutes: 45,
    },
    consent: { analytics: true, researchExport: false },
  },
  student_demo_2: {
    uid: "student_demo_2",
    email: "samir@learnmind.edu",
    displayName: "Samir",
    role: "student",
    assignedCourseIds: [],
    preferences: {
      collectConfidence: true,
      explanationLevel: "beginner",
      dailyGoalMinutes: 30,
    },
    consent: { analytics: true, researchExport: false },
  },
  teacher_demo_1: {
    uid: "teacher_demo_1",
    email: "nityanand.sarma@learnmind.edu",
    displayName: "Prof. Nityanand Sarma",
    role: "teacher",
    assignedCourseIds: ["course_networks", "course_cs_ai", "course_databases"],
    preferences: {
      collectConfidence: false,
      explanationLevel: "advanced",
      dailyGoalMinutes: 30,
    },
    consent: { analytics: true, researchExport: false },
  },
  teacher_demo_2: {
    uid: "teacher_demo_2",
    email: "sarat.saharia@learnmind.edu",
    displayName: "Prof. Sarat Saharia",
    role: "teacher",
    assignedCourseIds: [
      "course_networks",
      "course_cs_ai",
      "course_databases",
      "course_calculus_la",
    ],
    preferences: {
      collectConfidence: false,
      explanationLevel: "advanced",
      dailyGoalMinutes: 30,
    },
    consent: { analytics: true, researchExport: false },
  },
  admin_demo_1: {
    uid: "admin_demo_1",
    email: "admin@learnmind.edu",
    displayName: "Admin",
    role: "admin",
    assignedCourseIds: [
      "course_networks",
      "course_cs_ai",
      "course_rn_basics",
      "course_databases",
      "course_calculus_la",
    ],
    preferences: {
      collectConfidence: false,
      explanationLevel: "advanced",
      dailyGoalMinutes: 30,
    },
    consent: { analytics: true, researchExport: false },
  },
};

interface AuthContextValue {
  user: UserProfile;
  isAuthenticated: boolean;
  backendOnline: boolean;
  loading: boolean;
  queuedEventsCount: number;
  apiBaseUrl: string;
  switchDemoUser: (uid: string) => Promise<void>;
  loginWithEmail: (email: string, password: string) => Promise<void>;
  registerAccount: (
    displayName: string,
    email: string,
    password: string,
    role: "student" | "teacher"
  ) => Promise<void>;
  requestPasswordReset: (
    email: string
  ) => Promise<{ demoResetCode?: string; emailSent?: boolean; message: string }>;
  confirmPasswordReset: (email: string, resetCode: string, newPassword: string) => Promise<string>;
  signOut: () => Promise<void>;
  setApiBaseUrl: (url: string) => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile>(FALLBACK_DEMO_USERS.student_demo_1);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [backendOnline, setBackendOnline] = useState(false);
  const [loading, setLoading] = useState(true);
  const [queuedEventsCount, setQueuedEventsCount] = useState(0);
  const [apiBaseUrl, setApiBaseUrlState] = useState(apiClient.getBaseUrl());

  const authenticateUid = useCallback(async (uid: string) => {
    const candidates = Array.from(
      new Set([DEFAULT_BASE_URL, apiClient.getBaseUrl(), "http://localhost:8000"])
    ).filter(Boolean);
    const originalUrl = apiClient.getBaseUrl();

    try {
      let login: { token: string; user: UserProfile } | null = null;
      for (const candidateUrl of candidates) {
        apiClient.setBaseUrl(candidateUrl);
        const isLocal =
          candidateUrl.includes("localhost") ||
          candidateUrl.includes("127.0.0.1") ||
          /^https?:\/\/(\d{1,3}\.){3}\d{1,3}/.test(candidateUrl);
        try {
          login = await apiClient.request<{ token: string; user: UserProfile }>(
            "/api/v1/auth/dev-login",
            {
              method: "POST",
              body: { uid },
              skipAuth: true,
              timeoutMs: isLocal ? 2500 : 25000,
            }
          );
          setApiBaseUrlState(candidateUrl);
          void AsyncStorage.setItem(STORAGE_API_URL_KEY, candidateUrl);
          break;
        } catch {
          // Try next candidate URL
        }
      }

      if (!login) {
        apiClient.setBaseUrl(originalUrl);
        throw new Error("Backend unreachable");
      }

      apiClient.setToken(login.token);
      setUser(login.user);
      setBackendOnline(true);
      setIsAuthenticated(true);
      const remaining = await flushOfflineEvents();
      setQueuedEventsCount(remaining);
    } catch {
      apiClient.setToken(null);
      setBackendOnline(false);
      setUser(FALLBACK_DEMO_USERS[uid] ?? FALLBACK_DEMO_USERS.student_demo_1);
      setIsAuthenticated(true);
      const q = await getQueuedEvents();
      setQueuedEventsCount(q.length);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    async function init() {
      try {
        const hasExplicitCloudUrl = Boolean(process.env.EXPO_PUBLIC_API_URL);
        const savedUrl = await AsyncStorage.getItem(STORAGE_API_URL_KEY);
        if (!hasExplicitCloudUrl && savedUrl && savedUrl !== "http://10.0.2.2:8000") {
          apiClient.setBaseUrl(savedUrl);
          setApiBaseUrlState(apiClient.getBaseUrl());
        } else {
          apiClient.setBaseUrl(DEFAULT_BASE_URL);
          setApiBaseUrlState(DEFAULT_BASE_URL);
        }
        const signedInFlag = await AsyncStorage.getItem(STORAGE_SIGNED_IN_KEY);
        const savedUid = (await AsyncStorage.getItem(STORAGE_UID_KEY)) ?? "student_demo_1";
        setUser(FALLBACK_DEMO_USERS[savedUid] ?? FALLBACK_DEMO_USERS.student_demo_1);

        if (signedInFlag === "true") {
          setIsAuthenticated(true);
          setLoading(false);
          // Sync with backend in background so mobile UI never blocks on startup
          void authenticateUid(savedUid);
        } else {
          setIsAuthenticated(false);
          setLoading(false);
          // Non-blocking health check across detected LAN/localhost/cloud URLs
          void (async () => {
            const candidates = Array.from(
              new Set([DEFAULT_BASE_URL, apiClient.getBaseUrl(), "http://localhost:8000"])
            ).filter(Boolean);
            for (const candidateUrl of candidates) {
              apiClient.setBaseUrl(candidateUrl);
              const isLocal =
                candidateUrl.includes("localhost") ||
                candidateUrl.includes("127.0.0.1") ||
                /^https?:\/\/(\d{1,3}\.){3}\d{1,3}/.test(candidateUrl);
              try {
                await apiClient.request("/health", {
                  skipAuth: true,
                  timeoutMs: isLocal ? 2000 : 20000,
                });
                setApiBaseUrlState(candidateUrl);
                setBackendOnline(true);
                return;
              } catch {
                // continue
              }
            }
            apiClient.setBaseUrl(DEFAULT_BASE_URL);
            setBackendOnline(false);
          })();
        }
      } catch {
        setIsAuthenticated(false);
        setLoading(false);
      }
    }
    void init();
  }, [authenticateUid]);

  const switchDemoUser = useCallback(
    async (uid: string) => {
      await AsyncStorage.setItem(STORAGE_UID_KEY, uid);
      await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "true");
      await authenticateUid(uid);
    },
    [authenticateUid]
  );

  const loginWithEmail = useCallback(async (email: string, password: string) => {
    const cleanEmail = email.trim().toLowerCase();
    try {
      const res = await apiClient.request<{ token: string; user: UserProfile }>(
        "/api/v1/auth/login",
        {
          method: "POST",
          body: { email: cleanEmail, password },
          skipAuth: true,
        }
      );
      apiClient.setToken(res.token);
      setUser(res.user);
      setBackendOnline(true);
      setIsAuthenticated(true);
      await AsyncStorage.setItem(STORAGE_UID_KEY, res.user.uid);
      await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "true");
      const remaining = await flushOfflineEvents();
      setQueuedEventsCount(remaining);
    } catch (err) {
      // Offline fallback for pre-loaded accounts
      const offlineMatch = Object.values(FALLBACK_DEMO_USERS).find(
        (u) =>
          u.email.toLowerCase() === cleanEmail ||
          u.displayName.toLowerCase() === cleanEmail
      );
      if (!backendOnline && offlineMatch && password.length >= 4) {
        setUser(offlineMatch);
        setIsAuthenticated(true);
        await AsyncStorage.setItem(STORAGE_UID_KEY, offlineMatch.uid);
        await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "true");
        return;
      }
      throw err;
    }
  }, [backendOnline]);

  const registerAccount = useCallback(
    async (
      displayName: string,
      email: string,
      password: string,
      role: "student" | "teacher"
    ) => {
      try {
        const res = await apiClient.request<{ token: string; user: UserProfile }>(
          "/api/v1/auth/register",
          {
            method: "POST",
            body: { displayName, email: email.trim().toLowerCase(), password, role },
            skipAuth: true,
          }
        );
        apiClient.setToken(res.token);
        setUser(res.user);
        setBackendOnline(true);
        setIsAuthenticated(true);
        await AsyncStorage.setItem(STORAGE_UID_KEY, res.user.uid);
        await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "true");
      } catch (err) {
        if (!backendOnline) {
          const localUser: UserProfile = {
            uid: `local_${Date.now()}`,
            email: email.trim().toLowerCase(),
            displayName: displayName.trim(),
            role,
            assignedCourseIds: role === "teacher" ? ["course_networks", "course_cs_ai"] : [],
            preferences: {
              collectConfidence: true,
              explanationLevel: "intermediate",
              dailyGoalMinutes: 45,
            },
            consent: { analytics: true, researchExport: false },
          };
          setUser(localUser);
          setIsAuthenticated(true);
          await AsyncStorage.setItem(STORAGE_UID_KEY, localUser.uid);
          await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "true");
          return;
        }
        throw err;
      }
    },
    [backendOnline]
  );

  const requestPasswordReset = useCallback(async (email: string) => {
    try {
      const res = await apiClient.request<{
        demoResetCode?: string;
        emailSent?: boolean;
        message: string;
      }>("/api/v1/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim().toLowerCase() },
        skipAuth: true,
      });
      return res;
    } catch (err) {
      if (err instanceof ApiClientError || backendOnline) {
        throw err;
      }
      return {
        demoResetCode: "482910",
        emailSent: false,
        message: "Offline mode: demo OTP 482910 ready. Enter your new password below.",
      };
    }
  }, [backendOnline]);

  const confirmPasswordReset = useCallback(
    async (email: string, resetCode: string, newPassword: string) => {
      try {
        const res = await apiClient.request<{ message: string }>(
          "/api/v1/auth/forgot-password",
          {
            method: "POST",
            body: {
              email: email.trim().toLowerCase(),
              resetCode: resetCode.trim(),
              newPassword,
            },
            skipAuth: true,
          }
        );
        return res.message;
      } catch (err) {
        if (!backendOnline && resetCode.trim() === "482910") {
          return "Password updated locally. You can sign in now.";
        }
        throw err;
      }
    },
    [backendOnline]
  );

  const signOut = useCallback(async () => {
    apiClient.setToken(null);
    await AsyncStorage.setItem(STORAGE_SIGNED_IN_KEY, "false");
    setIsAuthenticated(false);
  }, []);

  const setApiBaseUrl = useCallback(
    async (url: string) => {
      apiClient.setBaseUrl(url);
      setApiBaseUrlState(apiClient.getBaseUrl());
      await AsyncStorage.setItem(STORAGE_API_URL_KEY, apiClient.getBaseUrl());
      if (isAuthenticated) {
        await authenticateUid(user.uid);
      }
    },
    [authenticateUid, isAuthenticated, user.uid]
  );

  const refreshSession = useCallback(async () => {
    await authenticateUid(user.uid);
  }, [authenticateUid, user.uid]);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated,
        backendOnline,
        loading,
        queuedEventsCount,
        apiBaseUrl,
        switchDemoUser,
        loginWithEmail,
        registerAccount,
        requestPasswordReset,
        confirmPasswordReset,
        signOut,
        setApiBaseUrl,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside AuthProvider");
  }
  return ctx;
}
