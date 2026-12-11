import { Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { previewPlan } from '@/lib/transfer/plan';
import type { Profile } from '@/lib/transfer/types';
import { Redirect, useRouter } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

function Who({ label, profile }: { label: string; profile?: Profile }) {
  return (
    <View className="min-w-0 flex-1 gap-0.5">
      <Text className="text-sm text-muted-foreground">{label}</Text>
      <Text className="font-medium" numberOfLines={1}>
        {profile?.displayName}
      </Text>
      {profile?.email ? (
        <Text className="text-sm text-muted-foreground" numberOfLines={1}>
          {profile.email}
        </Text>
      ) : null}
    </View>
  );
}

export default function ReviewScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const plan = React.useMemo(() => (app.ready ? app.preparePlan() : null), [app.ready]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!app.ready) return <Screen>{null}</Screen>;
  if (!plan || plan.steps.length === 0) return <Redirect href="/" />;

  const p = previewPlan(plan);
  const lines: string[] = [];
  if (app.categories.includes('liked') && p.liked.toAdd) lines.push(t.reviewLiked(p.liked.toAdd));
  if (p.playlists.toCopy) lines.push(t.reviewCopied(p.playlists.toCopy));
  if (p.playlists.toFollow) lines.push(t.reviewFollowed(p.playlists.toFollow));
  if (p.albums.toAdd) lines.push(t.reviewAlbums(p.albums.toAdd));
  if (p.shows.toAdd) lines.push(t.reviewShows(p.shows.toAdd));
  if (p.episodes.toAdd) lines.push(t.reviewEpisodes(p.episodes.toAdd));
  if (p.artists.toAdd) lines.push(t.reviewArtists(p.artists.toAdd));

  return (
    <Screen>
      <View className="gap-6 rounded-xl border border-border bg-card p-5 sm:p-6">
        <Text className="text-2xl font-semibold tracking-tight">{t.reviewTitle}</Text>

        <View className="flex-row gap-4 rounded-lg border border-border p-4">
          <Who label={t.from} profile={app.accounts.source.profile} />
          <View className="w-px bg-border" />
          <Who label={t.to} profile={app.accounts.dest.profile} />
        </View>

        <View className="gap-2.5">
          {lines.map((line) => (
            <Text key={line} className="text-base">
              {line}
            </Text>
          ))}
        </View>

        {p.playlists.toFollow || p.liked.skippedLocal ? (
          <View className="gap-1.5">
            {p.playlists.toFollow ? <Text className="text-sm text-muted-foreground">{t.reviewFollowedWhy}</Text> : null}
            {p.liked.skippedLocal ? (
              <Text className="text-sm text-muted-foreground">{t.reviewLocal(p.liked.skippedLocal)}</Text>
            ) : null}
          </View>
        ) : null}

        <View className="flex-row justify-end gap-2">
          <Button variant="outline" onPress={() => router.back()}>
            <Text>{t.back}</Text>
          </Button>
          <Button
            className="bg-brand web:hover:bg-brand/90 active:bg-brand/90"
            onPress={() => {
              app.start(plan);
              router.replace('/transfer');
            }}>
            <Text className="text-brand-foreground font-semibold">{t.start}</Text>
          </Button>
        </View>
      </View>
    </Screen>
  );
}
