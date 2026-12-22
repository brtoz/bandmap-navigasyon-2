import type { StyleProp, ViewStyle } from 'react-native';

import type { TurnArrow } from '@/navigation-engine';
import type { LatLng } from '@/types';

export type MapCamera =
  /** Centred on a point; the user can move the map freely afterwards. */
  | { kind: 'center'; center: LatLng; zoom: number }
  /** Zoomed out so all the points are visible. */
  | { kind: 'fit'; points: LatLng[] }
  /**
   * Locked to the traveller, rotated to the direction of travel. `turn` changes when the camera
   * must go back to the traveller even though nothing else changed.
   */
  | { kind: 'follow'; center: LatLng; bearing: number; zoom: number; pitch: number; duration: number; turn?: number };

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
  /** Direction of travel; with it the traveller is drawn as an arrow instead of a dot. */
  heading?: number;
  /**
   * With a 'follow' camera: whether the map is still locked to the traveller. While it is not,
   * the camera is left where the user moved it.
   */
  following?: boolean;
  /** Arrow drawn on the road through the next turn. */
  turnArrow?: TurnArrow | null;
  /** Called when the user starts moving the map by hand. */
  onUserMove?: () => void;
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

/** The turn arrow as one line and one closed head. Empty without an arrow. */
export function turnFeatures(arrow: TurnArrow | null | undefined): GeoJSON.FeatureCollection {
  if (!arrow) return { type: 'FeatureCollection', features: [] };
  const xy = (p: LatLng) => [p.lng, p.lat];
  const head = arrow.head.map(xy);
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: arrow.shaft.map(xy) } },
      { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [head] } },
    ],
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
