# Privacy

FDFN has no project-operated backend, account system, telemetry, analytics, or
advertising. The extension and Companion operate locally.

Data handled by FDFN:

- The current tab URL is sent from the extension to the local Companion when
  you ask for formats or start a download.
- yt-dlp connects directly to that site and any media/CDN endpoints it uses.
- Job URL, title, status, and local filename are stored in
  `%LOCALAPPDATA%\FDFN\jobs.sqlite3` until you clear history.
- The selected download directory is stored in
  `%LOCALAPPDATA%\FDFN\config.json`.
- Browser cookies are disabled by default. If you opt in, matching cookies are
  sent only through Native Messaging to the local process, written to a
  temporary file, and deleted when the operation ends.
- **Update yt-dlp** contacts the official yt-dlp GitHub release service.

FDFN does not upload this information to its maintainers. The downloaded site,
its CDN, GitHub during an update, your browser vendor, and your network provider
may independently receive network metadata under their own policies.

To remove local FDFN metadata, clear history in the popup and delete
`%LOCALAPPDATA%\FDFN` after uninstalling the Companion. Downloaded media is not
deleted automatically.
