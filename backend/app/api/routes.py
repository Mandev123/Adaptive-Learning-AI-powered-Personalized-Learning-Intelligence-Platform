"""FastAPI /api/v1 routes implementing Section 9 & 11 of LEARNMIND AI documentation."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, Form, Query, UploadFile

from app.core.auth import (
    AuthUser,
    assert_course_access_for_teacher,
    assert_student_course_access,
    get_current_user,
    get_repo,
    issue_dev_token,
    require_teacher_or_admin,
)
from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.db.base import DatabaseRepository
from app.models.schemas import (
    AssessmentSubmitRequest,
    Base64DocumentUploadRequest,
    BranchSimulationRequest,
    ClassTrapCheckRequest,
    DevLoginRequest,
    EmailLoginRequest,
    ExamForecastSimulateRequest,
    FlashcardReviewRequest,
    ForgotPasswordRequest,
    GenerateQuizRequest,
    LearningEventCreate,
    RegisterRequest,
    ReviewGenerationRequest,
    StudyPlanCreateRequest,
    StudyPlanRecalculateRequest,
    SyllabusGapRequest,
    TextDocumentUploadRequest,
    TutorChatRequest,
    UpdatePreferencesRequest,
    VivaEvaluateRequest,
    VivaPromptRequest,
)
from app.services.analytics import build_student_analytics, build_teacher_class_analytics
from app.services.bkt import apply_evidence_to_twin, refresh_student_twin
from app.services.graph import topological_order
from app.services.novel_intelligence import (
    analyze_micro_telemetry,
    check_class_trap_answer,
    detect_syllabus_gaps,
    evaluate_memory_gate,
    evaluate_viva_response,
    forecast_exam_readiness,
    generate_viva_prompt,
    get_anonymized_class_traps,
    trace_root_cause_prerequisites,
)
from app.services.planner import generate_study_plan, recalculate_study_plan
from app.services.rag import (
    answer_with_rag_tutor,
    generate_quiz_draft_from_notes,
    ingest_document,
)
from app.services.rate_limit import SlidingWindowRateLimiter
from app.services.recommender import recommend_next_activities
from app.services.simulator import (
    build_subject_branch_tree,
    list_simulation_subjects,
    run_branch_simulation,
)
from app.services.spaced_repetition import (
    build_memory_decay_dashboard,
    enrich_revision_item,
    record_flashcard_review,
)

router = APIRouter(prefix="/api/v1")
_ai_limiter = SlidingWindowRateLimiter(max_per_minute=30)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _hash_password(password: str, salt: str | None = None) -> str:
    use_salt = salt or secrets.token_hex(8)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), use_salt.encode("utf-8"), 12000).hex()
    return f"{use_salt}${digest}"


def _verify_password(password: str, stored_hash: str | None) -> bool:
    if not stored_hash:
        return password == "learnmind123"
    if "$" not in stored_hash:
        return False
    salt, expected = stored_hash.split("$", 1)
    actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 12000).hex()
    return hmac.compare_digest(actual, expected)


def _public_user(user: dict[str, Any]) -> dict[str, Any]:
    prefs = dict(user.get("preferences", {}))
    prefs.pop("passwordHash", None)
    prefs.pop("resetCode", None)
    return {**user, "preferences": prefs}


# --- Auth & Profile ---
@router.post("/auth/dev-login", tags=["auth"])
def dev_login(
    body: DevLoginRequest,
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    if not settings.allow_dev_auth:
        raise ApiError(403, "DEV_AUTH_DISABLED", "Local dev login is disabled.")
    user = repo.get_user(body.uid)
    if not user:
        raise ApiError(404, "USER_NOT_FOUND", f"Demo user '{body.uid}' not found.")
    token = issue_dev_token(user["uid"], settings)
    return {
        "token": token,
        "tokenType": "Bearer",
        "user": _public_user(user),
        "isLocalDevToken": True,
    }


@router.post("/auth/login", tags=["auth"])
def email_login(
    body: EmailLoginRequest,
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    identifier = body.email.strip().lower()
    matched = next(
        (
            u
            for u in repo.list_users()
            if u.get("email", "").lower() == identifier
            or u.get("displayName", "").lower() == identifier
            or u.get("uid", "").lower() == identifier
        ),
        None,
    )
    if not matched:
        raise ApiError(401, "INVALID_CREDENTIALS", "No account found for that email or username.")

    stored_hash = matched.get("preferences", {}).get("passwordHash")
    if not _verify_password(body.password, stored_hash):
        raise ApiError(401, "INVALID_CREDENTIALS", "Incorrect password. Use Forgot Password if needed.")

    token = issue_dev_token(matched["uid"], settings)
    return {
        "token": token,
        "tokenType": "Bearer",
        "user": _public_user(matched),
    }


@router.post("/auth/register", tags=["auth"])
def register_account(
    body: RegisterRequest,
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    email_norm = body.email.strip().lower()
    if any(u.get("email", "").lower() == email_norm for u in repo.list_users()):
        raise ApiError(409, "EMAIL_EXISTS", "An account with this email already exists.")

    now = _utc_now()
    uid = f"user_{uuid.uuid4().hex[:10]}"
    all_courses = [c["courseId"] for c in repo.list_courses() if c.get("isPublished")]
    assigned = all_courses if body.role == "teacher" else []

    new_user = repo.upsert_user(
        {
            "uid": uid,
            "email": email_norm,
            "displayName": body.displayName.strip(),
            "role": body.role,
            "assignedCourseIds": assigned,
            "preferences": {
                "collectConfidence": True,
                "explanationLevel": "intermediate",
                "dailyGoalMinutes": 45,
                "passwordHash": _hash_password(body.password),
            },
            "consent": {"analytics": True, "researchExport": False, "updatedAt": now},
            "createdAt": now,
            "updatedAt": now,
        }
    )
    for idx, cid in enumerate(all_courses):
        repo.upsert_enrollment(
            {
                "enrollmentId": f"enr_{uid}_{idx}",
                "uid": uid,
                "courseId": cid,
                "roleInCourse": body.role,
                "enrolledAt": now,
            }
        )

    token = issue_dev_token(uid, settings)
    return {
        "token": token,
        "tokenType": "Bearer",
        "user": _public_user(new_user),
    }


@router.post("/auth/forgot-password", tags=["auth"])
def forgot_password(
    body: ForgotPasswordRequest,
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    email_norm = body.email.strip().lower()
    matched = next(
        (
            u
            for u in repo.list_users()
            if u.get("email", "").lower() == email_norm
            or u.get("displayName", "").lower() == email_norm
        ),
        None,
    )
    if not matched:
        raise ApiError(404, "USER_NOT_FOUND", "No account found with that email address.")

    prefs = dict(matched.get("preferences", {}))
    now = _utc_now()

    if body.newPassword is None:
        code = "482910"
        prefs["resetCode"] = code
        matched["preferences"] = prefs
        matched["updatedAt"] = now
        repo.upsert_user(matched)
        return {
            "resetSent": True,
            "email": matched["email"],
            "demoResetCode": code,
            "message": "Verification code issued. Enter code 482910 and your new password.",
        }

    expected_code = prefs.get("resetCode") or "482910"
    if (body.resetCode or "").strip() != expected_code:
        raise ApiError(400, "INVALID_RESET_CODE", "Invalid verification code.")

    prefs["passwordHash"] = _hash_password(body.newPassword)
    prefs.pop("resetCode", None)
    matched["preferences"] = prefs
    matched["updatedAt"] = now
    repo.upsert_user(matched)
    return {
        "reset": True,
        "email": matched["email"],
        "message": "Password updated successfully. You can now sign in.",
    }


@router.get("/me", tags=["profile"])
def get_me(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    profile = repo.get_user(user.uid)
    if not profile:
        raise ApiError(404, "USER_NOT_FOUND", "User profile not found.")
    return _public_user(profile)


@router.patch("/me/preferences", tags=["profile"])
def update_preferences(
    body: UpdatePreferencesRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    profile = repo.get_user(user.uid)
    if not profile:
        raise ApiError(404, "USER_NOT_FOUND", "User profile not found.")
    prefs = dict(profile.get("preferences", {}))
    consent = dict(profile.get("consent", {}))
    now = _utc_now()

    if body.collectConfidence is not None:
        prefs["collectConfidence"] = body.collectConfidence
    if body.explanationLevel is not None:
        prefs["explanationLevel"] = body.explanationLevel
    if body.dailyGoalMinutes is not None:
        prefs["dailyGoalMinutes"] = body.dailyGoalMinutes
    if body.analyticsConsent is not None:
        consent["analytics"] = body.analyticsConsent
        consent["updatedAt"] = now
    if body.researchExportConsent is not None:
        consent["researchExport"] = body.researchExportConsent
        consent["updatedAt"] = now

    profile["preferences"] = prefs
    profile["consent"] = consent
    profile["updatedAt"] = now
    return _public_user(repo.upsert_user(profile))


@router.get("/me/export", tags=["profile"])
def export_my_data(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    data = repo.export_user_data(user.uid)
    return {
        "exportedAt": _utc_now(),
        "uid": user.uid,
        "data": data,
    }


@router.delete("/me", tags=["profile"])
def delete_my_data(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    counts = repo.delete_user_data(user.uid)
    return {
        "deleted": True,
        "uid": user.uid,
        "deletedCounts": counts,
        "deletedAt": _utc_now(),
    }


# --- Courses, Topics, Lessons ---
@router.get("/courses", tags=["courses"])
def list_courses(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
    all_courses = repo.list_courses()
    visible = [
        {**c, "enrolled": c["courseId"] in enrolled_ids}
        for c in all_courses
        if c.get("isPublished")
        or c["courseId"] in enrolled_ids
        or c["courseId"] in user.assigned_course_ids
        or user.role == "admin"
    ]
    return {"courses": visible}


@router.get("/courses/{course_id}/lessons", tags=["courses"])
def list_course_lessons(
    course_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, course_id)
    lessons = repo.list_lessons(course_id)
    events = repo.list_learning_events(uid=user.uid, limit=500)
    completed_lesson_ids = {
        e["lessonId"]
        for e in events
        if e.get("eventType") == "lesson_completed" and e.get("lessonId")
    }
    mastery_map = {r["topicId"]: r["masteryProbability"] for r in repo.list_mastery_records(user.uid)}

    enriched = []
    for lesson in lessons:
        lid = lesson["lessonId"]
        tid = lesson["topicId"]
        mastery = mastery_map.get(tid, 0.0)
        is_completed = lid in completed_lesson_ids
        progress = 100 if is_completed else int(round(mastery * 100))
        enriched.append(
            {
                **lesson,
                "completed": is_completed,
                "progress": progress,
                "topicMastery": mastery,
            }
        )
    return {"courseId": course_id, "lessons": enriched}


@router.get("/courses/{course_id}/topics", tags=["courses"])
def get_course_topic_graph(
    course_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, course_id)
    topics = repo.list_topics(course_id)
    edges = repo.list_topic_edges(course_id)
    ordered = topological_order(topics, edges)
    mastery_map = {r["topicId"]: r["masteryProbability"] for r in repo.list_mastery_records(user.uid)}
    return {
        "courseId": course_id,
        "topics": [
            {
                **t,
                "masteryEstimate": mastery_map.get(t["topicId"], t.get("bkt", {}).get("prior", 0.25)),
            }
            for t in ordered
        ],
        "edges": edges,
    }


@router.get("/lessons/{lesson_id}", tags=["lessons"])
def get_lesson_detail(
    lesson_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    lesson = repo.get_lesson(lesson_id)
    if not lesson:
        raise ApiError(404, "LESSON_NOT_FOUND", f"Lesson '{lesson_id}' not found.")
    assert_student_course_access(repo, user, lesson["courseId"])
    topic = repo.get_topic(lesson["topicId"])
    mastery = repo.get_mastery_record(user.uid, lesson["topicId"])
    questions = repo.list_questions(lesson_id=lesson_id)
    return {
        **lesson,
        "topic": topic,
        "masteryEstimate": mastery["masteryProbability"] if mastery else None,
        "questionCount": len(questions),
    }


# --- Learning Events (Idempotent) ---
@router.post("/learning-events", tags=["events"])
def create_learning_event(
    body: LearningEventCreate,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    existing = repo.get_learning_event_by_idempotency(user.uid, body.idempotencyKey)
    if existing:
        mastery_rec = (
            repo.get_mastery_record(user.uid, existing["topicId"])
            if existing.get("topicId")
            else None
        )
        return {
            **existing,
            "deduplicated": True,
            "updatedMastery": mastery_rec["masteryProbability"] if mastery_rec else None,
        }

    now = _utc_now()
    event = repo.insert_learning_event(
        {
            "eventId": f"evt_{uuid.uuid4().hex[:12]}",
            "uid": user.uid,
            "eventType": body.eventType,
            "courseId": body.courseId,
            "topicId": body.topicId,
            "lessonId": body.lessonId,
            "questionId": body.questionId,
            "isCorrect": body.isCorrect,
            "responseTimeMs": body.responseTimeMs,
            "attemptNumber": body.attemptNumber,
            "confidence": body.confidence,
            "recallRating": body.recallRating,
            "metadata": body.metadata,
            "clientOccurredAt": body.clientOccurredAt,
            "occurredAt": now,
            "idempotencyKey": body.idempotencyKey,
            "schemaVersion": body.schemaVersion,
        }
    )

    updated_mastery: float | None = None
    if body.topicId and body.isCorrect is not None and repo.get_topic(body.topicId):
        rec = apply_evidence_to_twin(
            repo,
            uid=user.uid,
            topic_id=body.topicId,
            is_correct=body.isCorrect,
            response_time_ms=body.responseTimeMs,
            evidence_at=now,
        )
        updated_mastery = rec["masteryProbability"]

    return {
        **event,
        "deduplicated": False,
        "updatedMastery": updated_mastery,
    }


# --- Assessments (Server-side scoring) ---
@router.get("/assessments/{assessment_id}", tags=["assessments"])
def get_assessment_questions(
    assessment_id: str,
    topic_id: Optional[str] = Query(default=None, alias="topicId"),
    course_id: Optional[str] = Query(default=None, alias="courseId"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    # assessment_id may match a lessonId, topicId, courseId, or 'adaptive'
    questions = repo.list_questions(lesson_id=assessment_id)
    if not questions:
        questions = repo.list_questions(topic_id=topic_id or assessment_id)
    if not questions and course_id:
        questions = repo.list_questions(course_id=course_id)
    if not questions and assessment_id == "adaptive":
        questions = repo.list_questions()

    if not questions:
        raise ApiError(404, "ASSESSMENT_NOT_FOUND", f"No questions found for '{assessment_id}'.")

    # Strip correctAnswer before sending to student (FR-06)
    sanitized = [
        {
            "questionId": q["questionId"],
            "courseId": q["courseId"],
            "topicId": q["topicId"],
            "lessonId": q.get("lessonId"),
            "questionType": q["questionType"],
            "prompt": q["prompt"],
            "options": q["options"],
            "difficulty": q["difficulty"],
            "difficultyBand": q.get("difficultyBand", "basic"),
        }
        for q in questions
    ]
    return {"assessmentId": assessment_id, "questions": sanitized}


@router.post("/assessments/{assessment_id}/submit", tags=["assessments"])
def submit_assessment(
    assessment_id: str,
    body: AssessmentSubmitRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    now = _utc_now()
    feedback: list[dict[str, Any]] = []
    telemetry_items: list[dict[str, Any]] = []
    correct_count = 0
    resolved_course_id = body.courseId or "course_networks"
    resolved_topic_id = body.topicId

    for idx, ans in enumerate(body.answers):
        q = repo.get_question(ans.questionId)
        if not q:
            raise ApiError(404, "QUESTION_NOT_FOUND", f"Question '{ans.questionId}' not found.")
        assert_student_course_access(repo, user, q["courseId"])
        resolved_course_id = q["courseId"]
        resolved_topic_id = resolved_topic_id or q["topicId"]

        is_correct = ans.answer.strip().lower() == q["correctAnswer"].strip().lower()
        if is_correct:
            correct_count += 1

        idem_key = (
            f"{body.idempotencyKey}:{ans.questionId}"
            if body.idempotencyKey
            else f"assess_{assessment_id}_{uuid.uuid4().hex[:10]}_{idx}"
        )
        existing_evt = repo.get_learning_event_by_idempotency(user.uid, idem_key)
        if existing_evt is None:
            repo.insert_learning_event(
                {
                    "eventId": f"evt_{uuid.uuid4().hex[:12]}",
                    "uid": user.uid,
                    "eventType": "quiz_answer_submitted",
                    "courseId": q["courseId"],
                    "topicId": q["topicId"],
                    "lessonId": q.get("lessonId"),
                    "questionId": q["questionId"],
                    "isCorrect": is_correct,
                    "responseTimeMs": ans.responseTimeMs,
                    "attemptNumber": 1,
                    "confidence": ans.confidence,
                    "recallRating": None,
                    "metadata": {"assessmentId": assessment_id},
                    "clientOccurredAt": now,
                    "occurredAt": now,
                    "idempotencyKey": idem_key,
                    "schemaVersion": 1,
                }
            )
            rec = apply_evidence_to_twin(
                repo,
                uid=user.uid,
                topic_id=q["topicId"],
                is_correct=is_correct,
                response_time_ms=ans.responseTimeMs,
                evidence_at=now,
            )
            updated_mastery = rec["masteryProbability"]
        else:
            rec = repo.get_mastery_record(user.uid, q["topicId"])
            updated_mastery = rec["masteryProbability"] if rec else 0.25

        feedback.append(
            {
                "questionId": q["questionId"],
                "topicId": q["topicId"],
                "isCorrect": is_correct,
                "submittedAnswer": ans.answer,
                "correctAnswer": q["correctAnswer"],
                "explanation": q["explanation"],
                "updatedMastery": updated_mastery,
            }
        )
        telemetry_items.append(
            {
                "questionId": q["questionId"],
                "responseTimeMs": ans.responseTimeMs,
                "optionSwitches": ans.optionSwitches or 0,
                "confidence": ans.confidence,
                "isCorrect": is_correct,
            }
        )

    total = len(body.answers)
    score = round(correct_count / total, 4) if total > 0 else 0.0
    attempt = repo.insert_assessment_attempt(
        {
            "attemptId": f"att_{uuid.uuid4().hex[:10]}",
            "assessmentId": assessment_id,
            "uid": user.uid,
            "courseId": resolved_course_id,
            "topicId": resolved_topic_id,
            "score": score,
            "correctCount": correct_count,
            "totalCount": total,
            "responses": feedback,
            "submittedAt": now,
        }
    )

    telemetry_insights = analyze_micro_telemetry(telemetry_items)
    root_cause_diag: dict[str, Any] | None = None
    if resolved_topic_id and correct_count < total:
        try:
            root_cause_diag = trace_root_cause_prerequisites(repo, user.uid, resolved_topic_id)
        except ApiError:
            root_cause_diag = None

    return {
        "attemptId": attempt["attemptId"],
        "assessmentId": assessment_id,
        "score": score,
        "correctCount": correct_count,
        "totalCount": total,
        "submittedAt": now,
        "results": feedback,
        "telemetryInsights": telemetry_insights,
        "rootCauseDiagnostics": root_cause_diag,
        "disclaimer": "Mastery estimates reflect probabilistic BKT updates, not final grades.",
    }


# --- Student Digital Twin ---
@router.get("/twin", tags=["twin"])
def get_digital_twin(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    twin = repo.get_student_twin(user.uid)
    if not twin:
        twin = refresh_student_twin(repo, user.uid)
    records = repo.list_mastery_records(user.uid)
    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}
    enriched_records = [
        {
            **r,
            "topicTitle": topics_by_id.get(r["topicId"], {}).get("title", r["topicId"]),
            "threshold": topics_by_id.get(r["topicId"], {}).get("masteryThreshold", 0.75),
        }
        for r in records
    ]
    return {
        "twin": twin,
        "topics": enriched_records,
        "disclaimer": "Digital Twin outputs are probabilistic estimates of topic mastery, not exact truths.",
    }


@router.get("/twin/topics/{topic_id}", tags=["twin"])
def get_topic_mastery_detail(
    topic_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    topic = repo.get_topic(topic_id)
    if not topic:
        raise ApiError(404, "TOPIC_NOT_FOUND", f"Topic '{topic_id}' not found.")
    record = repo.get_mastery_record(user.uid, topic_id)
    events = repo.list_learning_events(uid=user.uid, topic_id=topic_id, limit=50)
    return {
        "topic": topic,
        "masteryRecord": record,
        "recentEvidence": events,
        "disclaimer": "Topic mastery is an evolving BKT estimate based on recorded learning evidence.",
    }


# --- Recommendations ---
@router.get("/recommendations/next", tags=["recommendations"])
def get_next_recommendation(
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return recommend_next_activities(
        repo,
        uid=user.uid,
        default_prereq_threshold=settings.default_prerequisite_threshold,
        log_top=True,
    )


# --- AI Tutor & RAG ---
@router.post("/tutor/chat", tags=["ai-tutor"])
def tutor_chat(
    body: TutorChatRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    _ai_limiter.check(f"tutor:{user.uid}")
    if body.courseId:
        assert_student_course_access(repo, user, body.courseId)

    response = answer_with_rag_tutor(
        repo,
        user=user,
        question=body.question,
        course_id=body.courseId,
        topic_id=body.topicId,
        document_id=body.documentId,
        explanation_level=body.explanationLevel,
        mode=body.mode,
        history=body.history,
        api_key=body.apiKey,
    )

    repo.insert_learning_event(
        {
            "eventId": f"evt_{uuid.uuid4().hex[:12]}",
            "uid": user.uid,
            "eventType": "tutor_question_asked",
            "courseId": body.courseId,
            "topicId": body.topicId,
            "lessonId": None,
            "questionId": None,
            "isCorrect": None,
            "responseTimeMs": None,
            "attemptNumber": None,
            "confidence": None,
            "recallRating": None,
            "metadata": {"grounded": response["grounded"]},
            "clientOccurredAt": _utc_now(),
            "occurredAt": _utc_now(),
            "idempotencyKey": f"tutor_{uuid.uuid4().hex[:12]}",
            "schemaVersion": 1,
        }
    )
    return response


@router.post("/documents", tags=["documents"])
async def upload_document(
    file: UploadFile = File(...),
    courseId: str = Form(default="course_networks"),
    topicId: Optional[str] = Form(default=None),
    visibility: str = Form(default="private"),
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, courseId)
    raw = await file.read()
    doc = ingest_document(
        repo=repo,
        user=user,
        course_id=courseId,
        topic_id=topicId,
        filename=file.filename or "upload.txt",
        mime_type=file.content_type or "text/plain",
        raw_bytes=raw,
        max_bytes=settings.max_upload_bytes,
        visibility=visibility,
    )
    return doc


@router.post("/documents/text", tags=["documents"])
def upload_text_document(
    body: TextDocumentUploadRequest,
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, body.courseId)
    filename = body.filename.strip()
    if not filename.lower().endswith((".txt", ".md")):
        filename = f"{filename}.txt"
    return ingest_document(
        repo=repo,
        user=user,
        course_id=body.courseId,
        topic_id=body.topicId,
        filename=filename,
        mime_type="text/plain",
        raw_bytes=body.content.encode("utf-8"),
        max_bytes=settings.max_upload_bytes,
        visibility=body.visibility,
    )


@router.post("/documents/base64", tags=["documents"])
def upload_base64_document(
    body: Base64DocumentUploadRequest,
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, body.courseId)
    payload_str = body.base64Content.strip()
    if "," in payload_str and payload_str.lower().startswith("data:"):
        payload_str = payload_str.split(",", 1)[1]
    try:
        raw_bytes = base64.b64decode(payload_str, validate=False)
    except Exception as exc:
        raise ApiError(400, "INVALID_BASE64", f"Invalid base64 file content: {exc}") from exc

    return ingest_document(
        repo=repo,
        user=user,
        course_id=body.courseId,
        topic_id=body.topicId,
        filename=body.filename.strip() or "uploaded_file",
        mime_type=body.mimeType or "application/octet-stream",
        raw_bytes=raw_bytes,
        max_bytes=settings.max_upload_bytes,
        visibility=body.visibility,
    )


@router.get("/documents", tags=["documents"])
def list_my_documents(
    course_id: Optional[str] = Query(default=None, alias="courseId"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    all_docs = repo.list_documents(course_id=course_id)
    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
    published_ids = {c["courseId"] for c in repo.list_courses() if c.get("isPublished")}
    allowed_course_ids = enrolled_ids | set(user.assigned_course_ids) | published_ids
    visible = [
        d
        for d in all_docs
        if user.role == "admin"
        or d["uid"] == user.uid
        or (d.get("visibility") == "course" and d["courseId"] in allowed_course_ids)
        or (d["courseId"] in user.assigned_course_ids)
    ]
    return {"documents": visible}


@router.get("/documents/{document_id}/status", tags=["documents"])
def get_document_status(
    document_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    doc = repo.get_document(document_id)
    if not doc:
        raise ApiError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found.")
    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
    can_view = (
        user.role == "admin"
        or doc["uid"] == user.uid
        or (doc.get("visibility") == "course" and doc["courseId"] in enrolled_ids)
        or (doc["courseId"] in user.assigned_course_ids)
    )
    if not can_view:
        raise ApiError(403, "DOCUMENT_ACCESS_DENIED", "You do not have access to this document.")
    return doc


@router.post("/ai/generate-quiz", tags=["ai-generator"])
def generate_quiz_draft(
    body: GenerateQuizRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    _ai_limiter.check(f"gen:{user.uid}")
    assert_student_course_access(repo, user, body.courseId)
    return generate_quiz_draft_from_notes(
        repo=repo,
        user=user,
        course_id=body.courseId,
        topic_id=body.topicId,
        document_id=body.documentId,
        num_mcq=body.numMcq,
        num_tf=body.numTrueFalse,
        num_flashcards=body.numFlashcards,
        prompt=body.prompt,
        api_key=body.apiKey,
    )


@router.get("/ai/generations", tags=["ai-generator"])
def list_ai_generations(
    course_id: Optional[str] = Query(default=None, alias="courseId"),
    status: Optional[str] = Query(default=None),
    user: AuthUser = Depends(require_teacher_or_admin),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    if course_id:
        assert_course_access_for_teacher(user, course_id)
    items = repo.list_ai_generations(course_id=course_id, status=status)
    if user.role == "teacher":
        items = [g for g in items if g["courseId"] in user.assigned_course_ids]
    return {"generations": items}


@router.post("/ai/generations/{generation_id}/review", tags=["ai-generator"])
def review_ai_generation(
    generation_id: str,
    body: ReviewGenerationRequest,
    user: AuthUser = Depends(require_teacher_or_admin),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    gen = repo.get_ai_generation(generation_id)
    if not gen:
        raise ApiError(404, "GENERATION_NOT_FOUND", f"Generation '{generation_id}' not found.")
    assert_course_access_for_teacher(user, gen["courseId"])

    now = _utc_now()
    gen["status"] = body.decision
    gen["reviewedBy"] = user.uid
    gen["reviewedAt"] = now
    updated = repo.upsert_ai_generation(gen)

    published_questions = 0
    if body.decision == "approved":
        payload = gen.get("payload", {})
        for q in payload.get("mcqs", []) + payload.get("trueFalse", []):
            repo.upsert_question({**q, "status": "approved"})
            published_questions += 1

    repo.insert_audit_log(
        {
            "auditId": f"aud_{uuid.uuid4().hex[:10]}",
            "actorUid": user.uid,
            "actorRole": user.role,
            "action": f"ai_generation_{body.decision}",
            "targetType": "aiGeneration",
            "targetId": generation_id,
            "details": {"notes": body.notes, "publishedQuestions": published_questions},
            "createdAt": now,
        }
    )
    return {**updated, "publishedQuestions": published_questions}


# --- Spaced Repetition & Predictive Memory Decay ---
@router.get("/revision/due", tags=["revision"])
def list_due_revision(
    include_all: bool = Query(default=False, alias="includeAll"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    now_dt = datetime.now(timezone.utc)
    now_iso = now_dt.isoformat()
    topics_by_id = {t["topicId"]: t for t in repo.list_topics()}
    courses_by_id = {c["courseId"]: c for c in repo.list_courses()}
    items = repo.list_revision_schedules(user.uid)
    enriched = [
        enrich_revision_item(item, topics_by_id=topics_by_id, courses_by_id=courses_by_id, now=now_dt)
        for item in items
    ]
    due = [item for item in enriched if item.get("dueAt", "") <= now_iso]
    return {
        "dueCount": len(due),
        "totalCount": len(enriched),
        "items": enriched if include_all else due,
    }


@router.get("/revision/decay-dashboard", tags=["revision"])
def get_memory_decay_dashboard(
    course_id: Optional[str] = Query(default=None, alias="courseId"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return build_memory_decay_dashboard(repo, uid=user.uid, course_id=course_id)


@router.post("/revision/{item_id}/review", tags=["revision"])
def submit_revision_rating(
    item_id: str,
    body: FlashcardReviewRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    try:
        updated = record_flashcard_review(repo, uid=user.uid, item_id=item_id, rating=body.rating)
    except KeyError as exc:
        raise ApiError(404, "REVISION_ITEM_NOT_FOUND", str(exc))

    now = _utc_now()
    repo.insert_learning_event(
        {
            "eventId": f"evt_{uuid.uuid4().hex[:12]}",
            "uid": user.uid,
            "eventType": "flashcard_reviewed",
            "courseId": updated["courseId"],
            "topicId": updated["topicId"],
            "lessonId": updated.get("lessonId"),
            "questionId": item_id,
            "isCorrect": body.rating in ("Good", "Easy"),
            "responseTimeMs": body.responseTimeMs,
            "attemptNumber": updated.get("repetitionCount", 1),
            "confidence": None,
            "recallRating": body.rating,
            "metadata": {"intervalDays": updated["intervalDays"]},
            "clientOccurredAt": now,
            "occurredAt": now,
            "idempotencyKey": f"rev_{item_id}_{uuid.uuid4().hex[:10]}",
            "schemaVersion": 1,
        }
    )
    return updated


# --- Study Plans ---
@router.post("/study-plans", tags=["study-plans"])
def create_study_plan(
    body: StudyPlanCreateRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    for cid in body.courseIds:
        assert_student_course_access(repo, user, cid)
    return generate_study_plan(
        repo=repo,
        uid=user.uid,
        title=body.title,
        exam_date=body.examDate,
        daily_minutes=body.dailyMinutes,
        course_ids=body.courseIds,
        priority_topic_ids=body.priorityTopicIds,
    )


@router.get("/study-plans", tags=["study-plans"])
def get_my_study_plans(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return {"studyPlans": repo.list_study_plans(user.uid)}


@router.post("/study-plans/{plan_id}/recalculate", tags=["study-plans"])
def recalculate_plan(
    plan_id: str,
    body: StudyPlanRecalculateRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    try:
        return recalculate_study_plan(
            repo=repo,
            uid=user.uid,
            plan_id=plan_id,
            completed_task_ids=body.completedTaskIds,
            missed_task_ids=body.missedTaskIds,
            daily_minutes=body.dailyMinutes,
        )
    except KeyError as exc:
        raise ApiError(404, "STUDY_PLAN_NOT_FOUND", str(exc))


# --- Analytics ---
@router.get("/analytics/me", tags=["analytics"])
def get_my_analytics(
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return build_student_analytics(repo, user.uid)


@router.get("/teacher/classes/{course_id}/analytics", tags=["teacher"])
def get_teacher_class_analytics(
    course_id: str,
    user: AuthUser = Depends(require_teacher_or_admin),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_course_access_for_teacher(user, course_id)
    now = _utc_now()
    repo.insert_audit_log(
        {
            "auditId": f"aud_{uuid.uuid4().hex[:10]}",
            "actorUid": user.uid,
            "actorRole": user.role,
            "action": "view_class_analytics",
            "targetType": "course",
            "targetId": course_id,
            "details": {},
            "createdAt": now,
        }
    )
    return build_teacher_class_analytics(repo, course_id)


# --- Branching Topic Simulation ---
@router.get("/simulations/subjects", tags=["simulations"])
def get_simulation_subjects(
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    subjects = list_simulation_subjects(
        repo,
        uid=user.uid,
        default_prereq_threshold=settings.default_prerequisite_threshold,
    )
    return {"subjects": subjects}


@router.get("/simulations/subjects/{course_id}/tree", tags=["simulations"])
def get_subject_branch_tree(
    course_id: str,
    mode: str = Query(default="from_twin"),
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, course_id)
    safe_mode = mode if mode in ("from_twin", "fresh_baseline") else "from_twin"
    try:
        return build_subject_branch_tree(
            repo=repo,
            uid=user.uid,
            course_id=course_id,
            mode=safe_mode,
            default_prereq_threshold=settings.default_prerequisite_threshold,
        )
    except KeyError as exc:
        raise ApiError(404, "COURSE_NOT_FOUND", str(exc))


@router.post("/simulations/branch/run", tags=["simulations"])
def run_subject_branch_simulation(
    body: BranchSimulationRequest,
    user: AuthUser = Depends(get_current_user),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    assert_student_course_access(repo, user, body.courseId)
    try:
        return run_branch_simulation(
            repo=repo,
            uid=user.uid,
            course_id=body.courseId,
            mode=body.mode,
            actions=[a.model_dump() for a in body.actions],
            default_prereq_threshold=settings.default_prerequisite_threshold,
        )
    except KeyError as exc:
        raise ApiError(404, "COURSE_NOT_FOUND", str(exc))


# --- Novel Adaptive Intelligence Endpoints ---
@router.get("/novel/memory-gates/{topic_id}", tags=["novel-intelligence"])
def get_memory_gate(
    topic_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return evaluate_memory_gate(repo, user.uid, topic_id)


@router.post("/documents/{document_id}/syllabus-gaps", tags=["novel-intelligence"])
def analyze_document_syllabus_gaps(
    document_id: str,
    body: Optional[SyllabusGapRequest] = None,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return detect_syllabus_gaps(
        repo,
        user=user,
        document_id=document_id,
        course_id=body.courseId if body else None,
    )


@router.get("/novel/root-cause/{topic_id}", tags=["novel-intelligence"])
def get_root_cause_diagnosis(
    topic_id: str,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return trace_root_cause_prerequisites(repo, user.uid, topic_id)


@router.get("/novel/exam-forecast", tags=["novel-intelligence"])
def get_exam_forecast(
    course_id: Optional[str] = Query(default="course_networks", alias="courseId"),
    days_until_exam: int = Query(default=7, ge=0, le=60, alias="daysUntilExam"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    if course_id:
        assert_student_course_access(repo, user, course_id)
    return forecast_exam_readiness(repo, user.uid, course_id=course_id, days_until_exam=days_until_exam)


@router.post("/novel/exam-forecast/simulate", tags=["novel-intelligence"])
def simulate_exam_forecast(
    body: ExamForecastSimulateRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    if body.courseId:
        assert_student_course_access(repo, user, body.courseId)
    return forecast_exam_readiness(
        repo,
        user.uid,
        course_id=body.courseId,
        days_until_exam=body.daysUntilExam,
        practice_topic_ids=body.practiceTopicIds or None,
    )


@router.post("/novel/viva/prompt", tags=["novel-intelligence"])
def create_viva_prompt(
    body: VivaPromptRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return generate_viva_prompt(
        repo,
        user=user,
        topic_id=body.topicId,
        question_id=body.questionId,
        submitted_answer=body.submittedAnswer,
    )


@router.post("/novel/viva/evaluate", tags=["novel-intelligence"])
def grade_viva_defense(
    body: VivaEvaluateRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return evaluate_viva_response(
        repo,
        user=user,
        viva_prompt=body.vivaPrompt,
        student_response=body.studentResponse,
        topic_id=body.topicId,
        question_id=body.questionId,
    )


@router.get("/novel/class-traps", tags=["novel-intelligence"])
def list_anonymized_class_traps(
    course_id: Optional[str] = Query(default="course_networks", alias="courseId"),
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return get_anonymized_class_traps(repo, course_id=course_id)


@router.post("/novel/class-traps/check", tags=["novel-intelligence"])
def verify_class_trap_choice(
    body: ClassTrapCheckRequest,
    user: AuthUser = Depends(get_current_user),
    repo: DatabaseRepository = Depends(get_repo),
) -> dict[str, Any]:
    return check_class_trap_answer(
        repo,
        course_id=body.courseId,
        trap_id=body.trapId,
        chosen_option=body.chosenOption,
    )
