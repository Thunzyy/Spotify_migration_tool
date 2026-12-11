import { initials } from '@/components/app/accounts';
import { List, Panel, Screen, SectionTitle } from '@/components/app/screen';
import { CLIENT_ID, ClientIdField, SetupSteps } from '@/components/app/spotify-app';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n, type Lang } from '@/lib/i18n';
import type { Role } from '@/lib/spotify/auth';
import { cn } from '@/lib/utils';
import { Redirect } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

export default function SettingsScreen() {
  const { t, lang, setLang } = useI18n();
  const app = useApp();
  const [value, setValue] = React.useState(app.clientId ?? '');
  const [saved, setSaved] = React.useState(false);
  React.useEffect(() => setValue(app.clientId ?? ''), [app.clientId]);

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.clientId) return <Redirect href="/setup" />;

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
    <Screen title={t.settingsTitle}>
      <Panel>
        <View className="gap-2">
          <SectionTitle>{t.settingsApp}</SectionTitle>
          <View className="gap-7 rounded-xl border border-border bg-card p-5 sm:p-6">
            <View className="gap-2">
              <ClientIdField value={value} onChange={setValue} onSubmit={save} invalid={showError} disabled={busy}>
                <Button disabled={!valid || !changed || busy} onPress={save}>
                  <Text>{saved ? t.saved : t.save}</Text>
                </Button>
              </ClientIdField>
              <Text className={cn('text-sm', showError ? 'text-destructive' : 'text-muted-foreground')}>
                {busy ? t.busyTransfer : showError ? t.clientIdInvalid : t.clientIdChangeNote}
              </Text>
            </View>
            <SetupSteps />
          </View>
        </View>

        <View className="gap-2">
          <SectionTitle>{t.settingsAccounts}</SectionTitle>
          <List>
            <AccountLine role="source" busy={busy} />
            <AccountLine role="dest" busy={busy} />
          </List>
        </View>

        <View className="gap-2">
          <SectionTitle>{t.language}</SectionTitle>
          <View className="flex-row gap-2" role="radiogroup" aria-label={t.language}>
            {(['fr', 'en'] as Lang[]).map((l) => (
              <Button
                key={l}
                variant={lang === l ? 'secondary' : 'outline'}
                role="radio"
                aria-checked={lang === l}
                onPress={() => setLang(l)}
                className={cn(lang === l && 'border border-foreground/30')}>
                <Text className={lang === l ? 'font-semibold' : 'font-normal text-muted-foreground'}>
                  {l === 'fr' ? 'Français' : 'English'}
                </Text>
              </Button>
            ))}
          </View>
        </View>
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
    <View className={cn('min-h-16 flex-row items-center gap-3 px-4 py-3 sm:px-5', role === 'dest' && 'border-t border-border')}>
      <Avatar alt={profile?.displayName ?? ''} className="size-10">
        {profile?.imageUrl ? <AvatarImage source={{ uri: profile.imageUrl }} /> : null}
        <AvatarFallback>
          <Text className="text-sm font-medium">{profile ? initials(profile.displayName) : ''}</Text>
        </AvatarFallback>
      </Avatar>
      <View className="min-w-0 flex-1">
        <Text className="text-sm text-muted-foreground">{role === 'source' ? t.sourceAccount : t.destAccount}</Text>
        <Text className={cn('font-medium', !profile && 'text-muted-foreground')} numberOfLines={1}>
          {profile ? profile.displayName : t.notConnected}
        </Text>
        {profile ? (
          <Text className="break-all text-sm text-muted-foreground" selectable>
            {profile.email ?? t.spotifyId(profile.id)}
          </Text>
        ) : null}
      </View>
      {profile ? (
        <Button size="sm" variant="outline" disabled={busy} onPress={() => app.disconnect(role)}>
          <Text>{t.disconnect}</Text>
        </Button>
      ) : (
        <Button size="sm" disabled={busy} onPress={() => app.connect(role)}>
          <Text>{t.connect}</Text>
        </Button>
      )}
    </View>
  );
}
