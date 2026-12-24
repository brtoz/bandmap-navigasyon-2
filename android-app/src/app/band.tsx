import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InstallBandApp } from '@/components/band/InstallBandApp';
import { Card, Icon, IconButton, PrimaryButton } from '@/components/ui';
import { BAND_LABEL, useBandConnection } from '@/hooks/useBandConnection';
import { language, t } from '@/i18n';
import { band } from '@/services';
import { useInstallFlow } from '@/services/band/installer';
import { useBandApp } from '@/store/bandAppStore';
import { useSettings } from '@/store/settingsStore';
import { colors, radius, spacing } from '@/theme';
import { formatClock } from '@/utils/format';

type TestResult = 'none' | 'sending' | 'sent' | 'failed';

export default function BandScreen() {
  const insets = useSafeAreaInsets();
  const connection = useBandConnection();
  const [test, setTest] = useState<TestResult>('none');
  const [lastReply, setLastReply] = useState<string | null>(null);
  const [manual, setManual] = useState(false);
  const installing = useInstallFlow().phase === 'installing';
  const deviceId = useSettings((s) => s.bandDeviceId);
  const setDeviceId = useSettings((s) => s.setBandDeviceId);

  useEffect(
    () => band.onBandEvent((event) => setLastReply(`${formatClock(Date.now())} · ${event.t}${event.t === 'ack' ? ` #${event.seq}` : ''}`)),
    [],
  );

  const connected = connection.status === 'connected';
  // Connecting goes through Mi Fitness, which would take the link away from a running install.
  const busy = connection.status === 'connecting' || installing;

  const connect = () => {
    // The user wants the normal link again, so it may also be set up when the app starts.
    useBandApp.setState({ leaveLinkFree: false });
    void band.connect();
  };

  const sendTest = async () => {
    setTest('sending');
    const ok = await band.sendNavigation({
      t: 'nav', seq: Date.now() % 100000, m: 'turn_left', d: 120, s: 'Şehit Muhtar Caddesi',
      v: 34, eta: formatClock(Date.now() + 7 * 60_000), rem: 2400, dur: 7, p: 35, vib: 1, l: language,
      // A sample map: straight ahead, then a left turn, with two side roads.
      map: {
        r: [106, 358, 106, 190, 20, 178, -4, 176], s: [106, 255, 130, 255, 60, 184, 60, 160], m: [106, 190],
        w: [106, 220, 106, 190, 82, 187], a: 12,
        b: [122, 204, 60, 44, 20, 206, 66, 50, 124, 110, 70, 60, 14, 90, 74, 64, 126, 280, 56, 40, 30, 290, 54, 46],
      },
    });
    setTest(ok ? 'sent' : 'failed');
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.lg }}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <Text style={styles.title}>{t('bandTitle')}</Text>
      </View>

      <Card style={styles.status}>
        <Icon name="watch" size={32} color={connected ? colors.success : colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={styles.statusText}>{t(BAND_LABEL[connection.status], { name: connection.device?.name ?? '' })}</Text>
          {connection.detail ? <Text selectable style={styles.detail}>{connection.detail}</Text> : null}
        </View>
      </Card>

      {connection.status === 'unsupported' ? null : (
        <>
          <PrimaryButton label={t(connected ? 'bandReconnect' : 'bandConnect')} icon="watch" disabled={busy} onPress={connect} />
          <PrimaryButton label={t('bandOpenApp')} icon="play" disabled={!connected || installing} onPress={() => void band.launchBandApp()} />
          <PrimaryButton label={t('bandSendTest')} icon="navigation" disabled={!connected || installing || test === 'sending'} onPress={() => void sendTest()} />
          {test === 'sent' ? <Text style={styles.ok}>{t('bandTestSent')}</Text> : null}
          {test === 'failed' ? <Text style={styles.bad}>{t('bandTestFailed')}</Text> : null}
        </>
      )}

      <InstallBandApp bandAppMissing={connection.status === 'app_missing'} />

      {connection.status === 'unsupported' ? null : (
        <>
          <Card style={{ gap: spacing.sm }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: manual }}
              onPress={() => setManual(!manual)}
              style={({ pressed }) => [styles.toggle, pressed && { opacity: 0.7 }]}>
              <View style={{ flex: 1 }}>
                <Text style={styles.statusText}>{t('bandDeviceId')}</Text>
                <Text style={styles.detail}>{deviceId.trim() ? t('bandDeviceIdSaved', { id: deviceId.trim() }) : t('bandDeviceIdNone')}</Text>
              </View>
              <Text style={styles.detail}>{t(manual ? 'bandDeviceIdHide' : 'bandDeviceIdManual')}</Text>
              <Icon name={manual ? 'chevron-up' : 'chevron-down'} color={colors.textMuted} />
            </Pressable>
            {manual ? (
              <>
                <TextInput
                  value={deviceId}
                  onChangeText={setDeviceId}
                  accessibilityLabel={t('bandDeviceId')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  placeholder={t('bandDeviceIdPlaceholder')}
                  placeholderTextColor={colors.textMuted}
                  style={styles.input}
                />
                <Text style={styles.detail}>{t('bandDeviceIdHint')}</Text>
              </>
            ) : null}
          </Card>
          <Card>
            <Text style={styles.detail}>{t('bandLastReply')}</Text>
            <Text style={styles.statusText}>{lastReply ?? t('bandNoReply')}</Text>
          </Card>
        </>
      )}

      <Text style={styles.hint}>{t('bandHelp')}</Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { color: colors.text, fontSize: 24, fontWeight: '800' },
  status: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  statusText: { color: colors.text, fontSize: 16, fontWeight: '600' },
  detail: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  ok: { color: colors.success, fontSize: 14 },
  bad: { color: colors.danger, fontSize: 14 },
  hint: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 48 },
  input: { minHeight: 48, borderRadius: radius.md, backgroundColor: colors.surfaceRaised, color: colors.text, fontSize: 16, paddingHorizontal: spacing.md },
});
