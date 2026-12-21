import { BUILDING_TILES_URL, NOMINATIM_URL, OSRM_URLS, USER_AGENT } from '@/config';
import { language } from '@/i18n';
import { useSettings } from '@/store/settingsStore';

import type { BandConnectionManager } from './band/BandConnectionManager';
import { UnavailableBand } from './band/unavailableBand';
import { createXmsBand } from './band/xmsBand';
import type { GeocodingProvider } from './geocoding/GeocodingProvider';
import { NominatimGeocodingProvider } from './geocoding/nominatim';
import { DeviceLocationProvider } from './location/deviceLocation';
import type { LocationProvider } from './location/LocationProvider';
import { TileBuildingSource, type BuildingSource } from './mapdata/buildings';
import { OsrmRoutingProvider } from './routing/osrm';
import type { RoutingProvider } from './routing/RoutingProvider';

/** The one place where concrete services are chosen. Everything else depends on interfaces. */
export const routing: RoutingProvider = new OsrmRoutingProvider({ baseUrls: OSRM_URLS, userAgent: USER_AGENT });
export const geocoding: GeocodingProvider = new NominatimGeocodingProvider({ baseUrl: NOMINATIM_URL, userAgent: USER_AGENT, language });
export const deviceLocation: LocationProvider = new DeviceLocationProvider();
export const buildings: BuildingSource = new TileBuildingSource(BUILDING_TILES_URL);
export const band: BandConnectionManager =
  createXmsBand(() => useSettings.getState().bandDeviceId) ?? new UnavailableBand();
