import { describe, expect, it } from 'vitest';

import type { NavigationRoute } from '@/types';

import { FallbackGeocodingProvider } from './geocoding/fallback';
import type { GeocodingProvider } from './geocoding/GeocodingProvider';
import { PhotonGeocodingProvider } from './geocoding/photon';
import { FallbackRoutingProvider } from './routing/fallback';
import type { RoutingProvider } from './routing/RoutingProvider';
import { ValhallaRoutingProvider } from './routing/valhalla';
import { Throttle } from './throttle';
import { withTimeout } from './timeout';

/** A server that accepts the request and never answers, not even to an abort. */
const silent = (() => new Promise(() => undefined)) as unknown as typeof fetch;
const request = { origin: { lat: 0, lng: 0 }, destination: { lat: 1, lng: 1 }, mode: 'driving' as const };

describe('withTimeout', () => {
  it('tells a deadline from the caller giving up', async () => {
    await expect(withTimeout(5, undefined, () => new Promise(() => undefined))).rejects.toMatchObject({ name: 'TimeoutError' });
    const abort = new AbortController();
    const running = withTimeout(1000, abort.signal, () => new Promise(() => undefined));
    abort.abort();
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    await expect(withTimeout(1000, abort.signal, async () => 1)).rejects.toMatchObject({ name: 'AbortError' });
    expect(await withTimeout(1000, undefined, async () => 1)).toBe(1);
  });
});

describe('a silent server', () => {
  it('makes search fall back to the second service', async () => {
    const photon = new PhotonGeocodingProvider({ baseUrl: 'x', userAgent: 't', fetchImpl: silent, timeoutMs: 5, throttle: new Throttle(0) });
    const place = { id: 's', name: 's', detail: '', location: { lat: 0, lng: 0 } };
    const second: GeocodingProvider = { name: 'S', allowsAutocomplete: false, search: async () => [place], reverse: async () => place };
    expect(await new FallbackGeocodingProvider(photon, second).search('a')).toEqual([place]);
  });

  it('makes routing fall back to the second service', async () => {
    const valhalla = new ValhallaRoutingProvider({ baseUrl: 'x', fetchImpl: silent, timeoutMs: 5, throttle: new Throttle(0) });
    const second: RoutingProvider = { name: 'S', modes: ['driving'], getRoutes: async () => [{ id: 'r' } as NavigationRoute] };
    expect((await new FallbackRoutingProvider([valhalla, second]).getRoutes(request))[0].id).toBe('r');
  });

  it('does not hold up the queue once its request is cancelled', async () => {
    const throttle = new Throttle(0);
    const abort = new AbortController();
    const stuck = throttle.run(() => withTimeout(60_000, abort.signal, () => new Promise(() => undefined)));
    const next = throttle.run(async () => 'sent');
    abort.abort();
    await expect(stuck).rejects.toMatchObject({ name: 'AbortError' });
    expect(await next).toBe('sent');
  });

  it('waits no longer than the interval after the clock was set back', async () => {
    let now = 600_000;
    const waits: number[] = [];
    const throttle = new Throttle(1000, () => now, async (ms) => void waits.push(ms));
    await throttle.run(async () => 0);
    now = 0;
    await throttle.run(async () => 0);
    expect(waits).toEqual([1000]);
  });
});
