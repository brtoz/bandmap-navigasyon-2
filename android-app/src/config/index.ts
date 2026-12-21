import type { BandDisplaySettings, MapConfiguration, NavigationSettings, TravelMode } from '@/types';

/** Sent with every request to OpenStreetMap-based services, as their usage policies require. */
export const USER_AGENT = 'BandMap/0.1 (Android navigation companion; https://github.com/brtoz/mi-bandmap)';

/**
 * Map style. OpenFreeMap serves OpenStreetMap vector tiles without an API key and permits use in
 * apps; the URL is one setting so another provider can replace it.
 */
export const MAP: MapConfiguration = {
  styleUrl: 'https://tiles.openfreemap.org/styles/dark',
  attribution: '© OpenStreetMap contributors · OpenFreeMap',
  defaultZoom: 14,
  navigationZoom: 16.5,
  navigationPitch: 50,
};

/**
 * Routing servers. project-osrm.org is OSRM's demo server: car profile only, light testing
 * only. routing.openstreetmap.de hosts all three profiles for the OpenStreetMap website and
 * allows modest third-party use. Replace both with your own server before releasing.
 */
export const OSRM_URLS: Record<TravelMode, string> = {
  driving: 'https://routing.openstreetmap.de/routed-car',
  cycling: 'https://routing.openstreetmap.de/routed-bike',
  walking: 'https://routing.openstreetmap.de/routed-foot',
};

/** Tile set with building outlines for the band's map: the same data the phone map is drawn from. */
export const BUILDING_TILES_URL = 'https://tiles.openfreemap.org/planet';

/** Public Nominatim: at most one request a second, no search-as-you-type. */
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';

export const DEFAULT_NAVIGATION_SETTINGS: NavigationSettings = {
  mode: 'driving',
  alertDistances: {
    driving: [500, 200, 100, 50],
    cycling: [200, 100, 50],
    walking: [100, 50, 20],
  },
  vibrateOnAlerts: true,
  vibrateOnOffRoute: true,
  vibrateOnArrival: true,
  autoReroute: true,
  keepScreenOn: true,
};

export const DEFAULT_BAND_DISPLAY_SETTINGS: BandDisplaySettings = {
  // 'map' sends the route drawing with every update; the view is switched on the band itself.
  mode: 'map',
  showStreet: true,
  showSpeed: true,
  showSpeedLimit: true,
  showEta: true,
  minUpdateIntervalMs: 1000,
  mapZoom: 16,
  autoReconnect: true,
};

/** Speed of the simulated trip, per travel mode, in km/h. */
export const SIMULATION_SPEED: Record<TravelMode, number> = { driving: 40, cycling: 18, walking: 5 };
