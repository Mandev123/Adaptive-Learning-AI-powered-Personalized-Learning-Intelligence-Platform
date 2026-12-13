"""Explainable Adaptive Recommendation Engine (Section 8.4 & 9.1)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from app.db.base import DatabaseRepository
from app.services.graph import get_unmet_prerequisites

POLICY_VERSION = "adaptive-policy-v1"


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def recommend_next_activities(
    repo: DatabaseRepository,
    uid: str,
    default_prereq_threshold: float = 0.70,
    log_top: bool = True,
) -> dict[str, Any]:
    """Deterministically filter, rank, and explain next learning activities."""
    now_iso = _utc_now()
    courses = {c["courseId"]: c for c in repo.list_courses() if c.get("isPublished", True)}
    enrollments = repo.list_enrollments_for_user(uid)
    enrolled_ids = {e["courseId"] for e in enrollments}
    allowed_courses = enrolled_ids or set(courses.keys())

    topics = [t for t in repo.list_topics() if t["courseId"] in allowed_courses]
    topics_by_id = {t["topicId"]: t for t in topics}
    edges = [e for e in repo.list_topic_edges() if e["courseId"] in allowed_courses]
    lessons_by_topic = {l["topicId"]: l for l in repo.list_lessons() if l["courseId"] in allowed_courses}

    mastery_records = repo.list_mastery_records(uid)
    mastery_map = {r["topicId"]: r["masteryProbability"] for r in mastery_records}
    evidence_map = {r["topicId"]: r["evidenceCount"] for r in mastery_records}

    revision_items = repo.list_revision_schedules(uid)
    due_items = [item for item in revision_items if item.get("dueAt", "") <= now_iso]
    due_topics = {item["topicId"] for item in due_items}

    # Check active study plan priority topics
    plans = repo.list_study_plans(uid)
    plan_priority_topics: set[str] = set()
    if plans:
        for task in plans[0].get("tasks", []):
            if task.get("status") == "pending" and task.get("topicId"):
                plan_priority_topics.add(task["topicId"])

    candidates: list[tuple[float, dict[str, Any]]] = []

    # 1. Due review candidates
    for item in due_items[:3]:
        tid = item["topicId"]
        t = topics_by_id.get(tid, {})
        mastery = mastery_map.get(tid, float(t.get("bkt", {}).get("prior", 0.25)))
        threshold = float(t.get("masteryThreshold", 0.75))
        score = 100.0 + (threshold - mastery) * 20.0 + (10.0 if tid in plan_priority_topics else 0.0)
        candidates.append(
            (
                score,
                {
                    "activityId": f"act_rev_{item['itemId']}",
                    "type": "due_review",
                    "topicId": tid,
                    "courseId": item["courseId"],
                    "lessonId": item.get("lessonId"),
                    "title": f"Revise: {item['question'][:48]}",
                    "estimatedMinutes": 5,
                    "reason": "This item is due for spaced-repetition revision.",
                    "signals": {
                        "masteryEstimate": round(mastery, 4),
                        "threshold": threshold,
                        "dueReview": True,
                    },
                    "modelVersion": POLICY_VERSION,
                },
            )
        )

    # 2. Topic-level candidates: prerequisite repair, practice, new lesson, or challenge
    for topic in topics:
        tid = topic["topicId"]
        threshold = float(topic.get("masteryThreshold", 0.75))
        mastery = mastery_map.get(tid, float(topic.get("bkt", {}).get("prior", 0.25)))
        evidence = evidence_map.get(tid, 0)
        lesson = lessons_by_topic.get(tid)
        est_mins = int(topic.get("estimatedMinutes", 15))
        due_flag = tid in due_topics
        goal_bonus = 12.0 if tid in plan_priority_topics else 0.0

        unmet = get_unmet_prerequisites(
            tid, edges, mastery_map, default_threshold=default_prereq_threshold
        )

        # If student attempted this topic with low mastery and has unmet prerequisites -> Prerequisite repair
        if unmet and (evidence > 0 or tid in plan_priority_topics):
            prereq = unmet[0]
            prereq_topic = topics_by_id.get(prereq["topicId"], {})
            prereq_lesson = lessons_by_topic.get(prereq["topicId"])
            score = 90.0 + prereq["gap"] * 30.0 + goal_bonus
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"act_prereq_{prereq['topicId']}",
                        "type": "prerequisite_review",
                        "topicId": prereq["topicId"],
                        "courseId": topic["courseId"],
                        "lessonId": prereq_lesson["lessonId"] if prereq_lesson else None,
                        "title": f"Review {prereq_topic.get('title', prereq['topicId'])}",
                        "estimatedMinutes": int(prereq_topic.get("estimatedMinutes", 12)),
                        "reason": (
                            f"Recent responses in {topic['title']} indicate a prerequisite gap "
                            f"in {prereq_topic.get('title', prereq['topicId'])}."
                        ),
                        "signals": {
                            "masteryEstimate": round(prereq["currentMastery"], 4),
                            "threshold": prereq["threshold"],
                            "dueReview": prereq["topicId"] in due_topics,
                        },
                        "modelVersion": POLICY_VERSION,
                    },
                )
            )
            continue

        # Blocked new lesson check: skip direct promotion if prerequisites are unmet
        if unmet and evidence == 0:
            continue

        if evidence > 0 and mastery < threshold:
            gap = threshold - mastery
            score = 75.0 + gap * 30.0 + (8.0 if due_flag else 0.0) + goal_bonus
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"act_prac_{tid}",
                        "type": "topic_practice",
                        "topicId": tid,
                        "courseId": topic["courseId"],
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Practice {topic['title']}",
                        "estimatedMinutes": est_mins,
                        "reason": f"Practice can strengthen {topic['title']} toward the {int(threshold * 100)}% mastery target.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": due_flag,
                        },
                        "modelVersion": POLICY_VERSION,
                    },
                )
            )
        elif evidence == 0:
            score = 60.0 + goal_bonus - float(topic.get("order", 0)) * 0.5
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"act_lesson_{tid}",
                        "type": "new_lesson",
                        "topicId": tid,
                        "courseId": topic["courseId"],
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Start {topic['title']}",
                        "estimatedMinutes": est_mins,
                        "reason": f"Prerequisites are met; you are ready to start {topic['title']}.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": due_flag,
                        },
                        "modelVersion": POLICY_VERSION,
                    },
                )
            )
        elif mastery >= 0.85:
            score = 40.0 + goal_bonus
            candidates.append(
                (
                    score,
                    {
                        "activityId": f"act_chal_{tid}",
                        "type": "challenge",
                        "topicId": tid,
                        "courseId": topic["courseId"],
                        "lessonId": lesson["lessonId"] if lesson else None,
                        "title": f"Challenge: {topic['title']}",
                        "estimatedMinutes": 10,
                        "reason": f"Mastery in {topic['title']} is high and stable; try an application-level question.",
                        "signals": {
                            "masteryEstimate": round(mastery, 4),
                            "threshold": threshold,
                            "dueReview": due_flag,
                        },
                        "modelVersion": POLICY_VERSION,
                    },
                )
            )

    if not candidates:
        # Safe fallback if curriculum is empty
        return {
            "activityId": "act_default",
            "type": "new_lesson",
            "topicId": "topic_net_fundamentals",
            "courseId": "course_networks",
            "lessonId": "lesson_net_fundamentals",
            "title": "Explore Networking Fundamentals",
            "estimatedMinutes": 15,
            "reason": "Start with a foundational lesson to initialize your Digital Twin.",
            "signals": {"masteryEstimate": 0.25, "threshold": 0.75, "dueReview": False},
            "modelVersion": POLICY_VERSION,
            "alternatives": [],
        }

    # Deduplicate by activityId keeping highest score
    best_by_id: dict[str, tuple[float, dict[str, Any]]] = {}
    for score, act in candidates:
        aid = act["activityId"]
        if aid not in best_by_id or score > best_by_id[aid][0]:
            best_by_id[aid] = (score, act)

    ranked = sorted(best_by_id.values(), key=lambda x: x[0], reverse=True)
    primary = dict(ranked[0][1])
    primary["alternatives"] = [item[1] for item in ranked[1:5]]

    if log_top:
        repo.insert_recommendation_log(
            {
                "recId": f"rec_{uuid.uuid4().hex[:12]}",
                "uid": uid,
                "activityId": primary["activityId"],
                "type": primary["type"],
                "topicId": primary["topicId"],
                "title": primary["title"],
                "reason": primary["reason"],
                "signals": primary["signals"],
                "modelVersion": POLICY_VERSION,
                "createdAt": now_iso,
            }
        )

    return primary
