import { hasLauncher } from '@/lib/runtime';
import { loadTransfer, saveTransfer } from './transfer/storage';
import { defaultBatches, validBatches, type BatchOptions } from './transfer/batches';
import { dailyCommand, jobCommand, type JobStatus } from './transfer/job';
import { activityOf, haltError } from './transfer/activity';
import {
  AuthError,
  createTokenProvider,
  disconnect as clearSession,
  hasSession,
  startLogin,
  sessionFor,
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
import { clearLibrary, fresh, openLibrary, pageCache } from '@/lib/library-cache';
import type { PageCache, PageProgress } from '@/lib/transfer/library';
import { useI18n } from './i18n';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { loadFileClientId, saveFileClientId } from '@/lib/settings-file';
import { loadJSON, remove, saveJSON } from '@/lib/storage';
import {
  fetchFollowedArtists,
  fetchLibraryCounts,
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
import { CATEGORIES, newReadStats, type LibraryItem, type PlaylistSummary, type Profile, type SkippedItem } from '@/lib/transfer/types';
import { destinationCounts, mergeReports, prepareRetry } from '@/lib/transfer-view';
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

export type LibraryKey = Category;
type Library = {
  liked?: LibraryItem[];
  likedLocal?: SkippedItem[];
  playlists?: PlaylistSummary[];
  albums?: LibraryItem[];
  shows?: LibraryItem[];
  episodes?: LibraryItem[];
  artists?: LibraryItem[];
  failed: LibraryKey[];
  progress?: Partial<Record<Category, PageProgress>>;
  owner?: string;
  updated?: number;
};

export type SavedTransfer = {
  jobId?: string;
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
  /** Fixed pre-transfer counts, independent of the changing account cache. */
  destCounts?: Account['counts'];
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

const snapshotOf = (p?: Profile): AccountSnapshot | undefined =>
  p ? { name: p.displayName, id: p.id, ...(p.email ? { email: p.email } : {}), ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}) } : undefined;

export type RunError = 'storage' | 'launcher' | 'accounts' | 'network' | 'expired' | 'limit';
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
  batches: BatchOptions;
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
  refreshLibrary: (force: boolean) => void;
  reloadAccounts: () => Promise<void>;
  toggleCategory: (c: Category) => void;
  togglePlaylist: (id: string) => void;
  setAllPlaylists: (on: boolean) => void;
  preparePlan: () => TransferPlan | null;
  start: (plan: TransferPlan) => void;
  pause: () => void;
  resume: (batches?: BatchOptions) => void;
  setBatches: (options: BatchOptions) => void;
  /** Redo what failed in a finished transfer. */
  retry: () => void;
  discard: () => Promise<void>;
  finishOnboarding: () => void;
};

export type AppContextValue = State & Actions & { selectedPlaylistIds: string[] };

const AppContext = React.createContext<AppContextValue | null>(null);

const EMPTY_ACCOUNTS: Record<Role, Account> = { source: { status: 'empty' }, dest: { status: 'empty' } };

type ActiveRun = { controller: AbortController; done: Promise<void>; timer: ReturnType<typeof setTimeout> | null };

/**
 * The desktop launcher relays Spotify requests through src/server/spotify-proxy.cjs because
 * the browser hides Spotify's Retry-After, and the relay passes it back.
 */
const relayFetch: typeof fetch | undefined =
  hasLauncher
    ? (input, init) =>
        fetch(typeof input === 'string' && input.startsWith(API_BASE) ? '/api/spotify/v1/' + input.slice(API_BASE.length) : input, init)
    : undefined;

function classifyError(e: unknown): AccountError {
  if (e instanceof SpotifyApiError && e.status === 403) return 'refused';
  if (e instanceof SpotifyApiError && e.status === 429) return isQuotaExceeded(e.body) ? 'quota' : 'limited';
  if (e instanceof AuthError) return e.code === 'expired' ? 'expired' : 'login';
  if (e instanceof SpotifyApiError && e.status === 401) return 'expired';
  return 'network';
}

function StorageRetry({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="flex-1 items-center justify-center gap-4 bg-background px-6">
      <Text role="alert" className="text-center">{t.restoreError}</Text>
      <Button onClick={retry}><Text>{t.retry}</Text></Button>
    </div>
  );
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
    batches: defaultBatches,
    clientId: null,
    accounts: EMPTY_ACCOUNTS,
    library: { failed: [] },
    categories: CATEGORIES,
    playlistIds: null,
    transfer: null,
    activity: [],
    run: { phase: 'idle' },
    onboarded: false,
    quotaUntil: null,
    ...initial,
  }));
  const fixed = initial != null;
  const [bootFailed, setBootFailed] = React.useState(false);
  const runRef = React.useRef<ActiveRun | null>(null);
  /** A discarded run that may still have a request in flight. */
  const drainingRef = React.useRef<ActiveRun[]>([]);
  const deferredLoad = React.useRef(false);
  const resumeAfterLimit = React.useRef(false);
  const jobRef = React.useRef<string | null>(null);
  const startingRef = React.useRef(false);
  const transferRef = React.useRef<SavedTransfer | null>(state.transfer);
  const stateRef = React.useRef(state);
  stateRef.current = state;
  const generations = React.useRef({ source: 0, dest: 0 });
  const waitRef = React.useRef(0);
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
        waitUntil: () => waitRef.current,
        onRateLimit: (ms) => {
          const waitUntil = Math.max(waitRef.current, Date.now() + ms);
          waitRef.current = waitUntil;
          void saveJSON('waitUntil', waitUntil).catch(() => undefined);
          setState((s) => ({ ...s, run: { ...s.run, waitUntil } }));
        },
      });
    return { source: make('source'), dest: make('dest') };
  }, [state.clientId]);

  const loadLibrary = React.useCallback(
    async (client: SpotifyClient, profile: Profile, active: () => boolean, force = false) => {
      const owner = JSON.stringify([state.clientId, profile.id]);
      const stats = newReadStats();
      const loaders: Record<Category, (cache: PageCache) => Promise<LibraryItem[] | PlaylistSummary[]>> = {
        liked: (cache) => fetchLikedTracks(client, stats, cache),
        playlists: (cache) => fetchPlaylists(client, cache),
        albums: (cache) => fetchSavedAlbums(client, cache),
        shows: (cache) => fetchSavedShows(client, cache),
        episodes: (cache) => fetchSavedEpisodes(client, cache),
        artists: (cache) => fetchFollowedArtists(client, cache),
      };
      type Selection = Pick<State, 'categories' | 'playlistIds'> & { owner: string };
      patch({ library: { failed: [] } });
      const [snapshot, saved] = await Promise.all([
        openLibrary(owner, force, active),
        loadJSON<Selection>('selection').catch(() => null),
      ]);
      if (!active()) return;
      patch({
        library: { failed: [], owner, updated: snapshot?.created ?? Date.now() },
        categories: saved?.owner === owner ? saved.categories : CATEGORIES,
        playlistIds: saved?.owner === owner ? saved.playlistIds : null,
      });
      for (const key of CATEGORIES) {
        const cache = pageCache(snapshot, key, active, (value) => {
          if (!active()) return;
          patch((s) => ({
            library: { ...s.library, progress: { ...s.library.progress, [key]: value } },
          }));
        });
        loaders[key](cache).then(
          (items) => {
            if (!active()) return;
            patch((s) => {
              const source = s.accounts.source;
              const count = s.library.progress?.[key]?.total ?? items.length;
              const counts = { ...source.counts, [key]: count };
              return {
                library: { ...s.library, [key]: items, ...(key === 'liked' ? { likedLocal: stats.localItems } : {}) },
                accounts: { ...s.accounts, source: { ...source, counts } },
              };
            });
          },
          () => {
            if (active()) patch((s) => ({ library: { ...s.library, failed: [...s.library.failed, key] } }));
          },
        );
      }
    },
    [patch, state.clientId]
  );

  React.useEffect(() => {
    const owner = state.library.owner;
    if (!fixed && owner) {
      void saveJSON('selection', { owner, categories: state.categories, playlistIds: state.playlistIds }).catch(() => undefined);
    }
  }, [fixed, state.library.owner, state.categories, state.playlistIds]);

  const loadAccount = React.useCallback(
    async (role: Role) => {
      const generation = ++generations.current[role];
      const active = () => generation === generations.current[role];
      if (!clients || !(await hasSession(role))) {
        if (active()) patch((s) => ({
          accounts: { ...s.accounts, [role]: { status: 'empty' } },
          ...(role === 'source' ? { library: { failed: [] }, playlistIds: null } : {}),
        }));
        return;
      }
      const cached = await loadJSON<CachedAccount>(accountKey(role));
      if (!active()) return;
      patch((s) => ({
        accounts: {
          ...s.accounts,
          [role]: cached ? { status: 'ready', profile: cached.profile, counts: cached.counts } : { status: 'loading' },
        },
      }));
      // A paused transfer already has its own ordered plan, even when the library cache expired.
      const pending = transferRef.current && !transferRef.current.report;
      if (pending && cached) {
        deferredLoad.current = true;
        return;
      }
      try {
        const reuse = cached && (fresh(cached.profileAt) || quotaRef.current > Date.now() || waitRef.current > Date.now());
        const profile = reuse ? cached.profile : await fetchProfile(clients[role]);
        if (!active()) return;
        const profileAt = reuse ? cached.profileAt : Date.now();
        const same = cached?.profile.id === profile.id;
        const counts = same ? cached?.counts : undefined;
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'ready', profile, counts } } }));
        if (!reuse) void saveJSON(accountKey(role), { profile, profileAt, counts, countsAt: same ? cached?.countsAt : undefined });
        if (pending) {
          deferredLoad.current = true;
          return;
        }
        if (role === 'source') {
          await loadLibrary(clients.source, profile, active);
        } else if (!countsAreFresh(cached, profile.id) && quotaRef.current <= Date.now()) {
          fetchLibraryCounts(clients.dest).then((freshCounts) => {
            if (!active() || !Object.keys(freshCounts).length) return;
            void saveJSON(accountKey(role), { profile, profileAt, counts: freshCounts, countsAt: Date.now() } satisfies CachedAccount);
            patch((s) => ({ accounts: { ...s.accounts, dest: { ...s.accounts.dest, counts: freshCounts } } }));
          });
        }
      } catch (e) {
        if (!active()) return;
        const error = classifyError(e);
        if (error === 'expired' || error === 'refused') {
          void remove(accountKey(role));
        } else if (role === 'source' && cached && quotaRef.current > Date.now()) {
          await loadLibrary(clients.source, cached.profile, active);
          if (!active()) return;
        }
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
    if (bootFailed) return;
    if (fixed) {
      patch({ ready: true });
      return;
    }
    (async () => {
      const [stored, fromFile, transfer, onboardedFlag, sourceSession, destSession, quotaUntil, waitUntil, batches] = await Promise.all([
        loadJSON<string>('clientId'),
        loadFileClientId(),
        loadTransfer(),
        loadJSON<boolean>('onboarded'),
        hasSession('source'),
        hasSession('dest'),
        loadJSON<number>('quotaUntil'),
        loadJSON<number>('waitUntil'),
        loadJSON<BatchOptions>('batches'),
      ]);
      waitRef.current = waitUntil ?? 0;
      quotaRef.current = quotaUntil ?? 0;
      // The file is shared by every browser: it wins. Logins made with another Client ID no longer apply.
      let clientId = stored;
      if (fromFile && fromFile !== stored) {
        if (stored) await Promise.all([clearSession('source'), clearSession('dest'), clearLibrary(), remove('selection')]);
        await saveJSON('clientId', fromFile);
        clientId = fromFile;
      } else if (stored && fromFile === null) {
        void saveFileClientId(stored); // saved before the file existed: share it now
      }
      if (transfer && !transfer.destCounts) {
        // Old jobs can already include some of the transfer in the cached snapshot.
        // Only use it as a starting point for categories that were untouched.
        const cached = await loadJSON<CachedAccount>(accountKey('dest'));
        if (cached?.profile.id === transfer.destId && cached.counts) {
          const base = { ...cached.counts };
          if (!cached.countsAt || !(cached.countsAt < Date.parse(transfer.plan.createdAt))) {
            for (const step of transfer.plan.steps) {
              const p = transfer.progress[step.id];
              if (!p?.done && !p?.destPlaylistId) continue;
              if (step.kind === 'playlist-copy' || step.kind === 'playlist-follow') delete base.playlists;
              else if (step.kind !== 'shows' && step.kind !== 'episodes') delete base[step.kind];
            }
          }
          transfer.destCounts = base;
        }
      }
      transferRef.current = transfer;
      if (transfer?.jobId && !transfer.report) jobRef.current = transfer.jobId;
      patch({
        clientId: clientId ?? null,
        batches: validBatches(batches) ? batches : defaultBatches,
        transfer,
        run: { waitUntil: waitUntil ?? undefined, phase: jobRef.current ? 'running' : transfer && !transfer.report ? 'paused' : transfer?.report ? 'finished' : 'idle' },
        // Set up before the guide existed: both logins are there, nothing to guide.
        onboarded: onboardedFlag ?? (sourceSession && destSession),
        quotaUntil: quotaUntil && quotaUntil > Date.now() ? quotaUntil : null,
        ready: true,
      });
    })().catch(() => setBootFailed(true));
  }, [fixed, patch, bootFailed]);

  React.useEffect(() => {
    if (window.location.pathname === import.meta.env.BASE_URL + 'callback') return;
    if (!fixed && state.ready && clients) void reloadAccounts();
  }, [fixed, state.ready, clients, reloadAccounts]);

  // The quota comes back: load the accounts again, once.
  React.useEffect(() => {
    if (fixed || !state.quotaUntil) return;
    const timer = setTimeout(() => {
      quotaRef.current = 0;
      void remove('quotaUntil');
      patch({ quotaUntil: null });
      if (!jobRef.current) void reloadAccounts();
    }, Math.max(0, state.quotaUntil - Date.now()) + 1000);
    return () => clearTimeout(timer);
  }, [fixed, state.quotaUntil, patch, reloadAccounts]);

  const persistTransfer = React.useCallback(
    (next: SavedTransfer | null) => {
      transferRef.current = next;
      patch({ transfer: next });
      if (fixed) return;
      void saveTransfer(next).catch(() => patch((s) => ({ run: { ...s.run, error: 'storage' } })));
    },
    [fixed, patch]
  );

  const syncJob = React.useCallback((id: string, status: JobStatus | null) => {
    const saved = transferRef.current;
    if (jobRef.current !== id || !saved) return;
    if (!status) {
      jobRef.current = null;
      persistTransfer({ ...saved, jobId: undefined });
      patch({ run: { phase: 'paused', error: 'launcher' } });
      return;
    }
    const { run, activity, quotaUntil, progress, earlier, report } = status;
    const active = run.phase === 'running' || run.phase === 'stopping';
    if (!active) {
      jobRef.current = null;
      resumeAfterLimit.current = status.resumeAfterLimit === true && !report;
    }
    if (quotaUntil > Date.now() && quotaUntil > quotaRef.current) {
      quotaRef.current = quotaUntil;
      void saveJSON('quotaUntil', quotaUntil);
      patch({ quotaUntil });
    }
    // A crash can leave the launcher's one-second checkpoint behind the browser.
    if (!active && !report) {
      for (const [step, local] of Object.entries(saved.progress)) {
        const remote = progress[step];
        if (!remote || local.done > remote.done || (local.destPlaylistId && !remote.destPlaylistId)) {
          progress[step] = local;
        }
      }
    }
    persistTransfer({ ...saved, jobId: active ? id : undefined, progress, earlier, report });
    patch({ run, activity });
  }, [patch, persistTransfer]);

  const jobId = state.transfer?.jobId;
  const hasTransfer = !!state.transfer;
  React.useEffect(() => {
    if (!hasTransfer && deferredLoad.current) {
      deferredLoad.current = false;
      void reloadAccounts();
    }
  }, [hasTransfer, reloadAccounts]);
  React.useEffect(() => {
    if (fixed || !jobId || !state.ready) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      if (cancelled || jobRef.current !== jobId) return;
      try {
        const status = await jobCommand(jobId, 'status');
        if (!cancelled) syncJob(jobId, status);
      } catch {
        if (!cancelled) patch((s) => ({ run: { ...s.run, error: 'launcher' } }));
      }
      if (!cancelled && jobRef.current === jobId) {
        timer = setTimeout(poll, quotaRef.current > Date.now() ? 5000 : 1000);
      }
    };
    void poll();
    return () => { cancelled = true; clearTimeout(timer); };
  }, [fixed, jobId, state.ready, patch, syncJob]);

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
      if (!clients || startingRef.current || jobRef.current) return;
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

      if (hasLauncher) {
        const id = crypto.randomUUID();
        try {
          const [from, to] = await Promise.all([sessionFor('source'), sessionFor('dest')]);
          const clientId = stateRef.current.clientId;
          if (!from || !to || !clientId) {
            patch({ run: { phase: 'paused', error: 'expired' } });
            return;
          }
          // Store the handle before submitting. Reloads only observe the job, never restart it.
          const submitted = { ...saved, jobId: id };
          await saveTransfer(submitted);
          jobRef.current = id;
          transferRef.current = submitted;
          patch({ run: { phase: 'running' } });
          const status = await jobCommand(id, 'start', {
            saved, clientId, source: from, dest: to,
            notBefore: Math.max(0, quotaRef.current, waitRef.current),
          });
          syncJob(id, status);
        } catch {
          if (jobRef.current === id) patch({ transfer: transferRef.current, run: { phase: 'running', error: 'launcher' } });
          else patch({ run: { phase: 'paused', error: 'storage' } });
        } finally {
          startingRef.current = false;
        }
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
    [clients, patch, persistTransfer, stopRun, syncJob]
  );

  // The launcher restarted during a scheduled wait. Reattach once, only for the same pair.
  React.useEffect(() => {
    const saved = state.transfer;
    if (fixed || !resumeAfterLimit.current || !saved || saved.report || saved.jobId) return;
    if (state.accounts.source.profile?.id !== saved.sourceId || state.accounts.dest.profile?.id !== saved.destId) return;
    resumeAfterLimit.current = false;
    void execute(() => saved);
  }, [fixed, state.accounts, state.transfer, execute]);

  const selectedPlaylistIds = React.useMemo(
    () => state.playlistIds ?? (state.library.playlists ?? []).map((p) => p.id),
    [state.playlistIds, state.library.playlists]
  );

  const dest = state.accounts.dest;
  const shownCounts = React.useMemo(() =>
    state.transfer && dest.profile?.id === state.transfer.destId
      ? destinationCounts(state.transfer, dest.counts)
      : dest.counts, [state.transfer, dest]);
  // Keep the last confirmed counters when leaving the report or discarding a partial plan.
  // Preserve countsAt: only a Spotify read should extend the cache lifetime.
  const keepCounts = async () => {
    if (fixed || !shownCounts || !dest.profile || shownCounts === dest.counts) return;
    const key = accountKey('dest');
    const cached = await loadJSON<CachedAccount>(key);
    if (cached?.profile.id === dest.profile.id) {
      await saveJSON(key, { ...cached, counts: shownCounts });
    }
    patch(s => s.accounts.dest === dest
      ? { accounts: { ...s.accounts, dest: { ...dest, counts: shownCounts } } } : {});
  };

  const actions: Actions = {
    setClientId: async (id) => {
      if (fixed) return patch({ clientId: id }); // screenshots touch neither storage nor .env
      // Logins belong to an app: a new Client ID needs new logins.
      if (id === state.clientId) return;
      if (hasLauncher && state.clientId) await dailyCommand('disableDaily');
      generations.current.source++;
      generations.current.dest++;
      await Promise.all([clearSession('source'), clearSession('dest'), clearLibrary(), remove('selection')]);
      if (id) await saveJSON('clientId', id);
      else await remove('clientId');
      await saveFileClientId(id);
      patch({ clientId: id, accounts: EMPTY_ACCOUNTS, library: { failed: [] } });
    },
    connect: async (role) => {
      if (!state.clientId) return;
      try {
        await startLogin(state.clientId, role);
      } catch (e) {
        patch((s) => ({ accounts: { ...s.accounts, [role]: { status: 'error', error: classifyError(e) } } }));
      }
    },
    disconnect: async (role) => {
      if (!fixed && hasLauncher) await dailyCommand('disableDaily');
      generations.current[role]++;
      await clearSession(role);
      if (role === 'source') await Promise.all([clearLibrary(), remove('selection')]);
      patch((s) => ({
        accounts: { ...s.accounts, [role]: { status: 'empty' } },
        ...(role === 'source' ? { library: { failed: [] }, playlistIds: null } : {}),
      }));
    },
    reloadAccounts,
    refreshLibrary: (force) => {
      if (fixed || !clients || !state.accounts.source.profile || quotaRef.current > Date.now()) return;
      const generation = ++generations.current.source;
      void loadLibrary(clients.source, state.accounts.source.profile, () => generation === generations.current.source, force);
    },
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
      if (state.categories.some((k) => library[k] === undefined || library.failed.includes(k))) return null;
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
      if (transferRef.current && !transferRef.current.report) return;
      const saved: SavedTransfer = {
        plan,
        progress: {},
        destCounts: shownCounts,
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
      const id = jobRef.current;
      if (id) {
        patch({ run: { phase: 'stopping' } });
        void jobCommand(id, 'pause').then(
          (status) => syncJob(id, status),
          () => patch({ run: { phase: 'running', error: 'launcher' } }),
        );
        return;
      }
      if (!runRef.current) return patch({ run: { phase: 'paused' } });
      runRef.current.controller.abort();
      patch((s) => ({ run: { ...s.run, phase: 'stopping' } }));
    },
    setBatches: (batches) => {
      if (!validBatches(batches)) return;
      patch({ batches });
      if (!fixed) void saveJSON('batches', batches);
    },
    resume: (batches) => {
      if (!fixed) execute(() => {
        const saved = transferRef.current;
        if (!saved || !validBatches(batches)) return saved;
        return { ...saved, plan: { ...saved.plan, batches } };
      });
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
      resumeAfterLimit.current = false;
      if (jobRef.current || startingRef.current) return;
      const run = runRef.current;
      runRef.current = null; // the stopped run then saves nothing over the discard
      if (run) drainingRef.current.push(run);
      if (run) {
        if (run.timer) clearTimeout(run.timer);
        run.controller.abort();
      }
      try {
        await keepCounts();
        if (!fixed) await saveTransfer(null);
      } catch {
        patch({ run: { phase: 'paused', error: 'storage' } });
        return;
      }
      transferRef.current = null;
      patch({ transfer: null, run: { phase: 'idle' }, activity: [] });
    },
  };

  if (bootFailed) return <StorageRetry retry={() => setBootFailed(false)} />;

  return (
    <AppContext.Provider value={{ ...state, ...actions, selectedPlaylistIds,
      accounts: { ...state.accounts, dest: { ...dest, counts: shownCounts } },
    }}>{children}</AppContext.Provider>
  );
}

export function useApp(): AppContextValue {
  const ctx = React.useContext(AppContext);
  if (!ctx) throw new Error('useApp outside AppProvider');
  return ctx;
}

export { isCopyable };
