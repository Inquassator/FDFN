# Release checklist

The automated workflow builds artifacts after a `v*` tag. Before tagging a beta:

## Automated

- `python -m unittest discover -s tests -p "test_*.py" -v`
- `ruff check companion tests` and `ruff format --check companion tests`
- all JavaScript syntax and extension policy checks
- publisher SHA-256 verification for pinned yt-dlp, Deno, and FFmpeg archives
- PyInstaller executable version and framed Native Messaging health smoke tests
- SHA-256 file for the final setup and extension archive

## Manual on a clean Windows user account

- [ ] Enable GitHub private vulnerability reporting and required branch checks.
- [ ] Verify release SHA-256 values before running setup.
- [ ] Install without Python and without administrator privileges.
- [ ] Load the release extension and pass the onboarding health check in Chrome.
- [ ] Repeat the health check in Edge.
- [ ] Download a public YouTube video and MP3; verify the final paths.
- [ ] Cancel an active job and retry a failed/cancelled job.
- [ ] Close the browser during a queued job, reopen it, and verify recovery.
- [ ] Enable social cookies, test a private item, then disable the permission.
- [ ] Upgrade over the previous beta and confirm settings/history remain.
- [ ] Uninstall, confirm the Native Messaging registry entries are removed, and
      confirm downloaded files are untouched.
- [ ] Review SmartScreen and antivirus results for the unsigned beta installer.

Do not publish generated `vendor/`, `dist/`, `build/`, or `release/` contents in
the Git tree. GitHub Release assets are attached by the workflow.
