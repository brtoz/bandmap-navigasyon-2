import type { LatLng, Place } from '@/types';

export interface SearchOptions {
  /** Results near this point are preferred. */
  near?: LatLng;
  limit?: number;
  signal?: AbortSignal;
}

/** An address and place search service. Implementation today: Nominatim. */
export interface GeocodingProvider {
  readonly name: string;
  /**
   * Whether the service's terms allow a request per keystroke. When false the UI searches only
   * when the user submits the query.
   */
  readonly allowsAutocomplete: boolean;
  search(query: string, options?: SearchOptions): Promise<Place[]>;
  /** The place at a point, or null when the service knows nothing there. */
  reverse(location: LatLng, signal?: AbortSignal): Promise<Place | null>;
}

export class GeocodingError extends Error {
  constructor(message: string, readonly kind: 'network' | 'bad_response') {
    super(message);
    this.name = 'GeocodingError';
  }
}
