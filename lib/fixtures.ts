// Development only: fixed screen states for screenshots, loaded with ?fixture=<name> on web.
import type { Activity, SavedTransfer, State } from '@/lib/app-state';
import { buildPlan } from '@/lib/transfer/plan';
import type { LibraryItem, PlaylistSummary, Profile } from '@/lib/transfer/types';
import { Platform } from 'react-native';

/** A flat two-tone tile standing in for a Spotify image. */
const tile = (a: string, b: string) =>
  // Raw markup: react-native-web encodes inline SVG itself.
  'data:image/svg+xml;utf8,' +
  (`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${a}"/><circle cx="46" cy="46" r="30" fill="${b}"/></svg>`);

// Spotify no longer returns the email: the ID tells the accounts apart.
const source: Profile = { id: '31k7xq2mfa5oz3nbpcg6tw4qy', displayName: 'Lucas', imageUrl: tile('#1f6f4a', '#2fbf71') };
const DEST_COUNTS = { liked: 0, playlists: 0, albums: 0, artists: 0 };
const SOURCE_COUNTS = { liked: 2850, playlists: 7, albums: 132, artists: 76 };
const dest: Profile = { id: '31dv4h7wqk2pm9zr0tlaq8vbx', displayName: 'Lucas' };

function items(prefix: string, n: number, names: string[]): LibraryItem[] {
  return Array.from({ length: n }, (_, i) => ({
    uri: `spotify:${prefix}:${prefix}${i}`,
    id: `${prefix}${i}`,
    name: names[i % names.length]!,
    addedAt: new Date(Date.UTC(2024, 0, 1) - i * 3_600_000).toISOString(),
  }));
}

const COVERS = [
  ['#7a2e1f', '#e0703a'],
  ['#1d3b6b', '#4f8ad9'],
  ['#4a4a1a', '#c9b23a'],
  ['#2b2b2b', '#8a8a8a'],
  ['#5a1f3d', '#d0558a'],
  ['#14524f', '#3fbfb2'],
  ['#3d2a14', '#c88a3a'],
];
let coverIndex = 0;
const playlist = (id: string, name: string, trackCount: number, ownerId = source.id): PlaylistSummary => ({
  imageUrl: tile(...(COVERS[coverIndex++ % COVERS.length] as [string, string])),
  id,
  uri: `spotify:playlist:${id}`,
  name,
  description: '',
  public: false,
  collaborative: false,
  ownerId,
  trackCount,
});

const library = {
  liked: items('track', 2847, ['Midnight City', 'Teardrop', 'Nightcall', 'Breathe', 'Intro']),
  likedLocal: [{ uri: 'spotify:local:a' }, { uri: 'spotify:local:b' }, { uri: 'spotify:local:c' }],
  playlists: [
    playlist('p1', 'Road trip 2024', 184),
    playlist('p2', 'Focus', 92),
    playlist('p3', 'Discover Weekly', 30, 'spotify'),
    playlist('p4', 'Sunday morning', 57),
    playlist('p5', 'Running 170 bpm', 143),
    playlist('p6', 'Lofi Beats', 450, 'spotify'),
    playlist('p7', 'Soirée appart', 211),
  ],
  albums: items('album', 132, ['Random Access Memories', 'In Rainbows']),
  shows: items('show', 9, ['Le Code a changé']),
  episodes: items('episode', 14, ['Episode']),
  artists: items('artist', 76, ['Justice', 'Air']),
  failed: [],
};

const ready = {
  ready: true,
  onboarded: true,
  clientId: '0f3a9c1e7b2d4c6a8e5f1b3d7a9c2e40',
  accounts: {
    source: { status: 'ready' as const, profile: source, counts: SOURCE_COUNTS },
    dest: { status: 'ready' as const, profile: dest, counts: DEST_COUNTS },
  },
  library,
};

function transfer(stage: 'running' | 'report'): SavedTransfer {
  const plan = buildPlan(
    { profile: source, ...library },
    { categories: ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'], playlistIds: library.playlists.map((p) => p.id) }
  );
  const progress: SavedTransfer['progress'] = {};
  plan.steps.forEach((s, i) => {
    if (stage === 'report' || i === 0)
      progress[s.id] = { done: s.total, total: s.total, status: 'done', ...(s.kind === 'liked' ? { failed: 2 } : {}) };
    else if (i === 1) progress[s.id] = { done: Math.floor(s.total * 0.6), total: s.total, status: 'running' };
  });
  const saved: SavedTransfer = {
    plan,
    progress,
    sourceId: source.id,
    destId: dest.id,
    sourceProfile: { name: source.displayName, id: source.id, imageUrl: source.imageUrl },
    destProfile: { name: dest.displayName, id: dest.id },
  };
  if (stage === 'report') {
    saved.report = {
      startedAt: '2026-12-11T15:00:00Z',
      finishedAt: '2026-12-11T15:42:00Z',
      stopped: false,
      steps: plan.steps.map((s) => ({
        stepId: s.id,
        kind: s.kind,
        label: s.label,
        status: 'done' as const,
        added: s.kind === 'liked' ? s.total - 41 : s.kind === 'playlist-follow' ? 1 : s.total,
        alreadyThere: s.kind === 'liked' ? 39 : 0,
        skippedLocal: s.kind === 'liked' ? 3 : 0,
        failed:
          s.kind === 'liked'
            ? [
                { uri: 'spotify:track:x1', name: 'Nightcall', by: 'Kavinsky', message: 'Busy', status: 502 },
                { uri: 'spotify:track:x2', name: 'Intro', by: 'The xx', message: 'Forbidden', status: 403 },
              ]
            : [],
      })),
      totals: { added: 0, alreadyThere: 0, skippedLocal: 0, failed: 0 },
    };
    for (const st of saved.report.steps) {
      saved.report.totals.added += st.added;
      saved.report.totals.alreadyThere += st.alreadyThere;
      saved.report.totals.skippedLocal += st.skippedLocal;
      saved.report.totals.failed += st.failed.length;
    }
  }
  return saved;
}

/** A few recent activity lines, newest first, for the transfer screens. */
function activity(): Activity[] {
  const at = Date.parse('2026-12-11T15:41:20Z');
  return [
    { at, kind: 'added', stepId: 'playlist:p7', count: 100 },
    { at: at - 4_000, kind: 'added', stepId: 'playlist:p7', count: 26 },
    { at: at - 9_000, kind: 'step-done', stepId: 'liked' },
    { at: at - 10_000, kind: 'added', stepId: 'liked', name: 'Midnight City, M83' },
    { at: at - 11_000, kind: 'already', stepId: 'liked', name: 'Breathe, Télépopmusik' },
    { at: at - 12_000, kind: 'failed', stepId: 'liked', name: 'Intro, The xx' },
    { at: at - 13_000, kind: 'added', stepId: 'liked', name: 'Teardrop, Massive Attack' },
  ];
}

export function fixtureFromUrl(): Partial<State> | undefined {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return undefined;
  const name = new URLSearchParams(window.location.search).get('fixture');
  switch (name) {
    case 'setup':
      return { ready: true, clientId: null };
    case 'empty':
      return { ready: true, onboarded: true, clientId: ready.clientId };
    // The first-run guide: Dashboard first, then the destination login, then the source.
    case 'onboard-dest':
      return { ready: true, clientId: ready.clientId };
    case 'onboard-source':
      return {
        ready: true,
        clientId: ready.clientId,
        accounts: { source: { status: 'empty' }, dest: { status: 'ready', profile: dest, counts: DEST_COUNTS } },
      };
    case 'loading':
      return {
        ...ready,
        accounts: { source: { status: 'ready', profile: source, counts: SOURCE_COUNTS }, dest: { status: 'empty' } },
        library: { playlists: library.playlists, failed: [] },
      };
    case 'refused':
      return {
        ready: true,
        onboarded: true,
        clientId: ready.clientId,
        accounts: { source: { status: 'error', error: 'refused' }, dest: { status: 'ready', profile: dest } },
      };
    case 'same':
      return { ...ready, accounts: { source: ready.accounts.source, dest: { status: 'ready', profile: source, counts: SOURCE_COUNTS } } };
    case 'ready':
      return ready;
    // Spotify's quota is spent: last known accounts, nothing loaded, the time it comes back.
    case 'quota':
      return {
        ...ready,
        accounts: {
          source: { ...ready.accounts.source, error: 'quota' },
          dest: { ...ready.accounts.dest, error: 'quota' },
        },
        library: { failed: [] },
        quotaUntil: Date.now() + 6 * 3600_000,
      };
    case 'running':
      return { ...ready, transfer: transfer('running'), activity: activity(), run: { phase: 'running' } };
    case 'paused':
      return { ...ready, transfer: transfer('running'), run: { phase: 'paused' } };
    case 'report':
      return { ...ready, transfer: transfer('report'), activity: activity(), run: { phase: 'finished' } };
    default:
      return undefined;
  }
}
