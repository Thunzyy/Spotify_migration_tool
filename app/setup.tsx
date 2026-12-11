import { Screen } from '@/components/app/screen';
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

export default function SetupScreen() {
  const { t } = useI18n();
  const app = useApp();
  const router = useRouter();
  const [value, setValue] = React.useState(app.clientId ?? '');
  const [touched, setTouched] = React.useState(false);
  const [copied, setCopied] = React.useState(false);
  const redirectUri = React.useMemo(getRedirectUri, []);
  const valid = CLIENT_ID.test(value.trim());

  const submit = async () => {
    setTouched(true);
    if (!valid) return;
    await app.setClientId(value.trim());
    router.replace('/');
  };

  const copy = async () => {
    await Clipboard.setStringAsync(redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const steps = [t.setupStep1, t.setupStep2, t.setupStep3, t.setupStep4];

  return (
    <Screen>
      <View className="gap-6 rounded-xl border border-border bg-card p-5 sm:p-6">
        <Text className="text-2xl font-semibold tracking-tight">{t.setupTitle}</Text>

        <View className="gap-4">
          {steps.map((step, i) => (
            <View key={i} className="flex-row gap-3">
              <Text className="w-4 text-muted-foreground">{i + 1}.</Text>
              <View className="flex-1 gap-2">
                <Text>{step}</Text>
                {i === 0 ? (
                  <Button variant="outline" size="sm" className="self-start" onPress={() => Linking.openURL(DASHBOARD)}>
                    <Text>{t.openDashboard}</Text>
                  </Button>
                ) : null}
                {i === 1 ? (
                  <View className="flex-row items-center gap-2 rounded-md border border-border bg-muted/40 py-1 pl-3 pr-1">
                    <Text className="flex-1 text-sm" selectable numberOfLines={1}>
                      {redirectUri}
                    </Text>
                    <Button variant="ghost" size="sm" onPress={copy}>
                      <Text>{copied ? t.copied : t.copy}</Text>
                    </Button>
                  </View>
                ) : null}
              </View>
            </View>
          ))}
        </View>

        <View className="gap-2">
          <Label nativeID="client-id">{t.clientId}</Label>
          <Input
            aria-labelledby="client-id"
            value={value}
            onChangeText={setValue}
            onBlur={() => setTouched(true)}
            onSubmitEditing={submit}
            autoCapitalize="none"
            autoCorrect={false}
            spellCheck={false}
            aria-invalid={touched && !valid}
          />
          {touched && !valid ? <Text className="text-sm text-destructive">{t.clientIdInvalid}</Text> : null}
        </View>

        <Button className="self-end" onPress={submit}>
          <Text>{t.continue}</Text>
        </Button>
      </View>
    </Screen>
  );
}
