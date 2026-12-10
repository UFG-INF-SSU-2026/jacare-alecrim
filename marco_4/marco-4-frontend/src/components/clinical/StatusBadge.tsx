import React from 'react';
import { Text, View } from 'react-native';

import {
  type ClinicalStatus,
  continuousRadius,
  typography,
  useClinicalTheme,
} from '@/theme';

export interface StatusBadgeProps {
  status: ClinicalStatus;
  label: string;
  solid?: boolean;
  testID?: string;
}

export function StatusBadge({
  status,
  label,
  solid = false,
  testID,
}: StatusBadgeProps) {
  const { colors } = useClinicalTheme();
  const palette = colors.status[status];

  return (
    <View
      testID={testID}
      style={[
        continuousRadius('sm'),
        {
          flexDirection: 'row',
          alignItems: 'center',
          alignSelf: 'flex-start',
          gap: 6,
          paddingHorizontal: 10,
          paddingVertical: 4,
          borderWidth: 1,
          backgroundColor: solid ? palette.solid : palette.bg,
          borderColor: solid ? palette.solid : palette.border,
        },
      ]}>
      <View
        style={{
          height: 8,
          width: 8,
          borderRadius: 9999,
          backgroundColor: solid ? palette.onSolid : palette.solid,
        }}
      />
      <Text
        style={[
          typography.label,
          {
            fontVariant: ['tabular-nums'],
            color: solid ? palette.onSolid : palette.fg,
          },
        ]}>
        {label}
      </Text>
    </View>
  );
}
