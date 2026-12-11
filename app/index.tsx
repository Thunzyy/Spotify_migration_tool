import { Accounts } from '@/components/app/accounts';
import { List, Screen, SectionTitle } from '@/components/app/screen';
import { Count, SelectRow, Tag } from '@/components/app/select-row';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { isCopyable, useApp, type LibraryKey } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import { overallProgress } from '@/lib/transfer-view';
import { previewPlan, type Category } from '@/lib/transfer/plan';
import { cn } from '@/lib/utils';
import { Redirect, useRouter } from 'expo-router';
import { CirclePause } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

const CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];

export default function HomeScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();

  const { source, dest } = app.accounts;
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const bothReady = source.status === 'ready' && dest.status === 'ready' && !sameAccount;

  const selectedCount = React.useMemo(() => {
    if (source.status !== 'ready') return 0;
    const plan = app.preparePlan();
    return plan ? previewPlan(plan).totalItems : 0;
  }, [source.status, app.library, app.categories, app.selectedPlaylistIds]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.clientId) return <Redirect href="/setup" />;

  const playlists = app.library.playlists;
  const interrupted = app.transfer && !app.transfer.report ? overallProgress(app.transfer) : null;
  const choosing = source.status === 'ready' && !sameAccount;
  const stillLoading = app.categories.some((c) => app.library[c as LibraryKey] === undefined && !app.library.failed.includes(c as LibraryKey));

  const count = (c: Category): React.ReactNode => {
    const key = c as LibraryKey;
    if (app.library.failed.includes(key)) return <Text className="text-sm text-destructive">{t.loadFailed}</Text>;
    const items = app.library[key];
    if (!items) return <Skeleton className="h-4 w-10" />;
    const on = app.categories.includes(c);
    if (c === 'playlists') {
      // Same unit as the total: songs of copied playlists, 1 per followed playlist.
      const picked = new Set(app.selectedPlaylistIds);
      const n = (playlists ?? [])
        .filter((pl) => picked.has(pl.id))
        .reduce((sum, pl) => sum + (isCopyable(pl, source.profile!.id) ? (pl.trackCount ?? 0) : 1), 0);
      return <Count muted={!on}>{fmt(n)}</Count>;
    }
    return <Count muted={!on}>{fmt(items.length)}</Count>;
  };

  return (
    <Screen
      title={choosing && dest.status === 'ready' ? t.homeChoose : t.homeConnect}
      bottomBar={
        <View className="flex-row items-center justify-between gap-4">
          <Text className={cn('flex-1 text-sm', choosing && selectedCount ? 'text-foreground' : 'text-muted-foreground')} numberOfLines={2}>
            {sameAccount
              ? t.nextChange
              : source.error === 'refused' || dest.error === 'refused'
                ? t.nextFix(source.error === 'refused' ? 'source' : 'dest')
              : !bothReady
                ? t.nextConnect(source.status === 'ready' ? 'dest' : 'source')
                : selectedCount
                  ? t.selectedItems(selectedCount)
                  : stillLoading
                    ? t.loading
                    : t.nothingSelected}
          </Text>
          <Button size="lg" disabled={!bothReady || !selectedCount} onPress={() => router.push('/review')}>
            <Text>{t.review}</Text>
          </Button>
        </View>
      }>
      {interrupted ? (
        <Alert icon={CirclePause} className="gap-3">
          <AlertDescription>{t.interrupted(interrupted.done, interrupted.total)}</AlertDescription>
          <View className="flex-row gap-2 pb-1.5 pl-6">
            <Button size="sm" onPress={() => router.push('/transfer')}>
              <Text>{t.resume}</Text>
            </Button>
            <Button size="sm" variant="ghost" onPress={app.discard}>
              <Text>{t.discard}</Text>
            </Button>
          </View>
        </Alert>
      ) : null}

      <Accounts />

      {choosing ? (
        <View className="gap-6">
          <View className="gap-2">
            <List>
              {CATEGORIES.map((c, i) => (
                <SelectRow
                  key={c}
                  first={i === 0}
                  checked={app.categories.includes(c)}
                  label={t[c]}
                  aside={
                    c === 'playlists' && playlists?.length ? (
                      <Text className="text-sm text-muted-foreground" numberOfLines={1}>
                        {(() => {
                          const picked = playlists.filter((pl) => app.selectedPlaylistIds.includes(pl.id));
                          const follow = picked.filter((pl) => !isCopyable(pl, source.profile!.id)).length;
                          const tracks = picked
                            .filter((pl) => isCopyable(pl, source.profile!.id))
                            .reduce((sum, pl) => sum + (pl.trackCount ?? 0), 0);
                          return t.playlistSplit(tracks, follow);
                        })()}
                      </Text>
                    ) : null
                  }
                  onToggle={() => app.toggleCategory(c)}>
                  {count(c)}
                </SelectRow>
              ))}
            </List>
          </View>

          {app.categories.includes('playlists') && playlists && playlists.length > 0 ? (
            <View className="gap-2">
              <SectionTitle
                right={
                  <View className="-mr-2 flex-row">
                    <Button variant="ghost" size="sm" className="h-10 px-2" onPress={() => app.setAllPlaylists(true)}>
                      <Text className={cn('font-normal', app.selectedPlaylistIds.length === playlists.length && 'text-muted-foreground')}>
                        {t.selectAll}
                      </Text>
                    </Button>
                    <Button variant="ghost" size="sm" className="h-10 px-2" onPress={() => app.setAllPlaylists(false)}>
                      <Text className={cn('font-normal', app.selectedPlaylistIds.length === 0 && 'text-muted-foreground')}>
                        {t.selectNone}
                      </Text>
                    </Button>
                  </View>
                }>
                {t.playlistsToCopy}
              </SectionTitle>
              <List>
                {playlists.map((pl, i) => {
                  const on = app.selectedPlaylistIds.includes(pl.id);
                  return (
                    <SelectRow
                      key={pl.id}
                      first={i === 0}
                      checked={on}
                      label={pl.name}
                      aside={!isCopyable(pl, source.profile!.id) ? <Tag>{t.followed}</Tag> : null}
                      onToggle={() => app.togglePlaylist(pl.id)}>
                      {pl.trackCount != null ? <Count muted={!on}>{fmt(pl.trackCount)}</Count> : null}
                    </SelectRow>
                  );
                })}
              </List>
            </View>
          ) : null}
        </View>
      ) : null}

      <View className="flex-row items-center gap-1">
        <Text className="text-sm text-muted-foreground">
          Client ID {app.clientId.slice(0, 6)}…{app.clientId.slice(-4)}
        </Text>
        <Button variant="link" size="sm" className="h-10 px-1" onPress={() => router.push('/setup')}>
          <Text className="font-medium text-foreground">{t.changeClientId}</Text>
        </Button>
      </View>
    </Screen>
  );
}
