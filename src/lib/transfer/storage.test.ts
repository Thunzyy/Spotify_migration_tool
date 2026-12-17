import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SavedTransfer } from '../app-state';
import { loadTransfer, saveTransfer } from './storage';

const state = vi.hoisted(() => ({ value: undefined as unknown, indexed: undefined as unknown, full: false }));
vi.mock('../storage', () => ({
  loadJSON: async () => state.value ?? null,
  remove: async () => { state.value = undefined; },
  saveJSON: async (_key: string, value: SavedTransfer | { indexed: true }) => {
    if (state.full && !('indexed' in value)) throw new Error('QuotaExceededError');
    state.value = value;
  },
}));
vi.mock('idb-keyval', () => ({
  createStore: () => ({}),
  set: async (_key: string, value: unknown) => { state.indexed = value; },
  del: async () => { state.indexed = undefined; },
  get: async () => state.indexed,
}));

const saved: SavedTransfer = {
  sourceId: 'from', destId: 'to',
  plan: { version: 1, sourceUserId: 'from', createdAt: '2025-01-01', steps: [] },
  progress: { liked: { done: 527, total: 608, status: 'running' } },
};

afterEach(async () => {
  await saveTransfer(null);
  state.full = false;
  vi.unstubAllGlobals();
});

describe('restart recovery', () => {
  it('reads legacy transfers independent of the library TTL', async () => {
    state.value = saved;
    expect(await loadTransfer()).toEqual(saved);
  });

  it('falls back to a separate store for large plans and serializes progress updates', async () => {
    vi.stubGlobal('indexedDB', {});
    state.full = true;
    const updated = { ...saved, jobId: 'active' };
    await Promise.all([saveTransfer(saved), saveTransfer(updated)]);
    expect(state.value).toEqual({ indexed: true });
    expect(await loadTransfer()).toEqual(updated);
    await saveTransfer(null);
    expect(await loadTransfer()).toBeNull();
    expect(state.indexed).toBeUndefined();
  });

  it('does not silently replace an unreadable transfer with a new one', async () => {
    state.value = { indexed: true };
    await expect(loadTransfer()).rejects.toThrow('missing');
  });
});
