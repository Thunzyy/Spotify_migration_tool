import { describe, expect, it, vi } from 'vitest';
import { fresh, LIBRARY_TTL, preparationPercent } from './library-cache';
import { FakeSpotify, trackEntry } from './transfer/__fixtures__/fakeSpotify';
import { fetchLikedTracks, type LibraryPage, type PageCache } from './transfer/library';
import { newReadStats } from './transfer/types';
import { createSpotifyClient } from './spotify/client';

function memoryCache() {
  const pages = new Map<number, LibraryPage>();
  const cache: PageCache = {
    read: async (i) => pages.get(i),
    write: async (i, page) => {
      pages.set(i, structuredClone(page));
    },
    progress: vi.fn(),
    active: () => true,
  };
  return cache;
}

describe('library preparation', () => {
  it('only reads the missing page after an interruption, then uses no requests', async () => {
    const cache = memoryCache();
    const spotify = new FakeSpotify({
      'me/tracks': {
        items: [trackEntry('b', '2025'), trackEntry('local', '2024', { local: true })],
        total: 3,
        next: 'next',
      },
    });
    await expect(fetchLikedTracks(spotify, newReadStats(), cache)).rejects.toThrow();
    expect(cache.progress).toHaveBeenCalledWith({ read: 2, total: 3 });
    spotify.pages.next = { items: [trackEntry('a', '2023')], next: null };
    spotify.calls.length = 0;
    for (let i = 0; i < 2; i++) {
      const stats = newReadStats();
      const items = await fetchLikedTracks(spotify, stats, cache);
      expect(items.map((item) => item.id)).toEqual(['b', 'a']);
      expect(stats.skippedLocal).toBe(1);
      expect(cache.progress).toHaveBeenLastCalledWith({ read: 3, total: 3 });
    }
    expect(spotify.calls.map((call) => call.path)).toEqual(['next']);
  });

  it('stops the old reader on an account change', async () => {
    const spotify = new FakeSpotify();
    await expect(
      fetchLikedTracks(spotify, undefined, { ...memoryCache(), active: () => false })
    ).rejects.toThrow();
    expect(spotify.calls).toEqual([]);
  });

  it('uses item totals, skips empty categories and waits for unknown totals', () => {
    const progress = { liked: { read: 50, total: 100 }, albums: { read: 0, total: 0 } };
    expect(preparationPercent(['liked', 'albums'], { albums: [] }, progress)).toBe(50);
    expect(preparationPercent(['liked', 'artists'], {}, progress)).toBeNull();
    expect(preparationPercent(['albums'], { albums: [] }, progress)).toBe(100);
    expect(preparationPercent(['liked'], {}, { liked: { read: 10, total: 10 } })).toBe(99);
  });

  it('expires the snapshot after seven days', () => {
    expect(LIBRARY_TTL).toBe(7 * 86400000);
    expect(fresh(1, LIBRARY_TTL)).toBe(true);
    expect(fresh(1, LIBRARY_TTL + 1)).toBe(false);
    expect(fresh(2, 1)).toBe(false);
  });

  it('honors a persisted Spotify wait before sending a request', async () => {
    let now = 100;
    const client = createSpotifyClient({
      now: () => now,
      waitUntil: () => 4100,
      sleep: async (ms) => {
        now += ms;
      },
      getToken: async () => 'test',
      fetchImpl: async () => {
        expect(now).toBe(4100);
        return new Response('{}');
      },
    });
    await client.get('me');
  });
});
