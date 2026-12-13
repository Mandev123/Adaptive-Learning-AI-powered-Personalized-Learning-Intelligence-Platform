import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";

import BranchTreeVisualizer from "../../components/BranchTreeVisualizer";
import { AuroraDecor, FadeSlideIn } from "../../components/MotionPrimitives";
import { AppPalette, CardShadow, HeroShadow } from "../../constants/theme";
import { getCourseLessons } from "../../config/lessonService";
import { useAuth } from "../../context/AuthContext";
import { useThemeMode } from "../../context/ThemeContext";
import { apiClient } from "../../services/apiClient";
import type {
  BranchNode,
  BranchSimulationResult,
  Lesson,
  MemoryGateResponse,
  Recommendation,
  RootCauseDiagnostic,
  SimulationActionItem,
  SimulationActionType,
  SimulationSubjectSummary,
  SubjectBranchTree,
} from "../../types/domain";

export default function BranchSimulatorScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ courseId?: string }>();
  const { backendOnline, refreshSession } = useAuth();

  const [subjects, setSubjects] = useState<SimulationSubjectSummary[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string>(
    params.courseId || "course_networks"
  );
  const [mode, setMode] = useState<"from_twin" | "fresh_baseline">("from_twin");
  const [tree, setTree] = useState<SubjectBranchTree | null>(null);
  const [lessonsByTopic, setLessonsByTopic] = useState<Record<string, Lesson>>({});
  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(null);

  const [actions, setActions] = useState<SimulationActionItem[]>([]);
  const { palette, isDark } = useThemeMode();
  const [simResult, setSimResult] = useState<BranchSimulationResult | null>(null);
  const [memoryGate, setMemoryGate] = useState<MemoryGateResponse | null>(null);
  const [rootCause, setRootCause] = useState<RootCauseDiagnostic | null>(null);
  const [clearedWarmups, setClearedWarmups] = useState<Record<string, boolean>>({});
  const [revealedWarmup, setRevealedWarmup] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [simulating, setSimulating] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");

  useEffect(() => {
    if (params.courseId && params.courseId !== selectedCourseId) {
      setSelectedCourseId(params.courseId);
      setActions([]);
      setSimResult(null);
      setSelectedTopicId(null);
    }
  }, [params.courseId, selectedCourseId]);

  const loadSubjectTree = useCallback(
    async (courseId: string, simMode: "from_twin" | "fresh_baseline") => {
      if (!backendOnline) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setErrorMsg("");
      try {
        const [subjRes, treeRes, lessonsRes] = await Promise.all([
          apiClient.request<{ subjects: SimulationSubjectSummary[] }>(
            "/api/v1/simulations/subjects"
          ),
          apiClient.request<SubjectBranchTree>(
            `/api/v1/simulations/subjects/${courseId}/tree?mode=${simMode}`
          ),
          getCourseLessons(courseId),
        ]);
        setSubjects(subjRes.subjects);
        setTree(treeRes);
        const lMap: Record<string, Lesson> = {};
        for (const l of lessonsRes.lessons) {
          lMap[l.topicId] = l;
        }
        setLessonsByTopic(lMap);

        setSelectedTopicId((prev) => {
          if (prev && treeRes.nodes.some((n) => n.topicId === prev)) return prev;
          const firstScenarioNode = treeRes.nodes.find((n) => n.scenarios.length > 0);
          return firstScenarioNode?.topicId ?? treeRes.nodes[0]?.topicId ?? null;
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : "Could not load branching topic tree."
        );
      } finally {
        setLoading(false);
      }
    },
    [backendOnline]
  );

  useFocusEffect(
    useCallback(() => {
      if (actions.length === 0) {
        void loadSubjectTree(selectedCourseId, mode);
      }
    }, [actions.length, loadSubjectTree, mode, selectedCourseId])
  );

  async function runSimulationWithActions(
    nextActions: SimulationActionItem[],
    nextCourseId: string = selectedCourseId,
    nextMode: "from_twin" | "fresh_baseline" = mode
  ) {
    if (!backendOnline) return;
    setSimulating(true);
    setErrorMsg("");
    try {
      const res = await apiClient.request<BranchSimulationResult>(
        "/api/v1/simulations/branch/run",
        {
          method: "POST",
          body: {
            courseId: nextCourseId,
            mode: nextMode,
            actions: nextActions,
          },
        }
      );
      setActions(nextActions);
      setSimResult(res);
      setTree(res.tree);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Simulation step failed.");
    } finally {
      setSimulating(false);
    }
  }

  function handleSelectCourse(courseId: string) {
    setSelectedCourseId(courseId);
    setActions([]);
    setSimResult(null);
    setSelectedTopicId(null);
    void loadSubjectTree(courseId, mode);
  }

  function handleToggleMode(nextMode: "from_twin" | "fresh_baseline") {
    setMode(nextMode);
    setActions([]);
    setSimResult(null);
    void loadSubjectTree(selectedCourseId, nextMode);
  }

  function handleResetSimulation() {
    setActions([]);
    setSimResult(null);
    void loadSubjectTree(selectedCourseId, mode);
  }

  function triggerNodeAction(topicId: string, actionType: SimulationActionType) {
    const nextActions: SimulationActionItem[] = [...actions, { topicId, actionType }];
    void runSimulationWithActions(nextActions);
  }

  function triggerScenarioChoice(topicId: string, scenarioId: string, choiceId: string) {
    const nextActions: SimulationActionItem[] = [
      ...actions,
      { topicId, actionType: "scenario_choice", scenarioId, choiceId },
    ];
    void runSimulationWithActions(nextActions);
  }

  const activeNode: BranchNode | undefined =
    tree?.nodes.find((n) => n.topicId === selectedTopicId) ?? tree?.nodes[0];

  useEffect(() => {
    async function loadNodeDiagnostics() {
      if (!backendOnline || !activeNode) {
        setMemoryGate(null);
        setRootCause(null);
        return;
      }
      try {
        const [gateRes, rcRes] = await Promise.all([
          apiClient.request<MemoryGateResponse>(`/api/v1/novel/memory-gates/${activeNode.topicId}`),
          apiClient.request<RootCauseDiagnostic>(`/api/v1/novel/root-cause/${activeNode.topicId}`),
        ]);
        setMemoryGate(gateRes);
        setRootCause(rcRes);
      } catch {
        setMemoryGate(null);
        setRootCause(null);
      }
    }
    void loadNodeDiagnostics();
  }, [activeNode, backendOnline]);

  async function completeWarmupCard(itemId: string) {
    setClearedWarmups((prev) => ({ ...prev, [itemId]: true }));
    if (backendOnline && !itemId.startsWith("warmup_")) {
      try {
        await apiClient.request(`/api/v1/revision/${itemId}/review`, {
          method: "POST",
          body: { rating: "Good" },
        });
      } catch {
        // ignore quietly
      }
    }
  }
  const latestScenarioOutcome =
    simResult?.scenarioOutcomes && simResult.scenarioOutcomes.length > 0
      ? simResult.scenarioOutcomes[simResult.scenarioOutcomes.length - 1]
      : null;
  const simulatedRec: Recommendation | null = simResult?.recommendedNext ?? null;

  return (
    <View style={[styles.screen, { backgroundColor: palette.bg }]}>
      <AuroraDecor dark={isDark} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <FadeSlideIn delay={0}>
          <View style={[styles.heroCard, { backgroundColor: palette.navy }]}>
            <AuroraDecor dark />
            <View style={styles.headerRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heroEyebrow}>STUDY ROADMAP</Text>
                <Text style={styles.heroHeading}>Learning Path Simulator</Text>
                <Text style={styles.heroSubtitle}>
                  See what to study first and preview how passing topics unlocks the next ones — your real grades stay safe.
                </Text>
              </View>
              {actions.length > 0 && (
                <Pressable style={styles.resetBtn} onPress={handleResetSimulation}>
                  <Ionicons name="refresh" size={16} color="#F8FAFC" />
                  <Text style={styles.resetText}>Reset ({actions.length})</Text>
                </Pressable>
              )}
            </View>
          </View>
        </FadeSlideIn>

      {/* Plain-English 3-Step Guide */}
      <View
        style={[
          styles.guideCard,
          { backgroundColor: palette.surface, borderColor: palette.border },
        ]}
      >
        <Text style={[styles.guideTitle, { color: palette.primary }]}>How to use this page (3 quick steps)</Text>
        <Text style={[styles.guideStep, { color: palette.textSecondary }]}>1. Pick a subject below.</Text>
        <Text style={[styles.guideStep, { color: palette.textSecondary }]}>2. Tap any topic box to see what you need before starting it.</Text>
        <Text style={[styles.guideStep, { color: palette.textSecondary }]}>
          3. Tap &ldquo;Suppose I Pass Quiz&rdquo; to preview what unlocks next without changing your real scores.
        </Text>
      </View>

      {!backendOnline ? (
        <View style={styles.card}>
          <Text style={styles.warningTitle}>Offline Mode</Text>
          <Text style={styles.bodyText}>
            Connect to sync live branch progress and interactive subject scenarios.
          </Text>
          <Pressable style={styles.retryBtn} onPress={() => void refreshSession()}>
            <Text style={styles.retryBtnText}>Reconnect Now</Text>
          </Pressable>
        </View>
      ) : (
        <>
          {/* Subject Switcher */}
          <Text style={styles.sectionLabel}>CHOOSE SUBJECT ({subjects.length})</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.subjectRow}
            contentContainerStyle={{ gap: 8 }}
          >
            {subjects.map((subj) => {
              const active = subj.courseId === selectedCourseId;
              const pct = Math.round(subj.summary.overallMastery * 100);
              return (
                <Pressable
                  key={subj.courseId}
                  style={[styles.subjectChip, active && styles.subjectChipActive]}
                  onPress={() => handleSelectCourse(subj.courseId)}
                >
                  <Text
                    style={[styles.subjectChipTitle, active && styles.subjectChipTitleActive]}
                  >
                    {subj.title}
                  </Text>
                  <Text style={styles.subjectChipMeta}>
                    {subj.summary.totalTopics} topics · {pct}% ready
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Baseline Mode Switcher */}
          <View style={styles.modeRow}>
            <Pressable
              style={[styles.modePill, mode === "from_twin" && styles.modePillActive]}
              onPress={() => handleToggleMode("from_twin")}
            >
              <Ionicons
                name="analytics-outline"
                size={14}
                color={mode === "from_twin" ? "#FFFFFF" : "#94A3B8"}
              />
              <Text
                style={[styles.modeText, mode === "from_twin" && styles.modeTextActive]}
              >
                My Current Progress
              </Text>
            </Pressable>
            <Pressable
              style={[styles.modePill, mode === "fresh_baseline" && styles.modePillActive]}
              onPress={() => handleToggleMode("fresh_baseline")}
            >
              <Ionicons
                name="refresh-outline"
                size={14}
                color={mode === "fresh_baseline" ? "#FFFFFF" : "#94A3B8"}
              />
              <Text
                style={[
                  styles.modeText,
                  mode === "fresh_baseline" && styles.modeTextActive,
                ]}
              >
                Start Fresh (0%)
              </Text>
            </Pressable>
          </View>

          {errorMsg !== "" && <Text style={styles.errorText}>{errorMsg}</Text>}

          {loading ? (
            <ActivityIndicator color="#38BDF8" style={{ marginTop: 28 }} />
          ) : (
            tree && (
              <>
                {/* Summary KPI Strip */}
                <View style={styles.kpiRow}>
                  <View style={styles.kpiBox}>
                    <Text style={styles.kpiVal}>
                      {Math.round(tree.summary.overallMastery * 100)}%
                    </Text>
                    <Text style={styles.kpiLabel}>Path Score</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={[styles.kpiVal, { color: "#059669" }]}>
                      {tree.summary.masteredCount}
                    </Text>
                    <Text style={styles.kpiLabel}>Completed</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={[styles.kpiVal, { color: "#2563EB" }]}>
                      {tree.summary.unlockedCount}
                    </Text>
                    <Text style={styles.kpiLabel}>Ready</Text>
                  </View>
                  <View style={styles.kpiBox}>
                    <Text style={[styles.kpiVal, { color: "#64748B" }]}>
                      {tree.summary.blockedCount + tree.summary.needsRepairCount}
                    </Text>
                    <Text style={styles.kpiLabel}>Locked</Text>
                  </View>
                </View>

                {/* Branch Impact Banner */}
                {simResult &&
                  (simResult.branchImpacts.newlyUnlocked.length > 0 ||
                    simResult.branchImpacts.newlyMastered.length > 0 ||
                    simResult.branchImpacts.newlyBlocked.length > 0) && (
                    <View style={styles.impactCard}>
                      <Text style={styles.impactTitle}>WHAT JUST CHANGED</Text>
                      {simResult.branchImpacts.newlyMastered.length > 0 && (
                        <Text style={styles.impactGood}>
                          Completed: {simResult.branchImpacts.newlyMastered.join(", ")}
                        </Text>
                      )}
                      {simResult.branchImpacts.newlyUnlocked.length > 0 && (
                        <Text style={styles.impactGood}>
                          Unlocked next: {simResult.branchImpacts.newlyUnlocked.join(", ")}
                        </Text>
                      )}
                      {simResult.branchImpacts.newlyBlocked.length > 0 && (
                        <Text style={styles.impactWarn}>
                          Needs review first:{" "}
                          {simResult.branchImpacts.newlyBlocked.join(", ")}
                        </Text>
                      )}
                    </View>
                  )}

                {/* Visual Branching DAG */}
                <View style={styles.card}>
                  <View style={styles.cardTitleRow}>
                    <Text style={styles.sectionLabel}>
                      YOUR TOPIC ROADMAP · TAP ANY TOPIC BOX
                    </Text>
                    {simulating && <ActivityIndicator size="small" color="#4F46E5" />}
                  </View>
                  <BranchTreeVisualizer
                    layers={tree.layers}
                    edges={tree.edges}
                    selectedTopicId={activeNode?.topicId ?? null}
                    onSelectNode={(node) => setSelectedTopicId(node.topicId)}
                  />
                </View>

                {/* Selected Node Inspector & What-If Controls */}
                {activeNode && (
                  <View style={styles.inspectorCard}>
                    <View style={styles.inspectorHeader}>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.sectionLabel}>
                          SELECTED TOPIC · {activeNode.branchTrack.toUpperCase()}
                        </Text>
                        <Text style={styles.inspectorTitle}>{activeNode.title}</Text>
                      </View>
                      <Text style={styles.inspectorPct}>
                        {Math.round(activeNode.masteryEstimate * 100)}%
                      </Text>
                    </View>
                    <Text style={styles.bodyText}>{activeNode.description}</Text>

                    <View style={styles.metaChipRow}>
                      <Text style={styles.metaChip}>
                        Current: {Math.round(activeNode.baselineMastery * 100)}%
                      </Text>
                      <Text style={styles.metaChip}>
                        Goal to unlock next: {Math.round(activeNode.threshold * 100)}%
                      </Text>
                    </View>

                    {activeNode.unmetPrerequisites.length > 0 && (
                      <View style={styles.prereqWarnBox}>
                        <Ionicons name="alert-circle" size={16} color="#FBBF24" />
                        <Text style={styles.prereqWarnText}>
                          Complete these first:{" "}
                          {activeNode.unmetPrerequisites
                            .map(
                              (u) =>
                                `${tree.nodes.find((n) => n.topicId === u.topicId)?.title ?? u.topicId} (${Math.round(u.currentMastery * 100)}% of ${Math.round(u.threshold * 100)}%)`
                            )
                            .join("; ")}
                        </Text>
                      </View>
                    )}

                    {/* Forget-Before-Prerequisite Memory Warm-up Gate */}
                    {memoryGate?.gateTriggered &&
                      memoryGate.warmupCards.some((c) => !clearedWarmups[c.itemId]) && (
                        <View style={styles.gateBox}>
                          <Text style={styles.gateTitle}>
                            MEMORY WARM-UP GATE (DECAYED PREREQUISITE)
                          </Text>
                          <Text style={styles.gateSub}>{memoryGate.message}</Text>
                          {memoryGate.warmupCards.map((card) => {
                            const done = clearedWarmups[card.itemId];
                            const revealed = revealedWarmup[card.itemId];
                            return (
                              <View key={card.itemId} style={styles.gateCard}>
                                <Text style={styles.gateCardMeta}>
                                  {card.topicTitle} · Est. retention {card.estimatedRetentionPct}%
                                </Text>
                                <Text style={styles.gateCardQ}>{card.question}</Text>
                                {revealed && (
                                  <Text style={styles.gateCardA}>Answer: {card.answer}</Text>
                                )}
                                <View style={styles.gateBtnRow}>
                                  <Pressable
                                    style={styles.gateShowBtn}
                                    onPress={() =>
                                      setRevealedWarmup((p) => ({ ...p, [card.itemId]: !revealed }))
                                    }
                                  >
                                    <Text style={styles.gateShowText}>
                                      {revealed ? "Hide Answer" : "Show Answer"}
                                    </Text>
                                  </Pressable>
                                  <Pressable
                                    style={[styles.gateDoneBtn, done && { backgroundColor: "#059669" }]}
                                    disabled={done}
                                    onPress={() => void completeWarmupCard(card.itemId)}
                                  >
                                    <Text style={styles.gateDoneText}>
                                      {done ? "✓ Warmed Up" : "Mark Warmed Up"}
                                    </Text>
                                  </Pressable>
                                </View>
                              </View>
                            );
                          })}
                        </View>
                      )}

                    {/* Reverse Root-Cause Trace */}
                    {rootCause?.hasRootGap && rootCause.rootCauseTopic && (
                      <View style={styles.rootBox}>
                        <Text style={styles.rootLabel}>REVERSE ROOT-CAUSE TRACE</Text>
                        <Text style={styles.rootText}>{rootCause.explanation}</Text>
                      </View>
                    )}

                    {/* What-If Simulator Controls */}
                    <Text style={styles.subSectionLabel}>
                      TRY A WHAT-IF TEST (DOES NOT AFFECT REAL GRADES)
                    </Text>
                    <View style={styles.actionGrid}>
                      <Pressable
                        style={[styles.simBtn, styles.simBtnGreen]}
                        onPress={() => triggerNodeAction(activeNode.topicId, "pass_quiz")}
                      >
                        <Text style={styles.simBtnText}>Suppose I Pass Quiz</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.simBtn, styles.simBtnRed]}
                        onPress={() => triggerNodeAction(activeNode.topicId, "fail_quiz")}
                      >
                        <Text style={styles.simBtnText}>Suppose I Need Help</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.simBtn, styles.simBtnBlue]}
                        onPress={() => triggerNodeAction(activeNode.topicId, "master_topic")}
                      >
                        <Text style={styles.simBtnText}>Mark Done (88%)</Text>
                      </Pressable>
                      <Pressable
                        style={[styles.simBtn, styles.simBtnSlate]}
                        onPress={() => triggerNodeAction(activeNode.topicId, "reset_topic")}
                      >
                        <Text style={styles.simBtnText}>Reset Topic</Text>
                      </Pressable>
                    </View>

                    {/* Branching Scenarios inside this Subject Topic */}
                    {activeNode.scenarios.length > 0 && (
                      <View style={styles.scenarioBox}>
                        <Text style={styles.scenarioLabel}>
                          PRACTICE DECISION QUESTION
                        </Text>
                        {activeNode.scenarios.map((scn) => (
                          <View key={scn.scenarioId}>
                            <Text style={styles.scenarioTitle}>{scn.title}</Text>
                            <Text style={styles.scenarioPrompt}>{scn.prompt}</Text>
                            {scn.choices.map((choice) => (
                              <Pressable
                                key={choice.choiceId}
                                style={styles.choiceBtn}
                                onPress={() =>
                                  triggerScenarioChoice(
                                    activeNode.topicId,
                                    scn.scenarioId,
                                    choice.choiceId
                                  )
                                }
                              >
                                <Ionicons
                                  name="git-branch-outline"
                                  size={16}
                                  color="#7C3AED"
                                />
                                <Text style={styles.choiceText}>{choice.label}</Text>
                              </Pressable>
                            ))}
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Latest Scenario Outcome Feedback */}
                    {latestScenarioOutcome &&
                      latestScenarioOutcome.topicId === activeNode.topicId && (
                        <View
                          style={[
                            styles.outcomeBox,
                            latestScenarioOutcome.isOptimal
                              ? styles.outcomeOptimal
                              : styles.outcomeSuboptimal,
                          ]}
                        >
                          <Text style={styles.outcomeTitle}>
                            {latestScenarioOutcome.isOptimal
                              ? "Optimal Branch Decision"
                              : "Suboptimal Branch · Review Needed"}
                          </Text>
                          <Text style={styles.outcomeBody}>
                            {latestScenarioOutcome.impactSummary}
                          </Text>
                          <Text style={styles.outcomeDelta}>
                            Mastery shifted:{" "}
                            {Math.round(latestScenarioOutcome.beforeMastery * 100)}% →{" "}
                            {Math.round(latestScenarioOutcome.afterMastery * 100)}%
                          </Text>
                        </View>
                      )}

                    {/* Jump to Real Activity */}
                    <View style={styles.realJumpRow}>
                      {lessonsByTopic[activeNode.topicId] && (
                        <Pressable
                          style={styles.realJumpBtn}
                          onPress={() =>
                            router.push({
                              pathname: "/lesson",
                              params: {
                                lessonId: lessonsByTopic[activeNode.topicId].lessonId,
                                title: lessonsByTopic[activeNode.topicId].title,
                              },
                            })
                          }
                        >
                          <Text style={styles.realJumpText}>Read Lesson →</Text>
                        </Pressable>
                      )}
                      <Pressable
                        style={styles.realJumpBtn}
                        onPress={() =>
                          router.push({
                            pathname: "/quiz",
                            params: {
                              assessmentId: activeNode.topicId,
                              topicId: activeNode.topicId,
                              courseId: activeNode.courseId,
                              title: activeNode.title,
                            },
                          })
                        }
                      >
                        <Text style={styles.realJumpText}>Take Quiz →</Text>
                      </Pressable>
                    </View>
                  </View>
                )}

                {/* Simulated Adaptive Recommendation */}
                {simulatedRec && (
                  <View style={styles.recCard}>
                    <Text style={styles.sectionLabel}>SUGGESTED NEXT STEP</Text>
                    <Text style={styles.recTitle}>{simulatedRec.title}</Text>
                    <Text style={styles.recReason}>{simulatedRec.reason}</Text>
                    <View style={styles.metaChipRow}>
                      <Text style={styles.metaChip}>
                        Type: {simulatedRec.type.replace("_", " ")}
                      </Text>
                      <Text style={styles.metaChip}>
                        Est. Mastery: {Math.round(simulatedRec.signals.masteryEstimate * 100)}%
                      </Text>
                      <Text style={styles.metaChip}>
                        {simulatedRec.estimatedMinutes} min
                      </Text>
                    </View>
                  </View>
                )}

                {/* Action Log */}
                {simResult && simResult.actionLog.length > 0 && (
                  <View style={styles.card}>
                    <Text style={styles.sectionLabel}>YOUR TEST STEPS</Text>
                    {simResult.actionLog
                      .slice()
                      .reverse()
                      .map((entry) => (
                        <View key={entry.step} style={styles.logRow}>
                          <Text style={styles.logStep}>#{entry.step}</Text>
                          <View style={{ flex: 1 }}>
                            <Text style={styles.logSummary}>{entry.summary}</Text>
                            <Text style={styles.logDelta}>
                              {Math.round(entry.beforeMastery * 100)}% →{" "}
                              {Math.round(entry.afterMastery * 100)}% (
                              {entry.delta >= 0 ? "+" : ""}
                              {Math.round(entry.delta * 100)}%)
                            </Text>
                          </View>
                        </View>
                      ))}
                  </View>
                )}

                <Text style={styles.disclaimer}>{tree.disclaimer}</Text>
              </>
            )
          )}
        </>
      )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppPalette.bg },
  content: { padding: 18, paddingTop: 32, paddingBottom: 46 },
  heroCard: {
    backgroundColor: AppPalette.navy,
    borderRadius: 24,
    padding: 20,
    marginBottom: 14,
    overflow: "hidden",
    ...HeroShadow,
  },
  headerRow: { flexDirection: "row", alignItems: "flex-start", gap: 10 },
  heroEyebrow: {
    color: "#93C5FD",
    fontSize: 10.5,
    fontWeight: "800",
    letterSpacing: 1.6,
    marginBottom: 4,
  },
  heroHeading: { color: "#FFFFFF", fontSize: 24, fontWeight: "800" },
  heroSubtitle: { color: "#CBD5E1", fontSize: 12.5, marginTop: 4, lineHeight: 18 },
  eyebrow: {
    color: AppPalette.primary,
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1.8,
    marginBottom: 4,
  },
  heading: { color: AppPalette.text, fontSize: 26, fontWeight: "bold" },
  subtitle: { color: AppPalette.textSecondary, fontSize: 13, marginTop: 4, lineHeight: 18 },
  guideCard: {
    backgroundColor: AppPalette.surface,
    borderRadius: 18,
    padding: 15,
    borderWidth: 1,
    borderColor: AppPalette.border,
    marginBottom: 14,
    gap: 3,
    ...CardShadow,
  },
  guideTitle: { color: AppPalette.navy, fontSize: 13.5, fontWeight: "800", marginBottom: 3 },
  guideStep: { color: AppPalette.textSecondary, fontSize: 12, lineHeight: 18 },
  resetBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: AppPalette.primary,
    paddingHorizontal: 11,
    paddingVertical: 8,
    borderRadius: 11,
  },
  resetText: { color: "#FFFFFF", fontSize: 12, fontWeight: "700" },
  sectionLabel: {
    color: AppPalette.primary,
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    marginBottom: 8,
  },
  subjectRow: { marginBottom: 14 },
  subjectChip: {
    backgroundColor: AppPalette.surface,
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  subjectChipActive: {
    backgroundColor: AppPalette.surfaceTintIndigo,
    borderColor: AppPalette.primary,
  },
  subjectChipTitle: { color: "#1E293B", fontSize: 13, fontWeight: "700" },
  subjectChipTitleActive: { color: AppPalette.navy },
  subjectChipMeta: { color: AppPalette.textMuted, fontSize: 11, marginTop: 2 },
  modeRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  modePill: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: AppPalette.surface,
    borderWidth: 1,
    borderColor: AppPalette.border,
    borderRadius: 13,
    paddingVertical: 10,
  },
  modePillActive: { backgroundColor: AppPalette.primary, borderColor: AppPalette.primary },
  modeText: { color: "#475569", fontSize: 12, fontWeight: "700" },
  modeTextActive: { color: "#FFFFFF" },
  errorText: { color: "#DC2626", fontSize: 13, marginBottom: 12 },
  kpiRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  kpiBox: {
    flex: 1,
    backgroundColor: AppPalette.surface,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: AppPalette.border,
    alignItems: "center",
    ...CardShadow,
  },
  kpiVal: { color: AppPalette.primary, fontSize: 18, fontWeight: "800" },
  kpiLabel: { color: "#64748B", fontSize: 10, marginTop: 2 },
  impactCard: {
    backgroundColor: "#ECFDF5",
    borderColor: "#10B981",
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    marginBottom: 14,
    gap: 4,
  },
  impactTitle: { color: "#047857", fontSize: 11, fontWeight: "bold", letterSpacing: 1 },
  impactGood: { color: "#065F46", fontSize: 12, fontWeight: "600" },
  impactWarn: { color: "#B45309", fontSize: 12, fontWeight: "600" },
  card: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#E2E8F0",
    marginBottom: 16,
  },
  cardTitleRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  inspectorCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#818CF8",
    marginBottom: 16,
  },
  inspectorHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    gap: 10,
  },
  inspectorTitle: { color: "#0F172A", fontSize: 18, fontWeight: "bold", marginBottom: 6 },
  inspectorPct: { color: "#4F46E5", fontSize: 24, fontWeight: "bold" },
  bodyText: { color: "#475569", fontSize: 13, lineHeight: 19 },
  metaChipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 },
  metaChip: {
    backgroundColor: "#F1F5F9",
    color: "#1E293B",
    fontSize: 11,
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 8,
  },
  prereqWarnBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#FFFBEB",
    borderColor: "#FCD34D",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  prereqWarnText: { color: "#92400E", fontSize: 12, flex: 1 },
  gateBox: {
    backgroundColor: "#EFF6FF",
    borderWidth: 1,
    borderColor: "#93C5FD",
    borderRadius: 12,
    padding: 12,
    marginTop: 10,
  },
  gateTitle: { color: "#1D4ED8", fontSize: 11, fontWeight: "800", letterSpacing: 1 },
  gateSub: { color: "#1E3A8A", fontSize: 12, marginTop: 3, marginBottom: 8 },
  gateCard: {
    backgroundColor: "#FFFFFF",
    borderRadius: 10,
    padding: 10,
    borderWidth: 1,
    borderColor: "#DBEAFE",
    marginTop: 6,
  },
  gateCardMeta: { color: "#2563EB", fontSize: 11, fontWeight: "700" },
  gateCardQ: { color: "#0F172A", fontSize: 12, fontWeight: "600", marginTop: 3 },
  gateCardA: { color: "#059669", fontSize: 12, marginTop: 5 },
  gateBtnRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  gateShowBtn: {
    flex: 1,
    backgroundColor: "#F1F5F9",
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
  },
  gateShowText: { color: "#334155", fontSize: 11, fontWeight: "700" },
  gateDoneBtn: {
    flex: 1,
    backgroundColor: "#2563EB",
    paddingVertical: 7,
    borderRadius: 8,
    alignItems: "center",
  },
  gateDoneText: { color: "#FFFFFF", fontSize: 11, fontWeight: "bold" },
  rootBox: {
    backgroundColor: "#F5F3FF",
    borderWidth: 1,
    borderColor: "#DDD6FE",
    borderRadius: 10,
    padding: 10,
    marginTop: 10,
  },
  rootLabel: { color: "#6D28D9", fontSize: 10, fontWeight: "800", letterSpacing: 1 },
  rootText: { color: "#4C1D95", fontSize: 12, marginTop: 3, lineHeight: 17 },
  subSectionLabel: {
    color: "#64748B",
    fontSize: 10,
    fontWeight: "bold",
    letterSpacing: 1.2,
    marginTop: 14,
    marginBottom: 8,
  },
  actionGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  simBtn: {
    flexGrow: 1,
    flexBasis: 140,
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    alignItems: "center",
  },
  simBtnGreen: { backgroundColor: "#059669" },
  simBtnRed: { backgroundColor: "#DC2626" },
  simBtnBlue: { backgroundColor: "#2563EB" },
  simBtnSlate: { backgroundColor: "#475569" },
  simBtnText: { color: "#FFFFFF", fontSize: 12, fontWeight: "bold" },
  scenarioBox: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: "#E2E8F0",
  },
  scenarioLabel: {
    color: "#7C3AED",
    fontSize: 11,
    fontWeight: "bold",
    letterSpacing: 1.1,
    marginBottom: 6,
  },
  scenarioTitle: { color: "#0F172A", fontSize: 15, fontWeight: "bold", marginBottom: 4 },
  scenarioPrompt: { color: "#475569", fontSize: 13, lineHeight: 19, marginBottom: 10 },
  choiceBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: "#F5F3FF",
    borderWidth: 1,
    borderColor: "#DDD6FE",
    borderRadius: 10,
    padding: 11,
    marginBottom: 8,
  },
  choiceText: { color: "#4C1D95", fontSize: 12, fontWeight: "600", flex: 1 },
  outcomeBox: { borderRadius: 10, padding: 12, marginTop: 6, borderWidth: 1 },
  outcomeOptimal: { backgroundColor: "#ECFDF5", borderColor: "#10B981" },
  outcomeSuboptimal: { backgroundColor: "#FFF7ED", borderColor: "#F97316" },
  outcomeTitle: { color: "#0F172A", fontSize: 13, fontWeight: "bold", marginBottom: 4 },
  outcomeBody: { color: "#334155", fontSize: 12, lineHeight: 17 },
  outcomeDelta: { color: "#4F46E5", fontSize: 12, fontWeight: "700", marginTop: 6 },
  realJumpRow: { flexDirection: "row", gap: 8, marginTop: 14 },
  realJumpBtn: {
    flex: 1,
    backgroundColor: "#EEF2FF",
    borderWidth: 1,
    borderColor: "#C7D2FE",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  realJumpText: { color: "#4F46E5", fontSize: 12, fontWeight: "bold" },
  recCard: {
    backgroundColor: "#EFF6FF",
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: "#BFDBFE",
    marginBottom: 16,
  },
  recTitle: { color: "#0F172A", fontSize: 17, fontWeight: "bold", marginBottom: 4 },
  recReason: { color: "#334155", fontSize: 13, lineHeight: 19 },
  logRow: {
    flexDirection: "row",
    gap: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#F1F5F9",
  },
  logStep: { color: "#4F46E5", fontSize: 12, fontWeight: "bold", width: 26 },
  logSummary: { color: "#0F172A", fontSize: 12, fontWeight: "600" },
  logDelta: { color: "#64748B", fontSize: 11, marginTop: 2 },
  warningTitle: { color: "#D97706", fontSize: 16, fontWeight: "bold", marginBottom: 6 },
  retryBtn: {
    marginTop: 12,
    backgroundColor: "#4F46E5",
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: "center",
  },
  retryBtnText: { color: "#FFFFFF", fontSize: 13, fontWeight: "bold" },
  disclaimer: { color: "#64748B", fontSize: 11, textAlign: "center", marginTop: 4 },
});
