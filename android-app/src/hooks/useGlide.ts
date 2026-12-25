import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { glideHeading, glideTarget, headingAlong } from '@/navigation-engine';
import type { LatLng, NavigationRoute } from '@/types';
import { pointAlong } from '@/utils/geo';

const TICK_MS = 100;
/** Farther than this in one step is a new situation, not movement. */
const JUMP_M = 300;

export interface Glide {
  position: LatLng;
  heading: number;
  zoom: number;
}

/**
 * Moves the shown position along the route from one fix to the next. Fixes come about once a
 * second; going straight from one to the other would cut every corner, and the traveller's arrow
 * would leave the road. The position runs ahead of the last fix by the time to the
 * next one. Pass null while off the route: movement then starts afresh on return.
 */
export function useGlide(route: NavigationRoute | null, along: number, zoom: number, kmh: number): Glide | null {
  const [shown, setShown] = useState<{ id: string; along: number; heading: number; zoom: number } | null>(null);
  const motion = useRef({ route, id: '', fix: 0, fixAt: 0, from: 0, to: 0, startedAt: 0, duration: 0, along: 0, heading: 0, zoom: 0, targetZoom: 0 });

  const routeId = route?.id;

  useEffect(() => {
    const m = motion.current;
    m.route = route;
    if (!route) {
      m.id = '';
      return;
    }
    const now = Date.now();
    m.targetZoom = zoom;
    if (m.id !== route.id || Math.abs(along - m.along) > JUMP_M) {
      m.id = route.id;
      m.along = along;
      m.heading = headingAlong(route, along);
      m.zoom = zoom;
      m.from = m.to = m.fix = along;
      m.startedAt = m.fixAt = now;
      return;
    }
    const standing = kmh < 1.5;
    if (m.fix === along && !(standing && m.to !== along)) return;
    const seconds = (now - m.fixAt) / 1000;
    // Measured rather than taken from the smoothed speed, which lags when pulling away or braking.
    const pace = standing ? 0 : seconds > 0.1 && seconds < 6 ? Math.max(0, along - m.fix) / seconds : kmh / 3.6;
    m.fix = along;
    m.fixAt = now;
    m.from = m.along;
    m.to = glideTarget(m.along, along, pace, seconds, route.distance);
    m.duration = Math.max(250, Math.min(4500, seconds * 1000));
    m.startedAt = now;
  }, [route, along, zoom, kmh]);

  useEffect(() => {
    if (!routeId) return;
    const timer = setInterval(() => {
      // Timers go on while the phone is locked, but nobody sees the map then.
      if (AppState.currentState === 'background') return;
      const m = motion.current;
      if (!m.route || m.id !== routeId) return;
      const k = m.duration > 0 ? Math.max(0, Math.min(1, (Date.now() - m.startedAt) / m.duration)) : 1;
      m.along = m.from + (m.to - m.from) * k;
      m.heading = glideHeading(m.heading, headingAlong(m.route, m.along), 0.3);
      m.zoom = Math.abs(m.targetZoom - m.zoom) < 0.01 ? m.targetZoom : m.zoom + (m.targetZoom - m.zoom) * 0.2;
      const next = { id: m.id, along: m.along, heading: m.heading, zoom: m.zoom };
      setShown((s) => (s && s.id === next.id && s.along === next.along && s.heading === next.heading && s.zoom === next.zoom ? s : next));
    }, TICK_MS);
    return () => {
      clearInterval(timer);
      setShown(null);
    };
    // By id: road details arriving later give a new object for the same line.
  }, [routeId]);

  if (!route) return null;
  // Until the first tick on a new route, the plain position.
  const at = shown && shown.id === route.id ? shown : { along, heading: headingAlong(route, along), zoom };
  return { position: pointAlong(route.geometry, route.cumulative, at.along).point, heading: at.heading, zoom: at.zoom };
}
