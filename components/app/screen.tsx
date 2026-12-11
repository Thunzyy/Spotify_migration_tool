import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useI18n, type Lang } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useRouter } from 'expo-router';
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function Screen({
  children,
  title,
  action,
  bottomBar,
  showClientId,
  pinBottomBar,
}: {
  children: React.ReactNode;
  /** Page heading, with an optional action aligned on its right. */
  title?: string;
  action?: React.ReactNode;
  /** Pinned under the scrolling content (main action). */
  bottomBar?: React.ReactNode;
  showClientId?: boolean;
  /** Keep the bottom bar pinned on wide screens too (long pages). Otherwise it sits under the content there. */
  pinBottomBar?: boolean;
}) {
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerClassName="grow items-center px-4 pb-8 pt-3 sm:px-6 sm:pb-12 sm:pt-6">
        <View className="w-full max-w-2xl gap-6">
          <Header showClientId={showClientId} />
          {title ? (
            <View className="flex-row items-center justify-between gap-4 sm:mt-6">
              <Text role="heading" className="flex-1 text-2xl font-semibold tracking-tight">
                {title}
              </Text>
              {action}
            </View>
          ) : null}
          {children}
          {bottomBar && !pinBottomBar ? <View className="hidden sm:flex">{bottomBar}</View> : null}
        </View>
      </ScrollView>
      {bottomBar ? (
        <View className={cn('items-center border-t border-border bg-background px-4 py-3 sm:px-6', !pinBottomBar && 'sm:hidden')}>
          <View className="w-full max-w-2xl">{bottomBar}</View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

function Header({ showClientId }: { showClientId?: boolean }) {
  const { t, lang, setLang } = useI18n();
  const router = useRouter();
  return (
    <View className="h-10 flex-row items-center justify-between">
      <Text className="text-base font-semibold">{t.appName}</Text>
      <View className="flex-row items-center gap-1">
        {showClientId ? (
          <Button variant="ghost" size="sm" className="h-8 px-2.5" onPress={() => router.push('/setup')}>
            <Text className="text-xs font-normal text-muted-foreground">{t.changeClientId}</Text>
          </Button>
        ) : null}
        <View className="flex-row gap-1" role="radiogroup" aria-label={t.language}>
          {(['fr', 'en'] as Lang[]).map((l) => (
            <Button
              key={l}
              size="sm"
              variant="ghost"
              role="radio"
              aria-checked={lang === l}
              aria-label={l === 'fr' ? 'Français' : 'English'}
              onPress={() => setLang(l)}
              className={cn('h-8 px-2.5', lang === l && 'border border-border')}>
              <Text className={cn('text-xs', lang === l ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground')}>
                {l.toUpperCase()}
              </Text>
            </Button>
          ))}
        </View>
      </View>
    </View>
  );
}

/** A bordered card on wide screens; flat on phones so content uses the full width. */
export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('gap-6 sm:rounded-xl sm:border sm:border-border sm:bg-card sm:p-6', className)}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View className="min-h-8 flex-row items-center justify-between">
      <Text className="text-sm font-medium text-muted-foreground">{children}</Text>
      {right}
    </View>
  );
}

/** A list inside a rounded border, rows separated by hairlines. */
export function List({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}>{children}</View>;
}
