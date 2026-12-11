import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';
import { ListMusic } from 'lucide-react-native';
import * as React from 'react';
import { Image, View } from 'react-native';

/** A playlist cover from Spotify, or a plain tile when it has none or fails to load. */
export function Cover({ uri, className }: { uri?: string; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <View className={cn('size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary', className)}>
      {uri && !failed ? (
        <Image source={{ uri }} className="size-full" resizeMode="cover" onError={() => setFailed(true)} />
      ) : (
        <Icon as={ListMusic} className="size-1/2 text-muted-foreground" />
      )}
    </View>
  );
}
