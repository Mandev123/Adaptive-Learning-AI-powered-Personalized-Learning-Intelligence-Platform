"""SM-2 Spaced Repetition Scheduler & Predictive Memory Decay Engine (Section 8.3)."""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone
from typing import Any

from app.db.base import DatabaseRepository

RATING_QUALITY = {
    "Again": 1,
    "Hard": 3,
    "Good": 4,
    "Easy": 5,
}

RETENTION_HORIZON_DAYS = [0, 1, 2, 4, 7, 14]
CRITICAL_RETENTION_THRESHOLD = 0.70


def _parse_iso(ts_str: str | None) -> datetime | None:
    if not ts_str:
        return None
    try:
        dt = datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt
    except ValueError:
        return None


def compute_memory_stability(
    interval_days: int,
    ease_factor: float,
    repetition_count: int,
    last_rating: str | None = None,
) -> float:
    """Estimate memory stability S (days) for Ebbinghaus decay R(t) = exp(-t / S)."""
    ef = max(1.3, float(ease_factor or 2.5))
    if last_rating == "Again" or interval_days <= 0:
        return 1.25
    rep_bonus = 1.0 + min(0.6, max(0, repetition_count - 1) * 0.12)
    rating_mult = {"Hard": 0.92, "Good": 1.18, "Easy": 1.45}.get(last_rating or "", 1.1)
    stability = max(1.25, float(interval_days) * (0.9 + (ef - 1.3) * 0.35) * rep_bonus * rating_mult)
    return round(stability, 2)


def estimate_retention(days_elapsed: float, stability_days: float) -> float:
    """Ebbinghaus forgetting curve R(t) = exp(-t / S) clamped to [0.05, 1.0]."""
    t = max(0.0, float(days_elapsed))
    s = max(0.5, float(stability_days))
    val = math.exp(-t / s)
    return round(max(0.05, min(1.0, val)), 4)


def classify_recall_performance(
    last_rating: str | None,
    interval_days: int,
    ease_factor: float,
) -> str:
    """Map recall history into Excellent / Good / Average / Poor."""
    if last_rating == "Easy" or interval_days >= 7 or (last_rating == "Good" and ease_factor >= 2.6 and interval_days >= 5):
        return "Excellent"
    if last_rating == "Good" or interval_days >= 4:
        return "Good"
    if last_rating == "Hard" or interval_days >= 2:
        return "Average"
    return "Poor"


def format_next_revision_label(due_at_iso: str | None, now: datetime) -> tuple[float, str]:
    """Return (days_until_due, human_label) such as 'Due now', 'Tomorrow', '2 days', '7 days'."""
    due_dt = _parse_iso(due_at_iso)
    if due_dt is None:
        return 0.0, "Due now"
    delta_hours = (due_dt - now).total_seconds() / 3600.0
    if delta_hours <= 0:
        return 0.0, "Due now"
    days = delta_hours / 24.0
    if days <= 1.35:
        return round(days, 2), "Tomorrow"
    rounded_days = max(2, int(round(days)))
    return round(days, 2), f"{rounded_days} days"


def compute_next_sm2_state(
    repetition_count: int,
    interval_days: int,
    ease_factor: float,
    rating: str,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Compute next SM-2 interval, ease factor, and due timestamp."""
    if rating not in RATING_QUALITY:
        raise ValueError(f"Unsupported recall rating: {rating}")

    ts = now or datetime.now(timezone.utc)
    q = RATING_QUALITY[rating]
    ef = max(1.3, float(ease_factor))

    if rating == "Again":
        new_rep = 0
        new_interval = 1
        new_ef = max(1.3, round(ef - 0.20, 2))
        due_at = ts + timedelta(hours=12)
    elif rating == "Hard":
        new_rep = max(1, repetition_count)
        new_interval = 1 if interval_days <= 1 else max(2, round(interval_days * 1.2))
        new_ef = max(1.3, round(ef - 0.14, 2))
        due_at = ts + timedelta(days=new_interval)
    elif rating == "Good":
        new_rep = repetition_count + 1
        if new_rep == 1:
            new_interval = 1
        elif new_rep == 2:
            new_interval = 6
        else:
            new_interval = max(new_rep, round(interval_days * ef))
        new_ef = max(1.3, round(ef + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), 2))
        due_at = ts + timedelta(days=new_interval)
    else:  # Easy
        new_rep = repetition_count + 1
        if new_rep == 1:
            new_interval = 4
        elif new_rep == 2:
            new_interval = 8
        else:
            new_interval = max(4, round(interval_days * ef * 1.3))
        new_ef = max(1.3, round(ef + 0.15, 2))
        due_at = ts + timedelta(days=new_interval)

    return {
        "repetitionCount": new_rep,
        "intervalDays": new_interval,
        "easeFactor": new_ef,
        "lastRating": rating,
        "lastReviewedAt": ts.isoformat(),
        "dueAt": due_at.isoformat(),
    }


def enrich_revision_item(
    item: dict[str, Any],
    topics_by_id: dict[str, dict[str, Any]] | None = None,
    courses_by_id: dict[str, dict[str, Any]] | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Attach predictive retention, performance tier, and forgetting forecast to a schedule row."""
    ts = now or datetime.now(timezone.utc)
    interval_days = int(item.get("intervalDays", 0))
    ease_factor = float(item.get("easeFactor", 2.5))
    rep_count = int(item.get("repetitionCount", 0))
    last_rating = item.get("lastRating")

    stability = compute_memory_stability(interval_days, ease_factor, rep_count, last_rating)
    last_dt = _parse_iso(item.get("lastReviewedAt"))
    if last_dt is not None:
        days_since = max(0.0, (ts - last_dt).total_seconds() / 86400.0)
    else:
        days_since = 0.7 if interval_days == 0 else 0.0

    current_retention = estimate_retention(days_since, stability)
    days_until_due, next_label = format_next_revision_label(item.get("dueAt"), ts)
    days_before_forgetting = round(max(0.0, (-stability * math.log(CRITICAL_RETENTION_THRESHOLD)) - days_since), 1)
    performance = classify_recall_performance(last_rating, interval_days, ease_factor)

    topic_info = (topics_by_id or {}).get(item["topicId"], {})
    course_info = (courses_by_id or {}).get(item["courseId"], {})

    return {
        **item,
        "topicTitle": topic_info.get("title", item["topicId"]),
        "courseTitle": course_info.get("title", item["courseId"]),
        "performanceLabel": performance,
        "estimatedRetentionPct": int(round(current_retention * 100)),
        "stabilityDays": stability,
        "daysUntilDue": days_until_due,
        "nextRevisionLabel": next_label,
        "daysUntilForgetting": days_before_forgetting,
        "isDueNow": days_until_due <= 0.0,
        "decayProjection": [
            {
                "day": d,
                "retentionPct": int(round(estimate_retention(days_since + d, stability) * 100)),
            }
            for d in RETENTION_HORIZON_DAYS
        ],
    }


def record_flashcard_review(
    repo: DatabaseRepository,
    uid: str,
    item_id: str,
    rating: str,
) -> dict[str, Any]:
    existing = repo.get_revision_schedule(uid, item_id)
    if existing is None:
        raise KeyError(f"Revision item '{item_id}' not found for user.")

    now = datetime.now(timezone.utc)
    next_state = compute_next_sm2_state(
        repetition_count=existing.get("repetitionCount", 0),
        interval_days=existing.get("intervalDays", 0),
        ease_factor=existing.get("easeFactor", 2.5),
        rating=rating,
        now=now,
    )

    history = list(existing.get("reviewHistory", []))
    history.append(
        {
            "rating": rating,
            "reviewedAt": next_state["lastReviewedAt"],
            "intervalDays": next_state["intervalDays"],
        }
    )

    updated = {
        **existing,
        **next_state,
        "reviewHistory": history[-25:],
    }
    saved = repo.upsert_revision_schedule(updated)
    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}
    courses_by_id = {c["courseId"]: c for c in repo.list_courses()}
    return enrich_revision_item(saved, topics_by_id=topics_by_id, courses_by_id=courses_by_id, now=now)


def build_memory_decay_dashboard(
    repo: DatabaseRepository,
    uid: str,
    course_id: str | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build Predictive Revision Schedule & Memory Decay Dashboard payload."""
    ts = now or datetime.now(timezone.utc)
    today_str = ts.date().isoformat()

    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}
    courses_by_id = {c["courseId"]: c for c in repo.list_courses()}
    raw_items = repo.list_revision_schedules(uid)
    if course_id:
        raw_items = [i for i in raw_items if i.get("courseId") == course_id]

    enriched = [
        enrich_revision_item(item, topics_by_id=topics_by_id, courses_by_id=courses_by_id, now=ts)
        for item in raw_items
    ]

    # Schedule buckets (Today / Tomorrow / This Week / Next Week / Later)
    buckets = {"today": 0, "tomorrow": 0, "thisWeek": 0, "nextWeek": 0, "later": 0}
    reviewed_today = 0
    for item in enriched:
        d = item["daysUntilDue"]
        if d <= 0:
            buckets["today"] += 1
        elif d <= 1.35:
            buckets["tomorrow"] += 1
        elif d <= 7.0:
            buckets["thisWeek"] += 1
        elif d <= 14.0:
            buckets["nextWeek"] += 1
        else:
            buckets["later"] += 1

        last_rev = item.get("lastReviewedAt") or ""
        if last_rev.startswith(today_str):
            reviewed_today += 1

    # Aggregate concept-level table (sorted by urgency: Due now / Tomorrow / 2 days / ...)
    by_topic: dict[str, list[dict[str, Any]]] = {}
    for item in enriched:
        by_topic.setdefault(item["topicId"], []).append(item)

    topic_rows: list[dict[str, Any]] = []
    for tid, group in by_topic.items():
        # Pick most urgent card in topic as representative next revision
        urgent = min(group, key=lambda x: x["daysUntilDue"])
        avg_ret = round(sum(x["estimatedRetentionPct"] for x in group) / len(group))
        avg_stab = round(sum(x["stabilityDays"] for x in group) / len(group), 1)
        perf = urgent["performanceLabel"]
        topic_rows.append(
            {
                "topicId": tid,
                "topicTitle": urgent["topicTitle"],
                "courseId": urgent["courseId"],
                "courseTitle": urgent["courseTitle"],
                "cardCount": len(group),
                "performanceLabel": perf,
                "lastRating": urgent.get("lastRating"),
                "estimatedRetentionPct": avg_ret,
                "stabilityDays": avg_stab,
                "daysUntilDue": urgent["daysUntilDue"],
                "nextRevisionLabel": urgent["nextRevisionLabel"],
                "daysUntilForgetting": urgent["daysUntilForgetting"],
                "decayProjection": urgent["decayProjection"],
            }
        )

    topic_rows.sort(key=lambda r: (r["daysUntilDue"], r["estimatedRetentionPct"]))

    # Aggregate retention curve across all items over horizons [0, 1, 2, 4, 7, 14]
    aggregate_curve: list[dict[str, Any]] = []
    for idx, day in enumerate(RETENTION_HORIZON_DAYS):
        if enriched:
            avg_pct = round(
                sum(item["decayProjection"][idx]["retentionPct"] for item in enriched) / len(enriched)
            )
        else:
            avg_pct = 0
        aggregate_curve.append({"day": day, "label": f"D+{day}" if day > 0 else "Now", "retentionPct": avg_pct})

    avg_retention = (
        round(sum(item["estimatedRetentionPct"] for item in enriched) / len(enriched))
        if enriched
        else 0
    )
    at_risk_count = sum(1 for item in enriched if item["estimatedRetentionPct"] < 75 or item["isDueNow"])

    return {
        "summary": {
            "cardsToReviewToday": buckets["today"],
            "reviewedToday": reviewed_today,
            "avgRetentionRate": avg_retention,
            "totalCards": len(enriched),
            "atRiskCount": at_risk_count,
            "conceptsTracked": len(topic_rows),
        },
        "scheduleBuckets": buckets,
        "topicScheduleTable": topic_rows,
        "aggregateDecayCurve": aggregate_curve,
        "items": enriched,
        "modelVersion": "sm2-ebbinghaus-v1",
        "disclaimer": (
            "Retention rates are probabilistic Ebbinghaus/SM-2 estimates designed to schedule "
            "timely revision before concepts fade."
        ),
    }
