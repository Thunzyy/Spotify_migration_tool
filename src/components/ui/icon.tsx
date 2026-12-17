import type { LucideIcon, LucideProps } from 'lucide-react';

export function Icon({ as: Glyph, ...props }: LucideProps & { as: LucideIcon }) {
  return <Glyph aria-hidden {...props} />;
}
