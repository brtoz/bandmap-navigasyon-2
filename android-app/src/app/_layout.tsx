import { DarkTheme, ThemeProvider } from 'expo-router';
import { Stack } from 'expo-router/stack';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';

import { band } from '@/services';
import { useSettings } from '@/store/settingsStore';
import { colors } from '@/theme';

const theme = {
  ...DarkTheme,
  colors: { ...DarkTheme.colors, background: colors.background, card: colors.background, text: colors.text, primary: colors.accent, border: colors.border },
};

export default function RootLayout() {
  // Try the band once when the app opens; failure just leaves the status as "not connected".
  useEffect(() => {
    if (useSettings.getState().bandDisplay.autoReconnect) void band.connect();
  }, []);

  return (
    <ThemeProvider value={theme}>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
    </ThemeProvider>
  );
}
