# Spotify Migration Tool

Copy your whole Spotify library from one account to another: liked songs, playlists, saved albums, podcasts, saved episodes and followed artists. Ordered mode is the default.

Built with Expo (React Native) and [React Native Reusables](https://reactnativereusables.com) (shadcn/ui for React Native). It runs in the browser on your computer; the same code runs on iOS and Android.

![Choose what to copy](docs/screenshots/ready.png)

## What it does

- **Same order.** Liked songs are added oldest first, so the newest ends up on top like on the source account. Playlist tracks keep their order. Playlists are added oldest first, so "Recently added" matches.
- **Original dates when Spotify allows it.** Apps in Extended Quota mode keep the date each song was liked. Development Mode apps (the usual case) save songs one by one instead: slower, same order.
- **Resume.** Pause at any time or close the page: the transfer picks up where it stopped.
- **No duplicates.** Anything already on the destination account is skipped, so running a transfer twice is safe.
- **Review first.** A summary shows what will be copied, followed or left out before anything is written.
- **Report.** At the end you see what was added, what was already there and what failed, with a button to retry the failures.
- **Two accounts, no mix-up.** Each account shows its name and email, and the app refuses to copy an account onto itself.
- **No server, no secret.** Spotify login uses PKCE: the app only needs your app's Client ID.
- French and English.

![Transfer running](docs/screenshots/running-mobile.png)

## Quick start

1. Download or clone this repository.
2. Double-click the launcher for your system:
   - **Windows**: `start.bat` or `start-windows.bat` (offers to install Node.js with winget if it is missing)
   - **macOS**: `start-mac.command` (first time: right-click, then Open)
   - **Linux**: `start.sh`
3. The browser opens on `http://127.0.0.1:8081` or the next available port through 8091. Set `PORT` to pin a specific port. The local launcher runs the transfer even after you close the browser. Keep the launcher running and the computer awake. Reopen the same address in the same browser profile to check progress.
4. To reduce requests, optionally choose batches of 40 liked songs. Spotify may change the order within each batch. When a quota deadline is available, the launcher waits until it passes. Use Pause to cancel scheduled resumption.

The first launch installs the dependencies and builds the app, which takes a few minutes. Node.js 20 or newer is required.

## Spotify setup (once)

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app (Web API).
2. In the app settings, add the Redirect URI printed by the launcher (default `http://127.0.0.1:8081/callback`). If the port changes, add the new URI. Browser sessions and progress are specific to each port.
3. In **User Management**, add the name and Spotify email of **both** accounts. Without this, Spotify answers 403 for the account that is missing.
4. Paste the app's Client ID into the tool.

Spotify requires the owner of a Development Mode app to have Premium, and allows up to 5 users per app.

## Limits set by Spotify

Since February 2026, Development Mode apps:

- cannot read the tracks of playlists made by other people. Those playlists are **followed** on the new account instead of copied, and marked "Followed" in the list.
- cannot set the date a song was liked. The order is still kept by saving songs one by one, oldest first.

Local files cannot be copied: they only exist on the computer that added them.

## Development

```bash
npm install
npm run web      # dev server on http://127.0.0.1:8081
npm test         # unit tests (vitest)
npx tsc --noEmit # type check
```

Project layout:

| Path | What |
|---|---|
| `app/` | Screens (Expo Router): setup, accounts and selection, review, transfer and report, OAuth callback |
| `components/app/` | App components; `components/ui/` holds the React Native Reusables components |
| `lib/spotify/` | Web API client (retries, rate limits, token refresh) and PKCE login |
| `lib/transfer/` | Library readers, transfer plan and the resumable runner, with tests |
| `scripts/launch.mjs` | Install, build and serve logic used by the launchers |

## Hosting on GitHub Pages (optional)

The `Deploy to GitHub Pages` workflow is manual: run it from the Actions tab after enabling Pages (source: GitHub Actions). Users then add `https://<owner>.github.io/<repo>/callback` as a Redirect URI in their Spotify app.

## Notes

- Spotify can ask the app to slow down. The transfer then waits and says how long.
- Tokens are kept in the browser's storage for this page only. "Disconnect" removes them.
