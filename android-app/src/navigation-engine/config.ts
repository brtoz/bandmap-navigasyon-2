import type { TravelMode } from '@/types';

export interface EngineConfig {
  /** Alert distances in metres before a maneuver, any order. */
  alertDistances: number[];
  /** Within this distance the maneuver counts as "now". */
  atManeuverDistance: number;
  /** A fix farther than this from the route counts against the traveller. */
  offRouteDistance: number;
  /** Consecutive far fixes needed before the route is declared lost. */
  offRouteFixes: number;
  /** Within this distance of the destination the trip is over. */
  arrivalDistance: number;
  /** How far behind the last known position a new fix may snap, in metres. */
  backtrackWindow: number;
  /** How far ahead of the last known position a new fix may snap, in metres. */
  lookaheadWindow: number;
}

/** Defaults per travel mode. Alert distances come from the user's settings in the app. */
export const DEFAULT_ENGINE_CONFIG: Record<TravelMode, EngineConfig> = {
  driving: {
    alertDistances: [500, 200, 100, 50],
    atManeuverDistance: 20,
    offRouteDistance: 50,
    offRouteFixes: 3,
    arrivalDistance: 30,
    backtrackWindow: 60,
    lookaheadWindow: 500,
  },
  cycling: {
    alertDistances: [200, 100, 50],
    atManeuverDistance: 12,
    offRouteDistance: 35,
    offRouteFixes: 3,
    arrivalDistance: 20,
    backtrackWindow: 40,
    lookaheadWindow: 250,
  },
  walking: {
    alertDistances: [100, 50, 20],
    atManeuverDistance: 8,
    offRouteDistance: 30,
    offRouteFixes: 4,
    arrivalDistance: 15,
    backtrackWindow: 30,
    lookaheadWindow: 120,
  },
};
