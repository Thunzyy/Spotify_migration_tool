import { List, Panel, Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { useApp, type SavedTransfer } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import { overallProgress, stepTitle, stepTotal } from '@/lib/transfer-view';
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

function Running({ saved }: { saved: SavedTransfer }) {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const running = app.run.phase === 'running';
  const now = useNow(running && app.run.waitUntil != null);
  const { done, total } = overallProgress(saved);
  const percent = total ? Math.floor((done / total) * 100) : 100;
  const waitMin = app.run.waitUntil && app.run.waitUntil > now ? Math.ceil((app.run.waitUntil - now) / 60_000) : 0;

  return (
    <Screen
      title={running ? t.running : t.stoppedTitle}
      action={
        running ? (
          <Button variant="outline" onPress={app.pause}>
            <Text>{t.pause}</Text>
          </Button>
        ) : (
          <View className="flex-row gap-2">
            <Button variant="ghost" onPress={() => router.replace('/')}>
              <Text>{t.back}</Text>
            </Button>
            <Button onPress={app.resume}>
              <Text>{t.resume}</Text>
            </Button>
          </View>
        )
      }>
      <Panel>
        <View className="gap-3">
          <View className="flex-row items-end justify-between">
            <Text className="text-4xl font-semibold tabular-nums leading-none">{percent} %</Text>
            <Text className="text-sm tabular-nums text-muted-foreground">
              {fmt(done)} / {fmt(total)}
            </Text>
          </View>
          <Progress value={percent} className="h-2 bg-secondary" />
          {running ? (
            <Text className={cn('text-sm', waitMin ? 'text-foreground' : 'text-muted-foreground')}>
              {waitMin ? t.waitSpotify(waitMin) : t.keepOpen}
            </Text>
          ) : null}
        </View>

        <List>
          {saved.plan.steps.map((step, i) => {
            const p = saved.progress[step.id];
            const stTotal = stepTotal(step, saved);
            const isRunning = p?.status === 'running' && running;
            const isDone = p?.status === 'done';
            const started = p && p.done > 0;
            return (
              <View
                key={step.id}
                className={cn('min-h-12 justify-center gap-2 px-4 py-3', i > 0 && 'border-t border-border', isRunning && 'bg-accent/40')}>
                <View className="flex-row items-center gap-3">
                  <Text
                    numberOfLines={1}
                    className={cn(
                      'min-w-0 flex-1 text-[15px]',
                      isRunning ? 'font-medium' : isDone ? 'text-muted-foreground' : 'text-muted-foreground/70'
                    )}>
                    {stepTitle(step, t)}
                  </Text>
                  {isDone ? (
                    <Text className="text-sm text-primary">{t.done}</Text>
                  ) : started ? (
                    <Text className="text-sm tabular-nums text-muted-foreground">
                      {fmt(Math.min(p.done, stTotal))} / {fmt(stTotal)}
                    </Text>
                  ) : null}
                </View>
                {isRunning && stTotal > 1 ? (
                  <View className="gap-1.5">
                    <Progress value={stTotal ? (p.done / stTotal) * 100 : 0} className="h-1 bg-secondary" />
                    {app.run.current ? (
                      <Text className="text-[13px] text-muted-foreground" numberOfLines={1}>
                        {app.run.current}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </List>
      </Panel>
    </Screen>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'bad' }) {
  return (
    <View className="flex-1 gap-1 px-4 py-3">
      <Text className={cn('text-2xl font-semibold tabular-nums', tone === 'bad' && value > 0 && 'text-destructive')}>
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
  const failed = report.steps.flatMap((s) =>
    s.failed.map((f) => ({ name: f.name ?? stepTitle(s, t), reason: f.uri ? t.refusedItem : t.stepStopped }))
  );

  return (
    <Screen
      title={t.doneTitle}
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
          <Button size="lg" onPress={() => Linking.openURL(SPOTIFY)}>
            <Text>{t.openSpotify}</Text>
          </Button>
        </View>
      }>
      <Panel>
        <List className="flex-row">
          <Stat label={t.statAdded} value={report.totals.added} />
          <View className="w-px bg-border" />
          <Stat label={t.statAlready} value={report.totals.alreadyThere} />
          <View className="w-px bg-border" />
          <Stat label={t.statFailed} value={report.totals.failed} tone="bad" />
        </List>

        <List>
          {report.steps.map((s, i) => (
            <View key={s.stepId} className={cn('min-h-12 flex-row items-center gap-3 px-4 py-2.5', i > 0 && 'border-t border-border')}>
              <Text className="min-w-0 flex-1 text-[15px]" numberOfLines={1}>
                {stepTitle(s, t)}
              </Text>
              <Text className="text-sm tabular-nums text-muted-foreground">
                {s.kind === 'playlist-follow' ? t.followed : fmt(s.added + s.alreadyThere)}
              </Text>
            </View>
          ))}
        </List>

        {failed.length ? (
          <View className="gap-3 border-t border-border pt-6">
            <View className="flex-row items-center justify-between">
              <Text className="font-medium">
                {t.notTransferred} ({fmt(failed.length)})
              </Text>
              <Button variant="link" size="sm" className="h-8 px-0" onPress={() => app.start(saved.plan)}>
                <Text className="font-normal">{t.retryFailed}</Text>
              </Button>
            </View>
            <View className="gap-2.5">
              {failed.slice(0, 200).map((f, i) => (
                <View key={i}>
                  <Text className="text-sm" numberOfLines={1}>
                    {f.name}
                  </Text>
                  <Text className="text-[13px] text-muted-foreground">{f.reason}</Text>
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </Panel>
    </Screen>
  );
}
