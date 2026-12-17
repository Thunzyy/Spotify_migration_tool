import { cn } from '@/lib/utils';

export function Progress({ className, value = 0, ...props }: React.ComponentProps<'div'> & { value?: number }) {
  const percent = Math.max(0, Math.min(100, value));
  return (
    <div role="progressbar" aria-valuenow={percent} className={cn('h-2 w-full overflow-hidden rounded-full bg-secondary', className)} {...props}>
      <div className="h-full bg-primary motion-safe:transition-[width]" style={{ width: percent + '%' }} />
    </div>
  );
}
