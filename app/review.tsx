import { List, Panel, Screen } from '@/components/app/screen';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import { previewPlan } from '@/lib/transfer/plan';
import type { Profile } from '@/lib/transfer/types';
import { cn } from '@/lib/utils';
import { Redirect, useRouter } from 'expo-router';
import { ArrowRight } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

function Who({ label, profile }: { label: string; profile?: Profile }) {
  return (
    <View className="min-w-0 flex-1 gap-2">
      <Text className="text-sm text-muted-foreground">{label}</Text>
      <View className="flex-row items-center gap-3">
        <Avatar alt={profile?.displayName ?? ''} className="size-9">
          {profile?.imageUrl ? <AvatarImage source={{ uri: profile.imageUrl }} /> : null}
          <AvatarFallback>
            <Text className="text-sm font-medium">{profile?.displayName?.[0]?.toUpperCase()}</Text>
          </AvatarFallback>
        </Avatar>
        <View className="min-w-0 flex-1">
          <Text className="font-medium" numberOfLines={1}>
            {profile?.displayName}
          </Text>
          {profile?.email ? (
            <Text className="text-sm text-muted-foreground" numberOfLines={1}>
              {profile.email}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

export default function ReviewScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const [starting, setStarting] = React.useState(false);
  const plan = React.useMemo(() => (app.ready ? app.preparePlan() : null), [app.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!plan || plan.steps.length === 0) return <Redirect href="/" />;

  const p = previewPlan(plan);
  const rows = (
    [
      [t.liked, p.liked.toAdd, p.liked.skippedLocal ? t.reviewLocal(p.liked.skippedLocal) : undefined],
      [t.playlistTracks(p.playlists.toCopy), p.playlists.tracksToCopy],
      [t.followedPlaylists, p.playlists.toFollow, t.reviewFollowedNote(p.playlists.toFollow)],
      [t.albums, p.albums.toAdd],
      [t.shows, p.shows.toAdd],
      [t.episodes, p.episodes.toAdd],
      [t.artists, p.artists.toAdd],
    ] as [string, number, string?][]
  ).filter(([, n]) => n > 0);

  return (
    <Screen
      title={t.reviewTitle}
      bottomBar={
        <View className="flex-row items-center justify-end gap-2">
          {app.accounts.dest.profile?.email ? (
            <Text className="hidden flex-1 text-sm text-muted-foreground sm:flex" numberOfLines={1}>
              {t.toEmail(p.totalItems, app.accounts.dest.profile.email)}
            </Text>
          ) : null}
          <Button size="lg" variant="ghost" onPress={() => router.back()}>
            <Text>{t.back}</Text>
          </Button>
          <Button
            size="lg"
            disabled={starting}
            onPress={() => {
              setStarting(true);
              app.start(plan);
              router.replace('/transfer');
            }}>
            <Text>{t.start}</Text>
          </Button>
        </View>
      }>
      <Panel>
        <List className="flex-row items-end gap-3 p-4 sm:gap-5 sm:p-5">
          <Who label={t.from} profile={app.accounts.source.profile} />
          <Icon as={ArrowRight} className="mb-2 size-5 text-muted-foreground" />
          <Who label={t.to} profile={app.accounts.dest.profile} />
        </List>

        <List>
          {rows.map(([label, n, note], i) => (
            <View key={label} className={cn('min-h-12 flex-row items-center gap-4 px-4 py-2.5 sm:px-5', i > 0 && 'border-t border-border')}>
              <View className="flex-1 gap-0.5">
                <Text className="text-[15px]">{label}</Text>
                {note ? <Text className="text-sm text-muted-foreground">{note}</Text> : null}
              </View>
              <Text className="text-[15px] tabular-nums text-muted-foreground">{fmt(n)}</Text>
            </View>
          ))}
          <View className="min-h-12 flex-row items-center border-t border-border bg-secondary/40 px-4 py-2.5 sm:px-5">
            <Text className="flex-1 text-base font-semibold">{t.total}</Text>
            <Text className="text-base font-semibold tabular-nums">{fmt(p.totalItems)}</Text>
          </View>
        </List>
      </Panel>
    </Screen>
  );
}
