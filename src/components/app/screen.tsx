import logo from '../../../docs/spotify.svg';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useLocation, useNavigate } from 'react-router-dom';
import * as React from 'react';

export function Screen({ children }: { children: React.ReactNode }) {
  return (
    <main>
      <div className="grow items-center px-4 pb-10 pt-3 sm:px-6 sm:pt-6">
        <div className="w-full max-w-2xl gap-6">
          <Header />
          {children}
        </div>
      </div>
    </main>
  );
}

function Header() {
  const { t } = useI18n();
  const app = useApp();
  const router = useNavigate();
  const { pathname: path } = useLocation();
  const onSettings = path === '/settings' || path === '/setup';
  const tabs = [
    { label: t.tabTransfer, active: !onSettings && path !== '/activity', href: app.transfer ? '/transfer' : '/' },
    ...(app.transfer
      ? [{ label: t.activityTitle, active: path === '/activity', href: '/activity' as const }]
      : []),
    { label: t.tabSettings, active: onSettings, href: '/settings' },
  ] as const;
  return (
    <div className="flex-row flex-wrap items-center justify-between gap-2">
      <img src={logo} width={32} height={32} alt={t.appName} />
      {/* The first-run guide stands alone: no tabs until it is done. */}
      {path === '/setup' ? null : (
      <div className="flex-row gap-1" role="tablist">
        {tabs.map((tab) => (
          <Button
            key={tab.label}
            size="sm"
            variant="ghost"
            role="tab"
            aria-selected={tab.active}
            onClick={() => !tab.active && router(tab.href)}
            className={cn('h-10 px-1.5 sm:px-3', tab.active && 'bg-secondary')}>
            <Text className={cn('text-sm', tab.active ? 'font-semibold text-foreground' : 'font-normal text-muted-foreground')}>
              {tab.label}
            </Text>
          </Button>
        ))}
      </div>
      )}
    </div>
  );
}

/** Groups the blocks of a page. No border of its own: lists inside carry the borders. */
export function Panel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('gap-6', className)}>{children}</div>;
}

export function SectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="min-h-10 flex-row items-center justify-between">
      <Text className="text-[15px] font-medium">{children}</Text>
      {right}
    </div>
  );
}

/** A list inside a rounded border, rows separated by hairlines. */
export function List({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}>{children}</div>;
}
