#!/usr/bin/env python3
"""FDFN Native Messaging host and detached queue-worker entry point."""

from __future__ import annotations

import json
import os
import struct
import sys
import traceback
from typing import Any

from fdfn import COMPANION_VERSION
from fdfn.downloader import run_queue_worker
from fdfn.service import CompanionService

MAX_MESSAGE_BYTES = 16 * 1024 * 1024


def _binary_stdio_windows() -> None:
    if sys.platform != "win32":
        return
    import msvcrt

    msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
    msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)


def read_message() -> dict[str, Any] | None:
    raw_length = sys.stdin.buffer.read(4)
    if not raw_length:
        return None
    if len(raw_length) != 4:
        raise ValueError("Некорректный заголовок Native Messaging")
    (length,) = struct.unpack("=I", raw_length)
    if length <= 0 or length > MAX_MESSAGE_BYTES:
        raise ValueError("Некорректный размер Native Messaging сообщения")
    data = sys.stdin.buffer.read(length)
    if len(data) != length:
        raise ValueError("Native Messaging сообщение получено не полностью")
    decoded = json.loads(data.decode("utf-8"))
    if not isinstance(decoded, dict):
        raise ValueError("Native Messaging сообщение должно быть объектом")
    return decoded


def send_message(message: dict[str, Any]) -> None:
    data = json.dumps(message, ensure_ascii=False).encode("utf-8")
    if len(data) > 1024 * 1024:
        data = json.dumps(
            {"ok": False, "error": "Ответ companion превышает лимит Native Messaging"},
            ensure_ascii=False,
        ).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("=I", len(data)))
    sys.stdout.buffer.write(data)
    sys.stdout.buffer.flush()


def serve_native_messages() -> int:
    _binary_stdio_windows()
    service = CompanionService()
    while True:
        try:
            message = read_message()
            if message is None:
                return 0
            result = service.handle(message)
            send_message({"ok": True, "result": result})
        except Exception as exc:
            print(traceback.format_exc(), file=sys.stderr, flush=True)
            try:
                send_message(
                    {
                        "ok": False,
                        "error": str(exc) or exc.__class__.__name__,
                        "errorType": exc.__class__.__name__,
                    }
                )
            except Exception:
                return 1


def main() -> int:
    if "--version" in sys.argv:
        print(COMPANION_VERSION)
        return 0
    if "--queue-worker" in sys.argv:
        return run_queue_worker()
    return serve_native_messages()


if __name__ == "__main__":
    raise SystemExit(main())
