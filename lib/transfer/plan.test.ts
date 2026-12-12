import { describe, expect, it } from 'vitest';
import { buildPlan, previewPlan, type SourceSnapshot } from './plan';
import type { LibraryItem, PlaylistSummary } from './types';

const item = (kind: string, id: string, addedAt?: string): LibraryItem => ({
  uri: `spotify:${kind}:${id}`,
  id,
  name: id.toUpperCase(),
  ...(addedAt ? { addedAt } : {}),
});

const pl = (id: string, ownerId = 'me', extra: Partial<PlaylistSummary> = {}): PlaylistSummary => ({
  id,
  uri: `spotify:playlist:${id}`,
  name: id,
  description: '',
  public: false,
  collaborative: false,
  ownerId,
  ...extra,
});

const SNAPSHOT: SourceSnapshot = {
  profile: { id: 'me', displayName: 'Me' },
  liked: [item('track', 'c', '2024-03'), item('track', 'b', '2024-02'), item('track', 'a', '2024-01')],
  likedLocal: [{ uri: 'spotify:local:x', name: 'Demo' }],
  // Library order: most recent first.
  playlists: [pl('p_new', 'me', { trackCount: 5 }), pl('p_followed', 'other'), pl('p_collab', 'other', { collaborative: true }), pl('p_old')],
  albums: [item('album', 'al2', '2024-02'), item('album', 'al1', '2024-01')],
  shows: [item('show', 's1', '2024-01')],
  episodes: [item('episode', 'e2', '2024-02'), item('episode', 'e1', '2024-01')],
  artists: [item('artist', 'ar1'), item('artist', 'ar2')],
};

const ALL = { categories: ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'] as const };

describe('buildPlan', () => {
  it('orders steps and items oldest first', () => {
    const plan = buildPlan(
      SNAPSHOT,
      { categories: [...ALL.categories], playlistIds: ['p_new', 'p_followed', 'p_collab', 'p_old'] },
      new Date('2026-01-01T00:00:00Z'),
    );
    expect(plan.createdAt).toBe('2026-01-01T00:00:00.000Z');
    expect(plan.sourceUserId).toBe('me');
    expect(plan.steps.map((s) => [s.id, s.kind, s.total])).toEqual([
      ['liked', 'liked', 3],
      ['playlist:p_old', 'playlist-copy', 0],
      ['playlist:p_collab', 'playlist-copy', 0],
      ['playlist:p_followed', 'playlist-follow', 1],
      ['playlist:p_new', 'playlist-copy', 5],
      ['albums', 'albums', 2],
      ['shows', 'shows', 1],
      ['episodes', 'episodes', 2],
      ['artists', 'artists', 2],
    ]);
    const liked = plan.steps[0];
    expect(liked.kind === 'liked' && liked.items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
    const albums = plan.steps[5];
    expect(albums.kind === 'albums' && albums.items.map((i) => i.id)).toEqual(['al1', 'al2']);
    const follow = plan.steps[3];
    expect(follow.kind === 'playlist-follow' && follow.items).toEqual([
      { uri: 'spotify:playlist:p_followed', id: 'p_followed', name: 'p_followed' },
    ]);
    expect(plan.steps[1].label).toEqual({ name: 'p_old', playlistId: 'p_old' });
    // Plain JSON, safe to persist.
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan);
  });

  it('only includes selected categories and playlists', () => {
    const plan = buildPlan(SNAPSHOT, { categories: ['playlists', 'shows'], playlistIds: ['p_new'] });
    expect(plan.steps.map((s) => s.id)).toEqual(['playlist:p_new', 'shows']);
  });

  it('does not mutate the snapshot', () => {
    const copy = JSON.parse(JSON.stringify(SNAPSHOT));
    buildPlan(SNAPSHOT, { categories: [...ALL.categories], playlistIds: ['p_new'] });
    expect(SNAPSHOT).toEqual(copy);
  });
});

describe('previewPlan', () => {
  it('counts items per category', () => {
    const plan = buildPlan(SNAPSHOT, {
      categories: [...ALL.categories],
      playlistIds: ['p_new', 'p_followed', 'p_collab', 'p_old'],
    });
    expect(previewPlan(plan)).toEqual({
      liked: { toAdd: 3, skippedLocal: 1 },
      playlists: { toCopy: 3, toFollow: 1, tracksToCopy: 5, tracksUnknown: 2 },
      albums: { toAdd: 2 },
      shows: { toAdd: 1 },
      episodes: { toAdd: 2 },
      artists: { toAdd: 2 },
      totalItems: 3 + 5 + 1 + 2 + 1 + 2 + 2,
    });
  });
});
