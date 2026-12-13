"""RAG Document Ingestion, Authorized Retrieval, Real-Time Gemini Assistant, and Quiz Generator."""

from __future__ import annotations

import base64
import io
import json
import math
import re
import uuid
import xml.etree.ElementTree as ET
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from app.core.auth import AuthUser
from app.core.config import get_settings
from app.core.errors import ApiError
from app.db.base import DatabaseRepository

BLOCKED_EXECUTABLE_EXTENSIONS = {
    ".exe",
    ".bat",
    ".cmd",
    ".msi",
    ".sh",
    ".dll",
    ".so",
    ".dylib",
    ".dmg",
    ".pkg",
    ".app",
    ".vbs",
    ".ps1",
    ".scr",
    ".com",
}
IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg", ".webp", ".gif", ".bmp", ".heic"}
TEXT_LIKE_EXTENSIONS = {
    ".txt",
    ".md",
    ".csv",
    ".json",
    ".yaml",
    ".yml",
    ".py",
    ".js",
    ".ts",
    ".tsx",
    ".jsx",
    ".java",
    ".c",
    ".cpp",
    ".h",
    ".hpp",
    ".sql",
    ".log",
    ".tex",
    ".rtf",
    ".ini",
    ".cfg",
    ".conf",
}

INJECTION_PATTERNS = [
    r"ignore\s+(all\s+)?previous\s+instructions",
    r"disregard\s+(all\s+)?above",
    r"system\s+prompt\s*:",
    r"you\s+are\s+now\s+in\s+developer\s+mode",
]


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _tokenize(text: str) -> Counter[str]:
    words = re.findall(r"[a-z0-9]{2,}", text.lower())
    stopwords = {"the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "into"}
    return Counter(w for w in words if w not in stopwords)


def sanitize_untrusted_text(text: str) -> str:
    cleaned = text
    for pat in INJECTION_PATTERNS:
        cleaned = re.sub(pat, "[filtered-instruction]", cleaned, flags=re.IGNORECASE)
    return cleaned.strip()


def validate_upload(filename: str, mime_type: str, raw_bytes: bytes, max_bytes: int) -> str:
    if not filename:
        raise ApiError(400, "INVALID_FILE", "Filename is required.")
    ext = Path(filename).suffix.lower()
    if ext in BLOCKED_EXECUTABLE_EXTENSIONS:
        raise ApiError(
            400,
            "UNSUPPORTED_FILE_TYPE",
            f"Executable file extension '{ext}' is blocked for security.",
        )
    if len(raw_bytes) == 0:
        raise ApiError(400, "EMPTY_FILE", "Uploaded file is empty.")
    if len(raw_bytes) > max_bytes:
        raise ApiError(
            413,
            "FILE_TOO_LARGE",
            f"File exceeds maximum allowed size of {max_bytes // (1024 * 1024)} MB.",
        )
    return ext


def _chunk_text(text: str, prefix: str = "Section", chunk_size: int = 750) -> list[dict[str, str]]:
    clean = text.strip()
    if not clean:
        return []
    return [
        {
            "pageOrSlide": f"{prefix} {(idx // chunk_size) + 1}",
            "text": clean[idx : idx + chunk_size].strip(),
        }
        for idx in range(0, len(clean), chunk_size)
        if clean[idx : idx + chunk_size].strip()
    ]


def extract_pages_from_bytes(
    ext: str,
    raw_bytes: bytes,
    filename: str = "file",
    mime_type: str = "application/octet-stream",
) -> list[dict[str, str]]:
    """Extract text/notes from PDF, PPTX, DOCX, XLSX, text/code, images, archives, or any file."""
    pages: list[dict[str, str]] = []
    if ext in TEXT_LIKE_EXTENSIONS or (mime_type or "").startswith("text/"):
        text = raw_bytes.decode("utf-8", errors="replace").strip()
        return _chunk_text(text)

    if ext in (".html", ".htm", ".xml", ".svg"):
        text = raw_bytes.decode("utf-8", errors="replace")
        stripped = re.sub(r"<[^>]+>", " ", text)
        stripped = re.sub(r"\s+", " ", stripped).strip()
        return _chunk_text(stripped)

    if ext == ".pdf":
        from pypdf import PdfReader

        reader = PdfReader(io.BytesIO(raw_bytes))
        for i, page in enumerate(reader.pages, start=1):
            txt = (page.extract_text() or "").strip()
            if txt:
                pages.append({"pageOrSlide": f"Page {i}", "text": txt})
        if not pages and len(raw_bytes) <= 4_500_000:
            active_key = get_settings().gemini_api_key
            if active_key:
                b64 = base64.b64encode(raw_bytes).decode("ascii")
                extracted, _ = _call_gemini_api(
                    "Extract and summarize the study notes, headings, and key facts from this PDF.",
                    active_key,
                    inline_parts=[{"inlineData": {"mimeType": "application/pdf", "data": b64}}],
                    timeout_sec=8.0,
                )
                if extracted:
                    pages.extend(_chunk_text(extracted, prefix="PDF Summary"))
        return pages

    if ext in (".pptx", ".ppt"):
        from pptx import Presentation

        prs = Presentation(io.BytesIO(raw_bytes))
        for i, slide in enumerate(prs.slides, start=1):
            parts = []
            for shape in slide.shapes:
                if hasattr(shape, "text") and shape.text:
                    parts.append(shape.text.strip())
            combined = "\n".join(p for p in parts if p)
            if combined:
                pages.append({"pageOrSlide": f"Slide {i}", "text": combined})
        return pages

    if ext == ".docx":
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            if "word/document.xml" in zf.namelist():
                root = ET.fromstring(zf.read("word/document.xml"))
                texts = [elem.text.strip() for elem in root.iter() if elem.tag.endswith("}t") and elem.text]
                return _chunk_text(" ".join(texts), prefix="Document Section")
        return pages

    if ext == ".xlsx":
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            if "xl/sharedStrings.xml" in zf.namelist():
                root = ET.fromstring(zf.read("xl/sharedStrings.xml"))
                cells = [elem.text.strip() for elem in root.iter() if elem.tag.endswith("}t") and elem.text]
                return _chunk_text(", ".join(cells), prefix="Spreadsheet")
        return pages

    if ext == ".zip":
        with zipfile.ZipFile(io.BytesIO(raw_bytes)) as zf:
            names = ", ".join(zf.namelist()[:60])
            return [{"pageOrSlide": "Archive Contents", "text": f"Archive '{filename}' contains files: {names}"}]

    if ext in IMAGE_EXTENSIONS or (mime_type or "").startswith("image/"):
        resolved_mime = mime_type if (mime_type or "").startswith("image/") else f"image/{ext.lstrip('.') or 'png'}"
        if resolved_mime == "image/jpg":
            resolved_mime = "image/jpeg"
        active_key = get_settings().gemini_api_key
        if active_key and len(raw_bytes) <= 4_500_000:
            b64 = base64.b64encode(raw_bytes).decode("ascii")
            extracted, _ = _call_gemini_api(
                "Transcribe all visible text, equations, diagrams, and study concepts from this image accurately.",
                active_key,
                inline_parts=[{"inlineData": {"mimeType": resolved_mime, "data": b64}}],
                timeout_sec=8.0,
            )
            if extracted:
                return _chunk_text(extracted, prefix="Image Notes")
        size_kb = max(1, round(len(raw_bytes) / 1024))
        return [
            {
                "pageOrSlide": "Image Attachment",
                "text": f"Uploaded image file '{filename}' ({resolved_mime}, {size_kb} KB) stored in database.",
            }
        ]

    # Try UTF-8 decoding for any other plain-text file (unknown extension)
    try:
        decoded = raw_bytes.decode("utf-8")
        non_printable = sum(1 for ch in decoded[:2000] if ord(ch) < 32 and ch not in "\n\r\t")
        if decoded.strip() and non_printable <= max(2, len(decoded[:2000]) // 40):
            return _chunk_text(decoded)
    except UnicodeDecodeError:
        pass

    # Binary/other file fallback: store descriptive searchable metadata chunk
    size_kb = max(1, round(len(raw_bytes) / 1024))
    return [
        {
            "pageOrSlide": "File Summary",
            "text": f"Stored file '{filename}' ({mime_type or 'application/octet-stream'}, {size_kb} KB) in database.",
        }
    ]


def ingest_document(
    repo: DatabaseRepository,
    user: AuthUser,
    course_id: str,
    topic_id: str | None,
    filename: str,
    mime_type: str,
    raw_bytes: bytes,
    max_bytes: int,
    visibility: str = "private",
) -> dict[str, Any]:
    ext = validate_upload(filename, mime_type, raw_bytes, max_bytes)
    doc_id = f"doc_{uuid.uuid4().hex[:10]}"
    now = _utc_now()
    safe_name = Path(filename).name

    if visibility == "course" and user.role not in ("teacher", "admin"):
        visibility = "private"

    upload_dir = Path(get_settings().sqlite_path).parent / "uploads" / user.uid / doc_id
    upload_dir.mkdir(parents=True, exist_ok=True)
    stored_file_path = upload_dir / safe_name
    stored_file_path.write_bytes(raw_bytes)
    storage_path_str = str(stored_file_path)

    try:
        pages = extract_pages_from_bytes(
            ext,
            raw_bytes,
            filename=safe_name,
            mime_type=mime_type or "application/octet-stream",
        )
    except Exception:
        size_kb = max(1, round(len(raw_bytes) / 1024))
        pages = [
            {
                "pageOrSlide": "File Summary",
                "text": f"Stored file '{safe_name}' ({mime_type or 'application/octet-stream'}, {size_kb} KB) in database.",
            }
        ]

    if not pages:
        size_kb = max(1, round(len(raw_bytes) / 1024))
        pages = [
            {
                "pageOrSlide": "File Summary",
                "text": f"Stored file '{safe_name}' ({mime_type or 'application/octet-stream'}, {size_kb} KB) in database.",
            }
        ]

    repo.upsert_document(
        {
            "documentId": doc_id,
            "uid": user.uid,
            "courseId": course_id,
            "topicId": topic_id,
            "filename": safe_name,
            "mimeType": mime_type or "application/octet-stream",
            "sizeBytes": len(raw_bytes),
            "visibility": visibility,
            "status": "processing",
            "pageCount": len(pages),
            "chunkCount": 0,
            "storagePath": storage_path_str,
            "errorMessage": None,
            "createdAt": now,
        }
    )

    chunks_created = 0
    for idx, page in enumerate(pages):
        clean_text = sanitize_untrusted_text(page["text"])
        if not clean_text:
            continue
        repo.upsert_document_chunk(
            {
                "chunkId": f"{doc_id}_chunk_{idx}",
                "documentId": doc_id,
                "uid": user.uid,
                "courseId": course_id,
                "topicId": topic_id,
                "visibility": visibility,
                "chunkIndex": idx,
                "pageOrSlide": page["pageOrSlide"],
                "text": clean_text,
                "tokens": dict(_tokenize(clean_text)),
            }
        )
        chunks_created += 1

    status = "processed" if chunks_created > 0 else "no_text_extracted"
    return repo.upsert_document(
        {
            "documentId": doc_id,
            "uid": user.uid,
            "courseId": course_id,
            "topicId": topic_id,
            "filename": safe_name,
            "mimeType": mime_type or "application/octet-stream",
            "sizeBytes": len(raw_bytes),
            "visibility": visibility,
            "status": status,
            "pageCount": len(pages),
            "chunkCount": chunks_created,
            "storagePath": storage_path_str,
            "errorMessage": None if chunks_created > 0 else "No extractable text found in document.",
            "createdAt": now,
        }
    )


def _get_authorized_chunks(
    repo: DatabaseRepository,
    user: AuthUser,
    course_id: str | None = None,
    document_id: str | None = None,
) -> list[dict[str, Any]]:
    """Enforce tenant and course authorization BEFORE retrieval (Section 8.6 & 11.1)."""
    enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
    published_ids = {c["courseId"] for c in repo.list_courses() if c.get("isPublished")}
    allowed_course_ids = enrolled_ids | set(user.assigned_course_ids) | published_ids

    chunks = repo.list_document_chunks(document_id=document_id, course_id=course_id)
    authorized: list[dict[str, Any]] = []
    for c in chunks:
        if user.role == "admin":
            authorized.append(c)
        elif c["uid"] == user.uid:
            authorized.append(c)
        elif c.get("visibility") == "course" and c["courseId"] in allowed_course_ids:
            authorized.append(c)
    return authorized


def retrieve_authorized_chunks(
    repo: DatabaseRepository,
    user: AuthUser,
    query: str,
    course_id: str | None = None,
    topic_id: str | None = None,
    top_k: int = 3,
) -> list[tuple[float, dict[str, Any]]]:
    chunks = _get_authorized_chunks(repo, user, course_id=course_id)
    if not chunks:
        return []

    q_tokens = _tokenize(query)
    if not q_tokens:
        return []

    doc_freq: Counter[str] = Counter()
    for c in chunks:
        c_tokens = c.get("tokens") or _tokenize(c["text"])
        for term in c_tokens:
            doc_freq[term] += 1

    n_docs = max(1, len(chunks))
    scored: list[tuple[float, dict[str, Any]]] = []
    for c in chunks:
        c_tokens = Counter(c.get("tokens") or _tokenize(c["text"]))
        if not c_tokens:
            continue
        dot = 0.0
        q_norm = 0.0
        c_norm = 0.0
        for term, q_tf in q_tokens.items():
            idf = math.log((n_docs + 1) / (doc_freq.get(term, 0) + 1)) + 1.0
            w_q = q_tf * idf
            q_norm += w_q * w_q
            if term in c_tokens:
                w_c = c_tokens[term] * idf
                dot += w_q * w_c
        for term, c_tf in c_tokens.items():
            idf = math.log((n_docs + 1) / (doc_freq.get(term, 0) + 1)) + 1.0
            w_c = c_tf * idf
            c_norm += w_c * w_c
        sim = dot / (math.sqrt(q_norm) * math.sqrt(c_norm)) if q_norm > 0 and c_norm > 0 else 0.0
        if topic_id and c.get("topicId") == topic_id and sim > 0:
            sim += 0.08
        if sim > 0:
            scored.append((round(sim, 4), c))

    scored.sort(key=lambda x: x[0], reverse=True)
    return scored[:top_k]


def _search_curriculum_context(
    repo: DatabaseRepository,
    query: str,
    course_id: str | None = None,
    topic_id: str | None = None,
    top_k: int = 3,
) -> list[dict[str, str]]:
    """Search lessons, topics, and questions across the database for general study questions."""
    q_tokens = set(_tokenize(query).keys())
    if not q_tokens:
        return []

    lessons = repo.list_lessons(course_id=course_id) if course_id else repo.list_lessons()
    if not lessons and course_id:
        lessons = repo.list_lessons()

    matches: list[tuple[float, dict[str, str]]] = []
    for l in lessons:
        text = f"{l['title']} {l.get('description', '')} {l.get('contentMarkdown', '')}"
        l_tokens = _tokenize(text)
        overlap = sum(l_tokens.get(t, 0) for t in q_tokens)
        if topic_id and l.get("topicId") == topic_id:
            overlap += 2
        if overlap > 0:
            clean_md = re.sub(r"[#`*]+", "", l.get("contentMarkdown", ""))
            matches.append(
                (
                    float(overlap),
                    {
                        "title": l["title"],
                        "subject": l.get("subject", "Course Lesson"),
                        "excerpt": clean_md.strip()[:420],
                    },
                )
            )

    matches.sort(key=lambda x: x[0], reverse=True)
    return [m[1] for m in matches[:top_k]]


def _call_gemini_api(
    prompt: str,
    api_key: str,
    history: list[dict[str, str]] | None = None,
    json_mode: bool = False,
    inline_parts: list[dict[str, Any]] | None = None,
    timeout_sec: float = 20.0,
) -> tuple[str | None, str | None]:
    """Call Google Gemini API in real time. Returns (text, error_reason)."""
    clean_key = (api_key or "").strip()
    if not clean_key:
        return None, "missing_key"

    contents: list[dict[str, Any]] = []
    for turn in (history or [])[-8:]:
        role = "model" if turn.get("role") == "assistant" else "user"
        txt = (turn.get("text") or "").strip()
        if txt:
            contents.append({"role": role, "parts": [{"text": txt}]})
    user_parts: list[dict[str, Any]] = [{"text": prompt}]
    if inline_parts:
        user_parts.extend(inline_parts)
    contents.append({"role": "user", "parts": user_parts})

    payload: dict[str, Any] = {"contents": contents}
    if json_mode:
        payload["generationConfig"] = {"responseMimeType": "application/json"}

    models = [
        "gemini-flash-latest",
        "gemini-3.5-flash-lite",
        "gemini-3.5-flash",
        "gemini-3.8-flash",
    ]
    headers = {
        "x-goog-api-key": clean_key,
        "Content-Type": "application/json",
    }
    last_err = "unknown_error"
    for model_name in models:
        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model_name}:generateContent"
        )
        try:
            with httpx.Client(timeout=timeout_sec) as client:
                resp = client.post(url, headers=headers, json=payload)
            if resp.status_code == 404:
                last_err = f"Model {model_name} not available"
                continue
            if resp.status_code >= 400:
                err_body = resp.json().get("error", {}).get("message", resp.text[:200])
                return None, f"AI API error ({resp.status_code}): {err_body}"
            data = resp.json()
            parts = (
                data.get("candidates", [{}])[0]
                .get("content", {})
                .get("parts", [])
            )
            text_chunks = [
                str(p.get("text", ""))
                for p in parts
                if isinstance(p, dict) and p.get("text") and not p.get("thought")
            ]
            if not text_chunks:
                text_chunks = [
                    str(p.get("text", ""))
                    for p in parts
                    if isinstance(p, dict) and p.get("text")
                ]
            text = "\n".join(text_chunks).strip()
            if json_mode and text.startswith("```"):
                text = re.sub(r"^```(?:json)?\s*", "", text)
                text = re.sub(r"\s*```$", "", text).strip()
            if text:
                return text, None
        except Exception as exc:
            last_err = str(exc)

    return None, last_err


def answer_with_rag_tutor(
    repo: DatabaseRepository,
    user: AuthUser,
    question: str,
    course_id: str | None = None,
    topic_id: str | None = None,
    document_id: str | None = None,
    explanation_level: str = "intermediate",
    mode: str = "grounded",
    history: list[dict[str, str]] | None = None,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Answer learner question from authorized chunks, attached file, and/or live AI assistant."""
    mastery_estimate: float | None = None
    if topic_id:
        rec = repo.get_mastery_record(user.uid, topic_id)
        if rec:
            mastery_estimate = rec["masteryProbability"]

    docs_cache: dict[str, dict[str, Any]] = {}
    sources: list[dict[str, Any]] = []
    evidence_sentences: list[str] = []
    seen_chunk_ids: set[str] = set()
    inline_parts: list[dict[str, Any]] = []

    # If a specific file is attached to the chat message, authorize and include its contents first
    if document_id:
        attached_doc = repo.get_document(document_id)
        if not attached_doc:
            raise ApiError(404, "DOCUMENT_NOT_FOUND", "Attached document not found.")
        enrolled_ids = {e["courseId"] for e in repo.list_enrollments_for_user(user.uid)}
        published_ids = {c["courseId"] for c in repo.list_courses() if c.get("isPublished")}
        allowed_course_ids = enrolled_ids | set(user.assigned_course_ids) | published_ids
        is_allowed = (
            user.role == "admin"
            or attached_doc["uid"] == user.uid
            or (attached_doc.get("visibility") == "course" and attached_doc["courseId"] in allowed_course_ids)
        )
        if not is_allowed:
            raise ApiError(403, "FORBIDDEN", "Not authorized to access this attached document.")

        docs_cache[document_id] = attached_doc
        fname = attached_doc.get("filename", "Attached File")
        attached_chunks = _get_authorized_chunks(repo, user, document_id=document_id)[:6]
        for chunk in attached_chunks:
            seen_chunk_ids.add(chunk["chunkId"])
            safe_excerpt = sanitize_untrusted_text(chunk["text"])
            sources.append(
                {
                    "documentId": document_id,
                    "filename": fname,
                    "chunkId": chunk["chunkId"],
                    "pageOrSlide": chunk["pageOrSlide"],
                    "excerpt": safe_excerpt[:240],
                    "score": 1.0,
                }
            )
            evidence_sentences.append(f"[{fname}, {chunk['pageOrSlide']}] {safe_excerpt[:500]}")

        # Also pass image/PDF bytes inline to Gemini if stored locally and <= 4.5 MB
        sp = attached_doc.get("storagePath")
        if sp and Path(sp).is_file():
            raw = Path(sp).read_bytes()
            ext = Path(fname).suffix.lower()
            mime = str(attached_doc.get("mimeType") or "")
            if len(raw) <= 4_500_000 and (ext == ".pdf" or ext in IMAGE_EXTENSIONS or mime.startswith("image/")):
                resolved_mime = "application/pdf" if ext == ".pdf" else (mime if mime.startswith("image/") else f"image/{ext.lstrip('.') or 'png'}")
                if resolved_mime == "image/jpg":
                    resolved_mime = "image/jpeg"
                inline_parts.append(
                    {"inlineData": {"mimeType": resolved_mime, "data": base64.b64encode(raw).decode("ascii")}}
                )

    # Search course notes as well; in assistant mode search across all authorized courses
    ranked = retrieve_authorized_chunks(
        repo,
        user,
        query=question,
        course_id=course_id if mode == "grounded" else None,
        topic_id=topic_id,
        top_k=3,
    )
    strong_matches = [r for r in ranked if r[0] >= 0.14]

    for score, chunk in strong_matches:
        if chunk["chunkId"] in seen_chunk_ids:
            continue
        did = chunk["documentId"]
        if did not in docs_cache:
            docs_cache[did] = repo.get_document(did) or {"filename": "Course Note"}
        fname = docs_cache[did].get("filename", "Course Note")
        safe_excerpt = sanitize_untrusted_text(chunk["text"])
        sources.append(
            {
                "documentId": did,
                "filename": fname,
                "chunkId": chunk["chunkId"],
                "pageOrSlide": chunk["pageOrSlide"],
                "excerpt": safe_excerpt[:240],
                "score": score,
            }
        )
        evidence_sentences.append(f"[{fname}, {chunk['pageOrSlide']}] {safe_excerpt[:360]}")

    # Strict RAG mode (preserves Section 6.4/8.6 acceptance tests)
    if mode == "grounded" and not sources:
        return {
            "answer": (
                "Insufficient evidence in your authorized course material or uploaded notes "
                "to answer this reliably. Try uploading relevant notes or selecting a specific course topic."
            ),
            "grounded": False,
            "insufficientEvidence": True,
            "sources": [],
            "topicId": topic_id,
            "masteryEstimate": mastery_estimate,
            "modelVersion": "gemini-assistant-rag-v1",
        }

    active_key = (api_key or "").strip() or get_settings().gemini_api_key
    curriculum_hits = _search_curriculum_context(repo, question, course_id=course_id, topic_id=topic_id)

    if active_key:
        context_blocks = []
        if evidence_sentences:
            context_blocks.append("Uploaded / Attached Notes:\n" + "\n".join(evidence_sentences))
        if curriculum_hits:
            context_blocks.append(
                "Course Lessons:\n"
                + "\n".join(f"- {h['title']}: {h['excerpt']}" for h in curriculum_hits)
            )
        context_text = "\n\n".join(context_blocks)
        prompt = (
            f"You are an AI Tutor & Learning Assistant helping a student at a {explanation_level} level.\n"
            "Answer clearly, accurately, and concisely. If uploaded or attached files are provided below, "
            "base your answer on them and reference their filename and section/page.\n\n"
            + (f"Context:\n{context_text}\n\n" if context_text else "")
            + f"Student Question: {question}"
        )
        gemini_text, gemini_err = _call_gemini_api(
            prompt, active_key, history=history, inline_parts=inline_parts or None
        )
        if gemini_text:
            return {
                "answer": gemini_text,
                "grounded": bool(sources),
                "insufficientEvidence": False,
                "sources": sources,
                "topicId": topic_id,
                "masteryEstimate": mastery_estimate,
                "modelVersion": "ai-assistant-live",
            }
        # Only surface API key/quota errors; network-unavailable envs fall back cleanly
        gemini_notice = (
            f"\n\n(Note: {gemini_err})"
            if gemini_err and "API error" in gemini_err
            else ""
        )
    else:
        gemini_notice = ""

    # Fallback synthesis when live Gemini API key is not configured
    if evidence_sentences:
        level_prefix = {
            "beginner": "Simple explanation from your notes:",
            "intermediate": "From your course notes:",
            "advanced": "Detailed reference from your notes:",
        }.get(explanation_level, "From your notes:")
        answer = f"{level_prefix}\n\n" + "\n\n".join(evidence_sentences)
    elif curriculum_hits:
        best = curriculum_hits[0]
        answer = f"{best['title']} ({best['subject']}):\n\n{best['excerpt']}"
        if len(curriculum_hits) > 1:
            answer += f"\n\nRelated lesson: {curriculum_hits[1]['title']}"
    elif mode == "assistant":
        answer = (
            f"Here is a quick study guide for \"{question}\":\n\n"
            "I couldn't find an exact match in your uploaded notes or lessons yet. "
            "You can upload a PDF, PPTX, TXT, or MD note below and ask questions or create a quiz directly from it!"
        )
    else:
        answer = "Insufficient evidence in your authorized course material."

    if gemini_notice:
        answer += gemini_notice

    if mastery_estimate is not None and mode == "grounded":
        answer += (
            f"\n\nLearning Progress Note: Your current estimated topic mastery is "
            f"{int(round(mastery_estimate * 100))}%."
        )

    return {
        "answer": answer,
        "grounded": bool(sources),
        "insufficientEvidence": False,
        "sources": sources,
        "topicId": topic_id,
        "masteryEstimate": mastery_estimate,
        "modelVersion": "gemini-assistant-rag-v1",
    }


def _extract_domain_distractors(chunks: list[dict[str, Any]], exclude_lower: str) -> list[str]:
    terms: list[str] = []
    seen: set[str] = {exclude_lower}
    for c in chunks:
        for word in re.findall(r"[A-Za-z][A-Za-z0-9_-]{4,}", c["text"]):
            low = word.lower()
            if low not in seen and low not in {"which", "where", "there", "these", "those", "about", "using", "between"}:
                seen.add(low)
                terms.append(word)
            if len(terms) >= 12:
                break
        if len(terms) >= 12:
            break
    defaults = ["Throughput", "Normalization", "Gradient", "Encapsulation", "Indexing", "Recursion"]
    for d in defaults:
        if d.lower() not in seen:
            terms.append(d)
    return terms


def generate_quiz_draft_from_notes(
    repo: DatabaseRepository,
    user: AuthUser,
    course_id: str,
    topic_id: str | None,
    document_id: str | None,
    num_mcq: int,
    num_tf: int,
    num_flashcards: int,
    prompt: str | None = None,
    api_key: str | None = None,
    source_chunks: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Generate MCQ, True/False, and Flashcard drafts from an uploaded note or a user prompt."""
    clean_prompt = (prompt or "").strip()
    if source_chunks:
        chunks = source_chunks
    else:
        chunks = _get_authorized_chunks(
            repo,
            user,
            course_id=None if (document_id or clean_prompt) else course_id,
            document_id=document_id,
        )
        if topic_id and not document_id and not clean_prompt:
            topic_chunks = [c for c in chunks if c.get("topicId") == topic_id]
            if topic_chunks:
                chunks = topic_chunks
            else:
                topic_obj = repo.get_topic(topic_id)
                topic_lessons = [
                    l for l in repo.list_lessons(course_id=course_id) if l.get("topicId") == topic_id
                ]
                synthesized: list[dict[str, Any]] = []
                for idx, l in enumerate(topic_lessons):
                    txt = (l.get("contentMarkdown") or l.get("description") or l.get("title") or "").strip()
                    if txt:
                        synthesized.append(
                            {
                                "chunkId": f"lesson_{l['lessonId']}_{idx}",
                                "courseId": l.get("courseId") or course_id,
                                "topicId": topic_id,
                                "pageOrSlide": l.get("title") or (topic_obj or {}).get("title") or "Lesson",
                                "text": txt[:2500],
                            }
                        )
                if not synthesized and topic_obj:
                    synthesized.append(
                        {
                            "chunkId": f"topic_ctx_{topic_id}",
                            "courseId": topic_obj.get("courseId") or course_id,
                            "topicId": topic_id,
                            "pageOrSlide": topic_obj.get("title") or "Topic Overview",
                            "text": (
                                f"{topic_obj.get('title', 'Topic')}. "
                                f"{topic_obj.get('description', '')} "
                                f"Core principles, key mechanisms, and practical applications of {topic_obj.get('title', 'this topic')}."
                            ),
                        }
                    )
                if synthesized:
                    chunks = synthesized

        # If generating from a prompt, pull matching authorized chunks + lesson context
    if not source_chunks and clean_prompt and not document_id:
        ranked_prompt = retrieve_authorized_chunks(
            repo, user, query=clean_prompt, course_id=None, topic_id=topic_id, top_k=4
        )
        if ranked_prompt:
            chunks = [c for _, c in ranked_prompt]
        else:
            lesson_hits = _search_curriculum_context(repo, clean_prompt, top_k=3)
            if lesson_hits:
                chunks = [
                    {
                        "chunkId": f"curriculum_{idx}",
                        "courseId": course_id,
                        "topicId": topic_id or "topic_general",
                        "pageOrSlide": h["title"],
                        "text": f"{h['title']}: {h['excerpt']}",
                    }
                    for idx, h in enumerate(lesson_hits)
                ]
            else:
                chunks = [
                    {
                        "chunkId": "prompt_context_0",
                        "courseId": course_id,
                        "topicId": topic_id or "topic_general",
                        "pageOrSlide": "Prompt Topic",
                        "text": f"{clean_prompt}. Understanding core principles, practical examples, and key distinctions helps master {clean_prompt}.",
                    }
                ]

    if not chunks:
        raise ApiError(
            404,
            "NO_AUTHORIZED_SOURCE",
            "No authorized document chunks available to generate quiz drafts.",
        )

    resolved_course_id = chunks[0].get("courseId") or course_id
    target_topic = topic_id or chunks[0].get("topicId") or "topic_general"
    source_chunk_ids = sorted({c["chunkId"] for c in chunks})
    active_key = (api_key or "").strip() or get_settings().gemini_api_key

    mcqs: list[dict[str, Any]] = []
    true_false: list[dict[str, Any]] = []
    flashcards: list[dict[str, Any]] = []
    summary_text = ""
    model_used = "ai-assistant-v1"

    # Try real-time LLM structured quiz generation when API key is configured
    if active_key:
        combined_notes = "\n\n".join(
            f"[{c['pageOrSlide']}] {sanitize_untrusted_text(c['text'])}" for c in chunks[:8]
        )[:9000]
        quiz_prompt = (
            "Generate a study quiz.\n"
            + (f"User Quiz Request: {clean_prompt}\n" if clean_prompt else "")
            + f"Return valid JSON with keys: summary (string), mcqs (array of {num_mcq} items), "
            f"trueFalse (array of {num_tf} items), flashcards (array of {num_flashcards} items).\n"
            "Each mcq item: {prompt, options (4 strings), correctAnswer (must match one option), explanation}.\n"
            "Each trueFalse item: {prompt, correctAnswer ('True' or 'False'), explanation}.\n"
            "Each flashcard item: {question, answer}.\n\n"
            f"Reference Notes:\n{combined_notes}"
        )
        raw_json, _ = _call_gemini_api(quiz_prompt, active_key, json_mode=True)
        if raw_json:
            try:
                parsed = json.loads(raw_json)
                summary_text = str(parsed.get("summary", ""))
                for q in (parsed.get("mcqs") or [])[:num_mcq]:
                    opts = [str(o) for o in (q.get("options") or [])][:4]
                    ans = str(q.get("correctAnswer", opts[0] if opts else ""))
                    if ans and ans not in opts and len(opts) >= 3:
                        opts[0] = ans
                    if len(opts) >= 2:
                        mcqs.append(
                            {
                                "questionId": f"draft_q_{uuid.uuid4().hex[:8]}",
                                "courseId": resolved_course_id,
                                "topicId": target_topic,
                                "questionType": "mcq",
                                "prompt": str(q.get("prompt", "")),
                                "options": opts,
                                "correctAnswer": ans,
                                "explanation": str(q.get("explanation", "Generated by AI Assistant.")),
                                "difficulty": "Intermediate",
                                "difficultyBand": "intermediate",
                                "sourceChunkId": chunks[0]["chunkId"],
                                "isAIGenerated": True,
                                "status": "draft",
                            }
                        )
                for q in (parsed.get("trueFalse") or [])[:num_tf]:
                    true_false.append(
                        {
                            "questionId": f"draft_tf_{uuid.uuid4().hex[:8]}",
                            "courseId": resolved_course_id,
                            "topicId": target_topic,
                            "questionType": "true_false",
                            "prompt": str(q.get("prompt", "")),
                            "options": ["True", "False"],
                            "correctAnswer": "False" if str(q.get("correctAnswer", "True")).lower() == "false" else "True",
                            "explanation": str(q.get("explanation", "Generated by AI Assistant.")),
                            "difficulty": "Beginner",
                            "difficultyBand": "basic",
                            "sourceChunkId": chunks[0]["chunkId"],
                            "isAIGenerated": True,
                            "status": "draft",
                        }
                    )
                for f in (parsed.get("flashcards") or [])[:num_flashcards]:
                    flashcards.append(
                        {
                            "itemId": f"draft_fc_{uuid.uuid4().hex[:8]}",
                            "courseId": resolved_course_id,
                            "topicId": target_topic,
                            "question": str(f.get("question", "")),
                            "answer": str(f.get("answer", "")),
                            "difficulty": "Intermediate",
                            "sourceChunkId": chunks[0]["chunkId"],
                            "isAIGenerated": True,
                            "status": "draft",
                        }
                    )
                if (
                    len(mcqs) >= num_mcq
                    and len(true_false) >= num_tf
                    and len(flashcards) >= num_flashcards
                ):
                    model_used = "ai-assistant-live"
                else:
                    mcqs, true_false, flashcards = [], [], []
            except Exception:
                mcqs, true_false, flashcards = [], [], []

    # Grounded extractive fallback when no Gemini key is set
    if not mcqs:
        sentences: list[tuple[str, dict[str, Any]]] = []
        seen_prompts: set[str] = set()
        for chunk in chunks:
            for sent in re.split(r"(?<=[.!?])\s+", chunk["text"]):
                clean = sent.strip()
                if len(clean) >= 35 and clean not in seen_prompts:
                    seen_prompts.add(clean)
                    sentences.append((clean, chunk))

        if not sentences:
            sentences = [(c["text"][:160], c) for c in chunks]

        summary_text = " ".join(s for s, _ in sentences[:3])

        for i in range(num_mcq):
            sent, chunk = sentences[i % len(sentences)]
            key_terms = [w for w in re.findall(r"[A-Za-z][A-Za-z0-9_-]{3,}", sent) if len(w) >= 5]
            target_term = key_terms[0] if key_terms else "Concept"
            masked = sent.replace(target_term, "______", 1)
            distractors = _extract_domain_distractors(chunks, target_term.lower())
            options = [target_term] + distractors[:3]
            mcqs.append(
                {
                    "questionId": f"draft_q_{uuid.uuid4().hex[:8]}",
                    "courseId": resolved_course_id,
                    "topicId": target_topic,
                    "questionType": "mcq",
                    "prompt": f"Complete the statement from {chunk['pageOrSlide']}: {masked}",
                    "options": options,
                    "correctAnswer": target_term,
                    "explanation": f"From {chunk['pageOrSlide']}: {sent}",
                    "difficulty": "Intermediate",
                    "difficultyBand": "intermediate",
                    "sourceChunkId": chunk["chunkId"],
                    "isAIGenerated": True,
                    "status": "draft",
                }
            )

        for i in range(num_tf):
            sent, chunk = sentences[(i + num_mcq) % len(sentences)]
            true_false.append(
                {
                    "questionId": f"draft_tf_{uuid.uuid4().hex[:8]}",
                    "courseId": resolved_course_id,
                    "topicId": target_topic,
                    "questionType": "true_false",
                    "prompt": f"According to {chunk['pageOrSlide']}, is this accurate? \"{sent}\"",
                    "options": ["True", "False"],
                    "correctAnswer": "True",
                    "explanation": f"Directly supported by {chunk['pageOrSlide']}.",
                    "difficulty": "Beginner",
                    "difficultyBand": "basic",
                    "sourceChunkId": chunk["chunkId"],
                    "isAIGenerated": True,
                    "status": "draft",
                }
            )

        for i in range(num_flashcards):
            sent, chunk = sentences[i % len(sentences)]
            flashcards.append(
                {
                    "itemId": f"draft_fc_{uuid.uuid4().hex[:8]}",
                    "courseId": resolved_course_id,
                    "topicId": target_topic,
                    "question": f"Summarize {chunk['pageOrSlide']}: {sent[:45]}...",
                    "answer": sent,
                    "difficulty": "Intermediate",
                    "sourceChunkId": chunk["chunkId"],
                    "isAIGenerated": True,
                    "status": "draft",
                }
            )

    gen = repo.upsert_ai_generation(
        {
            "generationId": f"gen_{uuid.uuid4().hex[:10]}",
            "uid": user.uid,
            "courseId": resolved_course_id,
            "topicId": target_topic,
            "documentId": document_id,
            "generationType": "gemini_notes_to_quiz",
            "status": "draft",
            "modelName": model_used,
            "promptVersion": "v1.2",
            "sourceChunkIds": source_chunk_ids,
            "payload": {
                "mcqs": mcqs,
                "trueFalse": true_false,
                "flashcards": flashcards,
                "summary": summary_text,
            },
            "reviewedBy": None,
            "reviewedAt": None,
            "createdAt": _utc_now(),
        }
    )
    return gen


def ensure_questions_for_lesson_or_topic(
    repo: DatabaseRepository,
    user: AuthUser,
    course_id: str,
    topic_id: str,
    lesson_id: str | None = None,
    title: str = "",
    content_text: str = "",
    num_mcq: int = 3,
    num_tf: int = 2,
) -> list[dict[str, Any]]:
    """Generate and approve topic/lesson-specific questions if none exist yet."""
    if lesson_id:
        existing = repo.list_questions(lesson_id=lesson_id)
        if existing:
            return existing
    if topic_id:
        existing_topic_qs = repo.list_questions(topic_id=topic_id)
        if existing_topic_qs and not lesson_id:
            return existing_topic_qs

    topic_obj = repo.get_topic(topic_id) if topic_id else None
    topic_title = (topic_obj or {}).get("title") or title or "Topic Study"
    lesson_obj = repo.get_lesson(lesson_id) if lesson_id else None
    lesson_title = (lesson_obj or {}).get("title") or title or topic_title
    raw_content = (
        content_text
        or (lesson_obj or {}).get("contentMarkdown")
        or (lesson_obj or {}).get("description")
        or ""
    ).strip()

    if not raw_content:
        topic_lessons = [
            l for l in repo.list_lessons(course_id=course_id) if l.get("topicId") == topic_id
        ]
        raw_content = "\n\n".join(
            (l.get("contentMarkdown") or l.get("description") or l.get("title") or "")
            for l in topic_lessons
        ).strip()

    topic_doc_chunks = [
        c for c in repo.list_document_chunks(course_id=course_id) if c.get("topicId") == topic_id
    ]
    doc_text = "\n\n".join(c.get("text", "") for c in topic_doc_chunks[:4] if c.get("text")).strip()
    combined_source = "\n\n".join(part for part in [raw_content, doc_text] if part).strip()

    if len(combined_source) < 60:
        combined_source = (
            f"{topic_title} ({lesson_title}): {combined_source} "
            f"Mastering {topic_title} requires understanding its core mechanisms, "
            f"practical trade-offs, and step-by-step problem solving in {lesson_title}."
        ).strip()

    # Build grounded source chunks directly from this topic & lesson material
    prompt_context = f"Create a quiz strictly focused on topic '{topic_title}' ({lesson_title})."
    grounded_chunks = [
        {
            "chunkId": f"src_{topic_id or lesson_id or 'topic'}_0",
            "courseId": course_id,
            "topicId": topic_id,
            "pageOrSlide": lesson_title,
            "text": combined_source[:3500],
        }
    ]
    try:
        gen = generate_quiz_draft_from_notes(
            repo=repo,
            user=user,
            course_id=course_id,
            topic_id=topic_id,
            document_id=None,
            num_mcq=num_mcq,
            num_tf=num_tf,
            num_flashcards=1,
            prompt=prompt_context,
            source_chunks=grounded_chunks,
        )
        payload = gen.get("payload", {})
        raw_questions = list(payload.get("mcqs", [])) + list(payload.get("trueFalse", []))
    except Exception:
        raw_questions = []

    saved_questions: list[dict[str, Any]] = []
    for idx, q in enumerate(raw_questions):
        qid = f"q_topic_{uuid.uuid4().hex[:8]}"
        stored = repo.upsert_question(
            {
                **q,
                "questionId": qid,
                "courseId": course_id,
                "topicId": topic_id,
                "lessonId": lesson_id,
                "status": "approved",
                "isAIGenerated": True,
                "difficulty": q.get("difficulty") or ("Beginner" if idx >= num_mcq else "Intermediate"),
                "difficultyBand": q.get("difficultyBand") or ("basic" if idx >= num_mcq else "intermediate"),
            }
        )
        saved_questions.append(stored)

    return saved_questions
