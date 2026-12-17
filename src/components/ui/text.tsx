import { cn } from '@/lib/utils';
import { createContext, useContext } from 'react';

export const TextClassContext = createContext<string | undefined>(undefined);

export function Text({ className, truncate, ...props }: React.ComponentProps<'span'> & { truncate?: boolean }) {
  const buttonClass = useContext(TextClassContext);
  return <span className={cn(buttonClass, truncate && 'max-w-full truncate', className)} {...props} />;
}
