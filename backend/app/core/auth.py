"""Authentication & authorization helpers (Firebase ID token verification + RBAC)."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time
from dataclasses import dataclass
from typing import Any, Optional

from fastapi import Depends, Header

from app.core.config import Settings, get_settings
from app.core.errors import ApiError
from app.db.base import DatabaseRepository


@dataclass(frozen=True)
class AuthUser:
    uid: str
    email: str
    role: str
    assigned_course_ids: tuple[str, ...]
    auth_source: str


def issue_dev_token(uid: str, settings: Settings, ttl_seconds: int = 86400) -> str:
    """Create a signed local dev token (active only when allow_dev_auth is True)."""
    payload = {
        "uid": uid,
        "exp": int(time.time()) + ttl_seconds,
        "iss": "learnmind-local-dev",
    }
    raw = base64.urlsafe_b64encode(json.dumps(payload).encode("utf-8")).decode("ascii")
    sig = hmac.new(
        settings.dev_jwt_secret.encode("utf-8"),
        raw.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    return f"dev.{raw}.{sig}"


def verify_dev_token(token: str, settings: Settings) -> dict[str, Any] | None:
    if not token.startswith("dev."):
        return None
    parts = token.split(".")
    if len(parts) != 3:
        return None
    _, raw, sig = parts
    expected = hmac.new(
        settings.dev_jwt_secret.encode("utf-8"),
        raw.encode("ascii"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        payload = json.loads(base64.urlsafe_b64decode(raw.encode("ascii")).decode("utf-8"))
    except Exception:
        return None
    if payload.get("exp", 0) < int(time.time()):
        return None
    return payload


def verify_firebase_id_token(token: str, settings: Settings) -> dict[str, Any]:
    import firebase_admin
    from firebase_admin import auth as fb_auth

    if not firebase_admin._apps:
        firebase_admin.initialize_app(options={"projectId": settings.firebase_project_id})
    return fb_auth.verify_id_token(token, check_revoked=False)


def get_repo() -> DatabaseRepository:
    """Overridden at app startup via app.dependency_overrides or module state."""
    raise RuntimeError("Repository not initialized")


def get_current_user(
    authorization: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
    repo: DatabaseRepository = Depends(get_repo),
) -> AuthUser:
    if not authorization or not authorization.startswith("Bearer "):
        raise ApiError(401, "AUTH_REQUIRED", "Missing or malformed Authorization: Bearer token.")

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise ApiError(401, "AUTH_REQUIRED", "Empty Bearer token.")

    uid: str | None = None
    claims: dict[str, Any] = {}
    auth_source = "firebase"

    if settings.allow_dev_auth and token.startswith("dev."):
        payload = verify_dev_token(token, settings)
        if not payload:
            raise ApiError(401, "INVALID_TOKEN", "Invalid or expired local dev token.")
        uid = payload["uid"]
        auth_source = "dev_token"
    else:
        try:
            claims = verify_firebase_id_token(token, settings)
            uid = claims.get("uid") or claims.get("sub")
        except Exception as exc:
            raise ApiError(401, "INVALID_TOKEN", f"Firebase token verification failed: {exc}")

    if not uid:
        raise ApiError(401, "INVALID_TOKEN", "Verified token did not contain a UID.")

    db_user = repo.get_user(uid)
    if db_user is None:
        # Auto-provision minimal student profile on first valid Firebase sign-in;
        # role always defaults to least-privilege 'student' unless set in verified claims.
        email = claims.get("email", f"{uid}@users.learnmind.local")
        display_name = claims.get("name", "Learner")
        role = claims.get("role", "student")
        if role not in ("student", "teacher", "admin"):
            role = "student"
        now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        db_user = repo.upsert_user(
            {
                "uid": uid,
                "email": email,
                "displayName": display_name,
                "role": role,
                "assignedCourseIds": claims.get("assignedCourseIds", []),
                "preferences": {
                    "collectConfidence": True,
                    "explanationLevel": "intermediate",
                    "dailyGoalMinutes": 30,
                },
                "consent": {"analytics": True, "researchExport": False, "updatedAt": now},
                "createdAt": now,
                "updatedAt": now,
            }
        )

    role = claims.get("role") or db_user.get("role", "student")
    assigned = claims.get("assignedCourseIds") or db_user.get("assignedCourseIds", [])
    return AuthUser(
        uid=uid,
        email=db_user.get("email", ""),
        role=role,
        assigned_course_ids=tuple(assigned),
        auth_source=auth_source,
    )


def require_teacher_or_admin(user: AuthUser = Depends(get_current_user)) -> AuthUser:
    if user.role not in ("teacher", "admin"):
        raise ApiError(403, "FORBIDDEN", "Teacher or administrator role required.")
    return user


def assert_course_access_for_teacher(user: AuthUser, course_id: str) -> None:
    if user.role == "admin":
        return
    if user.role == "teacher" and course_id in user.assigned_course_ids:
        return
    raise ApiError(
        403,
        "COURSE_SCOPE_FORBIDDEN",
        f"You are not assigned to course '{course_id}'.",
    )


def assert_student_course_access(
    repo: DatabaseRepository, user: AuthUser, course_id: str
) -> None:
    if user.role == "admin":
        return
    if user.role == "teacher" and course_id in user.assigned_course_ids:
        return
    enrollments = repo.list_enrollments_for_user(user.uid)
    enrolled_ids = {e["courseId"] for e in enrollments}
    course = repo.get_course(course_id)
    if course_id in enrolled_ids or (course and course.get("isPublished")):
        return
    raise ApiError(
        403,
        "COURSE_ACCESS_DENIED",
        f"User does not have access to course '{course_id}'.",
    )
