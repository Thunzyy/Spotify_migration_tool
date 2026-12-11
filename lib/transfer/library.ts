import type { SpotifyClient } from '@/lib/spotify/client';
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

export async function fetchLikedTracks(c: SpotifyClient, stats?: ReadStats): Promise<LibraryItem[]> {
  const raw = await collectPages<{ added_at?: string; track?: MediaObject | null; item?: MediaObject | null }>(
    c,
    'me/tracks',
  );
  const out: LibraryItem[] = [];
  for (const entry of raw) {
    const track = entry.item ?? entry.track;
    if (!track) continue;
    if (isLocal(track)) {
      recordLocal(stats, track);
      continue;
    }
    const item = toItem(track, 'spotify:track:', entry.added_at);
    if (item) out.push(item);
  }
  return out;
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
export async function fetchPlaylists(c: SpotifyClient): Promise<PlaylistSummary[]> {
  const raw = await collectPages<RawPlaylist>(c, 'me/playlists');
  return raw.filter((pl) => pl && pl.id).map(toPlaylistSummary);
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

async function fetchSaved(c: SpotifyClient, path: string, key: string, prefix: string): Promise<LibraryItem[]> {
  const raw = await collectPages<Record<string, unknown>>(c, path);
  const out: LibraryItem[] = [];
  for (const entry of raw) {
    const obj = (entry[key] ?? entry.item) as MediaObject | null | undefined;
    const item = toItem(obj, prefix, entry.added_at as string | undefined);
    if (item) out.push(item);
  }
  return out;
}

/** Saved albums, newest first. */
export const fetchSavedAlbums = (c: SpotifyClient) => fetchSaved(c, 'me/albums', 'album', 'spotify:album:');
/** Saved podcasts, newest first. */
export const fetchSavedShows = (c: SpotifyClient) => fetchSaved(c, 'me/shows', 'show', 'spotify:show:');
/** Saved episodes, newest first. */
export const fetchSavedEpisodes = (c: SpotifyClient) => fetchSaved(c, 'me/episodes', 'episode', 'spotify:episode:');

/** Followed artists (no save date), using cursor paging. */
export async function fetchFollowedArtists(c: SpotifyClient): Promise<LibraryItem[]> {
  type Block = Paging<MediaObject> & { cursors?: { after?: string | null } | null };
  type Page = { artists?: Block };
  const out: LibraryItem[] = [];
  const seenCursors = new Set<string>();
  let page: Page | null = await c.get<Page>('me/following', { type: 'artist', limit: PAGE_SIZE });
  while (page) {
    const block: Block | undefined = page.artists;
    const items = block?.items ?? [];
    for (const a of items) {
      const item = toItem(a, 'spotify:artist:');
      if (item) out.push(item);
    }
    const after = block?.cursors?.after ?? null;
    if (block?.next) {
      page = await c.get<Page>(block.next);
    } else if (after && items.length > 0 && !seenCursors.has(after)) {
      seenCursors.add(after);
      page = await c.get<Page>('me/following', { type: 'artist', limit: PAGE_SIZE, after });
    } else {
      page = null;
    }
  }
  return out;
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
