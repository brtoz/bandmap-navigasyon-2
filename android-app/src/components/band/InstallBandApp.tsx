import { useEffect, useState } from 'react';
import { Linking, StyleSheet, Text, View } from 'react-native';

import { Card, PrimaryButton } from '@/components/ui';
import { t, type StringKey } from '@/i18n';
import { installError, logAge, logError } from '@/services/band/installErrors';
import {
  bundledBandApp,
  installFlow,
  openCompanion,
  openCompanionSettings,
  RELEASES_URL,
  useInstallFlow,
} from '@/services/band/installer';
import type { InstallStep, LogBand } from '@/services/band/installFlow';
import { useBandApp } from '@/store/bandAppStore';
import { colors, spacing } from '@/theme';

import { InstallFailure, ShareReport } from './InstallFailure';
import { ChoiceRow, ProgressBar, SecondaryButton } from './parts';

const STEP_LABEL: Record<InstallStep, StringKey> = {
  connecting: 'installStepConnecting',
  authenticating: 'installStepAuthenticating',
  checking: 'installStepChecking',
  sending: 'installStepSending',
  installing: 'installStepInstalling',
};

const bandTitle = (band: LogBand) => [band.name, band.tail ? t('installBandTail', { tail: band.tail }) : ''].filter(Boolean).join(' · ');

const bandAge = (band: LogBand, now: number) => {
  const age = logAge(band.lastSeen, now);
  return age ? t(age.text, { n: age.n }) : '';
};

/** Installs the band app that this build carries: log file, band, install. */
export function InstallBandApp({ bandAppMissing }: { bandAppMissing: boolean }) {
  const flow = useInstallFlow();
  const installed = useBandApp((s) => s.installed);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState<StringKey | null>(null);

  useEffect(() => {
    installFlow.enter();
    return () => installFlow.leave();
  }, []);

  if (!bundledBandApp) {
    return (
      <Card style={styles.card}>
        <Text style={styles.title}>{t('installTitle')}</Text>
        <Text style={styles.text}>{t('installDownloadHint')}</Text>
        <SecondaryButton label={t('installDownload')} icon="open-in-new" onPress={() => void Linking.openURL(RELEASES_URL).catch(() => undefined)} />
      </Card>
    );
  }

  const version = bundledBandApp.versionName;
  // Not shown when Mi Fitness says that the band has no BandMap: it was removed since.
  const known = bandAppMissing ? null : installed;
  // Also after an install that failed while another screen was open.
  const open = expanded || flow.phase !== 'idle' || flow.installError !== null;
  const chosen = flow.bands.find((b) => b.index === flow.selected);
  const installing = flow.phase === 'installing';

  const openMiFitness = async (page: () => Promise<boolean>) => setNotice((await page()) ? null : 'bandErrNoCompanion');

  const failure = flow.installError ? (
    <InstallFailure code={flow.installError} report={flow.report} onForceStop={() => void openMiFitness(openCompanionSettings)} />
  ) : null;

  const installButton = (
    <PrimaryButton
      label={t(flow.installError && chosen ? 'retry' : 'installStart')}
      icon="watch-import"
      disabled={!chosen || flow.phase !== 'ready'}
      onPress={() => void installFlow.install()}
    />
  );

  if (flow.phase === 'done') {
    return (
      <Card style={styles.card}>
        <Text style={styles.done} accessibilityLiveRegion="polite">
          {t(flow.alreadyInstalled ? 'installAlready' : 'installDone')}: BandMap {version}
        </Text>
        <Text style={styles.text}>{t('installDoneOpen')}</Text>
        <SecondaryButton label={t('installOpenMiFitness')} icon="open-in-app" onPress={() => void openMiFitness(openCompanion)} />
        {notice ? <Text style={styles.bad}>{t(notice)}</Text> : null}
        <Text style={styles.text}>{t('installDoneConnect')}</Text>
        <Text style={styles.detail}>{t('installZipNote')}</Text>
        <ShareReport report={flow.report} />
        <SecondaryButton
          label={t('done')}
          onPress={() => {
            setExpanded(false);
            installFlow.reset();
          }}
        />
      </Card>
    );
  }

  if (installing) {
    const label = flow.cancelling ? t('installCancelling') : t(flow.step ? STEP_LABEL[flow.step] : 'installPreparing');
    // The other steps last moments; a percentage only says something for these two.
    const counts = flow.step === 'sending' || flow.step === 'installing';
    return (
      <Card style={styles.card}>
        <Text style={styles.title}>{chosen ? bandTitle(chosen) : t('installTitle')}</Text>
        <Text style={styles.text} accessibilityLiveRegion="polite">
          {label}
          {counts && !flow.cancelling ? ` · ${t('installPercent', { n: Math.round(flow.progress * 100) })}` : ''}
        </Text>
        <ProgressBar value={flow.progress} label={label} />
        <Text style={styles.detail}>{t('installStep3Hint')}</Text>
        <SecondaryButton label={t('installCancel')} icon="close" disabled={flow.cancelling} onPress={() => void installFlow.cancel()} />
      </Card>
    );
  }

  return (
    <>
      <Card style={styles.card}>
        <Text style={styles.title}>{t('installTitle')}</Text>
        <Text style={styles.text}>{t('installIntro')}</Text>
        <Text style={styles.detail}>
          {t('installBundled', { v: version })}
          {known ? `\n${t('installInstalled', { v: known.versionName })}` : ''}
        </Text>
        {open ? (
          <Text style={styles.detail}>{t('installPrivacy')}</Text>
        ) : (
          <SecondaryButton
            label={t(!known ? 'installBegin' : known.versionCode < bundledBandApp.versionCode ? 'installUpdate' : 'installRepeat')}
            icon="watch-import"
            onPress={() => setExpanded(true)}
          />
        )}
      </Card>

      {open ? (
        <>
          {/* First, so that it is on the screen without scrolling; the steps stay for another log. */}
          {failure ? (
            <Card style={styles.card}>
              {failure}
              {chosen && flow.installError && installError(flow.installError).action !== 'none' ? installButton : null}
            </Card>
          ) : null}

          <Card style={styles.card}>
            <Text style={styles.title}>{t('installStep1')}</Text>
            <Text style={styles.text}>• {t('installStep1Open')}</Text>
            <Text style={styles.text}>• {t('installStep1Export')}</Text>
            <Text style={styles.text}>• {t('installStep1Return')}</Text>
            <SecondaryButton label={t('installOpenMiFitness')} icon="open-in-app" onPress={() => void openMiFitness(openCompanion)} />
            {notice ? <Text style={styles.bad}>{t(notice)}</Text> : null}
          </Card>

          <Card style={styles.card}>
            <Text style={styles.title}>{t('installStep2')}</Text>
            <Text style={styles.text}>{t('installStep2Hint')}</Text>
            <SecondaryButton
              label={t(flow.phase === 'picking' ? 'installPicking' : flow.bands.length > 0 ? 'installPickAgain' : 'installPick')}
              icon="folder-zip-outline"
              disabled={flow.phase === 'picking'}
              onPress={() => {
                // Keeps the section open for whatever comes out of it.
                setExpanded(true);
                void installFlow.pick();
              }}
            />
            {flow.logError ? (
              <Text style={styles.bad} accessibilityLiveRegion="polite">
                {t(logError(flow.logError), { model: flow.models.join(', ') || '?' })}
              </Text>
            ) : null}
            {flow.bands.length > 1 ? (
              <>
                <Text style={styles.text}>{t('installChooseBand')}</Text>
                {flow.bands.map((b) => (
                  <ChoiceRow
                    key={b.index}
                    title={bandTitle(b)}
                    detail={bandAge(b, flow.readAt)}
                    selected={b.index === flow.selected}
                    onPress={() => installFlow.select(b.index)}
                  />
                ))}
              </>
            ) : null}
            {chosen ? (
              <>
                {flow.bands.length === 1 ? (
                  <View>
                    <Text style={styles.found}>{bandTitle(chosen)}</Text>
                    <Text style={styles.detail}>{bandAge(chosen, flow.readAt)}</Text>
                  </View>
                ) : null}
                {chosen.bonded === false ? <Text style={styles.warning}>{t('installNotPaired')}</Text> : null}
                {chosen.repaired ? <Text style={styles.detail}>{t('installRepaired')}</Text> : null}
                {chosen.deviceId ? <Text style={styles.detail}>{t('installDeviceIdSaved')}</Text> : null}
              </>
            ) : null}
            <Text style={styles.detail}>{t('installZipNote')}</Text>
          </Card>

          {failure && chosen ? null : (
            <Card style={styles.card}>
              <Text style={styles.title}>{t('installStep3')}</Text>
              <Text style={styles.text}>{t('installStep3Hint')}</Text>
              {installButton}
            </Card>
          )}
        </>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  card: { gap: spacing.md },
  title: { color: colors.text, fontSize: 17, fontWeight: '700' },
  text: { color: colors.text, fontSize: 15, lineHeight: 21 },
  detail: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  found: { color: colors.success, fontSize: 16, fontWeight: '600' },
  done: { color: colors.success, fontSize: 18, fontWeight: '700' },
  warning: { color: colors.warning, fontSize: 14, lineHeight: 19 },
  bad: { color: colors.danger, fontSize: 14, lineHeight: 19 },
});
