
import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

type LessonCardProps = {
    title: string;
    difficulty: string;
    progress: number;
    onPress: () => void;
};

export default function LessonCard({
    title,
    difficulty,
    progress,
    onPress,
}: LessonCardProps) {
    const safeProgress = Math.max(0, Math.min(100, progress));

    return (
        <Pressable
            onPress={onPress}
            style={({ pressed }) => [
                styles.card,
                pressed && styles.pressed,
            ]}
        >
            <View style={styles.topRow}>
                <View style={styles.iconContainer}>
                    <Ionicons
                        name="book-outline"
                        size={23}
                        color="#4F46E5"
                    />
                </View>

                <Text style={styles.arrow}>›</Text>
            </View>

            <Text style={styles.title}>{title}</Text>
            <Text style={styles.difficulty}>
                {difficulty} Level
            </Text>

            <View style={styles.progressInfo}>
                <Text style={styles.progressLabel}>Your progress</Text>
                <Text style={styles.progressValue}>
                    {safeProgress}%
                </Text>
            </View>

            <View style={styles.progressBackground}>
                <View
                    style={[
                        styles.progressFill,
                        { width: `${safeProgress}%` },
                    ]}
                />
            </View>

            <Text style={styles.tapHint}>
                Continue learning
            </Text>
        </Pressable>
    );
}

const styles = StyleSheet.create({
    card: {
        width: "100%",
        padding: 18,
        marginTop: 12,
        borderRadius: 16,
        backgroundColor: "#FFFFFF",
        borderWidth: 1,
        borderColor: "#E2E8F0",
    },
    pressed: {
        opacity: 0.85,
        transform: [{ scale: 0.99 }],
    },
    topRow: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 14,
    },
    iconContainer: {
        width: 42,
        height: 42,
        borderRadius: 12,
        backgroundColor: "#EEF2FF",
        justifyContent: "center",
        alignItems: "center",
    },
    arrow: {
        fontSize: 28,
        color: "#4F46E5",
    },
    title: {
        fontSize: 19,
        fontWeight: "bold",
        color: "#0F172A",
    },
    difficulty: {
        fontSize: 13,
        color: "#64748B",
        marginTop: 6,
    },
    progressInfo: {
        flexDirection: "row",
        justifyContent: "space-between",
        marginTop: 18,
        marginBottom: 8,
    },
    progressLabel: {
        fontSize: 13,
        color: "#64748B",
    },
    progressValue: {
        fontSize: 13,
        fontWeight: "bold",
        color: "#4F46E5",
    },
    progressBackground: {
        height: 7,
        backgroundColor: "#E2E8F0",
        borderRadius: 5,
        overflow: "hidden",
    },
    progressFill: {
        height: "100%",
        backgroundColor: "#4F46E5",
        borderRadius: 5,
    },
    tapHint: {
        fontSize: 12,
        color: "#64748B",
        marginTop: 12,
    },
});
