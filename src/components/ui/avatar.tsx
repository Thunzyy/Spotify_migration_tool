import { cn } from '@/lib/utils';
import { useState } from 'react';

export function Avatar({ src, alt, className, children }: React.PropsWithChildren<{
  src?: string;
  alt: string;
  className?: string;
}>) {
  const [failed, setFailed] = useState<string>();
  return (
    <div className={cn('shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted', className)}>
      {src && failed !== src
        ? <img src={src} alt={alt} className="size-full object-cover" onError={() => setFailed(src)} />
        : children}
    </div>
  );
}
