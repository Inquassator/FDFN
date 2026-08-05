from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "companion"))

from fdfn.security import validate_format_id, validate_public_http_url  # noqa: E402


class SecurityTests(unittest.TestCase):
    def test_blocks_private_and_ambiguous_addresses(self) -> None:
        blocked = [
            "http://127.0.0.1/video",
            "http://10.0.0.1/video",
            "http://172.16.0.1/video",
            "http://192.168.1.1/video",
            "http://[::1]/video",
            "http://[fe80::1]/video",
            "http://2130706433/video",
            "http://0x7f000001/video",
            "http://localhost/video",
            "http://service.internal/video",
        ]
        for url in blocked:
            with self.subTest(url=url), self.assertRaises(ValueError):
                validate_public_http_url(url, resolve_dns=False)

    def test_normalizes_safe_url(self) -> None:
        self.assertEqual(
            validate_public_http_url("HTTPS://Example.COM/video?q=1#fragment", resolve_dns=False),
            "https://example.com/video?q=1",
        )

    def test_rejects_credentials_and_non_http(self) -> None:
        for url in ("file:///etc/passwd", "ftp://example.com/a", "https://user:pass@example.com"):
            with self.subTest(url=url), self.assertRaises(ValueError):
                validate_public_http_url(url, resolve_dns=False)

    def test_format_id_allowlist(self) -> None:
        self.assertEqual(validate_format_id("137-dash"), "137-dash")
        self.assertIsNone(validate_format_id(None))
        for value in ("best video", "$(whoami)", "x" * 65, "a,b"):
            with self.subTest(value=value), self.assertRaises(ValueError):
                validate_format_id(value)


if __name__ == "__main__":
    unittest.main()
