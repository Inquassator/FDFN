# Third-party notices

The MIT license in `LICENSE` covers the FDFN source code. Release installers
also aggregate independent runtime programs. Those programs keep their own
licenses; the installer does not relicense them as MIT.

| Component | Purpose | License / source |
|---|---|---|
| yt-dlp official Windows executable | Media extraction and download | Core is Unlicense; its packaged dependencies use the licenses collected in `licenses/yt-dlp-THIRD_PARTY_LICENSES.txt`. [Source](https://github.com/yt-dlp/yt-dlp) |
| FFmpeg and ffprobe, Gyan essentials build | Remuxing and audio/video post-processing | GPLv3 build. Corresponding source revision is linked by the build provider. [Builds and source links](https://www.gyan.dev/ffmpeg/builds/) |
| Deno | Restricted JavaScript runtime used by yt-dlp for YouTube challenges | MIT. [Source](https://github.com/denoland/deno) |
| Python runtime | Runtime embedded in FDFN Companion | Python Software Foundation License. [Source](https://github.com/python/cpython) |
| PyInstaller bootloader | Packages the Python companion | GPLv2-or-later with a bootloader exception. [Source](https://github.com/pyinstaller/pyinstaller) |

The release build downloads the full relevant license texts into the
installer's `licenses/` directory and records artifact versions and SHA-256
digests in `RUNTIME_VERSIONS.json`.
