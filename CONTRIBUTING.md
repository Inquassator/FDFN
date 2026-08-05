# Contributing

Issues and focused pull requests are welcome. For a bug, include the browser,
FDFN/yt-dlp versions, public test URL when possible, expected behavior, and the
redacted error. Never attach cookies, private URLs, database files, or logs with
personal paths.

## Local checks

Use Python 3.12 and Node.js 22 on Windows:

```powershell
python -m pip install -r companion/requirements-dev.txt
python -m unittest discover -s tests -p "test_*.py" -v
ruff check companion tests
node tests/check_extension.mjs
node --experimental-default-type=module --check extension/background/service-worker.js
node --experimental-default-type=module --check extension/popup/popup.js
node --check extension/content/content.js
```

For source-mode metadata checks, install `companion/requirements.txt`. Release
runtime executables belong in ignored `vendor/` and must not be committed.

To test the unpacked extension against a packaged local build:

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\download-runtime.ps1
powershell -ExecutionPolicy Bypass -File .\scripts\build-companion.ps1 -SkipRuntimeDownload
powershell -ExecutionPolicy Bypass -File .\scripts\register-dev-host.ps1
```

Restart the browser after registration. Run `scripts/unregister-dev-host.ps1`
when finished; it removes only registry values that still point to the dev
manifest and does not delete downloads or queue history.

## Pull requests

- Keep required browser permissions minimal; new host/cookie access must remain
  optional and user initiated.
- Do not add a localhost API, hard-coded secret, `shell=True`, or remote
  telemetry without prior design discussion.
- Add or update tests and user-facing docs for behavior changes.
- Use concise commits such as `fix: preserve queue after browser restart`.
- Confirm that third-party files and licenses are compatible before bundling.

Security reports follow [SECURITY.md](SECURITY.md), not public issues.
