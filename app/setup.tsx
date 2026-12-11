import { Panel, Screen } from '@/components/app/screen';
import { CLIENT_ID, ClientIdField, SetupSteps } from '@/components/app/spotify-app';
import { Button } from '@/components/ui/button';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { Redirect, useRouter } from 'expo-router';
import * as React from 'react';
import { View } from 'react-native';

/** First run: link the Spotify app. Later changes happen in Settings. */
export default function SetupScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const [value, setValue] = React.useState('');
  const trimmed = value.trim();
  const valid = CLIENT_ID.test(trimmed);
  const showError = trimmed.length >= 32 && !valid;

  if (app.ready && app.clientId) return <Redirect href="/settings" />;

  const submit = async () => {
    if (!valid) return;
    await app.setClientId(trimmed);
    router.replace('/');
  };

  return (
    <Screen
      title={t.setupTitle}
      bottomBar={
        <View className="flex-row items-center justify-between gap-4">
          <Text className={showError ? 'flex-1 text-sm text-destructive' : 'flex-1 text-sm text-muted-foreground'}>
            {showError ? t.clientIdInvalid : valid ? '' : t.pasteClientId}
          </Text>
          <Button size="lg" disabled={!valid} onPress={submit}>
            <Text>{t.continue}</Text>
          </Button>
        </View>
      }>
      <Panel className="gap-7 rounded-xl border border-border bg-card p-5 sm:p-6">
        <SetupSteps />
        <ClientIdField value={value} onChange={setValue} onSubmit={submit} invalid={showError} />
      </Panel>
    </Screen>
  );
}
