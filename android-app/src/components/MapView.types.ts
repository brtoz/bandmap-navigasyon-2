import type { StyleProp, ViewStyle } from 'react-native';

import type { LatLng } from '@/types';

export type MapCamera =
  /** Centred on a point; the user can move the map freely afterwards. */
  | { kind: 'center'; center: LatLng; zoom: number }
  /** Zoomed out so all the points are visible. */
  | { kind: 'fit'; points: LatLng[] }
  /** Locked to the traveller, rotated to the direction of travel. */
  | { kind: 'follow'; center: LatLng; bearing: number; zoom: number; pitch: number };

export interface MapRouteLine {
  id: string;
  geometry: LatLng[];
  selected: boolean;
}

export interface MapViewProps {
  style?: StyleProp<ViewStyle>;
  camera: MapCamera;
  routes?: MapRouteLine[];
  position?: LatLng | null;
  destination?: LatLng | null;
  /** Called with the map centre each time the user stops moving the map. */
  onCenterChange?: (center: LatLng) => void;
  /** Space covered by other UI, kept clear when fitting or following. */
  padding?: { top?: number; bottom?: number; left?: number; right?: number };
}

export function routeFeatures(routes: MapRouteLine[]): GeoJSON.FeatureCollection {
  // Unselected routes first, so the selected one is drawn on top.
  const ordered = [...routes].sort((a, b) => Number(a.selected) - Number(b.selected));
  return {
    type: 'FeatureCollection',
    features: ordered.map((r) => ({
      type: 'Feature',
      properties: { id: r.id, selected: r.selected },
      geometry: { type: 'LineString', coordinates: r.geometry.map((p) => [p.lng, p.lat]) },
    })),
  };
}

export function boundsOf(points: LatLng[]): [number, number, number, number] {
  let west = Infinity, south = Infinity, east = -Infinity, north = -Infinity;
  for (const p of points) {
    west = Math.min(west, p.lng);
    east = Math.max(east, p.lng);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  return [west, south, east, north];
}

/** Soft hill shading that stays readable on the dark map. */
export const HILLSHADE_PAINT = {
  'hillshade-exaggeration': 0.35,
  'hillshade-shadow-color': 'rgba(0, 0, 0, 0.55)',
  'hillshade-highlight-color': 'rgba(255, 255, 255, 0.14)',
  'hillshade-accent-color': 'rgba(0, 0, 0, 0.3)',
} as const;

/** Style layer the shading goes under, so buildings, roads and names stay on top of it. */
export const HILLSHADE_BELOW_LAYER = 'building';
