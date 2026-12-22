/** Core data models shared by the services, the navigation engine, the stores and the UI. */

export interface LatLng {
  lat: number;
  lng: number;
}

export type TravelMode = 'driving' | 'cycling' | 'walking';

export interface LocationData extends LatLng {
  /** Horizontal accuracy radius in metres, when the provider reports one. */
  accuracy?: number;
  /** Direction of travel in degrees clockwise from north, when known. */
  heading?: number;
  /** Ground speed in metres per second, when the provider reports one. */
  speed?: number;
  /** Unix time in milliseconds. */
  timestamp: number;
}

export interface SpeedData {
  /** Smoothed ground speed in km/h. */
  kmh: number;
  /** Speed limit in km/h. Absent when no source knows one. */
  limitKmh?: number;
  /**
   * True when the limit is not known to be posted: the usual one for this kind of road. The
   * screens show it differently from a posted limit.
   */
  limitEstimated?: boolean;
}

export type ManeuverType =
  | 'depart'
  | 'straight'
  | 'turn_left'
  | 'turn_right'
  | 'slight_left'
  | 'slight_right'
  | 'sharp_left'
  | 'sharp_right'
  | 'uturn'
  | 'roundabout'
  | 'arrive';

export interface Maneuver {
  type: ManeuverType;
  location: LatLng;
  /** Roundabout exit number, counted from the entry, when the router gives one. */
  exit?: number;
}

export interface RouteStep {
  /** What the traveller does at the start of this step. */
  maneuver: Maneuver;
  /** Name of the road this step follows; empty when the road is unnamed. */
  name: string;
  distance: number;
  duration: number;
  /** Index into NavigationRoute.geometry where this step begins. */
  startIndex: number;
  /** Distance in metres from the route start to the start of this step. */
  startDistance: number;
}

export interface RouteCrossing {
  location: LatLng;
  /** Distance in metres from the route start. */
  along: number;
  /** Compass bearings of the roads leaving the junction that the route does not take. */
  sideRoads: number[];
}

/** A stretch of the route with a speed limit. */
export interface SpeedLimitSpan {
  /** Distances in metres from the route start. */
  from: number;
  to: number;
  /** 0 where the road is posted as having no limit. */
  kmh: number;
}

export interface NavigationRoute {
  id: string;
  mode: TravelMode;
  origin: LatLng;
  destination: LatLng;
  /** Total length in metres. */
  distance: number;
  /** Router's estimate in seconds. */
  duration: number;
  geometry: LatLng[];
  /** Distance from the route start to each geometry point; same length as geometry. */
  cumulative: number[];
  steps: RouteStep[];
  /** Junctions along the route with the roads that branch off, for the band's map. */
  crossings: RouteCrossing[];
  /**
   * Posted limits from the map data, in route order. Stretches without a known limit are simply
   * missing; absent altogether when the routing service has no such data.
   */
  speedLimits?: SpeedLimitSpan[];
  /** Limits that may only be the default for the kind of road; used where none is posted. */
  estimatedLimits?: SpeedLimitSpan[];
  /** Name of the service that produced the route, for attribution. */
  provider: string;
}

export type NavigationStatus = 'idle' | 'navigating' | 'off_route' | 'arrived';

export interface NavigationState {
  status: NavigationStatus;
  /** Position snapped onto the route (the raw fix when off route). */
  position: LatLng | null;
  /** Bearing of the route at the snapped position, in degrees. */
  bearing: number;
  /** Off the route: the last direction the phone reported there, when it has reported one. */
  heading?: number;
  /** Index of the step being travelled. */
  stepIndex: number;
  /** The maneuver the traveller is approaching, and the road it leads onto. */
  nextManeuver: Maneuver | null;
  nextStreet: string;
  currentStreet: string;
  distanceToManeuver: number;
  distanceRemaining: number;
  durationRemaining: number;
  /** Estimated arrival, Unix time in milliseconds. */
  eta: number | null;
  distanceFromRoute: number;
  speed: SpeedData;
}

export interface NavigationSettings {
  mode: TravelMode;
  /** Distances before a maneuver at which the traveller is alerted, per travel mode. */
  alertDistances: Record<TravelMode, number[]>;
  vibrateOnAlerts: boolean;
  vibrateOnOffRoute: boolean;
  vibrateOnArrival: boolean;
  autoReroute: boolean;
  keepScreenOn: boolean;
}

export interface MapSettings {
  /** Shade hills and valleys under the phone map. */
  terrain: boolean;
}

export type BandDisplayMode = 'text' | 'map';

export interface BandDisplaySettings {
  mode: BandDisplayMode;
  showStreet: boolean;
  showSpeed: boolean;
  showSpeedLimit: boolean;
  showEta: boolean;
  /** Minimum time between two band updates, in milliseconds. */
  minUpdateIntervalMs: number;
  mapZoom: number;
  autoReconnect: boolean;
}

export interface BandDevice {
  id: string;
  name: string;
}

export type BandConnectionStatus =
  | 'unsupported'
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'app_missing'
  | 'error';

export interface BandConnection {
  status: BandConnectionStatus;
  device: BandDevice | null;
  /** Human-readable reason for 'unsupported', 'app_missing' and 'error'. */
  detail?: string;
}

export interface MapConfiguration {
  /** TileJSON address of an OpenMapTiles-schema vector tile set. */
  tilesUrl: string;
  /** Address pattern of the label fonts. */
  glyphsUrl: string;
  defaultZoom: number;
  navigationPitch: number;
}

export interface Place {
  id: string;
  name: string;
  /** Secondary line: district, city, country. */
  detail: string;
  location: LatLng;
}
