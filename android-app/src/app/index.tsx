import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, Icon, IconButton, ModeSelector, PrimaryButton } from '@/components/ui';
import { LOCATION_ACTION, LOCATION_MESSAGE, useDeviceLocation } from '@/hooks/useDeviceLocation';
import { BAND_LABEL, useBandConnection } from '@/hooks/useBandConnection';
import { t } from '@/i18n';
import { geocoding } from '@/services';
import { useNavigation } from '@/store/navigationStore';
import { useSettings } from '@/store/settingsStore';
import { colors, radius, spacing } from '@/theme';
import type { Place } from '@/types';

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const { location, status, resolve } = useDeviceLocation();
  const mode = useSettings((s) => s.navigation.mode);
  const setMode = useSettings((s) => s.setMode);
  const recent = useSettings((s) => s.recent);
  const connection = useBandConnection();

  // The address of where the user is, looked up once per position (rounded to about 100 m), and only
  // while this screen shows it: it stays mounted during a trip, where every 100 m would cost a request.
  const [address, setAddress] = useState<string | null>(null);
  const lookedUp = useRef<string | null>(null);
  const focused = useIsFocused();
  const travelling = useNavigation((s) => s.activeRoute !== null);
  const spot = location ? `${location.lat.toFixed(3)},${location.lng.toFixed(3)}` : null;
  useEffect(() => {
    const here = useNavigation.getState().location;
    if (!focused || travelling || !spot || !here || lookedUp.current === spot) return;
    let current = true;
    geocoding
      .reverse({ lat: here.lat, lng: here.lng })
      .then((place) => {
        if (!current) return;
        lookedUp.current = spot;
        if (place) setAddress([place.name, place.detail.split(', ').slice(0, 2).join(', ')].filter(Boolean).join(', '));
      })
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [spot, focused, travelling]);

  // Android can discard the screens of a trip that goes on in the background. The app then opens
  // here, and this is the way back.
  useEffect(() => {
    if (useNavigation.getState().activeRoute) router.push('/navigate');
  }, []);

  const open = (place: Place) => {
    useNavigation.getState().setDestination(place);
    router.push('/route');
  };

  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + spacing.lg, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.lg }}>
      <View style={styles.header}>
        <View style={styles.logo}>
          <Icon name="arrow-left-top" size={26} color={colors.accentText} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>BandMap</Text>
          <Text style={styles.tagline}>{t('appTagline')}</Text>
        </View>
        <IconButton icon="cog" label={t('settings')} onPress={() => router.push('/settings')} />
      </View>

      <Pressable accessibilityRole="button" onPress={() => router.push('/band')} style={({ pressed }) => [styles.bandChip, pressed && { opacity: 0.7 }]}>
        <Icon name="watch" size={18} color={connection.status === 'connected' ? colors.success : colors.textMuted} />
        <Text style={styles.bandText}>{t(BAND_LABEL[connection.status], { name: connection.device?.name ?? '' })}</Text>
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      </Pressable>

      <Pressable accessibilityRole="search" onPress={() => router.push('/search')} style={({ pressed }) => [styles.search, pressed && { opacity: 0.7 }]}>
        <Icon name="magnify" color={colors.textMuted} />
        <Text style={styles.searchText}>{t('searchPlaceholder')}</Text>
      </Pressable>

      <ModeSelector value={mode} onChange={setMode} />

      <Card style={styles.locationCard}>
        <Icon name="crosshairs-gps" color={status === 'ready' ? colors.accent : colors.textMuted} />
        <View style={{ flex: 1 }}>
          <Text style={styles.cardTitle}>{t('currentLocation')}</Text>
          <Text style={styles.cardDetail} numberOfLines={2}>
            {status === 'ready' && location
              ? (address ?? t('locationHere'))
              : t(LOCATION_MESSAGE[status === 'ready' ? 'locating' : status])}
          </Text>
        </View>
      </Card>
      {status === 'ready' || status === 'locating' ? null : (
        <PrimaryButton label={t(LOCATION_ACTION[status])} onPress={() => void resolve()} />
      )}

      <View style={{ gap: spacing.sm }}>
        <Text style={styles.section}>{t('recent')}</Text>
        {recent.length === 0 ? (
          <Text style={styles.empty}>{t('noRecent')}</Text>
        ) : (
          recent.map((place) => (
            <Pressable key={place.id} onPress={() => open(place)} style={({ pressed }) => [styles.place, pressed && { opacity: 0.7 }]}>
              <Icon name="history" color={colors.textMuted} />
              <View style={{ flex: 1 }}>
                <Text style={styles.placeName} numberOfLines={1}>{place.name}</Text>
                {place.detail ? <Text style={styles.placeDetail} numberOfLines={1}>{place.detail}</Text> : null}
              </View>
              <Icon name="chevron-right" color={colors.textMuted} />
            </Pressable>
          ))
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  logo: { width: 48, height: 48, borderRadius: radius.md, backgroundColor: colors.maneuver, alignItems: 'center', justifyContent: 'center' },
  title: { color: colors.text, fontSize: 26, fontWeight: '800' },
  tagline: { color: colors.textMuted, fontSize: 13 },
  bandChip: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.sm, alignSelf: 'flex-start',
    backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: spacing.md, minHeight: 44,
  },
  bandText: { color: colors.textMuted, fontSize: 13, fontWeight: '600' },
  search: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 56,
    backgroundColor: colors.surfaceRaised, borderRadius: radius.lg, paddingHorizontal: spacing.lg,
  },
  searchText: { color: colors.textMuted, fontSize: 17 },
  locationCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  cardTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  cardDetail: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  section: { color: colors.textMuted, fontSize: 13, fontWeight: '700' },
  empty: { color: colors.textMuted, fontSize: 14 },
  place: {
    flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 60,
    backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg,
  },
  placeName: { color: colors.text, fontSize: 16, fontWeight: '600' },
  placeDetail: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
});
