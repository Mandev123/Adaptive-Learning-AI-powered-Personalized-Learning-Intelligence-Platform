"""Bayesian Knowledge Tracing (BKT), adaptive difficulty, and Student Digital Twin."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.db.base import DatabaseRepository

MODEL_VERSION = "bkt-v1"

DEFAULT_DIFFICULTY_BANDS: list[tuple[float, str, str]] = [
    (0.30, "beginner", "Beginner explanation and basic practice"),
    (0.50, "basic", "Basic exercises"),
    (0.70, "intermediate", "Intermediate exercises"),
    (0.85, "advanced", "Advanced practice"),
    (1.01, "challenge", "Application and challenge questions"),
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def bkt_update(
    prior: float,
    is_correct: bool,
    transit: float = 0.18,
    guess: float = 0.20,
    slip: float = 0.10,
) -> float:
    """Apply exact BKT posterior + learning transition equations (Section 8.1)."""
    p_l = max(0.001, min(0.999, prior))
    t = max(0.0, min(0.99, transit))
    g = max(0.01, min(0.49, guess))
    s = max(0.01, min(0.49, slip))

    if is_correct:
        denom = p_l * (1.0 - s) + (1.0 - p_l) * g
        posterior = (p_l * (1.0 - s)) / denom if denom > 0 else p_l
    else:
        denom = p_l * s + (1.0 - p_l) * (1.0 - g)
        posterior = (p_l * s) / denom if denom > 0 else p_l

    p_next = posterior + (1.0 - posterior) * t
    return round(max(0.001, min(0.999, p_next)), 4)


def map_adaptive_difficulty(
    mastery: float,
    bands: list[tuple[float, str, str]] | None = None,
) -> tuple[str, str]:
    """Map mastery probability to configurable difficulty tier (Section 8.2)."""
    active_bands = bands or DEFAULT_DIFFICULTY_BANDS
    for upper, tier, description in active_bands:
        if mastery < upper:
            return tier, description
    return "challenge", "Application and challenge questions"


def classify_confidence_calibration(events: list[dict[str, Any]]) -> dict[str, Any]:
    """Compare optional confidence (1-5) with correctness; avoid diagnosing small samples."""
    rated = [
        e for e in events
        if e.get("confidence") is not None and e.get("isCorrect") is not None
    ]
    if len(rated) < 3:
        return {
            "status": "insufficient_data",
            "ratedCount": len(rated),
            "overconfidentCount": 0,
            "uncertainCount": 0,
            "calibratedCount": 0,
            "note": "Confidence calibration requires at least 3 rated responses.",
        }

    overconfident = sum(1 for e in rated if e["confidence"] >= 4 and not e["isCorrect"])
    uncertain = sum(1 for e in rated if e["confidence"] <= 2 and e["isCorrect"])
    calibrated = len(rated) - overconfident - uncertain

    if overconfident >= max(2, len(rated) // 2):
        status = "overconfident"
    elif uncertain >= max(2, len(rated) // 2):
        status = "uncertain"
    else:
        status = "calibrated"

    return {
        "status": status,
        "ratedCount": len(rated),
        "overconfidentCount": overconfident,
        "uncertainCount": uncertain,
        "calibratedCount": calibrated,
        "note": "Estimate derived from optional learner confidence ratings.",
    }


def apply_evidence_to_twin(
    repo: DatabaseRepository,
    uid: str,
    topic_id: str,
    is_correct: bool,
    response_time_ms: int | None = None,
    evidence_at: str | None = None,
) -> dict[str, Any]:
    """Update topic MasteryRecord via BKT and refresh StudentTwin summary."""
    now = evidence_at or _utc_now()
    topic = repo.get_topic(topic_id)
    if not topic:
        raise ValueError(f"Unknown topicId: {topic_id}")

    bkt_cfg = topic.get("bkt", {})
    prior_default = float(bkt_cfg.get("prior", 0.25))
    transit = float(bkt_cfg.get("transit", 0.18))
    guess = float(bkt_cfg.get("guess", 0.20))
    slip = float(bkt_cfg.get("slip", 0.10))

    existing = repo.get_mastery_record(uid, topic_id)
    current_mastery = existing["masteryProbability"] if existing else prior_default
    evidence_count = (existing["evidenceCount"] if existing else 0) + 1
    correct_count = (existing["correctCount"] if existing else 0) + (1 if is_correct else 0)

    prev_avg_rt = existing.get("avgResponseTimeMs") if existing else None
    if response_time_ms is not None:
        if prev_avg_rt is None:
            avg_rt = float(response_time_ms)
        else:
            avg_rt = round(((prev_avg_rt * (evidence_count - 1)) + response_time_ms) / evidence_count, 1)
    else:
        avg_rt = prev_avg_rt

    new_mastery = bkt_update(
        prior=current_mastery,
        is_correct=is_correct,
        transit=transit,
        guess=guess,
        slip=slip,
    )
    tier, _ = map_adaptive_difficulty(new_mastery)

    topic_events = repo.list_learning_events(uid=uid, topic_id=topic_id, limit=50)
    calibration = classify_confidence_calibration(topic_events)

    record = repo.upsert_mastery_record(
        {
            "recordId": f"{uid}__{topic_id}",
            "uid": uid,
            "topicId": topic_id,
            "courseId": topic["courseId"],
            "masteryProbability": new_mastery,
            "evidenceCount": evidence_count,
            "correctCount": correct_count,
            "avgResponseTimeMs": avg_rt,
            "confidenceStatus": calibration["status"],
            "suggestedDifficulty": tier,
            "modelVersion": MODEL_VERSION,
            "lastEvidenceAt": now,
            "updatedAt": now,
        }
    )

    refresh_student_twin(repo, uid, updated_at=now)
    return record


def refresh_student_twin(
    repo: DatabaseRepository,
    uid: str,
    updated_at: str | None = None,
) -> dict[str, Any]:
    now = updated_at or _utc_now()
    records = repo.list_mastery_records(uid)
    all_events = repo.list_learning_events(uid=uid, limit=200)
    calibration = classify_confidence_calibration(all_events)

    if not records:
        twin = {
            "uid": uid,
            "overallMastery": 0.0,
            "topicsTracked": 0,
            "strengths": [],
            "gaps": [],
            "confidenceCalibration": calibration,
            "modelVersion": MODEL_VERSION,
            "updatedAt": now,
        }
        return repo.upsert_student_twin(twin)

    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}
    overall = round(sum(r["masteryProbability"] for r in records) / len(records), 4)

    strengths = []
    gaps = []
    for r in records:
        t_info = topics_by_id.get(r["topicId"], {})
        threshold = float(t_info.get("masteryThreshold", 0.75))
        entry = {
            "topicId": r["topicId"],
            "title": t_info.get("title", r["topicId"]),
            "masteryProbability": r["masteryProbability"],
            "threshold": threshold,
        }
        if r["masteryProbability"] >= threshold:
            strengths.append(entry)
        elif r["masteryProbability"] < 0.60:
            gaps.append(entry)

    strengths.sort(key=lambda x: x["masteryProbability"], reverse=True)
    gaps.sort(key=lambda x: x["masteryProbability"])

    return repo.upsert_student_twin(
        {
            "uid": uid,
            "overallMastery": overall,
            "topicsTracked": len(records),
            "strengths": strengths,
            "gaps": gaps,
            "confidenceCalibration": calibration,
            "modelVersion": MODEL_VERSION,
            "updatedAt": now,
        }
    )
