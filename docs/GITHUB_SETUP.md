# GitHub repository setup

The local history already contains a pre-refactor checkpoint and the public
release work on `refactor/public-release`. To publish after reviewing the local
commit:

```powershell
gh auth login
gh repo create Inquassator/FDFN --public --source . --remote origin
git push -u origin main
git push -u origin refactor/public-release
```

Then open a pull request from `refactor/public-release` into `main`. Do not ask
GitHub to add a README, license, or `.gitignore`; those files already exist.

Recommended repository settings before the first public beta:

- enable Issues and **Private vulnerability reporting**;
- protect `main`: require the `Test / test` check and one approving review;
- disallow force-pushes and branch deletion on `main`;
- enable Dependabot alerts and secret scanning;
- keep Actions permissions at read-only by default; the release workflow grants
  `contents: write` only to its own job;
- add topics such as `yt-dlp`, `chrome-extension`, `native-messaging`, and
  `video-downloader`;
- write a short repository description and set the website to the latest release.

## First beta

After the PR is merged, complete [RELEASE.md](RELEASE.md), then:

```powershell
git switch main
git pull --ff-only
git tag -a v0.5.0-beta.1 -m "FDFN 0.5.0 beta 1"
git push origin v0.5.0-beta.1
```

The tag starts `.github/workflows/release.yml`, which retests the source,
verifies runtime checksums, builds the installer and extension archive, and
attaches them with `SHA256SUMS.txt` to a prerelease.
