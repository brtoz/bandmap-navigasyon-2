import { router } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { maneuverIcon, maneuverText } from '@/components/maneuver';
import { MapView } from '@/components/MapView';
import type { MapCamera } from '@/components/MapView.types';
import { Icon, PrimaryButton } from '@/components/ui';
import { useBandConnection } from '@/hooks/useBandConnection';
import { MAP } from '@/config';
import { navigationSession } from '@/features/navigation/session';
import { t } from '@/i18n';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import { colors, radius, spacing } from '@/theme';
import { formatClock, formatDistance, formatDuration } from '@/utils/format';

const KEEP_AWAKE_TAG = 'bandmap-navigation';

/** Keeps the phone screen on while mounted. Failing to do so is harmless, so errors are ignored. */
function KeepAwake() {
  useEffect(() => {
    activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => {});
    };
  }, []);
  return null;
}

export default function NavigateScreen() {
  const insets = useSafeAreaInsets();
  const nav = useNavigation((s) => s.nav);
  const route = useNavigation((s) => s.activeRoute);
  const location = useNavigation((s) => s.location);
  const rerouting = useNavigation((s) => s.rerouting);
  const keepScreenOn = useSettings((s) => s.navigation.keepScreenOn);
  const bandStatus = useBandConnection().status;

  // Opened without a running trip (for example after the app was restarted): go home.
  useEffect(() => {
    if (!route) router.replace('/');
  }, [route]);

  const lines = useMemo(() => (route ? [{ id: route.id, geometry: route.geometry, selected: true }] : []), [route]);
  const position = nav?.position ?? location ?? null;
  const bearing = nav?.bearing ?? 0;
  const camera = useMemo<MapCamera | null>(
    () => (position ? { kind: 'follow', center: position, bearing, zoom: MAP.navigationZoom, pitch: MAP.navigationPitch } : null),
    // Only the coordinates matter; a new object with the same position must not move the camera.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [position?.lat, position?.lng, bearing],
  );
  const padding = useMemo(() => ({ top: insets.top + 150, bottom: 130 }), [insets.top]);

  if (!route || !nav || !camera) return <View style={styles.screen} />;

  const stop = () => {
    navigationSession.stop();
    router.replace('/');
  };

  const arrived = nav.status === 'arrived';
  const offRoute = nav.status === 'off_route';
  const maneuver = nav.nextManeuver;
  const street = nav.nextStreet || nav.currentStreet;

  return (
    <View style={styles.screen}>
      {keepScreenOn ? <KeepAwake /> : null}
      <MapView style={StyleSheet.absoluteFill} camera={camera} routes={lines} position={position} destination={route.destination} padding={padding} />

      <View style={[styles.banner, { top: insets.top + spacing.md }, offRoute && { backgroundColor: colors.warning }]}>
        {arrived ? (
          <>
            <Icon name="map-marker-check" size={56} color={colors.accentText} />
            <Text style={styles.bannerTitle}>{t('arrived')}</Text>
          </>
        ) : offRoute ? (
          <>
            {rerouting ? <ActivityIndicator color="#1A1300" size="large" /> : <Icon name="alert" size={48} color="#1A1300" />}
            <View style={{ flex: 1 }}>
              <Text style={[styles.bannerTitle, { color: '#1A1300' }]}>{t('offRoute')}</Text>
              <Text style={[styles.bannerStreet, { color: '#1A1300' }]}>{t('rerouting')}</Text>
            </View>
          </>
        ) : maneuver ? (
          <>
            <Icon name={maneuverIcon(maneuver.type)} size={64} color={colors.accentText} />
            <View style={{ flex: 1 }}>
              <Text style={styles.bannerDistance}>{formatDistance(nav.distanceToManeuver)}</Text>
              <Text style={styles.bannerStreet} numberOfLines={2}>
                {maneuverText(maneuver)}
                {street && maneuver.type !== 'arrive' ? ` · ${street}` : ''}
              </Text>
            </View>
          </>
        ) : null}
      </View>

      {/* Whether the band is receiving this trip: green when linked. Hidden where there is no band link. */}
      {bandStatus === 'unsupported' ? null : (
        <View style={[styles.bandBadge, { top: insets.top + spacing.md + 112 }]}>
          <Icon name="watch" size={18} color={bandStatus === 'connected' ? colors.success : colors.textMuted} />
        </View>
      )}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.md }]}>
        {arrived ? (
          <View style={{ flex: 1 }}>
            <PrimaryButton label={t('done')} icon="check" onPress={stop} />
          </View>
        ) : (
          <>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{formatDuration(nav.durationRemaining)}</Text>
              <Text style={styles.statLabel}>
                {formatDistance(nav.distanceRemaining)} · {nav.eta !== null ? formatClock(nav.eta) : '--:--'}
              </Text>
            </View>
            {nav.speed.limitKmh !== undefined ? (
              <View style={styles.limit} accessibilityLabel={`${t('speedLimit')} ${nav.speed.limitKmh}`}>
                <Text style={styles.limitValue}>{nav.speed.limitKmh}</Text>
              </View>
            ) : null}
            <View style={styles.speed}>
              <Text
                style={[
                  styles.speedValue,
                  nav.speed.limitKmh !== undefined && nav.speed.kmh > nav.speed.limitKmh + 3 && { color: colors.danger },
                ]}>{Math.round(nav.speed.kmh)}</Text>
              <Text style={styles.speedUnit}>{t('kmh')}</Text>
            </View>
            <PrimaryButton label={t('stop')} icon="close" tone="danger" onPress={stop} />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  banner: {
    position: 'absolute', left: spacing.lg, right: spacing.lg, minHeight: 104,
    flexDirection: 'row', alignItems: 'center', gap: spacing.lg,
    backgroundColor: colors.maneuver, borderRadius: radius.lg, padding: spacing.lg,
  },
  bannerDistance: { color: colors.accentText, fontSize: 38, fontWeight: '800' },
  bannerTitle: { color: colors.accentText, fontSize: 24, fontWeight: '800' },
  bannerStreet: { color: colors.accentText, fontSize: 19, fontWeight: '600', marginTop: 2 },
  bottom: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.lg,
    backgroundColor: colors.background, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg, paddingTop: spacing.lg,
  },
  bandBadge: {
    position: 'absolute', right: spacing.lg, width: 36, height: 36, borderRadius: 18,
    backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center',
  },
  stat: { flex: 1 },
  statValue: { color: colors.text, fontSize: 28, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 16, marginTop: 2 },
  speed: { alignItems: 'center', minWidth: 56 },
  limit: {
    width: 44, height: 44, borderRadius: 22, borderWidth: 4, borderColor: '#D93025', backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  limitValue: { color: '#111111', fontSize: 16, fontWeight: '800' },
  speedValue: { color: colors.text, fontSize: 28, fontWeight: '800' },
  speedUnit: { color: colors.textMuted, fontSize: 13 },
});
