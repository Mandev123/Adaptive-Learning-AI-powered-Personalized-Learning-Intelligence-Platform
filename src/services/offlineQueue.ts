import AsyncStorage from "@react-native-async-storage/async-storage";
import type { LearningEventPayload } from "../types/domain";
import { apiClient } from "./apiClient";

const QUEUE_KEY = "learnmind_offline_event_queue_v1";

export function createIdempotencyKey(prefix = "evt"): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

export async function getQueuedEvents(): Promise<LearningEventPayload[]> {
  try {
    const raw = await AsyncStorage.getItem(QUEUE_KEY);
    return raw ? (JSON.parse(raw) as LearningEventPayload[]) : [];
  } catch {
    return [];
  }
}

export async function enqueueLearningEvent(
  event: Omit<LearningEventPayload, "idempotencyKey" | "clientOccurredAt"> & {
    idempotencyKey?: string;
    clientOccurredAt?: string;
  }
): Promise<{ synced: boolean; queuedCount: number }> {
  const payload: LearningEventPayload = {
    ...event,
    idempotencyKey: event.idempotencyKey ?? createIdempotencyKey(event.eventType),
    clientOccurredAt: event.clientOccurredAt ?? new Date().toISOString(),
    schemaVersion: event.schemaVersion ?? 1,
  };

  try {
    await apiClient.request("/api/v1/learning-events", {
      method: "POST",
      body: payload,
    });
    const remaining = await flushOfflineEvents();
    return { synced: true, queuedCount: remaining };
  } catch {
    const current = await getQueuedEvents();
    const alreadyQueued = current.some(
      (e) => e.idempotencyKey === payload.idempotencyKey
    );
    const next = alreadyQueued ? current : [...current, payload];
    await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(next));
    return { synced: false, queuedCount: next.length };
  }
}

export async function flushOfflineEvents(): Promise<number> {
  const queue = await getQueuedEvents();
  if (queue.length === 0) return 0;

  const remaining: LearningEventPayload[] = [];
  for (const evt of queue) {
    try {
      await apiClient.request("/api/v1/learning-events", {
        method: "POST",
        body: evt,
      });
    } catch {
      remaining.push(evt);
    }
  }
  await AsyncStorage.setItem(QUEUE_KEY, JSON.stringify(remaining));
  return remaining.length;
}
