import { List, Screen, SectionTitle } from '@/components/app/screen';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n, fmt } from '@/lib/i18n';
import { stepTitle } from '@/lib/transfer-view';
import { cn } from '@/lib/utils';
import { Navigate } from 'react-router-dom';

export default function ActivityScreen() {
  const { t } = useI18n();
  const app = useApp();
  const saved = app.transfer;
  if (!app.ready) return <Screen>{null}</Screen>;
  if (!saved) return <Navigate replace to="/" />;
  if (!app.activity.length) {
    const report = saved.report;
    return (
      <Screen>
        {report ? (
          <div className="gap-2">
            <SectionTitle>{t.transferSummary}</SectionTitle>
            <List>
              {report.steps.map((step, i) => (
                <div
                  key={step.stepId}
                  className={cn('gap-1 px-4 py-3', i > 0 && 'border-t border-border')}>
                  <Text truncate>{stepTitle(step, t)}</Text>
                  <Text className="text-sm text-muted-foreground">
                    {[
                      `${t.statAdded} ${fmt(step.added)}`,
                      `${t.statAlready} ${fmt(step.alreadyThere)}`,
                      `${t.statFailed} ${fmt(step.failed.length)}`,
                    ].join('  ·  ')}
                  </Text>
                </div>
              ))}
            </List>
          </div>
        ) : (
          <Text className="py-8 text-center text-muted-foreground">{t.noActivity}</Text>
        )}
      </Screen>
    );
  }
  const titles = new Map(saved.plan.steps.map((s) => [s.id, stepTitle(s, t)]));
  const time = (at: number) =>
    new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return (
    <Screen>
      <List>
        {app.activity.map((a, i) => {
          const where = titles.get(a.stepId) ?? '';
          const title =
            a.kind === 'step-done'
              ? where
              : (a.name ?? (a.kind === 'added' && a.count ? t.actTracks(a.count) : where));
          const what =
            a.kind === 'added'
              ? t.actAdded
              : a.kind === 'already'
                ? t.actAlready
                : a.kind === 'failed'
                  ? t.actFailed
                  : t.actStepDone;
          return (
            <div
              key={`${a.at}-${i}`}
              className={cn(
                'flex-row items-center gap-3 px-4 py-2 sm:px-5',
                i > 0 && 'border-t border-border'
              )}>
              <div className="min-w-0 flex-1">
                <Text className="text-sm" truncate>
                  {title}
                </Text>
                <Text className="text-[13px] text-muted-foreground" truncate>
                  <Text
                    className={cn(
                      'text-[13px]',
                      a.kind === 'failed'
                        ? 'text-destructive'
                        : a.kind === 'added' || a.kind === 'step-done'
                          ? 'text-primary'
                          : 'text-muted-foreground'
                    )}>
                    {what}
                  </Text>
                  {a.kind !== 'step-done' && title !== where ? `  ·  ${where}` : ''}
                </Text>
              </div>
              <Text className="text-[13px] tabular-nums text-muted-foreground">{time(a.at)}</Text>
            </div>
          );
        })}
      </List>
    </Screen>
  );
}
