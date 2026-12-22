import { router } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Card, IconButton } from '@/components/ui';
import { GEOAPIFY_KEY } from '@/config';
import { t, type StringKey } from '@/i18n';
import { colors, spacing } from '@/theme';

interface Credit {
  name: string;
  use: StringKey;
  licence: string;
  url: string;
}

/** Only what the app really uses is listed here; each line is the owner's requested credit. */
const MAPS: Credit[] = [
  { name: '© OpenStreetMap contributors', use: 'creditsRoads', licence: 'ODbL 1.0', url: 'https://www.openstreetmap.org/copyright' },
  { name: '© OpenMapTiles', use: 'creditsSchema', licence: 'BSD 3-Clause · CC BY 4.0', url: 'https://openmaptiles.org/' },
  { name: 'OpenFreeMap', use: 'creditsTiles', licence: 'MIT', url: 'https://openfreemap.org/' },
  { name: 'Mapzen Terrain Tiles', use: 'creditsTerrain', licence: t('creditsVaries'), url: 'https://github.com/tilezen/joerd/blob/master/docs/attribution.md' },
  { name: 'MapLibre', use: 'creditsRendering', licence: 'BSD 2-Clause · MIT', url: 'https://maplibre.org/' },
];

const SEARCH_AND_ROUTING: Credit[] = [
  // Its free plan asks for exactly these words, with a link.
  ...(GEOAPIFY_KEY ? [{ name: 'Powered by Geoapify', use: 'creditsGeoapify' as const, licence: 'geoapify.com', url: 'https://www.geoapify.com/' }] : []),
  { name: 'Photon (komoot)', use: 'creditsSearch', licence: 'Apache 2.0', url: 'https://photon.komoot.io/' },
  { name: 'Valhalla · FOSSGIS e.V.', use: 'creditsRouting', licence: 'MIT', url: 'https://valhalla.github.io/valhalla/' },
  { name: 'Nominatim', use: 'creditsSearchFallback', licence: 'GPL 3.0', url: 'https://nominatim.org/' },
  { name: 'OSRM · FOSSGIS e.V.', use: 'creditsRoutingFallback', licence: 'BSD 2-Clause', url: 'https://project-osrm.org/' },
];

/** The terrain tiles' providers ask for these lines wherever the tiles are used. */
const TERRAIN_NOTICE = [
  'Mapzen',
  'ArcticDEM terrain data DEM(s) were created from DigitalGlobe, Inc., imagery and funded under National Science Foundation awards 1043681, 1559691, and 1542736',
  'Australia terrain data © Commonwealth of Australia (Geoscience Australia) 2017',
  'Austria terrain data © offene Daten Österreichs – Digitales Geländemodell (DGM) Österreich',
  'Canada terrain data contains information licensed under the Open Government Licence – Canada',
  'Europe terrain data produced using Copernicus data and information funded by the European Union - EU-DEM layers',
  'Global ETOPO1 terrain data U.S. National Oceanic and Atmospheric Administration',
  'Mexico terrain data source: INEGI, Continental relief, 2016',
  'New Zealand terrain data Copyright 2011 Crown copyright (c) Land Information New Zealand and the New Zealand Government (All rights reserved)',
  'Norway terrain data © Kartverket',
  'United Kingdom terrain data © Environment Agency copyright and/or database right 2015. All rights reserved',
  'United States 3DEP (formerly NED) and global GMTED2010 and SRTM terrain data courtesy of the U.S. Geological Survey',
].join('; ');

function open(url: string) {
  // No browser on the device is not worth an error message here.
  Linking.openURL(url).catch(() => undefined);
}

function CreditList({ items }: { items: Credit[] }) {
  return (
    <Card>
      {items.map((c) => (
        <Pressable key={c.name} accessibilityRole="link" onPress={() => open(c.url)} style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}>
          <Text style={styles.name}>{c.name}</Text>
          <Text style={styles.detail}>
            {t(c.use)} · {c.licence}
          </Text>
        </Pressable>
      ))}
    </Card>
  );
}

export default function CreditsScreen() {
  const insets = useSafeAreaInsets();
  return (
    <ScrollView
      style={styles.screen}
      contentContainerStyle={{ paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.xl, paddingHorizontal: spacing.lg, gap: spacing.lg }}>
      <View style={styles.header}>
        <IconButton icon="arrow-left" label={t('back')} onPress={() => router.back()} />
        <Text style={styles.title}>{t('credits')}</Text>
      </View>
      <Text style={styles.intro}>{t('creditsIntro')}</Text>

      <Text style={styles.section}>{t('creditsMaps')}</Text>
      <CreditList items={MAPS} />

      <Text style={styles.section}>{t('creditsSearchRouting')}</Text>
      <CreditList items={SEARCH_AND_ROUTING} />

      <Text style={styles.section}>{t('creditsTerrainNotice')}</Text>
      <Text style={styles.notice}>{TERRAIN_NOTICE}.</Text>

      <Pressable accessibilityRole="link" onPress={() => open('https://www.openstreetmap.org/fixthemap')} style={({ pressed }) => [styles.fix, pressed && { opacity: 0.7 }]}>
        <Text style={styles.fixLabel}>{t('creditsFixMap')}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  title: { color: colors.text, fontSize: 24, fontWeight: '800', flexShrink: 1 },
  intro: { color: colors.textMuted, fontSize: 15, lineHeight: 21 },
  section: { color: colors.textMuted, fontSize: 13, fontWeight: '700', marginBottom: -spacing.sm },
  row: { minHeight: 56, justifyContent: 'center', paddingVertical: spacing.sm },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  detail: { color: colors.textMuted, fontSize: 13, marginTop: 2 },
  notice: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  fix: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  fixLabel: { color: colors.accent, fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
