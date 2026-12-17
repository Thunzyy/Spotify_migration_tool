import { Icon } from '@/components/ui/icon';
import { cn } from '@/lib/utils';
import { ListMusic } from 'lucide-react';
import * as React from 'react';

/** A playlist cover from Spotify, or a plain tile when it has none or fails to load. */
export function Cover({ uri, className }: { uri?: string; className?: string }) {
  const [failed, setFailed] = React.useState(false);
  return (
    <div className={cn('size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-secondary', className)}>
      {uri && !failed ? (
        <img alt="" src={uri} className="size-full object-cover" onError={() => setFailed(true)} />
      ) : (
        <Icon as={ListMusic} className="size-1/2 text-muted-foreground" />
      )}
    </div>
  );
}
