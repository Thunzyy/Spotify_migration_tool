import { BatchControls } from '@/components/app/batch-controls';
import { batchesFor, validBatches, type BatchOptions } from '@/lib/transfer/batches';
import { Cover } from '@/components/app/cover';
import { List, Panel, Screen } from '@/components/app/screen';
import { DailySync } from '@/components/app/daily';
import { Accounts } from '@/components/app/accounts';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { useApp, type SavedTransfer } from '@/lib/app-state';
import { fmt, useI18n, type Dict } from '@/lib/i18n';
import { isRetryable, overallProgress, retryableCount, stepTitle, stepTotal } from '@/lib/transfer-view';
import type { TransferReport } from '@/lib/transfer/runner';
import type { PlaylistSummary } from '@/lib/transfer/types';
import { cn } from '@/lib/utils';
import { Navigate, useNavigate } from 'react-router-dom';
import * as React from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useQuotaText } from '@/lib/use-quota';

const SPOTIFY = 'https://open.spotify.com/collection/tracks';

export default function TransferScreen() {
  const app = useApp();
  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.transfer) return <Navigate replace to="/" />;
  return app.transfer.report ? <Report saved={app.transfer} report={app.transfer.report} /> : <Running saved={app.transfer} />;
}

function useNow(active: boolean) {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Minutes left, from the pace measured since the run (re)started. Undefined until the pace is meaningful. */
function useRemainingMinutes(running: boolean, done: number, total: number, now: number) {
  const start = React.useRef<{ at: number; done: number } | null>(null);
  if (!running) start.current = null;
  else if (!start.current) start.current = { at: now, done };
  const s = start.current;
  if (!s) return undefined;
  const elapsed = now - s.at;
  const progressed = done - s.done;
  if (elapsed < 20_000 || progressed < 10) return undefined;
  return Math.max(1, Math.ceil(((total - done) * (elapsed / progressed)) / 60_000));
}

function Running({ saved }: { saved: SavedTransfer }) {
  const { t } = useI18n();
  const app = useApp();
  const router = useNavigate();
  const running = app.run.phase === 'running';
  const [confirmDiscard, setConfirmDiscard] = React.useState(false);
  const matching = app.accounts.source.profile?.id === saved.sourceId &&
    app.accounts.dest.profile?.id === saved.destId;
  const [override, setOverride] = React.useState<BatchOptions>();
  const batches = override ?? batchesFor(saved.plan);

  const now = useNow(running);
  const { done, total } = overallProgress(saved);
  const percent = total ? Math.floor((done / total) * 100) : 100;
  const waitMin = app.run.waitUntil && app.run.waitUntil > now ? Math.ceil((app.run.waitUntil - now) / 60_000) : 0;
  const remaining = useRemainingMinutes(running, done, total, now);
  const stopping = app.run.phase === 'stopping';
  const quotaText = useQuotaText();
  const errorText = quotaText
    ? quotaText
    : app.run.error === 'accounts'
      ? t.runAccounts
      : app.run.error === 'expired'
        ? t.sessionExpired
        : app.run.error === 'limit'
          ? t.runLimit
          : app.run.error === 'network'
            ? t.networkError
            : stopping
              ? t.stopping
              : t.stoppedTitle;

  const message = !running && !stopping && !matching ? t.runAccounts
    : app.run.error === 'storage' ? t.saveError
    : app.run.error === 'launcher' ? t.launcherError
    : running && quotaText && saved.jobId ? quotaText + ' ' + t.scheduled
    : running ? quotaText ?? (waitMin ? t.waitSpotify(waitMin) : null) : errorText;

  return (
    <Screen>
      <Panel>
        <Accounts readOnly saved={saved} />
        {message ? (
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <Text role="alert" className="text-center text-sm font-medium text-foreground">{message}</Text>
          </div>
        ) : null}
        <div className="gap-3">
          <div className="flex-row items-end justify-between gap-4">
            <Text className="text-4xl font-semibold tabular-nums leading-none">{percent} %</Text>
            <Text className="pb-0.5 text-sm tabular-nums text-muted-foreground">
              {remaining && !waitMin && !quotaText ? `${t.remaining(remaining)}  ·  ` : ''}
              {t.outOfItems(done, total)}
            </Text>
          </div>
          <Progress value={percent} className="h-2 bg-neutral-800" />
        </div>

        {confirmDiscard && !running ? (
          <div className="items-center gap-3">
            <Text className="text-center font-medium">{t.discardQuestion}</Text>
            <div className="flex-row gap-3">
              <Button variant="outline" onClick={() => setConfirmDiscard(false)}>
                <Text>{t.cancelDiscard}</Text>
              </Button>
              <Button variant="destructive" onClick={async () => {
                await app.discard();
                router('/', { replace: true });
              }}>
                <Text>{t.discard}</Text>
              </Button>
            </div>
          </div>
        ) : (
          <div className="items-center gap-4">
            {running ? (
              <Button size="lg" variant="outline" onClick={app.pause}>
                <Text>{t.pause}</Text>
              </Button>
            ) : (
              <>
                <div className="flex-row flex-wrap justify-center gap-3">
                  {matching ? (
                    <Button size="lg" disabled={stopping || !validBatches(batches)} onClick={() => app.resume(override)}>
                      <Text>{quotaText ? t.schedule : t.resume}</Text>
                    </Button>
                  ) : (
                    <Button size="lg" disabled={stopping} onClick={() => router('/settings')}>
                      <Text>{t.settingsAccounts}</Text>
                    </Button>
                  )}
                  <Button size="lg" variant="ghost" disabled={stopping} onClick={() => setConfirmDiscard(true)}>
                    <Text>{t.discard}</Text>
                  </Button>
                </div>
                {!stopping ? (
                  <BatchControls value={batches} onChange={setOverride} plan={saved.plan} progress={saved.progress} />
                ) : null}
              </>
            )}
          </div>
        )}

        <StepGroups saved={saved} steps={saved.plan.steps}>
          {(step, i) => {
            const p = saved.progress[step.id];
            const stTotal = stepTotal(step, saved);
            const isRunning = p?.status === 'running';
            const isDone = p?.status === 'done';
            return (
              <div
                key={step.id}
                className={cn(
                  'min-h-12 justify-center gap-2 py-3 px-4 sm:px-5',
                  i > 0 && 'border-t border-border',
                  isRunning && 'bg-accent/50'
                )}>
                <div className="flex-row items-center gap-3">
                  {isPlaylist(step.kind) ? (
                    <Cover uri={(step as { playlist: PlaylistSummary }).playlist.imageUrl} className={cn('size-8', !isRunning && !isDone && 'opacity-60')} />
                  ) : null}
                  <Text
                    truncate
                    className={cn(
                      'min-w-0 flex-1 text-[15px]',
                      isRunning && 'font-medium',
                      !isRunning && !isDone && 'text-neutral-400'
                    )}>
                    {stepTitle(step, t)}
                  </Text>
                  {isDone && p.failed ? (
                    <Text className="text-sm tabular-nums text-primary">
                      {t.doneCount(stTotal - p.failed)}
                      <Text className="text-sm text-muted-foreground">{`  ·  ${t.toReview(p.failed)}`}</Text>
                    </Text>
                  ) : isDone ? (
                    <Text className="text-sm tabular-nums text-primary">
                      {step.kind === 'playlist-follow' ? t.followed : t.doneCount(stTotal)}
                    </Text>
                  ) : isRunning ? (
                    <Text className="text-sm tabular-nums">
                      {t.outOf(Math.min(p.done, stTotal), stTotal)}
                      {p.failed ? <Text className="text-sm text-muted-foreground">{`  ·  ${t.toReview(p.failed)}`}</Text> : null}
                    </Text>
                  ) : (
                    <Text className="text-sm tabular-nums text-neutral-400">
                      {step.kind === 'playlist-follow' ? t.toFollow : t.toCopy(stTotal)}
                    </Text>
                  )}
                </div>
                {isRunning && stTotal > 1 ? (
                  <div className="gap-2">
                    <Progress value={stTotal ? (p.done / stTotal) * 100 : 0} className="h-1 bg-neutral-800" />
                    {running && app.run.current ? (
                      <Text className="text-sm text-muted-foreground" truncate>
                        {app.run.current}
                      </Text>
                    ) : null}
                  </div>
                ) : null}
              </div>
            );
          }}
        </StepGroups>
      </Panel>
    </Screen>
  );
}

const isPlaylist = (kind?: string) => kind === 'playlist-copy' || kind === 'playlist-follow';

function Disclosure({
  label,
  count,
  children,
}: {
  label: string;
  count: string;
  children: () => React.ReactNode;
}) {
  const [open, setOpen] = React.useState(false);
  const Indicator = open ? ChevronDown : ChevronRight;
  return (
    <List>
      <button
        role="button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="min-h-14 flex-row items-center gap-3 px-4 hover:bg-secondary/50 active:bg-secondary sm:px-5">
        <Text className="flex-1 text-[15px] font-medium">{label}</Text>
        <Text className="text-sm tabular-nums text-muted-foreground">{count}</Text>
        <Indicator size={18} color="#a3a3a3" />
      </button>
      {open ? <div className="border-t border-border">{children()}</div> : null}
    </List>
  );
}

function StepGroups<T extends { kind: string }>({
  saved,
  steps,
  children,
}: {
  saved: SavedTransfer;
  steps: T[];
  children: (step: T, index: number) => React.ReactNode;
}) {
  const { t } = useI18n();
  const { run } = useApp();
  const liked = saved.plan.steps.find((step) => step.kind === 'liked');
  const result = saved.report?.steps.find((step) => step.kind === 'liked');
  const progress = liked && saved.progress[liked.id];
  const failed = result?.failed.length ?? progress?.failed ?? 0;
  const already = result?.alreadyThere ?? progress?.alreadyThere ?? 0;
  const added = result?.added ?? Math.max(0, (progress?.done ?? 0) - already - failed);
  const total = liked ? stepTotal(liked, saved) : 0;
  const playlists = steps.filter((step) => isPlaylist(step.kind));
  const finished = saved.plan.steps.filter(
    (step) => isPlaylist(step.kind) && saved.progress[step.id]?.status === 'done'
  ).length;
  const other = steps.filter((step) => step.kind !== 'liked' && !isPlaylist(step.kind));
  return (
    <div className="gap-4">
      {liked ? (
        <Disclosure
          label={t.liked}
          count={
            result
              ? failed
                ? t.outOf(added + already, added + already + failed)
                : fmt(added + already)
              : t.outOf(Math.min(progress?.done ?? 0, total), total)
          }>
          {() => (
            <>
              <div className="flex-row">
                <Stat label={t.statAdded} value={added} tone="good" />
                <Stat label={t.statAlready} value={already} />
                <Stat label={t.statFailed} value={failed} tone="bad" />
              </div>
              {!result && progress?.status === 'running' ? (
                <div className="gap-2 px-4 pb-4">
                  <Progress
                    value={total ? (progress.done / total) * 100 : 0}
                    className="h-1 bg-neutral-800"
                  />
                  {run.phase === 'running' && run.current ? (
                    <Text className="text-sm text-muted-foreground" truncate>
                      {run.current}
                    </Text>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </Disclosure>
      ) : null}
      {playlists.length ? (
        <Disclosure
          label={t.playlists}
          count={saved.report ? fmt(playlists.length) : t.outOf(finished, playlists.length)}>
          {() => playlists.map(children)}
        </Disclosure>
      ) : null}
      {other.length ? <List>{other.map(children)}</List> : null}
    </div>
  );
}

function itemReason(f: { uri?: string; status?: number }, t: Dict): string {
  if (!f.uri) return t.stepStopped;
  if (f.status === 404) return t.notFoundItem;
  if (f.status === 403) return t.unavailableItem;
  if (f.status && f.status >= 500) return t.serverItem;
  return t.refusedItem;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'good' | 'bad' }) {
  return (
    <div className="flex-1 gap-2 px-4 py-4 sm:px-5">
      <Text
        className={cn(
          'text-[28px] font-semibold leading-none tabular-nums',
          tone === 'good' && value > 0 && 'text-primary',
          tone === 'bad' && value > 0 && 'text-destructive',
        )}>
        {fmt(value)}
      </Text>
      <Text className="text-sm text-muted-foreground">{label}</Text>
    </div>
  );
}

function Report({ saved, report }: { saved: SavedTransfer; report: TransferReport }) {
  const { t } = useI18n();
  const app = useApp();
  const router = useNavigate();
  const retryable = retryableCount(report);
  const covers = new Map(saved.plan.steps.map((s) => [s.id, 'playlist' in s ? s.playlist.imageUrl : undefined]));
  const failed = report.steps.flatMap((s) =>
    s.failed.map((f) => ({
      retry: isRetryable(s, f),
      name: f.name ?? stepTitle(s, t),
      reason: itemReason(f, t),
      where: [f.by, f.name ? stepTitle(s, t) : undefined].filter(Boolean).join('  ·  '),
    }))
  );
  // Failures a retry can fix first: they are what the main button acts on.
  failed.sort((a, b) => Number(b.retry) - Number(a.retry));

  return (
    <Screen>
      <Panel>
        <Accounts readOnly saved={saved} />
        <List className="flex-row">
          <Stat label={t.statAdded} value={report.totals.added} tone="good" />
          <div className="w-px bg-border" />
          <Stat label={t.statAlready} value={report.totals.alreadyThere} />
          <div className="w-px bg-border" />
          <Stat label={t.statFailed} value={report.totals.failed} tone="bad" />
        </List>

        <DailySync />
        {failed.length ? (
          <div className="gap-2">
            <Text className="text-[15px] font-medium">{t.notTransferred}</Text>
            <List>
              {failed.slice(0, 200).map((f, i) => (
                <div key={i} className={cn('gap-0.5 px-4 py-2.5 sm:px-5', i > 0 && 'border-t border-border')}>
                  <div className="flex-row items-center gap-3">
                    <Text className="min-w-0 flex-1 text-[15px] font-medium" truncate>
                      {f.name}
                    </Text>
                    {f.retry && retryable ? <Text className="text-sm text-muted-foreground">{t.canRetry}</Text> : null}
                  </div>
                  <Text className="text-sm text-muted-foreground" truncate>
                    <Text className="text-sm font-normal text-foreground/80">{f.reason}</Text>
                    {f.where ? `  ·  ${f.where}` : ''}
                  </Text>
                </div>
              ))}
            </List>
          </div>
        ) : null}
        {report.totals.skippedLocal ? (
          <Text className="-mt-2 text-sm text-muted-foreground">{t.localSkipped(report.totals.skippedLocal)}</Text>
        ) : null}

        <StepGroups saved={saved} steps={report.steps}>
          {(s, i) => {
            const ok = s.added + s.alreadyThere;
            return (
              <div
                key={s.stepId}
                className={cn(
                  'min-h-12 flex-row items-center gap-3 py-2.5 px-4 sm:px-5',
                  i > 0 && 'border-t border-border'
                )}>
                {isPlaylist(s.kind) ? <Cover uri={covers.get(s.stepId)} className="size-8" /> : null}
                <Text className="min-w-0 flex-1 text-[15px]" truncate>
                  {stepTitle(s, t)}
                </Text>
                <Text className="text-sm tabular-nums text-muted-foreground">
                  {s.kind === 'playlist-follow'
                    ? t.followed
                    : s.failed.length
                      ? t.outOf(ok, ok + s.failed.length)
                      : fmt(ok)}
                </Text>
              </div>
            );
          }}
        </StepGroups>

        <div className="flex-row flex-wrap justify-center gap-2">
          <Button
            size="lg"
            variant="ghost"
            onClick={async () => {
              await app.discard();
              router('/', { replace: true });
            }}>
            <Text>{t.newTransfer}</Text>
          </Button>
          {retryable ? (
            <Button size="lg" onClick={app.retry}>
              <Text>{t.retryFailed(retryable)}</Text>
            </Button>
          ) : (
            <Button size="lg" onClick={() => window.open(SPOTIFY, '_blank', 'noopener,noreferrer')}>
              <Text>{t.openSpotify}</Text>
            </Button>
          )}
        </div>
      </Panel>
    </Screen>
  );
}
