import { Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { completeWebLogin } from '@/lib/spotify/auth';
import { useSearchParams, useNavigate } from 'react-router-dom';
import * as React from 'react';

export default function CallbackScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useNavigate();
  const [search] = useSearchParams();
  const [failed, setFailed] = React.useState(false);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current || !app.ready) return;
    started.current = true;
    completeWebLogin(Object.fromEntries(search))
      .then(async () => {
        await app.reloadAccounts();
        router('/', { replace: true });
      })
      .catch(() => setFailed(true));
  }, [app, search, router]);

  return (
    <Screen>
      <div className="gap-4 sm:mt-6">
        <Text className={failed ? 'text-destructive' : 'text-muted-foreground'}>{failed ? t.loginFailed : t.loading}</Text>
        {failed ? (
          <Button variant="outline" className="self-start" onClick={() => router('/', { replace: true })}>
            <Text>{t.back}</Text>
          </Button>
        ) : null}
      </div>
    </Screen>
  );
}
