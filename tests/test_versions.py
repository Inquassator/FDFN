from __future__ import annotations

import json
import re
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "companion"))

from fdfn import COMPANION_VERSION  # noqa: E402


class VersionConsistencyTests(unittest.TestCase):
    def test_public_versions_stay_in_sync(self) -> None:
        manifest = json.loads((ROOT / "extension" / "manifest.json").read_text(encoding="utf-8"))
        installer = (ROOT / "installer" / "fdfn.iss").read_text(encoding="utf-8")
        match = re.search(r'^#define MyAppVersion "([^"]+)"$', installer, re.MULTILINE)
        self.assertIsNotNone(match)
        self.assertEqual(manifest["version_name"], COMPANION_VERSION)
        self.assertEqual(match.group(1), COMPANION_VERSION)
        public_version = COMPANION_VERSION.split("-", 1)[0]
        manifest_parts = manifest["version"].split(".")
        self.assertEqual(".".join(manifest_parts[:3]), public_version)


if __name__ == "__main__":
    unittest.main()
