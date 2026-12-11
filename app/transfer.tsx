import { Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { overallProgress, stepTitle, stepTotal } from '@/lib/transfer-view';
import { cn } from '@/lib/utils';
import { Redirect, useRouter } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

export default function TransferScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();

  if (!app.ready) return <Screen>{null}</Screen>;
  const saved = app.transfer;
  if (!saved) return <Redirect href="/" />;

  const report = saved.report;
  const { done, total } = overallProgress(saved);
  const percent = total ? Math.round((done / total) * 100) : 100;
  const running = app.run.phase === 'running';
  const nf = new Intl.NumberFormat();

  if (report) {
    const failed = report.steps.flatMap((s) => s.failed.map((f) => ({ ...f, step: stepTitle(s, t) })));
    return (
      <Screen>
        <View className="gap-6 rounded-xl border border-border bg-card p-5 sm:p-6">
          <View className="gap-1">
            <Text className="text-2xl font-semibold tracking-tight">{t.doneTitle}</Text>
            <Text className="text-muted-foreground">
              {[t.added(report.totals.added), t.alreadyThere(report.totals.alreadyThere), report.totals.failed ? t.failed(report.totals.failed) : null]
                .filter(Boolean)
                .join(' · ')}
            </Text>
          </View>

          <View className="rounded-lg border border-border">
            {report.steps.map((s, i) => (
              <View key={s.stepId} className={cn('flex-row items-center gap-3 px-4 py-2.5', i > 0 && 'border-t border-border')}>
                <Text className="min-w-0 flex-1" numberOfLines={1}>
                  {stepTitle(s, t)}
                </Text>
                <Text className="text-sm tabular-nums text-muted-foreground">
                  {nf.format(s.added + s.alreadyThere)}
                </Text>
                {s.failed.length ? (
                  <Text className="text-sm tabular-nums text-destructive">{t.failed(s.failed.length)}</Text>
                ) : null}
              </View>
            ))}
          </View>

          {failed.length ? (
            <View className="gap-2">
              <Text className="font-semibold">{t.notTransferred}</Text>
              <View className="gap-1.5">
                {failed.slice(0, 200).map((f, i) => (
                  <Text key={i} className="text-sm text-muted-foreground" numberOfLines={2}>
                    {(f.name ?? f.uri ?? f.step) + ': ' + f.message}
                  </Text>
                ))}
              </View>
            </View>
          ) : null}

          <Button
            className="self-end"
            onPress={async () => {
              await app.discard();
              router.replace('/');
            }}>
            <Text>{t.finish}</Text>
          </Button>
        </View>
      </Screen>
    );
  }

  const currentStep = saved.plan.steps.find((s) => saved.progress[s.id]?.status === 'running');

  return (
    <Screen>
      <View className="gap-6 rounded-xl border border-border bg-card p-5 sm:p-6">
        <View className="gap-1">
          <Text className="text-2xl font-semibold tracking-tight">{running ? t.running : t.stoppedTitle}</Text>
          {running ? <Text className="text-muted-foreground">{t.keepOpen}</Text> : null}
        </View>

        <View className="gap-2">
          <View className="flex-row items-baseline justify-between">
            <Text className="text-3xl font-semibold tabular-nums">{percent} %</Text>
            <Text className="text-sm tabular-nums text-muted-foreground">
              {nf.format(done)} / {nf.format(total)}
            </Text>
          </View>
          <Progress value={percent} className="h-2" indicatorClassName="bg-brand" />
          <Text className="text-sm text-muted-foreground" numberOfLines={1}>
            {running && currentStep ? `${stepTitle(currentStep, t)}${app.run.current ? ': ' + app.run.current : ''}` : ' '}
          </Text>
        </View>

        <View className="rounded-lg border border-border">
          {saved.plan.steps.map((step, i) => {
            const p = saved.progress[step.id];
            const stTotal = stepTotal(step, saved);
            const isRunning = p?.status === 'running';
            const isDone = p?.status === 'done';
            return (
              <View key={step.id} className={cn('gap-2 px-4 py-2.5', i > 0 && 'border-t border-border')}>
                <View className="flex-row items-center gap-3">
                  <Text
                    className={cn('min-w-0 flex-1', !isRunning && !isDone && 'text-muted-foreground', isRunning && 'font-medium')}
                    numberOfLines={1}>
                    {stepTitle(step, t)}
                  </Text>
                  <Text className="text-sm tabular-nums text-muted-foreground">
                    {isDone ? t.done : p ? `${nf.format(Math.min(p.done, stTotal))} / ${nf.format(stTotal)}` : t.waiting}
                  </Text>
                </View>
                {isRunning && stTotal > 1 ? (
                  <Progress value={stTotal ? (p.done / stTotal) * 100 : 0} className="h-1" />
                ) : null}
              </View>
            );
          })}
        </View>

        <View className="flex-row justify-end gap-2">
          {running ? (
            <Button variant="outline" onPress={app.pause}>
              <Text>{t.pause}</Text>
            </Button>
          ) : (
            <>
              <Button variant="ghost" onPress={() => router.replace('/')}>
                <Text>{t.back}</Text>
              </Button>
              <Button onPress={app.resume}>
                <Text>{t.resume}</Text>
              </Button>
            </>
          )}
        </View>
      </View>
    </Screen>
  );
}
