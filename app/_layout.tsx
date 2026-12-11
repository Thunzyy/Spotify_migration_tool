import '@/global.css';

import { AppProvider } from '@/lib/app-state';
import { fixtureFromUrl } from '@/lib/fixtures';
import { I18nProvider } from '@/lib/i18n';
import { NAV_THEME } from '@/lib/theme';
import { PortalHost } from '@rn-primitives/portal';
import { Stack } from 'expo-router';
import { ThemeProvider } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { useColorScheme } from 'nativewind';
import * as React from 'react';
import { Platform } from 'react-native';

export { ErrorBoundary } from 'expo-router';

// Spotify only accepts 127.0.0.1 redirects, and storage is per origin: stay on one origin.
if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location.hostname === 'localhost') {
  window.location.replace(window.location.href.replace('//localhost', '//127.0.0.1'));
}

export default function RootLayout() {
  const { setColorScheme } = useColorScheme();
  React.useEffect(() => setColorScheme('dark'), [setColorScheme]);
  const fixture = React.useMemo(() => (__DEV__ ? fixtureFromUrl() : undefined), []);

  return (
    <ThemeProvider value={NAV_THEME.dark}>
      <StatusBar style="light" />
      <I18nProvider>
        <AppProvider initial={fixture}>
          <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: NAV_THEME.dark.colors.background } }} />
        </AppProvider>
      </I18nProvider>
      <PortalHost />
    </ThemeProvider>
  );
}
