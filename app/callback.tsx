import { Screen } from '@/components/app/screen';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { completeWebLogin } from '@/lib/spotify/auth';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';

export default function CallbackScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const params = useLocalSearchParams<{ code?: string; state?: string; error?: string }>();
  const [failed, setFailed] = React.useState(false);
  const started = React.useRef(false);

  React.useEffect(() => {
    if (started.current || !app.ready) return;
    started.current = true;
    completeWebLogin(params)
      .then(async () => {
        await app.reloadAccounts();
        router.replace('/');
      })
      .catch(() => setFailed(true));
  }, [app, params, router]);

  return (
    <Screen>
      <Text className={failed ? 'text-destructive' : 'text-muted-foreground'}>
        {failed ? t.loginFailed : t.loading}
      </Text>
    </Screen>
  );
}
