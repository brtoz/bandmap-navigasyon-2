import { Camera, GeoJSONSource, Layer, Map, Marker, RasterDEMSource } from '@maplibre/maplibre-react-native';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { MAP, TERRAIN } from '@/config';
import { useSettings } from '@/store/settingsStore';
import { colors } from '@/theme';

import { boundsOf, HILLSHADE_BELOW_LAYER, HILLSHADE_PAINT, routeFeatures, type MapViewProps } from './MapView.types';

/** The phone map: MapLibre Native with OpenStreetMap vector tiles and optional terrain shading. */
export function MapView({ style, camera, routes, position, destination, onCenterChange, padding }: MapViewProps) {
  const data = useMemo(() => routeFeatures(routes ?? []), [routes]);
  const terrain = useSettings((s) => s.map.terrain);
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
          duration: 900,
          easing: 'linear' as const,
        };
    }
  }, [camera, padding]);

  return (
    <View style={style}>
      <Map
        style={StyleSheet.absoluteFill}
        mapStyle={MAP.styleUrl}
        compass={false}
        logo={false}
        attribution
        attributionPosition={{ bottom: 8, left: 8 }}
        touchPitch={false}
        onRegionDidChange={
          onCenterChange
            ? (e) => onCenterChange({ lng: e.nativeEvent.center[0], lat: e.nativeEvent.center[1] })
            : undefined
        }>
        <Camera {...cameraProps} />
        {terrain ? (
          <RasterDEMSource
            id="bandmap-terrain"
            tiles={[...TERRAIN.tiles]}
            tileSize={TERRAIN.tileSize}
            maxzoom={TERRAIN.maxZoom}
            encoding="terrarium"
            attribution={TERRAIN.attribution}>
            <Layer id="bandmap-hillshade" type="hillshade" beforeId={HILLSHADE_BELOW_LAYER} paint={HILLSHADE_PAINT} />
          </RasterDEMSource>
        ) : null}
        <GeoJSONSource id="bandmap-routes" data={data}>
          <Layer
            id="bandmap-route-casing"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{ 'line-color': colors.background, 'line-width': 10, 'line-opacity': 0.6 }}
          />
          <Layer
            id="bandmap-route-line"
            type="line"
            layout={{ 'line-cap': 'round', 'line-join': 'round' }}
            paint={{
              'line-color': ['case', ['==', ['get', 'selected'], true], colors.route, colors.routeAlt],
              'line-width': 6,
            }}
          />
        </GeoJSONSource>
        {destination ? (
          <Marker id="bandmap-destination" lngLat={[destination.lng, destination.lat]} anchor="center">
            <View style={styles.destination} />
          </Marker>
        ) : null}
        {position ? (
          <Marker id="bandmap-position" lngLat={[position.lng, position.lat]} anchor="center">
            <View style={styles.position} />
          </Marker>
        ) : null}
      </Map>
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
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.danger,
    borderWidth: 3,
    borderColor: '#FFFFFF',
  },
});
