import { describe, expect, it } from 'vitest';

import { decodePolyline } from './polyline';

describe('decodePolyline', () => {
  it('decodes the reference example at precision 5', () => {
    // The example from the algorithm's own documentation.
    expect(decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@', 5)).toEqual([
      { lat: 38.5, lng: -120.2 },
      { lat: 40.7, lng: -120.95 },
      { lat: 43.252, lng: -126.453 },
    ]);
  });

  it('reads the same string at precision 6 as coordinates ten times smaller', () => {
    const [first] = decodePolyline('_p~iF~ps|U', 6);
    expect(first.lat).toBeCloseTo(3.85, 6);
    expect(first.lng).toBeCloseTo(-12.02, 6);
  });

  it('returns nothing for an empty string', () => {
    expect(decodePolyline('', 6)).toEqual([]);
  });
});
