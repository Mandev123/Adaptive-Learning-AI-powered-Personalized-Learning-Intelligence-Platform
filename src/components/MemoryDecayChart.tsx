import { StyleSheet, Text, View } from "react-native";

import type { DecayPoint, TopicDecayRow } from "../types/domain";

interface Props {
  aggregateCurve: DecayPoint[];
  selectedTopic: TopicDecayRow | null;
}

export default function MemoryDecayChart({ aggregateCurve, selectedTopic }: Props) {
  const points = aggregateCurve.length > 0 ? aggregateCurve : [];

  return (
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.eyebrow}>MEMORY DECAY DASHBOARD (EBBINGHAUS FORECAST)</Text>
          <Text style={styles.title}>Estimated Retention Over Time</Text>
          <Text style={styles.subtitle}>
            SM-2 schedules revision before recall probability drops below the 70% threshold.
          </Text>
        </View>
      </View>

      {/* Legend */}
      <View style={styles.legendRow}>
        <View style={styles.legendItem}>
          <View style={[styles.legendDot, { backgroundColor: "#4F46E5" }]} />
          <Text style={styles.legendText}>Avg Retention (All Concepts)</Text>
        </View>
        {selectedTopic && (
          <View style={styles.legendItem}>
            <View style={[styles.legendDot, { backgroundColor: "#10B981" }]} />
            <Text style={styles.legendText}>
              {selectedTopic.topicTitle} ({selectedTopic.performanceLabel} · Next:{" "}
              {selectedTopic.nextRevisionLabel})
            </Text>
          </View>
        )}
      </View>

      {/* Chart Plot Area */}
      <View style={styles.chartBox}>
        {/* 70% Critical Retention Reference Line */}
        <View style={styles.thresholdLine}>
          <Text style={styles.thresholdLabel}>70% Revision Trigger</Text>
        </View>

        <View style={styles.barsRow}>
          {points.map((pt, idx) => {
            const avgPct = Math.max(5, Math.min(100, pt.retentionPct));
            const topicPct = selectedTopic?.decayProjection?.[idx]?.retentionPct;
            const label = pt.label || (pt.day === 0 ? "Now" : `D+${pt.day}`);

            return (
              <View key={pt.day} style={styles.col}>
                <View style={styles.barPair}>
                  <View style={styles.barTrack}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          height: `${avgPct}%`,
                          backgroundColor: avgPct < 70 ? "#F97316" : "#4F46E5",
                        },
                      ]}
                    />
                  </View>
                  {topicPct !== undefined && (
                    <View style={styles.barTrack}>
                      <View
                        style={[
                          styles.barFill,
                          {
                            height: `${Math.max(5, Math.min(100, topicPct))}%`,
                            backgroundColor: topicPct < 70 ? "#EF4444" : "#10B981",
                          },
                        ]}
                      />
                    </View>
                  )}
                </View>

                <Text style={styles.pctValue}>
                  {topicPct !== undefined ? `${topicPct}%` : `${avgPct}%`}
                </Text>
                <Text style={styles.dayLabel}>{label}</Text>
              </View>
            );
          })}
        </View>
      </View>

      {selectedTopic && (
        <View style={styles.insightBox}>
          <Text style={styles.insightText}>
            <Text style={{ fontWeight: "bold", color: "#0F172A" }}>
              {selectedTopic.topicTitle}:
            </Text>{" "}
            Memory stability is{" "}
            <Text style={{ fontWeight: "bold", color: "#4F46E5" }}>
              {selectedTopic.stabilityDays} days
            </Text>
            . Predicted to reach 70% recall in{" "}
            <Text style={{ fontWeight: "bold", color: "#0F172A" }}>
              {selectedTopic.daysUntilForgetting} day(s)
            </Text>{" "}
            — scheduled for{" "}
            <Text style={{ fontWeight: "bold", color: "#059669" }}>
              {selectedTopic.nextRevisionLabel}
            </Text>
            .
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "#FFFFFF",
    borderRadius: 18,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 18,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    marginBottom: 10,
  },
  eyebrow: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1.2,
    marginBottom: 4,
  },
  title: {
    color: "#0F172A",
    fontSize: 18,
    fontWeight: "bold",
  },
  subtitle: {
    color: "#64748B",
    fontSize: 12,
    marginTop: 2,
  },
  legendRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
    marginBottom: 12,
  },
  legendItem: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  legendDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  legendText: {
    color: "#334155",
    fontSize: 12,
    fontWeight: "600",
  },
  chartBox: {
    backgroundColor: "#F8FAFC",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    paddingHorizontal: 12,
    paddingTop: 18,
    paddingBottom: 12,
    position: "relative",
  },
  thresholdLine: {
    position: "absolute",
    left: 12,
    right: 12,
    top: 56,
    borderTopWidth: 1,
    borderStyle: "dashed",
    borderTopColor: "#F59E0B",
    zIndex: 1,
  },
  thresholdLabel: {
    alignSelf: "flex-end",
    backgroundColor: "#FEF3C7",
    color: "#92400E",
    fontSize: 9,
    fontWeight: "bold",
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 4,
    marginTop: -9,
  },
  barsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-end",
    gap: 8,
    paddingTop: 10,
  },
  col: {
    flex: 1,
    alignItems: "center",
  },
  barPair: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 4,
    height: 120,
  },
  barTrack: {
    width: 14,
    height: "100%",
    backgroundColor: "#E2E8F0",
    borderRadius: 6,
    justifyContent: "flex-end",
    overflow: "hidden",
  },
  barFill: {
    width: "100%",
    borderRadius: 6,
  },
  pctValue: {
    color: "#0F172A",
    fontSize: 11,
    fontWeight: "700",
    marginTop: 6,
  },
  dayLabel: {
    color: "#64748B",
    fontSize: 10,
    marginTop: 2,
  },
  insightBox: {
    marginTop: 12,
    backgroundColor: "#EEF2FF",
    borderRadius: 10,
    padding: 11,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  insightText: {
    color: "#334155",
    fontSize: 12,
    lineHeight: 18,
  },
});
