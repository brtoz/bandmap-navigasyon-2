import { router } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, Chip, IconButton, ModeSelector, SwitchRow } from '@/components/ui';
import { t } from '@/i18n';
import { useSettings } from '@/store/settingsStore';
import { colors, spacing } from '@/theme';
import type { TravelMode } from '@/types';

/** Distances offered per travel mode; the user switches each one on or off. */
const ALERT_CHOICES: Record<TravelMode, number[]> = {
  driving: [1000, 500, 200, 100, 50],
  cycling: [500, 200, 100, 50, 20],
  walking: [200, 100, 50, 20],
};

function label(metres: number) {
  return metres >= 1000 ? `${metres / 1000} km` : `${metres} m`;
}

export default function SettingsScreen() {
  const insets = useSafeAreaInsets();
  const navigation = useSettings((s) => s.navigation);
  const bandDisplay = useSettings((s) => s.bandDisplay);
  const map = useSettings((s) => s.map);
  const { setMode, updateNavigation, updateBandDisplay, updateMap, toggleAlertDistance, reset } = useSettings.getState();
  const mode = navigation.mode;

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.lg }}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <Text style={styles.title}>{t('settings')}</Text>
      </View>

      <Text style={styles.section}>{t('settingsAlerts')}</Text>
      <Card style={{ gap: spacing.md }}>
        <ModeSelector value={mode} onChange={setMode} />
        <Text style={styles.hint}>{t('settingsAlertsHint')}</Text>
        <View style={styles.chips}>
          {ALERT_CHOICES[mode].map((metres) => (
            <Chip
              key={metres}
              label={label(metres)}
              selected={navigation.alertDistances[mode].includes(metres)}
              onPress={() => toggleAlertDistance(mode, metres)}
            />
          ))}
        </View>
      </Card>

      <Text style={styles.section}>{t('settingsVibration')}</Text>
      <Card>
        <SwitchRow label={t('vibrateAlerts')} value={navigation.vibrateOnAlerts} onChange={(v) => updateNavigation({ vibrateOnAlerts: v })} />
        <SwitchRow label={t('vibrateOffRoute')} value={navigation.vibrateOnOffRoute} onChange={(v) => updateNavigation({ vibrateOnOffRoute: v })} />
        <SwitchRow label={t('vibrateArrival')} value={navigation.vibrateOnArrival} onChange={(v) => updateNavigation({ vibrateOnArrival: v })} />
      </Card>

      <Text style={styles.section}>{t('settingsNavigation')}</Text>
      <Card>
        <SwitchRow label={t('autoReroute')} value={navigation.autoReroute} onChange={(v) => updateNavigation({ autoReroute: v })} />
        <SwitchRow label={t('keepScreenOn')} hint={t('keepScreenOnHint')} value={navigation.keepScreenOn} onChange={(v) => updateNavigation({ keepScreenOn: v })} />
      </Card>

      <Text style={styles.section}>{t('settingsMap')}</Text>
      <Card>
        <SwitchRow label={t('mapTerrain')} hint={t('mapTerrainHint')} value={map.terrain} onChange={(v) => updateMap({ terrain: v })} />
      </Card>

      <Text style={styles.section}>{t('settingsBand')}</Text>
      <Card>
        <SwitchRow
          label={t('bandSendMap')}
          hint={t('bandSendMapHint')}
          value={bandDisplay.mode === 'map'}
          onChange={(v) => updateBandDisplay({ mode: v ? 'map' : 'text' })}
        />
        <SwitchRow label={t('showStreet')} value={bandDisplay.showStreet} onChange={(v) => updateBandDisplay({ showStreet: v })} />
        <SwitchRow label={t('showSpeed')} value={bandDisplay.showSpeed} onChange={(v) => updateBandDisplay({ showSpeed: v })} />
        <SwitchRow label={t('showSpeedLimit')} value={bandDisplay.showSpeedLimit} onChange={(v) => updateBandDisplay({ showSpeedLimit: v })} />
        <SwitchRow label={t('showEta')} value={bandDisplay.showEta} onChange={(v) => updateBandDisplay({ showEta: v })} />
        <Text style={styles.hint}>{t('settingsBandHint')}</Text>
      </Card>

      <Pressable accessibilityRole="button" onPress={() => router.push('/credits')} style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]}>
        <Text style={styles.linkLabel}>{t('credits')}</Text>
        <Text style={styles.hint}>{t('creditsHint')}</Text>
      </Pressable>

      <Pressable accessibilityRole="button" onPress={reset} style={({ pressed }) => [styles.reset, pressed && { opacity: 0.7 }]}>
        <Text style={styles.resetLabel}>{t('reset')}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  section: { color: colors.textMuted, fontSize: 13, fontWeight: '700', marginBottom: -spacing.sm },
  hint: { color: colors.textMuted, fontSize: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  link: { minHeight: 56, justifyContent: 'center', gap: 2, paddingHorizontal: spacing.lg, borderRadius: 16, backgroundColor: colors.surface },
  linkLabel: { color: colors.text, fontSize: 16, fontWeight: '600' },
  reset: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  resetLabel: { color: colors.danger, fontSize: 16, fontWeight: '600' },
});
