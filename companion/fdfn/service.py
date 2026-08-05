"""Native Messaging action dispatcher."""

from __future__ import annotations

import os
import subprocess
import sys
import time
from pathlib import Path
from typing import Any

from . import APP_NAME, COMPANION_VERSION, PROTOCOL_VERSION
from .config import load_config, set_download_dir
from .downloader import (
    cleanup_cookie,
    engine_version,
    extract_info,
    ffmpeg_version,
    js_runtime_version,
    queue_log_path,
    update_standalone_engine,
    write_cookie_file,
)
from .jobs import JobStore
from .paths import DATA_DIR, ensure_data_dirs
from .security import validate_format_id, validate_public_http_url


def _creation_flags() -> int:
    if sys.platform != "win32":
        return 0
    return 0x00000008 | 0x00000200 | 0x08000000


def _entry_command() -> list[str]:
    if getattr(sys, "frozen", False):
        return [sys.executable]
    entry = Path(__file__).resolve().parents[1] / "fdfn_native_host.py"
    return [sys.executable, str(entry)]


def start_queue_worker() -> None:
    ensure_data_dirs()
    log_path = queue_log_path()
    log = log_path.open("a", encoding="utf-8", errors="replace")
    try:
        subprocess.Popen(
            [*_entry_command(), "--queue-worker"],
            cwd=str(Path(_entry_command()[-1]).resolve().parent),
            stdin=subprocess.DEVNULL,
            stdout=log,
            stderr=log,
            close_fds=True,
            creationflags=_creation_flags(),
        )
    except Exception:
        raise
    finally:
        log.close()


def _pick_folder(initial: str) -> str | None:
    if sys.platform != "win32":
        raise RuntimeError("Выбор папки пока поддерживается только в Windows")
    script = """
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'FDFN: папка для загрузок'
$dialog.ShowNewFolderButton = $true
$dialog.SelectedPath = $env:FDFN_PICKER_INITIAL
$result = $dialog.ShowDialog()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
}
"""
    environment = os.environ.copy()
    environment["FDFN_PICKER_INITIAL"] = initial
    completed = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-STA",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            script,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
        env=environment,
    )
    result = (completed.stdout or "").strip()
    if completed.returncode != 0 and not result:
        raise RuntimeError((completed.stderr or "Не удалось открыть диалог").strip())
    return result or None


def _open_folder(path: str) -> None:
    target = Path(path)
    if not target.is_dir():
        raise ValueError("Папка не найдена")
    if sys.platform == "win32":
        os.startfile(str(target))  # type: ignore[attr-defined]  # noqa: S606
    elif sys.platform == "darwin":
        subprocess.Popen(["open", str(target)])
    else:
        subprocess.Popen(["xdg-open", str(target)])


class CompanionService:
    def __init__(self) -> None:
        ensure_data_dirs()
        self.store = JobStore()

    def health(self) -> dict[str, Any]:
        config = load_config()
        if self.store.has_pending():
            start_queue_worker()
        return {
            "ok": True,
            "name": APP_NAME,
            "companionVersion": COMPANION_VERSION,
            "protocolVersion": PROTOCOL_VERSION,
            "ytDlpVersion": engine_version(),
            "ffmpegVersion": ffmpeg_version(),
            "jsRuntimeVersion": js_runtime_version(),
            "companionPath": str(Path(_entry_command()[-1]).resolve()),
            "downloadDir": config["download_dir"],
            "dataDir": str(DATA_DIR),
        }

    def handle(self, message: object) -> dict[str, Any]:
        if not isinstance(message, dict):
            raise ValueError("Сообщение должно быть JSON-объектом")
        action = str(message.get("action") or "health")
        payload = message.get("payload")
        payload = payload if isinstance(payload, dict) else {}

        if action in {"ping", "health", "status"}:
            return self.health()
        if action == "info":
            return self._info(payload)
        if action == "download":
            return self._download(payload)
        if action == "job":
            job = self._require_job(payload)
            return JobStore.public(job)
        if action == "jobs":
            limit = int(payload.get("limit") or 50)
            return {"jobs": [JobStore.public(job) for job in self.store.list(limit)]}
        if action == "cancel":
            job = self.store.request_cancel(str(payload.get("id") or ""))
            if not job:
                raise ValueError("Задача не найдена")
            return JobStore.public(job)
        if action == "retry":
            job = self.store.retry(str(payload.get("id") or ""))
            if not job:
                raise ValueError("Эту задачу нельзя повторить")
            start_queue_worker()
            return JobStore.public(job)
        if action == "clear_history":
            return {"ok": True, "removed": self.store.clear_terminal()}
        if action == "settings":
            return self.health()
        if action == "pick_folder":
            config = load_config()
            selected = _pick_folder(config["download_dir"])
            if not selected:
                return {"ok": False, "cancelled": True}
            updated = set_download_dir(selected)
            return {"ok": True, "downloadDir": updated["download_dir"]}
        if action == "pick_output_folder":
            config = load_config()
            selected = _pick_folder(config["download_dir"])
            if not selected:
                return {"ok": False, "cancelled": True}
            return {"ok": True, "downloadDir": str(Path(selected).resolve())}
        if action == "set_download_dir":
            updated = set_download_dir(str(payload.get("downloadDir") or ""))
            return {"ok": True, "downloadDir": updated["download_dir"]}
        if action == "open_downloads":
            path = load_config()["download_dir"]
            _open_folder(path)
            return {"ok": True, "downloadDir": path}
        if action == "update_engine":
            if self.store.has_pending():
                raise ValueError("Дождитесь завершения или отмените текущие загрузки")
            return update_standalone_engine()
        raise ValueError(f"Неизвестное действие: {action}")

    def _require_job(self, payload: dict[str, Any]) -> dict[str, Any]:
        job_id = str(payload.get("id") or "")
        job = self.store.get(job_id)
        if not job:
            raise ValueError("Задача не найдена")
        return job

    def _info(self, payload: dict[str, Any]) -> dict[str, Any]:
        url = validate_public_http_url(payload.get("url"))
        cookie_path = write_cookie_file(payload.get("cookiesNetscape"), f"info-{time.time_ns()}")
        try:
            return extract_info(url, cookie_path)
        finally:
            cleanup_cookie(cookie_path)

    def _download(self, payload: dict[str, Any]) -> dict[str, Any]:
        url = validate_public_http_url(payload.get("url"))
        format_id = validate_format_id(payload.get("formatId"))
        config = load_config()
        output_dir = config["download_dir"]
        override = payload.get("outputDir")
        if isinstance(override, str) and override.strip():
            selected = Path(override.strip()).expanduser()
            selected.mkdir(parents=True, exist_ok=True)
            output_dir = str(selected.resolve())

        provisional_id = f"job-{time.time_ns()}"
        cookie_path = write_cookie_file(payload.get("cookiesNetscape"), provisional_id)
        try:
            job = self.store.create(
                url=url,
                format_id=format_id,
                needs_audio=bool(payload.get("needsAudio")),
                audio_only=bool(payload.get("audioOnly")),
                output_dir=output_dir,
                cookie_path=cookie_path,
            )
        except Exception:
            cleanup_cookie(cookie_path)
            raise
        start_queue_worker()
        return JobStore.public(job)
