#!/usr/bin/env python3
"""Migrate all records from local SQLite (learnmind_local.db) to Cloud Firestore."""

from __future__ import annotations

import argparse
import os
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from app.core.config import get_settings
from app.db.firestore_repo import FirestoreRepository
from app.db.sqlite_repo import SQLiteRepository


def collect_records(sqlite_repo: SQLiteRepository) -> dict[str, list[dict]]:
    """Read all local SQLite collections using the shared DatabaseRepository API."""
    users = sqlite_repo.list_users()
    enrollments: list[dict] = []
    twins: list[dict] = []
    mastery: list[dict] = []
    revisions: list[dict] = []
    plans: list[dict] = []
    rec_logs: list[dict] = []

    for user in users:
        uid = user["uid"]
        enrollments.extend(sqlite_repo.list_enrollments_for_user(uid))
        twin = sqlite_repo.get_student_twin(uid)
        if twin:
            twins.append(twin)
        mastery.extend(sqlite_repo.list_mastery_records(uid))
        revisions.extend(sqlite_repo.list_revision_schedules(uid))
        plans.extend(sqlite_repo.list_study_plans(uid))
        rec_logs.extend(sqlite_repo.list_recommendation_logs(uid, limit=1000))

    return {
        "users": users,
        "courses": sqlite_repo.list_courses(),
        "enrollments": enrollments,
        "topics": sqlite_repo.list_topics(),
        "topicEdges": sqlite_repo.list_topic_edges(),
        "lessons": sqlite_repo.list_lessons(),
        "questions": sqlite_repo.list_questions(include_drafts=True),
        "learningEvents": sqlite_repo.list_learning_events(limit=10000),
        "assessmentAttempts": sqlite_repo.list_assessment_attempts(),
        "studentTwins": twins,
        "masteryRecords": mastery,
        "revisionSchedules": revisions,
        "studyPlans": plans,
        "documents": sqlite_repo.list_documents(),
        "documentChunks": sqlite_repo.list_document_chunks(),
        "aiGenerations": sqlite_repo.list_ai_generations(),
        "recommendationLogs": rec_logs,
    }


def upload_to_firestore(firestore_repo: FirestoreRepository, data: dict[str, list[dict]]) -> None:
    """Write every collected collection into Cloud Firestore using FirestoreRepository."""
    writers = {
        "users": firestore_repo.upsert_user,
        "courses": firestore_repo.upsert_course,
        "enrollments": firestore_repo.upsert_enrollment,
        "topics": firestore_repo.upsert_topic,
        "topicEdges": firestore_repo.upsert_topic_edge,
        "lessons": firestore_repo.upsert_lesson,
        "questions": firestore_repo.upsert_question,
        "learningEvents": firestore_repo.insert_learning_event,
        "assessmentAttempts": firestore_repo.insert_assessment_attempt,
        "studentTwins": firestore_repo.upsert_student_twin,
        "masteryRecords": firestore_repo.upsert_mastery_record,
        "revisionSchedules": firestore_repo.upsert_revision_schedule,
        "studyPlans": firestore_repo.upsert_study_plan,
        "documents": firestore_repo.upsert_document,
        "documentChunks": firestore_repo.upsert_document_chunk,
        "aiGenerations": firestore_repo.upsert_ai_generation,
        "recommendationLogs": firestore_repo.insert_recommendation_log,
    }
    for collection, items in data.items():
        fn = writers[collection]
        for item in items:
            fn(item)
        print(f"Uploaded {len(items):4d} docs -> {collection}")


def main() -> int:
    parser = argparse.ArgumentParser(description="Upload local SQLite DB to Cloud Firestore")
    parser.add_argument(
        "--credentials",
        help="Path to Firebase service account JSON key (sets GOOGLE_APPLICATION_CREDENTIALS)",
    )
    parser.add_argument(
        "--project-id",
        help="Override FIREBASE_PROJECT_ID (default from backend/.env)",
    )
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Actually upload records to Cloud Firestore (omit for dry-run summary)",
    )
    args = parser.parse_args()

    settings = get_settings()
    sqlite_repo = SQLiteRepository(settings.sqlite_path, settings.schema_path)
    sqlite_repo.initialize()
    data = collect_records(sqlite_repo)

    total = sum(len(v) for v in data.values())
    print(f"SQLite source: {settings.sqlite_path}")
    print(f"Total records across {len(data)} collections: {total}")
    for col, items in data.items():
        print(f"  - {col:<20s}: {len(items)}")

    if not args.upload:
        print("\nDry run complete. Re-run with --upload --credentials /path/to/service-account.json to upload.")
        return 0

    if args.credentials:
        cred_path = Path(args.credentials).expanduser().resolve()
        if not cred_path.exists():
            print(f"ERROR: Credentials file not found: {cred_path}", file=sys.stderr)
            return 1
        os.environ["GOOGLE_APPLICATION_CREDENTIALS"] = str(cred_path)
    elif not os.getenv("GOOGLE_APPLICATION_CREDENTIALS"):
        print(
            "ERROR: Pass --credentials /path/to/service-account.json or set GOOGLE_APPLICATION_CREDENTIALS.",
            file=sys.stderr,
        )
        return 1

    project_id = args.project_id or settings.firebase_project_id
    print(f"\nConnecting to Cloud Firestore project: {project_id}...")
    firestore_repo = FirestoreRepository(project_id)
    firestore_repo.initialize()
    upload_to_firestore(firestore_repo, data)
    print("\nCloud Firestore migration complete!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
