import type { LatLng, Place } from '@/types';

export interface SearchOptions {
  /** Results near this point are preferred. */
  near?: LatLng;
  limit?: number;
  /** True for a suggestion requested while the user is still typing, not a submitted search. */
  whileTyping?: boolean;
  signal?: AbortSignal;
}

/** An address and place search service. Implementations: Photon and Nominatim. */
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
  constructor(message: string, readonly kind: 'network' | 'bad_response' | 'unavailable') {
    super(message);
    this.name = 'GeocodingError';
  }
}
