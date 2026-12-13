"""Application configuration for LEARNMIND AI FastAPI backend."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path


ROOT_DIR = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]
DEFAULT_SQLITE_PATH = ROOT_DIR / "database" / "learnmind_local.db"
DEFAULT_SCHEMA_PATH = ROOT_DIR / "database" / "schema.sql"
DEFAULT_SEED_PATH = ROOT_DIR / "database" / "seed_data.json"


def _load_dotenv_file(env_path: Path) -> None:
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key and value:
            os.environ.setdefault(key, value)


_load_dotenv_file(BACKEND_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    app_name: str = "LEARNMIND AI API"
    app_version: str = "1.0.0"
    app_env: str = field(default_factory=lambda: os.getenv("APP_ENV", "local"))
    db_backend: str = field(default_factory=lambda: os.getenv("DB_BACKEND", "sqlite"))
    sqlite_path: str = field(
        default_factory=lambda: os.getenv("SQLITE_PATH", str(DEFAULT_SQLITE_PATH))
    )
    schema_path: str = field(
        default_factory=lambda: os.getenv("SCHEMA_PATH", str(DEFAULT_SCHEMA_PATH))
    )
    seed_path: str = field(
        default_factory=lambda: os.getenv("SEED_PATH", str(DEFAULT_SEED_PATH))
    )
    firebase_project_id: str = field(
        default_factory=lambda: os.getenv("FIREBASE_PROJECT_ID", "adaptive-learning-16402")
    )
    allow_dev_auth: bool = field(
        default_factory=lambda: os.getenv("ALLOW_DEV_AUTH", "true").lower() == "true"
    )
    dev_jwt_secret: str = field(
        default_factory=lambda: os.getenv("DEV_JWT_SECRET", "learnmind-local-dev-secret-change-in-prod")
    )
    max_upload_bytes: int = field(
        default_factory=lambda: int(os.getenv("MAX_UPLOAD_BYTES", str(15 * 1024 * 1024)))
    )
    ai_rate_limit_per_min: int = field(
        default_factory=lambda: int(os.getenv("AI_RATE_LIMIT_PER_MIN", "30"))
    )
    default_prerequisite_threshold: float = field(
        default_factory=lambda: float(os.getenv("DEFAULT_PREREQ_THRESHOLD", "0.70"))
    )
    gemini_api_key: str = field(default_factory=lambda: os.getenv("GEMINI_API_KEY", ""))
    openai_api_key: str = field(default_factory=lambda: os.getenv("OPENAI_API_KEY", ""))
    smtp_host: str = field(default_factory=lambda: os.getenv("SMTP_HOST", ""))
    smtp_port: int = field(default_factory=lambda: int(os.getenv("SMTP_PORT", "587")))
    smtp_user: str = field(default_factory=lambda: os.getenv("SMTP_USER", ""))
    smtp_pass: str = field(default_factory=lambda: os.getenv("SMTP_PASS", ""))
    smtp_from: str = field(default_factory=lambda: os.getenv("SMTP_FROM", os.getenv("SMTP_USER", "")))
    cors_origins: tuple[str, ...] = (
        "http://localhost:8081",
        "http://localhost:19006",
        "http://localhost:3000",
        "http://127.0.0.1:8081",
        "http://127.0.0.1:19006",
    )


def get_settings() -> Settings:
    _load_dotenv_file(BACKEND_DIR / ".env")
    return Settings()
