import {
  TabList,
  type TabListProps,
  TabSlot,
  TabTrigger,
  type TabTriggerSlotProps,
  Tabs,
} from 'expo-router/ui';
import React from 'react';
import { Pressable, Text, View } from 'react-native';

import {
  continuousRadius,
  touchTarget,
  typography,
  useResponsiveLayout,
  useWardTheme,
} from '@/theme';

export default function AppTabs() {
  const { colors } = useWardTheme();

  return (
    <View className="flex-1" style={{ backgroundColor: colors.canvas }}>
      <Tabs style={{ flex: 1 }}>
        <TabList asChild>
          <ClinicalStationNavBar>
            <TabTrigger name="index" href="/" asChild>
              <StationNavTab>Painel clínico</StationNavTab>
            </TabTrigger>
            <TabTrigger name="explore" href="/explore" asChild>
              <StationNavTab>Tendências</StationNavTab>
            </TabTrigger>
          </ClinicalStationNavBar>
        </TabList>
        <TabSlot style={{ flex: 1 }} />
      </Tabs>
    </View>
  );
}

function StationNavTab({
  children,
  isFocused,
  ref: _ref,
  ...props
}: TabTriggerSlotProps) {
  const { colors } = useWardTheme();

  return (
    <Pressable
      {...props}
      className="px-3.5 justify-center items-center border active:opacity-75"
      style={[
        continuousRadius('sm'),
        {
          minHeight: 36,
          backgroundColor: isFocused ? colors.accentSoft : 'transparent',
          borderColor: isFocused ? colors.accent : 'transparent',
        },
      ]}>
      <Text
        style={[
          typography.label,
          { color: isFocused ? colors.accent : colors.textSecondary },
        ]}>
        {children}
      </Text>
    </Pressable>
  );
}

function ClinicalStationNavBar(props: TabListProps) {
  const { colors, mode, wardContextLabel, ambientLux, setModeOverride } =
    useWardTheme();
  const layout = useResponsiveLayout();

  return (
    <View
      {...props}
      className="w-full border-b"
      style={{
        backgroundColor: colors.surface,
        borderBottomColor: colors.border,
      }}>
      <View
        className="w-full self-center flex-row flex-wrap items-center justify-between gap-2 py-2.5"
        style={{
          maxWidth: layout.maxContentWidth,
          paddingHorizontal: layout.screenPadding,
        }}>
        <View className="flex-row items-center gap-2.5">
          <View
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: colors.accent }}
          />
          <Text style={[typography.cardTitle, { color: colors.textPrimary }]}>
            Enfermaria Inteligente
          </Text>
          {!layout.isCompact && (
            <Text
              className="tabular-nums px-2 py-0.5"
              style={[
                typography.telemetryMeta,
                continuousRadius('xs'),
                {
                  color: colors.textSecondary,
                  backgroundColor: colors.surfaceMuted,
                },
              ]}>
              quarto-204 · paciente-leito-A
            </Text>
          )}
        </View>

        <View className="flex-row items-center gap-2">
          <View className="flex-row items-center gap-1">{props.children}</View>

          <Pressable
            testID="nav-theme-toggle"
            accessibilityRole="button"
            accessibilityLabel={
              mode === 'nightRest'
                ? 'Alternar para modo clínico diurno'
                : 'Alternar para modo repouso noturno'
            }
            onPress={() =>
              setModeOverride(mode === 'nightRest' ? 'daylight' : 'nightRest')
            }
            className="border px-3 justify-center items-center active:opacity-75"
            style={[
              continuousRadius('sm'),
              {
                minHeight: touchTarget.minHeight - 8,
                backgroundColor:
                  mode === 'nightRest' ? colors.accentSoft : colors.surfaceMuted,
                borderColor:
                  mode === 'nightRest' ? colors.accent : colors.borderStrong,
              },
            ]}>
            <Text
              className="tabular-nums"
              style={[
                typography.label,
                {
                  color:
                    mode === 'nightRest' ? colors.accent : colors.textPrimary,
                },
              ]}>
              {wardContextLabel}
              {ambientLux !== null ? ` · ${Math.round(ambientLux)} lx` : ''}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
