"""Transfer liked songs and playlists between two Spotify accounts, preserving order.

Uses the Web API endpoints available to Development Mode apps since the
February 2026 changes (``/me/library``, ``/me/playlists``, ``/playlists/{id}/items``).
Raw HTTP helpers of spotipy are used so behaviour does not depend on which
endpoint a given spotipy release wraps.
"""

from spotipy.exceptions import SpotifyException

LIKED_PAGE_SIZE = 50
PLAYLIST_PAGE_SIZE = 50
TIMESTAMPED_BATCH = 50
PLAYLIST_ADD_BATCH = 100

# Status codes meaning "this app may not use timestamped saves": fall back.
TIMESTAMPED_UNSUPPORTED = {400, 403, 404, 405, 410}


# --- Helpers ---------------------------------------------------------------

def iter_items(sp, url, **params):
    """Yield every item of a paginated endpoint, following ``next`` links."""
    result = sp._get(url, **params)
    while result:
        for item in result.get("items") or []:
            yield item
        result = sp.next(result) if result.get("next") else None


def batches(items, size):
    for i in range(0, len(items), size):
        yield items[i:i + size]


def _entry(item):
    """Return the track/episode object of a library or playlist item.

    Playlist items moved from ``track`` to ``item`` in February 2026.
    """
    return item.get("item") or item.get("track")


def _transferable_uri(entry):
    if not entry or entry.get("is_local"):
        return None
    uri = entry.get("uri") or ""
    return uri if uri.startswith(("spotify:track:", "spotify:episode:")) else None


# --- Liked songs -----------------------------------------------------------

def fetch_liked_tracks(sp):
    """Liked tracks in the order Spotify shows them (newest first)."""
    tracks = []
    for item in iter_items(sp, "me/tracks", limit=LIKED_PAGE_SIZE):
        entry = _entry(item)
        if _transferable_uri(entry) and entry.get("id"):
            tracks.append({"id": entry["id"], "uri": entry["uri"], "added_at": item.get("added_at")})
    return tracks


def _save_timestamped(sp_dest, chunk):
    payload = {"timestamped_ids": [{"id": t["id"], "added_at": t["added_at"]} for t in chunk]}
    sp_dest._put("me/tracks", payload=payload)


def _save_one(sp_dest, track):
    sp_dest._put("me/library", uris=track["uri"])


def transfer_liked_songs(sp_source, sp_dest):
    yield "Starting Transfer: Liked Songs..."
    yield "Fetching liked songs from Source..."
    try:
        tracks = fetch_liked_tracks(sp_source)
    except Exception as e:
        yield f"Error fetching songs: {e}"
        return

    yield f"Total liked songs found: {len(tracks)}"
    if not tracks:
        yield "No liked songs to transfer."
        return

    # Oldest first, so the destination ends up sorted exactly like the source.
    ordered = list(reversed(tracks))
    total = len(ordered)
    done = 0

    has_dates = all(t["added_at"] for t in ordered)
    if has_dates:
        yield "Adding songs with their original 'liked' dates..."
        for chunk in batches(ordered, TIMESTAMPED_BATCH):
            try:
                _save_timestamped(sp_dest, chunk)
            except SpotifyException as e:
                if e.http_status not in TIMESTAMPED_UNSUPPORTED:
                    yield f"  Error adding batch: {e}"
                    done += len(chunk)
                    continue
                yield "  Dated saves are not allowed for this app, adding songs one by one to keep the order..."
                break
            done += len(chunk)
            yield f"  Added {done}/{total} songs..."
        else:
            yield "Liked Songs transfer complete."
            return

    remaining = ordered[done:]
    if not has_dates:
        yield "Adding songs one by one to keep the order..."
    for track in remaining:
        try:
            _save_one(sp_dest, track)
        except Exception as e:
            yield f"  Error adding {track['uri']}: {e}"
        done += 1
        if done % 25 == 0 or done == total:
            yield f"  Added {done}/{total} songs..."

    yield "Liked Songs transfer complete."


# --- Playlists -------------------------------------------------------------

def fetch_playlists(sp):
    """Playlists in the order of the user's library (most recent first)."""
    return list(iter_items(sp, "me/playlists", limit=PLAYLIST_PAGE_SIZE))


def is_copyable(pl, user_id):
    """Own and collaborative playlists are recreated; others are followed."""
    return (pl.get("owner") or {}).get("id") == user_id or bool(pl.get("collaborative"))


def fetch_playlist_uris(sp, playlist_id):
    uris = []
    for item in iter_items(sp, f"playlists/{playlist_id}/items", limit=PLAYLIST_PAGE_SIZE):
        uri = _transferable_uri(_entry(item))
        if uri:
            uris.append(uri)
    return uris


def _copy_playlist(sp_source, sp_dest, pl):
    name = pl["name"]
    try:
        uris = fetch_playlist_uris(sp_source, pl["id"])
    except Exception as e:
        yield f"  Error fetching tracks: {e}"
        return

    try:
        new_pl = sp_dest._post("me/playlists", payload={
            "name": name,
            "public": bool(pl.get("public")),
            "description": pl.get("description") or "",
        })
    except Exception as e:
        yield f"  Error creating playlist: {e}"
        return

    added = 0
    for chunk in batches(uris, PLAYLIST_ADD_BATCH):
        try:
            sp_dest._post(f"playlists/{new_pl['id']}/items", payload={"uris": chunk})
            added += len(chunk)
            yield f"  Added {added}/{len(uris)} tracks..."
        except Exception as e:
            yield f"  Error adding tracks: {e}"
    yield f"  Finished playlist '{name}'"


def _follow_playlist(sp_dest, pl):
    try:
        sp_dest._put("me/library", uris=pl.get("uri") or f"spotify:playlist:{pl['id']}")
        yield f"  Followed playlist '{pl['name']}'"
    except Exception as e:
        yield f"  Error following playlist: {e}"


def transfer_playlists(sp_source, sp_dest, playlist_ids_to_transfer=None):
    yield "Starting Transfer: Playlists..."
    yield "Fetching playlists from Source..."
    try:
        source_user_id = sp_source.me()["id"]
        playlists = fetch_playlists(sp_source)
    except Exception as e:
        yield f"Error fetching playlists: {e}"
        return

    if playlist_ids_to_transfer is not None:
        wanted = set(playlist_ids_to_transfer)
        playlists = [pl for pl in playlists if pl["id"] in wanted]

    yield f"Found {len(playlists)} playlists to transfer."

    # Oldest first: the last one added lands on top, like on the source.
    for i, pl in enumerate(reversed(playlists)):
        yield f"Processing Playlist {i + 1}/{len(playlists)}: '{pl['name']}'"
        if is_copyable(pl, source_user_id):
            yield from _copy_playlist(sp_source, sp_dest, pl)
        else:
            yield from _follow_playlist(sp_dest, pl)

    yield "All playlists processed."
