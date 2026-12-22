import type { StyleSpecification } from 'maplibre-gl';

import { MAP } from '@/config';
import { colors } from '@/theme';

/**
 * BandMap's map drawing on OpenMapTiles-schema vector tiles: a dark blue map whose streets and
 * names stand out from the ground, made for a glance while moving. One style for the native map
 * and the browser preview. It needs no icons, so there is no sprite to load.
 */
const C = {
  ground: '#1C2531',
  residential: '#202A37',
  green: '#1E3732',
  water: '#10253F',
  building: '#28323F',
  buildingTall: '#334052',
  casing: '#141B24',
  path: '#4A586B',
  minor: '#55657C',
  secondary: '#667A96',
  primary: '#778DAB',
  motorway: '#8A93A3',
  rail: '#3C4757',
  border: '#5B6675',
  label: '#DCE3EC',
  labelSoft: '#A9B5C4',
} as const;

/** A map layer's width in pixels at zoom 12, 15, 18 and 20, growing with the ground. */
const width = (z12: number, z15: number, z18: number, z20: number) =>
  ['interpolate', ['exponential', 1.5], ['zoom'], 12, z12, 15, z15, 18, z18, 20, z20] as unknown as number;

const ROAD_CLASSES = [
  { id: 'minor', classes: ['minor', 'service', 'track', 'busway'], color: C.minor, minzoom: 12, width: [0.8, 3.5, 15, 40], casing: 2 },
  { id: 'secondary', classes: ['secondary', 'tertiary'], color: C.secondary, minzoom: 9, width: [1.8, 6, 21, 52], casing: 2.5 },
  { id: 'primary', classes: ['primary', 'trunk'], color: C.primary, minzoom: 7, width: [2.4, 8, 26, 64], casing: 3 },
  { id: 'motorway', classes: ['motorway'], color: C.motorway, minzoom: 5, width: [3, 9, 30, 72], casing: 3 },
] as const;

const NAME = ['coalesce', ['get', 'name'], ['get', 'name:latin']] as unknown as string;
const SOURCE = { source: 'openmaptiles' } as const;
const inClasses = (classes: readonly string[]) => ['match', ['get', 'class'], [...classes], true, false] as unknown as boolean;

/** Layers the app adds its own drawings below or above. */
export const BELOW_BUILDINGS = 'building';
export const BELOW_LABELS = 'road-name';

export const mapStyle: StyleSpecification = {
  version: 8,
  glyphs: MAP.glyphsUrl,
  sources: { openmaptiles: { type: 'vector', url: MAP.tilesUrl } },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': C.ground } },
    { id: 'residential', type: 'fill', ...SOURCE, 'source-layer': 'landuse', filter: inClasses(['residential', 'suburb', 'neighbourhood']), paint: { 'fill-color': C.residential } },
    { id: 'green', type: 'fill', ...SOURCE, 'source-layer': 'landcover', filter: inClasses(['wood', 'grass']), paint: { 'fill-color': C.green, 'fill-opacity': 0.7 } },
    { id: 'park', type: 'fill', ...SOURCE, 'source-layer': 'park', paint: { 'fill-color': C.green, 'fill-opacity': 0.7 } },
    { id: 'water', type: 'fill', ...SOURCE, 'source-layer': 'water', paint: { 'fill-color': C.water } },
    { id: 'waterway', type: 'line', ...SOURCE, 'source-layer': 'waterway', paint: { 'line-color': C.water, 'line-width': width(1, 2, 6, 12) } },
    { id: BELOW_BUILDINGS, type: 'fill', ...SOURCE, 'source-layer': 'building', minzoom: 14, maxzoom: 16, paint: { 'fill-color': C.building } },
    {
      id: 'rail', type: 'line', ...SOURCE, 'source-layer': 'transportation', minzoom: 13, filter: inClasses(['rail', 'transit']),
      paint: { 'line-color': C.rail, 'line-width': width(1, 2, 4, 8), 'line-dasharray': [3, 1.5] },
    },
    {
      id: 'path', type: 'line', ...SOURCE, 'source-layer': 'transportation', minzoom: 15, filter: inClasses(['path']),
      paint: { 'line-color': C.path, 'line-width': width(0.5, 1, 4, 8), 'line-dasharray': [2, 1.2] },
    },
    // All edges first, then all surfaces, so that crossing streets join instead of cutting each other.
    ...ROAD_CLASSES.map((r) => ({
      id: `road-${r.id}-edge`, type: 'line' as const, ...SOURCE, 'source-layer': 'transportation', minzoom: Math.max(r.minzoom, 13), filter: inClasses(r.classes),
      layout: { 'line-cap': 'butt' as const, 'line-join': 'round' as const },
      paint: { 'line-color': C.casing, 'line-width': width(r.width[0] + 1, r.width[1] + 2, r.width[2] + r.casing * 2, r.width[3] + r.casing * 2) },
    })),
    ...ROAD_CLASSES.map((r) => ({
      id: `road-${r.id}`, type: 'line' as const, ...SOURCE, 'source-layer': 'transportation', minzoom: r.minzoom, filter: inClasses(r.classes),
      layout: { 'line-cap': 'round' as const, 'line-join': 'round' as const },
      paint: { 'line-color': r.color, 'line-width': width(r.width[0], r.width[1], r.width[2], r.width[3]) },
    })),
    {
      id: 'border', type: 'line', ...SOURCE, 'source-layer': 'boundary', filter: ['<=', ['get', 'admin_level'], 4],
      paint: { 'line-color': C.border, 'line-width': 1, 'line-dasharray': [3, 2] },
    },
    {
      id: 'building-3d', type: 'fill-extrusion', ...SOURCE, 'source-layer': 'building', minzoom: 16, filter: ['!', ['has', 'hide_3d']],
      paint: {
        'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, C.building, 60, C.buildingTall],
        // A third of the height: enough for depth, without towers hiding the streets behind them.
        'fill-extrusion-height': ['*', 0.33, ['coalesce', ['get', 'render_height'], 5]],
        'fill-extrusion-base': ['*', 0.33, ['coalesce', ['get', 'render_min_height'], 0]],
        'fill-extrusion-opacity': 0.6,
      },
    },
    {
      id: BELOW_LABELS, type: 'symbol', ...SOURCE, 'source-layer': 'transportation_name', minzoom: 13,
      layout: {
        'symbol-placement': 'line', 'symbol-spacing': 260, 'text-field': NAME, 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 13, 12, 16, 15, 18, 18],
        'text-rotation-alignment': 'map', 'text-pitch-alignment': 'viewport',
      },
      paint: { 'text-color': C.label, 'text-halo-color': C.casing, 'text-halo-width': 2 },
    },
    {
      id: 'poi-name', type: 'symbol', ...SOURCE, 'source-layer': 'poi', minzoom: 16.5, filter: ['<=', ['coalesce', ['get', 'rank'], 99], 5],
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-max-width': 8, 'text-padding': 12 },
      paint: { 'text-color': C.labelSoft, 'text-halo-color': C.casing, 'text-halo-width': 1.5 },
    },
    {
      id: 'place-small', type: 'symbol', ...SOURCE, 'source-layer': 'place', minzoom: 11, maxzoom: 16, filter: inClasses(['suburb', 'quarter', 'neighbourhood', 'village', 'hamlet']),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Regular'], 'text-size': ['interpolate', ['linear'], ['zoom'], 11, 12, 15, 16], 'text-max-width': 8 },
      paint: { 'text-color': C.labelSoft, 'text-halo-color': C.casing, 'text-halo-width': 1.5 },
    },
    {
      id: 'place-city', type: 'symbol', ...SOURCE, 'source-layer': 'place', minzoom: 4, maxzoom: 14, filter: inClasses(['city', 'town']),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': ['interpolate', ['linear'], ['zoom'], 5, 13, 12, 20], 'text-max-width': 8 },
      paint: { 'text-color': C.label, 'text-halo-color': C.casing, 'text-halo-width': 2 },
    },
    {
      id: 'place-country', type: 'symbol', ...SOURCE, 'source-layer': 'place', maxzoom: 6, filter: inClasses(['country']),
      layout: { 'text-field': NAME, 'text-font': ['Noto Sans Bold'], 'text-size': 15, 'text-max-width': 7 },
      paint: { 'text-color': C.label, 'text-halo-color': C.casing, 'text-halo-width': 2 },
    },
  ],
};

const ROUND = { 'line-cap': 'round', 'line-join': 'round' } as const;

/** The route, and the white arrow through the next turn. Shared by both maps, bottom to top. */
export const ROUTE_LAYERS = [
  { id: 'bandmap-route-casing', source: 'bandmap-routes', type: 'line', layout: ROUND, paint: { 'line-color': ['case', ['get', 'selected'], colors.routeEdge, colors.background], 'line-width': width(8, 11, 25, 56) } },
  { id: 'bandmap-route-line', source: 'bandmap-routes', type: 'line', layout: ROUND, paint: { 'line-color': ['case', ['get', 'selected'], colors.route, colors.routeAlt], 'line-width': width(5, 7.5, 19, 46) } },
] as const;

/** Widths double with each zoom step, so the shaft keeps its proportion to the head on the ground. */
const ground = (atZ18: number) => ['interpolate', ['exponential', 2], ['zoom'], 14, atZ18 / 16, 20, atZ18 * 4] as unknown as number;
export const TURN_LAYERS = [
  { id: 'bandmap-turn-edge', source: 'bandmap-turn', type: 'line', layout: ROUND, paint: { 'line-color': colors.routeEdge, 'line-width': ground(20) } },
  { id: 'bandmap-turn-line', source: 'bandmap-turn', type: 'line', layout: ROUND, paint: { 'line-color': '#FFFFFF', 'line-width': ground(13) } },
  { id: 'bandmap-turn-head', source: 'bandmap-turn', type: 'fill', filter: ['==', ['geometry-type'], 'Polygon'], paint: { 'fill-color': '#FFFFFF' } },
] as const;

/** Soft hill shading that stays readable on the dark map. */
export const HILLSHADE_PAINT = {
  'hillshade-exaggeration': 0.35,
  'hillshade-shadow-color': 'rgba(0, 0, 0, 0.55)',
  'hillshade-highlight-color': 'rgba(255, 255, 255, 0.14)',
  'hillshade-accent-color': 'rgba(0, 0, 0, 0.3)',
} as const;
