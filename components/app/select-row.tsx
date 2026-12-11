import { Text } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import * as React from 'react';
import { Pressable, View } from 'react-native';

/** A whole row that toggles; the box fills when selected (no tick glyph). */
export function SelectRow({
  checked,
  onToggle,
  label,
  first,
  dense,
  children,
}: {
  checked: boolean;
  onToggle: () => void;
  label: string;
  first?: boolean;
  dense?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <Pressable
      onPress={onToggle}
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={cn(
        'flex-row items-center gap-3 px-4 web:outline-none web:hover:bg-accent/40 web:focus-visible:bg-accent/60',
        dense ? 'py-2.5' : 'py-3',
        !first && 'border-t border-border'
      )}>
      <View
        className={cn(
          'size-4 items-center justify-center rounded-[4px] border',
          checked ? 'border-primary' : 'border-input bg-input/30'
        )}>
        {checked ? <View className="size-2 rounded-[2px] bg-primary" /> : null}
      </View>
      <Text numberOfLines={1} className={cn('min-w-0 flex-1', checked ? 'font-medium' : 'text-muted-foreground')}>
        {label}
      </Text>
      {children}
    </Pressable>
  );
}
