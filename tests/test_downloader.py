from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "companion"))

from fdfn.downloader import _download_command, _format_args, _simplify_formats  # noqa: E402


class DownloaderTests(unittest.TestCase):
    def test_marks_video_only_format_for_audio_merge(self) -> None:
        formats = _simplify_formats(
            [
                {
                    "format_id": "137",
                    "ext": "mp4",
                    "height": 1080,
                    "vcodec": "avc1",
                    "acodec": "none",
                },
                {
                    "format_id": "18",
                    "ext": "mp4",
                    "height": 360,
                    "vcodec": "avc1",
                    "acodec": "mp4a",
                },
            ]
        )
        by_id = {item["format_id"]: item for item in formats}
        self.assertTrue(by_id["137"]["needs_audio"])
        self.assertFalse(by_id["18"]["needs_audio"])

    def test_selected_progressive_format_is_not_merged_twice(self) -> None:
        args = _format_args({"format_id": "18", "needs_audio": False, "audio_only": False})
        self.assertIn("18", args)
        self.assertNotIn("18+bestaudio/18/best", args)

    def test_video_only_format_gets_audio_fallback(self) -> None:
        args = _format_args({"format_id": "137", "needs_audio": True, "audio_only": False})
        self.assertIn("137+bestaudio/137/best", args)

    def test_print_markers_do_not_disable_progress(self) -> None:
        command = _download_command(
            {
                "url": "https://example.com/video",
                "format_id": None,
                "needs_audio": False,
                "audio_only": False,
                "cookie_path": None,
            }
        )
        self.assertIn("--print", command)
        self.assertIn("--progress", command)
        self.assertIn("--no-color", command)


if __name__ == "__main__":
    unittest.main()
