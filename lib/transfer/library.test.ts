import { describe, expect, it } from 'vitest';
import { FakeSpotify, page, trackEntry } from './__fixtures__/fakeSpotify';
import {
  decodeHtmlEntities,
  fetchFollowedArtists,
  fetchLibraryCounts,
  fetchLikedTracks,
  fetchPlaylists,
  fetchPlaylistUris,
  fetchProfile,
  fetchSavedAlbums,
  fetchSavedEpisodes,
  fetchSavedShows,
  isCopyable,
  loadSnapshot,
} from './library';
import { newReadStats } from './types';

const LIKED_PAGES = {
  'me/tracks': page([trackEntry('c', '2024-03-01T10:00:00Z'), trackEntry('b', '2024-02-01T10:00:00Z')], 'page2'),
  page2: page([
    trackEntry('local', '2024-01-15T10:00:00Z', { local: true, name: 'My demo' }),
    trackEntry('a', '2024-01-01T10:00:00Z', { key: 'item' }),
    { added_at: '2023-12-01T00:00:00Z', track: null },
  ]),
};

describe('readers', () => {
  it('counts an account from page totals, leaving out what cannot be read', async () => {
    const c = new FakeSpotify({
      'me/tracks': { items: [], total: 2847 },
      'me/playlists': { items: [], total: 12 },
      'me/following': { artists: { items: [], total: 76 } },
    });
    expect(await fetchLibraryCounts(c)).toEqual({ liked: 2847, playlists: 12, artists: 76 });
  });

  it('reads the profile', async () => {
    const c = new FakeSpotify({
      me: { id: 'u1', display_name: 'Lucas', email: 'l@example.com', images: [{ url: 'big.jpg' }, { url: 's.jpg' }] },
    });
    expect(await fetchProfile(c)).toEqual({ id: 'u1', displayName: 'Lucas', email: 'l@example.com', imageUrl: 'big.jpg' });
    const bare = new FakeSpotify({ me: { id: 'u2', display_name: null, images: [] } });
    expect(await fetchProfile(bare)).toEqual({ id: 'u2', displayName: 'u2' });
  });

  it('follows next links and keeps liked songs newest first, skipping local files', async () => {
    const c = new FakeSpotify(LIKED_PAGES);
    const stats = newReadStats();
    const liked = await fetchLikedTracks(c, stats);
    expect(liked).toEqual([
      { uri: 'spotify:track:c', id: 'c', name: 'C', addedAt: '2024-03-01T10:00:00Z' },
      { uri: 'spotify:track:b', id: 'b', name: 'B', addedAt: '2024-02-01T10:00:00Z' },
      { uri: 'spotify:track:a', id: 'a', name: 'A', addedAt: '2024-01-01T10:00:00Z' },
    ]);
    expect(stats).toEqual({ skippedLocal: 1, localItems: [{ uri: 'spotify:local:local', name: 'My demo' }] });
    expect(c.calls.map((x) => x.path)).toEqual(['me/tracks', 'page2']);
    expect(c.calls[0].query).toEqual({ limit: 50 });
  });

  it('keeps the first artist so songs with the same name can be told apart', async () => {
    const entry = trackEntry('t1', '2024-01-01T00:00:00Z') as unknown as { track: Record<string, unknown> };
    entry.track.artists = [{ name: 'Kavinsky' }, { name: 'Lovefoxxx' }];
    const c = new FakeSpotify({ 'me/tracks': page([entry]) });
    const liked = await fetchLikedTracks(c, newReadStats());
    expect(liked[0].by).toBe('Kavinsky');
  });

  it('reads playlists in library order with items.total or tracks.total', async () => {
    const c = new FakeSpotify({
      'me/playlists': page(
        [
          {
            id: 'p1',
            uri: 'spotify:playlist:p1',
            name: 'New',
            description: 'Rock &amp; roll &#x27;n&#39; more',
            public: true,
            collaborative: false,
            owner: { id: 'me' },
            images: [{ url: 'p1.jpg' }],
            items: { total: 12 },
          },
        ],
        'next-pl',
      ),
      'next-pl': page([
        { id: 'p2', name: 'Old', description: null, public: null, collaborative: true, owner: { id: 'x' }, images: null, tracks: { total: 3 } },
        { id: 'p3', name: 'No count', owner: { id: 'me' } },
      ]),
    });
    const pls = await fetchPlaylists(c);
    expect(pls).toEqual([
      {
        id: 'p1',
        uri: 'spotify:playlist:p1',
        name: 'New',
        description: "Rock & roll 'n' more",
        public: true,
        collaborative: false,
        ownerId: 'me',
        imageUrl: 'p1.jpg',
        trackCount: 12,
      },
      { id: 'p2', uri: 'spotify:playlist:p2', name: 'Old', description: '', public: false, collaborative: true, ownerId: 'x', trackCount: 3 },
      { id: 'p3', uri: 'spotify:playlist:p3', name: 'No count', description: '', public: false, collaborative: false, ownerId: 'me' },
    ]);
  });

  it('reads playlist tracks and episodes in order from item or track fields', async () => {
    const c = new FakeSpotify({
      'playlists/p1/items': page(
        [
          trackEntry('x', '', { key: 'item' }),
          trackEntry('ep', '', { key: 'item', type: 'episode' }),
          trackEntry('loc', '', { local: true }),
        ],
        'p1-2',
      ),
      'p1-2': page([{ item: null, track: null }, trackEntry('y', '', { key: 'track' })]),
    });
    const stats = newReadStats();
    expect(await fetchPlaylistUris(c, 'p1', stats)).toEqual(['spotify:track:x', 'spotify:episode:ep', 'spotify:track:y']);
    expect(stats.skippedLocal).toBe(1);
  });

  it('reads saved albums, shows and episodes newest first', async () => {
    const c = new FakeSpotify({
      'me/albums': page([{ added_at: '2024-02-01', album: { id: 'al2', uri: 'spotify:album:al2', name: 'Two' } }], 'al-2'),
      'al-2': page([{ added_at: '2024-01-01', album: { id: 'al1', uri: 'spotify:album:al1', name: 'One' } }]),
      'me/shows': page([{ added_at: '2024-01-01', show: { id: 's1', uri: 'spotify:show:s1', name: 'Pod' } }]),
      'me/episodes': page([
        { added_at: '2024-01-03', episode: { id: 'e1', uri: 'spotify:episode:e1', name: 'Ep' } },
        { added_at: '2024-01-02', episode: null },
      ]),
    });
    expect(await fetchSavedAlbums(c)).toEqual([
      { uri: 'spotify:album:al2', id: 'al2', name: 'Two', addedAt: '2024-02-01' },
      { uri: 'spotify:album:al1', id: 'al1', name: 'One', addedAt: '2024-01-01' },
    ]);
    expect(await fetchSavedShows(c)).toEqual([{ uri: 'spotify:show:s1', id: 's1', name: 'Pod', addedAt: '2024-01-01' }]);
    expect(await fetchSavedEpisodes(c)).toEqual([{ uri: 'spotify:episode:e1', id: 'e1', name: 'Ep', addedAt: '2024-01-03' }]);
  });

  const artist = (id: string) => ({ id, uri: `spotify:artist:${id}`, name: id.toUpperCase(), type: 'artist' });

  it('pages followed artists with the after cursor', async () => {
    const c = new FakeSpotify({
      'me/following': { artists: { items: [artist('a1'), artist('a2')], next: null, cursors: { after: 'a2' } } },
      'me/following?after=a2': { artists: { items: [artist('a3')], next: null, cursors: { after: null } } },
    });
    const artists = await fetchFollowedArtists(c);
    expect(artists.map((a) => a.id)).toEqual(['a1', 'a2', 'a3']);
    expect(artists[0]).toEqual({ uri: 'spotify:artist:a1', id: 'a1', name: 'A1' });
    expect(c.calls[0].query).toEqual({ type: 'artist', limit: 50 });
    expect(c.calls[1].query).toEqual({ type: 'artist', limit: 50, after: 'a2' });
  });

  it('pages followed artists with next links', async () => {
    const next = 'https://api.spotify.com/v1/me/following?type=artist&after=a1&limit=50';
    const c = new FakeSpotify({
      'me/following': { artists: { items: [artist('a1')], next, cursors: { after: 'a1' } } },
      [next]: { artists: { items: [artist('a2')], next: null, cursors: null } },
    });
    expect((await fetchFollowedArtists(c)).map((a) => a.id)).toEqual(['a1', 'a2']);
    expect(c.calls.map((x) => x.path)).toEqual(['me/following', next]);
  });

  it('copies own and collaborative playlists, follows the others', () => {
    expect(isCopyable({ ownerId: 'me', collaborative: false }, 'me')).toBe(true);
    expect(isCopyable({ ownerId: 'other', collaborative: true }, 'me')).toBe(true);
    expect(isCopyable({ ownerId: 'other', collaborative: false }, 'me')).toBe(false);
  });

  it('decodes HTML entities', () => {
    expect(decodeHtmlEntities('a &lt;b&gt; &quot;c&quot; &#8211; &unknown;')).toBe('a <b> "c" – &unknown;');
  });

  it('loads a snapshot with only the requested categories', async () => {
    const c = new FakeSpotify({ ...LIKED_PAGES, me: { id: 'me', display_name: 'Me' } });
    const snap = await loadSnapshot(c, ['liked']);
    expect(snap.profile.id).toBe('me');
    expect(snap.liked?.map((t) => t.id)).toEqual(['c', 'b', 'a']);
    expect(snap.likedLocal).toEqual([{ uri: 'spotify:local:local', name: 'My demo' }]);
    expect(snap.playlists).toBeUndefined();
    expect(JSON.parse(JSON.stringify(snap))).toEqual(snap);
  });
});
