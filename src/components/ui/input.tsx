import { cn } from '@/lib/utils';

export function Input({ className, ...props }: React.ComponentProps<'input'>) {
  return (
    <input
      className={cn(
        'h-10 w-full min-w-0 rounded-md border border-input bg-input/30 px-3 py-1 text-base leading-5 text-foreground sm:h-9 md:text-sm',
        'placeholder:text-muted-foreground focus-visible:outline-primary disabled:opacity-50 aria-invalid:border-destructive',
        className
      )}
      {...props}
    />
  );
}
