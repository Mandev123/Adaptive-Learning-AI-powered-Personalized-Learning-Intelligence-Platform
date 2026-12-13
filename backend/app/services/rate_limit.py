"""Simple in-process sliding-window rate limiter for AI endpoints (Section 9.2)."""

from __future__ import annotations

import threading
import time
from collections import defaultdict, deque

from app.core.errors import ApiError


class SlidingWindowRateLimiter:
    def __init__(self, max_per_minute: int = 30):
        self.max_per_minute = max_per_minute
        self._hits: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check(self, key: str) -> None:
        now = time.monotonic()
        cutoff = now - 60.0
        with self._lock:
            q = self._hits[key]
            while q and q[0] < cutoff:
                q.popleft()
            if len(q) >= self.max_per_minute:
                raise ApiError(
                    429,
                    "RATE_LIMIT_EXCEEDED",
                    "AI endpoint rate limit reached. Please retry shortly.",
                )
            q.append(now)
