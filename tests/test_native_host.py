from __future__ import annotations

import json
import os
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
HOST = ROOT / "companion" / "fdfn_native_host.py"


class NativeHostTests(unittest.TestCase):
    def test_framed_health_round_trip(self) -> None:
        request = json.dumps({"action": "health", "payload": {}}).encode()
        frame = struct.pack("=I", len(request)) + request
        with tempfile.TemporaryDirectory() as data_dir:
            environment = os.environ.copy()
            environment["FDFN_DATA_DIR"] = data_dir
            completed = subprocess.run(
                [sys.executable, str(HOST)],
                input=frame,
                capture_output=True,
                timeout=30,
                env=environment,
            )
        self.assertEqual(completed.returncode, 0, completed.stderr.decode(errors="replace"))
        self.assertGreaterEqual(len(completed.stdout), 4)
        (length,) = struct.unpack("=I", completed.stdout[:4])
        response = json.loads(completed.stdout[4 : 4 + length])
        self.assertTrue(response["ok"])
        self.assertEqual(response["result"]["protocolVersion"], 1)
        self.assertIn("companionVersion", response["result"])
        self.assertTrue(Path(response["result"]["companionPath"]).is_file())


if __name__ == "__main__":
    unittest.main()
