import { router } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapView } from '@/components/MapView';
import type { MapCamera } from '@/components/MapView.types';
import { Chip, IconButton, ModeSelector, PrimaryButton, SwitchRow } from '@/components/ui';
import { MAP } from '@/config';
import { planRoute } from '@/features/navigation/routePlanner';
import { navigationSession } from '@/features/navigation/session';
import { LOCATION_ACTION, LOCATION_MESSAGE, useDeviceLocation } from '@/hooks/useDeviceLocation';
import { t } from '@/i18n';
import { deviceLocation, tripKeeper } from '@/services';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import { colors, radius, spacing } from '@/theme';
import type { NavigationRoute } from '@/types';
import { formatDistance, formatDuration } from '@/utils/format';

const SHEET_HEIGHT = 380;

/** Starts the trip unless precise location is missing. `wanted` turns false when the user leaves. */
async function startTrip(route: NavigationRoute, simulate: boolean, wanted: () => boolean): Promise<'started' | 'permission' | 'failed'> {
  try {
    if (!simulate && (await deviceLocation.checkPermission()) !== 'granted') return 'permission';
    await tripKeeper.prepare();
    if (!wanted()) return 'failed';
    await navigationSession.start(route, simulate);
    return 'started';
  } catch {
    // For example, location was switched off and the user declined to turn it on.
    if (wanted()) navigationSession.stop();
    return 'failed';
  }
}

export default function RoutePreviewScreen() {
  const insets = useSafeAreaInsets();
  const { location, status: locationStatus, refresh, resolve } = useDeviceLocation();
  const destination = useNavigation((s) => s.destination);
  const routes = useNavigation((s) => s.routes);
  const selected = useNavigation((s) => s.selectedRoute);
  const routeStatus = useNavigation((s) => s.routeStatus);
  const routeError = useNavigation((s) => s.routeError);
  const mode = useSettings((s) => s.navigation.mode);
  const setMode = useSettings((s) => s.setMode);
  const simulate = useSettings((s) => s.simulate);
  const setSimulate = useSettings((s) => s.setSimulate);

  const [starting, setStarting] = useState(false);
  const [startFailed, setStartFailed] = useState(false);
  const pendingStart = useRef(false);
  // Leaving while the trip is still starting must not leave it running unseen.
  useEffect(
    () => () => {
      if (!pendingStart.current) return;
      pendingStart.current = false;
      navigationSession.stop();
    },
    [],
  );

  // Round the origin so GPS jitter while standing still does not trigger a new request.
  const originLat = location ? Math.round(location.lat * 2000) / 2000 : null;
  const originLng = location ? Math.round(location.lng * 2000) / 2000 : null;
  const hasOrigin = originLat !== null;

  useEffect(() => {
    const here = useNavigation.getState().location;
    if (!destination || !hasOrigin || !here) return;
    void planRoute({ lat: here.lat, lng: here.lng }, destination.location, mode);
  }, [destination, hasOrigin, originLat, originLng, mode]);

  const route = routes[selected];
  const lines = useMemo(() => routes.map((r, i) => ({ id: r.id, geometry: r.geometry, selected: i === selected })), [routes, selected]);
  const camera = useMemo<MapCamera>(() => {
    if (route) return { kind: 'fit', points: route.geometry };
    if (destination && location) return { kind: 'fit', points: [location, destination.location] };
    if (destination) return { kind: 'center', center: destination.location, zoom: MAP.defaultZoom };
    return { kind: 'center', center: { lat: 39, lng: 35 }, zoom: 5 };
    // The camera should move when the route or destination changes, not on every GPS fix.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, destination, hasOrigin]);
  const padding = useMemo(() => ({ top: insets.top + 60, bottom: SHEET_HEIGHT }), [insets.top]);

  if (!destination) {
    return <View style={styles.screen} />;
  }

  const start = async () => {
    if (!route || pendingStart.current) return;
    pendingStart.current = true;
    setStarting(true);
    setStartFailed(false);
    const result = await startTrip(route, simulate, () => pendingStart.current);
    // The user went back meanwhile.
    if (!pendingStart.current) return;
    pendingStart.current = false;
    if (result === 'started') {
      useSettings.getState().addRecent(destination);
      router.replace('/navigate');
      return;
    }
    setStarting(false);
    if (result === 'permission') void refresh();
    else setStartFailed(true);
  };

  const retry = () => {
    if (!location) return;
    void planRoute({ lat: location.lat, lng: location.lng }, destination.location, mode);
  };

  // A simulated trip needs only a starting point; a real one needs precise location.
  const locationProblem =
    locationStatus === 'ready' || locationStatus === 'locating' || (location && (simulate || locationStatus === 'unavailable')) ? null : locationStatus;

  return (
    <View style={styles.screen}>
      <MapView style={StyleSheet.absoluteFill} camera={camera} routes={lines} position={location} destination={destination.location} padding={padding} />
      <View style={[styles.top, { top: insets.top + spacing.md }]}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <View style={styles.destination}>
          <Text style={styles.destinationName} numberOfLines={1}>{destination.name}</Text>
          {destination.detail ? <Text style={styles.destinationDetail} numberOfLines={1}>{destination.detail}</Text> : null}
        </View>
      </View>

      <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.lg }]}>
        <ModeSelector value={mode} onChange={setMode} />

        {!location && locationStatus !== 'ready' ? (
          <Text style={styles.message}>{t(LOCATION_MESSAGE[locationStatus])}</Text>
        ) : routeStatus === 'loading' || routeStatus === 'idle' ? (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
            <Text style={styles.message}>{t('routeLoading')}</Text>
          </View>
        ) : routeStatus === 'error' ? (
          <Text style={[styles.message, { color: colors.danger }]}>{t(routeError ?? 'routeFailed')}</Text>
        ) : route ? (
          <View style={{ gap: spacing.md }}>
            <View style={styles.summary}>
              <Text style={styles.duration}>{formatDuration(route.duration)}</Text>
              <Text style={styles.distance}>{formatDistance(route.distance)}</Text>
            </View>
            {routes.length > 1 ? (
              <View style={styles.chips}>
                {routes.map((r, i) => (
                  <Chip
                    key={r.id}
                    label={`${t('routeOption', { n: i + 1 })} · ${formatDuration(r.duration)}`}
                    selected={i === selected}
                    onPress={() => useNavigation.getState().selectRoute(i)}
                  />
                ))}
              </View>
            ) : null}
          </View>
        ) : null}

        <SwitchRow label={t('simulate')} hint={t('simulateHint')} value={simulate} onChange={setSimulate} />

        {startFailed ? (
          <Text style={[styles.note, { color: colors.danger }]}>{t('locationUnavailable')}</Text>
        ) : location && locationProblem ? (
          <Text style={styles.note}>{t(LOCATION_MESSAGE[locationProblem])}</Text>
        ) : (
          <Text style={styles.note}>{t(tripKeeper.supported ? 'lockedNote' : 'screenOnlyNote')}</Text>
        )}

        {locationProblem ? (
          <PrimaryButton label={t(LOCATION_ACTION[locationProblem])} onPress={() => void resolve()} />
        ) : routeStatus === 'error' ? (
          <PrimaryButton label={t('retry')} onPress={retry} />
        ) : (
          <PrimaryButton label={t('start')} icon="navigation" disabled={starting || !route || routeStatus !== 'ready'} onPress={() => void start()} />
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  top: { position: 'absolute', left: spacing.lg, right: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  destination: { flex: 1, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, minHeight: 44, justifyContent: 'center' },
  destinationName: { color: colors.text, fontSize: 16, fontWeight: '700' },
  destinationDetail: { color: colors.textMuted, fontSize: 12, marginTop: 1 },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, gap: spacing.md,
    backgroundColor: colors.background, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: spacing.lg,
  },
  loading: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  message: { color: colors.textMuted, fontSize: 15, minHeight: 44, textAlignVertical: 'center' },
  note: { color: colors.textMuted, fontSize: 13 },
  summary: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  duration: { color: colors.text, fontSize: 30, fontWeight: '800' },
  distance: { color: colors.textMuted, fontSize: 18, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
});
