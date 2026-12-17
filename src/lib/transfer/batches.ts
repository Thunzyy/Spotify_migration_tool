import type { TransferPlan } from './plan';
import type { Progress } from './runner';

export const LIBRARY_LIMIT = 40;
export const PLAYLIST_ADD_BATCH = 100;
export const CONTAINS_BATCH = 40;

export type BatchOptions = {
  mode: 'ordered' | 'maximum' | 'custom';
  library: number;
  playlist: number;
};

export const defaultBatches: BatchOptions = { mode: 'ordered', library: 10, playlist: 50 };

export function validBatches(value: BatchOptions | null | undefined): value is BatchOptions {
  return (
    !!value &&
    ['ordered', 'maximum', 'custom'].includes(value.mode) &&
    Number.isInteger(value.library) &&
    value.library >= 1 &&
    value.library <= LIBRARY_LIMIT &&
    Number.isInteger(value.playlist) &&
    value.playlist >= 1 &&
    value.playlist <= PLAYLIST_ADD_BATCH
  );
}

export function batchSizes(value?: BatchOptions) {
  if (validBatches(value) && value.mode === 'custom') return value;
  return { library: value?.mode === 'maximum' ? LIBRARY_LIMIT : 1, playlist: PLAYLIST_ADD_BATCH };
}

export function batchesFor(plan: TransferPlan): BatchOptions {
  if (validBatches(plan.batches)) return plan.batches;
  return plan.batchLikes ? { ...defaultBatches, mode: 'maximum' } : defaultBatches;
}

// Count per step: two half-full playlists cannot share one request.
export function estimateRequests(
  plan: TransferPlan,
  options: BatchOptions,
  progress: Progress = {}
) {
  const sizes = batchSizes(options);
  let writes = 0,
    checks = 0,
    ordered = 0;
  for (const step of plan.steps) {
    const entry = progress[step.id];
    if (entry?.status === 'done') continue;
    const left = Math.max(0, (entry?.total ?? step.total) - (entry?.done ?? 0));
    if (step.kind === 'playlist-copy') {
      const create = entry?.destPlaylistId ? 0 : 1;
      writes += create + Math.ceil(left / sizes.playlist);
      ordered += create + Math.ceil(left / PLAYLIST_ADD_BATCH);
    } else {
      checks += Math.ceil(left / CONTAINS_BATCH);
      writes += Math.ceil(left / sizes.library);
      ordered += left;
    }
  }
  return { writes, checks, ordered };
}
