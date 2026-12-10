import '../global.css';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { AuthProvider } from '@/api/auth';
import { AnimatedSplashOverlay } from '@/components/animated-icon';
import AppTabs from '@/components/app-tabs';
import { WardThemeProvider, useWardTheme } from '@/theme';

SplashScreen.preventAutoHideAsync();

function NavigationThemeBridge() {
  const { colors } = useWardTheme();

  const navigationTheme = useMemo(() => {
    const base = colors.isDark ? DarkTheme : DefaultTheme;
    return {
      ...base,
      colors: {
        ...base.colors,
        primary: colors.accent,
        background: colors.canvas,
        card: colors.surface,
        text: colors.textPrimary,
        border: colors.border,
        notification: colors.status.critical.solid,
      },
    };
  }, [colors]);

  return (
    <ThemeProvider value={navigationTheme}>
      <StatusBar style={colors.isDark ? 'light' : 'dark'} />
      <View className="flex-1" style={{ backgroundColor: colors.canvas }}>
        <AnimatedSplashOverlay />
        <AppTabs />
      </View>
    </ThemeProvider>
  );
}

export default function TabLayout() {
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <WardThemeProvider>
          <NavigationThemeBridge />
        </WardThemeProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
