import type { LatLng, Place } from '@/types';

import { isAbort, Throttle } from '../throttle';
import { withTimeout } from '../timeout';
import { GeocodingError, type GeocodingProvider, type SearchOptions } from './GeocodingProvider';

export interface GeoapifyResult {
  place_id?: string;
  name?: string;
  address_line1?: string;
  address_line2?: string;
  lat?: number;
  lon?: number;
}

export interface GeoapifyGeocodingOptions {
  baseUrl: string;
  /** Not needed when `baseUrl` is the proxy, which adds it. */
  apiKey?: string;
  userAgent: string;
  language?: string;
  /** Minimum time between two requests; the free plan allows five a second. */
  minIntervalMs?: number;
  timeoutMs?: number;
  reverseTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  throttle?: Throttle;
}

/** Turns a Geoapify result into a Place, or null when it has no usable position or text. */
export function geoapifyToPlace(result: GeoapifyResult): Place | null {
  const { lat, lon } = result;
  if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  const name = (result.name || result.address_line1 || result.address_line2 || '').trim();
  if (!name) return null;
  const rest = [result.address_line1, result.address_line2].map((x) => x?.trim() ?? '').filter((x) => x && x !== name);
  return {
    id: result.place_id ? `geoapify-${result.place_id}` : `geoapify-${lat.toFixed(6)},${lon.toFixed(6)}`,
    name,
    detail: rest.join(', '),
    location: { lat, lng: lon },
  };
}

/** Geoapify address autocomplete and reverse geocoding (OpenStreetMap and other open data). */
export class GeoapifyGeocodingProvider implements GeocodingProvider {
  readonly name = 'Powered by Geoapify';
  readonly allowsAutocomplete = true;
  private cache = new Map<string, Place[]>();
  private throttle: Throttle;

  constructor(private options: GeoapifyGeocodingOptions) {
    this.throttle = options.throttle ?? new Throttle(options.minIntervalMs ?? 250);
  }

  async search(query: string, options: SearchOptions = {}): Promise<Place[]> {
    const q = query.trim();
    if (q.length === 0) return [];
    const params = [`text=${encodeURIComponent(q)}`, `limit=${options.limit ?? 8}`];
    if (options.near) params.push(`bias=proximity:${options.near.lng.toFixed(4)},${options.near.lat.toFixed(4)}`);
    const path = `/v1/geocode/autocomplete?${params.join('&')}`;
    const cached = this.cache.get(path);
    if (cached) return cached;
    const places = await this.request(path, options.signal);
    this.cache.set(path, places);
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value as string);
    return places;
  }

  async reverse(location: LatLng, signal?: AbortSignal): Promise<Place | null> {
    const path = `/v1/geocode/reverse?lat=${location.lat.toFixed(6)}&lon=${location.lng.toFixed(6)}&limit=1`;
    const [place] = await this.request(path, signal, this.options.reverseTimeoutMs ?? 2500);
    // The pin stays where the user put it; only the description comes from the service.
    return place ? { ...place, id: `pin-${location.lat.toFixed(5)},${location.lng.toFixed(5)}`, location } : null;
  }

  private request(path: string, signal?: AbortSignal, timeoutMs = this.options.timeoutMs ?? 6000): Promise<Place[]> {
    const { baseUrl, apiKey, language, userAgent, fetchImpl } = this.options;
    const lang = language ? `&lang=${language}` : '';
    // The key goes last and only into the request itself: never into the cache or a message.
    const url = `${baseUrl}${path}${lang}&format=json${apiKey ? `&apiKey=${encodeURIComponent(apiKey)}` : ''}`;
    return this.throttle.run(async () => {
      let body: { results?: GeoapifyResult[] };
      try {
        body = await withTimeout(timeoutMs, signal, async (requestSignal) => {
          const response = await (fetchImpl ?? fetch)(url, { signal: requestSignal, headers: { 'User-Agent': userAgent } });
          // Also a used-up daily allowance (429) or a withdrawn key (401): the next service takes over.
          if (!response.ok) throw new GeocodingError(`The search service answered with status ${response.status}`, 'bad_response');
          return (await response.json()) as { results?: GeoapifyResult[] };
        });
      } catch (e) {
        if (isAbort(e) || e instanceof GeocodingError) throw e;
        throw new GeocodingError('Could not reach the search service', 'network');
      }
      if (!Array.isArray(body.results)) throw new GeocodingError('The search service sent an unexpected answer', 'bad_response');
      const places: Place[] = [];
      const seen = new Set<string>();
      for (const result of body.results) {
        const place = geoapifyToPlace(result);
        if (!place) continue;
        // A street split into pieces comes back once per piece, with the same text.
        const text = `${place.name}|${place.detail}`.toLocaleLowerCase();
        if (seen.has(text)) continue;
        seen.add(text);
        places.push(place);
      }
      return places;
    }, signal);
  }
}
