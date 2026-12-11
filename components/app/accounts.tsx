import { List } from '@/components/app/screen';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import { useApp, type Account } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import type { Role } from '@/lib/spotify/auth';
import { cn } from '@/lib/utils';
import { Linking, View } from 'react-native';

const DASHBOARD = 'https://developer.spotify.com/dashboard';

function initials(name?: string) {
  return (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function Accounts() {
  const app = useApp();
  const { source, dest } = app.accounts;
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const next: Role | null = source.status !== 'ready' ? 'source' : dest.status !== 'ready' ? 'dest' : null;

  return (
    <List>
      <AccountRow role="source" account={source} primary={next === 'source'} />
      <AccountRow role="dest" account={dest} primary={next === 'dest'} conflict={sameAccount} hint={next === 'dest'} />
    </List>
  );
}

/** Label column, then the account, then one action. The avatar is dropped on phones to leave room for the email. */
function AccountRow({
  role,
  account,
  primary,
  conflict,
  hint,
}: {
  role: Role;
  account: Account;
  primary: boolean;
  conflict?: boolean;
  hint?: boolean;
}) {
  const { t } = useI18n();
  const app = useApp();
  const refused = account.error === 'refused';
  const otherError =
    account.error === 'expired'
      ? t.sessionExpired
      : account.error === 'login'
        ? t.loginFailed
        : account.error === 'network'
          ? t.networkError
          : undefined;

  const withAvatar = account.status === 'ready' && !!account.profile;
  const change = async () => {
    await app.disconnect(role);
    app.connect(role);
  };

  const action =
    account.status === 'loading' || refused || conflict ? null : account.status === 'ready' ? (
      <Button size="sm" variant="ghost" className="-mr-3 h-9" onPress={change}>
        <Text className="font-medium text-foreground">{t.change}</Text>
      </Button>
    ) : (
      <Button size="sm" variant={primary ? 'default' : 'outline'} className="h-9" onPress={() => app.connect(role)}>
        <Text>{account.status === 'error' ? t.retry : t.connect}</Text>
      </Button>
    );

  return (
    <View className={cn('gap-3 px-4 py-3.5 sm:px-5', role === 'dest' && 'border-t border-border')}>
      <View className={cn('min-h-10 flex-row gap-3', refused ? 'items-start' : 'items-center')}>
        <Text className={cn('w-12 text-sm text-muted-foreground sm:w-14', refused && 'pt-3')}>{role === 'source' ? t.from : t.to}</Text>

        {account.status === 'loading' ? (
          <View className="flex-1 flex-row items-center gap-3">
            <Skeleton className="hidden size-9 rounded-full sm:flex" />
            <View className="flex-1 gap-1.5">
              <Skeleton className="h-4 w-24" />
              <Skeleton className="h-3 w-40" />
            </View>
          </View>
        ) : account.status === 'ready' && account.profile ? (
          <View className="min-w-0 flex-1 flex-row items-center gap-3">
            <Avatar alt={account.profile.displayName} className="hidden size-9 sm:flex">
              {account.profile.imageUrl ? <AvatarImage source={{ uri: account.profile.imageUrl }} /> : null}
              <AvatarFallback>
                <Text className="text-sm font-medium">{initials(account.profile.displayName)}</Text>
              </AvatarFallback>
            </Avatar>
            <View className="min-w-0 flex-1">
              <Text className="font-medium" numberOfLines={1}>
                {account.profile.displayName}
              </Text>
              {account.profile.email ? (
                <Text className={cn('text-sm', conflict ? 'text-muted-foreground/60' : 'text-muted-foreground')} numberOfLines={1}>
                  {account.profile.email}
                </Text>
              ) : null}
            </View>
          </View>
        ) : refused ? (
          <View className="min-w-0 flex-1 gap-1 pt-2.5 sm:max-w-lg">
            <Text className="text-sm font-medium text-destructive">{t.refusedTitle}</Text>
            <Text className="text-sm text-muted-foreground">{t.refusedBody}</Text>
          </View>
        ) : (
          <Text className="min-w-0 flex-1 text-sm text-muted-foreground">{role === 'source' ? t.sourceEmpty : t.destEmpty}</Text>
        )}

        {action}
      </View>

      {refused || otherError || conflict || hint ? (
      <View className={cn('ml-[60px] gap-3', withAvatar ? 'sm:ml-[116px]' : 'sm:ml-[68px]')}>
        {refused ? (
          <>
            <View className="flex-row flex-wrap gap-2">
              <Button size="sm" className="h-9" onPress={() => Linking.openURL(DASHBOARD)}>
                <Text>{t.openDashboard}</Text>
              </Button>
              <Button size="sm" variant="outline" className="h-9" onPress={() => app.connect(role)}>
                <Text>{t.retry}</Text>
              </Button>
            </View>
          </>
        ) : null}
        {otherError ? <Text className="text-sm text-destructive">{otherError}</Text> : null}
        {conflict || (hint && account.status !== 'error') ? (
          <View className="gap-1">
            {conflict ? <Text className="text-sm font-medium text-destructive">{t.sameAccount}</Text> : null}
            <Text className="text-sm text-muted-foreground">{t.switchAccountHint}</Text>
            {conflict ? (
              <View className="flex-row pt-2">
                <Button size="sm" className="h-9" onPress={change}>
                  <Text>{t.connectOther}</Text>
                </Button>
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      ) : null}
    </View>
  );
}
