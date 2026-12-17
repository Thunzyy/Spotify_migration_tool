<p align="center">
  <img src="docs/spotify.svg" alt="Spotify logo" width="144" height="144" />
</p>

<h1 align="center">Spotify Migration Tool</h1>

<p align="center"><strong>Copy your Spotify library to another account and keep it in sync.</strong></p>

<p align="center">
  <a href="https://github.com/Thunzyy/Spotify_migration_tool/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download-ZIP-1DB954?style=for-the-badge" alt="Download ZIP" /></a>
  <a href="#get-started"><img src="https://img.shields.io/badge/Get_started-24292F?style=for-the-badge" alt="Get started" /></a>
</p>

<p align="center">
  <a href="https://developer.spotify.com/documentation/web-api"><img src="https://img.shields.io/badge/Spotify-Web_API-1DB954?logo=spotify&amp;logoColor=white" alt="Spotify Web API" /></a>
  <img src="https://img.shields.io/badge/React-TypeScript-111213?logo=react" alt="React with TypeScript" />
</p>

Switching accounts? Bring your liked songs, playlists, albums, podcasts, saved episodes and followed artists with you. **Spotify Migration Tool** runs in your browser on Windows, macOS and Linux. You choose what to copy, and your original library stays intact.

## Screenshots

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Selection</strong><br /><br />
      <a href="docs/screenshots/ready.png"><img src="docs/screenshots/ready.png" alt="Source and destination accounts above the transfer modes and request estimate" width="420" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Transfer</strong><br /><br />
      <a href="docs/screenshots/running.png"><img src="docs/screenshots/running.png" alt="Transfer at 60% with the liked songs breakdown expanded and three playlists waiting" width="420" /></a>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <strong>Activity</strong><br /><br />
      <a href="docs/screenshots/activity.png"><img src="docs/screenshots/activity.png" alt="Activity on a narrow screen showing the most recently added songs and times" width="205" /></a>
    </td>
    <td width="50%" align="center" valign="top">
      <strong>Sync settings</strong><br /><br />
      <a href="docs/screenshots/settings.png"><img src="docs/screenshots/settings.png" alt="Settings for sync days, Paris time and the default transfer mode" width="420" /></a>
    </td>
  </tr>
</table>

## Get started

[Download the ZIP](https://github.com/Thunzyy/Spotify_migration_tool/archive/refs/heads/main.zip) and extract it to a writable folder, or clone the repository. You’ll need an internet connection and two Spotify accounts. This guide uses the **destination account** as the app owner, which [requires Spotify Premium](https://developer.spotify.com/personal/documentation/web-api/concepts/access-tiers).

### Launch the app

The interface opens in English. Switch to French under **Settings → Language**.

| System | From the project folder |
| --- | --- |
| **Windows** | Double-click `start.bat`. The launcher installs Node.js automatically if needed. |
| **macOS and Linux** | Install [Node.js](https://nodejs.org/) 22.13+ with npm and run `bash start.sh` in Terminal. |
| **Docker** | Follow the [Docker instructions](#docker) to run transfers in the background. |

On first launch, the tool installs its dependencies, builds the app and opens your browser. **Keep the launcher window open** while you transfer or sync. You can close the browser.

<details>
<summary>How automatic installation works on Windows</summary>

The launcher reuses a compatible Node.js and npm installation. Otherwise, it downloads a portable Node.js for x64 or ARM64, verifies the SHA-256 checksum and installs it under `%LOCALAPPDATA%\SpotifyMigration`. No administrator access or restart is required. Later launches reuse the installation and build until their inputs change.

</details>

### Docker

With Docker Compose installed, build and start the service from the project folder.

```sh
docker compose up -d --build
docker compose ps
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787) and register `http://127.0.0.1:8787/callback` in the Spotify Dashboard. For a remote Docker host, first run this command on the computer with your browser, replacing `user@host` with your SSH destination.

```sh
ssh -N -L 127.0.0.1:8787:127.0.0.1:8787 user@host
```

Keep the tunnel open while using the web interface. Transfers and scheduled sync continue when you close it. The app has no separate login, so keep the port bound to loopback.

The `progress` and `keys` volumes hold settings, checkpoints, encrypted authorizations and their keys. Keep both volumes private and back them up together. Use `docker compose down` to stop the service without deleting its data. A new installation starts empty. Finish or pause any existing transfer before connecting the same accounts elsewhere.

<details>
<summary>Move a built image to another Docker host</summary>

On a computer with the same CPU architecture, run `docker image save -o spotify-migration.tar spotify-migration:1.0.0` after building. Copy the archive and [compose.yaml](compose.yaml) to a folder on the other host and run the following there.

```sh
docker image load -i spotify-migration.tar
docker compose up -d --no-build
```

</details>

### Connect your accounts

**1. Create a Spotify app with the destination account**

Sign in to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) with the Premium account that will **receive** your music. Select **Create app**, then enter an app name and description. If Spotify asks which API you plan to use, select **Web API**.

![Spotify Developer Dashboard with the Create app button on the right](docs/screenshots/dashboard.jpg)

**2. Register the redirect URI**

Copy the **Redirect URI** from Spotify Migration. In the Dashboard, paste it under **Redirect URIs**, click **Add**, then review the terms and select **Save**.

![Redirect URIs field with the example http://127.0.0.1:8081/callback and the Add button](docs/screenshots/redirect-uri.jpg)

The screenshot uses port `8081`. **Use the port shown by your app**. Docker uses `8787`. Keep `127.0.0.1` and `/callback` exactly as shown. [Spotify requires an exact match](https://developer.spotify.com/personal/documentation/web-api/concepts/redirect_uri).

**3. Connect the destination account**

Open your app in the Dashboard. Under **Basic Information → Credentials**, copy the **Client ID**. Paste it into Spotify Migration, select **Continue**, then **Connect**. Authorize the same account you used in step 1. Keep your Client Secret private.

![Basic Information tab showing where to find Client ID under Credentials](docs/screenshots/credentials.jpg)

**4. Allow the source account**

Back in the Dashboard, open **User Management**. Enter the name and Spotify email of the account that **already holds** your music, then select **Add user**. The app owner already has access.

![User Management tab with the Full name and Email fields and the Add user button](docs/screenshots/user-management.jpg)

**5. Connect the source account**

Return to Spotify Migration, select **Continue**, then **Connect**. If Spotify still shows the destination account, choose **Not you?** and sign in with the source account. Check both account IDs before starting the transfer.

### Start your first transfer

Once the library loads, select the categories and playlists you want to copy. Choose a [transfer mode](#transfer-modes), check the item count, then select **Start transfer**.

## Transfer modes

> [!IMPORTANT]
> Spotify’s free developer API (Personal tier) has [rate limits and usage quotas](https://developer.spotify.com/personal/documentation/web-api/concepts/rate-limits-personal). A burst of requests can trigger a short pause. When copying thousands of **Liked Songs**, you may exhaust the quota and have to wait **around 24 hours** before the next retry. Spotify sets the actual delay in its `Retry-After` response header. Follow the retry time shown in the app.
>
> Choose **Max batches** to reduce requests if you don’t need your likes in exact order.

Set a preference in **Settings → Default transfer mode**. You can override it for one transfer before starting or while paused.

| Mode | How it works | Best for |
| --- | --- | --- |
| **In order** | Processes likes oldest first. Tries to preserve original dates and falls back to one save per song if Spotify rejects them. | Keeping newly copied likes in their original sequence. |
| **Max batches** | Saves up to 40 library items per request. Items in a batch can share a timestamp and appear in a different order. | Large libraries with limited API quota. |
| **Custom** | Choose 1–40 library items and 1–100 playlist tracks per request. | Balancing save order against request volume. |

Playlist tracks keep their sequence in all three modes. Spotify’s sort settings and existing destination items can change how the library appears.

For 1,000 new likes, individual saves can take 1,000 writes. Groups of 40 take 25 writes. Both need about 25 duplicate checks. The on-screen estimate excludes source reads and retries.

## Schedule a sync

1. Complete a transfer with at least one copied category or playlist. Keep both accounts connected.
2. Open **Settings → Sync**. Select the days and time in **Paris time**. The default is every day at 04:00. Saving preferences alone leaves sync disabled.
3. Select **Enable** and keep the launcher running. The browser can close. The launcher catches up once after a missed run.

Sync adds new items from the selected categories and appends missing tracks to the playlist copies. It leaves destination-only items and existing order intact. New source playlists require a new selection. Only one schedule can run at a time. Disable it before changing the selection.

While sync is enabled, the desktop launcher stores the selection and account authorizations encrypted in your user profile. The key is in the same profile, so protect its backups. Docker uses its persistent volumes instead. Disabling sync or disconnecting an account removes the schedule and its saved authorizations.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Spotify rejects the redirect | Compare the full URI in the Dashboard with the current launcher output, including the port and `/callback`. Save the change and reconnect. |
| Login succeeds but Spotify returns 403 | Verify the Client ID and the source email in **User Management**. Spotify checks the allowlist when the app reads data. |
| **Start transfer** is disabled | Check that both accounts are distinct, at least one loaded item is selected, batch sizes are valid and no sync or Spotify wait is active. |
| A previous transfer is missing | Use the original browser profile and port. Check that the port is free before relaunching. To pin port 8082, run `$env:PORT='8082'; .\start.bat` in PowerShell or `PORT=8082 bash start.sh` on macOS/Linux. |

## Development

The web app uses React DOM, React Router, TypeScript, Tailwind CSS and Vite. The Node.js backend runs the TypeScript transfer engine and scheduler through a JavaScript HTTP server. With [Node.js](https://nodejs.org/) 22.13+ and npm, run the following from the repository root.

```sh
npm ci
npm test
npm run typecheck
npm run build
npm run dev
```

Use `npm start` or the desktop launcher for background transfers, shared settings and scheduling. With `npm run dev`, transfers run in the browser and require the tab to stay open.
