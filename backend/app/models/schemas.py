"""Pydantic schemas aligned with Sections 7, 8, 9, and 11 of LEARNMIND AI docs."""

from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


UserRole = Literal["student", "teacher", "admin"]
RecallRating = Literal["Again", "Hard", "Good", "Easy"]
ExplanationLevel = Literal["beginner", "intermediate", "advanced"]
QuestionType = Literal["mcq", "true_false", "short_answer"]
EventType = Literal[
    "lesson_viewed",
    "lesson_completed",
    "quiz_answer_submitted",
    "flashcard_reviewed",
    "recommendation_accepted",
    "recommendation_skipped",
    "tutor_question_asked",
]


class UserPreferences(BaseModel):
    collectConfidence: bool = True
    explanationLevel: ExplanationLevel = "intermediate"
    dailyGoalMinutes: int = Field(default=30, ge=5, le=480)


class UserConsent(BaseModel):
    analytics: bool = True
    researchExport: bool = False
    updatedAt: str = ""


class UserProfile(BaseModel):
    uid: str
    email: str
    displayName: str
    role: UserRole = "student"
    assignedCourseIds: List[str] = Field(default_factory=list)
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    consent: UserConsent = Field(default_factory=UserConsent)
    createdAt: str = ""
    updatedAt: str = ""


class UpdatePreferencesRequest(BaseModel):
    collectConfidence: Optional[bool] = None
    explanationLevel: Optional[ExplanationLevel] = None
    dailyGoalMinutes: Optional[int] = Field(default=None, ge=5, le=480)
    analyticsConsent: Optional[bool] = None
    researchExportConsent: Optional[bool] = None


class DevLoginRequest(BaseModel):
    uid: str = Field(min_length=2, max_length=128)


class EmailLoginRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=4, max_length=128)


class RegisterRequest(BaseModel):
    displayName: str = Field(min_length=2, max_length=80)
    email: str = Field(min_length=3, max_length=160)
    password: str = Field(min_length=6, max_length=128)
    role: Literal["student", "teacher"] = "student"


class ForgotPasswordRequest(BaseModel):
    email: str = Field(min_length=3, max_length=160)
    resetCode: Optional[str] = None
    newPassword: Optional[str] = Field(default=None, min_length=6, max_length=128)


class LearningEventCreate(BaseModel):
    eventType: EventType
    courseId: Optional[str] = None
    topicId: Optional[str] = None
    lessonId: Optional[str] = None
    questionId: Optional[str] = None
    isCorrect: Optional[bool] = None
    responseTimeMs: Optional[int] = Field(default=None, ge=0, le=3_600_000)
    attemptNumber: Optional[int] = Field(default=None, ge=1, le=100)
    confidence: Optional[int] = Field(default=None, ge=1, le=5)
    recallRating: Optional[RecallRating] = None
    clientOccurredAt: Optional[str] = None
    idempotencyKey: str = Field(min_length=4, max_length=128)
    schemaVersion: int = Field(default=1, ge=1)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class LearningEventResponse(BaseModel):
    eventId: str
    uid: str
    eventType: str
    courseId: Optional[str] = None
    topicId: Optional[str] = None
    lessonId: Optional[str] = None
    questionId: Optional[str] = None
    isCorrect: Optional[bool] = None
    responseTimeMs: Optional[int] = None
    attemptNumber: Optional[int] = None
    confidence: Optional[int] = None
    recallRating: Optional[str] = None
    clientOccurredAt: Optional[str] = None
    occurredAt: str
    idempotencyKey: str
    schemaVersion: int
    deduplicated: bool = False
    updatedMastery: Optional[float] = None


class AssessmentAnswerItem(BaseModel):
    questionId: str
    answer: str
    responseTimeMs: Optional[int] = Field(default=None, ge=0, le=3_600_000)
    confidence: Optional[int] = Field(default=None, ge=1, le=5)
    optionSwitches: Optional[int] = Field(default=0, ge=0, le=100)


class AssessmentSubmitRequest(BaseModel):
    courseId: Optional[str] = None
    topicId: Optional[str] = None
    idempotencyKey: Optional[str] = Field(default=None, min_length=4, max_length=128)
    answers: List[AssessmentAnswerItem] = Field(min_length=1, max_length=100)


class AssessmentQuestionFeedback(BaseModel):
    questionId: str
    topicId: str
    isCorrect: bool
    submittedAnswer: str
    correctAnswer: str
    explanation: str
    updatedMastery: float


class AssessmentSubmitResponse(BaseModel):
    attemptId: str
    assessmentId: str
    score: float
    correctCount: int
    totalCount: int
    submittedAt: str
    results: List[AssessmentQuestionFeedback]
    disclaimer: str = "Mastery estimates reflect probabilistic BKT updates, not final grades."


class RecommendationSignals(BaseModel):
    masteryEstimate: float
    threshold: float
    dueReview: bool


class RecommendationResponse(BaseModel):
    activityId: str
    type: Literal[
        "due_review",
        "prerequisite_review",
        "topic_practice",
        "new_lesson",
        "challenge",
    ]
    topicId: str
    courseId: Optional[str] = None
    lessonId: Optional[str] = None
    title: str
    estimatedMinutes: int
    reason: str
    signals: RecommendationSignals
    modelVersion: str = "adaptive-policy-v1"
    alternatives: List[Dict[str, Any]] = Field(default_factory=list)


class TutorChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=4000)
    courseId: Optional[str] = None
    topicId: Optional[str] = None
    documentId: Optional[str] = None
    explanationLevel: ExplanationLevel = "intermediate"
    mode: Literal["grounded", "assistant"] = "grounded"
    history: List[Dict[str, str]] = Field(default_factory=list, max_length=20)
    apiKey: Optional[str] = Field(default=None, max_length=256)


class TutorSourceRef(BaseModel):
    documentId: str
    filename: str
    chunkId: str
    pageOrSlide: str
    excerpt: str
    score: float


class TutorChatResponse(BaseModel):
    answer: str
    grounded: bool
    insufficientEvidence: bool
    sources: List[TutorSourceRef]
    topicId: Optional[str] = None
    masteryEstimate: Optional[float] = None
    modelVersion: str


class GenerateQuizRequest(BaseModel):
    documentId: Optional[str] = None
    courseId: str = "course_networks"
    topicId: Optional[str] = None
    prompt: Optional[str] = Field(default=None, max_length=2000)
    numMcq: int = Field(default=3, ge=1, le=10)
    numTrueFalse: int = Field(default=2, ge=0, le=10)
    numFlashcards: int = Field(default=3, ge=0, le=10)
    apiKey: Optional[str] = Field(default=None, max_length=256)


class TextDocumentUploadRequest(BaseModel):
    filename: str = Field(default="study_notes.txt", min_length=1, max_length=160)
    content: str = Field(min_length=10, max_length=500_000)
    courseId: str = "course_networks"
    topicId: Optional[str] = None
    visibility: Literal["private", "course"] = "private"


class Base64DocumentUploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mimeType: str = Field(default="application/octet-stream", max_length=160)
    base64Content: str = Field(min_length=1, max_length=25_000_000)
    courseId: str = "course_networks"
    topicId: Optional[str] = None
    visibility: Literal["private", "course"] = "private"


class ReviewGenerationRequest(BaseModel):
    decision: Literal["approved", "rejected"]
    notes: str = ""


class FlashcardReviewRequest(BaseModel):
    rating: RecallRating
    responseTimeMs: Optional[int] = Field(default=None, ge=0, le=3_600_000)


class StudyPlanCreateRequest(BaseModel):
    title: str = Field(min_length=2, max_length=120)
    examDate: str = Field(min_length=8, max_length=40)
    dailyMinutes: int = Field(default=45, ge=15, le=480)
    courseIds: List[str] = Field(min_length=1, max_length=10)
    priorityTopicIds: List[str] = Field(default_factory=list)


class StudyPlanRecalculateRequest(BaseModel):
    completedTaskIds: List[str] = Field(default_factory=list)
    missedTaskIds: List[str] = Field(default_factory=list)
    dailyMinutes: Optional[int] = Field(default=None, ge=15, le=480)


SimulationActionType = Literal[
    "pass_quiz",
    "fail_quiz",
    "master_topic",
    "reset_topic",
    "scenario_choice",
]


class SimulationActionItem(BaseModel):
    topicId: str
    actionType: SimulationActionType
    scenarioId: Optional[str] = None
    choiceId: Optional[str] = None


class BranchSimulationRequest(BaseModel):
    courseId: str
    mode: Literal["from_twin", "fresh_baseline"] = "from_twin"
    actions: List[SimulationActionItem] = Field(default_factory=list, max_length=50)


class SyllabusGapRequest(BaseModel):
    courseId: Optional[str] = None


class ExamForecastSimulateRequest(BaseModel):
    courseId: Optional[str] = "course_networks"
    daysUntilExam: int = Field(default=7, ge=0, le=60)
    practiceTopicIds: List[str] = Field(default_factory=list, max_length=10)


class VivaPromptRequest(BaseModel):
    topicId: Optional[str] = None
    questionId: Optional[str] = None
    submittedAnswer: Optional[str] = None


class VivaEvaluateRequest(BaseModel):
    vivaPrompt: str = Field(min_length=3, max_length=2000)
    studentResponse: str = Field(min_length=1, max_length=4000)
    topicId: Optional[str] = None
    questionId: Optional[str] = None


class ClassTrapCheckRequest(BaseModel):
    courseId: str = "course_networks"
    trapId: str
    chosenOption: str


class BatchCreateRequest(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    courseId: Optional[str] = Field(default=None, max_length=80)
    studentUids: List[str] = Field(default_factory=list, max_length=200)


class BatchMembersRequest(BaseModel):
    addUids: List[str] = Field(default_factory=list, max_length=100)
    addEmails: List[str] = Field(default_factory=list, max_length=100)
    removeUids: List[str] = Field(default_factory=list, max_length=100)


class BatchJoinRequest(BaseModel):
    inviteCodeOrUrl: str = Field(min_length=3, max_length=300)


class TeacherLessonCreateRequest(BaseModel):
    courseId: str = Field(min_length=2, max_length=80)
    topicId: Optional[str] = None
    newTopicTitle: Optional[str] = Field(default=None, max_length=120)
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=500)
    difficulty: Literal["Beginner", "Intermediate", "Advanced"] = "Intermediate"
    estimatedMinutes: int = Field(default=15, ge=5, le=180)
    contentMarkdown: str = Field(default="", max_length=40000)
    checkpoints: List[str] = Field(default_factory=list, max_length=10)
    targetBatchId: Optional[str] = None
    targetStudentUids: List[str] = Field(default_factory=list, max_length=200)
    filename: Optional[str] = None
    mimeType: Optional[str] = None
    fileBase64: Optional[str] = None


class BatchFileUploadRequest(BaseModel):
    filename: str = Field(min_length=1, max_length=255)
    mimeType: str = "application/octet-stream"
    fileBase64: str = Field(min_length=1)
    title: Optional[str] = Field(default=None, max_length=160)
    topicId: Optional[str] = None

