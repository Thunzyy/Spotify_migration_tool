import { Accounts } from '@/components/app/accounts';
import { DailySync } from '@/components/app/daily';
import { List, Screen, SectionTitle } from '@/components/app/screen';
import { Cover } from '@/components/app/cover';
import { Count, SelectRow, Tag } from '@/components/app/select-row';
import { BatchControls } from '@/components/app/batch-controls';
import { validBatches, type BatchOptions } from '@/lib/transfer/batches';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Progress } from '@/components/ui/progress';
import { preparationPercent } from '@/lib/library-cache';
import { Text } from '@/components/ui/text';
import { isCopyable, useApp, type LibraryKey } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import { plannedItemCount, type Category } from '@/lib/transfer/plan';
import { cn } from '@/lib/utils';
import { Navigate, useNavigate } from 'react-router-dom';
import { Bookmark, Disc3, Heart, ListMusic, MicVocal, Podcast, type LucideIcon } from 'lucide-react';
import * as React from 'react';
import { useQuotaText } from '@/lib/use-quota';

import { CATEGORIES } from '@/lib/transfer/types';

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
  const { t, lang } = useI18n();
  const [now, setNow] = React.useState(Date.now);
  const app = useApp();
  const quotaText = useQuotaText();
  const until = app.run.waitUntil ?? 0;
  React.useEffect(() => {
    setNow(Date.now());
    if (until <= Date.now()) return;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= until) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [until]);
  const waiting = Math.max(0, Math.ceil((until - now) / 1000));
  const router = useNavigate();
  const [override, setOverride] = React.useState<BatchOptions>();
  const batches = override ?? app.batches;
  const [starting, setStarting] = React.useState(false);
  const [syncing, setSyncing] = React.useState(false);

  const { source, dest } = app.accounts;
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const bothReady = source.status === 'ready' && dest.status === 'ready' && !sameAccount;

  const preview = React.useMemo(() => source.status === 'ready' ? app.preparePlan() : null,
    [source, app.library, app.categories, app.selectedPlaylistIds]);
  const selectedCount = preview ? plannedItemCount(preview) : 0;

  if (!app.ready) return <Screen>{null}</Screen>;
  if (app.transfer && !app.transfer.report) return <Navigate replace to="/transfer" />;
  if (!app.clientId || !app.onboarded) return <Navigate replace to="/setup" />;

  const playlists = app.library.playlists;
  const choosing = source.status === 'ready' && !sameAccount;
  // A ticked category Spotify could not read blocks the plan: say which one.
  const unreadable = app.categories.filter((c) => app.library.failed.includes(c as LibraryKey));
  const stillLoading = app.categories.some((c) => app.library[c as LibraryKey] === undefined && !app.library.failed.includes(c as LibraryKey));

  const percent = preparationPercent(app.categories, app.library, app.library.progress);
  const completed = app.categories.filter((key) => app.library[key] !== undefined).length;
  const pending = CATEGORIES.some((key) => !app.library[key] && !app.library.failed.includes(key));
  const failed = app.library.failed.length > 0;
  const updated = app.library.updated && new Date(app.library.updated).toLocaleString(lang, {
    month: 'short', day: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: false,
  });

  function statusText() {
    if (sameAccount) return t.nextChange;
    if (source.error === 'refused' || dest.error === 'refused') return t.nextFix(source.error === 'refused' ? 'source' : 'dest');
    if (quotaText || source.error === 'quota' || dest.error === 'quota') return quotaText ?? t.quotaExceeded;
    if (waiting) return t.waitSeconds(waiting);
    if (source.error === 'limited' || dest.error === 'limited') return t.accountLimited;
    if (source.status === 'loading' || dest.status === 'loading') return t.loading;
    if (!bothReady) return t.nextConnect(dest.status === 'ready' ? 'source' : 'dest');
    if (unreadable.length) return t.unreadable(unreadable.map((c) => t[c].toLowerCase()).join(', '));
    if (stillLoading) return null;
    if (!selectedCount) return t.nothingSelected;
    return dest.profile ? t.toEmail(selectedCount, dest.profile.email ?? dest.profile.displayName) : t.selectedItems(selectedCount);
  }
  const status = statusText();

  const count = (c: Category): React.ReactNode => {
    const key = c as LibraryKey;
    if (app.library.failed.includes(key)) return <Text className="text-sm text-destructive">{t.loadFailed}</Text>;
    const items = app.library[key];
    if (!items) {
      const page = app.library.progress?.[key];
      return (
        <Text className="text-sm tabular-nums text-primary">
          {page ? fmt(page.read) + (page.total != null ? ' / ' + fmt(page.total) : '') : t.loading + '…'}
        </Text>
      );
    }
    if (stillLoading) return <Text className="text-sm tabular-nums text-primary">{fmt(items.length)}</Text>;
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
      <Accounts />
      <DailySync onBusy={setSyncing} />

      <div className="items-center gap-4">
        {choosing && stillLoading ? (
          <div className="w-full gap-2">
            <div className="flex-row items-center justify-between gap-2">
              <Text className="shrink text-[15px] font-medium">{t.preparing}</Text>
              <Text className="font-semibold tabular-nums text-primary">
                {percent == null ? completed + ' / ' + app.categories.length : percent + '%'}
              </Text>
            </div>
            <Progress value={percent ?? (100 * completed) / app.categories.length} aria-label={t.preparing} className="h-2 bg-neutral-800" />
          </div>
        ) : null}
        {choosing && !stillLoading && preview && selectedCount > 0 ? (
          <BatchControls value={batches} onChange={setOverride} plan={preview} />
        ) : null}
        {status ? (
          <Text className={cn('text-center text-sm', bothReady && selectedCount ? 'text-foreground' : 'text-muted-foreground')}>
            {status}
          </Text>
        ) : null}
        <Button
          size="lg"
          className="h-12 rounded-full px-10"
          disabled={!bothReady || !selectedCount || !validBatches(batches) || starting || syncing || !!quotaText || waiting > 0}
          onClick={() => {
            const plan = app.preparePlan();
            if (!plan) return;
            setStarting(true);
            app.start({ ...plan, batches });
            router('/transfer', { replace: true });
          }}>
          <Text className="text-base font-semibold">{t.start}</Text>
        </Button>
      </div>

      {choosing ? (
        <div className="gap-6">
          <div className="gap-2">
            {!pending && updated ? (
              <div className="flex-row items-center justify-between">
                <Text className="text-sm text-muted-foreground">{t.updatedAt(updated)}</Text>
                <Button variant="ghost" size="sm" disabled={!!quotaText || waiting > 0}
                  onClick={() => app.refreshLibrary(!failed)}>
                  <Text>{failed ? t.retry : t.refreshLibrary}</Text>
                </Button>
              </div>
            ) : null}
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
                    !stillLoading && c === 'playlists' && playlists?.length ? (
                      <Text className="text-sm text-muted-foreground" truncate>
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
          </div>

          {app.categories.includes('playlists') && playlists && playlists.length > 0 ? (
            <div className="gap-2">
              <SectionTitle
                right={
                  <div className="-mr-2 flex-row">
                    {app.selectedPlaylistIds.length === playlists.length ? (
                      <Button variant="ghost" size="sm" className="h-10 px-2" onClick={() => app.setAllPlaylists(false)}>
                        <Text className="font-medium">{t.selectNone}</Text>
                      </Button>
                    ) : (
                      <Button variant="ghost" size="sm" className="h-10 px-2" onClick={() => app.setAllPlaylists(true)}>
                        <Text className="font-medium">{t.selectAll}</Text>
                      </Button>
                    )}
                  </div>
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
            </div>
          ) : null}
        </div>
      ) : null}

    </Screen>
  );
}
