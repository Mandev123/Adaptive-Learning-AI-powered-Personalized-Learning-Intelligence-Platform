"""SQLite-backed implementation of DatabaseRepository for local/test execution."""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path
from typing import Any

from app.db.base import DatabaseRepository


def _loads(raw: str | None, default: Any) -> Any:
    if not raw:
        return default
    return json.loads(raw)


def _dumps(val: Any) -> str:
    return json.dumps(val)


class SQLiteRepository(DatabaseRepository):
    def __init__(self, db_path: str, schema_path: str):
        self.db_path = db_path
        self.schema_path = schema_path
        self._lock = threading.RLock()
        if db_path != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(db_path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row

    def initialize(self) -> None:
        with self._lock:
            schema_sql = Path(self.schema_path).read_text(encoding="utf-8")
            self._conn.executescript(schema_sql)
            # Ensure existing SQLite files receive non-destructive lesson column upgrades
            cols = {
                row["name"]
                for row in self._conn.execute("PRAGMA table_info(lessons)").fetchall()
            }
            for col_name, col_def in (
                ("target_batch_id", "TEXT"),
                ("target_student_uids_json", "TEXT NOT NULL DEFAULT '[]'"),
                ("attachment_filename", "TEXT"),
                ("created_by_uid", "TEXT"),
            ):
                if col_name not in cols:
                    self._conn.execute(f"ALTER TABLE lessons ADD COLUMN {col_name} {col_def}")
            self._conn.commit()

    # --- Users ---
    def _row_to_user(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "uid": row["uid"],
            "email": row["email"],
            "displayName": row["display_name"],
            "role": row["role"],
            "assignedCourseIds": _loads(row["assigned_course_ids"], []),
            "preferences": _loads(row["preferences_json"], {}),
            "consent": _loads(row["consent_json"], {}),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def get_user(self, uid: str) -> dict[str, Any] | None:
        with self._lock:
            cur = self._conn.execute("SELECT * FROM users WHERE uid = ?", (uid,))
            row = cur.fetchone()
            return self._row_to_user(row) if row else None

    def upsert_user(self, user: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO users (uid, email, display_name, role, assigned_course_ids,
                                   preferences_json, consent_json, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid) DO UPDATE SET
                    email = excluded.email,
                    display_name = excluded.display_name,
                    role = excluded.role,
                    assigned_course_ids = excluded.assigned_course_ids,
                    preferences_json = excluded.preferences_json,
                    consent_json = excluded.consent_json,
                    updated_at = excluded.updated_at
                """,
                (
                    user["uid"],
                    user["email"],
                    user["displayName"],
                    user.get("role", "student"),
                    _dumps(user.get("assignedCourseIds", [])),
                    _dumps(user.get("preferences", {})),
                    _dumps(user.get("consent", {})),
                    user.get("createdAt", ""),
                    user.get("updatedAt", ""),
                ),
            )
            self._conn.commit()
            return self.get_user(user["uid"]) or user

    def list_users(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM users ORDER BY created_at").fetchall()
            return [self._row_to_user(r) for r in rows]

    # --- Courses & Enrollments ---
    def _row_to_course(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "courseId": row["course_id"],
            "title": row["title"],
            "description": row["description"],
            "subject": row["subject"],
            "difficulty": row["difficulty"],
            "isPublished": bool(row["is_published"]),
            "isSampleData": bool(row["is_sample_data"]),
            "ownerUid": row["owner_uid"],
            "createdAt": row["created_at"],
        }

    def list_courses(self) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM courses ORDER BY title").fetchall()
            return [self._row_to_course(r) for r in rows]

    def get_course(self, course_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM courses WHERE course_id = ?", (course_id,)
            ).fetchone()
            return self._row_to_course(row) if row else None

    def upsert_course(self, course: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO courses (course_id, title, description, subject, difficulty,
                                     is_published, is_sample_data, owner_uid, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(course_id) DO UPDATE SET
                    title = excluded.title,
                    description = excluded.description,
                    subject = excluded.subject,
                    difficulty = excluded.difficulty,
                    is_published = excluded.is_published,
                    is_sample_data = excluded.is_sample_data,
                    owner_uid = excluded.owner_uid
                """,
                (
                    course["courseId"],
                    course["title"],
                    course["description"],
                    course["subject"],
                    course["difficulty"],
                    int(course.get("isPublished", True)),
                    int(course.get("isSampleData", False)),
                    course.get("ownerUid"),
                    course.get("createdAt", ""),
                ),
            )
            self._conn.commit()
            return self.get_course(course["courseId"]) or course

    def list_enrollments_for_user(self, uid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM enrollments WHERE uid = ?", (uid,)
            ).fetchall()
            return [
                {
                    "enrollmentId": r["enrollment_id"],
                    "uid": r["uid"],
                    "courseId": r["course_id"],
                    "roleInCourse": r["role_in_course"],
                    "enrolledAt": r["enrolled_at"],
                }
                for r in rows
            ]

    def list_enrollments_for_course(self, course_id: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM enrollments WHERE course_id = ?", (course_id,)
            ).fetchall()
            return [
                {
                    "enrollmentId": r["enrollment_id"],
                    "uid": r["uid"],
                    "courseId": r["course_id"],
                    "roleInCourse": r["role_in_course"],
                    "enrolledAt": r["enrolled_at"],
                }
                for r in rows
            ]

    def upsert_enrollment(self, enrollment: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO enrollments (enrollment_id, uid, course_id, role_in_course, enrolled_at)
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(uid, course_id) DO UPDATE SET
                    role_in_course = excluded.role_in_course
                """,
                (
                    enrollment["enrollmentId"],
                    enrollment["uid"],
                    enrollment["courseId"],
                    enrollment.get("roleInCourse", "student"),
                    enrollment.get("enrolledAt", ""),
                ),
            )
            self._conn.commit()
            return enrollment

    # --- Topics & Topic Edges ---
    def _row_to_topic(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "topicId": row["topic_id"],
            "courseId": row["course_id"],
            "title": row["title"],
            "description": row["description"],
            "order": row["order_index"],
            "masteryThreshold": row["mastery_threshold"],
            "estimatedMinutes": row["estimated_minutes"],
            "bkt": {
                "prior": row["bkt_prior"],
                "transit": row["bkt_transit"],
                "guess": row["bkt_guess"],
                "slip": row["bkt_slip"],
            },
        }

    def list_topics(self, course_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if course_id:
                rows = self._conn.execute(
                    "SELECT * FROM topics WHERE course_id = ? ORDER BY order_index",
                    (course_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM topics ORDER BY course_id, order_index"
                ).fetchall()
            return [self._row_to_topic(r) for r in rows]

    def get_topic(self, topic_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM topics WHERE topic_id = ?", (topic_id,)
            ).fetchone()
            return self._row_to_topic(row) if row else None

    def upsert_topic(self, topic: dict[str, Any]) -> dict[str, Any]:
        bkt = topic.get("bkt", {})
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO topics (topic_id, course_id, title, description, order_index,
                                    mastery_threshold, estimated_minutes,
                                    bkt_prior, bkt_transit, bkt_guess, bkt_slip)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(topic_id) DO UPDATE SET
                    title = excluded.title,
                    description = excluded.description,
                    order_index = excluded.order_index,
                    mastery_threshold = excluded.mastery_threshold,
                    estimated_minutes = excluded.estimated_minutes,
                    bkt_prior = excluded.bkt_prior,
                    bkt_transit = excluded.bkt_transit,
                    bkt_guess = excluded.bkt_guess,
                    bkt_slip = excluded.bkt_slip
                """,
                (
                    topic["topicId"],
                    topic["courseId"],
                    topic["title"],
                    topic.get("description", ""),
                    topic.get("order", 0),
                    topic.get("masteryThreshold", 0.75),
                    topic.get("estimatedMinutes", 15),
                    bkt.get("prior", 0.25),
                    bkt.get("transit", 0.18),
                    bkt.get("guess", 0.20),
                    bkt.get("slip", 0.10),
                ),
            )
            self._conn.commit()
            return self.get_topic(topic["topicId"]) or topic

    def list_topic_edges(self, course_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if course_id:
                rows = self._conn.execute(
                    "SELECT * FROM topic_edges WHERE course_id = ?", (course_id,)
                ).fetchall()
            else:
                rows = self._conn.execute("SELECT * FROM topic_edges").fetchall()
            return [
                {
                    "edgeId": r["edge_id"],
                    "courseId": r["course_id"],
                    "fromTopicId": r["from_topic_id"],
                    "toTopicId": r["to_topic_id"],
                    "relationType": r["relation_type"],
                    "minMasteryThreshold": r["min_mastery_threshold"],
                }
                for r in rows
            ]

    def upsert_topic_edge(self, edge: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO topic_edges (edge_id, course_id, from_topic_id, to_topic_id,
                                         relation_type, min_mastery_threshold)
                VALUES (?, ?, ?, ?, ?, ?)
                ON CONFLICT(edge_id) DO UPDATE SET
                    from_topic_id = excluded.from_topic_id,
                    to_topic_id = excluded.to_topic_id,
                    relation_type = excluded.relation_type,
                    min_mastery_threshold = excluded.min_mastery_threshold
                """,
                (
                    edge["edgeId"],
                    edge["courseId"],
                    edge["fromTopicId"],
                    edge["toTopicId"],
                    edge.get("relationType", "prerequisite"),
                    edge.get("minMasteryThreshold", 0.70),
                ),
            )
            self._conn.commit()
            return edge

    # --- Lessons ---
    def _row_to_lesson(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "lessonId": row["lesson_id"],
            "id": row["lesson_id"],
            "courseId": row["course_id"],
            "topicId": row["topic_id"],
            "title": row["title"],
            "description": row["description"],
            "difficulty": row["difficulty"],
            "subject": row["subject"],
            "estimatedMinutes": row["estimated_minutes"],
            "order": row["order_index"],
            "contentMarkdown": row["content_markdown"],
            "checkpoints": _loads(row["checkpoints_json"], []),
            "isAIGenerated": bool(row["is_ai_generated"]),
            "isSampleData": bool(row["is_sample_data"]),
            "targetBatchId": row["target_batch_id"] if "target_batch_id" in row.keys() else None,
            "targetStudentUids": _loads(row["target_student_uids_json"], []) if "target_student_uids_json" in row.keys() else [],
            "attachmentFilename": row["attachment_filename"] if "attachment_filename" in row.keys() else None,
            "createdByUid": row["created_by_uid"] if "created_by_uid" in row.keys() else None,
        }

    def list_lessons(self, course_id: str | None = None) -> list[dict[str, Any]]:
        with self._lock:
            if course_id:
                rows = self._conn.execute(
                    "SELECT * FROM lessons WHERE course_id = ? ORDER BY order_index",
                    (course_id,),
                ).fetchall()
            else:
                rows = self._conn.execute(
                    "SELECT * FROM lessons ORDER BY course_id, order_index"
                ).fetchall()
            return [self._row_to_lesson(r) for r in rows]

    def get_lesson(self, lesson_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM lessons WHERE lesson_id = ?", (lesson_id,)
            ).fetchone()
            return self._row_to_lesson(row) if row else None

    def upsert_lesson(self, lesson: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO lessons (lesson_id, course_id, topic_id, title, description,
                                     difficulty, subject, estimated_minutes, order_index,
                                     content_markdown, checkpoints_json, is_ai_generated, is_sample_data,
                                     target_batch_id, target_student_uids_json, attachment_filename, created_by_uid)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(lesson_id) DO UPDATE SET
                    topic_id = excluded.topic_id,
                    title = excluded.title,
                    description = excluded.description,
                    difficulty = excluded.difficulty,
                    subject = excluded.subject,
                    estimated_minutes = excluded.estimated_minutes,
                    order_index = excluded.order_index,
                    content_markdown = excluded.content_markdown,
                    checkpoints_json = excluded.checkpoints_json,
                    is_ai_generated = excluded.is_ai_generated,
                    is_sample_data = excluded.is_sample_data,
                    target_batch_id = excluded.target_batch_id,
                    target_student_uids_json = excluded.target_student_uids_json,
                    attachment_filename = excluded.attachment_filename,
                    created_by_uid = excluded.created_by_uid
                """,
                (
                    lesson["lessonId"],
                    lesson["courseId"],
                    lesson["topicId"],
                    lesson["title"],
                    lesson.get("description", ""),
                    lesson.get("difficulty", "Beginner"),
                    lesson.get("subject", "General"),
                    lesson.get("estimatedMinutes", 15),
                    lesson.get("order", 0),
                    lesson.get("contentMarkdown", ""),
                    _dumps(lesson.get("checkpoints", [])),
                    int(lesson.get("isAIGenerated", False)),
                    int(lesson.get("isSampleData", False)),
                    lesson.get("targetBatchId"),
                    _dumps(lesson.get("targetStudentUids", [])),
                    lesson.get("attachmentFilename"),
                    lesson.get("createdByUid"),
                ),
            )
            self._conn.commit()
            return self.get_lesson(lesson["lessonId"]) or lesson

    # --- Questions ---
    def _row_to_question(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "questionId": row["question_id"],
            "courseId": row["course_id"],
            "topicId": row["topic_id"],
            "lessonId": row["lesson_id"],
            "questionType": row["question_type"],
            "prompt": row["prompt"],
            "options": _loads(row["options_json"], []),
            "correctAnswer": row["correct_answer"],
            "explanation": row["explanation"],
            "difficulty": row["difficulty"],
            "difficultyBand": row["difficulty_band"],
            "isAIGenerated": bool(row["is_ai_generated"]),
            "status": row["status"],
        }

    def list_questions(
        self,
        course_id: str | None = None,
        topic_id: str | None = None,
        lesson_id: str | None = None,
        include_drafts: bool = False,
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if course_id:
            clauses.append("course_id = ?")
            params.append(course_id)
        if topic_id:
            clauses.append("topic_id = ?")
            params.append(topic_id)
        if lesson_id:
            clauses.append("lesson_id = ?")
            params.append(lesson_id)
        if not include_drafts:
            clauses.append("status = 'approved'")
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM questions {where}", params
            ).fetchall()
            return [self._row_to_question(r) for r in rows]

    def get_question(self, question_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM questions WHERE question_id = ?", (question_id,)
            ).fetchone()
            return self._row_to_question(row) if row else None

    def upsert_question(self, question: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO questions (question_id, course_id, topic_id, lesson_id,
                                       question_type, prompt, options_json, correct_answer,
                                       explanation, difficulty, difficulty_band,
                                       is_ai_generated, status)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(question_id) DO UPDATE SET
                    prompt = excluded.prompt,
                    options_json = excluded.options_json,
                    correct_answer = excluded.correct_answer,
                    explanation = excluded.explanation,
                    difficulty = excluded.difficulty,
                    difficulty_band = excluded.difficulty_band,
                    status = excluded.status
                """,
                (
                    question["questionId"],
                    question["courseId"],
                    question["topicId"],
                    question.get("lessonId"),
                    question.get("questionType", "mcq"),
                    question["prompt"],
                    _dumps(question.get("options", [])),
                    question["correctAnswer"],
                    question.get("explanation", ""),
                    question.get("difficulty", "Beginner"),
                    question.get("difficultyBand", "basic"),
                    int(question.get("isAIGenerated", False)),
                    question.get("status", "approved"),
                ),
            )
            self._conn.commit()
            return self.get_question(question["questionId"]) or question

    # --- Learning Events & Assessment Attempts ---
    def _row_to_event(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "eventId": row["event_id"],
            "uid": row["uid"],
            "eventType": row["event_type"],
            "courseId": row["course_id"],
            "topicId": row["topic_id"],
            "lessonId": row["lesson_id"],
            "questionId": row["question_id"],
            "isCorrect": None if row["is_correct"] is None else bool(row["is_correct"]),
            "responseTimeMs": row["response_time_ms"],
            "attemptNumber": row["attempt_number"],
            "confidence": row["confidence"],
            "recallRating": row["recall_rating"],
            "metadata": _loads(row["metadata_json"], {}),
            "clientOccurredAt": row["client_occurred_at"],
            "occurredAt": row["occurred_at"],
            "idempotencyKey": row["idempotency_key"],
            "schemaVersion": row["schema_version"],
        }

    def get_learning_event_by_idempotency(
        self, uid: str, idempotency_key: str
    ) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM learning_events WHERE uid = ? AND idempotency_key = ?",
                (uid, idempotency_key),
            ).fetchone()
            return self._row_to_event(row) if row else None

    def insert_learning_event(self, event: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO learning_events (
                    event_id, uid, event_type, course_id, topic_id, lesson_id, question_id,
                    is_correct, response_time_ms, attempt_number, confidence, recall_rating,
                    metadata_json, client_occurred_at, occurred_at, idempotency_key, schema_version
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    event["eventId"],
                    event["uid"],
                    event["eventType"],
                    event.get("courseId"),
                    event.get("topicId"),
                    event.get("lessonId"),
                    event.get("questionId"),
                    None if event.get("isCorrect") is None else int(event["isCorrect"]),
                    event.get("responseTimeMs"),
                    event.get("attemptNumber"),
                    event.get("confidence"),
                    event.get("recallRating"),
                    _dumps(event.get("metadata", {})),
                    event.get("clientOccurredAt"),
                    event["occurredAt"],
                    event["idempotencyKey"],
                    event.get("schemaVersion", 1),
                ),
            )
            self._conn.commit()
            return event

    def list_learning_events(
        self, uid: str | None = None, topic_id: str | None = None, limit: int = 200
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if uid:
            clauses.append("uid = ?")
            params.append(uid)
        if topic_id:
            clauses.append("topic_id = ?")
            params.append(topic_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM learning_events {where} ORDER BY occurred_at DESC LIMIT ?",
                params,
            ).fetchall()
            return [self._row_to_event(r) for r in rows]

    def insert_assessment_attempt(self, attempt: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO assessment_attempts (
                    attempt_id, assessment_id, uid, course_id, topic_id,
                    score, correct_count, total_count, responses_json, submitted_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    attempt["attemptId"],
                    attempt["assessmentId"],
                    attempt["uid"],
                    attempt["courseId"],
                    attempt.get("topicId"),
                    attempt["score"],
                    attempt["correctCount"],
                    attempt["totalCount"],
                    _dumps(attempt["responses"]),
                    attempt["submittedAt"],
                ),
            )
            self._conn.commit()
            return attempt

    def list_assessment_attempts(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if uid:
            clauses.append("uid = ?")
            params.append(uid)
        if course_id:
            clauses.append("course_id = ?")
            params.append(course_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM assessment_attempts {where} ORDER BY submitted_at DESC",
                params,
            ).fetchall()
            return [
                {
                    "attemptId": r["attempt_id"],
                    "assessmentId": r["assessment_id"],
                    "uid": r["uid"],
                    "courseId": r["course_id"],
                    "topicId": r["topic_id"],
                    "score": r["score"],
                    "correctCount": r["correct_count"],
                    "totalCount": r["total_count"],
                    "responses": _loads(r["responses_json"], []),
                    "submittedAt": r["submitted_at"],
                }
                for r in rows
            ]

    # --- Student Twin & Mastery Records ---
    def get_student_twin(self, uid: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM student_twins WHERE uid = ?", (uid,)
            ).fetchone()
            if not row:
                return None
            return {
                "uid": row["uid"],
                "overallMastery": row["overall_mastery"],
                "topicsTracked": row["topics_tracked"],
                "strengths": _loads(row["strengths_json"], []),
                "gaps": _loads(row["gaps_json"], []),
                "confidenceCalibration": _loads(row["confidence_calibration_json"], {}),
                "modelVersion": row["model_version"],
                "updatedAt": row["updated_at"],
            }

    def upsert_student_twin(self, twin: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO student_twins (
                    uid, overall_mastery, topics_tracked, strengths_json, gaps_json,
                    confidence_calibration_json, model_version, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid) DO UPDATE SET
                    overall_mastery = excluded.overall_mastery,
                    topics_tracked = excluded.topics_tracked,
                    strengths_json = excluded.strengths_json,
                    gaps_json = excluded.gaps_json,
                    confidence_calibration_json = excluded.confidence_calibration_json,
                    model_version = excluded.model_version,
                    updated_at = excluded.updated_at
                """,
                (
                    twin["uid"],
                    twin["overallMastery"],
                    twin["topicsTracked"],
                    _dumps(twin.get("strengths", [])),
                    _dumps(twin.get("gaps", [])),
                    _dumps(twin.get("confidenceCalibration", {})),
                    twin.get("modelVersion", "bkt-v1"),
                    twin["updatedAt"],
                ),
            )
            self._conn.commit()
            return self.get_student_twin(twin["uid"]) or twin

    def _row_to_mastery(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "recordId": row["record_id"],
            "uid": row["uid"],
            "topicId": row["topic_id"],
            "courseId": row["course_id"],
            "masteryProbability": row["mastery_probability"],
            "evidenceCount": row["evidence_count"],
            "correctCount": row["correct_count"],
            "avgResponseTimeMs": row["avg_response_time_ms"],
            "confidenceStatus": row["confidence_status"],
            "suggestedDifficulty": row["suggested_difficulty"],
            "modelVersion": row["model_version"],
            "lastEvidenceAt": row["last_evidence_at"],
            "updatedAt": row["updated_at"],
        }

    def list_mastery_records(self, uid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM mastery_records WHERE uid = ? ORDER BY mastery_probability ASC",
                (uid,),
            ).fetchall()
            return [self._row_to_mastery(r) for r in rows]

    def get_mastery_record(self, uid: str, topic_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM mastery_records WHERE uid = ? AND topic_id = ?",
                (uid, topic_id),
            ).fetchone()
            return self._row_to_mastery(row) if row else None

    def upsert_mastery_record(self, record: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO mastery_records (
                    record_id, uid, topic_id, course_id, mastery_probability,
                    evidence_count, correct_count, avg_response_time_ms,
                    confidence_status, suggested_difficulty, model_version,
                    last_evidence_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid, topic_id) DO UPDATE SET
                    mastery_probability = excluded.mastery_probability,
                    evidence_count = excluded.evidence_count,
                    correct_count = excluded.correct_count,
                    avg_response_time_ms = excluded.avg_response_time_ms,
                    confidence_status = excluded.confidence_status,
                    suggested_difficulty = excluded.suggested_difficulty,
                    model_version = excluded.model_version,
                    last_evidence_at = excluded.last_evidence_at,
                    updated_at = excluded.updated_at
                """,
                (
                    record["recordId"],
                    record["uid"],
                    record["topicId"],
                    record["courseId"],
                    record["masteryProbability"],
                    record["evidenceCount"],
                    record["correctCount"],
                    record.get("avgResponseTimeMs"),
                    record.get("confidenceStatus", "insufficient_data"),
                    record.get("suggestedDifficulty", "beginner"),
                    record.get("modelVersion", "bkt-v1"),
                    record["lastEvidenceAt"],
                    record["updatedAt"],
                ),
            )
            self._conn.commit()
            return self.get_mastery_record(record["uid"], record["topicId"]) or record

    # --- Revision Schedules & Study Plans ---
    def _row_to_revision(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "scheduleId": row["schedule_id"],
            "uid": row["uid"],
            "itemId": row["item_id"],
            "lessonId": row["lesson_id"],
            "topicId": row["topic_id"],
            "courseId": row["course_id"],
            "question": row["question"],
            "answer": row["answer"],
            "difficulty": row["difficulty"],
            "repetitionCount": row["repetition_count"],
            "intervalDays": row["interval_days"],
            "easeFactor": row["ease_factor"],
            "lastRating": row["last_rating"],
            "lastReviewedAt": row["last_reviewed_at"],
            "dueAt": row["due_at"],
            "reviewHistory": _loads(row["review_history_json"], []),
        }

    def list_revision_schedules(self, uid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM revision_schedules WHERE uid = ? ORDER BY due_at ASC",
                (uid,),
            ).fetchall()
            return [self._row_to_revision(r) for r in rows]

    def get_revision_schedule(self, uid: str, item_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM revision_schedules WHERE uid = ? AND item_id = ?",
                (uid, item_id),
            ).fetchone()
            return self._row_to_revision(row) if row else None

    def upsert_revision_schedule(self, schedule: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO revision_schedules (
                    schedule_id, uid, item_id, lesson_id, topic_id, course_id,
                    question, answer, difficulty, repetition_count, interval_days,
                    ease_factor, last_rating, last_reviewed_at, due_at, review_history_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(uid, item_id) DO UPDATE SET
                    repetition_count = excluded.repetition_count,
                    interval_days = excluded.interval_days,
                    ease_factor = excluded.ease_factor,
                    last_rating = excluded.last_rating,
                    last_reviewed_at = excluded.last_reviewed_at,
                    due_at = excluded.due_at,
                    review_history_json = excluded.review_history_json
                """,
                (
                    schedule["scheduleId"],
                    schedule["uid"],
                    schedule["itemId"],
                    schedule.get("lessonId"),
                    schedule["topicId"],
                    schedule["courseId"],
                    schedule["question"],
                    schedule["answer"],
                    schedule.get("difficulty", "Beginner"),
                    schedule.get("repetitionCount", 0),
                    schedule.get("intervalDays", 0),
                    schedule.get("easeFactor", 2.5),
                    schedule.get("lastRating"),
                    schedule.get("lastReviewedAt"),
                    schedule["dueAt"],
                    _dumps(schedule.get("reviewHistory", [])),
                ),
            )
            self._conn.commit()
            return self.get_revision_schedule(schedule["uid"], schedule["itemId"]) or schedule

    def _row_to_plan(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "planId": row["plan_id"],
            "uid": row["uid"],
            "title": row["title"],
            "examDate": row["exam_date"],
            "dailyMinutes": row["daily_minutes"],
            "subjects": _loads(row["subjects_json"], []),
            "tasks": _loads(row["tasks_json"], []),
            "createdAt": row["created_at"],
            "updatedAt": row["updated_at"],
        }

    def list_study_plans(self, uid: str) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM study_plans WHERE uid = ? ORDER BY created_at DESC",
                (uid,),
            ).fetchall()
            return [self._row_to_plan(r) for r in rows]

    def get_study_plan(self, plan_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM study_plans WHERE plan_id = ?", (plan_id,)
            ).fetchone()
            return self._row_to_plan(row) if row else None

    def upsert_study_plan(self, plan: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO study_plans (
                    plan_id, uid, title, exam_date, daily_minutes,
                    subjects_json, tasks_json, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(plan_id) DO UPDATE SET
                    title = excluded.title,
                    exam_date = excluded.exam_date,
                    daily_minutes = excluded.daily_minutes,
                    subjects_json = excluded.subjects_json,
                    tasks_json = excluded.tasks_json,
                    updated_at = excluded.updated_at
                """,
                (
                    plan["planId"],
                    plan["uid"],
                    plan["title"],
                    plan["examDate"],
                    plan["dailyMinutes"],
                    _dumps(plan.get("subjects", [])),
                    _dumps(plan.get("tasks", [])),
                    plan["createdAt"],
                    plan["updatedAt"],
                ),
            )
            self._conn.commit()
            return self.get_study_plan(plan["planId"]) or plan

    # --- Documents, Chunks, AI Generations ---
    def _row_to_doc(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "documentId": row["document_id"],
            "uid": row["uid"],
            "courseId": row["course_id"],
            "topicId": row["topic_id"],
            "filename": row["filename"],
            "mimeType": row["mime_type"],
            "sizeBytes": row["size_bytes"],
            "visibility": row["visibility"],
            "status": row["status"],
            "pageCount": row["page_count"],
            "chunkCount": row["chunk_count"],
            "storagePath": row["storage_path"],
            "errorMessage": row["error_message"],
            "createdAt": row["created_at"],
        }

    def list_documents(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if uid:
            clauses.append("uid = ?")
            params.append(uid)
        if course_id:
            clauses.append("course_id = ?")
            params.append(course_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM documents {where} ORDER BY created_at DESC", params
            ).fetchall()
            return [self._row_to_doc(r) for r in rows]

    def get_document(self, document_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM documents WHERE document_id = ?", (document_id,)
            ).fetchone()
            return self._row_to_doc(row) if row else None

    def upsert_document(self, doc: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO documents (
                    document_id, uid, course_id, topic_id, filename, mime_type,
                    size_bytes, visibility, status, page_count, chunk_count,
                    storage_path, error_message, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(document_id) DO UPDATE SET
                    status = excluded.status,
                    page_count = excluded.page_count,
                    chunk_count = excluded.chunk_count,
                    error_message = excluded.error_message
                """,
                (
                    doc["documentId"],
                    doc["uid"],
                    doc["courseId"],
                    doc.get("topicId"),
                    doc["filename"],
                    doc["mimeType"],
                    doc["sizeBytes"],
                    doc.get("visibility", "private"),
                    doc.get("status", "processed"),
                    doc.get("pageCount", 1),
                    doc.get("chunkCount", 0),
                    doc.get("storagePath"),
                    doc.get("errorMessage"),
                    doc["createdAt"],
                ),
            )
            self._conn.commit()
            return self.get_document(doc["documentId"]) or doc

    def delete_document(self, document_id: str) -> bool:
        with self._lock:
            self._conn.execute(
                "DELETE FROM document_chunks WHERE document_id = ?", (document_id,)
            )
            cur = self._conn.execute(
                "DELETE FROM documents WHERE document_id = ?", (document_id,)
            )
            self._conn.commit()
            return cur.rowcount > 0

    def list_document_chunks(
        self, document_id: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if document_id:
            clauses.append("document_id = ?")
            params.append(document_id)
        if course_id:
            clauses.append("course_id = ?")
            params.append(course_id)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM document_chunks {where} ORDER BY chunk_index ASC",
                params,
            ).fetchall()
            return [
                {
                    "chunkId": r["chunk_id"],
                    "documentId": r["document_id"],
                    "uid": r["uid"],
                    "courseId": r["course_id"],
                    "topicId": r["topic_id"],
                    "visibility": r["visibility"],
                    "chunkIndex": r["chunk_index"],
                    "pageOrSlide": r["page_or_slide"],
                    "text": r["text_content"],
                    "tokens": _loads(r["tokens_json"], {}),
                }
                for r in rows
            ]

    def upsert_document_chunk(self, chunk: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO document_chunks (
                    chunk_id, document_id, uid, course_id, topic_id, visibility,
                    chunk_index, page_or_slide, text_content, tokens_json
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(chunk_id) DO UPDATE SET
                    text_content = excluded.text_content,
                    tokens_json = excluded.tokens_json
                """,
                (
                    chunk["chunkId"],
                    chunk["documentId"],
                    chunk["uid"],
                    chunk["courseId"],
                    chunk.get("topicId"),
                    chunk.get("visibility", "private"),
                    chunk["chunkIndex"],
                    chunk["pageOrSlide"],
                    chunk["text"],
                    _dumps(chunk.get("tokens", {})),
                ),
            )
            self._conn.commit()
            return chunk

    def _row_to_generation(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "generationId": row["generation_id"],
            "uid": row["uid"],
            "courseId": row["course_id"],
            "topicId": row["topic_id"],
            "documentId": row["document_id"],
            "generationType": row["generation_type"],
            "status": row["status"],
            "modelName": row["model_name"],
            "promptVersion": row["prompt_version"],
            "sourceChunkIds": _loads(row["source_chunk_ids_json"], []),
            "payload": _loads(row["payload_json"], {}),
            "reviewedBy": row["reviewed_by"],
            "reviewedAt": row["reviewed_at"],
            "createdAt": row["created_at"],
        }

    def list_ai_generations(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        clauses = []
        params: list[Any] = []
        if course_id:
            clauses.append("course_id = ?")
            params.append(course_id)
        if status:
            clauses.append("status = ?")
            params.append(status)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with self._lock:
            rows = self._conn.execute(
                f"SELECT * FROM ai_generations {where} ORDER BY created_at DESC",
                params,
            ).fetchall()
            return [self._row_to_generation(r) for r in rows]

    def get_ai_generation(self, generation_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM ai_generations WHERE generation_id = ?", (generation_id,)
            ).fetchone()
            return self._row_to_generation(row) if row else None

    def upsert_ai_generation(self, gen: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO ai_generations (
                    generation_id, uid, course_id, topic_id, document_id,
                    generation_type, status, model_name, prompt_version,
                    source_chunk_ids_json, payload_json, reviewed_by, reviewed_at, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(generation_id) DO UPDATE SET
                    status = excluded.status,
                    reviewed_by = excluded.reviewed_by,
                    reviewed_at = excluded.reviewed_at
                """,
                (
                    gen["generationId"],
                    gen["uid"],
                    gen["courseId"],
                    gen.get("topicId"),
                    gen.get("documentId"),
                    gen["generationType"],
                    gen.get("status", "draft"),
                    gen["modelName"],
                    gen["promptVersion"],
                    _dumps(gen.get("sourceChunkIds", [])),
                    _dumps(gen.get("payload", {})),
                    gen.get("reviewedBy"),
                    gen.get("reviewedAt"),
                    gen["createdAt"],
                ),
            )
            self._conn.commit()
            return self.get_ai_generation(gen["generationId"]) or gen

    # --- Recommendation & Audit Logs ---
    def insert_recommendation_log(self, log: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO recommendation_logs (
                    rec_id, uid, activity_id, activity_type, topic_id,
                    title, reason, signals_json, model_version, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    log["recId"],
                    log["uid"],
                    log["activityId"],
                    log["type"],
                    log["topicId"],
                    log["title"],
                    log["reason"],
                    _dumps(log["signals"]),
                    log["modelVersion"],
                    log["createdAt"],
                ),
            )
            self._conn.commit()
            return log

    # --- Batches / Student Groups ---
    def _row_to_batch(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "batchId": row["batch_id"],
            "courseId": row["course_id"],
            "teacherUid": row["teacher_uid"],
            "name": row["name"],
            "inviteCode": row["invite_code"],
            "memberUids": _loads(row["member_uids_json"], []),
            "createdAt": row["created_at"],
        }

    def list_batches(
        self, teacher_uid: str | None = None, member_uid: str | None = None
    ) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM batches ORDER BY created_at DESC").fetchall()
            items = [self._row_to_batch(r) for r in rows]
            if teacher_uid:
                items = [b for b in items if b["teacherUid"] == teacher_uid]
            if member_uid:
                items = [b for b in items if member_uid in b.get("memberUids", [])]
            return items

    def get_batch(self, batch_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM batches WHERE batch_id = ?", (batch_id,)
            ).fetchone()
            return self._row_to_batch(row) if row else None

    def get_batch_by_invite_code(self, invite_code: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM batches WHERE UPPER(invite_code) = UPPER(?)",
                (invite_code.strip(),),
            ).fetchone()
            return self._row_to_batch(row) if row else None

    def upsert_batch(self, batch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO batches (batch_id, course_id, teacher_uid, name, invite_code, member_uids_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(batch_id) DO UPDATE SET
                    course_id = excluded.course_id,
                    name = excluded.name,
                    invite_code = excluded.invite_code,
                    member_uids_json = excluded.member_uids_json
                """,
                (
                    batch["batchId"],
                    batch["courseId"],
                    batch["teacherUid"],
                    batch["name"],
                    batch["inviteCode"],
                    _dumps(batch.get("memberUids", [])),
                    batch["createdAt"],
                ),
            )
            self._conn.commit()
            return self.get_batch(batch["batchId"]) or batch

    def list_recommendation_logs(self, uid: str, limit: int = 50) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM recommendation_logs WHERE uid = ? ORDER BY created_at DESC LIMIT ?",
                (uid, limit),
            ).fetchall()
            return [
                {
                    "recId": r["rec_id"],
                    "uid": r["uid"],
                    "activityId": r["activity_id"],
                    "type": r["activity_type"],
                    "topicId": r["topic_id"],
                    "title": r["title"],
                    "reason": r["reason"],
                    "signals": _loads(r["signals_json"], {}),
                    "modelVersion": r["model_version"],
                    "createdAt": r["created_at"],
                }
                for r in rows
            ]

    def insert_audit_log(self, log: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO audit_logs (
                    audit_id, actor_uid, actor_role, action, target_type,
                    target_id, details_json, created_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    log["auditId"],
                    log["actorUid"],
                    log["actorRole"],
                    log["action"],
                    log["targetType"],
                    log["targetId"],
                    _dumps(log.get("details", {})),
                    log["createdAt"],
                ),
            )
            self._conn.commit()
            return log

    # --- Batches / Student Groups ---
    def _row_to_batch(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "batchId": row["batch_id"],
            "courseId": row["course_id"],
            "teacherUid": row["teacher_uid"],
            "name": row["name"],
            "inviteCode": row["invite_code"],
            "memberUids": _loads(row["member_uids_json"], []),
            "createdAt": row["created_at"],
        }

    def list_batches(
        self, teacher_uid: str | None = None, member_uid: str | None = None
    ) -> list[dict[str, Any]]:
        with self._lock:
            rows = self._conn.execute("SELECT * FROM batches ORDER BY created_at DESC").fetchall()
            items = [self._row_to_batch(r) for r in rows]
            if teacher_uid:
                items = [b for b in items if b["teacherUid"] == teacher_uid]
            if member_uid:
                items = [b for b in items if member_uid in b.get("memberUids", [])]
            return items

    def get_batch(self, batch_id: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM batches WHERE batch_id = ?", (batch_id,)
            ).fetchone()
            return self._row_to_batch(row) if row else None

    def get_batch_by_invite_code(self, invite_code: str) -> dict[str, Any] | None:
        with self._lock:
            row = self._conn.execute(
                "SELECT * FROM batches WHERE UPPER(invite_code) = UPPER(?)",
                (invite_code.strip(),),
            ).fetchone()
            return self._row_to_batch(row) if row else None

    def upsert_batch(self, batch: dict[str, Any]) -> dict[str, Any]:
        with self._lock:
            self._conn.execute(
                """
                INSERT INTO batches (batch_id, course_id, teacher_uid, name, invite_code, member_uids_json, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(batch_id) DO UPDATE SET
                    course_id = excluded.course_id,
                    name = excluded.name,
                    invite_code = excluded.invite_code,
                    member_uids_json = excluded.member_uids_json
                """,
                (
                    batch["batchId"],
                    batch["courseId"],
                    batch["teacherUid"],
                    batch["name"],
                    batch["inviteCode"],
                    _dumps(batch.get("memberUids", [])),
                    batch["createdAt"],
                ),
            )
            self._conn.commit()
            return self.get_batch(batch["batchId"]) or batch

    # --- Data Export & Deletion (FR-21) ---
    def export_user_data(self, uid: str) -> dict[str, Any]:
        return {
            "profile": self.get_user(uid),
            "enrollments": self.list_enrollments_for_user(uid),
            "studentTwin": self.get_student_twin(uid),
            "masteryRecords": self.list_mastery_records(uid),
            "learningEvents": self.list_learning_events(uid=uid, limit=1000),
            "assessmentAttempts": self.list_assessment_attempts(uid=uid),
            "revisionSchedules": self.list_revision_schedules(uid),
            "studyPlans": self.list_study_plans(uid),
            "documents": self.list_documents(uid=uid),
            "recommendationLogs": self.list_recommendation_logs(uid=uid, limit=200),
        }

    def delete_user_data(self, uid: str) -> dict[str, int]:
        tables = [
            "recommendation_logs",
            "ai_generations",
            "document_chunks",
            "documents",
            "study_plans",
            "revision_schedules",
            "mastery_records",
            "student_twins",
            "assessment_attempts",
            "learning_events",
            "enrollments",
            "users",
        ]
        counts: dict[str, int] = {}
        with self._lock:
            for tbl in tables:
                cur = self._conn.execute(f"DELETE FROM {tbl} WHERE uid = ?", (uid,))
                counts[tbl] = cur.rowcount
            self._conn.commit()
        return counts
