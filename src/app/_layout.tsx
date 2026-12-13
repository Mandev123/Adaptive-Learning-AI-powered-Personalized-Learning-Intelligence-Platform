import { Ionicons } from "@expo/vector-icons";
import { Stack, useRootNavigationState, useRouter, useSegments } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";

import { AppPalette } from "../constants/theme";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { ThemeProvider, useThemeMode } from "../context/ThemeContext";

function RootNavigator() {
  const { isAuthenticated, loading } = useAuth();
  const { palette, isDark } = useThemeMode();
  const segments = useSegments();
  const router = useRouter();
  const rootNavigationState = useRootNavigationState();

  useEffect(() => {
    if (loading || !rootNavigationState?.key) return;
    const inLoginRoute = segments[0] === "login";
    if (!isAuthenticated && !inLoginRoute) {
      router.replace("/login");
    } else if (isAuthenticated && inLoginRoute) {
      router.replace("/(tabs)");
    }
  }, [isAuthenticated, loading, rootNavigationState?.key, router, segments]);

  return (
    <View style={{ flex: 1, backgroundColor: palette.bg }}>
      <StatusBar style={isDark ? "light" : "dark"} />
      <Stack
        screenOptions={{
          headerShown: false,
          animation: "slide_from_right",
          contentStyle: { backgroundColor: palette.bg },
        }}
      >
        <Stack.Screen name="login" options={{ animation: "fade" }} />
        <Stack.Screen name="(tabs)" options={{ animation: "fade" }} />
        <Stack.Screen name="lesson" options={{ animation: "slide_from_right" }} />
        <Stack.Screen name="quiz" options={{ animation: "fade_from_bottom" }} />
        <Stack.Screen name="planner" options={{ animation: "slide_from_right" }} />
        <Stack.Screen name="profile" options={{ animation: "slide_from_right" }} />
        <Stack.Screen name="teacher" options={{ animation: "fade_from_bottom" }} />
      </Stack>

      {loading && (
        <View style={styles.loadingOverlay}>
          <View style={styles.brandOrb}>
            <Ionicons name="school" size={32} color="#FFFFFF" />
          </View>
          <Text style={styles.brandText}>LEARNMIND AI</Text>
          <ActivityIndicator size="small" color="#93C5FD" style={{ marginTop: 14 }} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  loadingOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: AppPalette.navy,
    justifyContent: "center",
    alignItems: "center",
  },
  brandOrb: {
    width: 68,
    height: 68,
    borderRadius: 22,
    backgroundColor: AppPalette.primary,
    justifyContent: "center",
    alignItems: "center",
    borderWidth: 1,
    borderColor: "rgba(147, 197, 253, 0.4)",
  },
  brandText: {
    color: "#FFFFFF",
    fontSize: 16,
    fontWeight: "800",
    letterSpacing: 2,
    marginTop: 14,
  },
});

export default function RootLayout() {
  return (
    <ThemeProvider>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </ThemeProvider>
  );
}
