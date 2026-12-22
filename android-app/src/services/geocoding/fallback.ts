import type { LatLng, Place } from '@/types';

import { isAbort } from '../throttle';
import { GeocodingError, type GeocodingProvider, type SearchOptions } from './GeocodingProvider';

/**
 * Uses the first search service and, when it fails, the second one. After a failure the first
 * service is left alone for a while. While the second service is in use its own rules apply:
 * `allowsAutocomplete` then reports what that service permits, and a search made while typing
 * is not passed on to a service that forbids it.
 */
export class FallbackGeocodingProvider implements GeocodingProvider {
  private failedAt = -Infinity;

  constructor(
    private primary: GeocodingProvider,
    private secondary: GeocodingProvider,
    private cooldownMs = 60_000,
    private now: () => number = Date.now,
  ) {}

  private get primaryUsable(): boolean {
    return this.now() - this.failedAt >= this.cooldownMs;
  }

  get name(): string {
    return this.primaryUsable ? this.primary.name : this.secondary.name;
  }

  get allowsAutocomplete(): boolean {
    return this.primaryUsable ? this.primary.allowsAutocomplete : this.secondary.allowsAutocomplete;
  }

  async search(query: string, options: SearchOptions = {}): Promise<Place[]> {
    const places = await this.attempt(
      () => this.primary.search(query, options),
      () => {
        if (options.whileTyping && !this.secondary.allowsAutocomplete) {
          // Not "nothing found": the caller should wait for the user to submit the search.
          throw new GeocodingError('Suggestions are unavailable right now', 'unavailable');
        }
        return this.secondary.search(query, options);
      },
    );
    return places ?? [];
  }

  reverse(location: LatLng, signal?: AbortSignal): Promise<Place | null> {
    return this.attempt(
      () => this.primary.reverse(location, signal),
      () => this.secondary.reverse(location, signal),
    );
  }

  private async attempt<T>(first: () => Promise<T>, second: () => Promise<T | null>): Promise<T | null> {
    if (this.primaryUsable) {
      try {
        return await first();
      } catch (e) {
        if (isAbort(e)) throw e;
        this.failedAt = this.now();
      }
    }
    return second();
  }
}
