"""Shared Firebase Admin SDK initialization supporting file, JSON, or base64 env vars."""

from __future__ import annotations

import base64
import json
import os


def ensure_firebase_app(project_id: str) -> None:
    import firebase_admin
    from firebase_admin import credentials

    if firebase_admin._apps:
        return

    b64_val = os.getenv("FIREBASE_SERVICE_ACCOUNT_B64", "").strip()
    raw_json = os.getenv("FIREBASE_SERVICE_ACCOUNT_JSON", "").strip()

    if b64_val:
        info = json.loads(base64.b64decode(b64_val).decode("utf-8"))
        cred = credentials.Certificate(info)
        firebase_admin.initialize_app(cred, {"projectId": project_id or info.get("project_id", "")})
        return

    if raw_json:
        info = json.loads(raw_json)
        cred = credentials.Certificate(info)
        firebase_admin.initialize_app(cred, {"projectId": project_id or info.get("project_id", "")})
        return

    firebase_admin.initialize_app(options={"projectId": project_id})
