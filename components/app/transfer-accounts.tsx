import { List } from '@/components/app/screen';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import type { AccountSnapshot } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { ArrowRight } from 'lucide-react-native';
import * as React from 'react';
import { View } from 'react-native';

function Who({ label, account }: { label: string; account?: AccountSnapshot }) {
  const { t } = useI18n();
  return (
    <View className="min-w-0 flex-1 gap-2">
      <Text className="text-sm text-muted-foreground">{label}</Text>
      <View className="flex-row items-center gap-3">
        <Avatar alt={account?.name ?? ''} className="size-9">
          {account?.imageUrl ? <AvatarImage source={{ uri: account.imageUrl }} /> : null}
          <AvatarFallback>
            <Text className="text-sm font-medium">{account?.name?.[0]?.toUpperCase()}</Text>
          </AvatarFallback>
        </Avatar>
        <View className="min-w-0 flex-1">
          <Text className="font-medium" numberOfLines={1}>
            {account?.name}
          </Text>
          {account?.email || account?.id ? (
            <Text className="break-all text-sm text-muted-foreground" selectable>
              {account.email ?? t.spotifyId(account.id!)}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

/** The two accounts of a transfer, side by side: who it copies from and to. */
export function TransferAccounts({ source, dest }: { source?: AccountSnapshot; dest?: AccountSnapshot }) {
  const { t } = useI18n();
  return (
    <List className="flex-row items-end gap-3 p-4 sm:gap-5 sm:p-5">
      <Who label={t.from} account={source} />
      <Icon as={ArrowRight} className="mb-2 size-5 text-muted-foreground" />
      <Who label={t.to} account={dest} />
    </List>
  );
}
