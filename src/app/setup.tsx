import { Accounts } from '@/components/app/accounts';
import { Panel, Screen } from '@/components/app/screen';
import { CLIENT_ID, ClientIdField, DASHBOARD, RedirectUriBox } from '@/components/app/spotify-app';
import { Button } from '@/components/ui/button';
import { Icon } from '@/components/ui/icon';
import { Text } from '@/components/ui/text';
import { useApp, type Account } from '@/lib/app-state';
import { useI18n, type Dict } from '@/lib/i18n';
import { loadJSON, saveJSON } from '@/lib/storage';
import { cn } from '@/lib/utils';
import { Navigate, useNavigate } from 'react-router-dom';
import { Check } from 'lucide-react';
import * as React from 'react';
import { useQuotaText } from '@/lib/use-quota';

/**
 * First-run guide, in the order Spotify needs it: the destination account owns the app
 * (Development Mode needs Premium), so it comes first; the source account is allowed, then connected.
 */
const STEPS = ['login', 'app', 'uri', 'clientId', 'dest', 'users', 'source'] as const;
type StepId = (typeof STEPS)[number];
/** Steps done on the Spotify Dashboard: nothing to check, the user moves on. */
const MANUAL: StepId[] = ['login', 'app', 'uri'];

function accountError(account: Account, t: Dict, quotaText?: string) {
  switch (account.error) {
    case 'refused':
      return t.refusedBody;
    case 'expired':
      return t.sessionExpired;
    case 'login':
      return t.loginFailed;
    case 'network':
      return t.networkError;
    case 'limited':
      return t.accountLimited;
    case 'quota':
      return quotaText ?? t.quotaExceeded;
    default:
      return undefined;
  }
}

export default function SetupScreen() {
  const { t } = useI18n();
  const app = useApp();
  const quotaText = useQuotaText();
  const router = useNavigate();
  const [saved, setSaved] = React.useState<StepId | null | undefined>(undefined);
  const [value, setValue] = React.useState('');
  const { source, dest } = app.accounts;
  const sameAccount = source.status === 'ready' && dest.status === 'ready' && source.profile?.id === dest.profile?.id;
  const done = !!app.clientId && dest.status === 'ready' && source.status === 'ready' && !sameAccount;

  React.useEffect(() => {
    loadJSON<StepId>('onboardingStep').then((s) => setSaved(s && STEPS.includes(s) ? s : null));
  }, []);

  React.useEffect(() => {
    if (app.ready && !app.onboarded && done) {
      app.finishOnboarding();
      router('/', { replace: true });
    }
  }, [app, done, router]);

  if (!app.ready || saved === undefined) return <Screen>{null}</Screen>;
  if (app.onboarded && app.clientId) return <Navigate replace to="/" />;

  // Where the guide stands: what is already true wins over the step remembered.
  const current: StepId = !app.clientId
    ? saved && STEPS.indexOf(saved) <= STEPS.indexOf('clientId')
      ? saved
      : 'login'
    : dest.status !== 'ready'
      ? 'dest'
      : saved === 'source' || source.status !== 'empty' || sameAccount
        ? 'source'
        : 'users';
  const at = STEPS.indexOf(current);

  const go = (step: StepId) => {
    setSaved(step);
    void saveJSON('onboardingStep', step);
  };
  const next = () => go(STEPS[at + 1]!);

  const trimmed = value.trim();
  const valid = CLIENT_ID.test(trimmed);
  const showError = trimmed.length >= 32 && !valid;
  const saveClientId = async () => {
    if (!valid) return;
    await app.setClientId(trimmed);
    go('dest');
  };

  const changeSource = async () => {
    await app.disconnect('source');
    app.connect('source');
  };

  const content: Record<StepId, { title: string; detail?: string; body?: React.ReactNode; actions?: React.ReactNode }> = {
    login: {
      title: t.obLogin,
      detail: t.obLoginDetail,
      actions: (
        <>
          <Button onClick={() => window.open(DASHBOARD, '_blank', 'noopener,noreferrer')}>
            <Text>{t.openDashboard}</Text>
          </Button>
          <Button variant="outline" onClick={next}>
            <Text>{t.continue}</Text>
          </Button>
        </>
      ),
    },
    app: {
      title: t.obApp,
      detail: t.obAppDetail,
      actions: (
        <>
          <Button variant="outline" onClick={() => window.open(DASHBOARD, '_blank', 'noopener,noreferrer')}>
            <Text>{t.openDashboard}</Text>
          </Button>
          <Button onClick={next}>
            <Text>{t.continue}</Text>
          </Button>
        </>
      ),
    },
    uri: {
      title: t.obUri,
      detail: t.obUriDetail,
      body: <RedirectUriBox />,
      actions: (
        <Button onClick={next}>
          <Text>{t.continue}</Text>
        </Button>
      ),
    },
    clientId: {
      title: t.obClientId,
      body: (
        <div className="gap-2">
          <ClientIdField bare value={value} onChange={setValue} onSubmit={saveClientId} invalid={showError}>
            <Button disabled={!valid} onClick={saveClientId}>
              <Text>{t.continue}</Text>
            </Button>
          </ClientIdField>
          {showError ? <Text className="text-sm text-destructive">{t.clientIdInvalid}</Text> : null}
        </div>
      ),
    },
    dest: {
      title: t.obDest,
      detail: t.obDestDetail,
      body: accountError(dest, t, quotaText) ? <Text className="text-sm text-destructive">{accountError(dest, t, quotaText)}</Text> : null,
      actions: (
        <Button disabled={dest.status === 'loading'} onClick={() => app.connect('dest')}>
          <Text>{dest.status === 'loading' ? t.obConnecting : dest.status === 'error' ? t.retry : t.connect}</Text>
        </Button>
      ),
    },
    users: {
      title: t.obUsers,
      detail: t.obUsersDetail,
      actions: (
        <>
          <Button variant="outline" onClick={() => window.open(DASHBOARD, '_blank', 'noopener,noreferrer')}>
            <Text>{t.openDashboard}</Text>
          </Button>
          <Button onClick={next}>
            <Text>{t.continue}</Text>
          </Button>
        </>
      ),
    },
    source: {
      title: t.obSource,
      detail: t.obSourceDetail,
      body: sameAccount ? (
        <Text className="text-sm font-medium text-destructive">{t.sameAccount}</Text>
      ) : accountError(source, t, quotaText) ? (
        <Text className="text-sm text-destructive">{accountError(source, t, quotaText)}</Text>
      ) : null,
      actions: (
        <>
          <Button disabled={source.status === 'loading'} onClick={sameAccount ? changeSource : () => app.connect('source')}>
            <Text>
              {source.status === 'loading'
                ? t.obConnecting
                : sameAccount
                  ? t.connectOther
                  : source.status === 'error'
                    ? t.retry
                    : t.connect}
            </Text>
          </Button>
          {source.error === 'refused' ? (
            <Button variant="outline" onClick={() => window.open(DASHBOARD, '_blank', 'noopener,noreferrer')}>
              <Text>{t.openDashboard}</Text>
            </Button>
          ) : null}
        </>
      ),
    },
  };

  return (
    <Screen>
      <Accounts readOnly />
      <Panel className="gap-0 overflow-hidden rounded-xl border border-border bg-card">
        {STEPS.map((id, i) => {
          const state = i < at ? 'done' : i === at ? 'current' : 'next';
          const c = content[id];
          // Dashboard steps already passed can be opened again; the others follow what is connected.
          const reopen = state === 'done' && !app.clientId && MANUAL.includes(id);
          return (
            <div key={id} className={cn('gap-3 px-5 py-4 sm:px-6', i > 0 && 'border-t border-border', state === 'current' && 'bg-accent/30')}>
              <button disabled={!reopen} onClick={() => go(id)} className="flex-row items-center gap-3">
                <div
                  className={cn(
                    'size-6 items-center justify-center rounded-full',
                    state === 'done' && 'bg-primary/15',
                    state === 'current' && 'border-2 border-primary',
                    state === 'next' && 'border border-neutral-600',
                  )}>
                  {state === 'done' ? <Icon as={Check} strokeWidth={3} className="size-3.5 text-primary" /> : null}
                </div>
                <Text
                  className={cn(
                    'flex-1 text-[15px]',
                    state === 'current' ? 'font-semibold' : 'text-muted-foreground',
                    reopen && 'hover:text-foreground',
                  )}>
                  {c.title}
                </Text>
                {id === 'dest' && state === 'done' && dest.profile ? (
                  <Text className="max-w-[40%] text-sm text-primary" truncate>
                    {dest.profile.displayName}
                  </Text>
                ) : null}
              </button>
              {state === 'current' ? (
                <div className="gap-3 pl-9">
                  {c.detail ? <Text className="text-sm text-muted-foreground">{c.detail}</Text> : null}
                  {c.body}
                  {c.actions ? <div className="flex-row flex-wrap gap-2">{c.actions}</div> : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </Panel>
    </Screen>
  );
}
