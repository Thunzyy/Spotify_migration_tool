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

// Inter on web, served from public/fonts (Metro does not rewrite url() in CSS). Native keeps the system font.
if (Platform.OS === 'web' && typeof document !== 'undefined' && !document.getElementById('inter-font')) {
  const base = (process.env.EXPO_PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
  const face = (file: string, range: string) =>
    `@font-face{font-family:"Inter Variable";font-style:normal;font-display:swap;font-weight:100 900;src:url("${base}/fonts/${file}") format("woff2");unicode-range:${range}}`;
  const style = document.createElement('style');
  style.id = 'inter-font';
  style.textContent =
    face('inter-latin-wght-normal.woff2', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD') +
    face('inter-latin-ext-wght-normal.woff2', 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF');
  document.head.appendChild(style);
}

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
