import { router } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MapView } from '@/components/MapView';
import { Icon, IconButton, PrimaryButton } from '@/components/ui';
import { MAP } from '@/config';
import { t } from '@/i18n';
import { geocoding } from '@/services';
import { withTimeout } from '@/services/timeout';
import { useNavigation } from '@/store/navigationStore';
import { colors, radius, spacing } from '@/theme';
import type { LatLng } from '@/types';

/** How long the user waits for the name of the chosen point before going on without it. */
const NAME_TIMEOUT_MS = 4000;

// Shown when the phone has no position yet: the centre of Türkiye, zoomed out.
const FALLBACK: LatLng = { lat: 39.0, lng: 35.0 };

/** Destination by map: the pin stays in the middle of the screen and the map moves under it. */
export default function PickScreen() {
  const insets = useSafeAreaInsets();
  const start = useNavigation.getState().location;
  const [origin] = useState<LatLng>(() => (start ? { lat: start.lat, lng: start.lng } : FALLBACK));
  // Where the pin is now. Only read when the user confirms, so it does not need to re-render.
  const center = useRef<LatLng>(origin);
  const [busy, setBusy] = useState(false);
  const camera = useMemo(() => ({ kind: 'center' as const, center: origin, zoom: start ? MAP.defaultZoom : 5 }), [origin, start]);

  const confirm = async () => {
    const location = center.current;
    setBusy(true);
    // A name is nice to have; the coordinates alone are enough to navigate.
    const named = await withTimeout(NAME_TIMEOUT_MS, undefined, (signal) => geocoding.reverse(location, signal)).catch(() => null);
    useNavigation.getState().setDestination(
      named ?? { id: `pin-${location.lat.toFixed(5)},${location.lng.toFixed(5)}`, name: t('droppedPin'), detail: `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`, location },
    );
    setBusy(false);
    router.dismissTo('/');
    router.push('/route');
  };

  return (
    <View style={styles.screen}>
      <MapView style={StyleSheet.absoluteFill} camera={camera} position={start} onCenterChange={(c) => (center.current = c)} />
      <View pointerEvents="none" style={styles.pin}>
        <Icon name="map-marker" size={44} color={colors.danger} />
      </View>
      <View style={[styles.top, { top: insets.top + spacing.md }]}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <Text style={styles.hint}>{t('pickHint')}</Text>
      </View>
      <View style={[styles.bottom, { bottom: insets.bottom + spacing.lg }]}>
        <PrimaryButton label={t('useThisPoint')} icon="check" disabled={busy} onPress={() => void confirm()} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  // The pin's tip, not its centre, marks the point: lift it by half its height.
  pin: { position: 'absolute', top: 0, bottom: 44, left: 0, right: 0, alignItems: 'center', justifyContent: 'center' },
  top: { position: 'absolute', left: spacing.lg, right: spacing.lg, flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  hint: { flex: 1, color: colors.text, fontSize: 14, backgroundColor: colors.surface, borderRadius: radius.md, padding: spacing.md, overflow: 'hidden' },
  bottom: { position: 'absolute', left: spacing.lg, right: spacing.lg },
});
