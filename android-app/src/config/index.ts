import type { BandDisplaySettings, MapConfiguration, MapSettings, NavigationSettings, TravelMode } from '@/types';

/** Sent with every request to OpenStreetMap-based services, as their usage policies require. */
export const USER_AGENT = 'BandMap/1.5 (Android navigation companion; https://github.com/brtoz/mi-bandmap)';

/**
 * Map data. OpenFreeMap serves OpenStreetMap vector tiles (OpenMapTiles schema) and label fonts
 * without an API key and permits use in apps. The colours are BandMap's own: see mapStyle.ts.
 */
export const MAP: MapConfiguration = {
  tilesUrl: 'https://tiles.openfreemap.org/planet',
  glyphsUrl: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  defaultZoom: 15,
  navigationPitch: 55,
};

/**
 * Terrain shading under the map: Mapzen Terrain Tiles from the AWS Open Data bucket, in the
 * "terrarium" encoding. No key; the data goes up to zoom 15.
 */
export const TERRAIN = {
  tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
  tileSize: 256,
  maxZoom: 15,
  attribution: 'Mapzen Terrain Tiles',
} as const;

/**
 * Valhalla server: routes, posted speed limits and side roads. This is the FOSSGIS server behind
 * the OpenStreetMap website: one request a second at most, no availability promise, and its
 * terms recommend not building the address into the app. Replace it with your own server before releasing.
 */
export const VALHALLA_URL = 'https://valhalla1.openstreetmap.de';

/**
 * OSRM servers, used when Valhalla cannot be reached. project-osrm.org is OSRM's demo server: car profile only, light testing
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

/**
 * Photon (komoot) public server: place search with suggestions while typing. Meant for
 * occasional use; heavy use is throttled, so run your own instance before releasing.
 */
export const PHOTON_URL = 'https://photon.komoot.io';

/**
 * Public Nominatim, used when Photon fails: one request a second at most, no search-as-you-type.
 * Its policy also wants apps to be able to switch services without an update, which BandMap
 * cannot do yet: needed before a public release.
 */
export const NOMINATIM_URL = 'https://nominatim.openstreetmap.org';

/**
 * Geoapify (search and estimated speed limits) needs a key. The published app asks through the
 * proxy in `proxy/`, which holds the key, so nothing secret is inside the APK. Without a proxy a
 * key can be built in with EXPO_PUBLIC_GEOAPIFY_KEY, for private builds only: anyone who has the
 * APK can read it. With neither, the app works on the open services alone.
 */
const GEOAPIFY_PROXY = process.env.EXPO_PUBLIC_GEOAPIFY_PROXY ?? '';
const GEOAPIFY_KEY = process.env.EXPO_PUBLIC_GEOAPIFY_KEY ?? '';
export const GEOAPIFY: { baseUrl: string; apiKey?: string } | null = GEOAPIFY_PROXY
  ? { baseUrl: GEOAPIFY_PROXY.replace(/\/+$/, '') }
  : GEOAPIFY_KEY
    ? { baseUrl: 'https://api.geoapify.com', apiKey: GEOAPIFY_KEY }
    : null;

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

export const DEFAULT_MAP_SETTINGS: MapSettings = { terrain: true };

/** Speed of the simulated trip, per travel mode, in km/h. */
export const SIMULATION_SPEED: Record<TravelMode, number> = { driving: 40, cycling: 18, walking: 5 };
