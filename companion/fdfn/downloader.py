"""yt-dlp CLI integration and bounded queue worker."""

from __future__ import annotations

import importlib.util
import os
import queue
import re
import shutil
import subprocess
import sys
import threading
import time
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator

from .jobs import JobStore
from .paths import (
    LOG_DIR,
    QUEUE_LOCK_PATH,
    TEMP_DIR,
    deno_executable,
    engine_executable,
    ensure_data_dirs,
    ffmpeg_executable,
    remove_temporary_file,
)

PROGRESS_RE = re.compile(r"\[download\]\s+([0-9]+(?:\.[0-9]+)?)%")
SPEED_ETA_RE = re.compile(r"\bat\s+(.+?)\s+ETA\s+(\S+)")
FILE_PREFIX = "FDFN_FILE:"
TITLE_PREFIX = "FDFN_TITLE:"


class DownloadCancelled(RuntimeError):
    pass


def _hidden_creation_flags() -> int:
    if sys.platform != "win32":
        return 0
    return 0x08000000  # CREATE_NO_WINDOW


def engine_command() -> list[str]:
    executable = engine_executable()
    if executable:
        return [str(executable)]
    discovered = shutil.which("yt-dlp")
    if discovered:
        return [discovered]
    if importlib.util.find_spec("yt_dlp") is not None:
        return [sys.executable, "-m", "yt_dlp"]
    raise RuntimeError(
        "yt-dlp не найден. Переустановите FDFN Companion или установите "
        "requirements.txt для запуска из исходников."
    )


def _run_version(command: list[str]) -> str | None:
    try:
        result = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=10,
            creationflags=_hidden_creation_flags(),
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if result.returncode != 0:
        return None
    return (result.stdout or result.stderr or "").strip().splitlines()[0]


def engine_version() -> str | None:
    try:
        return _run_version([*engine_command(), "--version"])
    except RuntimeError:
        return None


def ffmpeg_version() -> str | None:
    executable = ffmpeg_executable()
    command = str(executable) if executable else shutil.which("ffmpeg")
    if not command:
        return None
    raw = _run_version([command, "-version"])
    if not raw:
        return None
    return raw.replace("ffmpeg version ", "", 1).split(" ", 1)[0]


def _ffmpeg_args() -> list[str]:
    executable = ffmpeg_executable()
    return ["--ffmpeg-location", str(executable.parent)] if executable else []


def _js_runtime_args() -> list[str]:
    executable = deno_executable()
    if executable:
        return ["--js-runtimes", f"deno:{executable}"]
    discovered_deno = shutil.which("deno")
    if discovered_deno:
        return ["--js-runtimes", f"deno:{discovered_deno}"]
    discovered_node = shutil.which("node")
    return ["--js-runtimes", f"node:{discovered_node}"] if discovered_node else []


def js_runtime_version() -> str | None:
    arguments = _js_runtime_args()
    if not arguments:
        return None
    runtime, executable = arguments[1].split(":", 1)
    version = _run_version([executable, "--version"])
    if not version:
        return runtime
    return version if version.lower().startswith(runtime) else f"{runtime} {version}"


def write_cookie_file(netscape: object, job_id: str) -> str | None:
    if not isinstance(netscape, str) or not netscape.strip():
        return None
    if len(netscape.encode("utf-8")) > 8_000_000:
        raise ValueError("Cookie-файл слишком большой")
    ensure_data_dirs()
    body = netscape.strip() + "\n"
    first = body.splitlines()[0] if body else ""
    if "Cookie File" not in first:
        body = "# Netscape HTTP Cookie File\n" + body
    path = TEMP_DIR / f"cookies-{job_id}.txt"
    path.write_text(body, encoding="utf-8")
    return str(path)


def cleanup_cookie(path: str | None) -> None:
    remove_temporary_file(path)


def _cookie_args(path: str | None) -> list[str]:
    return ["--cookies", path] if path and Path(path).is_file() else []


def _simplify_formats(raw: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    result: list[dict[str, Any]] = []
    for item in raw or []:
        format_id = item.get("format_id")
        if not format_id:
            continue
        video = (item.get("vcodec") or "none") != "none"
        audio = (item.get("acodec") or "none") != "none"
        ext = item.get("ext")
        if not video and not audio:
            continue
        if ext in {"mhtml", "jpg", "png", "webp"}:
            continue
        result.append(
            {
                "format_id": str(format_id),
                "ext": ext,
                "resolution": item.get("resolution"),
                "height": item.get("height"),
                "width": item.get("width"),
                "fps": item.get("fps"),
                "vcodec": item.get("vcodec") or "none",
                "acodec": item.get("acodec") or "none",
                "abr": item.get("abr"),
                "tbr": item.get("tbr"),
                "filesize": item.get("filesize"),
                "filesize_approx": item.get("filesize_approx"),
                "format_note": item.get("format_note"),
                "needs_audio": video and not audio,
            }
        )
    result.sort(
        key=lambda item: (
            1 if item["vcodec"] != "none" else 0,
            1 if item["acodec"] != "none" else 0,
            item.get("height") or 0,
            item.get("tbr") or 0,
        ),
        reverse=True,
    )
    return result[:80]


def extract_info(url: str, cookie_path: str | None = None) -> dict[str, Any]:
    command = [
        *engine_command(),
        "--dump-single-json",
        "--skip-download",
        "--no-playlist",
        "--no-warnings",
        "--socket-timeout",
        "30",
        *_js_runtime_args(),
        *_ffmpeg_args(),
        *_cookie_args(cookie_path),
        "--",
        url,
    ]
    try:
        completed = subprocess.run(
            command,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=120,
            creationflags=_hidden_creation_flags(),
        )
    except subprocess.TimeoutExpired as exc:
        raise RuntimeError("Сайт слишком долго не отвечает") from exc
    if completed.returncode != 0:
        detail = (completed.stderr or completed.stdout or "Ошибка yt-dlp").strip()
        raise RuntimeError(detail[-2000:])

    import json

    try:
        info = json.loads(completed.stdout)
    except (TypeError, ValueError) as exc:
        raise RuntimeError("yt-dlp вернул некорректные метаданные") from exc
    if not isinstance(info, dict):
        raise RuntimeError("Метаданные видео не найдены")
    return {
        "id": info.get("id"),
        "title": info.get("title"),
        "extractor": info.get("extractor") or info.get("ie_key"),
        "webpage_url": info.get("webpage_url") or url,
        "thumbnail": info.get("thumbnail"),
        "duration": info.get("duration"),
        "uploader": info.get("uploader") or info.get("channel"),
        "formats": _simplify_formats(info.get("formats")),
    }


def _format_args(job: dict[str, Any]) -> list[str]:
    if job.get("audio_only"):
        return [
            "--format",
            "bestaudio/best",
            "--extract-audio",
            "--audio-format",
            "mp3",
            "--audio-quality",
            "192K",
        ]
    format_id = job.get("format_id")
    if format_id:
        selector = (
            f"{format_id}+bestaudio/{format_id}/best" if job.get("needs_audio") else str(format_id)
        )
        return ["--format", selector, "--merge-output-format", "mp4"]
    return ["--format", "bv*+ba/b", "--merge-output-format", "mp4"]


def _download_command(job: dict[str, Any]) -> list[str]:
    return [
        *engine_command(),
        "--newline",
        "--progress",
        "--no-color",
        "--no-playlist",
        "--no-warnings",
        "--socket-timeout",
        "30",
        "--retries",
        "5",
        "--fragment-retries",
        "5",
        *_js_runtime_args(),
        "--output",
        "%(title).200B [%(id)s].%(ext)s",
        "--print",
        f"after_move:{FILE_PREFIX}%(filepath)s",
        "--print",
        f"after_move:{TITLE_PREFIX}%(title)s",
        *_format_args(job),
        *_ffmpeg_args(),
        *_cookie_args(job.get("cookie_path")),
        "--",
        job["url"],
    ]


def run_download(job: dict[str, Any], store: JobStore) -> None:
    job_id = job["id"]
    output_dir = Path(job["output_dir"])
    output_dir.mkdir(parents=True, exist_ok=True)
    command = _download_command(job)
    process: subprocess.Popen[str] | None = None
    lines: queue.Queue[str | None] = queue.Queue()
    final_path: str | None = None
    title: str | None = None
    recent: list[str] = []

    try:
        store.update(job_id, status="downloading", message="Скачивание", percent=0)
        process = subprocess.Popen(
            command,
            cwd=str(output_dir),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            bufsize=1,
            creationflags=_hidden_creation_flags(),
        )

        def read_output() -> None:
            output_stream = process.stdout
            if output_stream is None:
                lines.put(None)
                return
            try:
                for raw in output_stream:
                    lines.put(raw.rstrip("\r\n"))
            finally:
                lines.put(None)

        reader = threading.Thread(target=read_output, daemon=True)
        reader.start()
        output_done = False
        while not output_done or process.poll() is None:
            if store.is_cancel_requested(job_id):
                process.terminate()
                try:
                    process.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    process.kill()
                raise DownloadCancelled("Загрузка отменена")
            try:
                line = lines.get(timeout=0.25)
            except queue.Empty:
                continue
            if line is None:
                output_done = True
                continue
            if line:
                recent.append(line)
                del recent[:-30]
            if line.startswith(FILE_PREFIX):
                final_path = line[len(FILE_PREFIX) :].strip()
                store.update(job_id, status="processing", percent=99, message="Финализация")
                continue
            if line.startswith(TITLE_PREFIX):
                title = line[len(TITLE_PREFIX) :].strip()
                continue
            progress = PROGRESS_RE.search(line)
            if progress:
                percent = min(float(progress.group(1)), 98.5)
                speed_eta = SPEED_ETA_RE.search(line)
                store.update(
                    job_id,
                    status="downloading",
                    percent=percent,
                    speed=speed_eta.group(1).strip() if speed_eta else None,
                    eta=speed_eta.group(2).strip() if speed_eta else None,
                    message="Скачивание",
                )

        return_code = process.wait()
        if return_code != 0:
            detail = "\n".join(recent).strip() or f"yt-dlp завершился с кодом {return_code}"
            raise RuntimeError(detail[-3000:])
        completed_path = Path(final_path) if final_path else None
        if completed_path is not None and not completed_path.is_absolute():
            completed_path = output_dir / completed_path
        if completed_path is None or not completed_path.is_file():
            raise RuntimeError("yt-dlp не сообщил путь к готовому файлу")
        store.update(
            job_id,
            status="finished",
            percent=100,
            filename=str(completed_path.resolve()),
            title=title,
            message="Готово",
            error=None,
            speed=None,
            eta=None,
        )
    except DownloadCancelled:
        store.update(job_id, status="cancelled", message="Отменено", error=None)
    except Exception as exc:
        store.update(
            job_id,
            status="error",
            message="Ошибка",
            error=str(exc)[-3000:],
        )
    finally:
        if process and process.poll() is None:
            process.kill()
        cleanup_cookie(job.get("cookie_path"))
        store.update(job_id, cookie_path=None)


@contextmanager
def queue_lock() -> Iterator[bool]:
    ensure_data_dirs()
    handle = QUEUE_LOCK_PATH.open("a+b")
    acquired = False
    try:
        handle.seek(0, os.SEEK_END)
        if handle.tell() == 0:
            handle.write(b"0")
            handle.flush()
        handle.seek(0)
        if sys.platform == "win32":
            import msvcrt

            try:
                msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                acquired = True
            except OSError:
                acquired = False
        else:
            import fcntl

            try:
                fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
            except OSError:
                acquired = False
        yield acquired
    finally:
        if acquired:
            try:
                handle.seek(0)
                if sys.platform == "win32":
                    import msvcrt

                    msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                else:
                    import fcntl

                    fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
        handle.close()


def run_queue_worker() -> int:
    ensure_data_dirs()
    with queue_lock() as acquired:
        if not acquired:
            return 0
        store = JobStore()
        store.recover_interrupted()
        idle_since = time.monotonic()
        while True:
            job = store.claim_next()
            if job:
                idle_since = time.monotonic()
                run_download(job, store)
                continue
            if time.monotonic() - idle_since >= 2.0:
                return 0
            time.sleep(0.25)


def queue_log_path() -> Path:
    ensure_data_dirs()
    return LOG_DIR / "worker.log"


def update_standalone_engine() -> dict[str, Any]:
    executable = engine_executable()
    if not executable:
        return {
            "ok": False,
            "requiresCompanionUpdate": True,
            "error": "Для запуска из исходников обновите requirements.txt через pip.",
        }
    completed = subprocess.run(
        [str(executable), "-U"],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
        creationflags=_hidden_creation_flags(),
    )
    detail = (completed.stdout or completed.stderr or "").strip()
    if completed.returncode != 0:
        return {"ok": False, "error": detail[-2000:] or "Не удалось обновить yt-dlp"}
    return {"ok": True, "message": detail[-2000:], "version": engine_version()}
