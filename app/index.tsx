import { Accounts } from '@/components/app/accounts';
import { List, Screen, SectionTitle } from '@/components/app/screen';
import { Cover } from '@/components/app/cover';
import { Count, SelectRow, Tag } from '@/components/app/select-row';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { isCopyable, useApp, type LibraryKey } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import { overallProgress } from '@/lib/transfer-view';
import { previewPlan, type Category } from '@/lib/transfer/plan';
import { cn } from '@/lib/utils';
import { Redirect, useRouter } from 'expo-router';
import { Bookmark, CirclePause, Disc3, Heart, ListMusic, MicVocal, Podcast, type LucideIcon } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';
import { useQuotaText } from '@/lib/use-quota';

const CATEGORIES: Category[] = ['liked', 'playlists', 'albums', 'shows', 'episodes', 'artists'];

/** The glyph Spotify itself uses for each part of a library. */
const CATEGORY_ICONS: Record<Category, LucideIcon> = {
  liked: Heart,
  playlists: ListMusic,
  albums: Disc3,
  shows: Podcast,
  episodes: Bookmark,
  artists: MicVocal,
};

export default function HomeScreen() {
  const { t } = useI18n();
  const app = useApp();
  const quotaText = useQuotaText();
  const router = useRouter();
  const [starting, setStarting] = React.useState(false);

  const { source, dest } = app.accounts;
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const bothReady = source.status === 'ready' && dest.status === 'ready' && !sameAccount;

  const selectedCount = React.useMemo(() => {
    if (source.status !== 'ready') return 0;
    const plan = app.preparePlan();
    return plan ? previewPlan(plan).totalItems : 0;
  }, [source.status, app.library, app.categories, app.selectedPlaylistIds]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!app.clientId || !app.onboarded) return <Redirect href="/setup" />;

  const playlists = app.library.playlists;
  const interrupted = app.transfer && !app.transfer.report ? overallProgress(app.transfer) : null;
  const choosing = source.status === 'ready' && !sameAccount;
  // A ticked category Spotify could not read blocks the plan: say which one.
  const unreadable = app.categories.filter((c) => app.library.failed.includes(c as LibraryKey));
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
    <Screen>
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

      <View className="items-center gap-4">
        <Text
          className={cn('text-center text-sm', bothReady && selectedCount ? 'text-foreground' : 'text-muted-foreground')}
          numberOfLines={2}>
          {sameAccount
            ? t.nextChange
            : source.error === 'refused' || dest.error === 'refused'
              ? t.nextFix(source.error === 'refused' ? 'source' : 'dest')
              : quotaText || source.error === 'quota' || dest.error === 'quota'
                ? (quotaText ?? t.quotaExceeded)
              : source.error === 'limited' || dest.error === 'limited'
                ? t.accountLimited
              : source.status === 'loading' || dest.status === 'loading'
                ? t.loading
              : !bothReady
                ? t.nextConnect(dest.status === 'ready' ? 'source' : 'dest')
                : selectedCount
                  ? dest.profile
                    ? t.toEmail(selectedCount, dest.profile.email ?? dest.profile.displayName)
                    : t.selectedItems(selectedCount)
                  : stillLoading
                    ? t.loading
                    : unreadable.length
                      ? t.unreadable(unreadable.map((c) => t[c].toLowerCase()).join(', '))
                      : t.nothingSelected}
        </Text>
        <Button
          size="lg"
          className="h-12 rounded-full px-10"
          disabled={!bothReady || !selectedCount || starting}
          onPress={() => {
            const plan = app.preparePlan();
            if (!plan) return;
            setStarting(true);
            app.start(plan);
            router.replace('/transfer');
          }}>
          <Text className="text-base font-semibold">{t.start}</Text>
        </Button>
      </View>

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
                  leading={
                    <Icon
                      as={CATEGORY_ICONS[c]}
                      className={cn('size-5', app.categories.includes(c) ? 'text-foreground' : 'text-muted-foreground/60')}
                    />
                  }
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
                    {app.selectedPlaylistIds.length === playlists.length ? (
                      <Button variant="ghost" size="sm" className="h-10 px-2" onPress={() => app.setAllPlaylists(false)}>
                        <Text className="font-medium">{t.selectNone}</Text>
                      </Button>
                    ) : (
                      <Button variant="ghost" size="sm" className="h-10 px-2" onPress={() => app.setAllPlaylists(true)}>
                        <Text className="font-medium">{t.selectAll}</Text>
                      </Button>
                    )}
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
                      leading={<Cover uri={pl.imageUrl} className={cn(!on && 'opacity-50')} />}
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

    </Screen>
  );
}
