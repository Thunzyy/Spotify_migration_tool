import { describe, expect, it, vi } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createJobHandler, startJob } from './background';
import { buildPlan } from '../lib/transfer/plan';
import type { JobInput } from '../lib/transfer/job';

function input(): JobInput {
  const liked = Array.from({ length: 608 }, (_, n) => ({
    name: String(n),
    id: String(n),
    uri: 'spotify:track:' + n,
  })).reverse();
  const plan = buildPlan(
    { profile: { id: 'a', displayName: 'A' }, liked },
    { categories: ['liked'], playlistIds: [] }
  );
  const session = { accessToken: 'fixture', expiresAt: Date.now() + 3600000 };
  return {
    saved: {
      plan: { ...plan, batchLikes: true },
      sourceId: 'a',
      destId: 'b',
      progress: { liked: { status: 'running', total: 608, done: 527, mode: 'single' } },
    },
    clientId: 'fixture',
    source: session,
    dest: session,
    notBefore: 0,
  };
}

function mockSpotify() {
  const writes: string[][] = [];
  let profiles = 0;
  let quota = false;
  const upstream = vi.fn(async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const target = new URL(String(url));
    if (target.pathname === '/v1/me') return Response.json({ id: profiles++ ? 'b' : 'a' });
    if (target.pathname.endsWith('/contains')) return Response.json([]);
    if (init?.method !== 'PUT') throw new Error('unexpected request');
    if (quota) {
      quota = false;
      return Response.json(
        { error: { reason: 'QUOTA_EXCEEDED' } },
        { status: 429, headers: { 'Retry-After': '1' } }
      );
    }
    writes.push(target.searchParams.get('uris')!.split(','));
    return Response.json({});
  });
  return {
    upstream,
    writes,
    limit: () => {
      quota = true;
    },
  };
}

describe('launcher jobs', () => {
  it('restores a scheduled job without polling and uses the latest checkpoint', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'transfer-'));
    const file = join(dir, 'progress.json');
    const { upstream, writes } = mockSpotify();
    const args = input();
    const clear = vi.fn();
    const id = 'scheduled';
    const quotaUntil = Date.now() + 500;
    try {
      writeFileSync(file, JSON.stringify({
        id, quotaUntil, progress: { liked: { ...args.saved.progress.liked, done: 530 } },
      }));
      createJobHandler(upstream, file, { load: () => ({ id, input: args }), save: vi.fn(), clear });
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(upstream).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(clear).toHaveBeenCalledOnce(), { timeout: 3000 });
      expect(Date.now()).toBeGreaterThanOrEqual(quotaUntil);
      expect(writes.flat()).toHaveLength(78);
      expect(writes[0][0]).toBe('spotify:track:530');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('resumes at the saved offset and batches only the remaining likes', async () => {
    const { upstream, writes } = mockSpotify();
    const job = startJob(input(), upstream);
    await job.done;
    expect(writes.map((items) => items.length)).toEqual([40, 40, 1]);
    expect(writes.flat()[0]).toBe('spotify:track:527');
    expect(job.status.report?.totals.added).toBe(81);
    expect(job.status.progress.liked.done).toBe(608);
    expect(JSON.stringify(job.status)).not.toContain('fixture');
  });

  it('allows cancelling a scheduled resume without a single API call', async () => {
    const { upstream } = mockSpotify();
    const job = startJob({ ...input(), notBefore: Date.now() + 60000 }, upstream);
    job.pause();
    await job.done;
    expect(upstream).not.toHaveBeenCalled();
    expect(job.status.run.phase).toBe('paused');
    expect(job.status.progress.liked.done).toBe(527);
  });

  it('stops before writing if the destination account changed', async () => {
    const { upstream, writes } = mockSpotify();
    const args = input();
    args.saved.destId = 'changed';
    const job = startJob(args, upstream);
    await job.done;
    expect(writes).toEqual([]);
    expect(job.status.run.error).toBe('accounts');
  });

  it('resumes after the quota deadline even without a browser polling', async () => {
    const { upstream, writes, limit } = mockSpotify();
    limit();
    const job = startJob(input(), upstream);
    await vi.waitFor(() => expect(job.status.quotaUntil).toBeGreaterThan(Date.now()));
    expect(writes).toEqual([]);
    const until = job.status.quotaUntil;
    await job.done;
    expect(Date.now()).toBeGreaterThanOrEqual(until);
    expect(job.status.report?.totals.added).toBe(81);
    expect(writes.flat()).toHaveLength(81);
  });
});
