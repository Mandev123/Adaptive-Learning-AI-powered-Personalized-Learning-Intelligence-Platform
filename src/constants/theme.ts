/**
 * LEARNMIND AI — Midnight Sapphire & Aurora Glass Design System.
 */

import '@/global.css';

import { Platform } from 'react-native';

export const Colors = {
  light: {
    text: '#0F172A',
    background: '#EEF2F9',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E0E7F5',
    textSecondary: '#475569',
  },
  dark: {
    text: '#0F172A',
    background: '#EEF2F9',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#E0E7F5',
    textSecondary: '#475569',
  },
} as const;

export const AppPalette = {
  bg: '#EEF2F9',
  navy: '#172238',
  navyDeep: '#0F172A',
  navySoft: '#1E2D4D',
  surface: '#FFFFFF',
  surfaceSoft: '#F8FAFF',
  surfaceTintBlue: '#EFF6FF',
  surfaceTintIndigo: '#EEF2FF',
  surfaceTintCyan: '#ECFEFF',
  surfaceTintGreen: '#ECFDF5',
  surfaceTintAmber: '#FFFBEB',
  surfaceTintRose: '#FEF2F2',
  surfaceTintPurple: '#F5F3FF',
  border: '#DCE5F3',
  borderStrong: '#C5D3EA',
  text: '#0F172A',
  textSecondary: '#475569',
  textMuted: '#64748B',
  primary: '#3B5BDB',
  primaryDeep: '#2B44B8',
  primaryBlue: '#2563EB',
  sky: '#0EA5E9',
  emerald: '#10B981',
  emeraldDark: '#047857',
  amber: '#D97706',
  orange: '#F97316',
  rose: '#DC2626',
  purple: '#7C3AED',
} as const;

export const DarkAppPalette = {
  bg: '#090F1D',
  navy: '#121D35',
  navyDeep: '#080D1A',
  navySoft: '#192746',
  surface: '#11192B',
  surfaceSoft: '#18233A',
  surfaceTintBlue: '#162847',
  surfaceTintIndigo: '#1B2848',
  surfaceTintCyan: '#112E3B',
  surfaceTintGreen: '#0E2922',
  surfaceTintAmber: '#2E220D',
  surfaceTintRose: '#2F151A',
  surfaceTintPurple: '#24193D',
  border: '#22314F',
  borderStrong: '#324770',
  text: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  primary: '#6384FF',
  primaryDeep: '#4F6DF5',
  primaryBlue: '#3B82F6',
  sky: '#38BDF8',
  emerald: '#34D399',
  emeraldDark: '#10B981',
  amber: '#FBBF24',
  orange: '#FB923C',
  rose: '#F87171',
  purple: '#A78BFA',
} as const;

export type ActivePalette = typeof AppPalette | typeof DarkAppPalette;

export const CardShadow = Platform.select({
  ios: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.07,
    shadowRadius: 16,
  },
  android: {
    elevation: 4,
  },
  default: {
    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.07)',
  },
}) as Record<string, unknown>;

export const HeroShadow = Platform.select({
  ios: {
    shadowColor: '#172238',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.22,
    shadowRadius: 22,
  },
  android: {
    elevation: 8,
  },
  default: {
    boxShadow: '0 14px 32px rgba(23, 34, 56, 0.22)',
  },
}) as Record<string, unknown>;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: 'var(--font-display)',
    serif: 'var(--font-serif)',
    rounded: 'var(--font-rounded)',
    mono: 'var(--font-mono)',
  },
});

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
