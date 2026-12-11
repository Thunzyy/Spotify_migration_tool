import {
  AuthError,
  createTokenProvider,
  disconnect as clearSession,
  hasSession,
  startLogin,
  type Role,
} from '@/lib/spotify/auth';
import { createSpotifyClient, SpotifyApiError, type SpotifyClient } from '@/lib/spotify/client';
import { loadJSON, remove, saveJSON } from '@/lib/storage';
import {
  fetchFollowedArtists,
  fetchLikedTracks,
  fetchPlaylists,
  fetchProfile,
  fetchSavedAlbums,
  fetchSavedEpisodes,
  fetchSavedShows,
  isCopyable,
} from '@/lib/transfer/library';
import { buildPlan, type Category, type SourceSnapshot, type TransferPlan } from '@/lib/transfer/plan';
import { runTransfer, type Progress, type TransferReport } from '@/lib/transfer/runner';
import { newReadStats, type LibraryItem, type PlaylistSummary, type Profile, type SkippedItem } from '@/lib/transfer/types';
import { mergeReports } from '@/lib/transfer-view';
import * as React from 'react';

export type AccountError = 'refused' | 'expired' | 'network' | 'login';
export type Account = {
  status: 'empty' | 'loading' | 'ready' | 'error';
  profile?: Profile;
  error?: AccountError;
};

export type LibraryKey = 'liked' | 'playlists' | 'albums' | 'shows' | 'episodes' | 'artists';
export type Library = {
  liked?: LibraryItem[];
  likedLocal?: SkippedItem[];
  playlists?: PlaylistSummary[];
  albums?: LibraryItem[];
  shows?: LibraryItem[];
  episodes?: LibraryItem[];
  artists?: LibraryItem[];
  failed: LibraryKey[];
};

export type SavedTransfer = {
  plan: TransferPlan;
  progress: Progress;
  report?: TransferReport;
  /** Reports of earlier runs of this transfer that were paused. */
  earlier?: TransferReport[];
  sourceId: string;
  destId: string;
};

export type RunState = {
  phase: 'idle' | 'running' | 'paused' | 'finished';
  current?: string;
  /** Spotify asked to slow down: epoch ms when requests resume. */
  waitUntil?: number;
};

export type State = {
  ready: boolean;
  clientId: string | null;
  accounts: Record<Role, Account>;
  library: Library;
  categories: Category[];
  playlistIds: string[] | null;
  transfer: SavedTransfer | null;
  run: RunState;
};

type Actions = {
  setClientId: (id: string | null) => Promise<void>;
  connect: (role: Role) => Promise<void>;
  disconnect: (role: Role) => Promise<void>;
  reloadAccounts: () => Promise<void>;
  toggleCategory: (c: Category) => void;
  togglePlaylist: (id: string) => void;
  setAllPlaylists: (on: boolean) => void;
  preparePlan: () => TransferPlan | null;
  start: (plan: TransferPlan) => void;
  pause: () => void;
  resume: () => void;
  discard: () => Promise<void>;
};

export type AppContextValue = State & Actions & { selectedPlaylistIds: string[] };

const AppContext = React.createContext<AppContextValue | null>(null);

const ALL_CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];
const EMPTY_ACCOUNTS: Record<Role, Account> = { source: { status: 'empty' }, dest: { status: 'empty' } };

export function classifyError(e: unknown): AccountError {
  if (e instanceof SpotifyApiError && e.status === 403) return 'refused';
  if (e instanceof AuthError) return e.code === 'expired' ? 'expired' : 'login';
  if (e instanceof SpotifyApiError && e.status === 401) return 'expired';
  return 'network';
}

export function AppProvider({
  children,
  initial,
}: {
  children: React.ReactNode;
  /** Pre-filled state, used to render fixed screens in development. */
  initial?: Partial<State>;
}) {
  const [state, setState] = React.useState<State>(() => ({
    ready: false,
    clientId: null,
    accounts: EMPTY_ACCOUNTS,
    library: { failed: [] },
    categories: ALL_CATEGORIES,
    playlistIds: null,
    transfer: null,
    run: { phase: 'idle' },
    ...initial,
  }));
  const fixed = initial != null;
  const abortRef = React.useRef<AbortController | null>(null);

  const patch = React.useCallback((p: Partial<State> | ((s: State) => Partial<State>)) => {
    setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
  }, []);

  const clients = React.useMemo(() => {
    if (!state.clientId) return null;
    const make = (role: Role): SpotifyClient =>
      createSpotifyClient({
        getToken: createTokenProvider(state.clientId!, role),
        onRateLimit: (ms) => {
          if (ms >= 5000) setState((s) => ({ ...s, run: { ...s.run, waitUntil: Date.now() + ms } }));
        },
      });
    return { source: make('source'), dest: make('dest') };
  }, [state.clientId]);

  const loadLibrary = React.useCallback(
    (client: SpotifyClient) => {
      patch({ library: { failed: [] } });
      const loaders: [LibraryKey, () => Promise<unknown>][] = [
        ['liked', async () => {
          const stats = newReadStats();
          const items = await fetchLikedTracks(client, stats);
          patch((s) => ({ library: { ...s.library, likedLocal: stats.localItems } }));
          return items;
        }],
        ['playlists', () => fetchPlaylists(client)],
        ['albums', () => fetchSavedAlbums(client)],
        ['shows', () => fetchSavedShows(client)],
        ['episodes', () => fetchSavedEpisodes(client)],
        ['artists', () => fetchFollowedArtists(client)],
      ];
      for (const [key, load] of loaders) {
        load().then(
          (items) => patch((s) => ({ library: { ...s.library, [key]: items } })),
          () => patch((s) => ({ library: { ...s.library, failed: [...s.library.failed, key] } }))
        );
      }
    },
    [patch]
  );

  const loadAccount = React.useCallback(
    async (role: Role) => {
      if (!clients || !(await hasSession(role))) {
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'empty' } } }));
        return;
      }
      patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'loading' } } }));
      try {
        const profile = await fetchProfile(clients[role]);
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'ready', profile } } }));
        if (role === 'source') loadLibrary(clients.source);
      } catch (e) {
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'error', error: classifyError(e) } } }));
      }
    },
    [clients, loadLibrary, patch]
  );

  const reloadAccounts = React.useCallback(async () => {
    await Promise.all([loadAccount('source'), loadAccount('dest')]);
  }, [loadAccount]);

  // Boot: Client ID, saved transfer, sessions.
  React.useEffect(() => {
    if (fixed) {
      patch({ ready: true });
      return;
    }
    (async () => {
      const [clientId, transfer] = await Promise.all([
        loadJSON<string>('clientId'),
        loadJSON<SavedTransfer>('transfer'),
      ]);
      patch({
        clientId: clientId ?? process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID ?? null,
        transfer,
        run: { phase: transfer && !transfer.report ? 'paused' : transfer?.report ? 'finished' : 'idle' },
        ready: true,
      });
    })();
  }, [fixed, patch]);

  React.useEffect(() => {
    if (!fixed && state.ready && clients) reloadAccounts();
  }, [fixed, state.ready, clients, reloadAccounts]);

  const persistTransfer = React.useCallback(
    (next: SavedTransfer | null) => {
      patch({ transfer: next });
      if (fixed) return;
      if (next) saveJSON('transfer', next);
      else remove('transfer');
    },
    [fixed, patch]
  );

  const execute = React.useCallback(
    async (saved: SavedTransfer) => {
      if (!clients) return;
      const controller = new AbortController();
      abortRef.current = controller;
      let latest = saved;
      let saveTimer: ReturnType<typeof setTimeout> | null = null;
      let lastRender = 0;
      // One write per item would mean thousands of writes: batch them.
      const flush = () => {
        if (saveTimer) clearTimeout(saveTimer);
        saveTimer = null;
        persistTransfer(latest);
      };
      patch({ run: { phase: 'running' } });
      try {
        const report = await runTransfer({
          plan: saved.plan,
          source: clients.source,
          dest: clients.dest,
          progress: saved.progress,
          signal: controller.signal,
          onProgress: (progress) => {
            latest = { ...latest, progress };
            saveTimer ??= setTimeout(flush, 1000);
          },
          onEvent: (e) => {
            if (e.type !== 'step-progress') return;
            const now = Date.now();
            if (now - lastRender < 200 && e.done < e.total) return;
            lastRender = now;
            patch((s) => ({
              transfer: latest,
              run: { phase: 'running', current: e.current ?? s.run.current },
            }));
          },
        });
        if (report.stopped || controller.signal.aborted) {
          latest = { ...latest, earlier: [...(latest.earlier ?? []), report] };
          flush();
          patch({ run: { phase: 'paused' } });
        } else {
          latest = { ...latest, report: mergeReports([...(latest.earlier ?? []), report]) };
          flush();
          patch({ run: { phase: 'finished' } });
        }
      } catch {
        flush();
        patch({ run: { phase: 'paused' } });
      } finally {
        abortRef.current = null;
      }
    },
    [clients, patch, persistTransfer]
  );

  const selectedPlaylistIds = React.useMemo(
    () => state.playlistIds ?? (state.library.playlists ?? []).map((p) => p.id),
    [state.playlistIds, state.library.playlists]
  );

  const actions: Actions = {
    setClientId: async (id) => {
      if (id) await saveJSON('clientId', id);
      else await remove('clientId');
      patch({ clientId: id, accounts: EMPTY_ACCOUNTS, library: { failed: [] } });
    },
    connect: async (role) => {
      if (!state.clientId) return;
      try {
        const done = await startLogin(state.clientId, role);
        if (done) await loadAccount(role);
      } catch (e) {
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'error', error: classifyError(e) } } }));
      }
    },
    disconnect: async (role) => {
      await clearSession(role);
      patch((s) => ({
        accounts: { ...s.accounts, [role]: { status: 'empty' } },
        ...(role === 'source' ? { library: { failed: [] }, playlistIds: null } : {}),
      }));
    },
    reloadAccounts,
    toggleCategory: (c) =>
      patch((s) => ({
        categories: s.categories.includes(c) ? s.categories.filter((x) => x !== c) : [...s.categories, c],
      })),
    togglePlaylist: (id) =>
      patch((s) => {
        const current = s.playlistIds ?? (s.library.playlists ?? []).map((p) => p.id);
        return { playlistIds: current.includes(id) ? current.filter((x) => x !== id) : [...current, id] };
      }),
    setAllPlaylists: (on) =>
      patch((s) => ({ playlistIds: on ? (s.library.playlists ?? []).map((p) => p.id) : [] })),
    preparePlan: () => {
      const { library, accounts } = state;
      const profile = accounts.source.profile;
      if (!profile) return null;
      const snapshot: SourceSnapshot = {
        profile,
        liked: library.liked ?? [],
        likedLocal: library.likedLocal ?? [],
        playlists: library.playlists ?? [],
        albums: library.albums ?? [],
        shows: library.shows ?? [],
        episodes: library.episodes ?? [],
        artists: library.artists ?? [],
      };
      return buildPlan(snapshot, {
        categories: state.categories,
        playlistIds: state.categories.includes('playlists') ? selectedPlaylistIds : [],
      });
    },
    start: (plan) => {
      const saved: SavedTransfer = {
        plan,
        progress: {},
        sourceId: state.accounts.source.profile?.id ?? '',
        destId: state.accounts.dest.profile?.id ?? '',
      };
      persistTransfer(saved);
      if (!fixed) execute(saved);
    },
    pause: () => {
      abortRef.current?.abort();
      patch({ run: { phase: 'paused' } });
    },
    resume: () => {
      if (state.transfer && !fixed) execute(state.transfer);
    },
    discard: async () => {
      abortRef.current?.abort();
      persistTransfer(null);
      patch({ run: { phase: 'idle' } });
    },
  };

  return (
    <AppContext.Provider value={{ ...state, ...actions, selectedPlaylistIds }}>{children}</AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = React.useContext(AppContext);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}

export { isCopyable };
