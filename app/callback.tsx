import { Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { completeWebLogin } from '@/lib/spotify/auth';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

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
      <View className="gap-4 sm:mt-6">
        <Text className={failed ? 'text-destructive' : 'text-muted-foreground'}>{failed ? t.loginFailed : t.loading}</Text>
        {failed ? (
          <Button variant="outline" className="self-start" onPress={() => router.replace('/')}>
            <Text>{t.back}</Text>
          </Button>
        ) : null}
      </View>
    </Screen>
  );
}
