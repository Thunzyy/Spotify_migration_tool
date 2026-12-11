import { AccountCard } from '@/components/app/account-card';
import { Screen, SectionTitle } from '@/components/app/screen';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { SelectRow } from '@/components/app/select-row';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { isCopyable, useApp, type LibraryKey } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { overallProgress } from '@/lib/transfer-view';
import type { Category } from '@/lib/transfer/plan';
import { Redirect, useRouter } from 'expo-router';
import { CirclePause } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

const CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];

export default function HomeScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.clientId) return <Redirect href="/setup" />;

  const { source, dest } = app.accounts;
  const sameAccount =
    source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const bothReady = source.status === 'ready' && dest.status === 'ready' && !sameAccount;
  const playlists = app.library.playlists;
  const interrupted = app.transfer && !app.transfer.report ? overallProgress(app.transfer) : null;

  const count = (c: Category): React.ReactNode => {
    const key = c as LibraryKey;
    if (app.library.failed.includes(key)) return <Text className="text-sm text-destructive">{t.networkError}</Text>;
    const items = app.library[key];
    if (!items) return <Skeleton className="h-4 w-10" />;
    if (c === 'playlists')
      return (
        <Text className="text-sm tabular-nums text-muted-foreground">
          {t.playlistsSelected(app.selectedPlaylistIds.length, items.length)}
        </Text>
      );
    return <Text className="text-sm tabular-nums text-muted-foreground">{new Intl.NumberFormat().format(items.length)}</Text>;
  };

  const anythingSelected = app.categories.some((c) =>
    c === 'playlists' ? app.selectedPlaylistIds.length > 0 : (app.library[c as LibraryKey]?.length ?? 0) > 0
  );

  return (
    <Screen
      footer={
        <Button variant="link" size="sm" className="self-center" onPress={() => router.push('/setup')}>
          <Text className="text-muted-foreground">{t.changeClientId}</Text>
        </Button>
      }>
      {interrupted ? (
        <Alert icon={CirclePause} className="gap-3">
          <AlertDescription>{t.interrupted(interrupted.done, interrupted.total)}</AlertDescription>
          <View className="flex-row gap-2">
            <Button size="sm" onPress={() => router.push('/transfer')}>
              <Text>{t.resume}</Text>
            </Button>
            <Button size="sm" variant="ghost" onPress={app.discard}>
              <Text>{t.discard}</Text>
            </Button>
          </View>
        </Alert>
      ) : null}

      <View className="gap-3 sm:flex-row">
        <AccountCard
          label={t.from}
          account={source}
          onConnect={() => app.connect('source')}
          onDisconnect={() => app.disconnect('source')}
        />
        <AccountCard
          label={t.to}
          account={dest}
          hint={source.status === 'ready' ? t.switchAccountHint : undefined}
          invalid={sameAccount}
          onConnect={() => app.connect('dest')}
          onDisconnect={() => app.disconnect('dest')}
        />
      </View>
      {sameAccount ? <Text className="-mt-3 text-sm text-destructive">{t.sameAccount}</Text> : null}

      {source.status === 'ready' ? (
        <View className="gap-3">
          <SectionTitle>{t.whatToCopy}</SectionTitle>
          <View className="rounded-xl border border-border bg-card">
            {CATEGORIES.map((c, i) => {
              const on = app.categories.includes(c);
              return (
                <SelectRow key={c} first={i === 0} checked={on} label={t[c]} onToggle={() => app.toggleCategory(c)}>
                  {count(c)}
                </SelectRow>
              );
            })}
          </View>
        </View>
      ) : null}

      {source.status === 'ready' && app.categories.includes('playlists') && playlists && playlists.length > 0 ? (
        <View className="gap-3">
          <SectionTitle
            right={
              <View className="flex-row">
                <Button variant="ghost" size="sm" onPress={() => app.setAllPlaylists(true)}>
                  <Text>{t.selectAll}</Text>
                </Button>
                <Button variant="ghost" size="sm" onPress={() => app.setAllPlaylists(false)}>
                  <Text>{t.selectNone}</Text>
                </Button>
              </View>
            }>
            {t.playlists}
          </SectionTitle>
          <View className="rounded-xl border border-border bg-card">
            {playlists.map((pl, i) => {
              const on = app.selectedPlaylistIds.includes(pl.id);
              const follow = !isCopyable(pl, source.profile!.id);
              return (
                <SelectRow
                  key={pl.id}
                  dense
                  first={i === 0}
                  checked={on}
                  label={pl.name}
                  onToggle={() => app.togglePlaylist(pl.id)}>
                  {follow ? <Text className="text-xs text-muted-foreground">{t.followed}</Text> : null}
                  {pl.trackCount != null ? (
                    <Text className="w-24 text-right text-sm tabular-nums text-muted-foreground">
                      {t.tracks(pl.trackCount)}
                    </Text>
                  ) : null}
                </SelectRow>
              );
            })}
          </View>
        </View>
      ) : null}

      {source.status === 'ready' ? (
        <View className="items-end gap-2">
          <Button
            size="lg"
            className="w-full sm:w-auto"
            disabled={!bothReady || !anythingSelected}
            onPress={() => router.push('/review')}>
            <Text>{t.review}</Text>
          </Button>
          {bothReady && !anythingSelected ? (
            <Text className="text-sm text-muted-foreground">{t.nothingSelected}</Text>
          ) : null}
        </View>
      ) : null}
    </Screen>
  );
}
