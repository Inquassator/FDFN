from __future__ import annotations

import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "companion"))

from fdfn.jobs import JobStore  # noqa: E402


class JobStoreTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.store = JobStore(Path(self.temp.name) / "jobs.sqlite3")

    def tearDown(self) -> None:
        self.temp.cleanup()

    def create_job(self):
        return self.store.create(
            url="https://example.com/video",
            format_id="137",
            needs_audio=True,
            audio_only=False,
            output_dir=self.temp.name,
            cookie_path=None,
        )

    def test_create_claim_finish_and_list(self) -> None:
        created = self.create_job()
        self.assertEqual(created["status"], "queued")
        claimed = self.store.claim_next()
        self.assertEqual(claimed["id"], created["id"])
        self.assertEqual(claimed["status"], "starting")
        self.store.update(created["id"], status="finished", percent=100, filename="video.mp4")
        listed = self.store.list()
        self.assertEqual(listed[0]["status"], "finished")
        self.assertEqual(JobStore.public(listed[0])["basename"], "video.mp4")

    def test_cancel_queued_job(self) -> None:
        job = self.store.create(
            url="https://example.com/video",
            format_id=None,
            needs_audio=False,
            audio_only=False,
            output_dir=self.temp.name,
            cookie_path="temporary-cookie.txt",
        )
        with patch("fdfn.jobs.remove_temporary_file") as remove:
            cancelled = self.store.request_cancel(job["id"])
            remove.assert_called_once_with("temporary-cookie.txt")
        self.assertEqual(cancelled["status"], "cancelled")
        self.assertIsNone(cancelled["cookie_path"])
        self.assertIsNone(self.store.claim_next())

    def test_retry_terminal_job(self) -> None:
        job = self.create_job()
        self.store.update(job["id"], status="error", error="failed")
        retried = self.store.retry(job["id"])
        self.assertIsNotNone(retried)
        self.assertNotEqual(retried["id"], job["id"])
        self.assertEqual(retried["status"], "queued")

    def test_recover_interrupted_jobs(self) -> None:
        job = self.create_job()
        self.store.update(job["id"], status="downloading")
        self.assertTrue(self.store.has_pending())
        self.store.recover_interrupted()
        self.assertEqual(self.store.get(job["id"])["status"], "queued")

    def test_terminal_jobs_are_not_pending(self) -> None:
        job = self.create_job()
        self.store.update(job["id"], status="finished")
        self.assertFalse(self.store.has_pending())

    def test_recovery_cleans_cookie_for_cancelled_active_job(self) -> None:
        job = self.store.create(
            url="https://example.com/video",
            format_id=None,
            needs_audio=False,
            audio_only=False,
            output_dir=self.temp.name,
            cookie_path="interrupted-cookie.txt",
        )
        self.store.update(job["id"], status="downloading", cancel_requested=1)
        with patch("fdfn.jobs.remove_temporary_file") as remove:
            self.store.recover_interrupted()
            remove.assert_called_once_with("interrupted-cookie.txt")
        recovered = self.store.get(job["id"])
        self.assertEqual(recovered["status"], "cancelled")
        self.assertIsNone(recovered["cookie_path"])

    def test_clear_history_cleans_terminal_cookie(self) -> None:
        job = self.store.create(
            url="https://example.com/video",
            format_id=None,
            needs_audio=False,
            audio_only=False,
            output_dir=self.temp.name,
            cookie_path="terminal-cookie.txt",
        )
        self.store.update(job["id"], status="error")
        with patch("fdfn.jobs.remove_temporary_file") as remove:
            self.assertEqual(self.store.clear_terminal(), 1)
            remove.assert_called_once_with("terminal-cookie.txt")

    def test_clear_terminal_keeps_active(self) -> None:
        finished = self.create_job()
        active = self.create_job()
        self.store.update(finished["id"], status="finished")
        self.assertEqual(self.store.clear_terminal(), 1)
        self.assertIsNone(self.store.get(finished["id"]))
        self.assertIsNotNone(self.store.get(active["id"]))


if __name__ == "__main__":
    unittest.main()
