import { Ionicons } from "@expo/vector-icons";
import { Pressable, StyleSheet, Text, View } from "react-native";

import type { BranchEdge, BranchNode, BranchNodeStatus } from "../types/domain";

interface Props {
  layers: Array<{ layer: number; nodes: BranchNode[] }>;
  edges: BranchEdge[];
  selectedTopicId: string | null;
  onSelectNode: (node: BranchNode) => void;
}

const STATUS_STYLE: Record<
  BranchNodeStatus,
  { label: string; color: string; bg: string; border: string; icon: keyof typeof Ionicons.glyphMap }
> = {
  mastered: {
    label: "COMPLETED",
    color: "#059669",
    bg: "#ECFDF5",
    border: "#10B981",
    icon: "checkmark-circle",
  },
  unlocked: {
    label: "READY TO STUDY",
    color: "#2563EB",
    bg: "#EFF6FF",
    border: "#3B82F6",
    icon: "git-branch",
  },
  needs_repair: {
    label: "REVIEW FIRST",
    color: "#EA580C",
    bg: "#FFF7ED",
    border: "#F97316",
    icon: "warning",
  },
  blocked: {
    label: "LOCKED",
    color: "#64748B",
    bg: "#F8FAFC",
    border: "#CBD5E1",
    icon: "lock-closed",
  },
};

function layerTitle(layerIdx: number, totalLayers: number): string {
  if (layerIdx === 0) return "STEP 1 · START HERE (BASICS)";
  if (layerIdx === totalLayers - 1 && totalLayers > 2) {
    return `FINAL STEP (${layerIdx + 1}) · ADVANCED TOPICS`;
  }
  return `STEP ${layerIdx + 1} · NEXT TOPICS`;
}

export default function BranchTreeVisualizer({
  layers,
  edges,
  selectedTopicId,
  onSelectNode,
}: Props) {
  const titleById: Record<string, string> = {};
  for (const layer of layers) {
    for (const node of layer.nodes) {
      titleById[node.topicId] = node.title;
    }
  }

  return (
    <View style={styles.wrapper}>
      {layers.map((layer, idx) => {
        const isLast = idx === layers.length - 1;
        return (
          <View key={layer.layer} style={styles.layerContainer}>
            <Text style={styles.layerHeader}>{layerTitle(layer.layer, layers.length)}</Text>

            <View style={styles.nodesGrid}>
              {layer.nodes.map((node) => {
                const cfg = STATUS_STYLE[node.status];
                const pct = Math.round(node.masteryEstimate * 100);
                const deltaPct = Math.round(node.delta * 100);
                const isSelected = node.topicId === selectedTopicId;
                const incomingEdges = edges.filter((e) => e.toTopicId === node.topicId);

                return (
                  <Pressable
                    key={node.topicId}
                    accessibilityRole="button"
                    accessibilityLabel={`${node.title}, ${cfg.label}, ${pct}% mastery`}
                    onPress={() => onSelectNode(node)}
                    style={({ pressed }) => [
                      styles.nodeCard,
                      {
                        backgroundColor: cfg.bg,
                        borderColor: isSelected ? "#0F172A" : cfg.border,
                        borderWidth: isSelected ? 2 : 1,
                      },
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.nodeTopRow}>
                      <Text style={styles.trackBadge} numberOfLines={1}>
                        {node.branchTrack}
                      </Text>
                      <View style={styles.statusPill}>
                        <Ionicons name={cfg.icon} size={12} color={cfg.color} />
                        <Text style={[styles.statusText, { color: cfg.color }]}>{cfg.label}</Text>
                      </View>
                    </View>

                    <Text style={styles.nodeTitle}>{node.title}</Text>

                    {/* Mastery Progress Bar + Delta */}
                    <View style={styles.masteryRow}>
                      <Text style={styles.masteryLabel}>
                        Est. {pct}% <Text style={styles.targetMuted}>/ {Math.round(node.threshold * 100)}%</Text>
                      </Text>
                      {deltaPct !== 0 && (
                        <Text
                          style={[
                            styles.deltaBadge,
                            { color: deltaPct > 0 ? "#34D399" : "#F87171" },
                          ]}
                        >
                          {deltaPct > 0 ? `+${deltaPct}%` : `${deltaPct}%`}
                        </Text>
                      )}
                    </View>

                    <View style={styles.barBg}>
                      <View
                        style={[
                          styles.barFill,
                          { width: `${Math.min(100, pct)}%`, backgroundColor: cfg.color },
                        ]}
                      />
                    </View>

                    {/* Incoming prerequisite connectors */}
                    {incomingEdges.length > 0 && (
                      <View style={styles.prereqRow}>
                        {incomingEdges.map((edge) => (
                          <View
                            key={edge.edgeId}
                            style={[
                              styles.prereqChip,
                              edge.isSatisfied ? styles.prereqMet : styles.prereqUnmet,
                            ]}
                          >
                            <Ionicons
                              name={edge.isSatisfied ? "checkmark" : "alert-circle"}
                              size={11}
                              color={edge.isSatisfied ? "#059669" : "#D97706"}
                            />
                            <Text
                              style={[
                                styles.prereqText,
                                { color: edge.isSatisfied ? "#065F46" : "#92400E" },
                              ]}
                              numberOfLines={1}
                            >
                              {titleById[edge.fromTopicId] ?? edge.fromTopicId}
                            </Text>
                          </View>
                        ))}
                      </View>
                    )}

                    <View style={styles.footerRow}>
                      <Text style={styles.diffText}>
                        Goal: {Math.round(node.threshold * 100)}%
                      </Text>
                      {node.scenarios.length > 0 && (
                        <View style={styles.scenarioTag}>
                          <Ionicons name="help-buoy-outline" size={11} color="#6D28D9" />
                          <Text style={styles.scenarioTagText}>Practice Case</Text>
                        </View>
                      )}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            {!isLast && (
              <View style={styles.branchConnector}>
                <View style={styles.connectorLine} />
                <View style={styles.connectorBadge}>
                  <Ionicons name="arrow-down" size={14} color="#4F46E5" />
                  <Text style={styles.connectorText}>Unlocks next</Text>
                </View>
                <View style={styles.connectorLine} />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginTop: 4,
  },
  layerContainer: {
    marginBottom: 4,
  },
  layerHeader: {
    color: "#64748B",
    fontSize: 10,
    fontWeight: "bold",
    letterSpacing: 1.3,
    marginBottom: 8,
  },
  nodesGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
  },
  nodeCard: {
    flexGrow: 1,
    flexBasis: 240,
    borderRadius: 14,
    padding: 13,
  },
  pressed: {
    opacity: 0.88,
  },
  nodeTopRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 6,
  },
  trackBadge: {
    color: "#4F46E5",
    fontSize: 10,
    fontWeight: "700",
    textTransform: "uppercase",
    flex: 1,
  },
  statusPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  statusText: {
    fontSize: 10,
    fontWeight: "bold",
  },
  nodeTitle: {
    color: "#0F172A",
    fontSize: 15,
    fontWeight: "bold",
    marginBottom: 8,
  },
  masteryRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 4,
  },
  masteryLabel: {
    color: "#1E293B",
    fontSize: 12,
    fontWeight: "600",
  },
  targetMuted: {
    color: "#64748B",
    fontWeight: "400",
  },
  deltaBadge: {
    fontSize: 12,
    fontWeight: "bold",
  },
  barBg: {
    height: 6,
    backgroundColor: "#E2E8F0",
    borderRadius: 6,
    overflow: "hidden",
    marginBottom: 8,
  },
  barFill: {
    height: "100%",
    borderRadius: 6,
  },
  prereqRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 5,
    marginBottom: 8,
  },
  prereqChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 6,
    maxWidth: "100%",
  },
  prereqMet: {
    backgroundColor: "#D1FAE5",
  },
  prereqUnmet: {
    backgroundColor: "#FEF3C7",
  },
  prereqText: {
    fontSize: 10,
    fontWeight: "600",
    flexShrink: 1,
  },
  footerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  diffText: {
    color: "#64748B",
    fontSize: 11,
  },
  scenarioTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#F3E8FF",
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
  },
  scenarioTagText: {
    color: "#7C3AED",
    fontSize: 10,
    fontWeight: "700",
  },
  branchConnector: {
    flexDirection: "row",
    alignItems: "center",
    marginVertical: 10,
    gap: 8,
  },
  connectorLine: {
    flex: 1,
    height: 1,
    backgroundColor: "#CBD5E1",
  },
  connectorBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: "#EEF2FF",
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#C7D2FE",
  },
  connectorText: {
    color: "#4F46E5",
    fontSize: 11,
    fontWeight: "600",
  },
});
