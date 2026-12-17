import { SpotifyApiError, type Query, type SpotifyClient } from '@/lib/spotify/client';

export interface Call {
  method: 'GET' | 'PUT' | 'POST';
  path: string;
  query?: Query;
  body?: any;
}

interface FakePlaylist {
  id: string;
  name: string;
  public: boolean;
  description?: string;
  uris: string[];
}

/** In-memory Spotify account: serves canned pages and records every write. */
export class FakeSpotify implements SpotifyClient {
  calls: Call[] = [];
  /** GET responses keyed by path (or absolute `next` URL); cursor pages as `path?after=<cursor>`. */
  pages: Record<string, unknown> = {};
  /** What the account already has in its library (liked tracks, albums, followed playlists...). */
  saved = new Set<string>();
  /** Library saves in the order they happened. */
  savedOrder: string[] = [];
  playlists: FakePlaylist[] = [];
  /** Make the dated PUT /me/tracks fail with this status. */
  datedStatus?: number;
  /** Make PUT /me/library fail for these URIs (uri -> status). */
  failUris = new Map<string, number>();
  /** Throw this (non API) error on the next write, once. */
  nextWriteError?: Error;
  /** Make POST /playlists/{id}/items fail for chunks containing one of these URIs (uri -> status). */
  failAddUris = new Map<string, number>();
  /** Apply the next playlist add, then fail it with this status (a lost response). */
  nextAddAppliedThenFails?: number;
  /** Called before every write; lets tests abort in the middle. */
  beforeWrite?: (call: Call) => void;

  constructor(pages: Record<string, unknown> = {}) {
    this.pages = pages;
  }

  writes(): Call[] {
    return this.calls.filter((c) => c.method !== 'GET');
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    this.calls.push({ method: 'GET', path, query });
    if (path === 'me/library/contains') {
      const uris = String(query?.uris ?? '').split(',');
      if (uris.length > 40) throw new SpotifyApiError(400, 'Too many ids');
      return uris.map((u) => this.saved.has(u)) as T;
    }
    const own = /^playlists\/([^/]+)\/items$/.exec(path);
    const mine = own && this.playlists.find((p) => p.id === own[1]);
    if (mine) return { items: [], total: mine.uris.length, next: null } as T;
    const key = query?.after !== undefined ? `${path}?after=${query.after}` : path;
    if (!(key in this.pages)) throw new SpotifyApiError(404, `No page for ${key}`);
    return this.pages[key] as T;
  }

  private write(call: Call) {
    this.calls.push(call);
    this.beforeWrite?.(call);
    if (this.nextWriteError) {
      const e = this.nextWriteError;
      this.nextWriteError = undefined;
      throw e;
    }
  }

  async put<T = void>(path: string, opts?: { query?: Query; body?: unknown }): Promise<T> {
    this.write({ method: 'PUT', path, query: opts?.query, body: opts?.body });
    if (path === 'me/tracks') {
      if (this.datedStatus) throw new SpotifyApiError(this.datedStatus, 'Dated saves refused');
      const body = opts?.body as { timestamped_ids: { id: string }[] };
      for (const { id } of body.timestamped_ids) this.save(`spotify:track:${id}`);
    } else if (path === 'me/library') {
      const uris = String(opts?.query?.uris ?? '').split(',');
      for (const uri of uris) {
        const status = this.failUris.get(uri);
        if (status) throw new SpotifyApiError(status, `Cannot save ${uri}`);
      }
      uris.forEach((u) => this.save(u));
    }
    return undefined as T;
  }

  async post<T>(path: string, opts?: { query?: Query; body?: unknown }): Promise<T> {
    this.write({ method: 'POST', path, query: opts?.query, body: opts?.body });
    const body = opts?.body as any;
    if (path === 'me/playlists') {
      const pl: FakePlaylist = { id: `new${this.playlists.length + 1}`, uris: [], ...body };
      this.playlists.push(pl);
      return { id: pl.id } as T;
    }
    const m = /^playlists\/([^/]+)\/items$/.exec(path);
    if (m) {
      let pl = this.playlists.find((p) => p.id === m[1]);
      if (!pl) {
        pl = { id: m[1], name: '', public: false, uris: [] };
        this.playlists.push(pl);
      }
      for (const uri of body.uris as string[]) {
        const status = this.failAddUris.get(uri);
        if (status) throw new SpotifyApiError(status, `Cannot add ${uri}`);
      }
      pl.uris.push(...body.uris);
      if (this.nextAddAppliedThenFails) {
        const status = this.nextAddAppliedThenFails;
        this.nextAddAppliedThenFails = undefined;
        throw new SpotifyApiError(status, 'Bad gateway');
      }
      return { snapshot_id: 'x' } as T;
    }
    throw new SpotifyApiError(404, `Unknown POST ${path}`);
  }

  private save(uri: string) {
    this.saved.add(uri);
    this.savedOrder.push(uri);
  }
}

export const page = (items: unknown[], next: string | null = null, extra: object = {}) => ({
  items,
  next,
  ...extra,
});

export function trackEntry(
  id: string,
  addedAt: string,
  opts: { local?: boolean; key?: 'track' | 'item'; type?: 'track' | 'episode'; name?: string } = {},
) {
  const type = opts.type ?? 'track';
  return {
    added_at: addedAt,
    [opts.key ?? 'track']: {
      id: opts.local ? null : id,
      uri: opts.local ? `spotify:local:${id}` : `spotify:${type}:${id}`,
      name: opts.name ?? id.toUpperCase(),
      is_local: Boolean(opts.local),
      type,
    },
  };
}
