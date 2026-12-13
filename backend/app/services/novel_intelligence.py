"""Novel Adaptive Intelligence Engines for LEARNMIND AI.

Implements 7 research-grade capabilities:
1. Forget-Before-Prerequisite Memory Warm-up Gates (Ebbinghaus + DAG)
2. Cross-Modal Syllabus Gap Detector for Student Notes
3. Reverse Diagnostic Root-Cause Error Tracing along Prerequisite DAG
4. Passive Micro-Telemetry for Hesitation & Guess Detection
5. Counterfactual Exam-Day Score Forecast under Decay & Time Pressure
6. Conversational "Prove Why" Oral Viva Defense Mode
7. Anonymized "Spot the Class Trap" Misconception Challenges
"""

from __future__ import annotations

import json
import math
import re
from collections import Counter, deque
from datetime import datetime, timezone
from typing import Any

from app.core.auth import AuthUser
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.base import DatabaseRepository
from app.services.bkt import apply_evidence_to_twin
from app.services.rag import _call_gemini_api, _tokenize, sanitize_untrusted_text
from app.services.spaced_repetition import (
    _parse_iso,
    compute_memory_stability,
    estimate_retention,
)

RETENTION_GATE_THRESHOLD_PCT = 70


def _clean_keywords(text: str) -> Counter[str]:
    extra_stop = {
        "explain",
        "topic",
        "lesson",
        "using",
        "used",
        "which",
        "what",
        "when",
        "where",
        "their",
        "these",
        "those",
        "about",
        "between",
        "within",
        "under",
        "because",
        "example",
        "examples",
    }
    counts = _tokenize(text)
    for w in list(counts.keys()):
        if w in extra_stop or len(w) < 3:
            del counts[w]
    return counts


# ---------------------------------------------------------------------------
# 1. Dynamic "Forget-Before-Prerequisite" Warm-up Gate
# ---------------------------------------------------------------------------
def evaluate_memory_gate(
    repo: DatabaseRepository,
    uid: str,
    topic_id: str,
) -> dict[str, Any]:
    """Check if any prerequisite of topic_id has decayed below 70% Ebbinghaus retention."""
    topic = repo.get_topic(topic_id)
    if not topic:
        raise ApiError(404, "TOPIC_NOT_FOUND", f"Topic '{topic_id}' not found.")

    course_id = topic["courseId"]
    edges = [
        e
        for e in repo.list_topic_edges(course_id)
        if e["toTopicId"] == topic_id and e.get("relationType", "prerequisite") == "prerequisite"
    ]
    if not edges:
        return {
            "topicId": topic_id,
            "topicTitle": topic["title"],
            "gateTriggered": False,
            "decayedPrerequisites": [],
            "warmupCards": [],
            "message": "No prerequisites required before starting this topic.",
        }

    mastery_by_topic = {
        m["topicId"]: m["masteryProbability"] for m in repo.list_mastery_records(uid)
    }
    schedules = repo.list_revision_schedules(uid)
    now = datetime.now(timezone.utc)

    decayed_prereqs: list[dict[str, Any]] = []
    warmup_cards: list[dict[str, Any]] = []

    for edge in edges:
        prereq_id = edge["fromTopicId"]
        prereq_topic = repo.get_topic(prereq_id)
        if not prereq_topic:
            continue
        bkt_mastery = mastery_by_topic.get(prereq_id, prereq_topic.get("bkt", {}).get("prior", 0.25))
        prereq_cards = [s for s in schedules if s.get("topicId") == prereq_id]

        # Compute minimum retention across scheduled cards for this prerequisite
        card_retentions: list[tuple[float, dict[str, Any]]] = []
        for s in prereq_cards:
            stability = compute_memory_stability(
                int(s.get("intervalDays", 0)),
                float(s.get("easeFactor", 2.5)),
                int(s.get("repetitionCount", 0)),
                s.get("lastRating"),
            )
            last_dt = _parse_iso(s.get("lastReviewedAt"))
            days_elapsed = max(0.0, (now - last_dt).total_seconds() / 86400.0) if last_dt else 2.5
            ret_pct = round(estimate_retention(days_elapsed, stability) * 100)
            card_retentions.append((ret_pct, s))

        avg_ret_pct = (
            round(sum(r for r, _ in card_retentions) / len(card_retentions))
            if card_retentions
            else (62 if bkt_mastery >= 0.5 else 55)
        )

        # Gate triggers when student has prior BKT progress OR scheduled cards that decayed < 70%
        if avg_ret_pct < RETENTION_GATE_THRESHOLD_PCT and (bkt_mastery >= 0.35 or card_retentions):
            decayed_prereqs.append(
                {
                    "topicId": prereq_id,
                    "title": prereq_topic["title"],
                    "bktMasteryPct": round(bkt_mastery * 100),
                    "estimatedRetentionPct": avg_ret_pct,
                    "thresholdPct": RETENTION_GATE_THRESHOLD_PCT,
                }
            )
            card_retentions.sort(key=lambda x: x[0])
            for ret_pct, card in card_retentions[:2]:
                if len(warmup_cards) < 2:
                    warmup_cards.append(
                        {
                            "itemId": card["itemId"],
                            "topicId": prereq_id,
                            "topicTitle": prereq_topic["title"],
                            "question": card["question"],
                            "answer": card["answer"],
                            "estimatedRetentionPct": ret_pct,
                        }
                    )

    # Synthesize fallback warm-up cards from topic questions/lessons if user has no schedules on that topic
    if decayed_prereqs and len(warmup_cards) == 0:
        for dp in decayed_prereqs:
            qs = repo.list_questions(topic_id=dp["topicId"])
            for q in qs[:2]:
                if len(warmup_cards) < 2:
                    warmup_cards.append(
                        {
                            "itemId": f"warmup_{q['questionId']}",
                            "topicId": dp["topicId"],
                            "topicTitle": dp["title"],
                            "question": q["prompt"],
                            "answer": f"{q['correctAnswer']} — {q['explanation']}",
                            "estimatedRetentionPct": dp["estimatedRetentionPct"],
                        }
                    )

    gate_triggered = len(decayed_prereqs) > 0
    return {
        "topicId": topic_id,
        "topicTitle": topic["title"],
        "gateTriggered": gate_triggered,
        "decayedPrerequisites": decayed_prereqs,
        "warmupCards": warmup_cards,
        "message": (
            f"Memory warm-up recommended: earlier prerequisite retention dropped below {RETENTION_GATE_THRESHOLD_PCT}%."
            if gate_triggered
            else "Prerequisite retention is strong — ready to proceed."
        ),
    }


# ---------------------------------------------------------------------------
# 2. Cross-Modal Syllabus Gap Detector for Uploaded Notes
# ---------------------------------------------------------------------------
def detect_syllabus_gaps(
    repo: DatabaseRepository,
    user: AuthUser,
    document_id: str,
    course_id: str | None = None,
) -> dict[str, Any]:
    """Compare a student's uploaded note chunks against official course syllabus topics."""
    doc = repo.get_document(document_id)
    if not doc:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found.")

    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
    published_ids = {c["courseId"] for c in repo.list_courses() if c.get("isPublished")}
    allowed_course_ids = enrolled_ids | set(user.assigned_course_ids) | published_ids
    is_allowed = (
        user.role == "admin"
        or doc["uid"] == user.uid
        or (doc.get("visibility") == "course" and doc["courseId"] in allowed_course_ids)
    )
    if not is_allowed:
        raise ApiError(403, "FORBIDDEN", "Not authorized to analyze this document.")

    chunks = repo.list_document_chunks(document_id=document_id)
    note_text = sanitize_untrusted_text(" ".join(c.get("text", "") for c in chunks))
    note_tokens = set(_clean_keywords(note_text).keys())

    target_course_id = course_id or doc.get("courseId") or "course_networks"
    course = repo.get_course(target_course_id)
    topics = repo.list_topics(target_course_id)
    lessons = repo.list_lessons(target_course_id)
    lessons_by_topic: dict[str, list[dict[str, Any]]] = {}
    for l in lessons:
        lessons_by_topic.setdefault(l["topicId"], []).append(l)

    covered_topics: list[dict[str, Any]] = []
    missing_topics: list[dict[str, Any]] = []

    for topic in topics:
        topic_lessons = lessons_by_topic.get(topic["topicId"], [])
        syllabus_blob = " ".join(
            [topic["title"], topic.get("description", "")]
            + [f"{l['title']} {l.get('description', '')} {l.get('contentMarkdown', '')[:500]}" for l in topic_lessons]
        )
        topic_kw = [w for w, _ in _clean_keywords(syllabus_blob).most_common(12)]
        matched_kw = [w for w in topic_kw if w in note_tokens]
        title_kw = set(_clean_keywords(topic["title"]).keys())
        title_hit = len(title_kw & note_tokens) > 0
        ratio = len(matched_kw) / max(1, min(6, len(topic_kw)))

        entry = {
            "topicId": topic["topicId"],
            "title": topic["title"],
            "matchedKeywords": matched_kw[:5],
            "missingKeywords": [w for w in topic_kw if w not in note_tokens][:5],
            "coverageScore": round(min(1.0, ratio + (0.25 if title_hit else 0.0)), 2),
        }
        if entry["coverageScore"] >= 0.35 or len(matched_kw) >= 2:
            covered_topics.append(entry)
        else:
            missing_topics.append(entry)

    total = max(1, len(topics))
    coverage_pct = round((len(covered_topics) / total) * 100)
    catchup_prompt = (
        f"Create a catch-up quiz covering missing syllabus topics: "
        + ", ".join(m["title"] for m in missing_topics[:3])
        if missing_topics
        else f"Create a mastery review quiz for {doc['filename']}"
    )

    return {
        "documentId": document_id,
        "filename": doc["filename"],
        "courseId": target_course_id,
        "courseTitle": course["title"] if course else target_course_id,
        "coveragePct": coverage_pct,
        "totalTopics": len(topics),
        "coveredTopics": covered_topics,
        "missingTopics": missing_topics,
        "recommendedCatchupPrompt": catchup_prompt,
        "summary": (
            f"Your notes cover {len(covered_topics)} of {len(topics)} syllabus topics ({coverage_pct}%). "
            + (
                f"Missing focus areas: {', '.join(m['title'] for m in missing_topics[:3])}."
                if missing_topics
                else "Complete syllabus coverage detected!"
            )
        ),
    }


# ---------------------------------------------------------------------------
# 3. Reverse Diagnostic Root-Cause Error Tracing along DAG
# ---------------------------------------------------------------------------
def trace_root_cause_prerequisites(
    repo: DatabaseRepository,
    uid: str,
    topic_id: str,
) -> dict[str, Any]:
    """Walk backward along prerequisite DAG edges to pinpoint foundational root gaps."""
    target_topic = repo.get_topic(topic_id)
    if not target_topic:
        raise ApiError(404, "TOPIC_NOT_FOUND", f"Topic '{topic_id}' not found.")

    course_id = target_topic["courseId"]
    all_topics = {t["topicId"]: t for t in repo.list_topics(course_id)}
    edges = repo.list_topic_edges(course_id)
    mastery_map = {m["topicId"]: m for m in repo.list_mastery_records(uid)}
    events = repo.list_learning_events(uid=uid, limit=250)

    incorrect_counts: Counter[str] = Counter()
    for e in events:
        if e.get("topicId") and e.get("isCorrect") is False:
            incorrect_counts[e["topicId"]] += 1

    parents_of: dict[str, list[str]] = {}
    for e in edges:
        if e.get("relationType", "prerequisite") == "prerequisite":
            parents_of.setdefault(e["toTopicId"], []).append(e["fromTopicId"])

    visited: set[str] = {topic_id}
    queue: deque[tuple[str, int]] = deque([(p, 1) for p in parents_of.get(topic_id, [])])
    ancestors: list[dict[str, Any]] = []

    while queue:
        cur_id, depth = queue.popleft()
        if cur_id in visited or depth > 4:
            continue
        visited.add(cur_id)
        t_obj = all_topics.get(cur_id)
        if not t_obj:
            continue
        rec = mastery_map.get(cur_id)
        prior = float(t_obj.get("bkt", {}).get("prior", 0.25))
        mastery = float(rec["masteryProbability"]) if rec else prior
        threshold = float(t_obj.get("masteryThreshold", 0.70))
        misses = incorrect_counts.get(cur_id, 0)
        gap = max(0.0, threshold - mastery)
        risk_score = round(gap * 100 + misses * 8 + depth * 2, 1)

        ancestors.append(
            {
                "topicId": cur_id,
                "title": t_obj["title"],
                "depth": depth,
                "masteryPct": round(mastery * 100),
                "thresholdPct": round(threshold * 100),
                "recentMistakes": misses,
                "isWeak": mastery < threshold,
                "riskScore": risk_score,
            }
        )
        for next_parent in parents_of.get(cur_id, []):
            queue.append((next_parent, depth + 1))

    weak_ancestors = [a for a in ancestors if a["isWeak"]]
    weak_ancestors.sort(key=lambda x: (-x["depth"], -x["riskScore"]))
    root_cause = weak_ancestors[0] if weak_ancestors else (ancestors[0] if ancestors else None)

    return {
        "topicId": topic_id,
        "topicTitle": target_topic["title"],
        "hasRootGap": len(weak_ancestors) > 0,
        "rootCauseTopic": root_cause,
        "ancestorChain": ancestors,
        "explanation": (
            f"Root-cause trace: strengthening '{root_cause['title']}' ({root_cause['masteryPct']}% < {root_cause['thresholdPct']}% target) "
            f"will unlock stronger performance in '{target_topic['title']}'."
            if weak_ancestors and root_cause
            else f"Prerequisites for '{target_topic['title']}' look solid — focus directly on targeted practice."
        ),
    }


# ---------------------------------------------------------------------------
# 4. Passive Micro-Telemetry for Hesitation & Guess Detection
# ---------------------------------------------------------------------------
def analyze_micro_telemetry(items: list[dict[str, Any]]) -> dict[str, Any]:
    """Classify response speed, option switching, and confidence into cognitive signals."""
    if not items:
        return {
            "hesitationIndex": 0.0,
            "guessRiskCount": 0,
            "optionSwitchTotal": 0,
            "hesitantCorrectCount": 0,
            "signals": [],
            "summary": "No interaction telemetry recorded.",
        }

    signals: list[dict[str, Any]] = []
    guess_risk_count = 0
    hesitant_correct_count = 0
    option_switch_total = 0

    for item in items:
        rt = item.get("responseTimeMs")
        switches = int(item.get("optionSwitches") or 0)
        is_correct = bool(item.get("isCorrect"))
        conf = item.get("confidence")
        option_switch_total += switches

        if is_correct and rt is not None and rt < 2500 and (conf is None or conf <= 2):
            label = "fast_lucky_guess_risk"
            guess_risk_count += 1
        elif is_correct and (switches >= 2 or (rt is not None and rt >= 18000)):
            label = "hesitant_recall"
            hesitant_correct_count += 1
        elif not is_correct and conf is not None and conf >= 4:
            label = "high_confidence_misconception"
        elif is_correct:
            label = "confident_recall"
        else:
            label = "developing_understanding"

        signals.append(
            {
                "questionId": item.get("questionId"),
                "signal": label,
                "responseTimeMs": rt,
                "optionSwitches": switches,
            }
        )

    hesitation_raw = (
        (hesitant_correct_count * 0.35 + min(3, option_switch_total) * 0.15 + guess_risk_count * 0.25)
        / max(1, len(items))
    )
    hesitation_index = round(min(1.0, hesitation_raw), 2)

    if guess_risk_count > 0:
        summary = f"Detected {guess_risk_count} ultra-fast guess risk(s) and {option_switch_total} option switch(es)."
    elif hesitant_correct_count > 0:
        summary = f"You answered accurately, though {hesitant_correct_count} item(s) showed hesitation ({option_switch_total} option switches)."
    else:
        summary = "Steady response cadence with minimal hesitation."

    return {
        "hesitationIndex": hesitation_index,
        "guessRiskCount": guess_risk_count,
        "optionSwitchTotal": option_switch_total,
        "hesitantCorrectCount": hesitant_correct_count,
        "signals": signals,
        "summary": summary,
    }


# ---------------------------------------------------------------------------
# 5. Counterfactual "Exam-Day Score Forecast" Under Decay & Time Pressure
# ---------------------------------------------------------------------------
def forecast_exam_readiness(
    repo: DatabaseRepository,
    uid: str,
    course_id: str | None = None,
    days_until_exam: int = 7,
    practice_topic_ids: list[str] | None = None,
) -> dict[str, Any]:
    """Project exam-day score combining BKT mastery, Ebbinghaus decay, and latency speed."""
    days = max(0, min(60, int(days_until_exam)))
    target_course_id = course_id or "course_networks"
    topics = repo.list_topics(target_course_id)
    if not topics:
        topics = repo.list_topics()

    mastery_map = {m["topicId"]: m for m in repo.list_mastery_records(uid)}
    schedules = repo.list_revision_schedules(uid)
    sched_by_topic: dict[str, list[dict[str, Any]]] = {}
    for s in schedules:
        sched_by_topic.setdefault(s.get("topicId", ""), []).append(s)

    topic_forecasts: list[dict[str, Any]] = []
    current_scores: list[float] = []
    projected_scores: list[float] = []

    for t in topics:
        tid = t["topicId"]
        rec = mastery_map.get(tid)
        base_m = float(rec["masteryProbability"]) if rec else float(t.get("bkt", {}).get("prior", 0.35))
        avg_rt = rec.get("avgResponseTimeMs") if rec else None
        speed_factor = 1.0 if not avg_rt or avg_rt <= 12000 else max(0.88, 1.0 - (avg_rt - 12000) / 100000.0)

        t_sched = sched_by_topic.get(tid, [])
        if t_sched:
            stabilities = [
                compute_memory_stability(
                    int(s.get("intervalDays", 1)),
                    float(s.get("easeFactor", 2.5)),
                    int(s.get("repetitionCount", 1)),
                    s.get("lastRating"),
                )
                for s in t_sched
            ]
            avg_stability = max(1.5, sum(stabilities) / len(stabilities))
        else:
            avg_stability = 3.5 + base_m * 6.0

        decay_retention = estimate_retention(float(days), avg_stability) if days > 0 else 1.0
        # Blended forecast: mastery retained under decay + speed fluency
        projected = max(0.10, min(0.99, base_m * (0.45 + 0.55 * decay_retention) * speed_factor))

        current_scores.append(base_m)
        projected_scores.append(projected)
        topic_forecasts.append(
            {
                "topicId": tid,
                "title": t["title"],
                "currentMasteryPct": round(base_m * 100),
                "projectedRetentionPct": round(decay_retention * 100),
                "projectedExamMasteryPct": round(projected * 100),
                "stabilityDays": round(avg_stability, 1),
            }
        )

    topic_forecasts.sort(key=lambda x: x["projectedExamMasteryPct"])
    chosen_practice = set(practice_topic_ids or [tf["topicId"] for tf in topic_forecasts[:2]])

    counterfactual_scores: list[float] = []
    for tf, proj in zip(topic_forecasts, sorted(projected_scores)):
        # Match by topicId safely
        pass

    # Recompute counterfactual cleanly per topic
    boosted_scores: list[float] = []
    for t in topics:
        tid = t["topicId"]
        rec = mastery_map.get(tid)
        base_m = float(rec["masteryProbability"]) if rec else float(t.get("bkt", {}).get("prior", 0.35))
        if tid in chosen_practice:
            boosted_m = min(0.95, max(base_m + 0.24, 0.80))
            boosted_scores.append(boosted_m)
        else:
            tf_match = next((x for x in topic_forecasts if x["topicId"] == tid), None)
            boosted_scores.append((tf_match["projectedExamMasteryPct"] / 100.0) if tf_match else base_m)

    cur_pct = round((sum(current_scores) / max(1, len(current_scores))) * 100)
    proj_pct = round((sum(projected_scores) / max(1, len(projected_scores))) * 100)
    cf_pct = round((sum(boosted_scores) / max(1, len(boosted_scores))) * 100)
    gain_pct = max(0, cf_pct - proj_pct)

    focus_names = [tf["title"] for tf in topic_forecasts if tf["topicId"] in chosen_practice][:2]

    return {
        "courseId": target_course_id,
        "daysUntilExam": days,
        "currentReadinessPct": cur_pct,
        "projectedExamScorePct": proj_pct,
        "counterfactualWithPracticePct": cf_pct,
        "expectedGainPct": gain_pct,
        "recommendedPracticeTopics": [tf for tf in topic_forecasts if tf["topicId"] in chosen_practice],
        "topicForecasts": topic_forecasts,
        "headline": (
            f"Exam in {days} day(s): projected score {proj_pct}% without revision; "
            f"practicing {', '.join(focus_names) or 'weak topics'} raises forecast to {cf_pct}% (+{gain_pct}%)."
        ),
    }


# ---------------------------------------------------------------------------
# 6. Conversational "Prove Why" Oral Viva Mode
# ---------------------------------------------------------------------------
def generate_viva_prompt(
    repo: DatabaseRepository,
    user: AuthUser,
    topic_id: str | None = None,
    question_id: str | None = None,
    submitted_answer: str | None = None,
) -> dict[str, Any]:
    """Generate a concise 'Prove Why' oral/text defense question after quiz submission."""
    q = repo.get_question(question_id) if question_id else None
    resolved_topic_id = topic_id or (q["topicId"] if q else "topic_net_fundamentals")
    topic = repo.get_topic(resolved_topic_id)
    topic_title = topic["title"] if topic else resolved_topic_id

    active_key = get_settings().gemini_api_key
    if active_key and q:
        prompt = (
            f"Create ONE concise 1-2 sentence university oral viva follow-up question for a student.\n"
            f"Topic: {topic_title}\n"
            f"Original MCQ: {q['prompt']}\n"
            f"Correct Answer: {q['correctAnswer']}\n"
            f"Student Selected: {submitted_answer or q['correctAnswer']}\n"
            "Ask the student to briefly prove WHY the right mechanism works or why an alternative fails."
        )
        live_prompt, _ = _call_gemini_api(prompt, active_key, timeout_sec=8.0)
        if live_prompt:
            return {
                "topicId": resolved_topic_id,
                "topicTitle": topic_title,
                "questionId": question_id,
                "vivaPrompt": live_prompt,
                "modelVersion": "viva-live-v1",
            }

    if q:
        viva_q = (
            f"Prove why '{q['correctAnswer']}' is the right principle for \"{q['prompt'][:90]}\" "
            "in 1-2 sentences, or explain what goes wrong without it."
        )
    else:
        viva_q = (
            f"In 1-2 sentences, explain the core mechanism behind {topic_title} and give one practical example."
        )
    return {
        "topicId": resolved_topic_id,
        "topicTitle": topic_title,
        "questionId": question_id,
        "vivaPrompt": viva_q,
        "modelVersion": "viva-rubric-v1",
    }


def evaluate_viva_response(
    repo: DatabaseRepository,
    user: AuthUser,
    viva_prompt: str,
    student_response: str,
    topic_id: str | None = None,
    question_id: str | None = None,
) -> dict[str, Any]:
    """Grade student's 1-3 sentence viva explanation against curriculum + optional Gemini."""
    clean_resp = student_response.strip()
    if len(clean_resp) < 6:
        raise ApiError(400, "VIVA_TOO_SHORT", "Please write at least a brief sentence explaining your reasoning.")

    q = repo.get_question(question_id) if question_id else None
    resolved_topic_id = topic_id or (q["topicId"] if q else None)
    topic = repo.get_topic(resolved_topic_id) if resolved_topic_id else None
    lessons = repo.list_lessons(topic["courseId"]) if topic else []
    matching_lessons = [l for l in lessons if l.get("topicId") == resolved_topic_id]

    reference_parts: list[str] = []
    if q:
        reference_parts.append(f"Answer: {q['correctAnswer']}. {q['explanation']}")
    if topic:
        reference_parts.append(f"{topic['title']}: {topic.get('description', '')}")
    for l in matching_lessons[:2]:
        reference_parts.append(l.get("contentMarkdown", "")[:600])
    reference_text = " ".join(reference_parts)

    active_key = get_settings().gemini_api_key
    if active_key:
        grade_prompt = (
            "Evaluate this student's short oral viva defense.\n"
            f"Viva Question: {viva_prompt}\n"
            f"Reference Material: {reference_text[:2000]}\n"
            f"Student Explanation: {clean_resp}\n\n"
            "Return valid JSON: {\"passed\": boolean, \"score\": integer 0-100, \"feedback\": string (2 concise sentences)}."
        )
        raw_json, _ = _call_gemini_api(grade_prompt, active_key, json_mode=True, timeout_sec=8.0)
        if raw_json:
            try:
                parsed = json.loads(raw_json)
                score = max(0, min(100, int(parsed.get("score", 75))))
                passed = bool(parsed.get("passed", score >= 60))
                fb = str(parsed.get("feedback", "Clear reasoning!"))
                updated_mastery = None
                if passed and resolved_topic_id and topic:
                    rec = apply_evidence_to_twin(repo, user.uid, resolved_topic_id, True, evidence_at=None)
                    updated_mastery = rec["masteryProbability"]
                return {
                    "passed": passed,
                    "score": score,
                    "feedback": fb,
                    "updatedMastery": updated_mastery,
                    "modelVersion": "viva-live-v1",
                }
            except Exception:
                pass

    # Deterministic keyword & conceptual depth rubric fallback
    ref_kw = set(_clean_keywords(reference_text).keys())
    resp_kw = set(_clean_keywords(clean_resp).keys())
    overlap = len(ref_kw & resp_kw)
    word_count = len(clean_resp.split())

    score = min(96, 42 + overlap * 16 + (14 if word_count >= 10 else 5))
    passed = score >= 60 or (overlap >= 1 and word_count >= 7)
    if passed:
        feedback = (
            f"Strong conceptual defense ({score}/100)! You correctly connected key mechanisms "
            + (f"such as {', '.join(list(ref_kw & resp_kw)[:3])}." if (ref_kw & resp_kw) else "for this topic.")
        )
    else:
        hints = list(ref_kw)[:3]
        feedback = (
            f"Partial defense ({score}/100). Try explicitly mentioning how "
            f"{', '.join(hints) if hints else 'the core mechanism'} determines the outcome."
        )

    updated_mastery = None
    if passed and resolved_topic_id and topic:
        rec = apply_evidence_to_twin(repo, user.uid, resolved_topic_id, True)
        updated_mastery = rec["masteryProbability"]

    return {
        "passed": passed,
        "score": score,
        "feedback": feedback,
        "updatedMastery": updated_mastery,
        "modelVersion": "viva-rubric-v1",
    }


# ---------------------------------------------------------------------------
# 7. Anonymized "Spot the Class Trap" Misconception Challenges
# ---------------------------------------------------------------------------
DEFAULT_CLASS_TRAPS: dict[str, list[dict[str, Any]]] = {
    "course_networks": [
        {
            "trapId": "trap_net_cidr_64",
            "topicId": "topic_ip_subnetting",
            "topicTitle": "IP Addressing & CIDR Subnetting",
            "flawedClaim": "A /26 IPv4 subnet provides 64 usable host IP addresses because 2^(32-26) = 64.",
            "mistakeFrequencyPct": 42,
            "options": [
                "It forgets to subtract 2 reserved addresses (network ID and broadcast address), leaving 62 usable hosts.",
                "A /26 subnet actually uses 8 host bits instead of 6.",
                "Broadcast addresses are only subtracted in /24 networks.",
            ],
            "correctOption": "It forgets to subtract 2 reserved addresses (network ID and broadcast address), leaving 62 usable hosts.",
            "explanation": "With 6 host bits, total addresses are 2^6 = 64, minus 1 network address and 1 broadcast address = 62 usable hosts.",
        },
        {
            "trapId": "trap_net_slow_start",
            "topicId": "topic_tcp_congestion",
            "topicTitle": "TCP Congestion Control",
            "flawedClaim": "During TCP Slow Start, the congestion window increases linearly by 1 MSS per RTT.",
            "mistakeFrequencyPct": 37,
            "options": [
                "Slow Start grows exponentially (doubling cwnd each RTT); linear +1 MSS growth happens in Congestion Avoidance.",
                "Slow Start reduces cwnd to zero after every ACK.",
                "Slow Start only runs on UDP sockets.",
            ],
            "correctOption": "Slow Start grows exponentially (doubling cwnd each RTT); linear +1 MSS growth happens in Congestion Avoidance.",
            "explanation": "Slow Start doubles cwnd every RTT until reaching ssthresh, then AIMD Congestion Avoidance adds 1 MSS per RTT.",
        },
    ],
    "course_cs_ai": [
        {
            "trapId": "trap_ai_overfitting",
            "topicId": "topic_machine_learning",
            "topicTitle": "Supervised Machine Learning",
            "flawedClaim": "Achieving 99% training accuracy proves a model will generalize with 99% accuracy on unseen test data.",
            "mistakeFrequencyPct": 46,
            "options": [
                "Very high training accuracy alongside poor validation accuracy indicates overfitting (memorizing training noise).",
                "Training accuracy is always lower than test accuracy.",
                "Generalization only depends on increasing polynomial degree.",
            ],
            "correctOption": "Very high training accuracy alongside poor validation accuracy indicates overfitting (memorizing training noise).",
            "explanation": "A model can memorize training patterns (high variance/overfitting) while failing on held-out validation or test splits.",
        }
    ],
    "course_databases": [
        {
            "trapId": "trap_db_composite_index",
            "topicId": "topic_db_indexing",
            "topicTitle": "Indexing & B-Trees",
            "flawedClaim": "A composite B-Tree index on (a, b) speeds up WHERE b = 10 just as effectively as WHERE a = 10 AND b = 10.",
            "mistakeFrequencyPct": 44,
            "options": [
                "B-Tree composite indexes follow the leftmost-prefix rule, so filtering only on b cannot efficiently use (a, b).",
                "B-Trees are hash tables and ignore column order.",
                "Indexes never speed up equality predicates.",
            ],
            "correctOption": "B-Tree composite indexes follow the leftmost-prefix rule, so filtering only on b cannot efficiently use (a, b).",
            "explanation": "Composite B-Trees sort by column a first, then b; without a leading condition on a, the engine typically scans.",
        }
    ],
}


def get_anonymized_class_traps(
    repo: DatabaseRepository,
    course_id: str | None = None,
) -> dict[str, Any]:
    """Build anonymized peer misconception challenges without exposing any student IDs/names."""
    target_course = course_id or "course_networks"
    attempts = repo.list_assessment_attempts(course_id=target_course)
    wrong_counts: Counter[tuple[str, str]] = Counter()
    total_responses = 0

    for att in attempts:
        for resp in att.get("responses", []):
            total_responses += 1
            if not resp.get("isCorrect"):
                qid = str(resp.get("questionId", ""))
                sub = str(resp.get("submittedAnswer", "")).strip()
                if qid and sub and sub != "No answer selected":
                    wrong_counts[(qid, sub)] += 1

    traps: list[dict[str, Any]] = []
    seen_topics: set[str] = set()

    for (qid, wrong_ans), count in wrong_counts.most_common(3):
        q = repo.get_question(qid)
        if not q:
            continue
        topic = repo.get_topic(q["topicId"])
        freq_pct = max(18, min(75, round((count / max(1, total_responses)) * 100)))
        correct_opt = f"The right concept is '{q['correctAnswer']}' because {q['explanation']}"
        distractor_1 = f"The claim is actually true whenever {topic['title'] if topic else 'the protocol'} runs at defaults."
        distractor_2 = f"Neither answer applies because {wrong_ans} is unrelated to {q['topicId']}."
        seen_topics.add(q["topicId"])
        traps.append(
            {
                "trapId": f"trap_live_{qid}",
                "topicId": q["topicId"],
                "topicTitle": topic["title"] if topic else q["topicId"],
                "flawedClaim": f"Common class trap on \"{q['prompt'][:90]}\": assuming the answer is \"{wrong_ans}\".",
                "mistakeFrequencyPct": freq_pct,
                "options": [correct_opt, distractor_1, distractor_2],
                "correctOption": correct_opt,
                "explanation": q["explanation"],
            }
        )

    for fallback in DEFAULT_CLASS_TRAPS.get(target_course, DEFAULT_CLASS_TRAPS["course_networks"]):
        if fallback["topicId"] not in seen_topics and len(traps) < 3:
            traps.append(fallback)

    if not traps:
        traps = list(DEFAULT_CLASS_TRAPS["course_networks"])

    return {
        "courseId": target_course,
        "anonymized": True,
        "traps": traps,
    }


def check_class_trap_answer(
    repo: DatabaseRepository,
    course_id: str,
    trap_id: str,
    chosen_option: str,
) -> dict[str, Any]:
    data = get_anonymized_class_traps(repo, course_id=course_id)
    trap = next((t for t in data["traps"] if t["trapId"] == trap_id), None)
    if not trap:
        raise ApiError(404, "TRAP_NOT_FOUND", f"Class trap '{trap_id}' not found.")

    is_correct = chosen_option.strip().lower() == trap["correctOption"].strip().lower()
    return {
        "trapId": trap_id,
        "isCorrect": is_correct,
        "correctOption": trap["correctOption"],
        "explanation": trap["explanation"],
    }
