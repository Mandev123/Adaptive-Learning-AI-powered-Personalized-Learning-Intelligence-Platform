import { Stack, useRootNavigationState, useRouter, useSegments } from "expo-router";
import { useEffect } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";

import { AuthProvider, useAuth } from "../context/AuthContext";

function RootNavigator() {
  const { isAuthenticated, loading } = useAuth();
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
    <View style={{ flex: 1, backgroundColor: "#F4F7FB" }}>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="login" />
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="lesson" />
        <Stack.Screen name="quiz" />
        <Stack.Screen name="planner" />
        <Stack.Screen name="profile" />
        <Stack.Screen name="teacher" />
      </Stack>

      {loading && (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color="#4F46E5" />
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
    backgroundColor: "#F4F7FB",
    justifyContent: "center",
    alignItems: "center",
  },
});

export default function RootLayout() {
  return (
    <AuthProvider>
      <RootNavigator />
    </AuthProvider>
  );
}
