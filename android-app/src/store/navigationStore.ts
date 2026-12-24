import { create } from 'zustand';

import type { LocationData, NavigationRoute, NavigationState, Place } from '@/types';

export type RouteRequestStatus = 'idle' | 'loading' | 'ready' | 'error';

interface NavigationStore {
  /** Latest fix from the phone, shown on the home screen and used as the route origin. */
  location: LocationData | null;
  destination: Place | null;
  routes: NavigationRoute[];
  selectedRoute: number;
  routeStatus: RouteRequestStatus;
  /** Message key for the route error, when routeStatus is 'error'. */
  routeError: 'routeFailed' | 'noRoute' | null;
  /** The route being navigated; replaced after a reroute. */
  activeRoute: NavigationRoute | null;
  nav: NavigationState | null;
  rerouting: boolean;
  /** The last request for a new route failed and the traveller is still off the route. */
  rerouteFailed: boolean;
  setLocation(location: LocationData | null): void;
  setDestination(place: Place | null): void;
  setRoutes(routes: NavigationRoute[]): void;
  selectRoute(index: number): void;
  setRouteStatus(status: RouteRequestStatus, error?: 'routeFailed' | 'noRoute'): void;
  setActiveRoute(route: NavigationRoute | null): void;
  setNav(nav: NavigationState | null): void;
  setRerouting(rerouting: boolean): void;
  setRerouteFailed(rerouteFailed: boolean): void;
}

/** Trip state that lives only while the app is open. */
export const useNavigation = create<NavigationStore>((set) => ({
  location: null,
  destination: null,
  routes: [],
  selectedRoute: 0,
  routeStatus: 'idle',
  routeError: null,
  activeRoute: null,
  nav: null,
  rerouting: false,
  rerouteFailed: false,
  setLocation: (location) => set({ location }),
  setDestination: (destination) => set({ destination, routes: [], selectedRoute: 0, routeStatus: 'idle', routeError: null }),
  setRoutes: (routes) => set({ routes, selectedRoute: 0, routeStatus: 'ready', routeError: null }),
  selectRoute: (selectedRoute) => set({ selectedRoute }),
  setRouteStatus: (routeStatus, error) => set({ routeStatus, routeError: error ?? null }),
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  setNav: (nav) => set({ nav }),
  setRerouting: (rerouting) => set({ rerouting }),
  setRerouteFailed: (rerouteFailed) => set({ rerouteFailed }),
}));
