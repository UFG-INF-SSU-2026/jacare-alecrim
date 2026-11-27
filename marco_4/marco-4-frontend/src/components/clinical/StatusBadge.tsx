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
      className="flex-row items-center gap-1.5 self-start px-2.5 py-1 border"
      style={[
        continuousRadius('sm'),
        {
          backgroundColor: solid ? palette.solid : palette.bg,
          borderColor: solid ? palette.solid : palette.border,
        },
      ]}>
      <View
        className="h-2 w-2 rounded-full"
        style={{
          backgroundColor: solid ? palette.onSolid : palette.solid,
        }}
      />
      <Text
        className="tabular-nums"
        style={[
          typography.label,
          { color: solid ? palette.onSolid : palette.fg },
        ]}>
        {label}
      </Text>
    </View>
  );
}
