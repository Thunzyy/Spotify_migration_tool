import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { usePathname, useRouter } from 'expo-router';
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function Screen({
  children,
  title,
  action,
  bottomBar,
}: {
  children: React.ReactNode;
  /** Page heading, with an optional action aligned on its right. */
  title?: string;
  action?: React.ReactNode;
  /** Pinned under the scrolling content: the main action stays in reach. */
  bottomBar?: React.ReactNode;
}) {
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerClassName="grow items-center px-4 pb-10 pt-3 sm:px-6 sm:pt-6">
        <View className="w-full max-w-2xl gap-6">
          <Header />
          {title ? (
            <View className="min-h-10 flex-row items-center justify-between gap-4 sm:mt-4">
              <Text role="heading" className="flex-1 text-2xl font-semibold tracking-tight">
                {title}
              </Text>
              {action}
            </View>
          ) : null}
          {children}
        </View>
      </ScrollView>
      {bottomBar ? (
        <View className="items-center border-t border-border bg-background px-4 py-3 sm:px-6">
          <View className="w-full max-w-2xl">{bottomBar}</View>
        </View>
      ) : null}
    </SafeAreaView>
  );
}

/** App name, then the two tabs: the transfer and the settings. */
function Header() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const path = usePathname();
  const onSettings = path === '/settings' || path === '/setup';
  const tabs = [
    { label: t.tabTransfer, active: !onSettings, href: app.transfer ? '/transfer' : '/' },
    { label: t.tabSettings, active: onSettings, href: '/settings' },
  ] as const;
  return (
    <View className="h-10 flex-row items-center justify-between gap-3">
      <Text className="text-base font-semibold" numberOfLines={1}>
        {t.appName}
      </Text>
      {/* The first-run guide stands alone: no tabs until it is done. */}
      {path === '/setup' ? null : (
      <View className="flex-row gap-1" role="tablist">
        {tabs.map((tab) => (
          <Button
            key={tab.label}
            size="sm"
            variant="ghost"
            role="tab"
            aria-selected={tab.active}
            onPress={() => !tab.active && router.navigate(tab.href)}
            className={cn('h-9 px-3', tab.active && 'bg-secondary')}>
            <Text className={cn('text-sm', tab.active ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground')}>
              {tab.label}
            </Text>
          </Button>
        ))}
      </View>
      )}
    </View>
  );
}

/** Groups the blocks of a page. No border of its own: lists inside carry the borders. */
export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('gap-6', className)}>{children}</View>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View className="min-h-10 flex-row items-center justify-between">
      <Text className="text-[15px] font-medium">{children}</Text>
      {right}
    </View>
  );
}

/** A list inside a rounded border, rows separated by hairlines. */
export function List({ children, className }: { children: React.ReactNode; className?: string }) {
  return <View className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}>{children}</View>;
}
