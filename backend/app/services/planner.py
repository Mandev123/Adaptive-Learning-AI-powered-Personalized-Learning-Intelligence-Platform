"""AI Study Planner & Dynamic Recalculation (Section 3.8, FR-17, FR-18)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timedelta, timezone
from typing import Any

from app.db.base import DatabaseRepository
from app.services.graph import topological_order


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _parse_exam_date(exam_date_str: str) -> date:
    clean = exam_date_str.strip()[:10]
    return date.fromisoformat(clean)


def generate_study_plan(
    repo: DatabaseRepository,
    uid: str,
    title: str,
    exam_date: str,
    daily_minutes: int,
    course_ids: list[str],
    priority_topic_ids: list[str],
) -> dict[str, Any]:
    now = datetime.now(timezone.utc)
    today = now.date()
    try:
        target_date = _parse_exam_date(exam_date)
    except ValueError:
        target_date = today + timedelta(days=14)

    days_available = max(1, (target_date - today).days)
    mastery_map = {r["topicId"]: r["masteryProbability"] for r in repo.list_mastery_records(uid)}
    priority_set = set(priority_topic_ids)

    all_topics: list[dict[str, Any]] = []
    all_edges: list[dict[str, Any]] = []
    for cid in course_ids:
        all_topics.extend(repo.list_topics(cid))
        all_edges.extend(repo.list_topic_edges(cid))

    ordered_topics = topological_order(all_topics, all_edges)
    # Sort within dependency respect: unmet/low-mastery and priority topics first
    tasks_to_schedule: list[dict[str, Any]] = []
    for idx, topic in enumerate(ordered_topics):
        tid = topic["topicId"]
        mastery = mastery_map.get(tid, float(topic.get("bkt", {}).get("prior", 0.25)))
        threshold = float(topic.get("masteryThreshold", 0.75))
        if mastery >= 0.90 and tid not in priority_set:
            continue

        est_minutes = int(topic.get("estimatedMinutes", 15))
        if mastery < 0.50:
            est_minutes = min(45, est_minutes + 10)

        priority_score = round((threshold - mastery) + (0.4 if tid in priority_set else 0.0), 3)
        tasks_to_schedule.append(
            {
                "taskId": f"task_{uuid.uuid4().hex[:8]}",
                "topicId": tid,
                "courseId": topic["courseId"],
                "title": f"Master {topic['title']}",
                "estimatedMinutes": est_minutes,
                "masteryAtPlan": round(mastery, 4),
                "priorityScore": priority_score,
                "orderHint": idx,
                "status": "pending",
                "scheduledDate": today.isoformat(),
            }
        )

    # Distribute tasks across days up to daily_minutes budget
    day_offset = 0
    day_used = 0
    for task in tasks_to_schedule:
        if day_used + task["estimatedMinutes"] > daily_minutes and day_offset + 1 < days_available:
            day_offset += 1
            day_used = 0
        scheduled = today + timedelta(days=min(day_offset, days_available - 1))
        task["scheduledDate"] = scheduled.isoformat()
        day_used += task["estimatedMinutes"]

    plan_id = f"plan_{uuid.uuid4().hex[:10]}"
    now_iso = now.isoformat()
    plan = {
        "planId": plan_id,
        "uid": uid,
        "title": title,
        "examDate": target_date.isoformat(),
        "dailyMinutes": daily_minutes,
        "subjects": course_ids,
        "tasks": tasks_to_schedule,
        "createdAt": now_iso,
        "updatedAt": now_iso,
    }
    return repo.upsert_study_plan(plan)


def recalculate_study_plan(
    repo: DatabaseRepository,
    uid: str,
    plan_id: str,
    completed_task_ids: list[str],
    missed_task_ids: list[str],
    daily_minutes: int | None = None,
) -> dict[str, Any]:
    plan = repo.get_study_plan(plan_id)
    if plan is None or plan["uid"] != uid:
        raise KeyError(f"Study plan '{plan_id}' not found.")

    now = datetime.now(timezone.utc)
    today = now.date()
    try:
        target_date = _parse_exam_date(plan["examDate"])
    except ValueError:
        target_date = today + timedelta(days=7)

    days_remaining = max(1, (target_date - today).days)
    budget = daily_minutes or int(plan["dailyMinutes"])
    mastery_map = {r["topicId"]: r["masteryProbability"] for r in repo.list_mastery_records(uid)}

    completed_set = set(completed_task_ids)
    missed_set = set(missed_task_ids)

    updated_tasks: list[dict[str, Any]] = []
    pending_tasks: list[dict[str, Any]] = []

    for t in plan.get("tasks", []):
        task = dict(t)
        if task["taskId"] in completed_set:
            task["status"] = "completed"
            updated_tasks.append(task)
        elif task["status"] == "completed":
            updated_tasks.append(task)
        else:
            # Refresh mastery and reschedule missed or pending tasks
            tid = task["topicId"]
            if tid in mastery_map:
                task["masteryAtPlan"] = round(mastery_map[tid], 4)
            if task["taskId"] in missed_set or task.get("scheduledDate", "") < today.isoformat():
                task["status"] = "rescheduled"
                task["priorityScore"] = round(float(task.get("priorityScore", 0.5)) + 0.25, 3)
            else:
                task["status"] = "pending"
            pending_tasks.append(task)

    # Re-pack remaining tasks across remaining days starting today
    pending_tasks.sort(key=lambda x: (-float(x.get("priorityScore", 0.0)), x.get("orderHint", 0)))
    day_offset = 0
    day_used = 0
    for task in pending_tasks:
        if day_used + int(task["estimatedMinutes"]) > budget and day_offset + 1 < days_remaining:
            day_offset += 1
            day_used = 0
        task["scheduledDate"] = (today + timedelta(days=min(day_offset, days_remaining - 1))).isoformat()
        if task["status"] == "rescheduled":
            task["status"] = "pending"
        day_used += int(task["estimatedMinutes"])
        updated_tasks.append(task)

    plan["dailyMinutes"] = budget
    plan["tasks"] = updated_tasks
    plan["updatedAt"] = now.isoformat()
    return repo.upsert_study_plan(plan)
