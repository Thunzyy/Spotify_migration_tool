# Spotify Migration Tool

Spotify Migration Tool is a user-friendly web application designed to help you move your entire music library (Liked Songs and Playlists) from one Spotify account to another. Built with Python (Flask). Ideal for users switching accounts to cheaper regions or new profiles.

## Live Demo

[https://spotify-migration-tool.onrender.com](https://spotify-migration-tool.onrender.com)

## Features

- **Double Authentication**: Handles Source and Destination accounts simultaneously.
- **Liked Songs Transfer**: Moves all your liked tracks, in the same order as on the source account.
- **Playlist Transfer**: Recreates your own and collaborative playlists with their tracks in the same order, and follows the playlists you follow from other users.
- **Same library order**: Playlists are added oldest first, so the destination library (sorted by "Recently added") matches the source.
- **Smart Handling**:
  - Uses pagination to fetch all items (not just the first 50).
  - Batches API requests to respect rate limits.
  - Separate cache files to keep sessions distinct.

## Prerequisites

- Python 3.6+
- A Spotify Developer App (Client ID and Secret)

## Quick start (double-click)

1. Download or clone this repository.
2. Double-click the launcher for your system:
   - **Windows**: `start-windows.bat`
   - **macOS**: `start-mac.command` (first time: right-click > Open if macOS blocks it)
   - **Linux**: `start.sh` (or run `./start.sh` in a terminal)
3. The browser opens on `http://127.0.0.1:5000`. Keep the launcher window open during the transfer.

The first launch creates a local Python environment (`.venv`) and installs the dependencies. Python 3.9+ is required; on Windows the launcher offers to install it with `winget` if it is missing.

## Manual installation

1.  Clone this repository or download the files.
2.  Install the required dependencies:

    ```bash
    pip install -r requirements.txt
    ```

## Configuration

You must set the following environment variables.

1.  Go to the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard/).

2.  Create an app.

    ![Dashboard](docs/dahsboard.png)

3.  Set the **Redirect URI** to:

    - `http://127.0.0.1:5000/callback/source`
    - `http://127.0.0.1:5000/callback/dest`
      _(Or your domain if deployed)_

    ![Redirect URIs](docs/redirect_url.png)

4.  Copy your **Client ID** and **Client Secret**.

    ![Credentials](docs/clientID.png)

## Usage

1.  Run the web application:

    ```bash
    python app.py
    ```

2.  Open your browser and navigate to `http://localhost:5000`.

3.  **Setup (First Time)**:

    - You will be redirected to a **Setup Page**.
    - Enter your **Client ID** and **Client Secret**.

      ![App Configuration](docs/configuration.png)

    - Click Save.

4.  **Transfer**:

    - Connect your Source and Destination accounts.
    - On the Destination account, you need to click on "it's not you" for disconnect the source and connect the destination.

    ![Transfer Destination](docs/Dest.png)

    - Now you are connected to both accounts.

    ![Setup Screen](docs/Setup_completed.png)

    - Select what you want to transfer.

    ![Transfer Process](docs/transfert.png)

    - Start!

    ![Dashboard Connected](docs/transfer_terminal.png)

    - You will know when the transfer is finished.

    ![Transfer finish](docs/transfer_done.png)

## Notes

- The app runs locally on port 5000.
- Logs are streamed directly to the browser window.

## Notes

- Your tokens are cached in `.cache-source` and `.cache-dest`. Delete these files if you need to reset headers/login.
- Local files in playlists are skipped.

## How the order is preserved

- **Liked Songs**: songs are saved oldest first with their original "liked" date when Spotify allows it. Apps in Development Mode cannot set dates since the February 2026 API changes, so the tool then saves songs one by one, oldest first: slower, same order.
- **Playlist tracks**: added in batches that follow the source order exactly.
- **Playlists in your library**: created or followed oldest first, so the newest ends up on top.
- **Playlists you do not own**: since February 2026, Spotify only exposes the tracks of playlists you own or collaborate on, so these are followed on the destination account (marked `followed` in the list).

## Tests

```bash
pip install pytest
python -m pytest
```
