import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useI18n, type Lang } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import * as React from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export function Screen({ children, footer }: { children: React.ReactNode; footer?: React.ReactNode }) {
  return (
    <SafeAreaView className="flex-1 bg-background">
      <ScrollView contentContainerClassName="grow items-center px-4 pb-10 pt-4 sm:px-6 sm:pt-8">
        <View className="w-full max-w-2xl gap-6">
          <Header />
          {children}
          {footer}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function Header() {
  const { t, lang, setLang } = useI18n();
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-lg font-semibold tracking-tight">{t.appName}</Text>
      <View className="flex-row gap-1" role="radiogroup" aria-label={t.language}>
        {(['fr', 'en'] as Lang[]).map((l) => (
          <Button
            key={l}
            size="sm"
            variant="ghost"
            role="radio"
            aria-checked={lang === l}
            aria-label={l === "fr" ? "Français" : "English"}
            onPress={() => setLang(l)}
            className={cn('h-8 px-2.5', lang === l && 'border border-border')}>
            <Text className={cn('text-xs', lang === l ? 'font-semibold text-foreground' : 'text-muted-foreground')}>
              {l.toUpperCase()}
            </Text>
          </Button>
        ))}
      </View>
    </View>
  );
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center justify-between">
      <Text className="text-base font-semibold">{children}</Text>
      {right}
    </View>
  );
}
