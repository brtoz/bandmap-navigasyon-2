import { MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Switch, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { t, type StringKey } from '@/i18n';
import { colors, radius, spacing } from '@/theme';
import type { TravelMode } from '@/types';

export type IconName = ComponentProps<typeof MaterialCommunityIcons>['name'];

export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  return <MaterialCommunityIcons name={name} size={size} color={color} />;
}

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function PrimaryButton({
  label,
  icon,
  onPress,
  disabled,
  tone = 'accent',
}: {
  label: string;
  icon?: IconName;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'accent' | 'danger';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.primary,
        { backgroundColor: tone === 'danger' ? colors.danger : colors.accent },
        disabled && styles.disabled,
        pressed && styles.pressed,
      ]}>
      {icon ? <Icon name={icon} color={colors.accentText} /> : null}
      <Text style={styles.primaryLabel}>{label}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, onPress, label }: { icon: IconName; onPress: () => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}>
      <Icon name={icon} />
    </Pressable>
  );
}

const MODES: { mode: TravelMode; icon: IconName; label: StringKey }[] = [
  { mode: 'driving', icon: 'car', label: 'modeDriving' },
  { mode: 'cycling', icon: 'bike', label: 'modeCycling' },
  { mode: 'walking', icon: 'walk', label: 'modeWalking' },
];

export function ModeSelector({ value, onChange }: { value: TravelMode; onChange: (mode: TravelMode) => void }) {
  return (
    <View style={styles.modes}>
      {MODES.map(({ mode, icon, label }) => {
        const selected = mode === value;
        return (
          <Pressable
            key={mode}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => onChange(mode)}
            style={[styles.mode, selected && styles.modeSelected]}>
            <Icon name={icon} size={20} color={selected ? colors.accentText : colors.textMuted} />
            <Text style={[styles.modeLabel, selected && { color: colors.accentText }]}>{t(label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export function SwitchRow({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint?: string;
  value: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowLabel}>{label}</Text>
        {hint ? <Text style={styles.rowHint}>{hint}</Text> : null}
      </View>
      <Switch
        // The text beside it is a separate element, so the switch has to carry its own name.
        accessibilityLabel={label}
        accessibilityHint={hint}
        value={value}
        onValueChange={onChange}
        trackColor={{ false: colors.border, true: colors.accent }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
}

export function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipSelected]}>
      <Text style={[styles.chipLabel, selected && { color: colors.accentText }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.lg },
  primary: {
    minHeight: 52,
    borderRadius: radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.xl,
  },
  primaryLabel: { color: colors.accentText, fontSize: 17, fontWeight: '700' },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.7 },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modes: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: radius.md, padding: 4, gap: 4 },
  mode: {
    flex: 1,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: radius.sm + 2,
  },
  modeSelected: { backgroundColor: colors.accent },
  modeLabel: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52, gap: spacing.md },
  rowText: { flex: 1 },
  rowLabel: { color: colors.text, fontSize: 16 },
  rowHint: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceRaised,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipSelected: { backgroundColor: colors.accent },
  chipLabel: { color: colors.textMuted, fontSize: 14, fontWeight: '600' },
});
