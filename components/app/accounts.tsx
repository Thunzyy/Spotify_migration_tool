import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { useApp, type Account, type SavedTransfer } from '@/lib/app-state';
import { fmt, useI18n } from '@/lib/i18n';
import type { Role } from '@/lib/spotify/auth';
import { cn } from '@/lib/utils';
import { ArrowDown, ArrowRight, UserRound } from 'lucide-react-native';
import { Linking, View } from 'react-native';

const DASHBOARD = 'https://developer.spotify.com/dashboard';

export function initials(name?: string) {
  return (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

/** The two accounts side by side, source then destination, as two cards. Read-only: status only, no buttons. */
export function Accounts({ readOnly, saved }: { readOnly?: boolean; saved?: SavedTransfer }) {
  const app = useApp();
  const shown = (role: Role): Account => {
    const current = app.accounts[role];
    if (!saved) return current;
    const id = role === 'source' ? saved.sourceId : saved.destId;
    const snapshot = role === 'source' ? saved.sourceProfile : saved.destProfile;
    if (current.profile?.id === id) return current;
    return {
      status: 'ready',
      profile: { id, displayName: snapshot?.name ?? id, email: snapshot?.email, imageUrl: snapshot?.imageUrl },
    };
  };
  const source = shown('source');
  const dest = shown('dest');
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  // Destination first: it owns the Spotify app.
  const next: Role | null = dest.status !== 'ready' ? 'dest' : source.status !== 'ready' ? 'source' : null;

  return (
    <View className="gap-3 sm:flex-row">
      <AccountCard role="source" account={source} primary={next === 'source'} hint={next === 'source'} readOnly={readOnly} />
      <View className="items-center justify-center">
        <Icon as={ArrowRight} className="hidden size-6 text-muted-foreground sm:flex" />
        <Icon as={ArrowDown} className="size-6 text-muted-foreground sm:hidden" />
      </View>
      <AccountCard role="dest" account={dest} primary={next === 'dest'} conflict={sameAccount} readOnly={readOnly} />
    </View>
  );
}

/** Liked songs, playlists, albums and artists of the account, side by side. */
function Counts({ account }: { account: Account }) {
  const { t } = useI18n();
  const c = account.counts;
  if (!c) {
    return (
      <View className="w-full flex-row justify-center gap-3">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-9 w-14" />
        ))}
      </View>
    );
  }
  const stats = (
    [
      [c.liked, t.statLiked],
      [c.playlists, t.statPlaylists],
      [c.albums, t.statAlbums],
      [c.artists, t.statArtists],
    ] as const
  ).filter(([n]) => n !== undefined) as [number, (n: number) => string][];
  if (!stats.length) return null;
  return (
    <View className="w-full flex-row flex-wrap justify-center gap-x-4 gap-y-2">
      {stats.map(([n, label]) => (
        <View key={label(2)} className="items-center">
          <Text className="text-base font-semibold tabular-nums">{fmt(n)}</Text>
          <Text className="text-xs text-muted-foreground">{label(n)}</Text>
        </View>
      ))}
    </View>
  );
}

function AccountCard({
  role,
  account,
  primary,
  conflict,
  hint,
  readOnly,
}: {
  role: Role;
  account: Account;
  primary: boolean;
  conflict?: boolean;
  hint?: boolean;
  readOnly?: boolean;
}) {
  const { t } = useI18n();
  const app = useApp();
  const refused = account.error === 'refused';
  const ready = account.status === 'ready' && !!account.profile;
  const otherError =
    account.error === 'expired'
      ? t.sessionExpired
      : account.error === 'login'
        ? t.loginFailed
        : account.error === 'network'
          ? t.networkError
          : account.error === 'limited'
            ? t.accountLimited
            : undefined; // a spent quota is said once, under the cards

  const change = async () => {
    await app.disconnect(role);
    app.connect(role);
  };

  return (
    <View
      className={cn(
        'flex-1 items-center gap-4 rounded-2xl border bg-card px-5 py-6',
        !readOnly && 'min-h-[300px]',
        ready && !conflict ? 'border-primary/40' : 'border-border',
      )}>
      <Text className="text-sm font-medium text-muted-foreground">{role === 'source' ? t.sourceAccount : t.destAccount}</Text>

      {account.status === 'loading' ? (
        <>
          <Skeleton className="size-24 rounded-full" />
          <View className="items-center gap-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-40" />
          </View>
        </>
      ) : ready ? (
        <>
          <View className={cn('rounded-full border-2 p-1', conflict ? 'border-destructive' : 'border-primary')}>
            <Avatar alt={account.profile!.displayName} className="size-24">
              {account.profile!.imageUrl ? <AvatarImage source={{ uri: account.profile!.imageUrl }} /> : null}
              <AvatarFallback>
                <Text className="text-2xl font-semibold">{initials(account.profile!.displayName)}</Text>
              </AvatarFallback>
            </Avatar>
          </View>
          <View className="w-full items-center gap-0.5">
            <Text className="text-xl font-semibold" numberOfLines={1}>
              {account.profile!.displayName}
            </Text>
            <Text className="max-w-full text-center text-sm text-muted-foreground" numberOfLines={1} selectable>
              {account.profile!.email ?? t.spotifyId(account.profile!.id)}
            </Text>
          </View>
          {!readOnly || account.counts ? <Counts account={account} /> : null}
          {otherError && !readOnly ? (
            <View className="items-center gap-1">
              <Text className="text-center text-sm text-muted-foreground">{otherError}</Text>
              <Button size="sm" variant="ghost" onPress={() => app.reloadAccounts()}>
                <Text className="font-medium">{t.retry}</Text>
              </Button>
            </View>
          ) : null}
          {conflict ? (
            <View className="items-center gap-3">
              <Text className="text-center text-sm font-medium text-destructive">{t.sameAccount}</Text>
              {readOnly ? null : (
                <>
                  <Text className="text-center text-sm text-muted-foreground">{t.switchAccountHint}</Text>
                  <Button onPress={change}>
                    <Text>{t.connectOther}</Text>
                  </Button>
                </>
              )}
            </View>
          ) : readOnly ? null : (
            <View className="items-center gap-2">
              <View className="rounded-full bg-primary/15 px-3 py-1">
                <Text className="text-xs font-medium text-primary">{t.connectedBadge}</Text>
              </View>
              <Button size="sm" variant="ghost" onPress={change}>
                <Text className="font-medium text-muted-foreground">{t.change}</Text>
              </Button>
            </View>
          )}
        </>
      ) : (
        <>
          <Avatar alt="" className="size-24 opacity-60">
            <AvatarFallback>
              <Icon as={UserRound} className="size-12 text-muted-foreground" />
            </AvatarFallback>
          </Avatar>
          {refused ? (
            <View className="items-center gap-3">
              <Text className="text-center font-medium text-destructive">{t.refusedTitle}</Text>
              <Text className="text-center text-sm text-muted-foreground">{t.refusedBody}</Text>
              {readOnly ? null : (
              <View className="flex-row flex-wrap justify-center gap-2">
                <Button size="sm" onPress={() => Linking.openURL(DASHBOARD)}>
                  <Text>{t.openDashboard}</Text>
                </Button>
                <Button size="sm" variant="outline" onPress={() => app.connect(role)}>
                  <Text>{t.retry}</Text>
                </Button>
              </View>
              )}
            </View>
          ) : (
            <View className="items-center gap-4">
              <View className="items-center gap-1">
                <Text className="text-xl font-semibold text-muted-foreground">
                  {/* Logged in, Spotify just did not answer: never say logged out. */}
                  {account.error === 'limited' || account.error === 'quota' || account.error === 'network' ? t.connectedBadge : t.notConnected}
                </Text>
                <Text className="text-center text-sm text-muted-foreground">
                  {role === 'source' ? t.sourceEmpty : t.destEmpty}
                </Text>
              </View>
              {readOnly || account.error === 'quota' ? null : (
                <Button
                  variant={primary ? 'default' : 'outline'}
                  className="h-11 rounded-full px-6"
                  onPress={() => app.connect(role)}>
                  <Text className="font-semibold">{account.status === 'error' ? t.retry : t.connect}</Text>
                </Button>
              )}
              {otherError ? <Text className="text-center text-sm text-destructive">{otherError}</Text> : null}
              {hint && !readOnly && account.status !== 'error' ? (
                <Text className="text-center text-sm text-muted-foreground">{t.switchAccountHint}</Text>
              ) : null}
            </View>
          )}
        </>
      )}
    </View>
  );
}
