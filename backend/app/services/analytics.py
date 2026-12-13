"""Personal & Teacher Class Analytics Service (Section 9 & FR-21)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from app.db.base import DatabaseRepository


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def build_student_analytics(repo: DatabaseRepository, uid: str) -> dict[str, Any]:
    now_iso = _utc_now()
    twin = repo.get_student_twin(uid)
    mastery_records = repo.list_mastery_records(uid)
    events = repo.list_learning_events(uid=uid, limit=200)
    attempts = repo.list_assessment_attempts(uid=uid)
    revisions = repo.list_revision_schedules(uid)
    rec_logs = repo.list_recommendation_logs(uid=uid, limit=20)
    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}

    due_count = sum(1 for r in revisions if r.get("dueAt", "") <= now_iso)
    reviewed_count = sum(1 for r in revisions if r.get("lastReviewedAt"))
    retention_estimate = (
        round(
            sum(1 for r in revisions if r.get("lastRating") in ("Good", "Easy")) / reviewed_count,
            4,
        )
        if reviewed_count > 0
        else None
    )

    quiz_scores = [
        {
            "attemptId": a["attemptId"],
            "courseId": a["courseId"],
            "topicId": a.get("topicId"),
            "score": a["score"],
            "submittedAt": a["submittedAt"],
        }
        for a in attempts[:15]
    ]

    topic_breakdown = [
        {
            "topicId": r["topicId"],
            "title": topics_by_id.get(r["topicId"], {}).get("title", r["topicId"]),
            "masteryEstimate": r["masteryProbability"],
            "evidenceCount": r["evidenceCount"],
            "suggestedDifficulty": r["suggestedDifficulty"],
            "confidenceStatus": r["confidenceStatus"],
            "lastEvidenceAt": r["lastEvidenceAt"],
        }
        for r in mastery_records
    ]

    return {
        "uid": uid,
        "metricLabel": "BKT Mastery & Retention Estimates",
        "timeRange": "All recorded activity",
        "lastUpdatedAt": twin["updatedAt"] if twin else now_iso,
        "modelVersion": twin["modelVersion"] if twin else "bkt-v1",
        "overallMasteryEstimate": twin["overallMastery"] if twin else 0.0,
        "totalLearningEvents": len(events),
        "assessmentsCompleted": len(attempts),
        "dueRevisionCount": due_count,
        "retentionEstimate": retention_estimate,
        "confidenceCalibration": twin.get("confidenceCalibration", {}) if twin else {},
        "topicBreakdown": topic_breakdown,
        "recentQuizScores": quiz_scores,
        "recommendationHistory": rec_logs,
        "disclaimer": "All mastery and retention figures are statistical estimates, not final academic grades.",
    }


def build_teacher_class_analytics(
    repo: DatabaseRepository, course_id: str
) -> dict[str, Any]:
    now_iso = _utc_now()
    course = repo.get_course(course_id)
    enrollments = repo.list_enrollments_for_course(course_id)
    student_uids = [e["uid"] for e in enrollments]
    topics = repo.list_topics(course_id)
    attempts = repo.list_assessment_attempts(course_id=course_id)
    pending_drafts = repo.list_ai_generations(course_id=course_id, status="draft")

    topic_stats: dict[str, list[float]] = {t["topicId"]: [] for t in topics}
    for uid in student_uids:
        for rec in repo.list_mastery_records(uid):
            if rec["courseId"] == course_id and rec["topicId"] in topic_stats:
                topic_stats[rec["topicId"]].append(rec["masteryProbability"])

    topic_summaries = []
    for t in topics:
        vals = topic_stats.get(t["topicId"], [])
        avg = round(sum(vals) / len(vals), 4) if vals else None
        below_threshold = sum(1 for v in vals if v < float(t.get("masteryThreshold", 0.75)))
        topic_summaries.append(
            {
                "topicId": t["topicId"],
                "title": t["title"],
                "studentsWithEvidence": len(vals),
                "averageMasteryEstimate": avg,
                "studentsBelowThreshold": below_threshold,
            }
        )

    avg_assessment_score = (
        round(sum(a["score"] for a in attempts) / len(attempts), 4)
        if attempts
        else None
    )

    return {
        "courseId": course_id,
        "courseTitle": course["title"] if course else course_id,
        "enrolledStudents": len(student_uids),
        "assessmentAttempts": len(attempts),
        "averageAssessmentScore": avg_assessment_score,
        "pendingAIDrafts": len(pending_drafts),
        "topicSummaries": topic_summaries,
        "lastUpdatedAt": now_iso,
        "metricLabel": "Class Topic Mastery Aggregates",
        "timeRange": "Current term",
    }
