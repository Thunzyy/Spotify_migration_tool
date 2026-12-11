import { describe, expect, it } from 'vitest';
import { mergeReports, overallProgress } from './transfer-view';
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
