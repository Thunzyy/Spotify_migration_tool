import { useI18n } from '@/lib/i18n';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { Check } from 'lucide-react-native';
import { cn } from '@/lib/utils';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/** A whole row that toggles. Selected: a green tick in an outlined box. */
export function SelectRow({
  checked,
  onToggle,
  label,
  first,
  disabled,
  children,
  aside,
  leading,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  first?: boolean;
  disabled?: boolean;
  /** Shown right after the label (a tag). */
  aside?: React.ReactNode;
  /** Shown before the label (a cover). */
  leading?: React.ReactNode;
  /** Right-aligned value. */
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onToggle}
      disabled={disabled}
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={cn(
        'min-h-12 flex-row items-center gap-3 px-4 py-2.5 sm:px-5 web:outline-none web:hover:bg-accent/40 web:focus-visible:bg-accent/60',
        !first && 'border-t border-border'
      )}>
      <View
        className={cn(
          'size-5 items-center justify-center rounded-[5px] border-[1.5px]',
          checked ? 'border-primary bg-primary/10' : 'border-neutral-600'
        )}>
        {checked ? <Icon as={Check} strokeWidth={3} className="size-3.5 text-primary" /> : null}
      </View>
      {leading}
      <View className="min-w-0 flex-1 flex-row items-center gap-2">
        <Text numberOfLines={1} className={cn('shrink text-[15px]', !checked && 'text-muted-foreground')}>
          {label}
        </Text>
        {aside}
      </View>
      {children}
    </Pressable>
  );
}

export function Count({ children, muted }: { children: React.ReactNode; muted?: boolean }) {
  return (
    <Text className={cn('text-sm tabular-nums', muted ? 'text-muted-foreground/60' : 'text-muted-foreground')}>
      {children}
    </Text>
  );
}

export function Tag({ children }: { children: React.ReactNode }) {
  return (
    <View className="rounded-full bg-secondary px-2 py-0.5">
      <Text className="text-xs text-muted-foreground">{children}</Text>
    </View>
  );
}

export function BatchLikes({ checked, onChange }: { checked: boolean; onChange: (value: boolean) => void }) {
  const { t } = useI18n();
  return (
    <View className="w-full gap-1">
      <View className="rounded-xl border border-border bg-card">
        <SelectRow first label={t.batchLikes} checked={checked} onToggle={() => onChange(!checked)} />
      </View>
      <Text className="px-1 text-[13px] text-muted-foreground">{t.batchDetail}</Text>
    </View>
  );
}
