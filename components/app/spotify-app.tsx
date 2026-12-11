import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Text } from '@/components/ui/text';
import { useI18n } from '@/lib/i18n';
import { getRedirectUri } from '@/lib/spotify/auth';
import * as Clipboard from 'expo-clipboard';
import * as React from 'react';
import { Linking, View } from 'react-native';

export const DASHBOARD = 'https://developer.spotify.com/dashboard';
export const CLIENT_ID = /^[0-9a-f]{32}$/i;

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

/** The Redirect URI to paste in the Spotify app, with a copy button. */
export function RedirectUriBox() {
  const { t } = useI18n();
  const [copied, setCopied] = React.useState(false);
  const redirectUri = React.useMemo(getRedirectUri, []);

  const copy = async () => {
    await Clipboard.setStringAsync(redirectUri);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <View className="h-10 flex-row items-center gap-2 rounded-md bg-secondary pl-3 pr-1">
      <Text className="flex-1 text-sm" selectable numberOfLines={1}>
        {redirectUri}
      </Text>
      <Button variant="ghost" size="sm" className="h-8" onPress={copy}>
        <Text>{copied ? t.copied : t.copy}</Text>
      </Button>
    </View>
  );
}

/** How to set up the Spotify app: Dashboard, Redirect URI, allowed accounts. */
export function SetupSteps() {
  const { t } = useI18n();
  return (
    <>
      <Step title={t.setupApp} detail={t.setupAppDetail}>
        <Button variant="outline" className="self-start" onPress={() => Linking.openURL(DASHBOARD)}>
          <Text>{t.openDashboard}</Text>
        </Button>
      </Step>

      <Step title={t.setupRedirect}>
        <RedirectUriBox />
      </Step>

      <Step title={t.setupUsers} detail={t.setupUsersDetail} />
    </>
  );
}

export function ClientIdField({
  value,
  onChange,
  onSubmit,
  invalid,
  disabled,
  bare,
  children,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  invalid: boolean;
  disabled?: boolean;
  /** Without its own label: the surrounding step already names it. */
  bare?: boolean;
  children?: React.ReactNode;
}) {
  const { t } = useI18n();
  return (
    <View className="gap-2.5">
      {bare ? (
        <Text nativeID="client-id" className="text-sm text-muted-foreground">
          {t.clientIdHint}
        </Text>
      ) : (
        <>
          <Label nativeID="client-id" className="text-base">
            {t.clientId}
          </Label>
          <Text className="-mt-1.5 text-sm text-muted-foreground">{t.clientIdHint}</Text>
        </>
      )}
      <View className="flex-row gap-2">
        <Input
          className="flex-1"
          aria-labelledby="client-id"
          value={value}
          onChangeText={onChange}
          onSubmitEditing={onSubmit}
          placeholder={t.clientIdPlaceholder}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          editable={!disabled}
          aria-invalid={invalid}
        />
        {children}
      </View>
    </View>
  );
}
