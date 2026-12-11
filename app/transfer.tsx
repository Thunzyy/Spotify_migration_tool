import { List, Panel, Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { useApp, type SavedTransfer } from '@/lib/app-state';
import { fmt, useI18n, type Dict } from '@/lib/i18n';
import { isRetryable, overallProgress, retryableCount, stepTitle, stepTotal } from '@/lib/transfer-view';
import type { TransferReport } from '@/lib/transfer/runner';
import { cn } from '@/lib/utils';
import { Redirect, useRouter } from 'expo-router';
import * as React from 'react';
import { Linking, View } from 'react-native';

const SPOTIFY = 'https://open.spotify.com/collection/tracks';

export default function TransferScreen() {
  const app = useApp();
  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.transfer) return <Redirect href="/" />;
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
  const router = useRouter();
  const running = app.run.phase === 'running';
  useWakeLock(running);
  const now = useNow(running);
  const { done, total } = overallProgress(saved);
  const percent = total ? Math.floor((done / total) * 100) : 100;
  const waitMin = app.run.waitUntil && app.run.waitUntil > now ? Math.ceil((app.run.waitUntil - now) / 60_000) : 0;
  const remaining = useRemainingMinutes(running, done, total, now);
  const stopping = app.run.phase === 'stopping';
  const errorText =
    app.run.error === 'accounts'
      ? t.runAccounts
      : app.run.error === 'expired'
        ? t.sessionExpired
        : app.run.error === 'limit'
          ? t.runLimit
          : app.run.error === 'network'
            ? t.networkError
            : stopping
              ? t.stopping
              : null;

  return (
    <Screen
      title={running ? t.running : t.stoppedTitle}
      bottomBar={
        running ? (
          <View className="flex-row items-center justify-between gap-4">
            <Text className={cn('flex-1 text-sm', waitMin ? 'text-foreground' : 'text-muted-foreground')}>
              {waitMin ? t.waitSpotify(waitMin) : t.keepOpen}
            </Text>
            <Button size="lg" variant="outline" onPress={app.pause}>
              <Text>{t.pause}</Text>
            </Button>
          </View>
        ) : (
          <View className="flex-row items-center justify-end gap-2">
            {errorText ? (
              <Text className={cn('flex-1 text-sm', app.run.error ? 'text-destructive' : 'text-muted-foreground')}>
                {errorText}
              </Text>
            ) : null}
            <Button size="lg" variant="ghost" onPress={() => router.replace('/')}>
              <Text>{t.back}</Text>
            </Button>
            <Button size="lg" disabled={stopping} onPress={app.resume}>
              <Text>{t.resume}</Text>
            </Button>
          </View>
        )
      }>
      <Panel>
        <View className="gap-3">
          <View className="flex-row items-end justify-between gap-4">
            <Text className="text-4xl font-semibold tabular-nums leading-none">{percent} %</Text>
            <Text className="pb-0.5 text-sm tabular-nums text-muted-foreground">
              {remaining && !waitMin ? `${t.remaining(remaining)}  ·  ` : ''}
              {t.outOfItems(done, total)}
            </Text>
          </View>
          <Progress value={percent} className="h-2 bg-neutral-800" />
        </View>

        <List>
          {saved.plan.steps.map((step, i) => {
            const header =
              isPlaylist(step.kind) && !isPlaylist(saved.plan.steps[i - 1]?.kind) ? (
                <GroupHeader key={`h${i}`} first={i === 0} label={t.playlists} />
              ) : null;
            const p = saved.progress[step.id];
            const stTotal = stepTotal(step, saved);
            const isRunning = p?.status === 'running';
            const isDone = p?.status === 'done';
            return [
              header,
              <View
                key={step.id}
                className={cn(
                  'min-h-12 justify-center gap-2 py-3 pr-4 sm:pr-5',
                  isPlaylist(step.kind) ? 'pl-8 sm:pl-9' : 'pl-4 sm:pl-5',
                  (i > 0 || header) && 'border-t border-border',
                  isRunning && 'bg-accent/50'
                )}>
                <View className="flex-row items-center gap-3">
                  <Text
                    numberOfLines={1}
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
                </View>
                {isRunning && stTotal > 1 ? (
                  <View className="gap-2">
                    <Progress value={stTotal ? (p.done / stTotal) * 100 : 0} className="h-1 bg-neutral-800" />
                    {running && app.run.current ? (
                      <Text className="text-sm text-muted-foreground" numberOfLines={1}>
                        {app.run.current}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>,
            ];
          })}
        </List>
      </Panel>
    </Screen>
  );
}

const isPlaylist = (kind?: string) => kind === 'playlist-copy' || kind === 'playlist-follow';

function GroupHeader({ label, first }: { label: string; first?: boolean }) {
  return (
    <View className={cn('bg-secondary/40 px-4 py-2 sm:px-5', !first && 'border-t border-border')}>
      <Text className="text-[13px] font-medium text-muted-foreground">{label}</Text>
    </View>
  );
}

/** Keeps the screen on while a transfer runs (web), so a sleeping phone does not pause it. */
function useWakeLock(on: boolean) {
  React.useEffect(() => {
    const nav = typeof navigator === 'undefined' ? undefined : (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } });
    if (!on || !nav?.wakeLock) return;
    let lock: { release(): Promise<void> } | null = null;
    let cancelled = false;
    const acquire = () => {
      if (document.visibilityState !== 'visible') return;
      nav.wakeLock!.request('screen').then(
        (l) => {
          if (cancelled) l.release().catch(() => {});
          else lock = l;
        },
        () => {}
      );
    };
    acquire();
    // The browser drops the lock when the page is hidden: take it again on return.
    document.addEventListener('visibilitychange', acquire);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', acquire);
      lock?.release().catch(() => {});
    };
  }, [on]);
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
    <View className="flex-1 gap-2 px-4 py-4 sm:px-5">
      <Text
        className={cn(
          'text-[28px] font-semibold leading-none tabular-nums',
          tone === 'good' && value > 0 && 'text-primary',
          tone === 'bad' && value > 0 && 'text-destructive',
        )}>
        {fmt(value)}
      </Text>
      <Text className="text-sm text-muted-foreground">{label}</Text>
    </View>
  );
}

function Report({ saved, report }: { saved: SavedTransfer; report: TransferReport }) {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const retryable = retryableCount(report);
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
    <Screen
      title={failed.length ? t.doneWithFailures(failed.length) : t.doneTitle}
      bottomBar={
        <View className="flex-row justify-end gap-2">
          <Button
            size="lg"
            variant="ghost"
            onPress={async () => {
              await app.discard();
              router.replace('/');
            }}>
            <Text>{t.newTransfer}</Text>
          </Button>
          {retryable ? (
            <Button size="lg" onPress={app.retry}>
              <Text>{t.retryFailed(retryable)}</Text>
            </Button>
          ) : (
            <Button size="lg" onPress={() => Linking.openURL(SPOTIFY)}>
              <Text>{t.openSpotify}</Text>
            </Button>
          )}
        </View>
      }>
      <Panel>
        <List className="flex-row">
          <Stat label={t.statAdded} value={report.totals.added} tone="good" />
          <View className="w-px bg-border" />
          <Stat label={t.statAlready} value={report.totals.alreadyThere} />
          <View className="w-px bg-border" />
          <Stat label={t.statFailed} value={report.totals.failed} tone="bad" />
        </List>

        {failed.length ? (
          <View className="gap-2">
            <Text className="text-[15px] font-medium">{t.notTransferred}</Text>
            <List>
              {failed.slice(0, 200).map((f, i) => (
                <View key={i} className={cn('gap-0.5 px-4 py-2.5 sm:px-5', i > 0 && 'border-t border-border')}>
                  <View className="flex-row items-center gap-3">
                    <Text className="min-w-0 flex-1 text-[15px] font-medium" numberOfLines={1}>
                      {f.name}
                    </Text>
                    {f.retry && retryable ? <Text className="text-sm text-muted-foreground">{t.canRetry}</Text> : null}
                  </View>
                  <Text className="text-sm text-muted-foreground" numberOfLines={1}>
                    <Text className="text-sm font-normal text-foreground/80">{f.reason}</Text>
                    {f.where ? `  ·  ${f.where}` : ''}
                  </Text>
                </View>
              ))}
            </List>
          </View>
        ) : null}
        {report.totals.skippedLocal ? (
          <Text className="-mt-2 text-sm text-muted-foreground">{t.localSkipped(report.totals.skippedLocal)}</Text>
        ) : null}

        <List>
          {report.steps.map((s, i) => {
            const ok = s.added + s.alreadyThere;
            const header =
              isPlaylist(s.kind) && !isPlaylist(report.steps[i - 1]?.kind) ? (
                <GroupHeader key={`h${i}`} first={i === 0} label={t.playlists} />
              ) : null;
            return [
              header,
              <View
                key={s.stepId}
                className={cn(
                  'min-h-12 flex-row items-center gap-3 py-2.5 pr-4 sm:pr-5',
                  isPlaylist(s.kind) ? 'pl-8 sm:pl-9' : 'pl-4 sm:pl-5',
                  (i > 0 || header) && 'border-t border-border'
                )}>
                <Text className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>
                  {stepTitle(s, t)}
                </Text>
                <Text className="text-sm tabular-nums text-muted-foreground">
                  {s.kind === 'playlist-follow'
                    ? t.followed
                    : s.failed.length
                      ? t.outOf(ok, ok + s.failed.length)
                      : fmt(ok)}
                </Text>
              </View>,
            ];
          })}
        </List>
      </Panel>
    </Screen>
  );
}
