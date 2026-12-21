import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef } from 'react';
import { View } from 'react-native';

import { MAP, TERRAIN } from '@/config';
import { useSettings } from '@/store/settingsStore';
import { colors } from '@/theme';

import { boundsOf, HILLSHADE_BELOW_LAYER, HILLSHADE_PAINT, routeFeatures, type MapViewProps } from './MapView.types';

// Metro cannot bundle MapLibre's worker module, so it is served as a static file
// (copied into public/ by `npm run web:worker`).
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

function dot(color: string): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = `width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-sizing:content-box`;
  return el;
}

/**
 * Browser version of the map (MapLibre GL JS), with the same props as the native one. It
 * exists so the app's flows can be run and checked in a browser during development; the
 * product is the Android app.
 */
export function MapView({ style, camera, routes, position, destination, onCenterChange, padding }: MapViewProps) {
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const markers = useRef<{ position?: maplibregl.Marker; destination?: maplibregl.Marker }>({});
  const terrain = useSettings((s) => s.map.terrain);
  const latest = useRef({ camera, routes, position, destination, onCenterChange, padding, terrain });

  const apply = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const p = latest.current;
    if (m.getLayer('bandmap-hillshade')) m.setLayoutProperty('bandmap-hillshade', 'visibility', p.terrain ? 'visible' : 'none');
    (m.getSource('bandmap-routes') as maplibregl.GeoJSONSource | undefined)?.setData(routeFeatures(p.routes ?? []));

    for (const key of ['position', 'destination'] as const) {
      const at = p[key];
      if (!at) {
        markers.current[key]?.remove();
        markers.current[key] = undefined;
      } else if (markers.current[key]) {
        markers.current[key]!.setLngLat([at.lng, at.lat]);
      } else {
        markers.current[key] = new maplibregl.Marker({ element: dot(key === 'position' ? colors.route : colors.danger) })
          .setLngLat([at.lng, at.lat])
          .addTo(m);
      }
    }

    const pad = { top: p.padding?.top ?? 0, bottom: p.padding?.bottom ?? 0, left: p.padding?.left ?? 0, right: p.padding?.right ?? 0 };
    const c = p.camera;
    if (c.kind === 'center') {
      m.easeTo({ center: [c.center.lng, c.center.lat], zoom: c.zoom, bearing: 0, pitch: 0, duration: 600 });
    } else if (c.kind === 'fit' && c.points.length > 0) {
      m.fitBounds(boundsOf(c.points), {
        padding: { top: pad.top + 60, bottom: pad.bottom + 60, left: pad.left + 40, right: pad.right + 40 },
        bearing: 0,
        pitch: 0,
        duration: 600,
      });
    } else if (c.kind === 'follow') {
      m.easeTo({ center: [c.center.lng, c.center.lat], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, padding: pad, duration: 900, easing: (x: number) => x });
    }
  };

  useEffect(() => {
    if (!container.current) return;
    const m = new maplibregl.Map({ container: container.current, style: MAP.styleUrl, center: [28.98, 41.03], zoom: 11, attributionControl: { compact: true } });
    map.current = m;
    m.on('load', () => {
      m.addSource('bandmap-terrain', {
        type: 'raster-dem', tiles: [...TERRAIN.tiles], tileSize: TERRAIN.tileSize, maxzoom: TERRAIN.maxZoom,
        encoding: 'terrarium', attribution: TERRAIN.attribution,
      });
      m.addLayer(
        {
          id: 'bandmap-hillshade', type: 'hillshade', source: 'bandmap-terrain', paint: { ...HILLSHADE_PAINT },
          layout: { visibility: latest.current.terrain ? 'visible' : 'none' },
        },
        m.getLayer(HILLSHADE_BELOW_LAYER) ? HILLSHADE_BELOW_LAYER : undefined,
      );
      m.addSource('bandmap-routes', { type: 'geojson', data: routeFeatures([]) });
      m.addLayer({
        id: 'bandmap-route-casing', type: 'line', source: 'bandmap-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': colors.background, 'line-width': 10, 'line-opacity': 0.6 },
      });
      m.addLayer({
        id: 'bandmap-route-line', type: 'line', source: 'bandmap-routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': ['case', ['==', ['get', 'selected'], true], colors.route, colors.routeAlt], 'line-width': 6 },
      });
      ready.current = true;
      apply();
    });
    m.on('moveend', (e) => {
      // Only moves made by the user carry an originalEvent; camera animations do not.
      if (!(e as { originalEvent?: unknown }).originalEvent) return;
      const c = m.getCenter();
      latest.current.onCenterChange?.({ lat: c.lat, lng: c.lng });
    });
    return () => {
      ready.current = false;
      m.remove();
      map.current = null;
      markers.current = {};
    };
    // The map is created once; later prop changes go through `apply`.
  }, []);

  useEffect(() => {
    latest.current = { camera, routes, position, destination, onCenterChange, padding, terrain };
    apply();
  });

  return (
    <View style={style}>
      <div ref={container} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
    </View>
  );
}
