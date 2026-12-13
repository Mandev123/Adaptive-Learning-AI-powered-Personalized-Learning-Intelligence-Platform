import { Ionicons } from "@expo/vector-icons";
import { StyleSheet, Text, View } from "react-native";

import { AnimatedProgressBar, ScalePressable } from "../../components/MotionPrimitives";
import { AppPalette, CardShadow } from "../../constants/theme";

type LessonCardProps = {
  title: string;
  difficulty: string;
  progress: number;
  onPress: () => void;
};

function difficultyBadgeColors(difficulty: string) {
  const lower = difficulty.toLowerCase();
  if (lower.includes("adv") || lower.includes("chal")) {
    return { bg: "#F5F3FF", text: "#6D28D9", border: "#DDD6FE" };
  }
  if (lower.includes("inter")) {
    return { bg: "#EFF6FF", text: "#1D4ED8", border: "#BFDBFE" };
  }
  return { bg: "#ECFDF5", text: "#047857", border: "#A7F3D0" };
}

export default function LessonCard({
  title,
  difficulty,
  progress,
  onPress,
}: LessonCardProps) {
  const safeProgress = Math.max(0, Math.min(100, progress));
  const tone = difficultyBadgeColors(difficulty);

  return (
    <ScalePressable onPress={onPress} style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.iconContainer}>
          <Ionicons name="book" size={20} color="#FFFFFF" />
        </View>

        <View
          style={[
            styles.diffBadge,
            { backgroundColor: tone.bg, borderColor: tone.border },
          ]}
        >
          <Text style={[styles.diffBadgeText, { color: tone.text }]}>
            {difficulty}
          </Text>
        </View>

        <View style={styles.arrowCircle}>
          <Ionicons name="chevron-forward" size={16} color={AppPalette.primary} />
        </View>
      </View>

      <Text style={styles.title}>{title}</Text>

      <View style={styles.progressInfo}>
        <Text style={styles.progressLabel}>Mastery Progress</Text>
        <Text style={styles.progressValue}>{safeProgress}%</Text>
      </View>

      <AnimatedProgressBar
        percent={safeProgress}
        height={8}
        trackColor="#E2E8F0"
        fillColor={safeProgress >= 75 ? AppPalette.emerald : AppPalette.primary}
      />

      <View style={styles.footerRow}>
        <Text style={styles.tapHint}>Tap to open lesson</Text>
        <Ionicons name="arrow-forward" size={14} color={AppPalette.primary} />
      </View>
    </ScalePressable>
  );
}

const styles = StyleSheet.create({
  card: {
    width: "100%",
    padding: 18,
    marginTop: 12,
    borderRadius: 18,
    backgroundColor: AppPalette.surface,
    borderWidth: 1,
    borderColor: AppPalette.border,
    ...CardShadow,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 12,
    gap: 10,
  },
  iconContainer: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: AppPalette.navy,
    justifyContent: "center",
    alignItems: "center",
  },
  diffBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
  },
  diffBadgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  arrowCircle: {
    marginLeft: "auto",
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: AppPalette.surfaceTintIndigo,
    justifyContent: "center",
    alignItems: "center",
  },
  title: {
    fontSize: 18,
    fontWeight: "bold",
    color: AppPalette.text,
    lineHeight: 24,
  },
  progressInfo: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 14,
    marginBottom: 6,
  },
  progressLabel: {
    fontSize: 12,
    color: AppPalette.textMuted,
    fontWeight: "600",
  },
  progressValue: {
    fontSize: 13,
    fontWeight: "bold",
    color: AppPalette.primary,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  tapHint: {
    fontSize: 13,
    color: AppPalette.primary,
    fontWeight: "700",
  },
});
