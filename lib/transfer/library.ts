import { API_BASE, type Query, type SpotifyClient } from '@/lib/spotify/client';
import type {
  Category,
  LibraryItem,
  PlaylistSummary,
  Profile,
  ReadStats,
  SkippedItem,
  SourceSnapshot,
} from './types';
import { CATEGORIES } from './types';

export const PAGE_SIZE = 50;

interface Paging<T> {
  items?: (T | null)[] | null;
  next?: string | null;
  total?: number;
}

interface Image {
  url?: string;
}

interface MediaObject {
  id?: string | null;
  uri?: string | null;
  name?: string | null;
  is_local?: boolean;
  type?: string;
  artists?: { name?: string | null }[] | null;
  show?: { name?: string | null } | null;
}

export type PageProgress = { read: number; total?: number };
export type LibraryPage = {
  items: (LibraryItem | PlaylistSummary)[];
  local: SkippedItem[];
  count: number;
  total?: number;
  next?: { path: string; query?: Query };
};
export type PageCache = {
  read(index: number): Promise<LibraryPage | undefined>;
  write(index: number, page: LibraryPage): Promise<void>;
  progress(value: PageProgress): void;
  active(): boolean;
};

/** Keep only normalized items and the continuation, never an entire Spotify response. */
async function readPages<T, R extends LibraryItem | PlaylistSummary>(
  c: SpotifyClient, path: string, convert: (entry: T, stats: ReadStats) => R | null,
  cache?: PageCache, stats?: ReadStats,
): Promise<R[]> {
  const artists = path === 'me/following';
  const seen = new Set<string>();
  const result: R[] = [];
  let request: LibraryPage['next'] = { path, query: artists ? { type: 'artist', limit: PAGE_SIZE } : { limit: PAGE_SIZE } };
  let read = 0;
  let total: number | undefined;
  let fromCache = !!cache;
  for (let index = 0; request; index++) {
    const key = JSON.stringify(request);
    if (seen.has(key)) throw new Error('Repeated library page');
    seen.add(key);
    let page = fromCache ? await cache?.read(index) : undefined;
    if (cache && !cache.active()) throw new Error('Library changed');
    if (!page) {
      // Never mix an older tail with a newly fetched page.
      fromCache = false;
      type Block = Paging<T> & { cursors?: { after?: string | null } };
      if (/^https?:/i.test(request.path) && !request.path.startsWith(API_BASE)) {
        throw new Error('Invalid library page');
      }
      const response: Block & { artists?: Block } = await c.get(request.path, request.query);
      if (cache && !cache.active()) throw new Error('Library changed');
      const block: Block | undefined = artists ? response.artists : response;
      if (!block || !Array.isArray(block.items)) throw new Error('Missing library page');
      const local = { skippedLocal: 0, localItems: [] };
      const items: R[] = [];
      for (const raw of block.items) {
        const item = raw && convert(raw, local);
        if (item) items.push(item);
      }
      const after = block.cursors?.after;
      const next: LibraryPage['next'] = block.next ? { path: block.next }
        : artists && after && block.items.length && after !== request.query?.after
          ? { path, query: { type: 'artist', limit: PAGE_SIZE, after } } : undefined;
      page = { items, local: local.localItems, next, count: block.items.length, total: block.total };
      await cache?.write(index, page);
    }
    result.push(...(page.items as R[]));
    if (stats) {
      stats.localItems.push(...page.local);
      stats.skippedLocal += page.local.length;
    }
    read += page.count;
    total = page.total ?? total;
    cache?.progress({ read, total });
    request = page.next;
  }
  return result;
}

/** Collect every item of a paginated endpoint, following `next` links, in Spotify order. */
export async function collectPages<T>(
  c: SpotifyClient,
  path: string,
  query: Record<string, string | number | undefined> = { limit: PAGE_SIZE },
): Promise<T[]> {
  const out: T[] = [];
  let page: Paging<T> | null = await c.get<Paging<T>>(path, query);
  while (page) {
    for (const item of page.items ?? []) if (item != null) out.push(item);
    page = page.next ? await c.get<Paging<T>>(page.next) : null;
  }
  return out;
}

const firstImage = (images?: Image[] | null) => images?.find((i) => i?.url)?.url ?? undefined;

function isLocal(obj: MediaObject): boolean {
  return Boolean(obj.is_local) || (obj.uri ?? '').startsWith('spotify:local:');
}

function recordLocal(stats: ReadStats | undefined, obj: MediaObject) {
  if (!stats) return;
  stats.skippedLocal++;
  const skipped: SkippedItem = { uri: obj.uri ?? '' };
  if (obj.name) skipped.name = obj.name;
  stats.localItems.push(skipped);
}

/** Spotify escapes HTML in playlist descriptions; return plain text. */
export function decodeHtmlEntities(text: string): string {
  const named: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    if (code[0] === '#') {
      const n = code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return named[code.toLowerCase()] ?? m;
  });
}

function toItem(obj: MediaObject | null | undefined, prefix: string, addedAt?: string | null): LibraryItem | null {
  if (!obj || !obj.uri || !obj.id || !obj.uri.startsWith(prefix)) return null;
  const item: LibraryItem = { uri: obj.uri, id: obj.id, name: obj.name ?? '' };
  const by = obj.artists?.[0]?.name ?? obj.show?.name;
  if (by) item.by = by;
  if (addedAt) item.addedAt = addedAt;
  return item;
}

// --- Profile ----------------------------------------------------------------

export async function fetchProfile(c: SpotifyClient): Promise<Profile> {
  const me = await c.get<{ id: string; display_name?: string | null; email?: string | null; images?: Image[] | null }>(
    'me',
  );
  const profile: Profile = { id: me.id, displayName: me.display_name || me.id };
  if (me.email) profile.email = me.email;
  const imageUrl = firstImage(me.images);
  if (imageUrl) profile.imageUrl = imageUrl;
  return profile;
}

// --- Liked songs ------------------------------------------------------------

/** Liked tracks newest first (Spotify order); local files are skipped and counted in `stats`. */
/** How much an account holds, read from the `total` of one-item pages. A part that cannot be read is left out. */
export interface LibraryCounts {
  liked?: number;
  playlists?: number;
  albums?: number;
  artists?: number;
}

export async function fetchLibraryCounts(c: SpotifyClient): Promise<LibraryCounts> {
  const total = (path: string, query: Record<string, string | number> = {}) =>
    c.get<{ total?: number | null }>(path, { limit: 1, ...query }).then(
      (p) => (typeof p.total === 'number' ? p.total : undefined),
      () => undefined,
    );
  const [liked, playlists, albums, artists] = await Promise.all([
    total('me/tracks'),
    total('me/playlists'),
    total('me/albums'),
    c.get<{ artists?: { total?: number | null } }>('me/following', { type: 'artist', limit: 1 }).then(
      (p) => (typeof p.artists?.total === 'number' ? p.artists.total : undefined),
      () => undefined,
    ),
  ]);
  const counts: LibraryCounts = {};
  if (liked !== undefined) counts.liked = liked;
  if (playlists !== undefined) counts.playlists = playlists;
  if (albums !== undefined) counts.albums = albums;
  if (artists !== undefined) counts.artists = artists;
  return counts;
}

export function fetchLikedTracks(c: SpotifyClient, stats?: ReadStats, cache?: PageCache) {
  type Entry = { added_at?: string; track?: MediaObject | null; item?: MediaObject | null };
  return readPages(c, 'me/tracks', (entry: Entry, local) => {
    const track = entry.item ?? entry.track;
    if (!track) return null;
    if (isLocal(track)) {
      recordLocal(local, track);
      return null;
    }
    return toItem(track, 'spotify:track:', entry.added_at);
  }, cache, stats);
}

// --- Playlists --------------------------------------------------------------

interface RawPlaylist {
  id: string;
  uri?: string;
  name?: string;
  description?: string | null;
  public?: boolean | null;
  collaborative?: boolean;
  owner?: { id?: string } | null;
  images?: Image[] | null;
  items?: { total?: number } | null;
  tracks?: { total?: number } | null;
}

export function toPlaylistSummary(pl: RawPlaylist): PlaylistSummary {
  const summary: PlaylistSummary = {
    id: pl.id,
    uri: pl.uri || `spotify:playlist:${pl.id}`,
    name: pl.name ?? '',
    description: decodeHtmlEntities(pl.description ?? ''),
    public: Boolean(pl.public),
    collaborative: Boolean(pl.collaborative),
    ownerId: pl.owner?.id ?? '',
  };
  const imageUrl = firstImage(pl.images);
  if (imageUrl) summary.imageUrl = imageUrl;
  const total = pl.items?.total ?? pl.tracks?.total;
  if (typeof total === 'number') summary.trackCount = total;
  return summary;
}

/** Playlists in library order (most recent first). */
export async function fetchPlaylists(c: SpotifyClient, cache?: PageCache): Promise<PlaylistSummary[]> {
  return readPages(c, 'me/playlists', (pl: RawPlaylist) => pl.id ? toPlaylistSummary(pl) : null, cache);
}

/** Track and episode URIs of a playlist in order; local files and unavailable entries are skipped. */
export async function fetchPlaylistUris(c: SpotifyClient, playlistId: string, stats?: ReadStats): Promise<string[]> {
  const raw = await collectPages<{ item?: MediaObject | null; track?: MediaObject | null }>(
    c,
    `playlists/${encodeURIComponent(playlistId)}/items`,
  );
  const uris: string[] = [];
  for (const entry of raw) {
    const obj = entry.item ?? entry.track;
    if (!obj) continue;
    if (isLocal(obj)) {
      recordLocal(stats, obj);
      continue;
    }
    const uri = obj.uri ?? '';
    if (uri.startsWith('spotify:track:') || uri.startsWith('spotify:episode:')) uris.push(uri);
  }
  return uris;
}

/** Own and collaborative playlists are recreated; the others are followed. */
export function isCopyable(pl: Pick<PlaylistSummary, 'ownerId' | 'collaborative'>, userId: string): boolean {
  return pl.ownerId === userId || pl.collaborative;
}

// --- Albums, shows, episodes, artists ---------------------------------------

function fetchSaved(c: SpotifyClient, path: string, key: string, cache?: PageCache) {
  return readPages(c, path, (entry: Record<string, unknown>) => {
    const obj = (entry[key] ?? entry.item) as MediaObject | null | undefined;
    return toItem(obj, 'spotify:' + key + ':', entry.added_at as string | undefined);
  }, cache);
}

export const fetchSavedAlbums = (c: SpotifyClient, cache?: PageCache) => fetchSaved(c, 'me/albums', 'album', cache);
export const fetchSavedShows = (c: SpotifyClient, cache?: PageCache) => fetchSaved(c, 'me/shows', 'show', cache);
export const fetchSavedEpisodes = (c: SpotifyClient, cache?: PageCache) => fetchSaved(c, 'me/episodes', 'episode', cache);

export function fetchFollowedArtists(c: SpotifyClient, cache?: PageCache) {
  return readPages(c, 'me/following', (artist: MediaObject) => toItem(artist, 'spotify:artist:'), cache);
}

// --- Snapshot loading -------------------------------------------------------

/** Read the profile plus the requested categories (all of them by default). */
export async function loadSnapshot(
  c: SpotifyClient,
  categories: Category[] = CATEGORIES,
): Promise<SourceSnapshot> {
  const snapshot: SourceSnapshot = { profile: await fetchProfile(c) };
  const want = new Set(categories);
  if (want.has('liked')) {
    const stats: ReadStats = { skippedLocal: 0, localItems: [] };
    snapshot.liked = await fetchLikedTracks(c, stats);
    snapshot.likedLocal = stats.localItems;
  }
  if (want.has('playlists')) snapshot.playlists = await fetchPlaylists(c);
  if (want.has('albums')) snapshot.albums = await fetchSavedAlbums(c);
  if (want.has('shows')) snapshot.shows = await fetchSavedShows(c);
  if (want.has('episodes')) snapshot.episodes = await fetchSavedEpisodes(c);
  if (want.has('artists')) snapshot.artists = await fetchFollowedArtists(c);
  return snapshot;
}
