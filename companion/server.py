#!/usr/bin/env python3
"""
FDFN Companion — local-only HTTP API around yt-dlp.
Binds to 127.0.0.1 only. Requires X-FDFN-Token header.
"""

from __future__ import annotations

import json
import mimetypes
import os
import re
import secrets
import sys
import tempfile
import threading
import traceback
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import parse_qs, unquote, urlparse

ROOT = Path(__file__).resolve().parent
PROJECT_ROOT = ROOT.parent
CONFIG_PATH = ROOT / "config.json"
DEFAULT_DOWNLOAD_DIR = PROJECT_ROOT / "downloads"
COOKIE_TMP_DIR = ROOT / ".cookies"
DEFAULT_UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/122.0.0.0 Safari/537.36"
)

# In-memory job store
JOBS: dict[str, dict[str, Any]] = {}
JOBS_LOCK = threading.Lock()

CONFIG: dict[str, Any] = {}


def load_or_create_config() -> dict[str, Any]:
    if CONFIG_PATH.exists():
        with CONFIG_PATH.open("r", encoding="utf-8") as f:
            cfg = json.load(f)
    else:
        cfg = {
            "host": "127.0.0.1",
            "port": 8765,
            "token": "fdfn-dev-token-change-me",
            "download_dir": str(DEFAULT_DOWNLOAD_DIR),
            # chrome | edge | chromium | brave | opera | "" (off)
            "cookies_from_browser": "chrome",
        }
        with CONFIG_PATH.open("w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)
        print(f"[FDFN] Created {CONFIG_PATH}")

    # Force localhost for safety even if config was edited
    host = cfg.get("host") or "127.0.0.1"
    if host not in ("127.0.0.1", "localhost", "::1"):
        print(f"[FDFN] WARNING: refusing non-local host {host!r}, using 127.0.0.1")
        host = "127.0.0.1"
    cfg["host"] = host

    download_dir = Path(cfg.get("download_dir") or DEFAULT_DOWNLOAD_DIR)
    if not download_dir.is_absolute():
        download_dir = (ROOT / download_dir).resolve()
    download_dir.mkdir(parents=True, exist_ok=True)
    cfg["download_dir"] = str(download_dir)

    if not cfg.get("token"):
        cfg["token"] = secrets.token_urlsafe(24)
        with CONFIG_PATH.open("w", encoding="utf-8") as f:
            json.dump(cfg, f, indent=2, ensure_ascii=False)

    return cfg


def ensure_yt_dlp():
    try:
        import yt_dlp  # noqa: F401
    except ImportError:
        print("[FDFN] yt-dlp not installed. Run:")
        print("  pip install -r requirements.txt")
        sys.exit(1)


def yt_dlp_version() -> str:
    try:
        from yt_dlp.version import __version__

        return __version__
    except Exception:
        return "unknown"


def is_safe_http_url(url: str) -> bool:
    try:
        p = urlparse(url)
    except Exception:
        return False
    if p.scheme not in ("http", "https"):
        return False
    if not p.netloc:
        return False
    # Block obvious local/metadata targets from being used as "media" SSRF via yt-dlp
    host = (p.hostname or "").lower()
    if host in ("localhost", "metadata.google.internal"):
        return False
    if host.startswith("127.") or host == "0.0.0.0":
        return False
    if host.startswith("169.254."):
        return False
    return True


def is_instagram_url(url: str) -> bool:
    try:
        host = (urlparse(url).hostname or "").lower()
    except Exception:
        return False
    return host.endswith("instagram.com") or host.endswith("threads.net")


def header_cookies_to_netscape(cookie_header: str, url: str) -> str:
    """Convert 'a=b; c=d' Cookie header into Netscape cookie file body."""
    try:
        host = (urlparse(url).hostname or "instagram.com").lower()
    except Exception:
        host = "instagram.com"
    if host.endswith("instagram.com"):
        domain = ".instagram.com"
    elif host.endswith("tiktok.com"):
        domain = ".tiktok.com"
    elif host.endswith("facebook.com"):
        domain = ".facebook.com"
    else:
        base = host[4:] if host.startswith("www.") else host
        domain = f".{base}"

    lines = ["# Netscape HTTP Cookie File", "# converted from Cookie header", ""]
    for part in cookie_header.split(";"):
        part = part.strip()
        if not part or "=" not in part:
            continue
        name, value = part.split("=", 1)
        name, value = name.strip(), value.strip()
        if not name:
            continue
        lines.append("\t".join([domain, "TRUE", "/", "TRUE", "0", name, value]))
    return "\n".join(lines) + "\n"


def write_cookiefile(
    *,
    cookies_netscape: str | None,
    cookies_header: str | None,
    url: str,
) -> Path | None:
    """Write a temp Netscape cookie file for yt-dlp. Returns path or None."""
    body = (cookies_netscape or "").strip()
    if not body and cookies_header and cookies_header.strip():
        body = header_cookies_to_netscape(cookies_header, url)
    if not body:
        return None

    COOKIE_TMP_DIR.mkdir(parents=True, exist_ok=True)
    fd, name = tempfile.mkstemp(prefix="fdfn_", suffix=".txt", dir=str(COOKIE_TMP_DIR))
    os.close(fd)
    path = Path(name)
    # Ensure header line exists
    if "Netscape" not in body.split("\n", 1)[0]:
        body = "# Netscape HTTP Cookie File\n" + body
    path.write_text(body, encoding="utf-8")
    return path


def apply_cookie_opts(
    opts: dict[str, Any],
    *,
    url: str,
    cookies_header: str | None,
    cookies_netscape: str | None,
    prefer_browser_cookies: bool,
) -> Path | None:
    """
    Prefer cookiefile (Netscape) from the extension.
    NEVER combine with cookiesfrombrowser when cookiefile exists — Chrome locks
    its DB while open ("Could not copy Chrome cookie database").
    cookiesfrombrowser only if: no cookiefile AND config enables it.
    """
    cookie_path = write_cookiefile(
        cookies_netscape=cookies_netscape,
        cookies_header=cookies_header,
        url=url,
    )
    if cookie_path:
        opts["cookiefile"] = str(cookie_path)
        # Also keep Cookie header as soft hint (some extractors like both)
        if cookies_header and cookies_header.strip():
            opts.setdefault("http_headers", {})
            opts["http_headers"]["Cookie"] = cookies_header.strip()
    else:
        browser = (CONFIG.get("cookies_from_browser") or "").strip().lower()
        # Explicit opt-in only — fails hard if browser is open
        allow = browser and browser not in ("0", "false", "off", "none", "")
        if allow and prefer_browser_cookies:
            opts["cookiesfrombrowser"] = (browser,)

    headers = dict(opts.get("http_headers") or {})
    headers.setdefault("User-Agent", DEFAULT_UA)
    if cookies_header and cookies_header.strip() and not cookie_path:
        headers["Cookie"] = cookies_header.strip()
    opts["http_headers"] = headers
    return cookie_path


def build_ydl_opts(
    *,
    download: bool,
    format_id: str | None,
    audio_only: bool,
    cookies: str | None = None,
    cookies_netscape: str | None = None,
    prefer_browser_cookies: bool = False,
    url: str = "",
    progress_hook=None,
    outtmpl: str | None = None,
) -> tuple[dict[str, Any], Path | None]:
    opts: dict[str, Any] = {
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "noplaylist": True,
        "ignoreerrors": False,
        "socket_timeout": 30,
        "retries": 5,
        "fragment_retries": 5,
    }
    if not download:
        opts["skip_download"] = True

    if outtmpl:
        opts["outtmpl"] = outtmpl

    if audio_only:
        opts["format"] = "bestaudio/best"
        opts["postprocessors"] = [
            {
                "key": "FFmpegExtractAudio",
                "preferredcodec": "mp3",
                "preferredquality": "192",
            }
        ]
    elif format_id:
        # Prefer chosen format; if video-only, merge bestaudio when possible
        opts["format"] = f"{format_id}+bestaudio/best/{format_id}/best"
        opts["merge_output_format"] = "mp4"
    else:
        opts["format"] = "bv*+ba/b"
        opts["merge_output_format"] = "mp4"

    cookie_path = apply_cookie_opts(
        opts,
        url=url,
        cookies_header=cookies,
        cookies_netscape=cookies_netscape,
        prefer_browser_cookies=prefer_browser_cookies,
    )

    if progress_hook:
        opts["progress_hooks"] = [progress_hook]

    return opts, cookie_path


def cleanup_cookie(path: Path | None) -> None:
    if not path:
        return
    try:
        path.unlink(missing_ok=True)
    except Exception:
        pass


def simplify_formats(raw_formats: list[dict] | None) -> list[dict]:
    if not raw_formats:
        return []
    out = []
    for f in raw_formats:
        if not f.get("format_id"):
            continue
        # Skip storyboards / images
        vcodec = f.get("vcodec") or "none"
        acodec = f.get("acodec") or "none"
        if vcodec == "none" and acodec == "none":
            continue
        ext = f.get("ext")
        if ext in ("mhtml", "jpg", "png", "webp"):
            continue
        out.append(
            {
                "format_id": f.get("format_id"),
                "ext": ext,
                "resolution": f.get("resolution"),
                "height": f.get("height"),
                "width": f.get("width"),
                "fps": f.get("fps"),
                "vcodec": vcodec,
                "acodec": acodec,
                "abr": f.get("abr"),
                "tbr": f.get("tbr"),
                "filesize": f.get("filesize"),
                "filesize_approx": f.get("filesize_approx"),
                "format_note": f.get("format_note"),
                "format": f.get("format"),
            }
        )

    def sort_key(x: dict):
        h = x.get("height") or 0
        has_v = 1 if x.get("vcodec") != "none" else 0
        has_a = 1 if x.get("acodec") != "none" else 0
        return (has_v, has_a, h, x.get("tbr") or 0)

    out.sort(key=sort_key, reverse=True)
    return out[:80]


def extract_info(
    url: str,
    cookies: str | None = None,
    cookies_netscape: str | None = None,
    prefer_browser_cookies: bool = False,
) -> dict[str, Any]:
    import yt_dlp

    opts, cookie_path = build_ydl_opts(
        download=False,
        format_id=None,
        audio_only=False,
        cookies=cookies,
        cookies_netscape=cookies_netscape,
        prefer_browser_cookies=prefer_browser_cookies,
        url=url,
    )
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
    finally:
        cleanup_cookie(cookie_path)

    if info is None:
        raise RuntimeError("Не удалось получить информацию о видео")

    # Playlist guard: take first entry if needed
    if info.get("_type") == "playlist" and info.get("entries"):
        entries = [e for e in info["entries"] if e]
        if not entries:
            raise RuntimeError("Плейлист пуст")
        info = entries[0]

    return {
        "id": info.get("id"),
        "title": info.get("title"),
        "extractor": info.get("extractor") or info.get("ie_key"),
        "webpage_url": info.get("webpage_url") or url,
        "thumbnail": info.get("thumbnail"),
        "duration": info.get("duration"),
        "uploader": info.get("uploader") or info.get("channel"),
        "formats": simplify_formats(info.get("formats")),
    }


def update_job(job_id: str, **fields: Any) -> None:
    with JOBS_LOCK:
        job = JOBS.get(job_id)
        if not job:
            return
        job.update(fields)


def run_download(
    job_id: str,
    url: str,
    format_id: str | None,
    audio_only: bool,
    cookies: str | None,
    cookies_netscape: str | None = None,
    prefer_browser_cookies: bool = False,
) -> None:
    import yt_dlp

    download_dir = Path(CONFIG["download_dir"])
    outtmpl = str(download_dir / "%(title).200B [%(id)s].%(ext)s")
    cookie_path: Path | None = None

    def hook(d: dict[str, Any]) -> None:
        status = d.get("status")
        if status == "downloading":
            total = d.get("total_bytes") or d.get("total_bytes_estimate") or 0
            downloaded = d.get("downloaded_bytes") or 0
            percent = (downloaded / total * 100.0) if total else 0.0
            update_job(
                job_id,
                status="downloading",
                percent=round(percent, 2),
                speed=d.get("speed"),
                eta=d.get("eta"),
                filename=d.get("filename"),
                message=d.get("_default_template") or "",
            )
        elif status == "finished":
            update_job(
                job_id,
                status="processing",
                percent=99.0,
                filename=d.get("filename"),
                message="Постобработка…",
            )

    try:
        update_job(job_id, status="starting", percent=0, message="Старт yt-dlp")
        opts, cookie_path = build_ydl_opts(
            download=True,
            format_id=format_id,
            audio_only=audio_only,
            cookies=cookies,
            cookies_netscape=cookies_netscape,
            prefer_browser_cookies=prefer_browser_cookies,
            url=url,
            progress_hook=hook,
            outtmpl=outtmpl,
        )
        with yt_dlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=True)
            filename = None
            if info:
                filename = ydl.prepare_filename(info)
                # audio extract may change ext
                if audio_only:
                    base, _ = os.path.splitext(filename)
                    candidate = base + ".mp3"
                    if os.path.exists(candidate):
                        filename = candidate
            update_job(
                job_id,
                status="finished",
                percent=100.0,
                filename=filename,
                title=info.get("title") if info else None,
                message="Готово",
            )
    except Exception as e:
        err = str(e)
        if "empty media response" in err.lower() or "login" in err.lower():
            err += (
                " | Подсказка FDFN: залогинься в Instagram в Chrome, "
                "перезапусти companion, в config.json cookies_from_browser=chrome|edge"
            )
        update_job(
            job_id,
            status="error",
            error=err,
            message="Ошибка",
            traceback=traceback.format_exc(),
        )
    finally:
        cleanup_cookie(cookie_path)


class Handler(BaseHTTPRequestHandler):
    server_version = "FDFNCompanion/0.1"

    def log_message(self, fmt: str, *args: Any) -> None:
        sys.stderr.write("[FDFN] " + (fmt % args) + "\n")

    def _send(self, code: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-FDFN-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()
        self.wfile.write(body)

    def _unauthorized(self) -> None:
        self._send(401, {"error": "Unauthorized: bad or missing X-FDFN-Token"})

    def _check_token(self) -> bool:
        expected = CONFIG.get("token", "") or ""
        token = self.headers.get("X-FDFN-Token") or ""
        if not token:
            qs = parse_qs(urlparse(self.path).query)
            token = (qs.get("token") or [""])[0]
        if not expected or not token:
            return False
        try:
            return secrets.compare_digest(token, expected)
        except Exception:
            return False

    def _send_file(self, path: Path, download_name: str | None = None) -> None:
        if not path.is_file():
            return self._send(404, {"error": "File not found"})
        # Stay inside download_dir for safety
        try:
            path.resolve().relative_to(Path(CONFIG["download_dir"]).resolve())
        except ValueError:
            return self._send(403, {"error": "Path not allowed"})

        data = path.read_bytes()
        name = download_name or path.name
        ctype = mimetypes.guess_type(name)[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header(
            "Content-Disposition",
            f'attachment; filename="{name.replace(chr(34), "")}"',
        )
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(data)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0:
            return {}
        if length > 2_000_000:
            raise ValueError("Тело запроса слишком большое")
        raw = self.rfile.read(length)
        if not raw:
            return {}
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON должен быть объектом")
        return data

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, X-FDFN-Token")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        if not self._check_token():
            return self._unauthorized()

        path = urlparse(self.path).path.rstrip("/") or "/"

        if path == "/health" or path == "/settings":
            return self._send(
                200,
                {
                    "ok": True,
                    "name": "FDFN Companion",
                    "version": "0.1.0",
                    "yt_dlp_version": yt_dlp_version(),
                    "download_dir": CONFIG["download_dir"],
                    "port": CONFIG.get("port"),
                },
            )

        m_file = re.fullmatch(r"/jobs/([a-f0-9\-]+)/file", path)
        if m_file:
            job_id = m_file.group(1)
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                return self._send(404, {"error": "Job not found"})
            if job.get("status") != "finished":
                return self._send(409, {"error": "Job not finished"})
            fp = job.get("filename")
            if not fp:
                return self._send(404, {"error": "No file for job"})
            return self._send_file(Path(fp), download_name=Path(fp).name)

        m = re.fullmatch(r"/jobs/([a-f0-9\-]+)", path)
        if m:
            job_id = m.group(1)
            with JOBS_LOCK:
                job = JOBS.get(job_id)
            if not job:
                return self._send(404, {"error": "Job not found"})
            # Don't leak full traceback to UI unless useful — include error only
            fname = job.get("filename")
            public = {
                k: job.get(k)
                for k in (
                    "id",
                    "status",
                    "percent",
                    "filename",
                    "title",
                    "message",
                    "error",
                    "speed",
                    "eta",
                )
            }
            if fname:
                public["basename"] = Path(fname).name
                public["download_dir"] = CONFIG.get("download_dir")
            return self._send(200, public)

        return self._send(404, {"error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        if not self._check_token():
            return self._unauthorized()

        path = urlparse(self.path).path.rstrip("/") or "/"
        try:
            data = self._read_json()
        except Exception as e:
            return self._send(400, {"error": f"Bad JSON: {e}"})

        if path == "/info":
            url = (data.get("url") or "").strip()
            if not url or not is_safe_http_url(url):
                return self._send(400, {"error": "Нужен валидный http(s) URL"})
            cookies = data.get("cookies")
            cookies_netscape = data.get("cookies_netscape")
            prefer_browser = bool(data.get("prefer_browser_cookies"))
            try:
                info = extract_info(
                    url,
                    cookies=cookies,
                    cookies_netscape=cookies_netscape,
                    prefer_browser_cookies=prefer_browser,
                )
                return self._send(200, info)
            except Exception as e:
                return self._send(502, {"error": str(e)})

        if path == "/download":
            url = (data.get("url") or "").strip()
            if not url or not is_safe_http_url(url):
                return self._send(400, {"error": "Нужен валидный http(s) URL"})
            format_id = data.get("format_id") or None
            if format_id is not None:
                format_id = str(format_id)
                if not re.fullmatch(r"[A-Za-z0-9._+\-:/]{1,64}", format_id):
                    return self._send(400, {"error": "Некорректный format_id"})
            audio_only = bool(data.get("audio_only"))
            cookies = data.get("cookies")
            cookies_netscape = data.get("cookies_netscape")
            prefer_browser = bool(data.get("prefer_browser_cookies"))

            job_id = str(uuid.uuid4())
            with JOBS_LOCK:
                JOBS[job_id] = {
                    "id": job_id,
                    "status": "queued",
                    "percent": 0,
                    "url": url,
                }

            t = threading.Thread(
                target=run_download,
                args=(
                    job_id,
                    url,
                    format_id,
                    audio_only,
                    cookies,
                    cookies_netscape,
                    prefer_browser,
                ),
                daemon=True,
            )
            t.start()
            return self._send(200, {"id": job_id, "status": "queued"})

        if path == "/settings":
            # GET-like via POST not used; handle below for POST set
            pass

        if path == "/set-download-dir":
            new_dir = (data.get("download_dir") or "").strip()
            if not new_dir:
                return self._send(400, {"error": "Пустой путь"})
            p = Path(new_dir)
            try:
                p.mkdir(parents=True, exist_ok=True)
            except Exception as e:
                return self._send(400, {"error": f"Не создать папку: {e}"})
            CONFIG["download_dir"] = str(p.resolve())
            try:
                with CONFIG_PATH.open("w", encoding="utf-8") as f:
                    json.dump(CONFIG, f, indent=2, ensure_ascii=False)
            except Exception as e:
                return self._send(500, {"error": f"Не сохранить config: {e}"})
            return self._send(
                200,
                {"ok": True, "download_dir": CONFIG["download_dir"]},
            )

        if path == "/pick-folder":
            # Native Windows folder dialog (PowerShell) — user picks save path once
            try:
                chosen = pick_folder_windows(
                    CONFIG.get("download_dir") or str(DEFAULT_DOWNLOAD_DIR)
                )
            except Exception as e:
                return self._send(500, {"error": f"Диалог папки: {e}"})
            if not chosen:
                return self._send(200, {"ok": False, "cancelled": True})
            p = Path(chosen)
            try:
                p.mkdir(parents=True, exist_ok=True)
            except Exception as e:
                return self._send(400, {"error": f"Не создать папку: {e}"})
            CONFIG["download_dir"] = str(p.resolve())
            try:
                with CONFIG_PATH.open("w", encoding="utf-8") as f:
                    json.dump(CONFIG, f, indent=2, ensure_ascii=False)
            except Exception as e:
                return self._send(500, {"error": f"Не сохранить config: {e}"})
            return self._send(
                200,
                {"ok": True, "download_dir": CONFIG["download_dir"]},
            )

        return self._send(404, {"error": "Not found"})


def pick_folder_windows(initial: str | None = None) -> str | None:
    """Show native folder picker (Windows). Returns path or None if cancelled."""
    import subprocess

    init = (initial or "").replace("'", "''")
    ps = f"""
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = 'FDFN: папка для загрузок'
$dialog.ShowNewFolderButton = $true
"""
    if init:
        ps += f"$dialog.SelectedPath = '{init}'\n"
    ps += """
$res = $dialog.ShowDialog()
if ($res -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dialog.SelectedPath
}
"""
    # Use -STA for WinForms
    completed = subprocess.run(
        [
            "powershell",
            "-NoProfile",
            "-STA",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            ps,
        ],
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    out = (completed.stdout or "").strip()
    if completed.returncode != 0 and not out:
        err = (completed.stderr or "").strip()
        raise RuntimeError(err or "Folder dialog failed")
    return out or None


def main() -> None:
    global CONFIG
    ensure_yt_dlp()
    CONFIG = load_or_create_config()
    host = CONFIG["host"]
    port = int(CONFIG["port"])

    httpd = ThreadingHTTPServer((host, port), Handler)
    print("=" * 56)
    print("  FDFN Companion")
    print(f"  http://{host}:{port}")
    print(f"  token: {CONFIG['token']}")
    print(f"  downloads: {CONFIG['download_dir']}")
    print(f"  yt-dlp: {yt_dlp_version()}")
    print("  Stop: Ctrl+C")
    print("=" * 56)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n[FDFN] stopped")
        httpd.server_close()


if __name__ == "__main__":
    main()
