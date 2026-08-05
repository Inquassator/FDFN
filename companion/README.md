# FDFN Companion

The Companion is FDFN's trusted local process. Chrome or Edge starts it through
Native Messaging, so it does not listen on a TCP port. Each browser request uses
a short-lived host process; downloads run in a separate bounded queue worker.

Release builds contain their own yt-dlp, FFmpeg, ffprobe, and Deno executables.
Runtime configuration, queue history, temporary cookies, and logs live in
`%LOCALAPPDATA%\FDFN`.

## Source-mode checks

```powershell
python -m pip install -r requirements.txt
python fdfn_native_host.py --version
```

`python fdfn_native_host.py` without flags expects Chrome's length-prefixed
Native Messaging protocol on stdin; it is not an interactive CLI.

Development-only overrides are `FDFN_DATA_DIR`, `FDFN_YTDLP`, `FDFN_FFMPEG`,
and `FDFN_DENO`. They are not required by installed users.
