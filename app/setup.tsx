import { Panel, Screen } from '@/components/app/screen';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import { useApp } from '@/lib/app-state';
import { useI18n } from '@/lib/i18n';
import { getRedirectUri } from '@/lib/spotify/auth';
import * as Clipboard from 'expo-clipboard';
import { useRouter } from 'expo-router';
import * as React from 'react';
import { Linking, View } from 'react-native';

const DASHBOARD = 'https://developer.spotify.com/dashboard';
const CLIENT_ID = /^[0-9a-f]{32}$/i;

function Step({ title, detail, children }: { title: string; detail?: string; children?: React.ReactNode }) {
  return (
    <View className="gap-2.5">
      <View className="gap-1">
        <Text className="font-medium">{title}</Text>
        {detail ? <Text className="text-sm text-muted-foreground">{detail}</Text> : null}
      </View>
      {children}
    </View>
  );
}

export default function SetupScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const [value, setValue] = React.useState(app.clientId ?? '');
  const [copied, setCopied] = React.useState(false);
  const redirectUri = React.useMemo(getRedirectUri, []);
  const trimmed = value.trim();
  const valid = CLIENT_ID.test(trimmed);
  const showError = trimmed.length >= 32 && !valid;

  const submit = async () => {
    if (!valid) return;
    await app.setClientId(trimmed);
    router.replace('/');
  };

  const copy = async () => {
    await Clipboard.setStringAsync(redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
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
        <Step title={t.setupApp} detail={t.setupAppDetail}>
          <Button variant="outline" className="self-start" onPress={() => Linking.openURL(DASHBOARD)}>
            <Text>{t.openDashboard}</Text>
          </Button>
        </Step>

        <Step title={t.setupRedirect}>
          <View className="h-10 flex-row items-center gap-2 rounded-md bg-secondary pl-3 pr-1">
            <Text className="flex-1 text-sm" selectable numberOfLines={1}>
              {redirectUri}
            </Text>
            <Button variant="ghost" size="sm" className="h-8" onPress={copy}>
              <Text>{copied ? t.copied : t.copy}</Text>
            </Button>
          </View>
        </Step>

        <Step title={t.setupUsers} detail={t.setupUsersDetail} />

        <View className="gap-2.5">
          <Label nativeID="client-id" className="text-base">
            {t.clientId}
          </Label>
          <Text className="-mt-1.5 text-sm text-muted-foreground">{t.clientIdHint}</Text>
          <Input
            aria-labelledby="client-id"
            value={value}
            onChangeText={setValue}
            onSubmitEditing={submit}
            placeholder={t.clientIdPlaceholder}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            aria-invalid={showError}
          />
        </View>
      </Panel>
    </Screen>
  );
}
