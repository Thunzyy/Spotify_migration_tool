import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { API_BASE, createSpotifyClient, type SpotifyClient } from '../lib/spotify/client';
import { tokenProvider } from '../lib/spotify/oauth';
import {
  fetchLikedTracks,
  fetchSavedAlbums,
  fetchSavedEpisodes,
  fetchSavedShows,
  fetchFollowedArtists,
  fetchPlaylistUris,
  fetchPlaylists,
} from '../lib/transfer/library';
import type { DailyStatus, JobInput } from '../lib/transfer/job';
import { runTransfer } from '../lib/transfer/runner';
import { batchSizes } from '../lib/transfer/batches';

import {
  defaultSchedule,
  nextDaily,
  validSchedule,
  type ScheduleOptions,
} from '../lib/transfer/schedule';

type Schedule = JobInput &
  DailyStatus & { snapshots: Record<string, string>; options?: ScheduleOptions };
const readers = {
  albums: fetchSavedAlbums,
  shows: fetchSavedShows,
  episodes: fetchSavedEpisodes,
  artists: fetchFollowedArtists,
};

async function syncChanges(
  task: Schedule,
  source: SpotifyClient,
  dest: SpotifyClient,
  signal: AbortSignal,
  persist: () => void
) {
  const { saved } = task;
  if (
    (await source.get<{ id: string }>('me')).id !== saved.sourceId ||
    (await dest.get<{ id: string }>('me')).id !== saved.destId ||
    saved.sourceId === saved.destId
  )
    throw Object.assign(new Error('Account changed'), { status: 401 });
  const copies = saved.plan.steps.filter((step) => step.kind === 'playlist-copy');
  let failed = false;
  // An inaccessible playlist must not prevent the rest of the library from syncing.
  async function readList<T>(read: () => Promise<T>) {
    try {
      return await read();
    } catch (error) {
      if (![403, 404].includes((error as { status?: number }).status ?? 0)) throw error;
      failed = true;
      return undefined;
    }
  }
  const lists = copies.length ? ((await readList(() => fetchPlaylists(source))) ?? []) : [];
  for (const step of saved.plan.steps) {
    signal.throwIfAborted();
    // Followed playlists already reflect changes from their owners.
    if (step.kind === 'playlist-follow') continue;
    if (step.kind === 'playlist-copy') {
      const target = saved.progress[step.id]?.destPlaylistId;
      const list = lists.find((pl) => pl.id === step.playlist.id);
      if (!target || !list) {
        failed = true;
        continue;
      }
      if (list.snapshotId && task.snapshots[step.id] === list.snapshotId) continue;
      const wanted = await readList(() => fetchPlaylistUris(source, list.id));
      if (!wanted) continue;
      const existing = await readList(() => fetchPlaylistUris(dest, target));
      if (!existing) continue;
      const counts = new Map<string, number>();
      for (const uri of existing) counts.set(uri, (counts.get(uri) ?? 0) + 1);
      // Match occurrences, including intentional repeats. Never truncate or reorder the destination.
      const missing = wanted.filter((uri) => {
        const n = counts.get(uri) ?? 0;
        if (!n) return true;
        counts.set(uri, n - 1);
        return false;
      });
      const size = batchSizes(saved.plan.batches).playlist;
      for (let i = 0; i < missing.length; i += size) {
        signal.throwIfAborted();
        const uris = missing.slice(i, i + size);
        await dest.post('playlists/' + encodeURIComponent(target) + '/items', { body: { uris } });
        task.added += uris.length;
      }
      if (list.snapshotId) task.snapshots[step.id] = list.snapshotId;
    } else {
      const known = new Set(step.items.map((item) => item.uri));
      // Liked tracks arrive newest first. Stop at a dated entry from the previous run.
      const dates = new Map(step.items.map((item) => [item.uri, item.addedAt]));
      let overlap = false;
      const latest = (
        step.kind === 'liked'
          ? await fetchLikedTracks(source, undefined, undefined, (item) => {
              overlap = !!item.addedAt && dates.get(item.uri) === item.addedAt;
              return overlap;
            })
          : await readers[step.kind](source)
      ).reverse();
      const items = latest.filter((item) => !known.has(item.uri));
      if (items.length) {
        const result = await runTransfer({
          source,
          dest,
          signal,
          progress: {},
          onProgress() {},
          onEvent() {},
          plan: {
            ...saved.plan,
            steps: [{ ...step, items, total: items.length, skippedLocal: [] }],
          },
        });
        task.added += result.totals.added;
        if (result.halted) throw result.halted;
        if (result.stopped || result.totals.failed) {
          failed = true;
          continue;
        }
      }
      step.items = overlap ? [...step.items, ...items] : latest;
    }
    persist();
  }
  if (failed) throw new Error('Incomplete sync');
}

function store(file: string, keyPath: string) {
  function key() {
    if (!existsSync(keyPath) && !existsSync(file)) {
      mkdirSync(dirname(keyPath), { recursive: true, mode: 0o700 });
      writeFileSync(keyPath, randomBytes(32), { flag: 'wx', mode: 0o600 });
    }
    return readFileSync(keyPath);
  }
  return {
    load(): Schedule | undefined {
      if (!existsSync(file)) return;
      const raw = readFileSync(file);
      const cipher = createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12));
      cipher.setAuthTag(raw.subarray(12, 28));
      return JSON.parse(
        Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]).toString()
      );
    },
    save(task: Schedule) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key(), iv);
      const data = Buffer.concat([cipher.update(JSON.stringify(task)), cipher.final()]);
      writeFileSync(file + '.tmp', Buffer.concat([iv, cipher.getAuthTag(), data]), { mode: 0o600 });
      renameSync(file + '.tmp', file);
    },
    clear() {
      rmSync(file, { force: true });
      rmSync(file + '.tmp', { force: true });
    },
  };
}

export function dailyScheduler(
  file: string,
  keyPath: string,
  upstream: typeof fetch,
  busy: () => boolean
) {
  const disk = store(file, keyPath);
  let active = disk.load();
  const prefs = file + '.json';
  let options = active?.options ?? defaultSchedule;
  if (!active && existsSync(prefs)) {
    const value = JSON.parse(readFileSync(prefs, 'utf8'));
    if (validSchedule(value)) options = value;
  }
  function saveOptions(value: ScheduleOptions) {
    mkdirSync(dirname(prefs), { recursive: true, mode: 0o700 });
    writeFileSync(prefs + '.tmp', JSON.stringify(value), { mode: 0o600 });
    renameSync(prefs + '.tmp', prefs);
  }
  let controller: AbortController | undefined;
  function status(): DailyStatus | null {
    if (!active) return null;
    const { next, last, added, error, sourceId, destId, notBefore } = active;
    return { next, last, added, error, sourceId, destId, notBefore, running: !!controller };
  }
  async function tick() {
    const task = active;
    if (!task || controller || busy() || Date.now() < Math.max(task.next, task.notBefore)) return;
    controller = new AbortController();
    const { signal } = controller;
    const persist = () => {
      if (!signal.aborted) disk.save(task);
    };
    const block = (at: number) => {
      task.notBefore = at;
      persist();
    };
    const client = (role: 'source' | 'dest') =>
      createSpotifyClient({
        getToken: tokenProvider(
          task.clientId,
          async () => task[role],
          async (token) => {
            task[role] = token;
            persist();
          }
        ),
        gate: { until: () => task.notBefore, block },
        waitForCapacity: true,
        onRateLimit: (ms) => block(Date.now() + ms),
        sleep: async (ms) => {
          const until = Date.now() + ms;
          while (until > Date.now())
            await sleep(Math.min(until - Date.now(), 3600000), undefined, { signal });
        },
        fetchImpl: (url, init) => {
          signal.throwIfAborted();
          if (typeof url !== 'string' || !url.startsWith(API_BASE)) throw new Error('Invalid URL');
          return upstream(url, {
            ...init,
            redirect: 'error',
            signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]),
          });
        },
      });
    try {
      if (task.error !== 'limit') task.added = 0;
      task.error = undefined;
      await syncChanges(task, client('source'), client('dest'), signal, persist);
      task.last = Date.now();
      task.next = nextDaily(task.last, options);
    } catch (e) {
      const code = (e as { status?: number }).status;
      task.error = code === 401 ? 'expired' : code === 429 ? 'limit' : 'failed';
      task.next = task.notBefore > Date.now() ? task.notBefore : nextDaily(Date.now(), options);
    } finally {
      controller = undefined;
      persist();
    }
  }
  const run = () => void tick().catch(() => console.warn('Could not persist daily sync'));
  const timer = setInterval(run, 15000);
  timer.unref();
  run();
  return {
    status,
    options: () => options,
    configure(value: ScheduleOptions) {
      if (!validSchedule(value)) throw new Error('Invalid schedule');
      const clean = { time: value.time, days: [...value.days] };
      if (active) {
        const now = Date.now();
        const waiting = active.notBefore > now && active.next <= active.notBefore;
        const next =
          controller || waiting ? active.next : Math.max(active.notBefore, nextDaily(now, clean));
        disk.save({ ...active, options: clean, next });
        Object.assign(active, { options: clean, next });
      } else saveOptions(clean);
      options = clean;
    },
    tick,
    running: () => !!controller,
    close() {
      clearInterval(timer);
      controller?.abort();
    },
    disable() {
      if (active) saveOptions(options);
      controller?.abort();
      disk.clear();
      active = undefined;
    },
    enable(input: JobInput) {
      const { saved, notBefore } = input;
      if (
        active ||
        controller ||
        busy() ||
        !saved.report ||
        !saved.plan.steps.length ||
        saved.sourceId !== saved.plan.sourceUserId ||
        saved.sourceId === saved.destId ||
        !input.clientId ||
        !input.source ||
        !input.dest ||
        !Number.isFinite(notBefore)
      )
        throw new Error('Invalid schedule');
      for (const step of saved.plan.steps) {
        if (step.kind === 'playlist-copy' && !saved.progress[step.id]?.destPlaylistId)
          throw new Error('Missing copy');
        if ('items' in step && saved.report.totals.failed) step.items = [];
      }
      const task: Schedule = {
        ...input,
        sourceId: saved.sourceId,
        destId: saved.destId,
        options,
        next: Math.max(nextDaily(Date.now(), options), notBefore),
        added: 0,
        running: false,
        snapshots: {},
      };
      disk.save(task);
      active = task;
    },
  };
}
