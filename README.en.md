# FDFN — Fast Download From Net

FDFN is a local, open-source video and audio downloader for Chrome and Edge on
Windows. The browser extension provides the UI; a per-user Companion runs
yt-dlp, FFmpeg, and Deno on the same computer.

[Русский README](README.md) · [Install](docs/INSTALL.md) ·
[Troubleshooting](docs/TROUBLESHOOTING.md) · [Privacy](PRIVACY.md)

> Beta software. FDFN does not bypass DRM. Only download material you are
> entitled to save; see [docs/LEGAL.md](docs/LEGAL.md).

## Highlights

- Best-video and MP3 shortcuts plus an explicit format picker.
- Persistent single-worker queue with progress, cancel, history, and retry.
- Fixed download folder or a folder prompt for each job.
- Cookies are disabled by default and require an explicit optional permission.
- No cloud service, account, analytics, localhost HTTP server, or shared token.
- Supports the sites handled by yt-dlp; YouTube, Instagram, and TikTok have
  first-class page controls.

## Install

1. Download `FDFN-Extension.zip` and `FDFN-Setup.exe` from the
   [latest release](https://github.com/Inquassator/FDFN/releases/latest).
2. Run the setup file. Python and manual dependency setup are not required.
3. Extract the extension archive, open `chrome://extensions` or
   `edge://extensions`, enable Developer mode, and choose **Load unpacked**.
4. Open FDFN and use **Check Companion**.

The manual browser step remains necessary until FDFN is distributed through a
browser store. See [docs/INSTALL.md](docs/INSTALL.md) for checksums and updates.

## Development

```powershell
python -m pip install -r companion/requirements-dev.txt
python -m unittest discover -s tests -p "test_*.py" -v
ruff check companion tests
node tests/check_extension.mjs
```

Run `.\scripts\build-release.ps1` on Windows with Python 3.12 and Inno Setup 6
to create the installer and extension archive.

FDFN source code is [MIT licensed](LICENSE). Bundled independent runtimes retain
their own licenses; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
