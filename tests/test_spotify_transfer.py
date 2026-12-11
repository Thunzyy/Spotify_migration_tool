import pytest
from spotipy.exceptions import SpotifyException

import spotify_transfer as st


def track_item(track_id, added_at, is_local=False, key="track"):
    return {
        "added_at": added_at,
        key: {
            "id": None if is_local else track_id,
            "uri": f"spotify:local:{track_id}" if is_local else f"spotify:track:{track_id}",
            "is_local": is_local,
            "type": "track",
        },
    }


class FakeSpotify:
    """Minimal stand-in for spotipy.Spotify exposing the raw HTTP helpers we use."""

    def __init__(self, user_id="me", pages=None, fail_timestamped=False):
        self.user_id = user_id
        self.pages = pages or {}
        self.fail_timestamped = fail_timestamped
        self.calls = []
        self.created = 0

    def me(self):
        return {"id": self.user_id}

    def _get(self, url, args=None, payload=None, **kwargs):
        self.calls.append(("GET", url, kwargs, payload))
        return self.pages[url]

    def next(self, result):
        return self._get(result["next"]) if result.get("next") else None

    def _put(self, url, args=None, payload=None, **kwargs):
        self.calls.append(("PUT", url, kwargs, payload))
        if url == "me/tracks" and self.fail_timestamped:
            raise SpotifyException(403, -1, "forbidden")
        return None

    def _post(self, url, args=None, payload=None, **kwargs):
        self.calls.append(("POST", url, kwargs, payload))
        if url == "me/playlists":
            self.created += 1
            return {"id": f"new{self.created}"}
        return {"snapshot_id": "x"}

    def writes(self):
        return [c for c in self.calls if c[0] != "GET"]


def page(items, next_url=None):
    return {"items": items, "next": next_url}


# --- liked songs -----------------------------------------------------------

LIKED_PAGES = {
    "me/tracks": page(
        [track_item("c", "2024-03-01T10:00:00Z"), track_item("b", "2024-02-01T10:00:00Z")],
        next_url="page2",
    ),
    "page2": page(
        [track_item("local", "2024-01-15T10:00:00Z", is_local=True), track_item("a", "2024-01-01T10:00:00Z")]
    ),
}


def test_fetch_liked_tracks_keeps_source_order_and_skips_local():
    sp = FakeSpotify(pages=LIKED_PAGES)
    tracks = st.fetch_liked_tracks(sp)
    assert [t["id"] for t in tracks] == ["c", "b", "a"]
    assert tracks[0]["added_at"] == "2024-03-01T10:00:00Z"


def test_liked_songs_use_original_timestamps_oldest_first():
    src = FakeSpotify(pages=LIKED_PAGES)
    dst = FakeSpotify()
    list(st.transfer_liked_songs(src, dst))

    writes = dst.writes()
    assert len(writes) == 1
    method, url, _, payload = writes[0]
    assert (method, url) == ("PUT", "me/tracks")
    assert payload == {
        "timestamped_ids": [
            {"id": "a", "added_at": "2024-01-01T10:00:00Z"},
            {"id": "b", "added_at": "2024-02-01T10:00:00Z"},
            {"id": "c", "added_at": "2024-03-01T10:00:00Z"},
        ]
    }


def test_liked_songs_timestamped_batches_are_50_max_and_chronological():
    items = [track_item(f"t{i:03d}", f"2024-01-01T00:{i // 60:02d}:{i % 60:02d}Z") for i in range(120)]
    items.reverse()  # Spotify returns newest first
    src = FakeSpotify(pages={"me/tracks": page(items)})
    dst = FakeSpotify()
    list(st.transfer_liked_songs(src, dst))

    batches = [c[3]["timestamped_ids"] for c in dst.writes()]
    assert [len(b) for b in batches] == [50, 50, 20]
    flat = [x["id"] for b in batches for x in b]
    assert flat == [f"t{i:03d}" for i in range(120)]


def test_liked_songs_fall_back_to_one_by_one_library_saves_in_order():
    src = FakeSpotify(pages=LIKED_PAGES)
    dst = FakeSpotify(fail_timestamped=True)
    logs = list(st.transfer_liked_songs(src, dst))

    library_saves = [c for c in dst.writes() if c[1] == "me/library"]
    assert [c[2]["uris"] for c in library_saves] == [
        "spotify:track:a",
        "spotify:track:b",
        "spotify:track:c",
    ]
    assert any("one by one" in line for line in logs)


# --- playlists -------------------------------------------------------------

def playlist(pid, name, owner="me", collaborative=False, public=False, description=""):
    return {
        "id": pid,
        "name": name,
        "owner": {"id": owner},
        "collaborative": collaborative,
        "public": public,
        "description": description,
        "uri": f"spotify:playlist:{pid}",
    }


PLAYLIST_PAGES = {
    # Library order as returned by Spotify: most recent first.
    "me/playlists": page([
        playlist("p_new", "Newest", description="mine"),
        playlist("p_followed", "Someone else's", owner="other"),
        playlist("p_old", "Oldest"),
    ]),
    "playlists/p_new/items": page([track_item("x", "2024-01-01T00:00:00Z", key="item"),
                                   track_item("y", "2024-01-01T00:00:00Z", key="item")]),
    "playlists/p_old/items": page([track_item("z", "2024-01-01T00:00:00Z")]),
}


def test_playlists_recreated_oldest_first_so_library_order_matches():
    src = FakeSpotify(pages=PLAYLIST_PAGES)
    dst = FakeSpotify()
    list(st.transfer_playlists(src, dst))

    library_actions = [
        (c[1], (c[3] or {}).get("name") or c[2].get("uris"))
        for c in dst.writes()
        if c[1] in ("me/playlists", "me/library")
    ]
    assert library_actions == [
        ("me/playlists", "Oldest"),
        ("me/library", "spotify:playlist:p_followed"),
        ("me/playlists", "Newest"),
    ]


def test_playlist_tracks_added_in_source_order_with_new_items_endpoint():
    src = FakeSpotify(pages=PLAYLIST_PAGES)
    dst = FakeSpotify()
    list(st.transfer_playlists(src, dst, playlist_ids_to_transfer=["p_new"]))

    adds = [c for c in dst.writes() if c[1].endswith("/items")]
    assert adds == [("POST", "playlists/new1/items", {}, {"uris": ["spotify:track:x", "spotify:track:y"]})]
    create = [c for c in dst.writes() if c[1] == "me/playlists"][0]
    assert create[3] == {"name": "Newest", "public": False, "description": "mine"}


def test_playlist_items_batches_of_100_keep_order():
    items = [track_item(f"t{i}", "2024-01-01T00:00:00Z") for i in range(250)]
    pages = {"me/playlists": page([playlist("p", "Big")]), "playlists/p/items": page(items)}
    dst = FakeSpotify()
    list(st.transfer_playlists(FakeSpotify(pages=pages), dst))

    adds = [c[3]["uris"] for c in dst.writes() if c[1].endswith("/items")]
    assert [len(a) for a in adds] == [100, 100, 50]
    assert [u for a in adds for u in a] == [f"spotify:track:t{i}" for i in range(250)]


def test_collaborative_playlist_owned_by_other_is_copied():
    pages = {
        "me/playlists": page([playlist("c", "Collab", owner="other", collaborative=True)]),
        "playlists/c/items": page([track_item("q", "2024-01-01T00:00:00Z")]),
    }
    dst = FakeSpotify()
    list(st.transfer_playlists(FakeSpotify(pages=pages), dst))
    assert [c[1] for c in dst.writes()] == ["me/playlists", "playlists/new1/items"]


def test_empty_owned_playlist_is_still_created():
    pages = {"me/playlists": page([playlist("e", "Empty")]), "playlists/e/items": page([])}
    dst = FakeSpotify()
    list(st.transfer_playlists(FakeSpotify(pages=pages), dst))
    assert [c[1] for c in dst.writes()] == ["me/playlists"]
