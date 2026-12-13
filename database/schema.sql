-- LEARNMIND AI Relational / Local Database Schema
-- Mirrors all 16 ER Entities in Section 7 of the Project Documentation

PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
    uid TEXT PRIMARY KEY,
    email TEXT UNIQUE NOT NULL,
    display_name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('student', 'teacher', 'admin')),
    assigned_course_ids TEXT NOT NULL DEFAULT '[]',
    preferences_json TEXT NOT NULL DEFAULT '{}',
    consent_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS courses (
    course_id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    subject TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    is_published INTEGER NOT NULL DEFAULT 1,
    is_sample_data INTEGER NOT NULL DEFAULT 0,
    owner_uid TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS enrollments (
    enrollment_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    course_id TEXT NOT NULL,
    role_in_course TEXT NOT NULL DEFAULT 'student',
    enrolled_at TEXT NOT NULL,
    UNIQUE (uid, course_id),
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE,
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS topics (
    topic_id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    order_index INTEGER NOT NULL DEFAULT 0,
    mastery_threshold REAL NOT NULL DEFAULT 0.75,
    estimated_minutes INTEGER NOT NULL DEFAULT 15,
    bkt_prior REAL NOT NULL DEFAULT 0.25,
    bkt_transit REAL NOT NULL DEFAULT 0.18,
    bkt_guess REAL NOT NULL DEFAULT 0.20,
    bkt_slip REAL NOT NULL DEFAULT 0.10,
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS topic_edges (
    edge_id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    from_topic_id TEXT NOT NULL,
    to_topic_id TEXT NOT NULL,
    relation_type TEXT NOT NULL CHECK (relation_type IN ('prerequisite', 'related')),
    min_mastery_threshold REAL NOT NULL DEFAULT 0.70,
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
    FOREIGN KEY (from_topic_id) REFERENCES topics(topic_id) ON DELETE CASCADE,
    FOREIGN KEY (to_topic_id) REFERENCES topics(topic_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS lessons (
    lesson_id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    subject TEXT NOT NULL,
    estimated_minutes INTEGER NOT NULL DEFAULT 15,
    order_index INTEGER NOT NULL DEFAULT 0,
    content_markdown TEXT NOT NULL,
    checkpoints_json TEXT NOT NULL DEFAULT '[]',
    is_ai_generated INTEGER NOT NULL DEFAULT 0,
    is_sample_data INTEGER NOT NULL DEFAULT 0,
    target_batch_id TEXT,
    target_student_uids_json TEXT NOT NULL DEFAULT '[]',
    attachment_filename TEXT,
    created_by_uid TEXT,
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
    FOREIGN KEY (topic_id) REFERENCES topics(topic_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
    question_id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    lesson_id TEXT,
    question_type TEXT NOT NULL CHECK (question_type IN ('mcq', 'true_false', 'short_answer')),
    prompt TEXT NOT NULL,
    options_json TEXT NOT NULL DEFAULT '[]',
    correct_answer TEXT NOT NULL,
    explanation TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    difficulty_band TEXT NOT NULL DEFAULT 'basic',
    is_ai_generated INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'approved',
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
    FOREIGN KEY (topic_id) REFERENCES topics(topic_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS learning_events (
    event_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    event_type TEXT NOT NULL,
    course_id TEXT,
    topic_id TEXT,
    lesson_id TEXT,
    question_id TEXT,
    is_correct INTEGER,
    response_time_ms INTEGER,
    attempt_number INTEGER,
    confidence INTEGER,
    recall_rating TEXT,
    metadata_json TEXT NOT NULL DEFAULT '{}',
    client_occurred_at TEXT,
    occurred_at TEXT NOT NULL,
    idempotency_key TEXT NOT NULL,
    schema_version INTEGER NOT NULL DEFAULT 1,
    UNIQUE (uid, idempotency_key),
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS assessment_attempts (
    attempt_id TEXT PRIMARY KEY,
    assessment_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    course_id TEXT NOT NULL,
    topic_id TEXT,
    score REAL NOT NULL,
    correct_count INTEGER NOT NULL,
    total_count INTEGER NOT NULL,
    responses_json TEXT NOT NULL,
    submitted_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS student_twins (
    uid TEXT PRIMARY KEY,
    overall_mastery REAL NOT NULL DEFAULT 0.0,
    topics_tracked INTEGER NOT NULL DEFAULT 0,
    strengths_json TEXT NOT NULL DEFAULT '[]',
    gaps_json TEXT NOT NULL DEFAULT '[]',
    confidence_calibration_json TEXT NOT NULL DEFAULT '{}',
    model_version TEXT NOT NULL DEFAULT 'bkt-v1',
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS mastery_records (
    record_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    course_id TEXT NOT NULL,
    mastery_probability REAL NOT NULL,
    evidence_count INTEGER NOT NULL DEFAULT 0,
    correct_count INTEGER NOT NULL DEFAULT 0,
    avg_response_time_ms REAL,
    confidence_status TEXT NOT NULL DEFAULT 'insufficient_data',
    suggested_difficulty TEXT NOT NULL DEFAULT 'beginner',
    model_version TEXT NOT NULL DEFAULT 'bkt-v1',
    last_evidence_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (uid, topic_id),
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS revision_schedules (
    schedule_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    item_id TEXT NOT NULL,
    lesson_id TEXT,
    topic_id TEXT NOT NULL,
    course_id TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT NOT NULL,
    difficulty TEXT NOT NULL,
    repetition_count INTEGER NOT NULL DEFAULT 0,
    interval_days INTEGER NOT NULL DEFAULT 0,
    ease_factor REAL NOT NULL DEFAULT 2.5,
    last_rating TEXT,
    last_reviewed_at TEXT,
    due_at TEXT NOT NULL,
    review_history_json TEXT NOT NULL DEFAULT '[]',
    UNIQUE (uid, item_id),
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS study_plans (
    plan_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    title TEXT NOT NULL,
    exam_date TEXT NOT NULL,
    daily_minutes INTEGER NOT NULL,
    subjects_json TEXT NOT NULL DEFAULT '[]',
    tasks_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS documents (
    document_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    course_id TEXT NOT NULL,
    topic_id TEXT,
    filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    visibility TEXT NOT NULL DEFAULT 'private',
    status TEXT NOT NULL DEFAULT 'processed',
    page_count INTEGER NOT NULL DEFAULT 1,
    chunk_count INTEGER NOT NULL DEFAULT 0,
    storage_path TEXT,
    error_message TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS document_chunks (
    chunk_id TEXT PRIMARY KEY,
    document_id TEXT NOT NULL,
    uid TEXT NOT NULL,
    course_id TEXT NOT NULL,
    topic_id TEXT,
    visibility TEXT NOT NULL DEFAULT 'private',
    chunk_index INTEGER NOT NULL,
    page_or_slide TEXT NOT NULL,
    text_content TEXT NOT NULL,
    tokens_json TEXT NOT NULL DEFAULT '{}',
    FOREIGN KEY (document_id) REFERENCES documents(document_id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS ai_generations (
    generation_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    course_id TEXT NOT NULL,
    topic_id TEXT,
    document_id TEXT,
    generation_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'draft',
    model_name TEXT NOT NULL,
    prompt_version TEXT NOT NULL,
    source_chunk_ids_json TEXT NOT NULL DEFAULT '[]',
    payload_json TEXT NOT NULL,
    reviewed_by TEXT,
    reviewed_at TEXT,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recommendation_logs (
    rec_id TEXT PRIMARY KEY,
    uid TEXT NOT NULL,
    activity_id TEXT NOT NULL,
    activity_type TEXT NOT NULL,
    topic_id TEXT NOT NULL,
    title TEXT NOT NULL,
    reason TEXT NOT NULL,
    signals_json TEXT NOT NULL,
    model_version TEXT NOT NULL,
    created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS batches (
    batch_id TEXT PRIMARY KEY,
    course_id TEXT NOT NULL,
    teacher_uid TEXT NOT NULL,
    name TEXT NOT NULL,
    invite_code TEXT UNIQUE NOT NULL,
    member_uids_json TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL,
    FOREIGN KEY (course_id) REFERENCES courses(course_id) ON DELETE CASCADE,
    FOREIGN KEY (teacher_uid) REFERENCES users(uid) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
    audit_id TEXT PRIMARY KEY,
    actor_uid TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    target_type TEXT NOT NULL,
    target_id TEXT NOT NULL,
    details_json TEXT NOT NULL DEFAULT '{}',
    created_at TEXT NOT NULL
);
