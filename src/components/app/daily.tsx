import { hasLauncher } from '@/lib/runtime';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { sessionFor } from '@/lib/spotify/auth';
import { dailyCommand, type DailyStatus } from '@/lib/transfer/job';
import {
  defaultSchedule,
  nextDaily,
  validSchedule,
  type ScheduleOptions,
} from '@/lib/transfer/schedule';
import { useNavigate } from 'react-router-dom';
import { SectionTitle } from './screen';
import * as React from 'react';

export function DailySync({
  onBusy,
  settings = false,
}: {
  onBusy?: (busy: boolean) => void;
  settings?: boolean;
}) {
  const { lang, t } = useI18n();
  const router = useNavigate();
  const fr = lang === 'fr';
  const { accounts, clientId, transfer, quotaUntil, run } = useApp();
  const [daily, setDaily] = React.useState<DailyStatus | null>();
  const [options, setOptions] = React.useState(defaultSchedule);
  const [draft, setDraft] = React.useState<ScheduleOptions>();
  const [saved, setSaved] = React.useState(false);
  const value = draft ?? options;
  const valid = validSchedule(value);
  const dirty = value.time !== options.time || value.days.join() !== options.days.join();
  function update(data: Awaited<ReturnType<typeof dailyCommand>>) {
    setDaily(data.daily);
    setOptions(data.options);
  }
  const [saving, setSaving] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  const source = accounts.source.profile?.id;
  const dest = accounts.dest.profile?.id;
  React.useEffect(() => {
    if (!hasLauncher || saving) return;
    let live = true;
    const poll = () =>
      dailyCommand('daily').then(
        (data) => {
          if (live) update(data);
        },
        () => {
          if (live) setDaily(undefined);
        }
      );
    void poll();
    const timer = setInterval(poll, 15000);
    return () => {
      live = false;
      clearInterval(timer);
    };
  }, [source, dest, saving]);
  React.useEffect(() => {
    onBusy?.(!!daily?.running);
  }, [daily?.running, onBusy]);
  if (daily === undefined) return null;
  const eligible =
    transfer?.report &&
    source === transfer.sourceId &&
    dest === transfer.destId &&
    transfer.plan.steps.some((step) => step.kind !== 'playlist-follow');
  if (!settings && !daily && (!source || !dest || source === dest)) return null;
  const date = (at: number) =>
    new Date(at).toLocaleString(lang, {
      timeZone: 'Europe/Paris',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  async function submit(action: 'save' | 'toggle') {
    setSaving(true);
    setFailed(false);
    setSaved(false);
    try {
      if (action === 'save' || (!daily && dirty)) {
        update(await dailyCommand('configureDaily', value));
        setDraft(undefined);
        if (action === 'save') {
          setSaved(true);
          return;
        }
      }
      if (daily) update(await dailyCommand('disableDaily'));
      else if (eligible && transfer && clientId) {
        const [from, to] = await Promise.all([sessionFor('source'), sessionFor('dest')]);
        if (!from || !to) throw new Error('Session');
        update(
          await dailyCommand('enableDaily', {
            saved: transfer,
            clientId,
            source: from,
            dest: to,
            notBefore: Math.max(quotaUntil ?? 0, run.waitUntil ?? 0),
          })
        );
      }
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }
  const waiting = daily && daily.notBefore > Date.now();
  const description = !daily
    ? eligible
      ? fr
        ? 'Copier les nouveautés du dernier transfert, sans suppression.'
        : 'Copy new items from the last transfer without deleting anything.'
      : fr
        ? 'Activation disponible après un transfert.'
        : 'Available after a transfer.'
    : daily.error === 'expired'
      ? fr
        ? 'Reconnecte les comptes pour réactiver la synchronisation.'
        : 'Reconnect both accounts to reactivate sync.'
      : waiting
        ? (fr ? 'Quota Spotify · Reprise le ' : 'Spotify limit · Resumes ') + date(daily.notBefore)
        : daily.running
          ? fr
            ? 'Synchronisation en cours…'
            : 'Syncing…'
          : (daily.error
              ? fr
                ? 'Synchronisation incomplète · Nouvel essai le '
                : 'Incomplete sync · Retry '
              : fr
                ? 'Prochaine synchronisation le '
                : 'Next sync ') + date(daily.next);
  const title = fr ? 'Synchronisation' : 'Sync';
  const dayName = (day: number, weekday: 'short' | 'long') =>
    new Date(Date.UTC(2026, 0, 4 + day))
      .toLocaleDateString(lang, { weekday, timeZone: 'UTC' })
      .replace('.', '');
  const summary =
    options.days.length === 7
      ? fr
        ? 'Tous les jours'
        : 'Every day'
      : options.days.map((day) => dayName(day, 'short')).join(', ');
  const edit = (next: ScheduleOptions) => {
    setDraft(next);
    setSaved(false);
    setFailed(false);
  };
  const status = (
    <div className="min-w-[210px] flex-1 gap-1">
      {!settings ? (
        <Text className="font-semibold">
          {title} · {summary} · {options.time} Paris
        </Text>
      ) : null}
      <Text className="text-sm text-muted-foreground" aria-live="polite">
        {description}
      </Text>
      {daily && (source !== daily.sourceId || dest !== daily.destId) ? (
        <Text className="text-sm">
          {daily.sourceId} → {daily.destId}
        </Text>
      ) : null}
      {daily?.last ? (
        <Text className="text-sm text-muted-foreground">
          {fr ? 'Dernière réussite le ' : 'Last success '}
          {date(daily.last)}
          {!daily.running && !daily.error ? ' · +' + daily.added : ''}
        </Text>
      ) : null}
      {failed ? (
        <Text className="text-sm text-destructive">
          {fr ? 'Modification impossible. Réessaie.' : 'Unable to save. Try again.'}
        </Text>
      ) : null}
    </div>
  );
  if (!settings)
    return (
      <div className="flex-row flex-wrap items-center justify-between gap-3 rounded-xl border border-border px-4 py-3">
        {status}
        <Button variant="outline" onClick={() => router('/settings')}>
          <Text>{fr ? 'Configurer' : 'Configure'}</Text>
        </Button>
      </div>
    );
  const timeLabel = fr ? 'Heure de Paris' : 'Paris time';
  return (
    <div className="gap-2">
      <SectionTitle
        right={
          <Text
            className={
              daily ? 'text-sm font-semibold text-primary' : 'text-sm text-muted-foreground'
            }>
            {daily ? (fr ? 'Activée' : 'Enabled') : fr ? 'Désactivée' : 'Disabled'}
          </Text>
        }>
        {title}
      </SectionTitle>
      <div className="gap-4 rounded-xl border border-border bg-card p-4 sm:p-5">
        <div className="flex-row flex-wrap items-center justify-between gap-2">
          <Text className="font-medium">{timeLabel}</Text>
          <input
            type="time"
            aria-label={timeLabel}
            value={value.time}
            disabled={saving}
            style={{
              colorScheme: 'dark',
              color: '#fff',
              background: '#181818',
              border: '1px solid #444',
              borderRadius: 8,
              padding: '8px 12px',
              fontSize: 16,
              fontFamily: 'inherit',
              minHeight: 42,
            }}
            onChange={(event) => edit({ ...value, time: event.target.value })}
          />
        </div>
        <div className="gap-2">
          <div className="flex-row flex-wrap items-center justify-between">
            <Text className="font-medium">{fr ? 'Jours de synchronisation' : 'Sync days'}</Text>
            <Button
              size="sm"
              variant="ghost"
              disabled={saving || value.days.length === 7}
              onClick={() => edit({ ...value, days: defaultSchedule.days })}>
              <Text>{fr ? 'Tous les jours' : 'Every day'}</Text>
            </Button>
          </div>
          <div className="flex-row gap-1 sm:gap-2">
            {defaultSchedule.days.map((day) => {
              const selected = value.days.includes(day);
              return (
                <Button
                  key={day}
                  role="checkbox"
                  aria-label={dayName(day, 'long')}
                  aria-checked={selected}
                  variant={selected ? 'secondary' : 'outline'}
                  disabled={saving}
                  className={
                    'h-11 min-w-0 flex-1 px-0 sm:px-0 ' +
                    (selected ? 'border-2 border-primary/70' : '')
                  }
                  onClick={() =>
                    edit({
                      ...value,
                      days: selected
                        ? value.days.filter((d) => d !== day)
                        : [...value.days, day].sort(),
                    })
                  }>
                  <Text
                    className={
                      selected ? 'text-sm font-bold' : 'text-sm font-normal text-muted-foreground'
                    }>
                    {dayName(day, 'short')}
                  </Text>
                </Button>
              );
            })}
          </div>
          {!valid ? (
            <Text className="text-sm text-destructive">
              {value.days.length
                ? fr
                  ? 'Indique une heure valide.'
                  : 'Enter a valid time.'
                : fr
                  ? 'Choisis au moins un jour.'
                  : 'Select at least one day.'}
            </Text>
          ) : dirty && !waiting && !daily?.running ? (
            <Text className="text-sm text-muted-foreground">
              {(fr ? 'Premier créneau le ' : 'First slot ') + date(nextDaily(Date.now(), value))}
            </Text>
          ) : null}
        </div>
        <div className="flex-row flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
          {status}
          <div className="flex-row flex-wrap gap-2">
            {daily || eligible ? (
              <Button
                variant={daily ? 'outline' : 'default'}
                disabled={saving || (!daily && !valid)}
                onClick={() => submit('toggle')}>
                <Text>{daily ? (fr ? 'Désactiver' : 'Disable') : fr ? 'Activer' : 'Enable'}</Text>
              </Button>
            ) : null}
            {dirty || saved ? (
              <Button
                variant={!daily && eligible ? 'outline' : 'default'}
                disabled={saving || !valid || !dirty}
                onClick={() => submit('save')}>
                <Text>{saved && !dirty ? t.saved : t.save}</Text>
              </Button>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
