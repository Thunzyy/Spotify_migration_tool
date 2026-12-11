import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Text } from '@/components/ui/text';
import type { Account } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { View } from 'react-native';

function initials(name?: string) {
  return (name ?? '?')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join('');
}

export function AccountCard({
  label,
  account,
  hint,
  onConnect,
  onDisconnect,
  invalid,
}: {
  label: string;
  account: Account;
  hint?: string;
  onConnect: () => void;
  onDisconnect: () => void;
  invalid?: boolean;
}) {
  const { t } = useI18n();
  const errorText =
    account.error === 'refused'
      ? t.refused
      : account.error === 'expired'
        ? t.sessionExpired
        : account.error === 'login'
          ? t.loginFailed
          : account.error === 'network'
            ? t.networkError
            : undefined;

  return (
    <View
      className={cn(
        'min-w-0 flex-1 gap-4 rounded-xl border border-border bg-card p-4',
        invalid && 'border-destructive/60'
      )}>
      <Text className="text-sm text-muted-foreground">{label}</Text>

      {account.status === 'loading' ? (
        <View className="flex-row items-center gap-3">
          <Skeleton className="size-10 rounded-full" />
          <View className="flex-1 gap-2">
            <Skeleton className="h-4 w-28" />
            <Skeleton className="h-3 w-40" />
          </View>
        </View>
      ) : account.status === 'ready' && account.profile ? (
        <View className="flex-row items-center gap-3">
          <Avatar alt={account.profile.displayName} className="size-10">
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
              <Text className="text-sm text-muted-foreground" numberOfLines={1}>
                {account.profile.email}
              </Text>
            ) : null}
          </View>
        </View>
      ) : (
        <View className="flex-row items-center gap-3">
          <View className="size-10 rounded-full border border-dashed border-border" />
          <Text className="text-muted-foreground">{t.notConnected}</Text>
        </View>
      )}

      {errorText ? <Text className="text-sm text-destructive">{errorText}</Text> : null}
      {hint && account.status !== 'ready' ? <Text className="text-sm text-muted-foreground">{hint}</Text> : null}

      {account.status === 'ready' ? (
        <Button variant="outline" size="sm" className="self-start" onPress={onDisconnect}>
          <Text>{t.disconnect}</Text>
        </Button>
      ) : (
        <Button size="sm" className="self-start" onPress={onConnect} disabled={account.status === 'loading'}>
          <Text>{t.connect}</Text>
        </Button>
      )}
    </View>
  );
}
