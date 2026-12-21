import { BUILDING_TILES_URL, NOMINATIM_URL, OSRM_URLS, PHOTON_URL, USER_AGENT, VALHALLA_URL } from '@/config';
import { language } from '@/i18n';
import { useSettings } from '@/store/settingsStore';

import type { BandConnectionManager } from './band/BandConnectionManager';
import { UnavailableBand } from './band/unavailableBand';
import { createXmsBand } from './band/xmsBand';
import type { GeocodingProvider } from './geocoding/GeocodingProvider';
import { FallbackGeocodingProvider } from './geocoding/fallback';
import { NominatimGeocodingProvider } from './geocoding/nominatim';
import { PhotonGeocodingProvider } from './geocoding/photon';
import { DeviceLocationProvider } from './location/deviceLocation';
import type { LocationProvider } from './location/LocationProvider';
import { TileBuildingSource, type BuildingSource } from './mapdata/buildings';
import { FallbackRoutingProvider } from './routing/fallback';
import { OsrmRoutingProvider } from './routing/osrm';
import type { RoutingProvider } from './routing/RoutingProvider';
import { ValhallaRoutingProvider } from './routing/valhalla';
import { Throttle } from './throttle';

/** The one place where concrete services are chosen. Everything else depends on interfaces. */
// Both routing servers belong to FOSSGIS, whose limit of one request a second covers the two together.
const fossgis = new Throttle(1000);
export const routing: RoutingProvider = new FallbackRoutingProvider([
  new ValhallaRoutingProvider({ baseUrl: VALHALLA_URL, userAgent: USER_AGENT, language: language === 'tr' ? 'tr-TR' : 'en-US', throttle: fossgis }),
  new OsrmRoutingProvider({ baseUrls: OSRM_URLS, userAgent: USER_AGENT, throttle: fossgis }),
]);
export const geocoding: GeocodingProvider = new FallbackGeocodingProvider(
  new PhotonGeocodingProvider({ baseUrl: PHOTON_URL, userAgent: USER_AGENT, language }),
  new NominatimGeocodingProvider({ baseUrl: NOMINATIM_URL, userAgent: USER_AGENT, language }),
);
export const deviceLocation: LocationProvider = new DeviceLocationProvider();
export const buildings: BuildingSource = new TileBuildingSource(BUILDING_TILES_URL);
export const band: BandConnectionManager =
  createXmsBand(() => useSettings.getState().bandDeviceId) ?? new UnavailableBand();
