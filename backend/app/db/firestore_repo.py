"""Firebase Firestore implementation of DatabaseRepository (Section 7.2 collections)."""

from __future__ import annotations

from typing import Any

from app.db.base import DatabaseRepository


class FirestoreRepository(DatabaseRepository):
    """Maps all 15+ LEARNMIND AI collections onto Cloud Firestore / Emulator."""

    def __init__(self, project_id: str):
        self.project_id = project_id
        self._db = None

    def initialize(self) -> None:
        from firebase_admin import firestore
        from app.core.firebase_init import ensure_firebase_app

        ensure_firebase_app(self.project_id)
        self._db = firestore.client()

    @property
    def db(self):
        if self._db is None:
            self.initialize()
        return self._db

    def _get_doc(self, col: str, doc_id: str) -> dict[str, Any] | None:
        snap = self.db.collection(col).document(doc_id).get(timeout=6.0)
        return snap.to_dict() if snap.exists else None

    def _set_doc(self, col: str, doc_id: str, data: dict[str, Any]) -> dict[str, Any]:
        self.db.collection(col).document(doc_id).set(data, merge=True, timeout=6.0)
        return data

    # Users
    def get_user(self, uid: str) -> dict[str, Any] | None:
        return self._get_doc("users", uid)

    def upsert_user(self, user: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("users", user["uid"], user)

    def list_users(self) -> list[dict[str, Any]]:
        return [d.to_dict() for d in self.db.collection("users").stream()]

    # Courses & Enrollments
    def list_courses(self) -> list[dict[str, Any]]:
        return [d.to_dict() for d in self.db.collection("courses").stream()]

    def get_course(self, course_id: str) -> dict[str, Any] | None:
        return self._get_doc("courses", course_id)

    def upsert_course(self, course: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("courses", course["courseId"], course)

    def list_enrollments_for_user(self, uid: str) -> list[dict[str, Any]]:
        docs = self.db.collection("enrollments").where("uid", "==", uid).stream()
        return [d.to_dict() for d in docs]

    def list_enrollments_for_course(self, course_id: str) -> list[dict[str, Any]]:
        docs = self.db.collection("enrollments").where("courseId", "==", course_id).stream()
        return [d.to_dict() for d in docs]

    def upsert_enrollment(self, enrollment: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("enrollments", enrollment["enrollmentId"], enrollment)

    # Topics & Edges
    def list_topics(self, course_id: str | None = None) -> list[dict[str, Any]]:
        ref = self.db.collection("topics")
        if course_id:
            ref = ref.where("courseId", "==", course_id)
        return sorted([d.to_dict() for d in ref.stream()], key=lambda x: x.get("order", 0))

    def get_topic(self, topic_id: str) -> dict[str, Any] | None:
        return self._get_doc("topics", topic_id)

    def upsert_topic(self, topic: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("topics", topic["topicId"], topic)

    def list_topic_edges(self, course_id: str | None = None) -> list[dict[str, Any]]:
        ref = self.db.collection("topicEdges")
        if course_id:
            ref = ref.where("courseId", "==", course_id)
        return [d.to_dict() for d in ref.stream()]

    def upsert_topic_edge(self, edge: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("topicEdges", edge["edgeId"], edge)

    # Lessons & Questions
    def list_lessons(self, course_id: str | None = None) -> list[dict[str, Any]]:
        ref = self.db.collection("lessons")
        if course_id:
            ref = ref.where("courseId", "==", course_id)
        return sorted([d.to_dict() for d in ref.stream()], key=lambda x: x.get("order", 0))

    def get_lesson(self, lesson_id: str) -> dict[str, Any] | None:
        return self._get_doc("lessons", lesson_id)

    def upsert_lesson(self, lesson: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("lessons", lesson["lessonId"], lesson)

    def list_questions(
        self,
        course_id: str | None = None,
        topic_id: str | None = None,
        lesson_id: str | None = None,
        include_drafts: bool = False,
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("questions")
        if course_id:
            ref = ref.where("courseId", "==", course_id)
        items = [d.to_dict() for d in ref.stream()]
        if topic_id:
            items = [q for q in items if q.get("topicId") == topic_id]
        if lesson_id:
            items = [q for q in items if q.get("lessonId") == lesson_id]
        if not include_drafts:
            items = [q for q in items if q.get("status", "approved") == "approved"]
        return items

    def get_question(self, question_id: str) -> dict[str, Any] | None:
        return self._get_doc("questions", question_id)

    def upsert_question(self, question: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("questions", question["questionId"], question)

    # Learning Events & Assessments
    def get_learning_event_by_idempotency(
        self, uid: str, idempotency_key: str
    ) -> dict[str, Any] | None:
        docs = (
            self.db.collection("learningEvents")
            .where("uid", "==", uid)
            .where("idempotencyKey", "==", idempotency_key)
            .limit(1)
            .stream()
        )
        for d in docs:
            return d.to_dict()
        return None

    def insert_learning_event(self, event: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("learningEvents", event["eventId"], event)

    def list_learning_events(
        self, uid: str | None = None, topic_id: str | None = None, limit: int = 200
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("learningEvents")
        if uid:
            ref = ref.where("uid", "==", uid)
        items = [d.to_dict() for d in ref.stream()]
        if topic_id:
            items = [e for e in items if e.get("topicId") == topic_id]
        items.sort(key=lambda x: x.get("occurredAt", ""), reverse=True)
        return items[:limit]

    def insert_assessment_attempt(self, attempt: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("assessmentAttempts", attempt["attemptId"], attempt)

    def list_assessment_attempts(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("assessmentAttempts")
        if uid:
            ref = ref.where("uid", "==", uid)
        items = [d.to_dict() for d in ref.stream()]
        if course_id:
            items = [a for a in items if a.get("courseId") == course_id]
        items.sort(key=lambda x: x.get("submittedAt", ""), reverse=True)
        return items

    # Digital Twin & Mastery
    def get_student_twin(self, uid: str) -> dict[str, Any] | None:
        return self._get_doc("studentTwins", uid)

    def upsert_student_twin(self, twin: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("studentTwins", twin["uid"], twin)

    def list_mastery_records(self, uid: str) -> list[dict[str, Any]]:
        docs = self.db.collection("masteryRecords").where("uid", "==", uid).stream()
        return sorted(
            [d.to_dict() for d in docs],
            key=lambda x: x.get("masteryProbability", 0.0),
        )

    def get_mastery_record(self, uid: str, topic_id: str) -> dict[str, Any] | None:
        return self._get_doc("masteryRecords", f"{uid}__{topic_id}")

    def upsert_mastery_record(self, record: dict[str, Any]) -> dict[str, Any]:
        doc_id = f"{record['uid']}__{record['topicId']}"
        return self._set_doc("masteryRecords", doc_id, record)

    # Revision Schedules & Study Plans
    def list_revision_schedules(self, uid: str) -> list[dict[str, Any]]:
        docs = self.db.collection("revisionSchedules").where("uid", "==", uid).stream()
        return sorted([d.to_dict() for d in docs], key=lambda x: x.get("dueAt", ""))

    def get_revision_schedule(self, uid: str, item_id: str) -> dict[str, Any] | None:
        return self._get_doc("revisionSchedules", f"{uid}__{item_id}")

    def upsert_revision_schedule(self, schedule: dict[str, Any]) -> dict[str, Any]:
        doc_id = f"{schedule['uid']}__{schedule['itemId']}"
        return self._set_doc("revisionSchedules", doc_id, schedule)

    def list_study_plans(self, uid: str) -> list[dict[str, Any]]:
        docs = self.db.collection("studyPlans").where("uid", "==", uid).stream()
        return sorted(
            [d.to_dict() for d in docs],
            key=lambda x: x.get("createdAt", ""),
            reverse=True,
        )

    def get_study_plan(self, plan_id: str) -> dict[str, Any] | None:
        return self._get_doc("studyPlans", plan_id)

    def upsert_study_plan(self, plan: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("studyPlans", plan["planId"], plan)

    # Documents, Chunks, AI Generations
    def list_documents(
        self, uid: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("documents")
        if uid:
            ref = ref.where("uid", "==", uid)
        items = [d.to_dict() for d in ref.stream()]
        if course_id:
            items = [d for d in items if d.get("courseId") == course_id]
        return sorted(items, key=lambda x: x.get("createdAt", ""), reverse=True)

    def get_document(self, document_id: str) -> dict[str, Any] | None:
        return self._get_doc("documents", document_id)

    def upsert_document(self, doc: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("documents", doc["documentId"], doc)

    def delete_document(self, document_id: str) -> bool:
        chunks = self.db.collection("documentChunks").where("documentId", "==", document_id).stream()
        for ch in chunks:
            ch.reference.delete()
        doc_ref = self.db.collection("documents").document(document_id)
        exists = doc_ref.get().exists
        doc_ref.delete()
        return bool(exists)

    def list_document_chunks(
        self, document_id: str | None = None, course_id: str | None = None
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("documentChunks")
        if document_id:
            ref = ref.where("documentId", "==", document_id)
        elif course_id:
            ref = ref.where("courseId", "==", course_id)
        return sorted(
            [d.to_dict() for d in ref.stream()],
            key=lambda x: x.get("chunkIndex", 0),
        )

    def upsert_document_chunk(self, chunk: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("documentChunks", chunk["chunkId"], chunk)

    def list_ai_generations(
        self, course_id: str | None = None, status: str | None = None
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("aiGenerations")
        if course_id:
            ref = ref.where("courseId", "==", course_id)
        items = [d.to_dict() for d in ref.stream()]
        if status:
            items = [g for g in items if g.get("status") == status]
        return sorted(items, key=lambda x: x.get("createdAt", ""), reverse=True)

    def get_ai_generation(self, generation_id: str) -> dict[str, Any] | None:
        return self._get_doc("aiGenerations", generation_id)

    def upsert_ai_generation(self, gen: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("aiGenerations", gen["generationId"], gen)

    def insert_recommendation_log(self, log: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("recommendationLogs", log["recId"], log)

    def list_recommendation_logs(self, uid: str, limit: int = 50) -> list[dict[str, Any]]:
        docs = self.db.collection("recommendationLogs").where("uid", "==", uid).stream()
        items = sorted(
            [d.to_dict() for d in docs],
            key=lambda x: x.get("createdAt", ""),
            reverse=True,
        )
        return items[:limit]

    def insert_audit_log(self, log: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("auditLogs", log["auditId"], log)

    # Batches / Student Groups
    def list_batches(
        self, teacher_uid: str | None = None, member_uid: str | None = None
    ) -> list[dict[str, Any]]:
        ref = self.db.collection("batches")
        if teacher_uid:
            ref = ref.where("teacherUid", "==", teacher_uid)
        items = [d.to_dict() for d in ref.stream()]
        if member_uid:
            items = [b for b in items if member_uid in b.get("memberUids", [])]
        return sorted(items, key=lambda x: x.get("createdAt", ""), reverse=True)

    def get_batch(self, batch_id: str) -> dict[str, Any] | None:
        return self._get_doc("batches", batch_id)

    def get_batch_by_invite_code(self, invite_code: str) -> dict[str, Any] | None:
        code = invite_code.strip().upper()
        docs = self.db.collection("batches").where("inviteCode", "==", code).limit(1).stream()
        for d in docs:
            return d.to_dict()
        return None

    def upsert_batch(self, batch: dict[str, Any]) -> dict[str, Any]:
        return self._set_doc("batches", batch["batchId"], batch)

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
        counts: dict[str, int] = {}
        for col in [
            "recommendationLogs",
            "aiGenerations",
            "documentChunks",
            "documents",
            "studyPlans",
            "revisionSchedules",
            "masteryRecords",
            "assessmentAttempts",
            "learningEvents",
            "enrollments",
        ]:
            docs = list(self.db.collection(col).where("uid", "==", uid).stream())
            for d in docs:
                d.reference.delete()
            counts[col] = len(docs)
        for direct_col in ["studentTwins", "users"]:
            ref = self.db.collection(direct_col).document(uid)
            if ref.get().exists:
                ref.delete()
                counts[direct_col] = 1
            else:
                counts[direct_col] = 0
        return counts
