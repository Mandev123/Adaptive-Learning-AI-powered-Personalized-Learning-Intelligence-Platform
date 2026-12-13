import { collection, getDocs } from "firebase/firestore";
import { apiClient } from "../services/apiClient";
import type {
  DecayPoint,
  MemoryDecayDashboard,
  RecallRating,
  RevisionItem,
  TopicDecayRow,
} from "../types/domain";
import { db } from "./firebase";

export type Flashcard = {
  id: string;
  itemId: string;
  topicId: string;
  topicTitle?: string;
  courseId: string;
  courseTitle?: string;
  question: string;
  answer: string;
  difficulty: string;
  order: number;
  isAIGenerated: boolean;
  dueAt?: string;
  intervalDays?: number;
  easeFactor?: number;
  repetitionCount?: number;
  lastRating?: RecallRating | null;
  performanceLabel?: "Excellent" | "Good" | "Average" | "Poor";
  estimatedRetentionPct?: number;
  stabilityDays?: number;
  daysUntilDue?: number;
  nextRevisionLabel?: string;
  daysUntilForgetting?: number;
  decayProjection?: DecayPoint[];
};

const HORIZON_DAYS = [0, 1, 2, 4, 7, 14];

function buildDecayProjection(stability: number, daysSince: number): DecayPoint[] {
  return HORIZON_DAYS.map((d) => ({
    day: d,
    label: d === 0 ? "Now" : `D+${d}`,
    retentionPct: Math.round(Math.max(5, Math.min(100, Math.exp(-(daysSince + d) / Math.max(0.6, stability)) * 100))),
  }));
}

export function computeLocalSm2(
  repCount: number,
  intervalDays: number,
  easeFactor: number,
  rating: RecallRating
): {
  repetitionCount: number;
  intervalDays: number;
  easeFactor: number;
  performanceLabel: "Excellent" | "Good" | "Average" | "Poor";
  nextRevisionLabel: string;
  daysUntilDue: number;
  stabilityDays: number;
  estimatedRetentionPct: number;
  decayProjection: DecayPoint[];
} {
  let newRep = repCount;
  let newInterval = intervalDays;
  let newEf = Math.max(1.3, easeFactor);

  if (rating === "Again") {
    newRep = 0;
    newInterval = 1;
    newEf = Math.max(1.3, Number((newEf - 0.2).toFixed(2)));
  } else if (rating === "Hard") {
    newRep = Math.max(1, repCount);
    newInterval = intervalDays <= 1 ? 2 : Math.max(2, Math.round(intervalDays * 1.2));
    newEf = Math.max(1.3, Number((newEf - 0.14).toFixed(2)));
  } else if (rating === "Good") {
    newRep = repCount + 1;
    newInterval = newRep === 1 ? 1 : newRep === 2 ? 4 : Math.max(newRep, Math.round(intervalDays * newEf));
  } else {
    newRep = repCount + 1;
    newInterval = newRep === 1 ? 4 : newRep === 2 ? 7 : Math.max(7, Math.round(intervalDays * newEf * 1.3));
    newEf = Math.max(1.3, Number((newEf + 0.15).toFixed(2)));
  }

  const performanceLabel: "Excellent" | "Good" | "Average" | "Poor" =
    rating === "Easy" || newInterval >= 7
      ? "Excellent"
      : rating === "Good" || newInterval >= 4
        ? "Good"
        : rating === "Hard" || newInterval >= 2
          ? "Average"
          : "Poor";

  const nextRevisionLabel = newInterval <= 1 ? "Tomorrow" : `${newInterval} days`;
  const mult = rating === "Again" ? 1.25 : rating === "Hard" ? 1.45 : rating === "Good" ? 1.75 : 2.1;
  const stabilityDays = Number(Math.max(1.25, newInterval * mult).toFixed(1));

  return {
    repetitionCount: newRep,
    intervalDays: newInterval,
    easeFactor: newEf,
    performanceLabel,
    nextRevisionLabel,
    daysUntilDue: newInterval,
    stabilityDays,
    estimatedRetentionPct: 96,
    decayProjection: buildDecayProjection(stabilityDays, 0.05),
  };
}

export const SAMPLE_FLASHCARDS: Flashcard[] = [
  {
    id: "fc_sub_poor",
    itemId: "fc_sub_poor",
    topicId: "topic_ip_subnetting",
    topicTitle: "Subnetting (CIDR)",
    courseId: "course_networks",
    courseTitle: "Computer Networks",
    question: "Subnetting: How many usable hosts exist in a /26 IPv4 subnet?",
    answer: "62 usable hosts (32 - 26 = 6 host bits; 2^6 - 2 = 62, excluding network and broadcast addresses).",
    difficulty: "Intermediate",
    order: 1,
    isAIGenerated: false,
    intervalDays: 1,
    easeFactor: 2.3,
    repetitionCount: 0,
    lastRating: "Again",
    performanceLabel: "Poor",
    estimatedRetentionPct: 58,
    stabilityDays: 1.3,
    daysUntilDue: 0,
    nextRevisionLabel: "Tomorrow",
    daysUntilForgetting: 0.2,
    decayProjection: buildDecayProjection(1.3, 0.7),
  },
  {
    id: "fc_udp_avg",
    itemId: "fc_udp_avg",
    topicId: "topic_tcp_ip",
    topicTitle: "UDP Transport",
    courseId: "course_networks",
    courseTitle: "Computer Networks",
    question: "UDP: Why does DNS or live voice traffic often prefer UDP over TCP?",
    answer: "UDP is connectionless with minimal 8-byte headers and zero handshake or head-of-line retransmission delay.",
    difficulty: "Intermediate",
    order: 2,
    isAIGenerated: false,
    intervalDays: 2,
    easeFactor: 2.36,
    repetitionCount: 1,
    lastRating: "Hard",
    performanceLabel: "Average",
    estimatedRetentionPct: 74,
    stabilityDays: 2.8,
    daysUntilDue: 2,
    nextRevisionLabel: "2 days",
    daysUntilForgetting: 0.8,
    decayProjection: buildDecayProjection(2.8, 0.8),
  },
  {
    id: "fc_route_good",
    itemId: "fc_route_good",
    topicId: "topic_routing_algorithms",
    topicTitle: "Routing",
    courseId: "course_networks",
    courseTitle: "Computer Networks",
    question: "Routing: Which algorithm does OSPF (Link-State) run vs RIP (Distance-Vector)?",
    answer: "OSPF runs Dijkstra's shortest-path algorithm on full link-state graphs; RIP uses Bellman-Ford neighbor updates.",
    difficulty: "Advanced",
    order: 3,
    isAIGenerated: false,
    intervalDays: 4,
    easeFactor: 2.5,
    repetitionCount: 2,
    lastRating: "Good",
    performanceLabel: "Good",
    estimatedRetentionPct: 86,
    stabilityDays: 6.2,
    daysUntilDue: 4,
    nextRevisionLabel: "4 days",
    daysUntilForgetting: 1.8,
    decayProjection: buildDecayProjection(6.2, 0.5),
  },
  {
    id: "fc_tcp_excel",
    itemId: "fc_tcp_excel",
    topicId: "topic_tcp_ip",
    topicTitle: "TCP",
    courseId: "course_networks",
    courseTitle: "Computer Networks",
    question: "TCP: What 3 packets establish a reliable connection in the 3-way handshake?",
    answer: "SYN -> SYN-ACK -> ACK, synchronizing initial sequence numbers and receive windows.",
    difficulty: "Intermediate",
    order: 4,
    isAIGenerated: false,
    intervalDays: 7,
    easeFactor: 2.65,
    repetitionCount: 3,
    lastRating: "Easy",
    performanceLabel: "Excellent",
    estimatedRetentionPct: 94,
    stabilityDays: 12.5,
    daysUntilDue: 7,
    nextRevisionLabel: "7 days",
    daysUntilForgetting: 4.1,
    decayProjection: buildDecayProjection(12.5, 0.4),
  },
  {
    id: "fc_rag_1",
    itemId: "fc_rag_1",
    topicId: "topic_rag_nlp",
    topicTitle: "NLP & RAG Systems",
    courseId: "course_cs_ai",
    courseTitle: "CS, AI & Deep Learning",
    question: "RAG Security: When must document access authorization run in a grounded AI Tutor?",
    answer: "Before similarity retrieval, so unauthorized private chunks are never retrieved or placed into prompt context.",
    difficulty: "Advanced",
    order: 5,
    isAIGenerated: false,
    intervalDays: 0,
    easeFactor: 2.5,
    repetitionCount: 0,
    lastRating: null,
    performanceLabel: "Poor",
    estimatedRetentionPct: 62,
    stabilityDays: 1.5,
    daysUntilDue: 0,
    nextRevisionLabel: "Due now",
    daysUntilForgetting: 0.1,
    decayProjection: buildDecayProjection(1.5, 0.7),
  },
  {
    id: "fc_sql_1",
    itemId: "fc_sql_1",
    topicId: "topic_db_sql",
    topicTitle: "SQL Joins",
    courseId: "course_databases",
    courseTitle: "Database Systems & SQL",
    question: "SQL Joins: How do you find enrolled students with zero quiz attempts?",
    answer: "Use LEFT JOIN assessment_attempts and filter WHERE attempt_id IS NULL.",
    difficulty: "Intermediate",
    order: 6,
    isAIGenerated: false,
    intervalDays: 4,
    easeFactor: 2.5,
    repetitionCount: 2,
    lastRating: "Good",
    performanceLabel: "Good",
    estimatedRetentionPct: 87,
    stabilityDays: 6.2,
    daysUntilDue: 4,
    nextRevisionLabel: "4 days",
    daysUntilForgetting: 1.9,
    decayProjection: buildDecayProjection(6.2, 0.5),
  },
  {
    id: "fc_grad_1",
    itemId: "fc_grad_1",
    topicId: "topic_math_gradients",
    topicTitle: "Gradients & SGD",
    courseId: "course_calculus_la",
    courseTitle: "Math for AI",
    question: "Gradients: Why does gradient descent step along -nabla f(x)?",
    answer: "The gradient points toward steepest ascent, so stepping opposite locally minimizes the differentiable loss.",
    difficulty: "Intermediate",
    order: 7,
    isAIGenerated: false,
    intervalDays: 2,
    easeFactor: 2.36,
    repetitionCount: 1,
    lastRating: "Hard",
    performanceLabel: "Average",
    estimatedRetentionPct: 73,
    stabilityDays: 2.8,
    daysUntilDue: 2,
    nextRevisionLabel: "2 days",
    daysUntilForgetting: 0.7,
    decayProjection: buildDecayProjection(2.8, 0.9),
  },
];

export function buildLocalDecayDashboard(cards: Flashcard[]): MemoryDecayDashboard {
  const buckets = { today: 0, tomorrow: 0, thisWeek: 0, nextWeek: 0, later: 0 };
  const topicMap = new Map<string, Flashcard[]>();

  for (const c of cards) {
    const d = c.daysUntilDue ?? 0;
    if (d <= 0) buckets.today += 1;
    else if (d <= 1.35) buckets.tomorrow += 1;
    else if (d <= 7) buckets.thisWeek += 1;
    else if (d <= 14) buckets.nextWeek += 1;
    else buckets.later += 1;

    const list = topicMap.get(c.topicId) ?? [];
    list.push(c);
    topicMap.set(c.topicId, list);
  }

  const topicScheduleTable: TopicDecayRow[] = [];
  for (const [topicId, group] of topicMap.entries()) {
    const urgent = group.reduce((a, b) => ((a.daysUntilDue ?? 0) <= (b.daysUntilDue ?? 0) ? a : b));
    const avgRet = Math.round(
      group.reduce((s, x) => s + (x.estimatedRetentionPct ?? 70), 0) / group.length
    );
    const avgStab = Number(
      (group.reduce((s, x) => s + (x.stabilityDays ?? 2), 0) / group.length).toFixed(1)
    );
    topicScheduleTable.push({
      topicId,
      topicTitle: urgent.topicTitle ?? topicId,
      courseId: urgent.courseId,
      courseTitle: urgent.courseTitle ?? urgent.courseId,
      cardCount: group.length,
      performanceLabel: urgent.performanceLabel ?? "Average",
      lastRating: urgent.lastRating ?? null,
      estimatedRetentionPct: avgRet,
      stabilityDays: avgStab,
      daysUntilDue: urgent.daysUntilDue ?? 0,
      nextRevisionLabel: urgent.nextRevisionLabel ?? "Due now",
      daysUntilForgetting: urgent.daysUntilForgetting ?? 0.5,
      decayProjection: urgent.decayProjection ?? buildDecayProjection(avgStab, 0.4),
    });
  }

  topicScheduleTable.sort((a, b) => a.daysUntilDue - b.daysUntilDue);

  const aggregateDecayCurve: DecayPoint[] = HORIZON_DAYS.map((day, idx) => ({
    day,
    label: day === 0 ? "Now" : `D+${day}`,
    retentionPct: cards.length
      ? Math.round(
          cards.reduce((s, c) => s + (c.decayProjection?.[idx]?.retentionPct ?? 70), 0) /
            cards.length
        )
      : 0,
  }));

  const avgRetentionRate = cards.length
    ? Math.round(cards.reduce((s, c) => s + (c.estimatedRetentionPct ?? 70), 0) / cards.length)
    : 0;

  return {
    summary: {
      cardsToReviewToday: buckets.today,
      reviewedToday: cards.filter((c) => (c.repetitionCount ?? 0) > 0).length,
      avgRetentionRate,
      totalCards: cards.length,
      atRiskCount: cards.filter((c) => (c.estimatedRetentionPct ?? 100) < 75 || (c.daysUntilDue ?? 0) <= 0).length,
      conceptsTracked: topicScheduleTable.length,
    },
    scheduleBuckets: buckets,
    topicScheduleTable,
    aggregateDecayCurve,
    items: cards.map((c) => ({
      scheduleId: `local_${c.itemId}`,
      uid: "local_demo",
      itemId: c.itemId,
      topicId: c.topicId,
      topicTitle: c.topicTitle,
      courseId: c.courseId,
      courseTitle: c.courseTitle,
      question: c.question,
      answer: c.answer,
      difficulty: c.difficulty,
      repetitionCount: c.repetitionCount ?? 0,
      intervalDays: c.intervalDays ?? 0,
      easeFactor: c.easeFactor ?? 2.5,
      lastRating: c.lastRating ?? null,
      dueAt: c.dueAt ?? new Date().toISOString(),
      performanceLabel: c.performanceLabel,
      estimatedRetentionPct: c.estimatedRetentionPct,
      stabilityDays: c.stabilityDays,
      daysUntilDue: c.daysUntilDue,
      nextRevisionLabel: c.nextRevisionLabel,
      daysUntilForgetting: c.daysUntilForgetting,
      decayProjection: c.decayProjection,
    })),
    modelVersion: "sm2-ebbinghaus-local-v1",
    disclaimer:
      "Probabilistic Ebbinghaus/SM-2 estimates scheduling revision before concepts fade.",
  };
}

export async function getMemoryDecayDashboard(
  courseId?: string
): Promise<{ dashboard: MemoryDecayDashboard; isSample: boolean }> {
  try {
    const query = courseId ? `?courseId=${encodeURIComponent(courseId)}` : "";
    const dashboard = await apiClient.request<MemoryDecayDashboard>(
      `/api/v1/revision/decay-dashboard${query}`
    );
    return { dashboard, isSample: false };
  } catch {
    const filtered = courseId
      ? SAMPLE_FLASHCARDS.filter((c) => c.courseId === courseId)
      : SAMPLE_FLASHCARDS;
    return { dashboard: buildLocalDecayDashboard(filtered), isSample: true };
  }
}

export async function getRevisionQueue(includeAll = true): Promise<{
  cards: Flashcard[];
  dueCount: number;
  isSample: boolean;
}> {
  try {
    const res = await apiClient.request<{
      dueCount: number;
      items: RevisionItem[];
    }>(`/api/v1/revision/due?includeAll=${includeAll ? "true" : "false"}`);

    return {
      dueCount: res.dueCount,
      isSample: false,
      cards: res.items.map((item, idx) => ({
        id: item.itemId,
        itemId: item.itemId,
        topicId: item.topicId,
        topicTitle: item.topicTitle,
        courseId: item.courseId,
        courseTitle: item.courseTitle,
        question: item.question,
        answer: item.answer,
        difficulty: item.difficulty,
        order: idx + 1,
        isAIGenerated: false,
        dueAt: item.dueAt,
        intervalDays: item.intervalDays,
        easeFactor: item.easeFactor,
        repetitionCount: item.repetitionCount,
        lastRating: item.lastRating,
        performanceLabel: item.performanceLabel,
        estimatedRetentionPct: item.estimatedRetentionPct,
        stabilityDays: item.stabilityDays,
        daysUntilDue: item.daysUntilDue,
        nextRevisionLabel: item.nextRevisionLabel,
        daysUntilForgetting: item.daysUntilForgetting,
        decayProjection: item.decayProjection,
      })),
    };
  } catch {
    return {
      cards: SAMPLE_FLASHCARDS,
      dueCount: SAMPLE_FLASHCARDS.filter((c) => (c.daysUntilDue ?? 0) <= 0).length,
      isSample: true,
    };
  }
}

export async function submitFlashcardRating(
  itemId: string,
  rating: RecallRating,
  responseTimeMs?: number
): Promise<RevisionItem | null> {
  try {
    return await apiClient.request<RevisionItem>(`/api/v1/revision/${itemId}/review`, {
      method: "POST",
      body: { rating, responseTimeMs },
    });
  } catch {
    return null;
  }
}

export async function getFlashcards(lessonId: string): Promise<Flashcard[]> {
  try {
    const queue = await getRevisionQueue(true);
    if (!queue.isSample && queue.cards.length > 0) {
      return queue.cards;
    }
    const flashcardsRef = collection(db, "lessons", lessonId, "flashcards");
    const snapshot = await getDocs(flashcardsRef);
    if (!snapshot.empty) {
      return snapshot.docs
        .map((document) => ({
          id: document.id,
          itemId: document.id,
          topicId: "topic_rn_basics",
          courseId: "course_rn_basics",
          ...(document.data() as Omit<Flashcard, "id" | "itemId" | "topicId" | "courseId">),
        }))
        .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    }
    return SAMPLE_FLASHCARDS;
  } catch {
    return SAMPLE_FLASHCARDS;
  }
}
