import type { LatLng, Place } from '@/types';

import { isAbort, Throttle } from '../throttle';
import { withTimeout } from '../timeout';
import { GeocodingError, type GeocodingProvider, type SearchOptions } from './GeocodingProvider';

export interface PhotonProperties {
  osm_type?: string;
  osm_id?: number;
  name?: string;
  housenumber?: string;
  street?: string;
  locality?: string;
  district?: string;
  city?: string;
  county?: string;
  state?: string;
  country?: string;
}

export interface PhotonFeature {
  properties?: PhotonProperties;
  geometry?: { coordinates?: number[] };
}

export interface PhotonOptions {
  baseUrl: string;
  userAgent: string;
  /** App language. Photon translates names only into the languages below. */
  language?: string;
  /** Minimum time between two requests; the public server asks for fair, occasional use. */
  minIntervalMs?: number;
  /** How long to wait for an answer before giving up on the server. */
  timeoutMs?: number;
  /** The same for the name of a point: short, so the next service can still be asked in time. */
  reverseTimeoutMs?: number;
  fetchImpl?: typeof fetch;
  throttle?: Throttle;
}

/**
 * Languages the public server accepts; any other value is answered with 400. "default" means
 * names as they are written locally, and is sent explicitly so that an Accept-Language header
 * added by the HTTP client cannot change the result.
 */
const PHOTON_LANGUAGES = new Set(['en', 'de', 'fr']);

function unique(parts: (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    const text = part?.trim();
    if (!text || seen.has(text.toLocaleLowerCase())) continue;
    seen.add(text.toLocaleLowerCase());
    out.push(text);
  }
  return out;
}

/** Turns a Photon feature into a Place, or null when it has no usable position or text. */
export function photonToPlace(feature: PhotonFeature): Place | null {
  const p = feature.properties ?? {};
  const [lng, lat] = feature.geometry?.coordinates ?? [];
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const address = p.street ? (p.housenumber ? `${p.street} No: ${p.housenumber}` : p.street) : undefined;
  const parts = unique([p.name, address, p.locality, p.district, p.city, p.county, p.state, p.country]);
  if (parts.length === 0) return null;
  const number = p.housenumber ? `-${p.housenumber}` : '';
  const id = p.osm_type && p.osm_id !== undefined ? `photon-${p.osm_type}${p.osm_id}${number}` : `photon-${lat.toFixed(6)},${lng.toFixed(6)}`;
  return { id, name: parts[0], detail: parts.slice(1).join(', '), location: { lat, lng } };
}

/**
 * Photon (komoot) search and reverse geocoding on OpenStreetMap data. The public server needs
 * no key and is meant for occasional use, so requests are spaced out, repeated queries come
 * from a cache, and the search screen waits for a pause in typing before asking.
 */
export class PhotonGeocodingProvider implements GeocodingProvider {
  readonly name = 'Photon';
  readonly allowsAutocomplete = true;
  private cache = new Map<string, Place[]>();
  private throttle: Throttle;
  private lang: string;

  constructor(private options: PhotonOptions) {
    this.throttle = options.throttle ?? new Throttle(options.minIntervalMs ?? 400);
    this.lang = options.language && PHOTON_LANGUAGES.has(options.language) ? options.language : 'default';
  }

  async search(query: string, options: SearchOptions = {}): Promise<Place[]> {
    const q = query.trim();
    if (q.length === 0) return [];
    // Only documented parameters: the server rejects a request with an unknown one.
    const params = [`q=${encodeURIComponent(q)}`, `limit=${options.limit ?? 8}`, `lang=${this.lang}`];
    if (options.near) params.push(`lat=${options.near.lat.toFixed(4)}`, `lon=${options.near.lng.toFixed(4)}`);
    const url = `${this.options.baseUrl}/api/?${params.join('&')}`;
    const cached = this.cache.get(url);
    if (cached) return cached;
    const places = await this.request(url, options.signal);
    this.cache.set(url, places);
    if (this.cache.size > 50) this.cache.delete(this.cache.keys().next().value as string);
    return places;
  }

  async reverse(location: LatLng, signal?: AbortSignal): Promise<Place | null> {
    const url = `${this.options.baseUrl}/reverse?lat=${location.lat.toFixed(6)}&lon=${location.lng.toFixed(6)}&lang=${this.lang}`;
    const [place] = await this.request(url, signal, this.options.reverseTimeoutMs ?? 2000);
    // The pin stays where the user put it; only the description comes from the service.
    // The answer is the nearest known object, so the id is the pin's own: two pins near the same
    // shop are still two places.
    return place ? { ...place, id: `pin-${location.lat.toFixed(5)},${location.lng.toFixed(5)}`, location } : null;
  }

  private request(url: string, signal?: AbortSignal, timeoutMs = this.options.timeoutMs ?? 6000): Promise<Place[]> {
    return this.throttle.run(async () => {
      let body: { features?: PhotonFeature[] };
      try {
        body = await withTimeout(timeoutMs, signal, async (requestSignal) => {
          const response = await (this.options.fetchImpl ?? fetch)(url, {
            signal: requestSignal,
            headers: { 'User-Agent': this.options.userAgent },
          });
          if (!response.ok) throw new GeocodingError(`The search service answered with status ${response.status}`, 'bad_response');
          return (await response.json()) as { features?: PhotonFeature[] };
        });
      } catch (e) {
        if (isAbort(e) || e instanceof GeocodingError) throw e;
        throw new GeocodingError('Could not reach the search service', 'network');
      }
      if (!Array.isArray(body.features)) throw new GeocodingError('The search service sent an unexpected answer', 'bad_response');
      const places: Place[] = [];
      const seen = new Set<string>();
      for (const feature of body.features) {
        const place = photonToPlace(feature);
        // The same object can come back twice, e.g. as a place and as a street.
        if (!place || seen.has(place.id)) continue;
        seen.add(place.id);
        places.push(place);
      }
      return places;
    }, signal);
  }
}
