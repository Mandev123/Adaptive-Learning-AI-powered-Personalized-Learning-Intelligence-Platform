"""Abstract repository contract for database operations (Firestore or SQLite)."""

from __future__ import annotations

from abc import ABC, abstractmethod
from typing import Any


class DatabaseRepository(ABC):
    @abstractmethod
    def initialize(self) -> None: ...

    # Users
    @abstractmethod
    def get_user(self, uid: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_user(self, user: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_users(self) -> list[dict[str, Any]]: ...

    # Courses, Enrollments, Topics, Edges, Lessons, Questions
    @abstractmethod
    def list_courses(self) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_course(self, course_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_course(self, course: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_enrollments_for_user(self, uid: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def list_enrollments_for_course(self, course_id: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def upsert_enrollment(self, enrollment: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_topics(self, course_id: str | None = None) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_topic(self, topic_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_topic(self, topic: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_topic_edges(self, course_id: str | None = None) -> list[dict[str, Any]]: ...

    @abstractmethod
    def upsert_topic_edge(self, edge: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_lessons(self, course_id: str | None = None) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_lesson(self, lesson_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_lesson(self, lesson: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_questions(
        self,
        course_id: str | None = None,
        topic_id: str | None = None,
        lesson_id: str | None = None,
        include_drafts: bool = False,
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_question(self, question_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_question(self, question: dict[str, Any]) -> dict[str, Any]: ...

    # Learning Events & Assessments
    @abstractmethod
    def get_learning_event_by_idempotency(
        self, uid: str, idempotency_key: str
    ) -> dict[str, Any] | None: ...

    @abstractmethod
    def insert_learning_event(self, event: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_learning_events(
        self, uid: str | None = None, topic_id: str | None = None, limit: int = 200
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def insert_assessment_attempt(self, attempt: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_assessment_attempts(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]: ...

    # Digital Twin & Mastery
    @abstractmethod
    def get_student_twin(self, uid: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_student_twin(self, twin: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_mastery_records(self, uid: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_mastery_record(self, uid: str, topic_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_mastery_record(self, record: dict[str, Any]) -> dict[str, Any]: ...

    # Revision Schedules & Study Plans
    @abstractmethod
    def list_revision_schedules(self, uid: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_revision_schedule(self, uid: str, item_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_revision_schedule(self, schedule: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_study_plans(self, uid: str) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_study_plan(self, plan_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_study_plan(self, plan: dict[str, Any]) -> dict[str, Any]: ...

    # Documents, Chunks, AI Generations
    @abstractmethod
    def list_documents(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_document(self, document_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_document(self, doc: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def delete_document(self, document_id: str) -> bool: ...

    @abstractmethod
    def list_document_chunks(
        self, document_id: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def upsert_document_chunk(self, chunk: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_ai_generations(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_ai_generation(self, generation_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_ai_generation(self, gen: dict[str, Any]) -> dict[str, Any]: ...

    # Recommendation & Audit Logs
    @abstractmethod
    def insert_recommendation_log(self, log: dict[str, Any]) -> dict[str, Any]: ...

    @abstractmethod
    def list_recommendation_logs(self, uid: str, limit: int = 50) -> list[dict[str, Any]]: ...

    @abstractmethod
    def insert_audit_log(self, log: dict[str, Any]) -> dict[str, Any]: ...

    # Batches / Student Groups
    @abstractmethod
    def list_batches(
        self, teacher_uid: str | None = None, member_uid: str | None = None
    ) -> list[dict[str, Any]]: ...

    @abstractmethod
    def get_batch(self, batch_id: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def get_batch_by_invite_code(self, invite_code: str) -> dict[str, Any] | None: ...

    @abstractmethod
    def upsert_batch(self, batch: dict[str, Any]) -> dict[str, Any]: ...

    # Privacy Export & Deletion (FR-21)
    @abstractmethod
    def export_user_data(self, uid: str) -> dict[str, Any]: ...

    @abstractmethod
    def delete_user_data(self, uid: str) -> dict[str, int]: ...
