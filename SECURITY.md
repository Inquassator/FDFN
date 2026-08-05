# Security policy

## Reporting a vulnerability

Please use GitHub's **Report a vulnerability** / private security advisory for
this repository. Do not open a public issue for a vulnerability that could
expose cookies, local files, or execute commands. Include affected versions,
reproduction steps, impact, and a minimal proof of concept without real secrets.

The project is currently beta; security fixes target the latest beta release.

## Security model

- The Companion is reachable through Chrome Native Messaging only and accepts
  the fixed official extension origin.
- It has no localhost HTTP server and no CORS surface.
- Untrusted URLs and format identifiers are validated and subprocesses are
  launched without a shell.
- Cookies are optional, stay local, and are placed in short-lived files.
- Release dependency downloads are checked against publisher-provided SHA-256
  digests; release artifacts also ship their own checksums.

This model does not protect a machine that is already compromised, a malicious
browser extension with OS-level access, or a user who manually replaces the
installed executable or registry manifest.
