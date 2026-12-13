export type UserRole = "student" | "teacher" | "admin";
export type RecallRating = "Again" | "Hard" | "Good" | "Easy";
export type ExplanationLevel = "beginner" | "intermediate" | "advanced";

export interface UserPreferences {
  collectConfidence: boolean;
  explanationLevel: ExplanationLevel;
  dailyGoalMinutes: number;
}

export interface UserConsent {
  analytics: boolean;
  researchExport: boolean;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  assignedCourseIds: string[];
  preferences: UserPreferences;
  consent: UserConsent;
}

export interface Course {
  courseId: string;
  title: string;
  description: string;
  subject: string;
  difficulty: string;
  isPublished: boolean;
  isSampleData?: boolean;
  enrolled?: boolean;
}

export interface Topic {
  topicId: string;
  courseId: string;
  title: string;
  description: string;
  order: number;
  masteryThreshold: number;
  estimatedMinutes: number;
  masteryEstimate?: number;
}

export interface TopicEdge {
  edgeId: string;
  courseId: string;
  fromTopicId: string;
  toTopicId: string;
  relationType: "prerequisite" | "related";
  minMasteryThreshold: number;
}

export interface Lesson {
  id: string;
  lessonId: string;
  courseId: string;
  topicId: string;
  title: string;
  description: string;
  difficulty: string;
  subject: string;
  estimatedMinutes: number;
  order?: number;
  contentMarkdown?: string;
  checkpoints?: string[];
  isAIGenerated: boolean;
  isSampleData?: boolean;
  completed?: boolean;
  progress?: number;
  topicMastery?: number;
}

export interface QuizQuestion {
  questionId: string;
  courseId: string;
  topicId: string;
  lessonId?: string | null;
  questionType: "mcq" | "true_false" | "short_answer";
  prompt: string;
  options: string[];
  difficulty: string;
  difficultyBand: string;
}

export interface TelemetryInsights {
  hesitationIndex: number;
  guessRiskCount: number;
  optionSwitchTotal: number;
  hesitantCorrectCount: number;
  summary: string;
}

export interface RootCauseDiagnostic {
  topicId: string;
  topicTitle: string;
  hasRootGap: boolean;
  rootCauseTopic?: {
    topicId: string;
    title: string;
    depth: number;
    masteryPct: number;
    thresholdPct: number;
    recentMistakes: number;
    isWeak: boolean;
  } | null;
  explanation: string;
}

export interface AssessmentResult {
  attemptId: string;
  assessmentId: string;
  score: number;
  correctCount: number;
  totalCount: number;
  submittedAt: string;
  disclaimer: string;
  telemetryInsights?: TelemetryInsights;
  rootCauseDiagnostics?: RootCauseDiagnostic | null;
  results: Array<{
    questionId: string;
    topicId: string;
    isCorrect: boolean;
    submittedAnswer: string;
    correctAnswer: string;
    explanation: string;
    updatedMastery: number;
  }>;
}

export interface LearningEventPayload {
  eventType:
    | "lesson_viewed"
    | "lesson_completed"
    | "quiz_answer_submitted"
    | "flashcard_reviewed"
    | "recommendation_accepted"
    | "recommendation_skipped"
    | "tutor_question_asked";
  courseId?: string | null;
  topicId?: string | null;
  lessonId?: string | null;
  questionId?: string | null;
  isCorrect?: boolean | null;
  responseTimeMs?: number | null;
  attemptNumber?: number | null;
  confidence?: number | null;
  recallRating?: RecallRating | null;
  clientOccurredAt?: string;
  idempotencyKey: string;
  schemaVersion?: number;
  metadata?: Record<string, unknown>;
}

export interface MasteryRecord {
  recordId: string;
  uid: string;
  topicId: string;
  topicTitle?: string;
  courseId: string;
  masteryProbability: number;
  threshold?: number;
  evidenceCount: number;
  correctCount: number;
  avgResponseTimeMs?: number | null;
  confidenceStatus: string;
  suggestedDifficulty: string;
  modelVersion: string;
  lastEvidenceAt: string;
  updatedAt: string;
}

export interface StudentTwin {
  uid: string;
  overallMastery: number;
  topicsTracked: number;
  strengths: Array<{
    topicId: string;
    title: string;
    masteryProbability: number;
    threshold: number;
  }>;
  gaps: Array<{
    topicId: string;
    title: string;
    masteryProbability: number;
    threshold: number;
  }>;
  confidenceCalibration: {
    status: string;
    ratedCount: number;
    overconfidentCount: number;
    uncertainCount: number;
    calibratedCount: number;
    note?: string;
  };
  modelVersion: string;
  updatedAt: string;
}

export interface Recommendation {
  activityId: string;
  type:
    | "due_review"
    | "prerequisite_review"
    | "topic_practice"
    | "new_lesson"
    | "challenge";
  topicId: string;
  courseId?: string | null;
  lessonId?: string | null;
  title: string;
  estimatedMinutes: number;
  reason: string;
  signals: {
    masteryEstimate: number;
    threshold: number;
    dueReview: boolean;
  };
  modelVersion: string;
  alternatives?: Recommendation[];
}

export interface TutorSourceRef {
  documentId: string;
  filename: string;
  chunkId: string;
  pageOrSlide: string;
  excerpt: string;
  score: number;
}

export interface TutorChatResponse {
  answer: string;
  grounded: boolean;
  insufficientEvidence: boolean;
  sources: TutorSourceRef[];
  topicId?: string | null;
  masteryEstimate?: number | null;
  modelVersion: string;
}

export interface DecayPoint {
  day: number;
  label?: string;
  retentionPct: number;
}

export interface RevisionItem {
  scheduleId: string;
  uid: string;
  itemId: string;
  lessonId?: string | null;
  topicId: string;
  topicTitle?: string;
  courseId: string;
  courseTitle?: string;
  question: string;
  answer: string;
  difficulty: string;
  repetitionCount: number;
  intervalDays: number;
  easeFactor: number;
  lastRating?: RecallRating | null;
  lastReviewedAt?: string | null;
  dueAt: string;
  performanceLabel?: "Excellent" | "Good" | "Average" | "Poor";
  estimatedRetentionPct?: number;
  stabilityDays?: number;
  daysUntilDue?: number;
  nextRevisionLabel?: string;
  daysUntilForgetting?: number;
  isDueNow?: boolean;
  decayProjection?: DecayPoint[];
}

export interface TopicDecayRow {
  topicId: string;
  topicTitle: string;
  courseId: string;
  courseTitle: string;
  cardCount: number;
  performanceLabel: "Excellent" | "Good" | "Average" | "Poor";
  lastRating?: RecallRating | null;
  estimatedRetentionPct: number;
  stabilityDays: number;
  daysUntilDue: number;
  nextRevisionLabel: string;
  daysUntilForgetting: number;
  decayProjection: DecayPoint[];
}

export interface MemoryDecayDashboard {
  summary: {
    cardsToReviewToday: number;
    reviewedToday: number;
    avgRetentionRate: number;
    totalCards: number;
    atRiskCount: number;
    conceptsTracked: number;
  };
  scheduleBuckets: {
    today: number;
    tomorrow: number;
    thisWeek: number;
    nextWeek: number;
    later: number;
  };
  topicScheduleTable: TopicDecayRow[];
  aggregateDecayCurve: DecayPoint[];
  items: RevisionItem[];
  modelVersion: string;
  disclaimer: string;
}

export interface StudyTask {
  taskId: string;
  topicId: string;
  courseId: string;
  title: string;
  estimatedMinutes: number;
  masteryAtPlan: number;
  priorityScore: number;
  status: "pending" | "completed" | "rescheduled";
  scheduledDate: string;
}

export interface StudyPlan {
  planId: string;
  uid: string;
  title: string;
  examDate: string;
  dailyMinutes: number;
  subjects: string[];
  tasks: StudyTask[];
  createdAt: string;
  updatedAt: string;
}

export interface StudentAnalytics {
  uid: string;
  metricLabel: string;
  timeRange: string;
  lastUpdatedAt: string;
  modelVersion: string;
  overallMasteryEstimate: number;
  totalLearningEvents: number;
  assessmentsCompleted: number;
  dueRevisionCount: number;
  retentionEstimate: number | null;
  topicBreakdown: Array<{
    topicId: string;
    title: string;
    masteryEstimate: number;
    evidenceCount: number;
    suggestedDifficulty: string;
    confidenceStatus: string;
    lastEvidenceAt: string;
  }>;
  recentQuizScores: Array<{
    attemptId: string;
    courseId: string;
    topicId?: string | null;
    score: number;
    submittedAt: string;
  }>;
  recommendationHistory: Array<{
    recId: string;
    type: string;
    title: string;
    reason: string;
    createdAt: string;
  }>;
  disclaimer: string;
}

export interface AIGeneration {
  generationId: string;
  uid: string;
  courseId: string;
  topicId?: string | null;
  documentId?: string | null;
  generationType: string;
  status: "draft" | "approved" | "rejected";
  modelName: string;
  promptVersion: string;
  sourceChunkIds: string[];
  payload: {
    mcqs?: Array<{
      questionId: string;
      prompt: string;
      options?: string[];
      correctAnswer: string;
      explanation?: string;
      difficulty?: string;
    }>;
    trueFalse?: Array<{
      questionId: string;
      prompt: string;
      options?: string[];
      correctAnswer: string;
      explanation?: string;
      difficulty?: string;
    }>;
    flashcards?: Array<{ itemId: string; question: string; answer: string }>;
    summary?: string;
  };
  createdAt: string;
}

export interface TeacherClassAnalytics {
  courseId: string;
  courseTitle: string;
  enrolledStudents: number;
  assessmentAttempts: number;
  averageAssessmentScore: number | null;
  pendingAIDrafts: number;
  metricLabel: string;
  timeRange: string;
  lastUpdatedAt: string;
  topicSummaries: Array<{
    topicId: string;
    title: string;
    studentsWithEvidence: number;
    averageMasteryEstimate: number | null;
    studentsBelowThreshold: number;
  }>;
}

export type BranchNodeStatus = "mastered" | "unlocked" | "needs_repair" | "blocked";

export interface BranchScenarioChoice {
  choiceId: string;
  label: string;
  isOptimal: boolean;
  impactSummary: string;
  recommendedFollowUpTopicId?: string;
}

export interface BranchScenario {
  scenarioId: string;
  topicId: string;
  title: string;
  prompt: string;
  choices: BranchScenarioChoice[];
}

export interface BranchNode {
  topicId: string;
  courseId: string;
  title: string;
  description: string;
  layer: number;
  branchTrack: string;
  masteryEstimate: number;
  baselineMastery: number;
  delta: number;
  threshold: number;
  status: BranchNodeStatus;
  suggestedDifficulty: string;
  difficultyDescription: string;
  estimatedMinutes: number;
  parentIds: string[];
  childIds: string[];
  unmetPrerequisites: Array<{
    topicId: string;
    currentMastery: number;
    threshold: number;
    gap: number;
  }>;
  scenarios: BranchScenario[];
}

export interface BranchEdge extends TopicEdge {
  sourceMastery: number;
  isSatisfied: boolean;
}

export interface SubjectBranchTree {
  course: Course;
  mode: "from_twin" | "fresh_baseline";
  modelVersion: string;
  layers: Array<{
    layer: number;
    nodes: BranchNode[];
  }>;
  nodes: BranchNode[];
  edges: BranchEdge[];
  summary: {
    totalTopics: number;
    masteredCount: number;
    unlockedCount: number;
    needsRepairCount: number;
    blockedCount: number;
    overallMastery: number;
    cyclesDetected: number;
  };
  disclaimer: string;
}

export interface SimulationSubjectSummary {
  courseId: string;
  title: string;
  subject: string;
  difficulty: string;
  description: string;
  layerCount: number;
  scenarioCount: number;
  summary: SubjectBranchTree["summary"];
}

export type SimulationActionType =
  | "pass_quiz"
  | "fail_quiz"
  | "master_topic"
  | "reset_topic"
  | "scenario_choice";

export interface SimulationActionItem {
  topicId: string;
  actionType: SimulationActionType;
  scenarioId?: string;
  choiceId?: string;
}

export interface BranchSimulationResult {
  tree: SubjectBranchTree;
  recommendedNext: Recommendation;
  branchImpacts: {
    newlyUnlocked: string[];
    newlyBlocked: string[];
    newlyMastered: string[];
  };
  actionLog: Array<{
    step: number;
    topicId: string;
    topicTitle: string;
    actionType: SimulationActionType;
    beforeMastery: number;
    afterMastery: number;
    delta: number;
    summary: string;
  }>;
  scenarioOutcomes: Array<{
    scenarioId: string;
    topicId: string;
    title: string;
    choiceId: string;
    choiceLabel: string;
    isOptimal: boolean;
    impactSummary: string;
    recommendedFollowUpTopicId?: string;
    beforeMastery: number;
    afterMastery: number;
  }>;
}

export interface MemoryGateResponse {
  topicId: string;
  topicTitle: string;
  gateTriggered: boolean;
  decayedPrerequisites: Array<{
    topicId: string;
    title: string;
    bktMasteryPct: number;
    estimatedRetentionPct: number;
    thresholdPct: number;
  }>;
  warmupCards: Array<{
    itemId: string;
    topicId: string;
    topicTitle: string;
    question: string;
    answer: string;
    estimatedRetentionPct: number;
  }>;
  message: string;
}

export interface SyllabusGapResponse {
  documentId: string;
  filename: string;
  courseId: string;
  courseTitle: string;
  coveragePct: number;
  totalTopics: number;
  coveredTopics: Array<{
    topicId: string;
    title: string;
    matchedKeywords: string[];
    coverageScore: number;
  }>;
  missingTopics: Array<{
    topicId: string;
    title: string;
    missingKeywords: string[];
    coverageScore: number;
  }>;
  recommendedCatchupPrompt: string;
  summary: string;
}

export interface ExamForecastResponse {
  courseId: string;
  daysUntilExam: number;
  currentReadinessPct: number;
  projectedExamScorePct: number;
  counterfactualWithPracticePct: number;
  expectedGainPct: number;
  recommendedPracticeTopics: Array<{
    topicId: string;
    title: string;
    currentMasteryPct: number;
    projectedRetentionPct: number;
    projectedExamMasteryPct: number;
  }>;
  topicForecasts: Array<{
    topicId: string;
    title: string;
    currentMasteryPct: number;
    projectedRetentionPct: number;
    projectedExamMasteryPct: number;
    stabilityDays: number;
  }>;
  headline: string;
}

export interface VivaPromptResponse {
  topicId: string;
  topicTitle: string;
  questionId?: string | null;
  vivaPrompt: string;
  modelVersion: string;
}

export interface VivaEvaluateResponse {
  passed: boolean;
  score: number;
  feedback: string;
  updatedMastery?: number | null;
  modelVersion: string;
}

export interface ClassTrapItem {
  trapId: string;
  topicId: string;
  topicTitle: string;
  flawedClaim: string;
  mistakeFrequencyPct: number;
  options: string[];
  correctOption: string;
  explanation: string;
}
