import { SpotifyApiError, type SpotifyClient } from '@/lib/spotify/client';
import { fetchPlaylistUris } from './library';
import { batchSizes, CONTAINS_BATCH, LIBRARY_LIMIT } from './batches';
import type { LibraryStep, PlanStep, PlaylistCopyStep, PlaylistFollowStep, StepKind, StepLabel, TransferPlan } from './plan';
import { newReadStats, type LibraryItem } from './types';

const DATED_BATCH = 50;

/** Status codes meaning "this app may not use dated saves": fall back to one by one. */
const DATED_UNSUPPORTED = new Set([400, 403, 404, 405, 410]);

type StepStatus = 'pending' | 'running' | 'done' | 'failed';

interface StepProgress {
  done: number;
  total: number;
  destPlaylistId?: string;
  status: StepStatus;
  mode?: 'dated' | 'single';
  /** Playlist copy: tracks Spotify refused. The copy then holds `done - refused` tracks. */
  refused?: number;
  /** Local files of this step are already in a report. */
  localCounted?: boolean;
  /** Items that could not be copied so far, shown while the transfer runs. */
  failed?: number;
  /** Processed without adding to the destination library, across pauses. */
  alreadyThere?: number;
  /** Confirmed additions before narrowing the plan to failed items. */
  beforeRetry?: number;
}

export type Progress = Record<string /* stepId */, StepProgress>;

export type TransferEvent =
  | { type: 'step-start'; stepId: string; total: number }
  | { type: 'step-progress'; stepId: string; done: number; total: number; current?: string }
  | { type: 'item-skipped'; stepId: string; uri: string; name?: string; reason: 'already-there' | 'local' }
  /** Items saved on the destination: one named item, or a chunk of playlist tracks. */
  | { type: 'item-added'; stepId: string; count: number; name?: string }
  | { type: 'item-failed'; stepId: string; uri?: string; name?: string; message: string }
  | { type: 'step-done'; stepId: string }
  | { type: 'notice'; stepId: string; code: 'dated-unavailable' }
  | { type: 'finished'; report: TransferReport }
  | { type: 'stopped' };

interface FailedItem {
  uri?: string;
  name?: string;
  message: string;
  /** Artist or show, when known. */
  by?: string;
  /** HTTP status Spotify answered with, when there was one. */
  status?: number;
}

export interface StepReport {
  stepId: string;
  kind: StepKind;
  label: StepLabel;
  /** Status at the end of this run ('running' means stopped in the middle of the step). */
  status: StepStatus;
  added: number;
  alreadyThere: number;
  skippedLocal: number;
  failed: FailedItem[];
  destPlaylistId?: string;
  /** True when this run worked on the step (false when it was already done). */
  ran?: boolean;
}

export interface TransferReport {
  startedAt: string;
  finishedAt: string;
  stopped: boolean;
  /** Set when the run stopped on its own: network down, session refused, Spotify limits exhausted. */
  halted?: { message: string; status?: number };
  steps: StepReport[];
  totals: { added: number; alreadyThere: number; skippedLocal: number; failed: number };
}

export interface RunTransferArgs {
  plan: TransferPlan;
  source: SpotifyClient;
  dest: SpotifyClient;
  /** Progress from a previous interrupted run, or `{}` for a fresh run. Never mutated. */
  progress: Progress;
  onEvent: (e: TransferEvent) => void;
  /** Called with a fresh copy after every change: persist it to resume later. */
  onProgress: (p: Progress) => void;
  signal?: AbortSignal;
  now?: () => Date;
}

class Stopped extends Error {}

/** Errors that make the rest of a step pointless (network down, auth lost, rate limit exhausted). */
function isFatal(e: unknown): boolean {
  return !(e instanceof SpotifyApiError) || e.status === 401 || e.status === 429;
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

const cloneProgress = (p: Progress): Progress =>
  Object.fromEntries(Object.entries(p).map(([k, v]) => [k, { ...v }]));

interface Ctx {
  args: RunTransferArgs;
  progress: Progress;
  persist: () => void;
  emit: (e: TransferEvent) => void;
  checkAbort: () => void;
}

export async function runTransfer(args: RunTransferArgs): Promise<TransferReport> {
  const now = args.now ?? (() => new Date());
  const progress = cloneProgress(args.progress);
  const report: TransferReport = {
    startedAt: now().toISOString(),
    finishedAt: '',
    stopped: false,
    steps: [],
    totals: { added: 0, alreadyThere: 0, skippedLocal: 0, failed: 0 },
  };

  const ctx: Ctx = {
    args,
    progress,
    persist: () => args.onProgress(cloneProgress(progress)),
    emit: args.onEvent,
    checkAbort: () => {
      if (args.signal?.aborted) throw new Stopped();
    },
  };

  for (const step of args.plan.steps) {
    if (!progress[step.id]) progress[step.id] = { done: 0, total: step.total, status: 'pending' };
    report.steps.push({
      stepId: step.id,
      kind: step.kind,
      label: { ...step.label },
      status: progress[step.id].status,
      added: 0,
      alreadyThere: 0,
      skippedLocal: 0,
      failed: [],
    });
  }
  ctx.persist();

  const finish = () => {
    report.finishedAt = now().toISOString();
    for (const sr of report.steps) {
      const entry = progress[sr.stepId];
      sr.status = entry.status;
      if (entry.destPlaylistId) sr.destPlaylistId = entry.destPlaylistId;
      report.totals.added += sr.added;
      report.totals.alreadyThere += sr.alreadyThere;
      report.totals.skippedLocal += sr.skippedLocal;
      report.totals.failed += sr.failed.length;
    }
    return report;
  };

  try {
    for (const [index, step] of args.plan.steps.entries()) {
      const entry = progress[step.id];
      if (entry.status === 'done') continue;
      const sr = report.steps[index];
      ctx.checkAbort();
      sr.ran = true;
      try {
        if (step.kind === 'playlist-copy') await runPlaylistCopy(ctx, step, sr);
        else await runLibraryStep(ctx, step, sr);
        entry.status = 'done';
        ctx.persist();
        ctx.emit({ type: 'step-done', stepId: step.id });
      } catch (e) {
        // Stopping, or an error every later step would hit too: halt and keep the position.
        if (e instanceof Stopped || isFatal(e)) throw e;
        entry.status = 'failed';
        ctx.persist();
        const message = messageOf(e);
        sr.failed.push({ message });
        ctx.emit({ type: 'item-failed', stepId: step.id, message });
      }
    }
  } catch (e) {
    if (!(e instanceof Stopped)) {
      report.halted = { message: messageOf(e) };
      const status = (e as { status?: unknown }).status;
      if (typeof status === 'number') report.halted.status = status;
    }
    report.stopped = true;
    ctx.persist();
    finish();
    ctx.emit({ type: 'stopped' });
    return report;
  }

  finish();
  ctx.emit({ type: 'finished', report });
  return report;
}

function startStep(ctx: Ctx, step: PlanStep, total: number) {
  const entry = ctx.progress[step.id];
  entry.status = 'running';
  entry.total = total;
  ctx.persist();
  ctx.emit({ type: 'step-start', stepId: step.id, total });
}

function stepProgress(ctx: Ctx, stepId: string, current?: string) {
  const entry = ctx.progress[stepId];
  ctx.persist();
  const e: TransferEvent = { type: 'step-progress', stepId, done: entry.done, total: entry.total };
  if (current !== undefined) e.current = current;
  ctx.emit(e);
}

/** URIs among `uris` that the destination already has, checked 40 at a time. */
async function alreadySaved(dest: SpotifyClient, uris: string[], checkAbort: () => void): Promise<Set<string>> {
  const unique = [...new Set(uris)];
  const saved = new Set<string>();
  for (let i = 0; i < unique.length; i += CONTAINS_BATCH) {
    checkAbort();
    const chunk = unique.slice(i, i + CONTAINS_BATCH);
    try {
      const flags = await dest.get<boolean[]>('me/library/contains', { uris: chunk.join(',') });
      chunk.forEach((uri, k) => {
        if (Array.isArray(flags) && flags[k] === true) saved.add(uri);
      });
    } catch (e) {
      // A failed check is not worth losing the transfer for: save them anyway.
      if (isFatal(e)) throw e;
    }
  }
  return saved;
}

/** "Name, Artist" when the artist is known, so items with the same name can be told apart. */
const itemLabel = (item: LibraryItem) => (item.by ? `${item.name}, ${item.by}` : item.name);

function failure(item: LibraryItem | undefined, error: unknown, uri?: string): FailedItem {
  const f: FailedItem = { message: typeof error === 'string' ? error : messageOf(error) };
  const status = (error as { status?: unknown } | null)?.status;
  if (typeof status === 'number') f.status = status;
  const u = item?.uri ?? uri;
  if (u) f.uri = u;
  if (item?.name) f.name = item.name;
  if (item?.by) f.by = item.by;
  return f;
}

function reportFailure(ctx: Ctx, stepId: string, sr: StepReport, f: FailedItem) {
  sr.failed.push(f);
  const entry = ctx.progress[stepId];
  if (entry) entry.failed = (entry.failed ?? 0) + 1;
  ctx.emit({ type: 'item-failed', stepId, ...f });
}

function reportSkipped(ctx: Ctx, stepId: string, sr: StepReport, item: LibraryItem) {
  sr.alreadyThere++;
  const entry = ctx.progress[stepId];
  entry.alreadyThere = (entry.alreadyThere ?? 0) + 1;
  const e: TransferEvent = { type: 'item-skipped', stepId, uri: item.uri, reason: 'already-there' };
  if (item.name) e.name = item.name;
  ctx.emit(e);
}

async function runLibraryStep(ctx: Ctx, step: LibraryStep | PlaylistFollowStep, sr: StepReport) {
  const { dest } = ctx.args;
  const entry = ctx.progress[step.id];
  const items = step.items;
  const fresh = entry.done === 0 && entry.status === 'pending';

  const { plan } = ctx.args;
  const size = !plan.batches && plan.batchLikes && step.kind === 'liked'
    ? LIBRARY_LIMIT : batchSizes(plan.batches).library;
  if (step.kind === 'liked' && plan.batches && plan.batches.mode !== 'ordered') {
    entry.mode = 'single';
  } else if (step.kind === 'liked' && entry.mode === undefined) {
    entry.mode = items.every((i) => i.addedAt) ? 'dated' : 'single';
  }
  startStep(ctx, step, items.length);

  if (fresh && !entry.localCounted && step.kind === 'liked' && step.skippedLocal) {
    for (const local of step.skippedLocal) {
      sr.skippedLocal++;
      ctx.emit({ type: 'item-skipped', stepId: step.id, uri: local.uri, name: local.name, reason: 'local' });
    }
    entry.localCounted = true;
  }

  ctx.checkAbort();
  const saved = await alreadySaved(
    dest,
    items.slice(entry.done).map((i) => i.uri),
    ctx.checkAbort,
  );

  if (entry.mode === 'dated') await saveDated(ctx, step as LibraryStep, sr, saved);

  if (size > 1) {
    while (entry.done < items.length) {
      ctx.checkAbort();
      const chunk = items.slice(entry.done, entry.done + size);
      const pending = chunk.filter((item) => !saved.has(item.uri));
      if (pending.length) {
        try {
          await dest.put('me/library', { query: { uris: pending.map((item) => item.uri).join(',') } });
        } catch (error) {
          if (isFatal(error)) throw error;
          // Isolate a rejected item using the ordinary per-song path below.
          break;
        }
      }
      for (const item of chunk) {
        if (saved.has(item.uri)) reportSkipped(ctx, step.id, sr, item);
        else {
          sr.added++;
          ctx.emit({ type: 'item-added', stepId: step.id, count: 1, name: itemLabel(item) });
        }
      }
      entry.done += chunk.length;
      stepProgress(ctx, step.id, itemLabel(chunk[chunk.length - 1]));
    }
  }

  // One by one, oldest first: each save lands on top, so the order is kept.
  while (entry.done < items.length) {
    const item = items[entry.done];
    if (saved.has(item.uri)) {
      reportSkipped(ctx, step.id, sr, item);
    } else {
      ctx.checkAbort();
      try {
        await dest.put('me/library', { query: { uris: item.uri } });
        sr.added++;
        ctx.emit({ type: 'item-added', stepId: step.id, count: 1, name: itemLabel(item) });
      } catch (e) {
        if (isFatal(e)) throw e;
        reportFailure(ctx, step.id, sr, failure(item, e));
      }
    }
    entry.done++;
    stepProgress(ctx, step.id, itemLabel(item));
  }
}

/** Liked songs with their original dates, 50 per request. Switches the step to 'single' if refused. */
async function saveDated(ctx: Ctx, step: LibraryStep, sr: StepReport, saved: Set<string>) {
  const { dest } = ctx.args;
  const entry = ctx.progress[step.id];
  const items = step.items;

  while (entry.done < items.length) {
    // Leading items already on the destination are skipped right away.
    while (entry.done < items.length && saved.has(items[entry.done].uri)) {
      const item = items[entry.done];
      reportSkipped(ctx, step.id, sr, item);
      entry.done++;
      stepProgress(ctx, step.id, itemLabel(item));
    }
    if (entry.done >= items.length) break;

    const batch: LibraryItem[] = [];
    const inBetween: LibraryItem[] = [];
    let end = entry.done;
    while (end < items.length && batch.length < DATED_BATCH) {
      const item = items[end++];
      (saved.has(item.uri) ? inBetween : batch).push(item);
    }

    ctx.checkAbort();
    try {
      await dest.put('me/tracks', {
        body: { timestamped_ids: batch.map((t) => ({ id: t.id, added_at: t.addedAt })) },
      });
      sr.added += batch.length;
      for (const t of batch) ctx.emit({ type: 'item-added', stepId: step.id, count: 1, name: itemLabel(t) });
    } catch (e) {
      if (e instanceof SpotifyApiError && DATED_UNSUPPORTED.has(e.status)) {
        entry.mode = 'single';
        ctx.persist();
        ctx.emit({ type: 'notice', stepId: step.id, code: 'dated-unavailable' });
        return;
      }
      if (isFatal(e)) throw e;
      const message = messageOf(e);
      for (const item of batch) reportFailure(ctx, step.id, sr, failure(item, message));
    }
    for (const item of inBetween) reportSkipped(ctx, step.id, sr, item);
    entry.done = end;
    stepProgress(ctx, step.id, itemLabel(items[end - 1]));
  }
}

async function runPlaylistCopy(ctx: Ctx, step: PlaylistCopyStep, sr: StepReport) {
  const { source, dest } = ctx.args;
  const entry = ctx.progress[step.id];
  const pl = step.playlist;
  const fresh = entry.done === 0 && !entry.destPlaylistId;

  startStep(ctx, step, entry.status === 'pending' ? step.total : entry.total);

  const stats = newReadStats();
  const uris = await fetchPlaylistUris(source, pl.id, stats);
  if (fresh && !entry.localCounted) {
    sr.skippedLocal = stats.skippedLocal;
    for (const local of stats.localItems) {
      ctx.emit({ type: 'item-skipped', stepId: step.id, uri: local.uri, name: local.name, reason: 'local' });
    }
    entry.localCounted = true;
  }
  entry.total = uris.length;
  if (entry.destPlaylistId) {
    // The copy only holds what this tool added, so its size is the true position,
    // even when the last saved progress is behind (closed tab, lost answer).
    const have = await destCount(dest, entry.destPlaylistId);
    if (have !== null) entry.done = have + (entry.refused ?? 0);
  }
  if (entry.done > uris.length) entry.done = uris.length;
  stepProgress(ctx, step.id);

  if (!entry.destPlaylistId) {
    ctx.checkAbort();
    const body: { name: string; public: boolean; description?: string } = { name: pl.name, public: pl.public };
    if (pl.description) body.description = pl.description;
    const created = await dest.post<{ id: string }>('me/playlists', { body });
    entry.destPlaylistId = created.id;
    ctx.persist();
  }
  const destId = entry.destPlaylistId;

  const add = (chunk: string[]) =>
    dest.post(`playlists/${encodeURIComponent(destId)}/items`, { body: { uris: chunk } });

  const size = batchSizes(ctx.args.plan.batches).playlist;
  while (entry.done < uris.length) {
    const chunk = uris.slice(entry.done, entry.done + size);
    ctx.checkAbort();
    try {
      await add(chunk);
      sr.added += chunk.length;
      ctx.emit({ type: 'item-added', stepId: step.id, count: chunk.length });
      entry.done += chunk.length;
    } catch (e) {
      if (isFatal(e)) throw e;
      // Spotify may have applied the chunk before failing: look before adding again.
      const have = await destCount(dest, destId);
      const before = entry.done - (entry.refused ?? 0); // tracks in the copy before this chunk
      if (have !== null && have > before) {
        const landed = Math.min(have - before, chunk.length);
        sr.added += landed;
        ctx.emit({ type: 'item-added', stepId: step.id, count: landed });
        entry.done += landed;
      } else {
        // Nothing landed: add one by one so a single refused track does not sink the others.
        for (const uri of chunk) {
          ctx.checkAbort();
          try {
            await add([uri]);
            sr.added++;
            ctx.emit({ type: 'item-added', stepId: step.id, count: 1 });
          } catch (err) {
            if (isFatal(err)) throw err;
            // The answer may be lost while the track landed: count it only if it is not there.
            const now = await destCount(dest, destId);
            if (now !== null && now > entry.done - (entry.refused ?? 0)) {
              sr.added++;
              ctx.emit({ type: 'item-added', stepId: step.id, count: 1 });
            } else {
              reportFailure(ctx, step.id, sr, failure(undefined, err, uri));
              entry.refused = (entry.refused ?? 0) + 1;
            }
          }
          entry.done++;
          stepProgress(ctx, step.id);
        }
      }
    }
    stepProgress(ctx, step.id);
  }
}

/** Number of tracks in a playlist the destination owns, or null when it cannot be read. */
async function destCount(dest: SpotifyClient, playlistId: string): Promise<number | null> {
  try {
    const res = await dest.get<{ total?: number }>(`playlists/${encodeURIComponent(playlistId)}/items`, {
      limit: 1,
      fields: 'total',
    });
    return typeof res?.total === 'number' ? res.total : null;
  } catch (e) {
    if (isFatal(e)) throw e;
    return null;
  }
}
