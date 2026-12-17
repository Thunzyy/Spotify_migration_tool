import { describe, expect, it } from 'vitest';
import { destinationCounts, mergeReports, overallProgress, prepareRetry, retryableCount } from './transfer-view';
import type { TransferReport } from './transfer/runner';

const step = (added: number, failed = 0) => ({
  stepId: 'liked',
  kind: 'liked' as const,
  label: {},
  status: 'done' as const,
  added,
  alreadyThere: 1,
  skippedLocal: 0,
  failed: Array.from({ length: failed }, () => ({ message: 'x' })),
});
const report = (added: number, failed: number, stopped: boolean): TransferReport => ({
  startedAt: `start-${added}`,
  finishedAt: `end-${added}`,
  stopped,
  steps: [step(added, failed)],
  totals: { added, alreadyThere: 1, skippedLocal: 0, failed },
});

describe('mergeReports', () => {
  it('adds up the runs of a paused then resumed transfer', () => {
    const merged = mergeReports([report(10, 1, true), report(5, 2, false)]);
    expect(merged.totals).toEqual({ added: 15, alreadyThere: 2, skippedLocal: 0, failed: 3 });
    expect(merged.startedAt).toBe('start-10');
    expect(merged.finishedAt).toBe('end-5');
    expect(merged.stopped).toBe(false);
  });
});

describe('overallProgress', () => {
  it('counts done steps fully and running steps by their progress', () => {
    const plan = {
      version: 1 as const,
      createdAt: '',
      sourceUserId: 'u',
      steps: [
        { id: 'liked', kind: 'liked' as const, label: {}, total: 10, items: [] },
        { id: 'albums', kind: 'albums' as const, label: {}, total: 4, items: [] },
      ],
    };
    const p = overallProgress({
      plan,
      progress: { liked: { done: 10, total: 10, status: 'done' }, albums: { done: 1, total: 4, status: 'running' } },
      sourceId: 'a',
      destId: 'b',
    });
    expect(p).toEqual({ done: 11, total: 14 });
  });
});

describe('prepareRetry', () => {
  const plan = {
    version: 1 as const,
    createdAt: '',
    sourceUserId: 'u',
    steps: [
      {
        id: 'liked',
        kind: 'liked' as const,
        label: {},
        total: 3,
        items: ['a', 'b', 'c'].map((id) => ({ uri: `spotify:track:${id}`, id, name: id })),
      },
      { id: 'playlist:p', kind: 'playlist-copy' as const, label: { name: 'P' }, total: 5, playlist: {} as never },
      { id: 'albums', kind: 'albums' as const, label: {}, total: 1, items: [{ uri: 'spotify:album:x', id: 'x', name: 'x' }] },
    ],
  };
  const finished: TransferReport = {
    startedAt: 's',
    finishedAt: 'f',
    stopped: false,
    steps: [
      { stepId: 'liked', kind: 'liked', label: {}, status: 'done', added: 2, alreadyThere: 0, skippedLocal: 0, failed: [{ uri: 'spotify:track:b', name: 'b', message: 'no' }] },
      { stepId: 'playlist:p', kind: 'playlist-copy', label: { name: 'P' }, status: 'failed', added: 2, alreadyThere: 0, skippedLocal: 0, failed: [{ message: 'Server error' }] },
      { stepId: 'albums', kind: 'albums', label: {}, status: 'done', added: 1, alreadyThere: 0, skippedLocal: 0, failed: [] },
    ],
    totals: { added: 5, alreadyThere: 0, skippedLocal: 0, failed: 2 },
  };
  const saved = {
    plan,
    sourceId: 'a',
    destId: 'b',
    report: finished,
    progress: {
      liked: { done: 3, total: 3, status: 'done' as const },
      'playlist:p': { done: 2, total: 5, status: 'failed' as const, destPlaylistId: 'd1' },
      albums: { done: 1, total: 1, status: 'done' as const },
    },
  };

  it('counts what a retry can redo', () => {
    expect(retryableCount(finished)).toBe(2);
  });

  it('retries only the refused items and the stopped step, keeping the playlist copy', () => {
    const next = prepareRetry(saved)!;
    expect(next.report).toBeUndefined();
    const liked = next.plan.steps.find((s) => s.id === 'liked')!;
    expect(liked.total).toBe(1);
    expect((liked as { items: { uri: string }[] }).items.map((i) => i.uri)).toEqual(['spotify:track:b']);
    // Local files were reported by the first run: the retry must not count them again.
    expect(next.progress.liked).toEqual({ done: 0, total: 1, status: 'pending', localCounted: true, beforeRetry: 2 });
    expect(next.progress['playlist:p']).toEqual({ done: 2, total: 5, status: 'pending', destPlaylistId: 'd1' });
    expect(next.progress.albums.status).toBe('done');
    // The finished run becomes history without the failures being retried.
    expect(next.earlier).toHaveLength(1);
    expect(next.earlier![0].totals).toEqual({ added: 5, alreadyThere: 0, skippedLocal: 0, failed: 0 });
  });

  it('updates legacy cards during a quota wait without adding the cached 527 twice', () => {
    const earlier = [527, 651, 744].map(n => report(n, 0, true));
    const transfer = { ...saved, report: undefined, earlier,
      progress: { liked: { done: 1922, total: 3356, status: 'running' as const } } };
    const cached = { liked: 527, playlists: 0, artists: 31 };
    expect(destinationCounts(transfer, cached)).toEqual({ ...cached, liked: 1922 });
    transfer.progress.liked.done += 40;
    expect(destinationCounts(transfer, cached)?.liked).toBe(1962);
    expect(cached.liked).toBe(527);
  });

  it('adds only new saves, counts a created playlist once and stays stable across polls', () => {
    const destCounts = { liked: 100, playlists: 7, albums: 4, artists: 31 };
    const transfer = { ...saved, report: undefined, destCounts,
      progress: { ...saved.progress, liked: { ...saved.progress.liked, done: 50, failed: 2, alreadyThere: 8 } } };
    const counts = destinationCounts(transfer, destCounts);
    expect(counts).toEqual({ liked: 140, playlists: 8, albums: 5, artists: 31 });
    expect(destinationCounts(transfer, counts)).toEqual(counts);
    const retry = prepareRetry({ ...saved, destCounts })!;
    retry.progress.liked.done = 1;
    expect(destinationCounts(retry)?.liked).toBe(103);
  });

  it('keeps failed playlist tracks as failures, since they cannot be put back in place', () => {
    const withTrackFailure: TransferReport = {
      ...finished,
      steps: [{ ...finished.steps[1], status: 'done', failed: [{ uri: 'spotify:track:z', message: 'no' }] }],
    };
    expect(retryableCount(withTrackFailure)).toBe(0);
    expect(prepareRetry({ ...saved, report: withTrackFailure })).toBeNull();
  });

  it('does not offer to retry items Spotify cannot find or does not offer to the account', () => {
    const report = {
      totals: { added: 0, alreadyThere: 0, skippedLocal: 0, failed: 3 },
      steps: [
        {
          stepId: 'albums',
          kind: 'albums',
          added: 0,
          alreadyThere: 0,
          skippedLocal: 0,
          failed: [
            { uri: 'spotify:album:a', message: 'gone', status: 404 },
            { uri: 'spotify:album:b', message: 'region', status: 403 },
            { uri: 'spotify:album:c', message: 'busy', status: 400 },
          ],
          status: 'done',
        },
      ],
    } as unknown as Parameters<typeof retryableCount>[0];
    expect(retryableCount(report)).toBe(1);
  });
});
