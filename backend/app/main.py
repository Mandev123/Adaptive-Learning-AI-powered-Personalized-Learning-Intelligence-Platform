"""FastAPI application entrypoint for LEARNMIND AI backend."""

from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_v1_router
from app.core.auth import get_repo
from app.core.config import Settings, get_settings
from app.core.errors import register_exception_handlers
from app.db.base import DatabaseRepository
from app.db.firestore_repo import FirestoreRepository
from app.db.resilient_repo import ResilientRepository
from app.db.seed import seed_database
from app.db.sqlite_repo import SQLiteRepository


def create_repository(settings: Settings) -> DatabaseRepository:
    sqlite_repo = SQLiteRepository(settings.sqlite_path, settings.schema_path)
    if settings.db_backend == "firestore":
        primary = FirestoreRepository(settings.firebase_project_id)
        repo: DatabaseRepository = ResilientRepository(
            primary=primary,
            fallback=sqlite_repo,
            seed_path=settings.seed_path,
        )
        repo.initialize()
    else:
        repo = sqlite_repo
        repo.initialize()
        seed_database(repo, settings.seed_path)
    return repo


def create_app(
    settings: Settings | None = None,
    repo_override: DatabaseRepository | None = None,
) -> FastAPI:
    active_settings = settings or get_settings()
    repo_state: dict[str, DatabaseRepository] = {}

    def _resolve_repo() -> DatabaseRepository:
        if "repo" not in repo_state:
            repo_state["repo"] = repo_override or create_repository(active_settings)
        return repo_state["repo"]

    @asynccontextmanager
    async def lifespan(_app: FastAPI):
        _resolve_repo()
        yield

    app = FastAPI(
        title=active_settings.app_name,
        version=active_settings.app_version,
        description="LEARNMIND AI Adaptive Learning Backend (FastAPI + Digital Twin + BKT + RAG)",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(active_settings.cors_origins) + ["*"],
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    register_exception_handlers(app)
    app.dependency_overrides[get_settings] = lambda: active_settings
    app.dependency_overrides[get_repo] = _resolve_repo
    app.include_router(api_v1_router)

    @app.get("/health", tags=["health"])
    def health() -> dict[str, str]:
        return {
            "status": "ok",
            "service": active_settings.app_name,
            "dbBackend": active_settings.db_backend,
            "env": active_settings.app_env,
        }

    return app


app = create_app()
