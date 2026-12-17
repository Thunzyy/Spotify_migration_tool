import { describe, expect, it } from 'vitest';
import { SpotifyApiError } from '@/lib/spotify/client';
import { FakeSpotify, page, trackEntry } from './__fixtures__/fakeSpotify';
import { buildPlan, type Selection } from './plan';
import { defaultBatches, estimateRequests, validBatches, type BatchOptions } from './batches';
import { runTransfer, type Progress, type TransferEvent } from './runner';
import type { LibraryItem, PlaylistSummary, SourceSnapshot } from './types';

const track = (id: string, addedAt?: string): LibraryItem => ({
  uri: `spotify:track:${id}`,
  id,
  name: id.toUpperCase(),
  ...(addedAt ? { addedAt } : {}),
});

const lib = (kind: string, id: string): LibraryItem => ({ uri: `spotify:${kind}:${id}`, id, name: id });

const pl = (id: string, ownerId = 'me', extra: Partial<PlaylistSummary> = {}): PlaylistSummary => ({
  id,
  uri: `spotify:playlist:${id}`,
  name: `Name ${id}`,
  description: '',
  public: false,
  collaborative: false,
  ownerId,
  ...extra,
});

/** n liked tracks, newest first like Spotify returns them: t{n-1} ... t000. */
function likedNewestFirst(n: number): LibraryItem[] {
  const items = Array.from({ length: n }, (_, i) =>
    track(`t${String(i).padStart(3, '0')}`, new Date(Date.UTC(2024, 0, 1, 0, 0, i)).toISOString()),
  );
  return items.reverse();
}

const snapshot = (extra: Partial<SourceSnapshot>): SourceSnapshot => ({
  profile: { id: 'me', displayName: 'Me' },
  ...extra,
});

async function run(opts: {
  snap: SourceSnapshot;
  selection: Selection;
  batches?: BatchOptions;
  source?: FakeSpotify;
  dest?: FakeSpotify;
  progress?: Progress;
  signal?: AbortSignal;
  onEvent?: (e: TransferEvent) => void;
}) {
  const source = opts.source ?? new FakeSpotify();
  const dest = opts.dest ?? new FakeSpotify();
  const events: TransferEvent[] = [];
  const saves: Progress[] = [];
  const plan = buildPlan(opts.snap, opts.selection);
  if (opts.batches) plan.batches = opts.batches;
  const report = await runTransfer({
    plan,
    source,
    dest,
    progress: opts.progress ?? {},
    onEvent: (e) => {
      events.push(e);
      opts.onEvent?.(e);
    },
    onProgress: (p) => saves.push(p),
    signal: opts.signal,
  });
  const last = saves[saves.length - 1];
  return { report, events, saves, last, source, dest, plan };
}

const libraryUris = (dest: FakeSpotify) =>
  dest.writes().filter((c) => c.path === 'me/library').map((c) => c.query?.uris);

describe('liked songs', () => {
  it('uses the maximum library batch even when source dates exist', async () => {
    const batches = { ...defaultBatches, mode: 'maximum' } as const;
    const { dest, plan } = await run({
      snap: snapshot({ liked: likedNewestFirst(81) }),
      selection: { categories: ['liked'], playlistIds: [] }, batches,
    });
    expect(libraryUris(dest).map(uris => String(uris).split(',').length)).toEqual([40,40,1]);
    expect(estimateRequests(plan, batches)).toEqual({ writes: 3, checks: 3, ordered: 81 });
    expect(dest.calls.filter(call => call.method === 'GET')).toHaveLength(3);
  });

  it('changes batch size on resume, preserving the offset and skipping duplicates', async () => {
    const batches = { mode: 'custom', library: 7, playlist: 12 } as const;
    const dest = new FakeSpotify();
    dest.saved.add('spotify:track:t005');
    const progress: Progress = { liked: { done: 3, total: 19, status: 'running', mode: 'dated' } };
    const { plan, last, report } = await run({
      snap: snapshot({ liked: likedNewestFirst(19) }), progress, dest,
      selection: { categories: ['liked'], playlistIds: [] }, batches,
    });
    expect(libraryUris(dest).map(uris => String(uris).split(',').length)).toEqual([6,7,2]);
    expect(String(libraryUris(dest)[0]).split(',')[0]).toBe('spotify:track:t003');
    expect(last.liked.done).toBe(19);
    expect(report.totals).toMatchObject({ added: 15, alreadyThere: 1 });
    expect(estimateRequests(plan, batches, progress)).toEqual({ writes: 3, checks: 1, ordered: 16 });
  });

  it('rejects invalid custom sizes and never loops on malformed saved input', async () => {
    for (const size of [0, -1, 1.5, 41, NaN]) {
      expect(validBatches({mode:'custom', library:size, playlist:100})).toBe(false);
    }
    const batches = { mode: 'custom', library: 0, playlist: 101 } as const;
    expect(validBatches(batches)).toBe(false);
    const {dest} = await run({snap:snapshot({liked: [track('2'),track('1')]}),
      selection: {categories:['liked'], playlistIds:[]}, batches});
    expect(libraryUris(dest)).toEqual(['spotify:track:1','spotify:track:2']);
  });

  it('batches albums independently of the liked tracks', async () => {
    const {dest} = await run({
      snap: snapshot({albums: ['c','b','a'].map(id => lib('album',id))}),
      selection: { categories: ['albums'], playlistIds: [] },
      batches: {mode:'custom', library:2, playlist:10},
    });
    expect(libraryUris(dest)).toEqual(['spotify:album:a,spotify:album:b','spotify:album:c']);
  });

  it('sends original dates oldest first in batches of 50', async () => {
    const { dest, report, last, events } = await run({
      snap: snapshot({ liked: likedNewestFirst(120) }),
      selection: { categories: ['liked'], playlistIds: [] },
    });
    const batches = dest.writes().map((c) => c.body.timestamped_ids);
    expect(dest.writes().every((c) => c.method === 'PUT' && c.path === 'me/tracks')).toBe(true);
    expect(batches.map((b: unknown[]) => b.length)).toEqual([50, 50, 20]);
    const flat = batches.flat();
    expect(flat.map((x: { id: string }) => x.id)).toEqual(Array.from({ length: 120 }, (_, i) => `t${String(i).padStart(3, '0')}`));
    expect(flat[0]).toEqual({ id: 't000', added_at: '2024-01-01T00:00:00.000Z' });
    expect(report.steps[0]).toMatchObject({ added: 120, alreadyThere: 0, failed: [], status: 'done' });
    expect(last.liked).toEqual({ done: 120, total: 120, status: 'done', mode: 'dated' });
    expect(events.at(-1)?.type).toBe('finished');
  });

  it('falls back to one by one saves in order with a notice when dated saves are refused', async () => {
    const dest = new FakeSpotify();
    dest.datedStatus = 403;
    const { events, last, report } = await run({
      snap: snapshot({ liked: [track('c', '2024-03'), track('b', '2024-02'), track('a', '2024-01')] }),
      selection: { categories: ['liked'], playlistIds: [] },
      dest,
    });
    expect(dest.writes().filter((c) => c.path === 'me/tracks')).toHaveLength(1);
    expect(libraryUris(dest)).toEqual(['spotify:track:a', 'spotify:track:b', 'spotify:track:c']);
    expect(events).toContainEqual({ type: 'notice', stepId: 'liked', code: 'dated-unavailable' });
    expect(last.liked.mode).toBe('single');
    expect(report.steps[0].added).toBe(3);
  });

  it('saves one by one directly when some dates are missing', async () => {
    const { dest } = await run({
      snap: snapshot({ liked: [track('b'), track('a', '2024-01')] }),
      selection: { categories: ['liked'], playlistIds: [] },
    });
    expect(dest.writes().some((c) => c.path === 'me/tracks')).toBe(false);
    expect(libraryUris(dest)).toEqual(['spotify:track:a', 'spotify:track:b']);
  });

  it('reports a failed batch and keeps going on other errors', async () => {
    const dest = new FakeSpotify();
    let first = true;
    dest.beforeWrite = (call) => {
      if (call.path === 'me/tracks' && first) {
        first = false;
        throw new SpotifyApiError(502, 'Bad gateway');
      }
    };
    const { report, last } = await run({
      snap: snapshot({ liked: likedNewestFirst(60) }),
      selection: { categories: ['liked'], playlistIds: [] },
      dest,
    });
    expect(report.steps[0].failed).toHaveLength(50);
    expect(report.steps[0].failed[0]).toEqual({ uri: 'spotify:track:t000', name: 'T000', message: 'Bad gateway' });
    expect(report.steps[0].added).toBe(10);
    expect(last.liked).toMatchObject({ done: 60, status: 'done', mode: 'dated' });
  });

  it('emits local files left out while reading', async () => {
    const { events, report } = await run({
      snap: snapshot({ liked: [track('a', '2024-01')], likedLocal: [{ uri: 'spotify:local:x', name: 'Demo' }] }),
      selection: { categories: ['liked'], playlistIds: [] },
    });
    expect(events).toContainEqual({ type: 'item-skipped', stepId: 'liked', uri: 'spotify:local:x', name: 'Demo', reason: 'local' });
    expect(report.totals.skippedLocal).toBe(1);
  });
});

describe('skipping what the destination already has', () => {
  it('checks contains in chunks of 40 and skips saved items', async () => {
    const dest = new FakeSpotify();
    const albums = Array.from({ length: 100 }, (_, i) => lib('album', `al${String(i).padStart(3, '0')}`));
    dest.saved.add('spotify:album:al005');
    dest.saved.add('spotify:album:al090');
    const { events, report, last } = await run({
      snap: snapshot({ albums: [...albums].reverse() }),
      selection: { categories: ['albums'], playlistIds: [] },
      dest,
    });
    const checks = dest.calls.filter((c) => c.path === 'me/library/contains');
    expect(checks.map((c) => String(c.query?.uris).split(',').length)).toEqual([40, 40, 20]);
    const saved = libraryUris(dest);
    expect(saved).toHaveLength(98);
    expect(saved).not.toContain('spotify:album:al005');
    expect(saved[0]).toBe('spotify:album:al000');
    expect(saved.at(-1)).toBe('spotify:album:al099');
    expect(events.filter((e) => e.type === 'item-skipped').map((e) => (e as { uri: string }).uri)).toEqual([
      'spotify:album:al005',
      'spotify:album:al090',
    ]);
    expect(report.steps[0]).toMatchObject({ added: 98, alreadyThere: 2 });
    expect(last.albums).toEqual({ done: 100, total: 100, alreadyThere: 2, status: 'done' });
  });

  it('leaves already liked songs out of dated batches', async () => {
    const dest = new FakeSpotify();
    dest.saved.add('spotify:track:t000');
    dest.saved.add('spotify:track:t002');
    const { report } = await run({
      snap: snapshot({ liked: likedNewestFirst(4) }),
      selection: { categories: ['liked'], playlistIds: [] },
      dest,
    });
    const ids = dest.writes().flatMap((c) => c.body.timestamped_ids.map((x: { id: string }) => x.id));
    expect(ids).toEqual(['t001', 't003']);
    expect(report.steps[0]).toMatchObject({ added: 2, alreadyThere: 2 });
  });

  it('does not follow a playlist the destination already follows', async () => {
    const dest = new FakeSpotify();
    dest.saved.add('spotify:playlist:theirs');
    const { report } = await run({
      snap: snapshot({ playlists: [pl('theirs', 'other')] }),
      selection: { categories: ['playlists'], playlistIds: ['theirs'] },
      dest,
    });
    expect(dest.writes()).toEqual([]);
    expect(report.steps[0]).toMatchObject({ kind: 'playlist-follow', alreadyThere: 1, added: 0 });
  });
});

describe('library categories', () => {
  it('saves albums, shows, episodes and artists one by one oldest first, after playlists', async () => {
    const { dest } = await run({
      snap: snapshot({
        albums: [lib('album', 'al2'), lib('album', 'al1')],
        shows: [lib('show', 's1')],
        episodes: [lib('episode', 'e2'), lib('episode', 'e1')],
        artists: [lib('artist', 'ar1'), lib('artist', 'ar2')],
      }),
      selection: { categories: ['artists', 'episodes', 'shows', 'albums'], playlistIds: [] },
    });
    expect(libraryUris(dest)).toEqual([
      'spotify:album:al1',
      'spotify:album:al2',
      'spotify:show:s1',
      'spotify:episode:e1',
      'spotify:episode:e2',
      'spotify:artist:ar2',
      'spotify:artist:ar1',
    ]);
  });

  it('reports an item that cannot be saved and continues', async () => {
    const dest = new FakeSpotify();
    dest.failUris.set('spotify:album:bad', 403);
    const { report, events, last } = await run({
      snap: snapshot({ albums: [lib('album', 'ok2'), lib('album', 'bad'), lib('album', 'ok1')] }),
      selection: { categories: ['albums'], playlistIds: [] },
      dest,
    });
    expect(dest.savedOrder).toEqual(['spotify:album:ok1', 'spotify:album:ok2']);
    expect(report.steps[0].failed).toEqual([{ uri: 'spotify:album:bad', name: 'bad', message: 'Cannot save spotify:album:bad', status: 403 }]);
    // Visible while the transfer runs, not only in the final report.
    expect(last.albums.failed).toBe(1);
    expect(events).toContainEqual({ type: 'item-failed', stepId: 'albums', uri: 'spotify:album:bad', name: 'bad', message: 'Cannot save spotify:album:bad', status: 403 });
    expect(report.steps[0].status).toBe('done');
  });

  it('stops the whole transfer on a network error so it can resume later', async () => {
    const dest = new FakeSpotify();
    dest.nextWriteError = new TypeError('Network request failed');
    const { report, last, events } = await run({
      snap: snapshot({ albums: [lib('album', 'a')], shows: [lib('show', 's')] }),
      selection: { categories: ['albums', 'shows'], playlistIds: [] },
      dest,
    });
    expect(report.stopped).toBe(true);
    expect(report.halted).toEqual({ message: 'Network request failed' });
    expect(last.albums).toMatchObject({ status: 'running', done: 0 });
    expect(last.shows).toMatchObject({ status: 'pending', done: 0 });
    expect(report.totals.failed).toBe(0);
    expect(events.at(-1)).toEqual({ type: 'stopped' });
  });

  it('reports an expired login as status 401', async () => {
    const dest = new FakeSpotify();
    // Shape of AuthError('expired'): a plain Error with status 401.
    dest.nextWriteError = Object.assign(new Error('expired'), { code: 'expired', status: 401 });
    const { report } = await run({
      snap: snapshot({ albums: [lib('album', 'a')] }),
      selection: { categories: ['albums'], playlistIds: [] },
      dest,
    });
    expect(report.halted).toEqual({ message: 'expired', status: 401 });
  });

  it('stops on an expired session instead of failing every step', async () => {
    const dest = new FakeSpotify();
    dest.nextWriteError = new SpotifyApiError(401, 'Token expired');
    const { report, last } = await run({
      snap: snapshot({ albums: [lib('album', 'a')], shows: [lib('show', 's')] }),
      selection: { categories: ['albums', 'shows'], playlistIds: [] },
      dest,
    });
    expect(report.halted).toEqual({ message: 'Token expired', status: 401 });
    expect(last.shows.status).toBe('pending');
  });
});

describe('playlists', () => {
  it('keeps playlist order and counts the create call separately from the chunks', async () => {
    const batches = {mode:'custom', library:7, playlist:2} as const;
    const ids = ['x','z','y','x','a'];
    const {dest,plan} = await run({
      snap:snapshot({playlists:[pl('p','me',{trackCount:5})]}),
      source:new FakeSpotify({'playlists/p/items':page(ids.map(id=>trackEntry(id,'')))}),
      selection:{categories:['playlists'],playlistIds:['p']}, batches,
    });
    expect(dest.playlists[0].uris).toEqual(ids.map(id=>'spotify:track:'+id));
    expect(dest.writes().slice(1).map(call => call.body.uris.length)).toEqual([2,2,1]);
    expect(estimateRequests(plan,batches)).toEqual({writes:4,checks:0,ordered:2});
  });
  const PLAYLISTS = [pl('p_new', 'me', { description: 'mine', public: true }), pl('p_followed', 'other'), pl('p_old')];

  function source() {
    return new FakeSpotify({
      'playlists/p_new/items': page([trackEntry('x', '', { key: 'item' }), trackEntry('y', '', { key: 'item' })]),
      'playlists/p_old/items': page([trackEntry('z', ''), trackEntry('loc', '', { local: true })]),
    });
  }

  it('processes playlists oldest first, copying own ones and following the others', async () => {
    const { dest, report, events } = await run({
      snap: snapshot({ playlists: PLAYLISTS }),
      selection: { categories: ['playlists'], playlistIds: ['p_new', 'p_followed', 'p_old'] },
      source: source(),
    });
    expect(dest.writes().map((c) => [c.method, c.path, c.query?.uris ?? c.body])).toEqual([
      ['POST', 'me/playlists', { name: 'Name p_old', public: false }],
      ['POST', 'playlists/new1/items', { uris: ['spotify:track:z'] }],
      ['PUT', 'me/library', 'spotify:playlist:p_followed'],
      ['POST', 'me/playlists', { name: 'Name p_new', public: true, description: 'mine' }],
      ['POST', 'playlists/new2/items', { uris: ['spotify:track:x', 'spotify:track:y'] }],
    ]);
    expect(report.steps.map((s) => [s.stepId, s.added, s.destPlaylistId])).toEqual([
      ['playlist:p_old', 1, 'new1'],
      ['playlist:p_followed', 1, undefined],
      ['playlist:p_new', 2, 'new2'],
    ]);
    expect(report.steps[0].skippedLocal).toBe(1);
    expect(events).toContainEqual({ type: 'item-skipped', stepId: 'playlist:p_old', uri: 'spotify:local:loc', name: 'LOC', reason: 'local' });
  });

  it('copies collaborative playlists owned by someone else', async () => {
    const src = new FakeSpotify({ 'playlists/c/items': page([trackEntry('x', '')]) });
    const { dest } = await run({
      snap: snapshot({ playlists: [pl('c', 'other', { collaborative: true })] }),
      selection: { categories: ['playlists'], playlistIds: ['c'] },
      source: src,
    });
    expect(dest.playlists).toEqual([{ id: 'new1', name: 'Name c', public: false, uris: ['spotify:track:x'] }]);
  });

  it('adds tracks in chunks of 100 in order', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({
      'playlists/big/items': page(entries.slice(0, 50), 'n1'),
      n1: page(entries.slice(50, 150), 'n2'),
      n2: page(entries.slice(150)),
    });
    const { dest, last } = await run({
      snap: snapshot({ playlists: [pl('big', 'me', { trackCount: 250 })] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
    });
    const adds = dest.writes().filter((c) => c.path.endsWith('/items'));
    expect(adds.map((c) => c.body.uris.length)).toEqual([100, 100, 50]);
    expect(dest.playlists[0].uris).toEqual(entries.map((_, i) => `spotify:track:t${i}`));
    expect(last['playlist:big']).toMatchObject({ done: 250, total: 250, status: 'done', destPlaylistId: 'new1' });
  });

  it('does not add a chunk twice when Spotify applied it but the answer was lost', async () => {
    const entries = Array.from({ length: 150 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const dest = new FakeSpotify();
    dest.nextAddAppliedThenFails = 502;
    const { report } = await run({
      snap: snapshot({ playlists: [pl('big')] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest,
    });
    expect(dest.playlists[0].uris).toEqual(entries.map((_, i) => `spotify:track:t${i}`));
    expect(report.steps[0].added).toBe(150);
    expect(report.totals.failed).toBe(0);
  });

  it('checks what landed after a lost answer, even with an earlier refused track', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const dest = new FakeSpotify();
    dest.failAddUris.set('spotify:track:t2', 400);
    let adds = 0;
    dest.beforeWrite = (c) => {
      if (c.path.endsWith('/items') && c.body.uris.length === 100 && ++adds === 2) dest.nextAddAppliedThenFails = 502;
    };
    const { report } = await run({
      snap: snapshot({ playlists: [pl('big')] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest,
    });
    const uris = dest.playlists[0].uris;
    expect(new Set(uris).size).toBe(uris.length);
    expect(uris).toHaveLength(249);
    expect(report.steps[0].added).toBe(249);
  });

  it('counts a single add that landed despite an error answer as added', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const dest = new FakeSpotify();
    dest.failAddUris.set('spotify:track:t2', 400);
    let singles = 0;
    dest.beforeWrite = (c) => {
      // The single add of t3 lands but its answer is a 502.
      if (c.path.endsWith('/items') && c.body.uris.length === 1 && ++singles === 4) dest.nextAddAppliedThenFails = 502;
    };
    const { report } = await run({
      snap: snapshot({ playlists: [pl('big')] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest,
    });
    const uris = dest.playlists[0].uris;
    expect(new Set(uris).size).toBe(uris.length);
    expect(uris).toHaveLength(249);
    expect(uris).toContain('spotify:track:t100');
    expect(report.steps[0].added).toBe(249);
    expect(report.steps[0].failed.map((f) => f.uri)).toEqual(['spotify:track:t2']);
  });

  it('isolates one refused track instead of losing its whole chunk', async () => {
    const entries = Array.from({ length: 5 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/p/items': page(entries) });
    const dest = new FakeSpotify();
    dest.failAddUris.set('spotify:track:t2', 400);
    const { report } = await run({
      snap: snapshot({ playlists: [pl('p')] }),
      selection: { categories: ['playlists'], playlistIds: ['p'] },
      source: src,
      dest,
    });
    expect(dest.playlists[0].uris).toEqual(['t0', 't1', 't3', 't4'].map((id) => `spotify:track:${id}`));
    expect(report.steps[0].added).toBe(4);
    expect(report.steps[0].failed).toEqual([{ uri: 'spotify:track:t2', message: 'Cannot add spotify:track:t2', status: 400 }]);
  });

  it('still creates an empty playlist', async () => {
    const src = new FakeSpotify({ 'playlists/empty/items': page([]) });
    const { dest, report } = await run({
      snap: snapshot({ playlists: [pl('empty')] }),
      selection: { categories: ['playlists'], playlistIds: ['empty'] },
      source: src,
    });
    expect(dest.playlists).toEqual([{ id: 'new1', name: 'Name empty', public: false, uris: [] }]);
    expect(report.steps[0].status).toBe('done');
  });

  it('fails the step when the source playlist cannot be read', async () => {
    const { report, dest } = await run({
      snap: snapshot({ playlists: [pl('missing')] }),
      selection: { categories: ['playlists'], playlistIds: ['missing'] },
    });
    expect(dest.writes()).toEqual([]);
    expect(report.steps[0].status).toBe('failed');
    expect(report.totals.failed).toBe(1);
  });
});

/** A destination account that already owns playlist `id` with the first n tracks t0..t{n-1}. */
function withPlaylist(id: string, n: number) {
  const dest = new FakeSpotify();
  dest.playlists.push({ id, name: 'copy', public: false, uris: Array.from({ length: n }, (_, i) => `spotify:track:t${i}`) });
  return dest;
}

describe('activity events', () => {
  it('reports every added item, by name for the library and by count for playlist tracks', async () => {
    const entries = Array.from({ length: 150 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const { events } = await run({
      snap: snapshot({ albums: [lib('album', 'a1')], playlists: [pl('big')] }),
      selection: { categories: ['albums', 'playlists'], playlistIds: ['big'] },
      source: src,
    });
    const added = events.filter((e) => e.type === 'item-added');
    expect(added.filter((e) => e.stepId === 'albums')).toEqual([{ type: 'item-added', stepId: 'albums', count: 1, name: 'a1' }]);
    expect(added.filter((e) => e.stepId === 'playlist:big').map((e) => (e as { count: number }).count)).toEqual([100, 50]);
  });
});

describe('resume', () => {
  it('counts refused tracks when it resumes from the size of the copy', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    // t2 was refused earlier: the copy holds 199 tracks for a position of 200.
    const dest = new FakeSpotify();
    dest.playlists.push({
      id: 'existing',
      name: 'copy',
      public: false,
      uris: Array.from({ length: 200 }, (_, i) => `spotify:track:t${i}`).filter((u) => u !== 'spotify:track:t2'),
    });
    await run({
      snap: snapshot({ playlists: [pl('big', 'me', { trackCount: 250 })] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest,
      progress: { 'playlist:big': { done: 200, total: 250, status: 'running', destPlaylistId: 'existing', refused: 1 } },
    });
    const uris = dest.playlists[0].uris;
    expect(uris).toHaveLength(249);
    expect(new Set(uris).size).toBe(249);
  });

  it('does not count local files again when a step already counted them', async () => {
    const { report } = await run({
      snap: snapshot({ liked: [track('a', '2024-01-01T00:00:00Z')], likedLocal: [{ uri: 'spotify:local:x', name: 'x', reason: 'local' }] as never }),
      selection: { categories: ['liked'], playlistIds: [] },
      progress: { liked: { done: 0, total: 1, status: 'pending', localCounted: true } },
    });
    expect(report.steps[0].skippedLocal).toBe(0);
  });

  it('trusts the destination playlist over a saved position that is behind', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const dest = withPlaylist('existing', 200);
    await run({
      snap: snapshot({ playlists: [pl('big', 'me', { trackCount: 250 })] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest,
      progress: { 'playlist:big': { done: 100, total: 250, status: 'running', destPlaylistId: 'existing' } },
    });
    expect(dest.playlists[0].uris).toEqual(entries.map((_, i) => `spotify:track:t${i}`));
  });

  it('does not count local files twice when a playlist resumes', async () => {
    const src = new FakeSpotify({ 'playlists/p/items': page([trackEntry('t0', ''), trackEntry('loc', '', { local: true })]) });
    const { report } = await run({
      snap: snapshot({ playlists: [pl('p')] }),
      selection: { categories: ['playlists'], playlistIds: ['p'] },
      source: src,
      dest: withPlaylist('existing', 0),
      progress: { 'playlist:p': { done: 0, total: 1, status: 'running', destPlaylistId: 'existing' } },
    });
    expect(report.steps[0].skippedLocal).toBe(0);
  });

  it('continues an interrupted playlist without creating it again', async () => {
    const entries = Array.from({ length: 250 }, (_, i) => trackEntry(`t${i}`, ''));
    const src = new FakeSpotify({ 'playlists/big/items': page(entries) });
    const { dest, last } = await run({
      snap: snapshot({ playlists: [pl('big', 'me', { trackCount: 250 })] }),
      selection: { categories: ['playlists'], playlistIds: ['big'] },
      source: src,
      dest: withPlaylist('existing', 100),
      progress: { 'playlist:big': { done: 100, total: 250, status: 'running', destPlaylistId: 'existing' } },
    });
    expect(dest.writes().some((c) => c.path === 'me/playlists')).toBe(false);
    const adds = dest.writes().filter((c) => c.path === 'playlists/existing/items');
    expect(adds.map((c) => c.body.uris.length)).toEqual([100, 50]);
    expect(adds[0].body.uris[0]).toBe('spotify:track:t100');
    expect(last['playlist:big']).toMatchObject({ done: 250, status: 'done', destPlaylistId: 'existing' });
  });

  it('continues an interrupted liked step from done without retrying dated saves', async () => {
    const { dest, last } = await run({
      snap: snapshot({ liked: [track('c', '2024-03'), track('b', '2024-02'), track('a', '2024-01')] }),
      selection: { categories: ['liked'], playlistIds: [] },
      progress: { liked: { done: 2, total: 3, status: 'running', mode: 'single' } },
    });
    expect(dest.writes().map((c) => [c.path, c.query?.uris])).toEqual([['me/library', 'spotify:track:c']]);
    expect(dest.calls.find((c) => c.path === 'me/library/contains')?.query?.uris).toBe('spotify:track:c');
    expect(last.liked).toEqual({ done: 3, total: 3, status: 'done', mode: 'single' });
  });

  it('continues dated liked saves from done', async () => {
    const { dest } = await run({
      snap: snapshot({ liked: likedNewestFirst(60) }),
      selection: { categories: ['liked'], playlistIds: [] },
      progress: { liked: { done: 50, total: 60, status: 'failed', mode: 'dated' } },
    });
    const ids = dest.writes().flatMap((c) => c.body.timestamped_ids.map((x: { id: string }) => x.id));
    expect(ids).toEqual(Array.from({ length: 10 }, (_, i) => `t0${50 + i}`));
  });

  it('skips steps that are already done', async () => {
    const { dest, events } = await run({
      snap: snapshot({ albums: [lib('album', 'a')], shows: [lib('show', 's')] }),
      selection: { categories: ['albums', 'shows'], playlistIds: [] },
      progress: { albums: { done: 1, total: 1, status: 'done' } },
    });
    expect(libraryUris(dest)).toEqual(['spotify:show:s']);
    expect(events.some((e) => e.type === 'step-start' && e.stepId === 'albums')).toBe(false);
  });

  it('does not mutate the progress it was given', async () => {
    const progress: Progress = { liked: { done: 0, total: 1, status: 'running', mode: 'single' } };
    await run({
      snap: snapshot({ liked: [track('a', '2024-01')] }),
      selection: { categories: ['liked'], playlistIds: [] },
      progress,
    });
    expect(progress.liked.done).toBe(0);
  });
});

describe('abort', () => {
  it('stops before the next write, keeps progress, and resumes from there', async () => {
    const controller = new AbortController();
    const albums = [lib('album', 'a3'), lib('album', 'a2'), lib('album', 'a1')];
    const snap = snapshot({ albums, shows: [lib('show', 's')] });
    const selection: Selection = { categories: ['albums', 'shows'], playlistIds: [] };
    const dest = new FakeSpotify();
    let progressEvents = 0;
    const first = await run({
      snap,
      selection,
      dest,
      signal: controller.signal,
      onEvent: (e) => {
        if (e.type === 'step-progress' && ++progressEvents === 1) controller.abort();
      },
    });
    expect(libraryUris(dest)).toEqual(['spotify:album:a1']);
    expect(first.events.at(-1)).toEqual({ type: 'stopped' });
    expect(first.events.some((e) => e.type === 'finished')).toBe(false);
    expect(first.report.stopped).toBe(true);
    expect(first.report.finishedAt).not.toBe('');
    expect(first.last.albums).toEqual({ done: 1, total: 3, status: 'running' });
    expect(first.last.shows).toEqual({ done: 0, total: 1, status: 'pending' });

    const second = await run({ snap, selection, dest, progress: first.last });
    expect(libraryUris(dest)).toEqual(['spotify:album:a1', 'spotify:album:a2', 'spotify:album:a3', 'spotify:show:s']);
    expect(second.report.stopped).toBe(false);
    expect(second.last.shows.status).toBe('done');
  });

  it('does not create a playlist when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const src = new FakeSpotify({ 'playlists/p/items': page([]) });
    const { dest, events } = await run({
      snap: snapshot({ playlists: [pl('p')] }),
      selection: { categories: ['playlists'], playlistIds: ['p'] },
      source: src,
      signal: controller.signal,
    });
    expect(dest.writes()).toEqual([]);
    expect(events).toEqual([{ type: 'stopped' }]);
  });
});
