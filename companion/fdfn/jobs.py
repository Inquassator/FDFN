"""SQLite-backed job store shared by short-lived native hosts and workers."""

from __future__ import annotations

import sqlite3
import time
import uuid
from contextlib import closing
from pathlib import Path
from typing import Any

from .paths import JOBS_PATH, remove_temporary_file

TERMINAL_STATUSES = {"finished", "error", "cancelled"}
PUBLIC_FIELDS = (
    "id",
    "status",
    "percent",
    "filename",
    "title",
    "message",
    "error",
    "speed",
    "eta",
    "created_at",
    "updated_at",
    "audio_only",
    "format_id",
    "url",
)


class JobStore:
    def __init__(self, path: Path = JOBS_PATH):
        self.path = path
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(self.path, timeout=30, isolation_level=None)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA journal_mode=WAL")
        conn.execute("PRAGMA busy_timeout=30000")
        return conn

    def _init_schema(self) -> None:
        with closing(self._connect()) as conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS jobs (
                    id TEXT PRIMARY KEY,
                    url TEXT NOT NULL,
                    format_id TEXT,
                    needs_audio INTEGER NOT NULL DEFAULT 0,
                    audio_only INTEGER NOT NULL DEFAULT 0,
                    output_dir TEXT NOT NULL,
                    cookie_path TEXT,
                    status TEXT NOT NULL,
                    percent REAL NOT NULL DEFAULT 0,
                    filename TEXT,
                    title TEXT,
                    message TEXT,
                    error TEXT,
                    speed TEXT,
                    eta TEXT,
                    cancel_requested INTEGER NOT NULL DEFAULT 0,
                    created_at REAL NOT NULL,
                    updated_at REAL NOT NULL
                )
                """
            )
            conn.execute(
                "CREATE INDEX IF NOT EXISTS idx_jobs_status_created ON jobs(status, created_at)"
            )

    @staticmethod
    def _dict(row: sqlite3.Row | None) -> dict[str, Any] | None:
        return dict(row) if row is not None else None

    @staticmethod
    def public(job: dict[str, Any]) -> dict[str, Any]:
        result = {key: job.get(key) for key in PUBLIC_FIELDS}
        result["audio_only"] = bool(result.get("audio_only"))
        filename = result.get("filename")
        result["basename"] = Path(filename).name if filename else None
        return result

    def create(
        self,
        *,
        url: str,
        format_id: str | None,
        needs_audio: bool,
        audio_only: bool,
        output_dir: str,
        cookie_path: str | None,
    ) -> dict[str, Any]:
        now = time.time()
        job_id = str(uuid.uuid4())
        with closing(self._connect()) as conn:
            conn.execute(
                """
                INSERT INTO jobs (
                    id, url, format_id, needs_audio, audio_only, output_dir,
                    cookie_path, status, percent, message, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', 0, ?, ?, ?)
                """,
                (
                    job_id,
                    url,
                    format_id,
                    int(needs_audio),
                    int(audio_only),
                    output_dir,
                    cookie_path,
                    "В очереди",
                    now,
                    now,
                ),
            )
        return self.get(job_id)  # type: ignore[return-value]

    def get(self, job_id: str) -> dict[str, Any] | None:
        with closing(self._connect()) as conn:
            row = conn.execute("SELECT * FROM jobs WHERE id = ?", (job_id,)).fetchone()
        return self._dict(row)

    def list(self, limit: int = 50) -> list[dict[str, Any]]:
        limit = max(1, min(int(limit), 200))
        with closing(self._connect()) as conn:
            rows = conn.execute(
                "SELECT * FROM jobs ORDER BY created_at DESC LIMIT ?", (limit,)
            ).fetchall()
        return [dict(row) for row in rows]

    def update(self, job_id: str, **fields: Any) -> None:
        allowed = {
            "status",
            "percent",
            "filename",
            "title",
            "message",
            "error",
            "speed",
            "eta",
            "cancel_requested",
            "cookie_path",
        }
        clean = {key: value for key, value in fields.items() if key in allowed}
        if not clean:
            return
        clean["updated_at"] = time.time()
        assignments = ", ".join(f"{key} = ?" for key in clean)
        with closing(self._connect()) as conn:
            conn.execute(
                f"UPDATE jobs SET {assignments} WHERE id = ?",  # noqa: S608
                (*clean.values(), job_id),
            )

    def claim_next(self) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            conn.execute("BEGIN IMMEDIATE")
            row = conn.execute(
                "SELECT * FROM jobs WHERE status = 'queued' "
                "AND cancel_requested = 0 ORDER BY created_at LIMIT 1"
            ).fetchone()
            if row is None:
                conn.execute("COMMIT")
                return None
            now = time.time()
            conn.execute(
                "UPDATE jobs SET status = 'starting', message = ?, updated_at = ? WHERE id = ?",
                ("Запуск yt-dlp", now, row["id"]),
            )
            conn.execute("COMMIT")
            return self.get(str(row["id"]))
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
        finally:
            conn.close()

    def request_cancel(self, job_id: str) -> dict[str, Any] | None:
        job = self.get(job_id)
        if not job:
            return None
        if job["status"] == "queued":
            cookie_path = job.get("cookie_path")
            self.update(
                job_id,
                status="cancelled",
                cancel_requested=1,
                message="Отменено",
                cookie_path=None,
            )
            remove_temporary_file(cookie_path)
        elif job["status"] not in TERMINAL_STATUSES:
            self.update(job_id, cancel_requested=1, message="Отмена…")
        return self.get(job_id)

    def is_cancel_requested(self, job_id: str) -> bool:
        job = self.get(job_id)
        return bool(job and job.get("cancel_requested"))

    def recover_interrupted(self) -> None:
        now = time.time()
        with closing(self._connect()) as conn:
            cancelled_cookie_paths = [
                str(row[0])
                for row in conn.execute(
                    "SELECT cookie_path FROM jobs "
                    "WHERE status IN ('starting', 'downloading', 'processing', 'queued') "
                    "AND cancel_requested = 1 AND cookie_path IS NOT NULL"
                ).fetchall()
            ]
            conn.execute(
                "UPDATE jobs SET status = 'queued', message = ?, updated_at = ? "
                "WHERE status IN ('starting', 'downloading', 'processing') "
                "AND cancel_requested = 0",
                ("Возобновление после перезапуска", now),
            )
            conn.execute(
                "UPDATE jobs SET status = 'cancelled', message = ?, cookie_path = NULL, "
                "updated_at = ? "
                "WHERE status IN ('starting', 'downloading', 'processing', 'queued') "
                "AND cancel_requested = 1",
                ("Отменено", now),
            )
        for cookie_path in cancelled_cookie_paths:
            remove_temporary_file(cookie_path)

    def has_pending(self) -> bool:
        with closing(self._connect()) as conn:
            row = conn.execute(
                "SELECT 1 FROM jobs "
                "WHERE status IN ('queued', 'starting', 'downloading', 'processing') "
                "AND cancel_requested = 0 LIMIT 1"
            ).fetchone()
        return row is not None

    def retry(self, job_id: str) -> dict[str, Any] | None:
        old = self.get(job_id)
        if not old or old["status"] not in TERMINAL_STATUSES:
            return None
        return self.create(
            url=old["url"],
            format_id=old.get("format_id"),
            needs_audio=bool(old.get("needs_audio")),
            audio_only=bool(old.get("audio_only")),
            output_dir=old["output_dir"],
            cookie_path=None,
        )

    def clear_terminal(self) -> int:
        with closing(self._connect()) as conn:
            cookie_paths = [
                str(row[0])
                for row in conn.execute(
                    "SELECT cookie_path FROM jobs "
                    "WHERE status IN ('finished', 'error', 'cancelled') "
                    "AND cookie_path IS NOT NULL"
                ).fetchall()
            ]
            cursor = conn.execute(
                "DELETE FROM jobs WHERE status IN ('finished', 'error', 'cancelled')"
            )
        for cookie_path in cookie_paths:
            remove_temporary_file(cookie_path)
        return int(cursor.rowcount)
