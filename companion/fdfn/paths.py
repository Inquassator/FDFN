"""Filesystem locations for source and packaged companion builds."""

from __future__ import annotations

import os
import sys
from pathlib import Path

IS_FROZEN = bool(getattr(sys, "frozen", False))
BUNDLE_DIR = (
    Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parents[1]
)


def _default_data_dir() -> Path:
    override = os.environ.get("FDFN_DATA_DIR")
    if override:
        return Path(override).expanduser().resolve()
    if sys.platform == "win32":
        base = Path(os.environ.get("LOCALAPPDATA") or Path.home() / "AppData/Local")
        return base / "FDFN"
    base = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state")
    return base / "fdfn"


DATA_DIR = _default_data_dir()
CONFIG_PATH = DATA_DIR / "config.json"
JOBS_PATH = DATA_DIR / "jobs.sqlite3"
TEMP_DIR = DATA_DIR / "tmp"
LOG_DIR = DATA_DIR / "logs"
QUEUE_LOCK_PATH = DATA_DIR / "queue.lock"


def ensure_data_dirs() -> None:
    for path in (DATA_DIR, TEMP_DIR, LOG_DIR):
        path.mkdir(parents=True, exist_ok=True)


def remove_temporary_file(value: str | None) -> None:
    if not value:
        return
    try:
        target = Path(value).resolve()
        target.relative_to(TEMP_DIR.resolve())
        target.unlink(missing_ok=True)
    except (OSError, ValueError):
        pass


def engine_executable() -> Path | None:
    override = os.environ.get("FDFN_YTDLP")
    candidates = [
        Path(override).expanduser() if override else None,
        BUNDLE_DIR / "yt-dlp.exe",
        BUNDLE_DIR / "yt-dlp",
    ]
    for candidate in candidates:
        if candidate and candidate.is_file():
            return candidate.resolve()
    return None


def ffmpeg_executable() -> Path | None:
    override = os.environ.get("FDFN_FFMPEG")
    candidates = [
        Path(override).expanduser() if override else None,
        BUNDLE_DIR / "ffmpeg.exe",
        BUNDLE_DIR / "ffmpeg" / "bin" / "ffmpeg.exe",
        BUNDLE_DIR / "ffmpeg",
    ]
    for candidate in candidates:
        if candidate and candidate.is_file():
            return candidate.resolve()
    return None


def deno_executable() -> Path | None:
    override = os.environ.get("FDFN_DENO")
    candidates = [
        Path(override).expanduser() if override else None,
        BUNDLE_DIR / "deno.exe",
        BUNDLE_DIR / "deno",
    ]
    for candidate in candidates:
        if candidate and candidate.is_file():
            return candidate.resolve()
    return None
