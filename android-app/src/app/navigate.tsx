import { router } from 'expo-router';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { maneuverIcon, maneuverText } from '@/components/maneuver';
import { MapView } from '@/components/MapView';
import type { MapCamera } from '@/components/MapView.types';
import { Icon, PrimaryButton } from '@/components/ui';
import { useGlide } from '@/hooks/useGlide';
import { useVisibleNavigation } from '@/hooks/useVisibleNavigation';
import { BAND_LABEL, useBandConnection } from '@/hooks/useBandConnection';
import { MAP } from '@/config';
import { navigationSession } from '@/features/navigation/session';
import { t } from '@/i18n';
import { followZoom, turnArrow } from '@/navigation-engine';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import { colors, radius, spacing } from '@/theme';
import { formatClock, formatDistance, formatDuration } from '@/utils/format';

const KEEP_AWAKE_TAG = 'bandmap-navigation';
/** Height of the bottom panel before it has been measured. */
const PANEL_HEIGHT = 110;
/** How far above that panel the traveller's arrow stands. */
const TRAVELLER_ABOVE_PANEL = 150;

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

/** Ends the trip. dismissTo returns to the home screen already there; replace would add another. */
function endTrip() {
  navigationSession.stop();
  router.dismissTo('/');
}

export default function NavigateScreen() {
  const insets = useSafeAreaInsets();
  const nav = useVisibleNavigation((s) => s.nav);
  const route = useVisibleNavigation((s) => s.activeRoute);
  const location = useVisibleNavigation((s) => s.location);
  const rerouting = useVisibleNavigation((s) => s.rerouting);
  const rerouteFailed = useVisibleNavigation((s) => s.rerouteFailed);
  const autoReroute = useSettings((s) => s.navigation.autoReroute);
  const keepScreenOn = useSettings((s) => s.navigation.keepScreenOn);
  const bandStatus = useBandConnection().status;

  // Opened without a running trip (for example after the app was restarted): go home.
  useEffect(() => {
    if (!route) router.dismissTo('/');
  }, [route]);

  // Back would leave this screen with the trip still running and no way to return to it.
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (useNavigation.getState().nav?.status === 'arrived') endTrip();
      else
        Alert.alert(
          t('endTripTitle'),
          undefined,
          [
            { text: t('keepNavigating'), style: 'cancel' },
            { text: t('endTrip'), style: 'destructive', onPress: endTrip },
          ],
          { cancelable: true },
        );
      return true;
    });
    return () => listener.remove();
  }, []);

  const [screen, setScreen] = useState<{ height: number } | null>(null);
  const [panel, setPanel] = useState(PANEL_HEIGHT);
  // `turn` grows each time the user asks to go back to the arrow.
  const [follow, setFollow] = useState({ on: true, turn: 0 });
  const [zoomBy, setZoomBy] = useState(0);

  const lines = useMemo(() => (route ? [{ id: route.id, geometry: route.geometry, selected: true }] : []), [route]);
  const lost = nav?.status === 'off_route';
  const along = route && nav ? route.distance - nav.distanceRemaining : 0;
  const zoom = (route && nav ? followZoom(route.mode, nav.speed.kmh, lost ? 0 : nav.distanceToManeuver) : 17) + zoomBy;
  const glide = useGlide(lost ? null : route, along, zoom, nav?.speed.kmh ?? 0);
  // On the route the road gives position and direction; off it, the phone's own fix does.
  const position = lost ? (nav.position ?? location) : (glide?.position ?? location);
  const heading = lost ? (nav.heading ?? nav.bearing) : (glide?.heading ?? 0);
  const shownZoom = lost ? zoom : (glide?.zoom ?? zoom);
  const lat = position?.lat;
  const lng = position?.lng;
  const live = useMemo<MapCamera | null>(
    () =>
      lat !== undefined && lng !== undefined
        ? {
            kind: 'follow', center: { lat, lng }, bearing: heading, zoom: shownZoom, pitch: MAP.navigationPitch, turn: follow.turn,
            // On the route a new position comes every 100 ms, off it with each fix.
            duration: lost ? 900 : 140,
          }
        : null,
    [lat, lng, heading, shownZoom, follow.turn, lost],
  );
  // While the user looks around, the camera stays as it was when they took over.
  const [held, setHeld] = useState<{ camera: MapCamera | null; padding: { top: number; bottom: number } } | null>(null);
  // On arrival the map goes back to the traveller by itself.
  const following = follow.on || nav?.status === 'arrived';
  const camera = following ? live : (held?.camera ?? live);
  const freshPadding = useMemo(() => {
    const bottom = panel;
    // The traveller stands low on the screen, so most of it shows the road ahead.
    const top = screen ? Math.max(insets.top + 140, screen.height - bottom - 2 * TRAVELLER_ABOVE_PANEL) : insets.top + 140;
    return { top, bottom };
  }, [insets.top, panel, screen]);
  const padding = following ? freshPadding : (held?.padding ?? freshPadding);
  const turnAt = route && nav ? route.steps[nav.stepIndex + 1] : undefined;
  const arrow = useMemo(
    () => (route && turnAt && turnAt.maneuver.type !== 'arrive' ? turnArrow(route, turnAt.startDistance) : null),
    [route, turnAt],
  );

  if (!route || !nav || !camera) return <View style={styles.screen} />;

  const release = () => {
    if (!following) return;
    setHeld({ camera: live, padding });
    setFollow((f) => ({ ...f, on: false }));
  };
  const recenter = () => setFollow((f) => ({ on: true, turn: f.turn + 1 }));
  const zoomStep = (by: number) => {
    setZoomBy((z) => Math.max(-2.5, Math.min(1.5, z + by)));
    if (!follow.on) recenter();
  };

  const arrived = nav.status === 'arrived';
  const lostText = rerouting ? 'rerouting' : !autoReroute ? 'returnToRoute' : rerouteFailed ? 'rerouteFailed' : 'rerouting';
  const maneuver = nav.nextManeuver;
  const street = nav.nextStreet || (maneuver?.type === 'straight' ? nav.currentStreet : '');
  const after = route.steps[nav.stepIndex + 2];
  // A second maneuver right after the first is announced with it.
  const soon = maneuver && after && maneuver.type !== 'arrive' && after.startDistance - route.steps[nav.stepIndex + 1].startDistance <= 150 ? after.maneuver : null;
  const { kmh, limitKmh, limitEstimated } = nav.speed;
  const over = limitKmh !== undefined && kmh > limitKmh + 3;

  return (
    <View style={styles.screen} onLayout={(e) => setScreen({ height: e.nativeEvent.layout.height })}>
      {keepScreenOn ? <KeepAwake /> : null}
      <MapView
        style={StyleSheet.absoluteFill}
        camera={camera}
        following={following}
        routes={lines}
        position={position}
        heading={heading}
        turnArrow={lost ? null : arrow}
        destination={route.destination}
        padding={padding}
        onUserMove={release}
      />

      <View style={[styles.top, { top: insets.top + spacing.sm }]} pointerEvents="box-none">
        <View style={[styles.banner, lost && { backgroundColor: colors.warning }]}>
          {arrived ? (
            <>
              <Icon name="map-marker-check" size={56} color={colors.accentText} />
              <Text style={styles.bannerTitle}>{t('arrived')}</Text>
            </>
          ) : lost ? (
            <>
              {rerouting ? <ActivityIndicator color="#1A1300" size="large" /> : <Icon name="alert" size={48} color="#1A1300" />}
              <View style={{ flex: 1 }}>
                <Text style={[styles.bannerTitle, { color: '#1A1300' }]}>{t('offRoute')}</Text>
                <Text style={[styles.bannerStreet, { color: '#1A1300' }]}>{t(lostText)}</Text>
              </View>
            </>
          ) : maneuver ? (
            <>
              <Icon name={maneuverIcon(maneuver.type)} size={72} color={colors.accentText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.bannerDistance}>{nav.distanceToManeuver < 8 ? t('now') : formatDistance(nav.distanceToManeuver)}</Text>
                {!street || maneuver.type === 'roundabout' ? (
                  <Text style={styles.bannerAction} numberOfLines={1}>{maneuverText(maneuver)}</Text>
                ) : null}
                {street ? <Text style={styles.bannerStreet} numberOfLines={2}>{street}</Text> : null}
              </View>
            </>
          ) : null}
        </View>
        {soon && !arrived && !lost ? (
          <View style={styles.then} accessible accessibilityLabel={`${t('then')} ${maneuverText(soon)}`}>
            <Text style={styles.thenText}>{t('then')}</Text>
            <Icon name={maneuverIcon(soon.type)} size={26} color={colors.accentText} />
          </View>
        ) : null}
      </View>

      {arrived ? null : (
        <>
          <View style={[styles.speedGroup, { bottom: panel + 44 }]} pointerEvents="none">
            <View style={[styles.speed, over && { borderColor: limitEstimated ? colors.warning : colors.danger }]}>
              <Text style={[styles.speedValue, over && { color: limitEstimated ? colors.warning : colors.danger }]}>{Math.round(kmh)}</Text>
              <Text style={styles.speedUnit}>{t('kmh')}</Text>
            </View>
            {route.mode === 'driving' && !lost ? (
              <View style={styles.limitBox}>
                <View
                  style={[styles.limit, (limitEstimated || limitKmh === undefined) && styles.limitSoft]}
                  accessible
                  accessibilityLabel={limitKmh === undefined ? t('limitUnknown') : `${t('speedLimit')} ${limitKmh}${limitEstimated ? ` (${t('limitEstimated')})` : ''}`}>
                  <Text style={[styles.limitValue, limitKmh === undefined && { color: '#8A93A3' }]}>{limitKmh ?? '–'}</Text>
                </View>
                {limitEstimated ? <Text style={styles.limitNote}>{t('limitEstimated')}</Text> : null}
              </View>
            ) : null}
          </View>

          <View style={[styles.side, { bottom: panel + spacing.lg }]} pointerEvents="box-none">
            {/* Whether the band is receiving this trip: green when linked. Hidden where there is no band link. */}
            {bandStatus === 'unsupported' ? null : (
              <View style={styles.bandBadge} accessible accessibilityLabel={t(BAND_LABEL[bandStatus], { name: '' })}>
                <Icon name="watch" size={22} color={bandStatus === 'connected' ? colors.success : colors.textMuted} />
              </View>
            )}
            <View style={styles.zoom}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('zoomIn')} onPress={() => zoomStep(0.5)} style={({ pressed }) => [styles.zoomButton, pressed && { opacity: 0.6 }]}>
                <Icon name="plus" size={26} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={t('zoomOut')} onPress={() => zoomStep(-0.5)} style={({ pressed }) => [styles.zoomButton, pressed && { opacity: 0.6 }]}>
                <Icon name="minus" size={26} />
              </Pressable>
            </View>
          </View>

          {following ? null : (
            <Pressable accessibilityRole="button" onPress={recenter} style={({ pressed }) => [styles.recenter, { bottom: panel + spacing.lg }, pressed && { opacity: 0.8 }]}>
              <Icon name="navigation" size={22} color={colors.accentText} />
              <Text style={styles.recenterText}>{t('recenter')}</Text>
            </Pressable>
          )}
        </>
      )}

      <View style={[styles.bottom, { paddingBottom: insets.bottom + spacing.md }]} onLayout={(e) => setPanel(Math.round(e.nativeEvent.layout.height))}>
        {arrived ? (
          <View style={{ flex: 1 }}>
            <PrimaryButton label={t('done')} icon="check" onPress={endTrip} />
          </View>
        ) : (
          <>
            <View style={styles.stat}>
              <Text style={styles.statValue}>{formatDuration(nav.durationRemaining)}</Text>
              <Text style={styles.statLabel} numberOfLines={1}>
                {formatDistance(nav.distanceRemaining)} · {nav.eta !== null ? formatClock(nav.eta) : '--:--'} {t('arrival')}
              </Text>
            </View>
            <PrimaryButton label={t('stop')} icon="close" tone="danger" onPress={endTrip} />
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  top: { position: 'absolute', left: spacing.md, right: spacing.md, alignItems: 'flex-start' },
  banner: {
    alignSelf: 'stretch', minHeight: 108, flexDirection: 'row', alignItems: 'center', gap: spacing.md,
    backgroundColor: colors.maneuver, borderRadius: radius.lg, paddingVertical: spacing.md, paddingHorizontal: spacing.lg,
  },
  bannerDistance: { color: colors.accentText, fontSize: 42, lineHeight: 48, fontWeight: '800' },
  bannerAction: { color: colors.accentText, fontSize: 20, fontWeight: '600' },
  bannerTitle: { color: colors.accentText, fontSize: 26, fontWeight: '800' },
  bannerStreet: { color: colors.accentText, fontSize: 22, lineHeight: 27, fontWeight: '700' },
  then: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginTop: spacing.xs, marginLeft: spacing.sm,
    backgroundColor: colors.maneuverDark, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: 6,
  },
  thenText: { color: colors.accentText, fontSize: 17, fontWeight: '700' },
  speedGroup: { position: 'absolute', left: spacing.md, flexDirection: 'row', alignItems: 'flex-start' },
  speed: {
    width: 76, height: 76, borderRadius: 38, borderWidth: 3, borderColor: colors.border, backgroundColor: colors.background,
    alignItems: 'center', justifyContent: 'center',
  },
  speedValue: { color: colors.text, fontSize: 30, lineHeight: 34, fontWeight: '800' },
  speedUnit: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  limitBox: { alignItems: 'center', marginLeft: -10, marginTop: -14 },
  limit: {
    width: 58, height: 58, borderRadius: 29, borderWidth: 6, borderColor: '#D93025', backgroundColor: '#FFFFFF',
    alignItems: 'center', justifyContent: 'center',
  },
  // Not a posted sign: no red ring.
  limitSoft: { borderColor: '#8A93A3' },
  limitValue: { color: '#111111', fontSize: 22, fontWeight: '800' },
  limitNote: {
    color: colors.text, fontSize: 11, fontWeight: '700', marginTop: 3, backgroundColor: colors.background,
    borderRadius: radius.sm, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 1,
  },
  side: { position: 'absolute', right: spacing.md, alignItems: 'center', gap: spacing.md },
  bandBadge: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center' },
  zoom: { backgroundColor: colors.background, borderRadius: 24, overflow: 'hidden' },
  zoomButton: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  recenter: {
    position: 'absolute', alignSelf: 'center', minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: spacing.sm,
    backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: spacing.xl,
  },
  recenterText: { color: colors.accentText, fontSize: 17, fontWeight: '700' },
  bottom: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.lg,
    backgroundColor: colors.background, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
    paddingHorizontal: spacing.lg, paddingTop: spacing.lg,
  },
  stat: { flex: 1 },
  statValue: { color: colors.text, fontSize: 30, fontWeight: '800' },
  statLabel: { color: colors.textMuted, fontSize: 17, fontWeight: '600', marginTop: 2 },
});
