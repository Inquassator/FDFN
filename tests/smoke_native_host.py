from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import tempfile
from pathlib import Path


def health_round_trip(command: list[str]) -> dict[str, object]:
    request = json.dumps({"action": "health", "payload": {}}).encode()
    frame = struct.pack("=I", len(request)) + request
    with tempfile.TemporaryDirectory() as data_dir:
        environment = os.environ.copy()
        environment["FDFN_DATA_DIR"] = data_dir
        completed = subprocess.run(
            command,
            input=frame,
            capture_output=True,
            timeout=30,
            env=environment,
        )
    if completed.returncode != 0:
        raise RuntimeError(completed.stderr.decode(errors="replace"))
    if len(completed.stdout) < 4:
        raise RuntimeError("Native host returned no framed response")
    (length,) = struct.unpack("=I", completed.stdout[:4])
    response = json.loads(completed.stdout[4 : 4 + length])
    if not response.get("ok"):
        raise RuntimeError(str(response.get("error") or "Native host health failed"))
    result = response.get("result")
    if not isinstance(result, dict) or result.get("protocolVersion") != 1:
        raise RuntimeError("Native host returned an incompatible protocol version")
    return result


def main() -> int:
    if len(sys.argv) not in {2, 3} or (len(sys.argv) == 3 and sys.argv[2] != "--require-runtime"):
        print(
            "usage: smoke_native_host.py <host executable or script> [--require-runtime]",
            file=sys.stderr,
        )
        return 2
    target = Path(sys.argv[1]).resolve()
    command = [sys.executable, str(target)] if target.suffix == ".py" else [str(target)]
    result = health_round_trip(command)
    if len(sys.argv) == 3:
        missing = [
            field
            for field in ("ytDlpVersion", "ffmpegVersion", "jsRuntimeVersion")
            if not result.get(field)
        ]
        if missing:
            raise RuntimeError(f"Packaged runtime is incomplete: {', '.join(missing)}")
    print(
        f"native health ok: companion={result.get('companionVersion')} "
        f"protocol={result.get('protocolVersion')} yt-dlp={result.get('ytDlpVersion')} "
        f"ffmpeg={result.get('ffmpegVersion')} js={result.get('jsRuntimeVersion')}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
