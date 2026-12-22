import { Camera, GeoJSONSource, Layer, Map, Marker, RasterDEMSource, type LayerProps } from '@maplibre/maplibre-react-native';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { TERRAIN } from '@/config';
import { useSettings } from '@/store/settingsStore';
import { colors } from '@/theme';

import { BELOW_BUILDINGS, BELOW_LABELS, HILLSHADE_PAINT, mapStyle, ROUTE_LAYERS, TURN_LAYERS } from './mapStyle';
import { boundsOf, routeFeatures, turnFeatures, type MapViewProps } from './MapView.types';
import { FollowArrow, TravellerArrow } from './TravellerArrow';

/** As text once, instead of on each of the ten renders a second while following. */
const STYLE_JSON = JSON.stringify(mapStyle);

/** The phone map: MapLibre Native with OpenStreetMap vector tiles and optional terrain shading. */
export function MapView({
  style, camera, routes, position, heading, following = true, turnArrow, destination, onCenterChange, onUserMove, padding,
}: MapViewProps) {
  const data = useMemo(() => routeFeatures(routes ?? []), [routes]);
  const turn = useMemo(() => turnFeatures(turnArrow), [turnArrow]);
  const terrain = useSettings((s) => s.map.terrain);
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  // How the user left the map turned, for the arrow while the map is not locked.
  const [turned, setTurned] = useState<{ camera: unknown; bearing: number } | null>(null);
  const cameraBearing = camera.kind === 'follow' ? camera.bearing : 0;
  const mapBearing = turned && turned.camera === camera ? turned.bearing : cameraBearing;
  const cameraProps = useMemo(() => {
    switch (camera.kind) {
      case 'center':
        return { center: [camera.center.lng, camera.center.lat] as [number, number], zoom: camera.zoom, duration: 600 };
      case 'fit':
        return { bounds: boundsOf(camera.points), padding: { top: 60, bottom: 60, left: 40, right: 40, ...padding }, duration: 600 };
      case 'follow':
        return {
          center: [camera.center.lng, camera.center.lat] as [number, number],
          zoom: camera.zoom,
          bearing: camera.bearing,
          pitch: camera.pitch,
          padding,
          // The native view ignores a camera equal to the last one; one millisecond makes it differ.
          duration: camera.duration + ((camera.turn ?? 0) % 2),
          easing: 'linear' as const,
        };
    }
  }, [camera, padding]);

  const locked = camera.kind === 'follow' && following;
  const arrow = heading !== undefined;

  return (
    <View style={style} onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={STYLE_JSON}
        compass={false}
        logo={false}
        attribution
        attributionPosition={{ bottom: (padding?.bottom ?? 0) + 8, left: 8 }}
        touchPitch={false}
        onRegionWillChange={
          onUserMove
            ? (e) => {
                // The Android side also reports some animated moves as the user's; a hand on the map is never one.
                if (e.nativeEvent.userInteraction && !e.nativeEvent.animated) onUserMove();
              }
            : undefined
        }
        onRegionIsChanging={
          arrow && !locked
            ? (e) => {
                const bearing = e.nativeEvent.bearing;
                if (Math.abs(bearing - mapBearing) > 2) setTurned({ camera, bearing });
              }
            : undefined
        }
        onRegionDidChange={(e) => {
          if (arrow && !locked) setTurned({ camera, bearing: e.nativeEvent.bearing });
          onCenterChange?.({ lng: e.nativeEvent.center[0], lat: e.nativeEvent.center[1] });
        }}>
        <Camera {...cameraProps} />
        {terrain ? (
          <RasterDEMSource
            id="bandmap-terrain"
            tiles={[...TERRAIN.tiles]}
            tileSize={TERRAIN.tileSize}
            maxzoom={TERRAIN.maxZoom}
            encoding="terrarium"
            attribution={TERRAIN.attribution}>
            <Layer id="bandmap-hillshade" type="hillshade" beforeId={BELOW_BUILDINGS} paint={HILLSHADE_PAINT} />
          </RasterDEMSource>
        ) : null}
        <GeoJSONSource id="bandmap-routes" data={data}>
          {ROUTE_LAYERS.map((l) => (
            <Layer key={l.id} beforeId={BELOW_LABELS} {...(l as unknown as LayerProps)} />
          ))}
        </GeoJSONSource>
        <GeoJSONSource id="bandmap-turn" data={turn}>
          {TURN_LAYERS.map((l) => (
            <Layer key={l.id} beforeId={BELOW_LABELS} {...(l as unknown as LayerProps)} />
          ))}
        </GeoJSONSource>
        {destination ? (
          <Marker id="bandmap-destination" lngLat={[destination.lng, destination.lat]} anchor="center">
            <View style={styles.destination} />
          </Marker>
        ) : null}
        {position && !locked ? (
          <Marker key={arrow ? 'arrow' : 'dot'} id="bandmap-position" lngLat={[position.lng, position.lat]} anchor="center">
            {arrow ? <TravellerArrow rotate={heading - mapBearing} tilt={camera.kind === 'follow' ? camera.pitch : 0} /> : <View style={styles.position} />}
          </Marker>
        ) : null}
      </Map>
      {locked && size ? <FollowArrow {...size} padding={padding} tilt={camera.pitch} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  position: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colors.route,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
  destination: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.danger,
    borderWidth: 4,
    borderColor: '#FFFFFF',
  },
});
