"""Resilient Firestore repository wrapper with read caching & SQLite quota fallback."""

from __future__ import annotations

import copy
import threading
import time
from typing import Any

from app.db.base import DatabaseRepository
from app.db.seed import seed_database


_CACHED_LIST_METHODS = {
    "list_users",
    "list_courses",
    "list_topics",
    "list_topic_edges",
    "list_lessons",
    "list_questions",
    "list_documents",
    "list_document_chunks",
    "list_batches",
}


def _is_quota_or_transient_error(exc: Exception) -> bool:
    name = type(exc).__name__.lower()
    msg = str(exc).lower()
    return (
        "resourceexhausted" in name
        or "serviceunavailable" in name
        or "deadlineexceeded" in name
        or "retryerror" in name
        or "permissiondenied" in name
        or "quota exceeded" in msg
        or "429" in msg
    )


class ResilientRepository(DatabaseRepository):
    """Wraps Firestore with short-TTL read caching and automatic SQLite fallback on quota errors."""

    def __init__(
        self,
        primary: DatabaseRepository,
        fallback: DatabaseRepository,
        seed_path: str,
        cache_ttl_seconds: float = 45.0,
        cooldown_seconds: float = 300.0,
    ):
        self.primary = primary
        self.fallback = fallback
        self.seed_path = seed_path
        self.cache_ttl_seconds = cache_ttl_seconds
        self.cooldown_seconds = cooldown_seconds
        self._lock = threading.Lock()
        self._cache: dict[tuple[Any, ...], tuple[float, Any]] = {}
        self._cooldown_until: float = 0.0
        self._fallback_ready = False

    def _ensure_fallback(self) -> None:
        with self._lock:
            if self._fallback_ready:
                return
            self.fallback.initialize()
            seed_database(self.fallback, self.seed_path)
            self._fallback_ready = True

    def initialize(self) -> None:
        self._ensure_fallback()
        try:
            self.primary.initialize()
            if not self.list_courses():
                seed_database(self.primary, self.seed_path)
                self._invalidate_cache()
        except Exception as exc:
            if _is_quota_or_transient_error(exc):
                self._cooldown_until = time.monotonic() + self.cooldown_seconds
            else:
                raise

    def _invalidate_cache(self) -> None:
        with self._lock:
            self._cache.clear()

    def _call(self, method_name: str, *args: Any, **kwargs: Any) -> Any:
        is_write = method_name.startswith(("upsert_", "insert_", "delete_"))
        is_cached_read = method_name in _CACHED_LIST_METHODS

        if time.monotonic() < self._cooldown_until:
            self._ensure_fallback()
            return getattr(self.fallback, method_name)(*args, **kwargs)

        if is_cached_read:
            cache_key = (method_name, args, tuple(sorted(kwargs.items())))
            now = time.monotonic()
            with self._lock:
                hit = self._cache.get(cache_key)
                if hit and hit[0] > now:
                    return copy.deepcopy(hit[1])

        try:
            result = getattr(self.primary, method_name)(*args, **kwargs)
            if is_write:
                self._invalidate_cache()
                try:
                    self._ensure_fallback()
                    getattr(self.fallback, method_name)(*args, **kwargs)
                except Exception:
                    pass
            elif is_cached_read:
                cache_key = (method_name, args, tuple(sorted(kwargs.items())))
                with self._lock:
                    self._cache[cache_key] = (
                        time.monotonic() + self.cache_ttl_seconds,
                        copy.deepcopy(result),
                    )
            return result
        except Exception as exc:
            if _is_quota_or_transient_error(exc):
                self._cooldown_until = time.monotonic() + self.cooldown_seconds
                self._invalidate_cache()
                self._ensure_fallback()
                return getattr(self.fallback, method_name)(*args, **kwargs)
            raise

    # Users
    def get_user(self, uid: str) -> dict[str, Any] | None:
        return self._call("get_user", uid)

    def upsert_user(self, user: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_user", user)

    def list_users(self) -> list[dict[str, Any]]:
        return self._call("list_users")

    # Courses, Enrollments, Topics, Edges, Lessons, Questions
    def list_courses(self) -> list[dict[str, Any]]:
        return self._call("list_courses")

    def get_course(self, course_id: str) -> dict[str, Any] | None:
        return self._call("get_course", course_id)

    def upsert_course(self, course: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_course", course)

    def list_enrollments_for_user(self, uid: str) -> list[dict[str, Any]]:
        return self._call("list_enrollments_for_user", uid)

    def list_enrollments_for_course(self, course_id: str) -> list[dict[str, Any]]:
        return self._call("list_enrollments_for_course", course_id)

    def upsert_enrollment(self, enrollment: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_enrollment", enrollment)

    def list_topics(self, course_id: str | None = None) -> list[dict[str, Any]]:
        return self._call("list_topics", course_id=course_id)

    def get_topic(self, topic_id: str) -> dict[str, Any] | None:
        return self._call("get_topic", topic_id)

    def upsert_topic(self, topic: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_topic", topic)

    def list_topic_edges(self, course_id: str | None = None) -> list[dict[str, Any]]:
        return self._call("list_topic_edges", course_id=course_id)

    def upsert_topic_edge(self, edge: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_topic_edge", edge)

    def list_lessons(self, course_id: str | None = None) -> list[dict[str, Any]]:
        return self._call("list_lessons", course_id=course_id)

    def get_lesson(self, lesson_id: str) -> dict[str, Any] | None:
        return self._call("get_lesson", lesson_id)

    def upsert_lesson(self, lesson: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_lesson", lesson)

    def list_questions(
        self,
        course_id: str | None = None,
        topic_id: str | None = None,
        lesson_id: str | None = None,
        include_drafts: bool = False,
    ) -> list[dict[str, Any]]:
        return self._call(
            "list_questions",
            course_id=course_id,
            topic_id=topic_id,
            lesson_id=lesson_id,
            include_drafts=include_drafts,
        )

    def get_question(self, question_id: str) -> dict[str, Any] | None:
        return self._call("get_question", question_id)

    def upsert_question(self, question: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_question", question)

    # Learning Events & Assessments
    def get_learning_event_by_idempotency(
        self, uid: str, idempotency_key: str
    ) -> dict[str, Any] | None:
        return self._call("get_learning_event_by_idempotency", uid, idempotency_key)

    def insert_learning_event(self, event: dict[str, Any]) -> dict[str, Any]:
        return self._call("insert_learning_event", event)

    def list_learning_events(
        self, uid: str | None = None, topic_id: str | None = None, limit: int = 200
    ) -> list[dict[str, Any]]:
        return self._call("list_learning_events", uid=uid, topic_id=topic_id, limit=limit)

    def insert_assessment_attempt(self, attempt: dict[str, Any]) -> dict[str, Any]:
        return self._call("insert_assessment_attempt", attempt)

    def list_assessment_attempts(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        return self._call("list_assessment_attempts", uid=uid, course_id=course_id)

    # Digital Twin & Mastery
    def get_student_twin(self, uid: str) -> dict[str, Any] | None:
        return self._call("get_student_twin", uid)

    def upsert_student_twin(self, twin: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_student_twin", twin)

    def list_mastery_records(self, uid: str) -> list[dict[str, Any]]:
        return self._call("list_mastery_records", uid)

    def get_mastery_record(self, uid: str, topic_id: str) -> dict[str, Any] | None:
        return self._call("get_mastery_record", uid, topic_id)

    def upsert_mastery_record(self, record: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_mastery_record", record)

    # Revision Schedules & Study Plans
    def list_revision_schedules(self, uid: str) -> list[dict[str, Any]]:
        return self._call("list_revision_schedules", uid)

    def get_revision_schedule(self, uid: str, item_id: str) -> dict[str, Any] | None:
        return self._call("get_revision_schedule", uid, item_id)

    def upsert_revision_schedule(self, schedule: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_revision_schedule", schedule)

    def list_study_plans(self, uid: str) -> list[dict[str, Any]]:
        return self._call("list_study_plans", uid)

    def get_study_plan(self, plan_id: str) -> dict[str, Any] | None:
        return self._call("get_study_plan", plan_id)

    def upsert_study_plan(self, plan: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_study_plan", plan)

    # Documents, Chunks, AI Generations
    def list_documents(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        return self._call("list_documents", uid=uid, course_id=course_id)

    def get_document(self, document_id: str) -> dict[str, Any] | None:
        return self._call("get_document", document_id)

    def upsert_document(self, doc: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_document", doc)

    def delete_document(self, document_id: str) -> bool:
        return self._call("delete_document", document_id)

    def list_document_chunks(
        self, document_id: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        return self._call("list_document_chunks", document_id=document_id, course_id=course_id)

    def upsert_document_chunk(self, chunk: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_document_chunk", chunk)

    def list_ai_generations(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        return self._call("list_ai_generations", course_id=course_id, status=status)

    def get_ai_generation(self, generation_id: str) -> dict[str, Any] | None:
        return self._call("get_ai_generation", generation_id)

    def upsert_ai_generation(self, gen: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_ai_generation", gen)

    # Recommendation & Audit Logs
    def insert_recommendation_log(self, log: dict[str, Any]) -> dict[str, Any]:
        return self._call("insert_recommendation_log", log)

    def list_recommendation_logs(self, uid: str, limit: int = 50) -> list[dict[str, Any]]:
        return self._call("list_recommendation_logs", uid, limit=limit)

    def insert_audit_log(self, log: dict[str, Any]) -> dict[str, Any]:
        return self._call("insert_audit_log", log)

    # Batches / Student Groups
    def list_batches(
        self, teacher_uid: str | None = None, member_uid: str | None = None
    ) -> list[dict[str, Any]]:
        return self._call("list_batches", teacher_uid=teacher_uid, member_uid=member_uid)

    def get_batch(self, batch_id: str) -> dict[str, Any] | None:
        return self._call("get_batch", batch_id)

    def get_batch_by_invite_code(self, invite_code: str) -> dict[str, Any] | None:
        return self._call("get_batch_by_invite_code", invite_code)

    def upsert_batch(self, batch: dict[str, Any]) -> dict[str, Any]:
        return self._call("upsert_batch", batch)

    # Privacy Export & Deletion
    def export_user_data(self, uid: str) -> dict[str, Any]:
        return self._call("export_user_data", uid)

    def delete_user_data(self, uid: str) -> dict[str, int]:
        return self._call("delete_user_data", uid)
