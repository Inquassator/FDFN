#!/usr/bin/env python3
"""
FDFN Native Messaging host.

Chrome extension talks here via chrome.runtime.sendNativeMessage.
Protocol: 4-byte little-endian length + UTF-8 JSON (stdio).

Actions:
  - ping
  - status
  - ensure_running  → start server.py if not already listening
"""

from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SERVER = ROOT / "server.py"
CONFIG = ROOT / "config.json"
DEFAULT_PORT = 8765


def read_message() -> dict | None:
    raw_len = sys.stdin.buffer.read(4)
    if not raw_len or len(raw_len) < 4:
        return None
    (length,) = struct.unpack("=I", raw_len)
    if length == 0 or length > 10_000_000:
        return None
    data = sys.stdin.buffer.read(length)
    if not data:
        return None
    return json.loads(data.decode("utf-8"))


def send_message(msg: dict) -> None:
    data = json.dumps(msg, ensure_ascii=False).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("=I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def get_port() -> int:
    try:
        if CONFIG.exists():
            cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
            return int(cfg.get("port") or DEFAULT_PORT)
    except Exception:
        pass
    return DEFAULT_PORT


def get_token() -> str:
    try:
        if CONFIG.exists():
            cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
            return str(cfg.get("token") or "")
    except Exception:
        pass
    return "fdfn-dev-token-change-me"


def health_ok(port: int | None = None) -> bool:
    port = port or get_port()
    token = get_token()
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/health",
        headers={"X-FDFN-Token": token, "Accept": "application/json"},
        method="GET",
    )
    try:
        with urllib.request.urlopen(req, timeout=1.5) as resp:
            return 200 <= resp.status < 300
    except Exception:
        return False


def start_server() -> dict:
    if not SERVER.is_file():
        return {
            "ok": False,
            "error": f"server.py not found at {SERVER}",
            "hint": "Re-run install-native-host.bat",
        }

    # Detached process so host can exit after Chrome gets the reply
    creationflags = 0
    if sys.platform == "win32":
        # DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
        creationflags = 0x00000008 | 0x00000200 | 0x08000000

    log_path = ROOT / "companion.log"
    try:
        log_f = open(log_path, "a", encoding="utf-8", errors="replace")
    except Exception:
        log_f = subprocess.DEVNULL

    env = os.environ.copy()
    env["PYTHONUNBUFFERED"] = "1"

    try:
        subprocess.Popen(
            [sys.executable, str(SERVER)],
            cwd=str(ROOT),
            stdin=subprocess.DEVNULL,
            stdout=log_f,
            stderr=log_f,
            env=env,
            creationflags=creationflags,
            close_fds=True,
        )
    except Exception as e:
        return {"ok": False, "error": f"Failed to start: {e}"}

    port = get_port()
    for _ in range(40):  # ~10s
        time.sleep(0.25)
        if health_ok(port):
            return {
                "ok": True,
                "status": "started",
                "port": port,
                "dir": str(ROOT),
            }

    return {
        "ok": False,
        "error": "Companion started but /health did not respond in time",
        "hint": f"Check {log_path}",
        "port": port,
    }


def handle(msg: dict) -> dict:
    action = (msg or {}).get("action") or "ping"
    port = get_port()

    if action == "ping":
        return {"ok": True, "pong": True, "dir": str(ROOT)}

    if action == "status":
        up = health_ok(port)
        return {
            "ok": True,
            "running": up,
            "port": port,
            "dir": str(ROOT),
            "server": str(SERVER),
        }

    if action == "ensure_running":
        if health_ok(port):
            return {
                "ok": True,
                "status": "already_running",
                "port": port,
                "dir": str(ROOT),
            }
        return start_server()

    return {"ok": False, "error": f"Unknown action: {action}"}


def main() -> None:
    # Never print to stdout except protocol messages
    while True:
        msg = read_message()
        if msg is None:
            break
        try:
            reply = handle(msg)
        except Exception as e:
            reply = {"ok": False, "error": str(e)}
        try:
            send_message(reply)
        except Exception:
            break


if __name__ == "__main__":
    main()
