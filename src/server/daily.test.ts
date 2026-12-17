import { mkdtempSync, readFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { dailyScheduler } from './daily';
import { nextDaily } from '../lib/transfer/schedule';
import { buildPlan } from '../lib/transfer/plan';
import type { JobInput } from '../lib/transfer/job';

function item(id: string) {
  return { id, name: id, uri: 'spotify:track:' + id, addedAt: '2026-01-01' };
}
function input(): JobInput {
  const plan = buildPlan(
    {
      profile: { id: 'a', displayName: 'A' },
      liked: [item('old')],
      playlists: [
        {
          id: 'p',
          uri: 'spotify:playlist:p',
          ownerId: 'a',
          public: false,
          collaborative: false,
          description: '',
          name: 'Mix',
        },
      ],
    },
    { categories: ['liked', 'playlists'], playlistIds: ['p'] }
  );
  const token = (accessToken: string) => ({ accessToken, expiresAt: Date.now() + 10 * 86400000 });
  return {
    clientId: 'example',
    source: token('src-fixture'),
    dest: token('dst-fixture'),
    notBefore: 0,
    saved: {
      sourceId: 'a',
      destId: 'b',
      plan,
      progress: { 'playlist:p': { status: 'done', done: 1, total: 1, destPlaylistId: 'copy' } },
      report: {
        startedAt: '',
        finishedAt: '',
        stopped: false,
        steps: [],
        totals: { added: 2, failed: 0, alreadyThere: 0, skippedLocal: 0 },
      },
    },
  };
}

function setup(inaccessible = false) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-13T20:00:00Z'));
  const dir = mkdtempSync(join(tmpdir(), 'daily-test-'));
  const file = join(dir, 'sync');
  const writes: string[] = [];
  let limited = false,
    busy = false,
    changed = false;
  const api = vi.fn(async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const u = new URL(String(url));
    const path = u.pathname.slice(4);
    if (limited)
      return Response.json(
        { error: { reason: 'QUOTA_EXCEEDED' } },
        { status: 429, headers: { 'Retry-After': '300' } }
      );
    if (path === 'me')
      return Response.json({
        id:
          new Headers(init?.headers).get('authorization') === 'Bearer src-fixture'
            ? 'a'
            : changed
              ? 'other'
              : 'b',
      });
    if (path === 'me/tracks' && init?.method === 'GET')
      return Response.json({
        items: ['new', 'old'].map((id) => ({ track: item(id), added_at: '2026-01-01' })),
        next: 'https://api.spotify.com/v1/unnecessary',
      });
    if (path === 'me/library/contains') return Response.json([false]);
    if (path === 'me/playlists' && inaccessible) return Response.json({}, { status: 403 });
    if (path === 'me/playlists') return Response.json({ items: [{ id: 'p', snapshot_id: 'v1' }] });
    if (init?.method === 'PUT')
      writes.push(
        JSON.parse(String(init.body))
          .timestamped_ids.map((t: { id: string }) => t.id)
          .join(',')
      );
    else if (init?.method === 'POST' && path === 'playlists/copy/items') {
      writes.push(...JSON.parse(String(init.body)).uris);
    } else if (path === 'playlists/p/items' || path === 'playlists/copy/items') {
      const ids = path === 'playlists/p/items' ? ['x', 'x', 'y'] : ['extra', 'x'];
      return Response.json({ items: ids.map((id) => ({ track: item(id) })) });
    } else throw new Error('Unexpected request');
    return Response.json({});
  });
  const start = () => dailyScheduler(file, join(dir, 'key'), api, () => busy);
  const scheduler = start();
  scheduler.enable(input());
  return {
    scheduler,
    start,
    api,
    writes,
    file,
    dir,
    limit: (v: boolean) => {
      limited = v;
    },
    busy: (v: boolean) => {
      busy = v;
    },
    change: () => {
      changed = true;
    },
  };
}

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

it('catches up once after several days offline even if playlist access was lost', async () => {
  const x = setup(true);
  try {
    x.scheduler.close();
    vi.setSystemTime(Date.now() + 3 * 86400000);
    const restored = x.start();
    await vi.advanceTimersByTimeAsync(30000);
    expect(x.writes).toEqual(['new']);
    expect(restored.status()?.error).toBe('failed');
    expect(restored.status()?.next).toBe(nextDaily(Date.now()));
    restored.close();
  } finally {
    rmSync(x.dir, { recursive: true, force: true });
  }
});

it('runs at 04:00 Paris across both clock changes', () => {
  expect(new Date(nextDaily(Date.parse('2026-03-28T03:00Z'))).toISOString()).toBe(
    '2026-03-29T02:00:00.000Z'
  );
  expect(new Date(nextDaily(Date.parse('2026-10-24T02:00Z'))).toISOString()).toBe(
    '2026-10-25T03:00:00.000Z'
  );
});

it('uses the calendar in Paris including midnight, missing and repeated times', () => {
  const sunday = { time: '02:35', days: [7] };
  expect(nextDaily(Date.parse('2026-03-28T22:00Z'), sunday)).toBe(Date.parse('2026-03-29T01:00Z'));
  expect(nextDaily(Date.parse('2026-10-24T22:00Z'), sunday)).toBe(Date.parse('2026-10-25T00:35Z'));
  expect(nextDaily(Date.parse('2026-10-25T00:35Z'), sunday)).toBe(Date.parse('2026-11-01T01:35Z'));
  expect(nextDaily(Date.parse('2026-12-13T21:59Z'), { time: '00:00', days: [1] })).toBe(
    Date.parse('2026-12-13T23:00Z')
  );
});

it('keeps preferences before activation, after restart and when disabled', () => {
  const x = setup();
  try {
    const prefs = { time: '21:17', days: [1, 3, 5] };
    x.scheduler.disable();
    x.scheduler.configure(prefs);
    x.scheduler.close();
    const restored = x.start();
    expect(restored.options()).toEqual(prefs);
    restored.enable(input());
    expect(restored.status()?.next).toBe(Date.parse('2026-12-14T20:17Z'));
    restored.configure({ time: '23:12', days: [7] });
    expect(restored.status()?.next).toBe(Date.parse('2026-12-13T22:12Z'));
    restored.close();
    const active = x.start();
    expect(active.options()).toEqual({ time: '23:12', days: [7] });
    expect(() => active.configure({ time: '24:00', days: [1] })).toThrow();
    expect(() => active.configure({ time: '08:15', days: [] })).toThrow();
    expect(() => active.configure({ time: '08:15', days: [1, 8] })).toThrow();
    active.disable();
    expect(x.start().options()).toEqual({ time: '23:12', days: [7] });
    expect(x.api).not.toHaveBeenCalled();
  } finally {
    rmSync(x.dir, { recursive: true, force: true });
  }
});

it('persists a quota wait, catches up once, then skips unchanged tracks and playlists', async () => {
  const x = setup();
  try {
    expect(readFileSync(x.file).includes('src-fixture')).toBe(false);
    expect(JSON.stringify(x.scheduler.status())).not.toContain('fixture');
    vi.setSystemTime(x.scheduler.status()!.next);
    x.busy(true);
    await x.scheduler.tick();
    expect(x.api).not.toHaveBeenCalled();
    x.busy(false);
    x.limit(true);
    await x.scheduler.tick();
    x.scheduler.configure({ time: '10:37', days: [2, 4] });
    expect(x.scheduler.status()?.next).toBe(Date.now() + 300000);
    x.scheduler.close();
    const resumed = x.start();
    x.limit(false);
    await resumed.tick();
    expect(x.api).toHaveBeenCalledTimes(1);
    vi.setSystemTime(resumed.status()!.next);
    await Promise.all([resumed.tick(), resumed.tick()]);
    expect(x.writes).toEqual(['new', 'spotify:track:x', 'spotify:track:y']);
    expect(resumed.status()?.added).toBe(3);
    vi.setSystemTime(resumed.status()!.next);
    await resumed.tick();
    expect(resumed.status()?.added).toBe(0);
    expect(x.writes).toHaveLength(3);
    expect(x.api.mock.calls.filter(([url]) => String(url).includes('/p/items'))).toHaveLength(1);
    resumed.disable();
    expect(existsSync(x.file)).toBe(false);
    expect(x.start().status()).toBeNull();
  } finally {
    rmSync(x.dir, { recursive: true, force: true });
  }
});

it('never writes to a different account and disabling cancels future runs', async () => {
  const x = setup();
  try {
    vi.setSystemTime(x.scheduler.status()!.next);
    x.change();
    await x.scheduler.tick();
    expect(x.scheduler.status()?.error).toBe('expired');
    expect(x.writes).toEqual([]);
    x.scheduler.disable();
    await vi.advanceTimersByTimeAsync(86400000);
    expect(x.api).toHaveBeenCalledTimes(2);
  } finally {
    rmSync(x.dir, { recursive: true, force: true });
  }
});
