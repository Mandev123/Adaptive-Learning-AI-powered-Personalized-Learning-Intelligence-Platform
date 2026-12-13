"""API integration, security, and mandatory acceptance tests (Section 12.1)."""

from __future__ import annotations

from pathlib import Path
import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_learnmind.db"
    root = Path(__file__).resolve().parents[2]
    settings = Settings(
        app_env="test",
        db_backend="sqlite",
        sqlite_path=str(db_file),
        schema_path=str(root / "database" / "schema.sql"),
        seed_path=str(root / "database" / "seed_data.json"),
        allow_dev_auth=True,
        max_upload_bytes=1024 * 1024,
    )
    app = create_app(settings=settings)
    with TestClient(app) as tc:
        yield tc


def _auth_header(tc: TestClient, uid: str) -> dict[str, str]:
    res = tc.post("/api/v1/auth/dev-login", json={"uid": uid})
    assert res.status_code == 200
    token = res.json()["token"]
    return {"Authorization": f"Bearer {token}"}


def test_auth_required_and_profile_scoped(client: TestClient):
    res_unauth = client.get("/api/v1/me")
    assert res_unauth.status_code == 401
    assert "requestId" in res_unauth.json()

    headers = _auth_header(client, "student_demo_1")
    me = client.get("/api/v1/me", headers=headers)
    assert me.status_code == 200
    assert me.json()["uid"] == "student_demo_1"
    assert me.json()["role"] == "student"


def test_lessons_load_by_stable_id_and_quiz_scoring_is_server_side(client: TestClient):
    headers = _auth_header(client, "student_demo_1")

    lesson = client.get("/api/v1/lessons/react-native-basics", headers=headers)
    assert lesson.status_code == 200
    assert lesson.json()["lessonId"] == "react-native-basics"

    quiz = client.get("/api/v1/assessments/lesson_ip_subnetting", headers=headers)
    assert quiz.status_code == 200
    questions = quiz.json()["questions"]
    assert len(questions) >= 2
    for q in questions:
        assert "correctAnswer" not in q

    submit = client.post(
        "/api/v1/assessments/lesson_ip_subnetting/submit",
        headers=headers,
        json={
            "idempotencyKey": "quiz_sub_1",
            "answers": [
                {"questionId": "q_sub_1", "answer": "62", "responseTimeMs": 9500, "confidence": 4},
                {"questionId": "q_sub_2", "answer": "255.255.255.128", "responseTimeMs": 12000, "confidence": 3},
            ],
        },
    )
    assert submit.status_code == 200
    body = submit.json()
    assert body["correctCount"] == 1
    assert body["totalCount"] == 2
    assert body["score"] == 0.5


def test_learning_event_idempotency_prevents_double_counting(client: TestClient):
    headers = _auth_header(client, "student_demo_1")
    payload = {
        "eventType": "quiz_answer_submitted",
        "courseId": "course_networks",
        "topicId": "topic_tcp_ip",
        "questionId": "q_tcp_1",
        "isCorrect": True,
        "responseTimeMs": 8500,
        "attemptNumber": 1,
        "confidence": 4,
        "idempotencyKey": "evt_retry_same_key_123",
    }

    first = client.post("/api/v1/learning-events", headers=headers, json=payload)
    assert first.status_code == 200
    assert first.json()["deduplicated"] is False
    mastery_after_first = first.json()["updatedMastery"]

    second = client.post("/api/v1/learning-events", headers=headers, json=payload)
    assert second.status_code == 200
    assert second.json()["deduplicated"] is True
    assert second.json()["eventId"] == first.json()["eventId"]
    assert second.json()["updatedMastery"] == mastery_after_first

    twin_detail = client.get("/api/v1/twin/topics/topic_tcp_ip", headers=headers)
    assert twin_detail.status_code == 200
    rec = twin_detail.json()["masteryRecord"]
    assert rec["evidenceCount"] == 1
    assert rec["modelVersion"] == "bkt-v1"
    assert rec["lastEvidenceAt"]


def test_recommendation_explains_prerequisite_gap(client: TestClient):
    headers = _auth_header(client, "student_demo_1")

    # Submit failed attempt in advanced topic (topic_tcp_congestion) while prerequisite (topic_tcp_ip) is low
    client.post(
        "/api/v1/learning-events",
        headers=headers,
        json={
            "eventType": "quiz_answer_submitted",
            "courseId": "course_networks",
            "topicId": "topic_tcp_ip",
            "isCorrect": False,
            "idempotencyKey": "prereq_low_1",
        },
    )
    client.post(
        "/api/v1/learning-events",
        headers=headers,
        json={
            "eventType": "quiz_answer_submitted",
            "courseId": "course_networks",
            "topicId": "topic_tcp_congestion",
            "isCorrect": False,
            "idempotencyKey": "adv_fail_1",
        },
    )

    rec = client.get("/api/v1/recommendations/next", headers=headers)
    assert rec.status_code == 200
    data = rec.json()
    assert data["activityId"]
    assert data["reason"]
    assert "signals" in data
    assert data["modelVersion"] == "adaptive-policy-v1"


def test_flashcard_rating_updates_due_date(client: TestClient):
    headers = _auth_header(client, "student_demo_1")
    due = client.get("/api/v1/revision/due", headers=headers)
    assert due.status_code == 200
    items = due.json()["items"]
    assert len(items) >= 1
    item = items[0]

    reviewed = client.post(
        f"/api/v1/revision/{item['itemId']}/review",
        headers=headers,
        json={"rating": "Good", "responseTimeMs": 3200},
    )
    assert reviewed.status_code == 200
    assert reviewed.json()["lastRating"] == "Good"
    assert reviewed.json()["intervalDays"] >= 1
    assert reviewed.json()["dueAt"] > item["dueAt"]


def test_rag_tutor_cites_sources_enforces_isolation_and_handles_insufficient_evidence(client: TestClient):
    s1 = _auth_header(client, "student_demo_1")
    s2 = _auth_header(client, "student_demo_2")

    # Query seeded authorized course notes
    res = client.post(
        "/api/v1/tutor/chat",
        headers=s1,
        json={
            "question": "How many usable hosts are in a /26 CIDR subnet?",
            "courseId": "course_networks",
            "topicId": "topic_ip_subnetting",
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["grounded"] is True
    assert body["insufficientEvidence"] is False
    assert len(body["sources"]) >= 1
    assert body["sources"][0]["pageOrSlide"] == "Page 1"

    # Unrelated question -> insufficient evidence
    res_empty = client.post(
        "/api/v1/tutor/chat",
        headers=s1,
        json={
            "question": "What is the recipe for chocolate sourdough croissants?",
            "courseId": "course_networks",
        },
    )
    assert res_empty.status_code == 200
    assert res_empty.json()["insufficientEvidence"] is True

    # Student 2 uploads a private note with a secret marker
    upload = client.post(
        "/api/v1/documents",
        headers=s2,
        data={"courseId": "course_networks", "visibility": "private"},
        files={"file": ("private_notes.txt", b"Secret quantum zanzibar protocol note 9912.", "text/plain")},
    )
    assert upload.status_code == 200
    doc_id = upload.json()["documentId"]

    # Student 1 cannot inspect Student 2's private document status
    forbidden_doc = client.get(f"/api/v1/documents/{doc_id}/status", headers=s1)
    assert forbidden_doc.status_code == 403

    # Student 1 cannot retrieve Student 2's private note via RAG tutor
    leak_check = client.post(
        "/api/v1/tutor/chat",
        headers=s1,
        json={"question": "quantum zanzibar protocol 9912", "courseId": "course_networks"},
    )
    assert leak_check.status_code == 200
    assert leak_check.json()["insufficientEvidence"] is True


def test_upload_validation_and_teacher_scope_and_draft_approval(client: TestClient):
    student = _auth_header(client, "student_demo_1")
    teacher = _auth_header(client, "teacher_demo_1")

    # Reject unsupported file extension
    bad_upload = client.post(
        "/api/v1/documents",
        headers=student,
        data={"courseId": "course_networks"},
        files={"file": ("malware.exe", b"MZ", "application/octet-stream")},
    )
    assert bad_upload.status_code == 400

    # Student cannot access teacher analytics
    student_forbidden = client.get("/api/v1/teacher/classes/course_networks/analytics", headers=student)
    assert student_forbidden.status_code == 403

    # Teacher accesses assigned course analytics
    teacher_ok = client.get("/api/v1/teacher/classes/course_networks/analytics", headers=teacher)
    assert teacher_ok.status_code == 200
    assert teacher_ok.json()["courseId"] == "course_networks"

    # Teacher cannot access unassigned course analytics
    teacher_unassigned = client.get("/api/v1/teacher/classes/course_rn_basics/analytics", headers=teacher)
    assert teacher_unassigned.status_code == 403

    # Generate quiz draft (stays draft until teacher approves)
    gen = client.post(
        "/api/v1/ai/generate-quiz",
        headers=student,
        json={"courseId": "course_networks", "topicId": "topic_tcp_congestion", "numMcq": 2, "numTrueFalse": 1, "numFlashcards": 1},
    )
    assert gen.status_code == 200
    assert gen.json()["status"] == "draft"
    gen_id = gen.json()["generationId"]

    # Teacher approves draft
    approve = client.post(
        f"/api/v1/ai/generations/{gen_id}/review",
        headers=teacher,
        json={"decision": "approved", "notes": "Verified against lecture slides."},
    )
    assert approve.status_code == 200
    assert approve.json()["status"] == "approved"
    assert approve.json()["publishedQuestions"] == 3


def test_study_plan_recalculation_and_data_export_delete(client: TestClient):
    headers = _auth_header(client, "student_demo_1")
    plan_res = client.post(
        "/api/v1/study-plans",
        headers=headers,
        json={
            "title": "Networks Midterm Prep",
            "examDate": "2026-12-20",
            "dailyMinutes": 45,
            "courseIds": ["course_networks"],
            "priorityTopicIds": ["topic_tcp_congestion"],
        },
    )
    assert plan_res.status_code == 200
    plan = plan_res.json()
    assert len(plan["tasks"]) >= 1
    first_task = plan["tasks"][0]["taskId"]

    recalc = client.post(
        f"/api/v1/study-plans/{plan['planId']}/recalculate",
        headers=headers,
        json={"completedTaskIds": [first_task], "dailyMinutes": 60},
    )
    assert recalc.status_code == 200
    statuses = {t["taskId"]: t["status"] for t in recalc.json()["tasks"]}
    assert statuses[first_task] == "completed"

    export = client.get("/api/v1/me/export", headers=headers)
    assert export.status_code == 200
    assert export.json()["uid"] == "student_demo_1"
    assert "data" in export.json()


def test_multi_subject_branch_simulation_and_non_destructive_twin(client: TestClient):
    headers = _auth_header(client, "student_demo_1")

    subjects_res = client.get("/api/v1/simulations/subjects", headers=headers)
    assert subjects_res.status_code == 200
    subjects = subjects_res.json()["subjects"]
    subject_ids = {s["courseId"] for s in subjects}
    assert {"course_networks", "course_cs_ai", "course_databases", "course_calculus_la", "course_rn_basics"}.issubset(subject_ids)

    db_tree = client.get("/api/v1/simulations/subjects/course_databases/tree?mode=fresh_baseline", headers=headers)
    assert db_tree.status_code == 200
    db_data = db_tree.json()
    assert len(db_data["layers"]) >= 3
    assert db_data["summary"]["cyclesDetected"] == 0

    sim_res = client.post(
        "/api/v1/simulations/branch/run",
        headers=headers,
        json={
            "courseId": "course_networks",
            "mode": "fresh_baseline",
            "actions": [
                {"topicId": "topic_net_fundamentals", "actionType": "master_topic"},
                {"topicId": "topic_tcp_ip", "actionType": "master_topic"},
                {
                    "topicId": "topic_ip_subnetting",
                    "actionType": "scenario_choice",
                    "scenarioId": "scn_cidr_lab",
                    "choiceId": "c_slash_26",
                },
            ],
        },
    )
    assert sim_res.status_code == 200
    sim = sim_res.json()
    assert len(sim["actionLog"]) == 3
    assert len(sim["scenarioOutcomes"]) == 1
    assert sim["scenarioOutcomes"][0]["isOptimal"] is True
    assert "TCP/IP Protocol Suite" in sim["branchImpacts"]["newlyUnlocked"]
    assert sim["recommendedNext"]["reason"]

    # Confirm simulation is non-destructive and did not write fake records to live Digital Twin
    twin_res = client.get("/api/v1/twin", headers=headers)
    assert twin_res.status_code == 200
    assert twin_res.json()["twin"]["topicsTracked"] == 0


def test_predictive_revision_decay_dashboard_and_live_recalculation(client: TestClient):
    headers = _auth_header(client, "student_demo_1")

    dash_res = client.get("/api/v1/revision/decay-dashboard", headers=headers)
    assert dash_res.status_code == 200
    dash = dash_res.json()
    assert dash["summary"]["totalCards"] >= 10
    assert dash["summary"]["cardsToReviewToday"] >= 1
    assert len(dash["aggregateDecayCurve"]) == 6
    assert len(dash["topicScheduleTable"]) >= 4

    # Verify pre-uploaded TCP / UDP / Subnetting / Routing schedules exist
    perf_labels = {row["performanceLabel"] for row in dash["topicScheduleTable"]}
    assert {"Excellent", "Good", "Average", "Poor"}.intersection(perf_labels)

    # Rate a due card as Easy -> interval and stability rise
    due_item = next(i for i in dash["items"] if i["isDueNow"])
    rev_easy = client.post(
        f"/api/v1/revision/{due_item['itemId']}/review",
        headers=headers,
        json={"rating": "Easy", "responseTimeMs": 2200},
    )
    assert rev_easy.status_code == 200
    assert rev_easy.json()["performanceLabel"] == "Excellent"
    assert rev_easy.json()["intervalDays"] >= 4
    assert len(rev_easy.json()["decayProjection"]) == 6


def test_email_login_register_and_forgot_password_flow(client: TestClient):
    # Mandev and Prof. Nityanand Sarma can sign in via email/password
    login_res = client.post(
        "/api/v1/auth/login",
        json={"email": "mandev@learnmind.edu", "password": "learnmind123"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["displayName"] == "Mandev"

    prof_res = client.post(
        "/api/v1/auth/login",
        json={"email": "sarat.saharia@learnmind.edu", "password": "learnmind123"},
    )
    assert prof_res.status_code == 200
    assert prof_res.json()["user"]["displayName"] == "Prof. Sarat Saharia"

    # Register a new student
    reg_res = client.post(
        "/api/v1/auth/register",
        json={
            "displayName": "Rohan",
            "email": "rohan@learnmind.edu",
            "password": "password123",
            "role": "student",
        },
    )
    assert reg_res.status_code == 200
    assert reg_res.json()["user"]["displayName"] == "Rohan"

    # Forgot password -> request code -> reset -> login with new password
    forgot_req = client.post(
        "/api/v1/auth/forgot-password",
        json={"email": "rohan@learnmind.edu"},
    )
    assert forgot_req.status_code == 200
    code = forgot_req.json()["demoResetCode"]

    reset_res = client.post(
        "/api/v1/auth/forgot-password",
        json={
            "email": "rohan@learnmind.edu",
            "resetCode": code,
            "newPassword": "newpassword456",
        },
    )
    assert reset_res.status_code == 200
    assert reset_res.json()["reset"] is True

    relogin = client.post(
        "/api/v1/auth/login",
        json={"email": "rohan@learnmind.edu", "password": "newpassword456"},
    )
    assert relogin.status_code == 200
    rohan_headers = {"Authorization": f"Bearer {relogin.json()['token']}"}
    me = client.get("/api/v1/me", headers=rohan_headers)
    assert me.status_code == 200
    assert me.json()["displayName"] == "Rohan"


def test_realtime_assistant_and_upload_note_to_quiz_from_database(client: TestClient):
    headers = _auth_header(client, "student_demo_1")

    # Upload a study note via JSON text endpoint (mobile + web compatible)
    up = client.post(
        "/api/v1/documents/text",
        headers=headers,
        json={
            "filename": "OS_Scheduling_Notes.txt",
            "content": (
                "Round Robin CPU scheduling assigns each ready process a fixed time quantum. "
                "Shortest Job First minimizes average waiting time for non-preemptive queues."
            ),
            "courseId": "course_cs_ai",
            "topicId": "topic_algorithms",
            "visibility": "private",
        },
    )
    assert up.status_code == 200
    doc_id = up.json()["documentId"]
    assert up.json()["status"] == "processed"

    # Uploaded note appears in database documents list
    docs_res = client.get("/api/v1/documents", headers=headers)
    assert docs_res.status_code == 200
    assert any(d["documentId"] == doc_id for d in docs_res.json()["documents"])

    # Real-time assistant mode answers questions about the uploaded note and general questions
    chat_note = client.post(
        "/api/v1/tutor/chat",
        headers=headers,
        json={
            "question": "How does Round Robin CPU scheduling work?",
            "courseId": "course_cs_ai",
            "mode": "assistant",
        },
    )
    assert chat_note.status_code == 200
    assert chat_note.json()["insufficientEvidence"] is False
    assert "Round Robin" in chat_note.json()["answer"]

    chat_general = client.post(
        "/api/v1/tutor/chat",
        headers=headers,
        json={
            "question": "Explain quantum entanglement in physics",
            "mode": "assistant",
        },
    )
    assert chat_general.status_code == 200
    assert chat_general.json()["insufficientEvidence"] is False

    # Generate quiz directly from the uploaded database document
    quiz_gen = client.post(
        "/api/v1/ai/generate-quiz",
        headers=headers,
        json={
            "courseId": "course_cs_ai",
            "documentId": doc_id,
            "numMcq": 2,
            "numTrueFalse": 1,
            "numFlashcards": 1,
        },
    )
    assert quiz_gen.status_code == 200
    assert quiz_gen.json()["documentId"] == doc_id
    assert len(quiz_gen.json()["payload"]["mcqs"]) == 2

    # Generate quiz directly from a topic prompt without specifying a documentId
    prompt_quiz = client.post(
        "/api/v1/ai/generate-quiz",
        headers=headers,
        json={
            "courseId": "course_cs_ai",
            "prompt": "Round Robin CPU scheduling",
            "numMcq": 2,
            "numTrueFalse": 1,
            "numFlashcards": 1,
        },
    )
    assert prompt_quiz.status_code == 200
    assert len(prompt_quiz.json()["payload"]["mcqs"]) == 2
    assert len(prompt_quiz.json()["payload"]["trueFalse"]) == 1
    assert len(prompt_quiz.json()["payload"]["flashcards"]) == 1

    # Upload any file type (CSV, Python code, image/binary) and verify DB storage
    csv_up = client.post(
        "/api/v1/documents",
        headers=headers,
        data={"courseId": "course_cs_ai"},
        files={"file": ("grades.csv", b"topic,score\nBinarySearch,92\nGraphs,88\n", "text/csv")},
    )
    assert csv_up.status_code == 200
    assert csv_up.json()["status"] == "processed"
    assert csv_up.json()["chunkCount"] >= 1
    csv_doc_id = csv_up.json()["documentId"]

    bin_up = client.post(
        "/api/v1/documents",
        headers=headers,
        data={"courseId": "course_cs_ai"},
        files={"file": ("diagram.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR", "image/png")},
    )
    assert bin_up.status_code == 200
    assert bin_up.json()["status"] == "processed"
    assert bin_up.json()["chunkCount"] >= 1

    import base64 as _b64

    b64_up = client.post(
        "/api/v1/documents/base64",
        headers=headers,
        json={
            "filename": "mobile_notes.md",
            "mimeType": "text/markdown",
            "base64Content": _b64.b64encode(b"# Mobile Upload\nDynamic programming uses overlapping subproblems.").decode("ascii"),
            "courseId": "course_cs_ai",
        },
    )
    assert b64_up.status_code == 200
    assert b64_up.json()["status"] == "processed"
    assert b64_up.json()["chunkCount"] >= 1

    # Chat with an attached documentId includes the attached document in sources
    attached_chat = client.post(
        "/api/v1/tutor/chat",
        headers=headers,
        json={
            "question": "Summarize this file",
            "courseId": "course_cs_ai",
            "documentId": csv_doc_id,
            "mode": "assistant",
        },
    )
    assert attached_chat.status_code == 200
    assert any(s["documentId"] == csv_doc_id for s in attached_chat.json()["sources"])

    # Another student cannot attach someone else's private documentId
    s2 = _auth_header(client, "student_demo_2")
    forbidden_attach = client.post(
        "/api/v1/tutor/chat",
        headers=s2,
        json={
            "question": "Summarize this file",
            "courseId": "course_cs_ai",
            "documentId": csv_doc_id,
            "mode": "assistant",
        },
    )
    assert forbidden_attach.status_code == 403


def test_all_seven_novel_intelligence_features(client: TestClient):
    headers = _auth_header(client, "student_demo_1")
    s2 = _auth_header(client, "student_demo_2")

    # 1. Dynamic Forget-Before-Prerequisite Memory Gate
    gate_res = client.get("/api/v1/novel/memory-gates/topic_tcp_congestion", headers=headers)
    assert gate_res.status_code == 200
    assert gate_res.json()["topicId"] == "topic_tcp_congestion"
    assert "gateTriggered" in gate_res.json()

    # 2. Cross-Modal Syllabus Gap Detector (with 403 isolation)
    up = client.post(
        "/api/v1/documents/text",
        headers=headers,
        json={
            "filename": "Net_Basics_Only.txt",
            "content": "OSI model has seven layers including physical data link network transport session presentation application.",
            "courseId": "course_networks",
        },
    )
    assert up.status_code == 200
    doc_id = up.json()["documentId"]

    gap_res = client.post(
        f"/api/v1/documents/{doc_id}/syllabus-gaps",
        headers=headers,
        json={"courseId": "course_networks"},
    )
    assert gap_res.status_code == 200
    assert gap_res.json()["totalTopics"] >= 1
    assert len(gap_res.json()["missingTopics"]) >= 1

    gap_forbidden = client.post(
        f"/api/v1/documents/{doc_id}/syllabus-gaps",
        headers=s2,
        json={"courseId": "course_networks"},
    )
    assert gap_forbidden.status_code == 403

    # 3 & 4. Micro-Telemetry + Reverse Diagnostic Root-Cause Trace
    q_res = client.get("/api/v1/assessments/topic_tcp_congestion?topicId=topic_tcp_congestion", headers=headers)
    assert q_res.status_code == 200
    qs = q_res.json()["questions"]
    assert len(qs) >= 1

    sub_res = client.post(
        "/api/v1/assessments/topic_tcp_congestion/submit",
        headers=headers,
        json={
            "courseId": "course_networks",
            "topicId": "topic_tcp_congestion",
            "answers": [
                {
                    "questionId": qs[0]["questionId"],
                    "answer": "__intentionally_wrong__",
                    "responseTimeMs": 22000,
                    "optionSwitches": 3,
                    "confidence": 4,
                }
            ],
        },
    )
    assert sub_res.status_code == 200
    assert sub_res.json()["telemetryInsights"]["optionSwitchTotal"] == 3
    assert sub_res.json()["rootCauseDiagnostics"]["hasRootGap"] is True

    rc_res = client.get("/api/v1/novel/root-cause/topic_tcp_congestion", headers=headers)
    assert rc_res.status_code == 200
    assert len(rc_res.json()["ancestorChain"]) >= 1

    # 5. Counterfactual Exam-Day Score Forecast
    fc_res = client.get("/api/v1/novel/exam-forecast?courseId=course_networks&daysUntilExam=7", headers=headers)
    assert fc_res.status_code == 200
    assert fc_res.json()["counterfactualWithPracticePct"] >= fc_res.json()["projectedExamScorePct"]

    # 6. Oral Viva "Prove Why" Defense Mode
    viva_p = client.post(
        "/api/v1/novel/viva/prompt",
        headers=headers,
        json={"topicId": "topic_tcp_congestion", "questionId": qs[0]["questionId"]},
    )
    assert viva_p.status_code == 200
    assert len(viva_p.json()["vivaPrompt"]) > 10

    viva_eval = client.post(
        "/api/v1/novel/viva/evaluate",
        headers=headers,
        json={
            "vivaPrompt": viva_p.json()["vivaPrompt"],
            "studentResponse": "TCP congestion control doubles the congestion window during slow start and uses AIMD after reaching ssthresh.",
            "topicId": "topic_tcp_congestion",
            "questionId": qs[0]["questionId"],
        },
    )
    assert viva_eval.status_code == 200
    assert "score" in viva_eval.json()

    # 7. Anonymized "Spot the Class Trap" Misconception Challenges
    traps_res = client.get("/api/v1/novel/class-traps?courseId=course_networks", headers=headers)
    assert traps_res.status_code == 200
    assert traps_res.json()["anonymized"] is True
    trap = traps_res.json()["traps"][0]

    trap_check = client.post(
        "/api/v1/novel/class-traps/check",
        headers=headers,
        json={
            "courseId": "course_networks",
            "trapId": trap["trapId"],
            "chosenOption": trap["correctOption"],
        },
    )
    assert trap_check.status_code == 200
    assert trap_check.json()["isCorrect"] is True


def test_professor_batches_lesson_publish_and_otp_reset(client: TestClient):
    teacher_hdr = _auth_header(client, "teacher_demo_1")
    mandev_hdr = _auth_header(client, "student_demo_1")
    samir_hdr = _auth_header(client, "student_demo_2")

    # Professor lists available students
    st_res = client.get("/api/v1/teacher/students", headers=teacher_hdr)
    assert st_res.status_code == 200
    assert any(s["uid"] == "student_demo_1" for s in st_res.json()["students"])

    # Student cannot create a batch
    forbidden = client.post(
        "/api/v1/batches",
        headers=mandev_hdr,
        json={"name": "Unauthorized Group", "courseId": "course_networks", "studentUids": []},
    )
    assert forbidden.status_code == 403

    # Professor creates a batch with Mandev and gets invite link
    batch_res = client.post(
        "/api/v1/batches",
        headers=teacher_hdr,
        json={
            "name": "MCA 2026 Networks Batch",
            "courseId": "course_networks",
            "studentUids": ["student_demo_1"],
        },
    )
    assert batch_res.status_code == 200
    batch = batch_res.json()
    assert batch["memberCount"] == 1
    assert "code=" in batch["inviteLink"]

    # Professor publishes a lesson targeted to that batch on a brand-new topic
    import base64 as _b64

    lesson_res = client.post(
        "/api/v1/teacher/lessons",
        headers=teacher_hdr,
        json={
            "courseId": "course_networks",
            "topicId": "__new__",
            "newTopicTitle": "Software Defined Networking",
            "title": "SDN Control vs Data Plane",
            "difficulty": "Intermediate",
            "estimatedMinutes": 20,
            "contentMarkdown": "SDN decouples control plane from forwarding devices.",
            "targetBatchId": batch["batchId"],
            "filename": "sdn_notes.txt",
            "mimeType": "text/plain",
            "fileBase64": _b64.b64encode(b"OpenFlow manages flow tables.").decode("ascii"),
        },
    )
    assert lesson_res.status_code == 200
    assert lesson_res.json()["questionsCreated"] >= 3
    published = lesson_res.json()["lesson"]
    assert published["targetBatchId"] == batch["batchId"]
    assert "OpenFlow" in published["contentMarkdown"]

    # Mandev (in batch) gets a topic-specific quiz for BOTH the lessonId AND the new topicId!
    mandev_lesson_quiz = client.get(
        f"/api/v1/assessments/{published['lessonId']}",
        headers=mandev_hdr,
    )
    assert mandev_lesson_quiz.status_code == 200
    lesson_qs = mandev_lesson_quiz.json()["questions"]
    assert len(lesson_qs) >= 3
    assert all(q["topicId"] == published["topicId"] for q in lesson_qs)

    mandev_topic_quiz = client.get(
        f"/api/v1/assessments/{published['topicId']}?courseId=course_networks",
        headers=mandev_hdr,
    )
    assert mandev_topic_quiz.status_code == 200
    assert all(q["topicId"] == published["topicId"] for q in mandev_topic_quiz.json()["questions"])

    # AI generate-quiz with the new topicId (without documentId) also generates from the new topic/lesson!
    topic_gen = client.post(
        "/api/v1/ai/generate-quiz",
        headers=mandev_hdr,
        json={
            "courseId": "course_networks",
            "topicId": published["topicId"],
            "numMcq": 2,
            "numTrueFalse": 1,
            "numFlashcards": 1,
        },
    )
    assert topic_gen.status_code == 200
    assert len(topic_gen.json()["payload"]["mcqs"]) == 2

    # Mandev (in batch) sees the lesson; Samir (not yet in batch) gets 403
    mandev_lessons = client.get("/api/v1/courses/course_networks/lessons", headers=mandev_hdr).json()["lessons"]
    assert any(l["lessonId"] == published["lessonId"] for l in mandev_lessons)
    samir_direct = client.get(f"/api/v1/lessons/{published['lessonId']}", headers=samir_hdr)
    assert samir_direct.status_code == 403

    # Samir joins via invite link URL -> now sees the batch lesson and batch documents!
    join_res = client.post(
        "/api/v1/batches/join",
        headers=samir_hdr,
        json={"inviteCodeOrUrl": batch["inviteLink"]},
    )
    assert join_res.status_code == 200
    assert join_res.json()["joined"] is True
    samir_direct_after = client.get(f"/api/v1/lessons/{published['lessonId']}", headers=samir_hdr)
    assert samir_direct_after.status_code == 200

    # Professor uploads a study file directly to the group -> reflects on student batches & documents!
    up_group = client.post(
        f"/api/v1/batches/{batch['batchId']}/files",
        headers=teacher_hdr,
        json={
            "filename": "BGP_Notes.txt",
            "mimeType": "text/plain",
            "fileBase64": _b64.b64encode(b"BGP uses AS path vector routing.").decode("ascii"),
            "title": "BGP Routing Handout",
        },
    )
    assert up_group.status_code == 200
    assert up_group.json()["uploaded"] is True
    mandev_batches = client.get("/api/v1/batches", headers=mandev_hdr).json()["batches"]
    assert any(
        any(m.get("attachmentFilename") == "BGP_Notes.txt" for m in b.get("materials", []))
        for b in mandev_batches
    )
    samir_docs = client.get("/api/v1/documents", headers=samir_hdr).json()["documents"]
    assert any(d["filename"] == "BGP_Notes.txt" for d in samir_docs)

    # OTP email fallback checks 6-digit code
    otp_req = client.post("/api/v1/auth/forgot-password", json={"email": "mandev@learnmind.edu"})
    assert otp_req.status_code == 200
    assert len(otp_req.json()["demoResetCode"]) == 6


def test_delete_uploaded_note_endpoint(client: TestClient):
    mandev_hdr = _auth_header(client, "student_demo_1")
    samir_hdr = _auth_header(client, "student_demo_2")

    up = client.post(
        "/api/v1/documents/text",
        headers=mandev_hdr,
        json={
            "courseId": "course_networks",
            "filename": "Temp_Note_To_Delete.txt",
            "content": "Temporary study note on BGP routing and Autonomous Systems.",
            "visibility": "private",
        },
    )
    assert up.status_code == 200
    doc_id = up.json()["documentId"]

    # Another student cannot delete Mandev's note
    forbidden = client.delete(f"/api/v1/documents/{doc_id}", headers=samir_hdr)
    assert forbidden.status_code == 403

    # Owner deletes note cleanly
    deleted = client.delete(f"/api/v1/documents/{doc_id}", headers=mandev_hdr)
    assert deleted.status_code == 200
    assert deleted.json()["deleted"] is True

    remaining = client.get("/api/v1/documents", headers=mandev_hdr).json()["documents"]
    assert not any(d["documentId"] == doc_id for d in remaining)


def test_resilient_repository_falls_back_on_firestore_quota(tmp_path):
    from app.core.config import DEFAULT_SCHEMA_PATH, DEFAULT_SEED_PATH
    from app.db.resilient_repo import ResilientRepository
    from app.db.sqlite_repo import SQLiteRepository

    class _QuotaFailingPrimary(SQLiteRepository):
        def get_user(self, uid: str):
            raise RuntimeError("429 Quota exceeded.")

    fallback = SQLiteRepository(str(tmp_path / "fallback.db"), str(DEFAULT_SCHEMA_PATH))
    repo = ResilientRepository(
        primary=_QuotaFailingPrimary(str(tmp_path / "unused.db"), str(DEFAULT_SCHEMA_PATH)),
        fallback=fallback,
        seed_path=str(DEFAULT_SEED_PATH),
    )
    repo.initialize()
    user = repo.get_user("student_demo_1")
    assert user is not None
    assert user["displayName"] == "Mandev"
