import { TextClassContext } from '@/components/ui/text';
import { cn } from '@/lib/utils';
import { cva, type VariantProps } from 'class-variance-authority';

const buttonVariants = cva(
  cn(
    'group shrink-0 flex-row items-center justify-center gap-2 rounded-md shadow-none',
    "focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive whitespace-nowrap outline-none transition-all focus-visible:ring-[3px] disabled:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0"
  ),
  {
    variants: {
      variant: {
        default: cn(
          'bg-primary active:bg-primary/90 shadow-sm shadow-black/5',
          'hover:bg-primary/90'
        ),
        destructive: cn(
          'bg-destructive active:bg-destructive/90 dark:bg-destructive/60 shadow-sm shadow-black/5',
          'hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40'
        ),
        outline: cn(
          'border-border bg-background active:bg-accent dark:bg-input/30 dark:border-input dark:active:bg-input/50 border shadow-sm shadow-black/5',
          'hover:bg-accent dark:hover:bg-input/50'
        ),
        secondary: cn(
          'bg-secondary active:bg-secondary/80 shadow-sm shadow-black/5',
          'hover:bg-secondary/80'
        ),
        ghost: cn(
          'active:bg-accent dark:active:bg-accent/50',
          'hover:bg-accent dark:hover:bg-accent/50'
        ),
      },
      size: {
        default: 'h-10 px-4 py-2 sm:h-9',
        sm: 'h-9 gap-1.5 rounded-md px-3 sm:h-8',
        lg: 'h-11 rounded-md px-6 sm:h-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

const buttonTextVariants = cva(
  cn(
    'text-foreground text-sm font-medium',
    'pointer-events-none transition-colors'
  ),
  {
    variants: {
      variant: {
        default: 'text-primary-foreground',
        destructive: 'text-white',
        outline: cn(
          'group-active:text-accent-foreground',
          'group-hover:text-accent-foreground'
        ),
        secondary: 'text-secondary-foreground',
        ghost: 'group-active:text-accent-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
);

type ButtonProps = React.ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

function Button({ className, variant, size, ...props }: ButtonProps) {
  // A disabled primary button turns neutral grey: dark text on dimmed green reads as broken.
  const mutedPrimary = props.disabled && (variant ?? 'default') === 'default';
  return (
    <TextClassContext.Provider
      value={cn(buttonTextVariants({ variant }), mutedPrimary && 'text-muted-foreground')}>
      <button type="button"
        className={cn(
          props.disabled && !mutedPrimary && 'opacity-50',
          buttonVariants({ variant, size }),
          mutedPrimary && 'bg-secondary hover:bg-secondary',
          className
        )}
        {...props}
      />
    </TextClassContext.Provider>
  );
}

export { Button };
