import {
  AuthError,
  createTokenProvider,
  disconnect as clearSession,
  hasSession,
  startLogin,
  type Role,
} from '@/lib/spotify/auth';
import {
  API_BASE,
  createSpotifyClient,
  isQuotaExceeded,
  SpotifyApiError,
  type QuotaGate,
  type SpotifyClient,
} from '@/lib/spotify/client';
import { Platform } from 'react-native';
import { loadFileClientId, saveFileClientId } from '@/lib/settings-file';
import { loadJSON, remove, saveJSON } from '@/lib/storage';
import {
  fetchFollowedArtists,
  fetchLibraryCounts,
  type LibraryCounts,
  fetchLikedTracks,
  fetchPlaylists,
  fetchProfile,
  fetchSavedAlbums,
  fetchSavedEpisodes,
  fetchSavedShows,
  isCopyable,
} from '@/lib/transfer/library';
import { buildPlan, type Category, type SourceSnapshot, type TransferPlan } from '@/lib/transfer/plan';
import { runTransfer, type Progress, type TransferEvent, type TransferReport } from '@/lib/transfer/runner';
import { newReadStats, type LibraryItem, type PlaylistSummary, type Profile, type SkippedItem } from '@/lib/transfer/types';
import { mergeReports, prepareRetry } from '@/lib/transfer-view';
import {
  accountKey,
  afterLoadError,
  countsAreFresh,
  type Account,
  type AccountError,
  type CachedAccount,
} from '@/lib/account-cache';
import * as React from 'react';

export type { Account, AccountError } from '@/lib/account-cache';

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
  /** Who the transfer is between, kept so the screens show it even if a login later changes. */
  sourceProfile?: AccountSnapshot;
  destProfile?: AccountSnapshot;
};

export type AccountSnapshot = { name: string; id?: string; email?: string; imageUrl?: string };

/** One line of the live activity list, newest first. */
export type Activity = {
  at: number;
  kind: 'added' | 'already' | 'failed' | 'step-done';
  stepId: string;
  name?: string;
  count?: number;
};

const ACTIVITY_MAX = 200;

export const snapshotOf = (p?: Profile): AccountSnapshot | undefined =>
  p ? { name: p.displayName, id: p.id, ...(p.email ? { email: p.email } : {}), ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}) } : undefined;

function activityOf(e: TransferEvent): Activity | null {
  const at = Date.now();
  switch (e.type) {
    case 'item-added':
      return { at, kind: 'added', stepId: e.stepId, count: e.count, ...(e.name ? { name: e.name } : {}) };
    case 'item-skipped':
      return e.reason === 'already-there' ? { at, kind: 'already', stepId: e.stepId, ...(e.name ? { name: e.name } : {}) } : null;
    case 'item-failed':
      return { at, kind: 'failed', stepId: e.stepId, ...(e.name ? { name: e.name } : {}) };
    case 'step-done':
      return { at, kind: 'step-done', stepId: e.stepId };
    default:
      return null;
  }
}

export type RunError = 'accounts' | 'network' | 'expired' | 'limit';
export type RunState = {
  /** 'stopping': pause was asked, the request in flight is settling. */
  phase: 'idle' | 'running' | 'stopping' | 'paused' | 'finished';
  /** Why the run stopped on its own. */
  error?: RunError;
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
  activity: Activity[];
  run: RunState;
  /** The first-run guide is done: both accounts were connected once. */
  onboarded: boolean;
  /** Spotify's quota is spent until then (epoch ms): no call is sent before. */
  quotaUntil: number | null;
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
  /** Redo what failed in a finished transfer. */
  retry: () => void;
  discard: () => Promise<void>;
  finishOnboarding: () => void;
};

export type AppContextValue = State & Actions & { selectedPlaylistIds: string[] };

const AppContext = React.createContext<AppContextValue | null>(null);

const ALL_CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];
const KEYS: Record<LibraryKey, true> = { liked: true, playlists: true, albums: true, shows: true, episodes: true, artists: true };
const EMPTY_ACCOUNTS: Record<Role, Account> = { source: { status: 'empty' }, dest: { status: 'empty' } };

type ActiveRun = { controller: AbortController; done: Promise<void>; timer: ReturnType<typeof setTimeout> | null };

/**
 * On the web, Web API calls go through this computer's server (scripts/spotify-proxy.cjs):
 * the browser hides Spotify's Retry-After, and the relay passes it back.
 */
const relayFetch: typeof fetch | undefined =
  Platform.OS === 'web'
    ? (input, init) =>
        fetch(typeof input === 'string' && input.startsWith(API_BASE) ? '/api/spotify/v1/' + input.slice(API_BASE.length) : input, init)
    : undefined;

function haltError(status?: number): RunError {
  if (status === 401) return 'expired';
  if (status === 429) return 'limit';
  return 'network';
}

export function classifyError(e: unknown): AccountError {
  if (e instanceof SpotifyApiError && e.status === 403) return 'refused';
  if (e instanceof SpotifyApiError && e.status === 429) return isQuotaExceeded(e.body) ? 'quota' : 'limited';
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
    activity: [],
    run: { phase: 'idle' },
    onboarded: false,
    quotaUntil: null,
    ...initial,
  }));
  const fixed = initial != null;
  const runRef = React.useRef<ActiveRun | null>(null);
  /** A discarded run that may still have a request in flight. */
  const drainingRef = React.useRef<ActiveRun[]>([]);
  const startingRef = React.useRef(false);
  const transferRef = React.useRef<SavedTransfer | null>(state.transfer);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const quotaRef = React.useRef<number>(state.quotaUntil ?? 0);

  const patch = React.useCallback((p: Partial<State> | ((s: State) => Partial<State>)) => {
    setState((s) => ({ ...s, ...(typeof p === 'function' ? p(s) : p) }));
  }, []);

  const clients = React.useMemo(() => {
    if (!state.clientId) return null;
    const gate: QuotaGate = {
      until: () => quotaRef.current,
      block: (until) => {
        quotaRef.current = until;
        void saveJSON('quotaUntil', until);
        setState((s) => ({ ...s, quotaUntil: until }));
      },
    };
    const make = (role: Role): SpotifyClient =>
      createSpotifyClient({
        getToken: createTokenProvider(state.clientId!, role),
        gate,
        fetchImpl: relayFetch,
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
      // Last known account first, so a restart or a busy Spotify never shows it as logged out.
      const cached = await loadJSON<CachedAccount>(accountKey(role));
      patch((s) => ({
        accounts: {
          ...s.accounts,
          [role]: cached ? { status: 'ready', profile: cached.profile, counts: cached.counts } : { status: 'loading' },
        },
      }));
      try {
        const profile = await fetchProfile(clients[role]);
        const same = cached?.profile.id === profile.id;
        const counts = same ? cached?.counts : undefined;
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'ready', profile, counts } } }));
        void saveJSON(accountKey(role), { profile, counts, countsAt: same ? cached?.countsAt : undefined });
        if (role === 'source') loadLibrary(clients.source);
        if (!countsAreFresh(cached, profile.id)) {
          fetchLibraryCounts(clients[role]).then((fresh) => {
            void saveJSON(accountKey(role), { profile, counts: fresh, countsAt: Date.now() } satisfies CachedAccount);
            patch((s) =>
              s.accounts[role].profile?.id === profile.id
                ? { accounts: { ...s.accounts, [role]: { ...s.accounts[role], counts: fresh } } }
                : {},
            );
          });
        }
      } catch (e) {
        const error = classifyError(e);
        if (error === 'expired' || error === 'refused') void remove(accountKey(role));
        patch((s) => ({ accounts: { ...s.accounts, [role]: afterLoadError(s.accounts[role], error) } }));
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
      const [stored, fromFile, transfer, onboardedFlag, sourceSession, destSession, quotaUntil] = await Promise.all([
        loadJSON<string>('clientId'),
        loadFileClientId(),
        loadJSON<SavedTransfer>('transfer'),
        loadJSON<boolean>('onboarded'),
        hasSession('source'),
        hasSession('dest'),
        loadJSON<number>('quotaUntil'),
      ]);
      quotaRef.current = quotaUntil ?? 0;
      // The file is shared by every browser: it wins. Logins made with another Client ID no longer apply.
      let clientId = stored;
      if (fromFile && fromFile !== stored) {
        if (stored) await Promise.all([clearSession('source'), clearSession('dest')]);
        await saveJSON('clientId', fromFile);
        clientId = fromFile;
      } else if (stored && fromFile === null) {
        void saveFileClientId(stored); // saved before the file existed: share it now
      }
      transferRef.current = transfer;
      patch({
        clientId: clientId ?? process.env.EXPO_PUBLIC_SPOTIFY_CLIENT_ID ?? null,
        transfer,
        run: { phase: transfer && !transfer.report ? 'paused' : transfer?.report ? 'finished' : 'idle' },
        // Set up before the guide existed: both logins are there, nothing to guide.
        onboarded: onboardedFlag ?? (sourceSession && destSession),
        quotaUntil: quotaUntil && quotaUntil > Date.now() ? quotaUntil : null,
        ready: true,
      });
    })();
  }, [fixed, patch]);

  React.useEffect(() => {
    if (!fixed && state.ready && clients) reloadAccounts();
  }, [fixed, state.ready, clients, reloadAccounts]);

  // The quota comes back: load the accounts again, once.
  React.useEffect(() => {
    if (fixed || !state.quotaUntil) return;
    const timer = setTimeout(() => {
      quotaRef.current = 0;
      void remove('quotaUntil');
      patch({ quotaUntil: null });
      reloadAccounts();
    }, Math.max(0, state.quotaUntil - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [fixed, state.quotaUntil, patch, reloadAccounts]);

  const persistTransfer = React.useCallback(
    (next: SavedTransfer | null) => {
      transferRef.current = next;
      patch({ transfer: next });
      if (fixed) return;
      // Storage can refuse (quota): the run goes on, only resuming after a reload is lost.
      (next ? saveJSON('transfer', next) : remove('transfer')).catch(() => undefined);
    },
    [fixed, patch]
  );

  /** Stops the current run, if any, and waits for its last request to settle. */
  const stopRun = React.useCallback(async () => {
    for (const run of [runRef.current, ...drainingRef.current]) {
      if (!run) continue;
      run.controller.abort();
      await run.done;
    }
    drainingRef.current = [];
  }, []);

  const execute = React.useCallback(
    async (getSaved: () => SavedTransfer | null) => {
      // A double tap must not start two runs: only one start is handled at a time.
      if (!clients || startingRef.current) return;
      startingRef.current = true;
      // Never two runs writing at once: the previous one finishes its request first.
      try {
        await stopRun();
      } catch {
        // stopRun only awaits settled runs; nothing to recover
      }
      let saved: SavedTransfer | null = null;
      try {
        saved = getSaved();
      } catch (e) {
        startingRef.current = false;
        throw e;
      }
      if (!saved) {
        startingRef.current = false;
        return;
      }
      const { source, dest } = stateRef.current.accounts;
      if (
        source.profile?.id !== saved.sourceId ||
        dest.profile?.id !== saved.destId ||
        saved.sourceId === saved.destId
      ) {
        patch({ run: { phase: 'paused', error: 'accounts' } });
        startingRef.current = false;
        return;
      }

      const controller = new AbortController();
      let settle!: () => void;
      const run: ActiveRun = { controller, done: new Promise<void>((r) => (settle = r)), timer: null };
      runRef.current = run;
      startingRef.current = false;
      // Discard or a newer run makes this one stale: it then writes nothing more to the state.
      const live = () => runRef.current === run;
      let latest = saved;
      let lastRender = 0;
      /** Activity lines not drawn yet: they join the state with the next progress render. */
      const pending: Activity[] = [];
      const flush = () => {
        if (run.timer) clearTimeout(run.timer);
        run.timer = null;
        if (live()) persistTransfer(latest);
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
            // A playlist just created must be saved at once, or a reload would create it again.
            // Same for a refused track: the resume position depends on it.
            const created = Object.entries(progress).some(
              ([id, p]) =>
                (p.destPlaylistId && p.destPlaylistId !== latest.progress[id]?.destPlaylistId) ||
                (p.refused ?? 0) !== (latest.progress[id]?.refused ?? 0)
            );
            latest = { ...latest, progress };
            if (created) flush();
            // Otherwise one write per item would mean thousands of writes: batch them.
            else run.timer ??= setTimeout(flush, 1000);
          },
          onEvent: (e) => {
            if (!live() || controller.signal.aborted) return;
            const line = activityOf(e);
            if (line) pending.unshift(line);
            if (e.type !== 'step-progress') return;
            const now = Date.now();
            if (now - lastRender < 200 && e.done < e.total) return;
            lastRender = now;
            const lines = pending.splice(0);
            patch((s) => ({
              transfer: latest,
              activity: lines.length ? [...lines, ...s.activity].slice(0, ACTIVITY_MAX) : s.activity,
              run: { phase: 'running', current: e.current },
            }));
          },
        });
        if (!live()) return;
        const rest = pending.splice(0);
        if (rest.length) patch((s) => ({ activity: [...rest, ...s.activity].slice(0, ACTIVITY_MAX) }));
        if (report.stopped) {
          latest = { ...latest, earlier: [...(latest.earlier ?? []), report] };
          flush();
          patch({ run: { phase: 'paused', error: report.halted ? haltError(report.halted.status) : undefined } });
        } else {
          latest = { ...latest, report: mergeReports([...(latest.earlier ?? []), report]) };
          flush();
          patch({ run: { phase: 'finished' } });
        }
      } catch {
        if (live()) {
          flush();
          patch({ run: { phase: 'paused', error: 'network' } });
        }
      } finally {
        if (run.timer) clearTimeout(run.timer);
        if (runRef.current === run) runRef.current = null;
        settle();
      }
    },
    [clients, patch, persistTransfer, stopRun]
  );

  const selectedPlaylistIds = React.useMemo(
    () => state.playlistIds ?? (state.library.playlists ?? []).map((p) => p.id),
    [state.playlistIds, state.library.playlists]
  );

  const actions: Actions = {
    setClientId: async (id) => {
      if (fixed) return patch({ clientId: id }); // screenshots touch neither storage nor .env
      // Logins belong to an app: a new Client ID needs new logins.
      if (id !== state.clientId) await Promise.all([clearSession('source'), clearSession('dest')]);
      if (id) await saveJSON('clientId', id);
      else await remove('clientId');
      await saveFileClientId(id);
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
      // A category still loading, or that failed to load, would silently copy nothing.
      const needed: LibraryKey[] = state.categories.filter((c): c is LibraryKey => c in KEYS);
      if (needed.some((k) => library[k] === undefined || library.failed.includes(k))) return null;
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
        sourceProfile: snapshotOf(state.accounts.source.profile),
        destProfile: snapshotOf(state.accounts.dest.profile),
      };
      patch({ activity: [] });
      if (fixed) return persistTransfer(saved);
      execute(() => {
        persistTransfer(saved);
        return saved;
      });
    },
    pause: () => {
      if (!runRef.current) return patch({ run: { phase: 'paused' } });
      runRef.current.controller.abort();
      patch((s) => ({ run: { ...s.run, phase: 'stopping' } }));
    },
    resume: () => {
      if (!fixed) execute(() => transferRef.current);
    },
    retry: () => {
      if (fixed) return;
      execute(() => {
        const next = transferRef.current && prepareRetry(transferRef.current);
        if (next) persistTransfer(next);
        return next;
      });
    },
    finishOnboarding: () => {
      if (!fixed) void saveJSON('onboarded', true);
      patch({ onboarded: true });
    },
    discard: async () => {
      const run = runRef.current;
      runRef.current = null; // the stopped run then saves nothing over the discard
      if (run) drainingRef.current.push(run);
      if (run) {
        if (run.timer) clearTimeout(run.timer);
        run.controller.abort();
      }
      persistTransfer(null);
      patch({ run: { phase: 'idle' }, activity: [] });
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
