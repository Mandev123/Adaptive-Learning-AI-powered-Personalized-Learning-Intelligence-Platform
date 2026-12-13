"""Idempotent seed loader for LEARNMIND AI synthetic development dataset."""

from __future__ import annotations

import json
import re
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from app.db.base import DatabaseRepository


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tokenize(text: str) -> dict[str, int]:
    words = re.findall(r"[a-z0-9]{2,}", text.lower())
    return dict(Counter(words))


def seed_database(repo: DatabaseRepository, seed_path: str) -> None:
    data: dict[str, Any] = json.loads(Path(seed_path).read_text(encoding="utf-8"))
    now = _utc_now()

    for u in data.get("users", []):
        existing_u = repo.get_user(u["uid"])
        if existing_u is None:
            repo.upsert_user({**u, "createdAt": now, "updatedAt": now})
        elif existing_u.get("email", "").endswith("@learnmind.local"):
            repo.upsert_user(
                {
                    **existing_u,
                    "email": u["email"],
                    "displayName": u["displayName"],
                    "assignedCourseIds": u.get("assignedCourseIds", existing_u.get("assignedCourseIds", [])),
                    "updatedAt": now,
                }
            )

    for c in data.get("courses", []):
        repo.upsert_course({**c, "createdAt": c.get("createdAt", now)})

    for e in data.get("enrollments", []):
        repo.upsert_enrollment({**e, "enrolledAt": e.get("enrolledAt", now)})

    for t in data.get("topics", []):
        repo.upsert_topic(t)

    for edge in data.get("topicEdges", []):
        repo.upsert_topic_edge(edge)

    for lesson in data.get("lessons", []):
        repo.upsert_lesson(lesson)

    for q in data.get("questions", []):
        repo.upsert_question(q)

    # Seed initial flashcards for demo students if not yet scheduled
    now_dt = datetime.now(timezone.utc)
    flashcards = data.get("flashcards", [])
    for user in data.get("users", []):
        if user.get("role") != "student":
            continue
        uid = user["uid"]
        for card in flashcards:
            if repo.get_revision_schedule(uid, card["itemId"]) is None:
                init_sched = card.get("initialSchedule") or {}
                due_offset = float(init_sched.get("dueOffsetDays", 0))
                last_offset = init_sched.get("lastReviewedOffsetDays")
                due_at = (now_dt + timedelta(days=due_offset)).isoformat()
                last_rev_at = (
                    (now_dt + timedelta(days=float(last_offset))).isoformat()
                    if last_offset is not None
                    else None
                )
                repo.upsert_revision_schedule(
                    {
                        "scheduleId": f"rev_{uid}_{card['itemId']}",
                        "uid": uid,
                        "itemId": card["itemId"],
                        "lessonId": card.get("lessonId"),
                        "topicId": card["topicId"],
                        "courseId": card["courseId"],
                        "question": card["question"],
                        "answer": card["answer"],
                        "difficulty": card.get("difficulty", "Beginner"),
                        "repetitionCount": int(init_sched.get("repetitionCount", 0)),
                        "intervalDays": int(init_sched.get("intervalDays", 0)),
                        "easeFactor": float(init_sched.get("easeFactor", 2.5)),
                        "lastRating": init_sched.get("lastRating"),
                        "lastReviewedAt": last_rev_at,
                        "dueAt": due_at,
                        "reviewHistory": init_sched.get("reviewHistory", []),
                    }
                )

    # Seed sample authorized course document and chunks for RAG tutor
    for doc in data.get("sampleDocuments", []):
        pages = doc.get("pages", [])
        repo.upsert_document(
            {
                "documentId": doc["documentId"],
                "uid": doc["uid"],
                "courseId": doc["courseId"],
                "topicId": doc.get("topicId"),
                "filename": doc["filename"],
                "mimeType": doc["mimeType"],
                "sizeBytes": sum(len(p["text"].encode("utf-8")) for p in pages),
                "visibility": doc.get("visibility", "course"),
                "status": "processed",
                "pageCount": len(pages),
                "chunkCount": len(pages),
                "storagePath": None,
                "errorMessage": None,
                "createdAt": now,
            }
        )
        for idx, page in enumerate(pages):
            repo.upsert_document_chunk(
                {
                    "chunkId": f"{doc['documentId']}_chunk_{idx}",
                    "documentId": doc["documentId"],
                    "uid": doc["uid"],
                    "courseId": doc["courseId"],
                    "topicId": doc.get("topicId"),
                    "visibility": doc.get("visibility", "course"),
                    "chunkIndex": idx,
                    "pageOrSlide": page["pageOrSlide"],
                    "text": page["text"],
                    "tokens": _tokenize(page["text"]),
                }
            )

    # Seed sample Gemini Assistant draft and peer student progress for Professor dashboard
    if repo.get_ai_generation("gen_starter_networks") is None and repo.get_user("student_demo_2") is not None:
        repo.upsert_ai_generation(
            {
                "generationId": "gen_starter_networks",
                "uid": "student_demo_1",
                "courseId": "course_networks",
                "topicId": "topic_tcp_congestion",
                "documentId": "doc_networks_notes",
                "generationType": "gemini_notes_to_quiz",
                "status": "draft",
                "modelName": "gemini-assistant-rag-v1",
                "promptVersion": "v1.1",
                "sourceChunkIds": ["doc_networks_notes_chunk_1"],
                "payload": {
                    "mcqs": [
                        {
                            "questionId": "draft_q_starter_1",
                            "courseId": "course_networks",
                            "topicId": "topic_tcp_congestion",
                            "questionType": "mcq",
                            "prompt": "How does TCP Slow Start grow cwnd before reaching ssthresh?",
                            "options": ["Doubles every RTT", "Halves every RTT", "Stays at 1 MSS", "Linear +1 per packet"],
                            "correctAnswer": "Doubles every RTT",
                            "explanation": "Grounded in CN_Lecture_Notes_TCP_Subnetting.txt, Page 2.",
                            "difficulty": "Intermediate",
                            "difficultyBand": "intermediate",
                            "sourceChunkId": "doc_networks_notes_chunk_1",
                            "isAIGenerated": True,
                            "status": "draft",
                        }
                    ],
                    "trueFalse": [
                        {
                            "questionId": "draft_tf_starter_1",
                            "courseId": "course_networks",
                            "topicId": "topic_tcp_congestion",
                            "questionType": "true_false",
                            "prompt": "TCP separates receiver flow control (rwnd) from network congestion control (cwnd).",
                            "options": ["True", "False"],
                            "correctAnswer": "True",
                            "explanation": "Supported by Page 2 of CN Lecture Notes.",
                            "difficulty": "Beginner",
                            "difficultyBand": "basic",
                            "sourceChunkId": "doc_networks_notes_chunk_1",
                            "isAIGenerated": True,
                            "status": "draft",
                        }
                    ],
                    "flashcards": [],
                    "summary": "TCP congestion control balances link utilization using Slow Start and AIMD.",
                },
                "reviewedBy": None,
                "reviewedAt": None,
                "createdAt": now,
            }
        )

    if repo.get_mastery_record("student_demo_2", "topic_net_fundamentals") is None and repo.get_user("student_demo_2") is not None:
        repo.upsert_mastery_record(
            {
                "recordId": "student_demo_2__topic_net_fundamentals",
                "uid": "student_demo_2",
                "topicId": "topic_net_fundamentals",
                "courseId": "course_networks",
                "masteryProbability": 0.78,
                "evidenceCount": 4,
                "correctCount": 3,
                "avgResponseTimeMs": 9200.0,
                "confidenceStatus": "calibrated",
                "suggestedDifficulty": "advanced",
                "modelVersion": "bkt-v1",
                "lastEvidenceAt": now,
                "updatedAt": now,
            }
        )
        repo.upsert_mastery_record(
            {
                "recordId": "student_demo_2__topic_tcp_ip",
                "uid": "student_demo_2",
                "topicId": "topic_tcp_ip",
                "courseId": "course_networks",
                "masteryProbability": 0.62,
                "evidenceCount": 3,
                "correctCount": 2,
                "avgResponseTimeMs": 11400.0,
                "confidenceStatus": "calibrated",
                "suggestedDifficulty": "intermediate",
                "modelVersion": "bkt-v1",
                "lastEvidenceAt": now,
                "updatedAt": now,
            }
        )
