import { initials } from '@/components/app/accounts';
import { DailySync } from '@/components/app/daily';
import { BatchControls } from '@/components/app/batch-controls';
import { validBatches, type BatchOptions } from '@/lib/transfer/batches';
import { List, Panel, Screen, SectionTitle } from '@/components/app/screen';
import { CLIENT_ID, ClientIdField, SetupSteps } from '@/components/app/spotify-app';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n, type Lang } from '@/lib/i18n';
import type { Role } from '@/lib/spotify/auth';
import { cn } from '@/lib/utils';
import { Navigate } from 'react-router-dom';
import * as React from 'react';

export default function SettingsScreen() {
  const { t, lang, setLang } = useI18n();
  const app = useApp();
  const [draft, setDraft] = React.useState<BatchOptions>();
  const [value, setValue] = React.useState(app.clientId ?? '');
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => setValue(app.clientId ?? ''), [app.clientId]);

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.clientId) return <Navigate replace to="/setup" />;

  const busy = app.run.phase === 'running' || app.run.phase === 'stopping';
  const trimmed = value.trim();
  const valid = CLIENT_ID.test(trimmed);
  const changed = trimmed !== app.clientId;
  const showError = changed && trimmed.length >= 32 && !valid;

  const save = async () => {
    if (!valid || !changed || busy) return;
    await app.setClientId(trimmed);
    setSaved(true);
    setTimeout(() => setSaved(false), 1500);
  };

  return (
    <Screen>
      <Panel>
        <DailySync settings />
        <BatchControls value={draft ?? app.batches} onChange={(option) => {
          setDraft(option);
          if (validBatches(option)) app.setBatches(option);
        }} />
        <div className="gap-2">
          <SectionTitle>{t.settingsApp}</SectionTitle>
          <div className="gap-7 rounded-xl border border-border bg-card p-5 sm:p-6">
            <SetupSteps />
            <div className="gap-2">
              <ClientIdField value={value} onChange={setValue} onSubmit={save} invalid={showError} disabled={busy}>
                <Button disabled={!valid || !changed || busy} onClick={save}>
                  <Text>{saved ? t.saved : t.save}</Text>
                </Button>
              </ClientIdField>
              <Text className={cn('text-sm', showError ? 'text-destructive' : 'text-muted-foreground')}>
                {busy ? t.busyTransfer : showError ? t.clientIdInvalid : t.clientIdChangeNote}
              </Text>
            </div>
          </div>
        </div>

        <div className="gap-2">
          <SectionTitle>{t.settingsAccounts}</SectionTitle>
          <List>
            <AccountLine role="source" busy={busy} />
            <AccountLine role="dest" busy={busy} />
          </List>
        </div>

        <div className="gap-2">
          <SectionTitle>{t.language}</SectionTitle>
          <div className="flex-row gap-2" role="radiogroup" aria-label={t.language}>
            {(['fr', 'en'] as Lang[]).map((l) => (
              <Button
                key={l}
                variant={lang === l ? 'secondary' : 'outline'}
                role="radio"
                aria-checked={lang === l}
                onClick={() => setLang(l)}
                className={cn(lang === l && 'border border-foreground/30')}>
                <Text className={lang === l ? 'font-semibold' : 'font-normal text-muted-foreground'}>
                  {l === 'fr' ? 'Français' : 'English'}
                </Text>
              </Button>
            ))}
          </div>
        </div>
      </Panel>
    </Screen>
  );
}

function AccountLine({ role, busy }: { role: Role; busy: boolean }) {
  const { t } = useI18n();
  const app = useApp();
  const account = app.accounts[role];
  const profile = account.status === 'ready' ? account.profile : undefined;
  return (
    <div className={cn('min-h-16 flex-row items-center gap-3 px-4 py-3 sm:px-5', role === 'dest' && 'border-t border-border')}>
      <Avatar alt={profile?.displayName ?? ''} src={profile?.imageUrl} className="size-10">
          <Text className="text-sm font-medium">{profile ? initials(profile.displayName) : ''}</Text>
      </Avatar>
      <div className="min-w-0 flex-1">
        <Text className="text-sm text-muted-foreground">{role === 'source' ? t.sourceAccount : t.destAccount}</Text>
        <Text className={cn('font-medium', !profile && 'text-muted-foreground')} truncate>
          {profile ? profile.displayName : t.notConnected}
        </Text>
        {profile ? (
          <Text className="break-all text-sm text-muted-foreground">
            {profile.email ?? t.spotifyId(profile.id)}
          </Text>
        ) : null}
      </div>
      {profile ? (
        <Button size="sm" variant="outline" disabled={busy} onClick={() => app.disconnect(role)}>
          <Text>{t.disconnect}</Text>
        </Button>
      ) : (
        <Button size="sm" disabled={busy} onClick={() => app.connect(role)}>
          <Text>{t.connect}</Text>
        </Button>
      )}
    </div>
  );
}
