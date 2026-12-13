import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

import { AppPalette, DarkAppPalette, type ActivePalette } from "../constants/theme";

export type AppThemeMode = "light" | "dark";

const STORAGE_THEME_KEY = "learnmind_theme_mode";

interface ThemeContextValue {
  themeMode: AppThemeMode;
  isDark: boolean;
  palette: ActivePalette;
  setThemeMode: (mode: AppThemeMode) => Promise<void>;
  toggleTheme: () => Promise<void>;
}

const ThemeContext = createContext<ThemeContextValue>({
  themeMode: "light",
  isDark: false,
  palette: AppPalette,
  setThemeMode: async () => {},
  toggleTheme: async () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeMode, setThemeModeState] = useState<AppThemeMode>("light");

  useEffect(() => {
    let active = true;
    AsyncStorage.getItem(STORAGE_THEME_KEY)
      .then((saved) => {
        if (active && (saved === "light" || saved === "dark")) {
          setThemeModeState(saved);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const setThemeMode = useCallback(async (mode: AppThemeMode) => {
    setThemeModeState(mode);
    try {
      await AsyncStorage.setItem(STORAGE_THEME_KEY, mode);
    } catch {
      // ignore storage error
    }
  }, []);

  const toggleTheme = useCallback(async () => {
    const next: AppThemeMode = themeMode === "dark" ? "light" : "dark";
    await setThemeMode(next);
  }, [setThemeMode, themeMode]);

  const isDark = themeMode === "dark";
  const palette: ActivePalette = isDark ? DarkAppPalette : AppPalette;

  return (
    <ThemeContext.Provider value={{ themeMode, isDark, palette, setThemeMode, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useThemeMode(): ThemeContextValue {
  return useContext(ThemeContext);
}
