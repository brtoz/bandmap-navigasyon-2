import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { Image, View } from 'react-native';

import { TERRAIN } from '@/config';
import { useSettings } from '@/store/settingsStore';
import { colors } from '@/theme';

import { BELOW_BUILDINGS, BELOW_LABELS, HILLSHADE_PAINT, mapStyle, ROUTE_LAYERS, TURN_LAYERS } from './mapStyle';
import { boundsOf, routeFeatures, turnFeatures, type MapViewProps } from './MapView.types';
import { FollowArrow } from './TravellerArrow';

// Metro cannot bundle MapLibre's worker module, so it is served as a static file
// (copied into public/ by `npm run web:worker`).
maplibregl.setWorkerUrl('/maplibre-gl-worker.mjs');

const ARROW = require('../../assets/images/nav-arrow.png');

function dot(color: string): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = `width:16px;height:16px;border-radius:50%;background:${color};border:3px solid #fff;box-sizing:content-box`;
  return el;
}

function arrow(): HTMLElement {
  const el = document.createElement('img');
  el.src = Image.resolveAssetSource?.(ARROW)?.uri ?? (ARROW as { uri: string }).uri;
  el.style.cssText = 'width:72px;height:72px';
  return el;
}

/**
 * Browser version of the map (MapLibre GL JS), with the same props as the native one. It
 * exists so the app's flows can be run and checked in a browser during development; the
 * product is the Android app.
 */
export function MapView({
  style, camera, routes, position, heading, following = true, turnArrow, destination, onCenterChange, onUserMove, padding,
}: MapViewProps) {
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const locked = camera.kind === 'follow' && following;
  const container = useRef<HTMLDivElement | null>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const markers = useRef<{ position?: maplibregl.Marker; destination?: maplibregl.Marker }>({});
  const terrain = useSettings((s) => s.map.terrain);
  const latest = useRef({ camera, routes, position, heading, locked, turnArrow, destination, onCenterChange, onUserMove, padding, terrain });
  const shown = useRef<unknown>(null);

  const apply = () => {
    const m = map.current;
    if (!m || !ready.current) return;
    const p = latest.current;
    if (m.getLayer('bandmap-hillshade')) m.setLayoutProperty('bandmap-hillshade', 'visibility', p.terrain ? 'visible' : 'none');
    (m.getSource('bandmap-routes') as maplibregl.GeoJSONSource | undefined)?.setData(routeFeatures(p.routes ?? []));
    (m.getSource('bandmap-turn') as maplibregl.GeoJSONSource | undefined)?.setData(turnFeatures(p.turnArrow));

    for (const key of ['position', 'destination'] as const) {
      // While the map is locked to the traveller, the arrow over it stands for the position.
      const at = key === 'position' && p.locked ? null : p[key];
      if (!at) {
        markers.current[key]?.remove();
        markers.current[key] = undefined;
      } else if (markers.current[key]) {
        markers.current[key]!.setLngLat([at.lng, at.lat]);
      } else {
        markers.current[key] = new maplibregl.Marker(
          key === 'position' && p.heading !== undefined
            ? { element: arrow(), rotationAlignment: 'map', pitchAlignment: 'map' }
            : { element: dot(key === 'position' ? colors.route : colors.danger) },
        )
          .setLngLat([at.lng, at.lat])
          .addTo(m);
      }
    }

    if (p.heading !== undefined) markers.current.position?.setRotation(p.heading);

    // Like the native camera: moved only when it is given a new target.
    if (shown.current === p.camera) return;
    shown.current = p.camera;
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
      m.easeTo({ center: [c.center.lng, c.center.lat], zoom: c.zoom, bearing: c.bearing, pitch: c.pitch, padding: pad, duration: c.duration, easing: (x: number) => x });
    }
  };

  useEffect(() => {
    if (!container.current) return;
    const m = new maplibregl.Map({ container: container.current, style: mapStyle, center: [28.98, 41.03], zoom: 11, attributionControl: { compact: true } });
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
        BELOW_BUILDINGS,
      );
      m.addSource('bandmap-routes', { type: 'geojson', data: routeFeatures([]) });
      m.addSource('bandmap-turn', { type: 'geojson', data: turnFeatures(null) });
      for (const layer of [...ROUTE_LAYERS, ...TURN_LAYERS]) m.addLayer(layer as unknown as maplibregl.LayerSpecification, BELOW_LABELS);
      ready.current = true;
      apply();
    });
    m.on('movestart', (e) => {
      if ((e as { originalEvent?: unknown }).originalEvent) latest.current.onUserMove?.();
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
    latest.current = { camera, routes, position, heading, locked, turnArrow, destination, onCenterChange, onUserMove, padding, terrain };
    apply();
  });

  return (
    <View style={style} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <div ref={container} style={{ position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }} />
      {locked && size ? <FollowArrow {...size} padding={padding} tilt={camera.pitch} /> : null}
    </View>
  );
}
