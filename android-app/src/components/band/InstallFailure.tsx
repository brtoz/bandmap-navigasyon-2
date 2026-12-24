import { Linking, Platform, Share, StyleSheet, Text, View } from 'react-native';

import { t, type StringKey } from '@/i18n';
import { installError } from '@/services/band/installErrors';
import { RELEASES_URL } from '@/services/band/installer';
import { colors, spacing } from '@/theme';

import { SecondaryButton } from './parts';

/** Ways to make Mi Fitness let go of the band, mildest first. */
const FREE_LINK: StringKey[] = [
  'installFreeRetry',
  'installFreeStop',
  'installFreeBluetooth',
  // The permission exists from Android 12 on.
  ...(Platform.OS === 'android' && Platform.Version >= 31 ? (['installFreeNearby'] as const) : []),
  'installFreeRestart',
];

/** Why an install failed and what the user can do about it. The caller adds the button to try again. */
export function InstallFailure({ code, report, onForceStop }: { code: string; report: string; onForceStop: () => void }) {
  const { text, action } = installError(code);
  const cancelled = code === 'CANCELLED';
  return (
    <View style={styles.box} accessibilityLiveRegion="polite">
      {cancelled ? null : <Text style={styles.title}>{t('installFailedTitle')}</Text>}
      <Text style={styles.text}>{t(text)}</Text>

      {action === 'freeLink' ? (
        <>
          <Text style={styles.text}>{t('installFreeTitle')}</Text>
          {FREE_LINK.map((key, i) => (
            <Text key={key} style={styles.text}>
              {i + 1}. {t(key)}
            </Text>
          ))}
          <SecondaryButton label={t('installForceStop')} icon="cog-outline" onPress={onForceStop} />
          <Text style={styles.detail}>{t('installFreeAfter')}</Text>
        </>
      ) : null}
      {action === 'permission' ? (
        <SecondaryButton label={t('installAppSettings')} icon="cog-outline" onPress={() => void Linking.openSettings().catch(() => undefined)} />
      ) : null}
      {action === 'download' ? (
        <SecondaryButton label={t('installDownload')} icon="open-in-new" onPress={() => void Linking.openURL(RELEASES_URL).catch(() => undefined)} />
      ) : null}

      {cancelled ? null : <Text selectable style={styles.detail}>{t('installErrorCode', { code })}</Text>}
      {cancelled ? null : <ShareReport report={report} />}
    </View>
  );
}

/** Offers the technical report of the last attempt, when there is one. */
export function ShareReport({ report }: { report: string }) {
  if (!report) return null;
  return (
    <>
      <SecondaryButton label={t('installReport')} icon="share-variant" onPress={() => void Share.share({ message: report }).catch(() => undefined)} />
      <Text style={styles.detail}>{t('installReportHint')}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  box: { gap: spacing.sm },
  title: { color: colors.danger, fontSize: 16, fontWeight: '700' },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  detail: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
});
