import type { LatLng, Place } from '@/types';

import { isAbort } from '../throttle';
import { withTimeout } from '../timeout';
import { GeocodingError, type GeocodingProvider, type SearchOptions } from './GeocodingProvider';

interface NominatimItem {
  place_id: number;
  lat: string;
  lon: string;
  name?: string;
  display_name: string;
  error?: string;
}

export interface NominatimOptions {
  baseUrl: string;
  userAgent: string;
  /** Preferred result language, e.g. "tr". */
  language?: string;
  fetchImpl?: typeof fetch;
  /** How long to wait for an answer before giving up on the server. */
  timeoutMs?: number;
  /** Minimum time between two requests in milliseconds. The public server asks for 1000. */
  minIntervalMs?: number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

function toPlace(item: NominatimItem): Place {
  const parts = item.display_name.split(', ');
  const name = item.name && item.name.length > 0 ? item.name : parts[0];
  const rest = parts[0] === name ? parts.slice(1) : parts;
  return {
    id: `nominatim-${item.place_id}`,
    name,
    detail: rest.join(', '),
    location: { lat: Number(item.lat), lng: Number(item.lon) },
  };
}

/**
 * Nominatim search and reverse geocoding. Follows the public server's usage policy: requests
 * are spaced at least a second apart, identical queries are answered from a cache, and the
 * client identifies itself. Search-as-you-type is not allowed there, so `allowsAutocomplete`
 * is false.
 */
export class NominatimGeocodingProvider implements GeocodingProvider {
  readonly name = 'Nominatim';
  readonly allowsAutocomplete = false;
  private cache = new Map<string, Place[]>();
  private queue: Promise<unknown> = Promise.resolve();
  private lastRequestAt = -Infinity;

  constructor(private options: NominatimOptions) {}

  async search(query: string, options: SearchOptions = {}): Promise<Place[]> {
    const q = query.trim();
    if (q.length === 0) return [];
    const params = [`q=${encodeURIComponent(q)}`, 'format=jsonv2', `limit=${options.limit ?? 8}`];
    if (options.near) {
      // A soft preference for results within roughly 50 km, not a hard filter.
      const { lat, lng } = options.near;
      params.push(`viewbox=${lng - 0.6},${lat + 0.45},${lng + 0.6},${lat - 0.45}`);
    }
    const url = `${this.options.baseUrl}/search?${params.join('&')}`;
    const cached = this.cache.get(url);
    if (cached) return cached;
    const items = (await this.request(url, options.signal)) as NominatimItem[];
    if (!Array.isArray(items)) throw new GeocodingError('The search service sent an unexpected answer', 'bad_response');
    const places = items.map(toPlace);
    this.cache.set(url, places);
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value as string);
    return places;
  }

  async reverse(location: LatLng, signal?: AbortSignal): Promise<Place | null> {
    const url = `${this.options.baseUrl}/reverse?lat=${location.lat.toFixed(6)}&lon=${location.lng.toFixed(6)}&format=jsonv2&zoom=18`;
    const item = (await this.request(url, signal)) as NominatimItem;
    if (!item || item.error || !item.display_name) return null;
    return { ...toPlace(item), location };
  }

  /** Runs requests one at a time, spaced by the minimum interval. */
  private request(url: string, signal?: AbortSignal): Promise<unknown> {
    const run = async () => {
      const now = this.options.now ?? Date.now;
      const sleep = this.options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      const wait = this.lastRequestAt + (this.options.minIntervalMs ?? 1000) - now();
      if (wait > 0) await sleep(wait);
      if (signal?.aborted) throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      this.lastRequestAt = now();
      try {
        return await withTimeout(this.options.timeoutMs ?? 10_000, signal, async (requestSignal) => {
          const response = await (this.options.fetchImpl ?? fetch)(url, {
            signal: requestSignal,
            headers: {
              'User-Agent': this.options.userAgent,
              ...(this.options.language ? { 'Accept-Language': this.options.language } : {}),
            },
          });
          if (!response.ok) throw new GeocodingError(`The search service answered with status ${response.status}`, 'bad_response');
          return (await response.json()) as unknown;
        });
      } catch (e) {
        if (isAbort(e) || e instanceof GeocodingError) throw e;
        throw new GeocodingError('Could not reach the search service', 'network');
      }
    };
    const result = this.queue.then(run, run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
