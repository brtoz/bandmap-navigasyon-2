import { describe, expect, it } from 'vitest';

import { Throttle } from '../throttle';
import { GeoapifyGeocodingProvider, geoapifyToPlace } from './geoapify';

// From answers of api.geoapify.com on 2026-12-22 (lang=tr), reduced to the fields used.
const RESULTS = [
  { place_id: 'a1', name: 'Galata Kulesi', address_line1: 'Galata Kulesi', address_line2: 'Büyük Hendek Caddesi, 34420 Beyoğlu, Türkiye', lat: 41.0256406, lon: 28.9742134 },
  { place_id: 'b1', address_line1: 'Atatürk Bulvarı 8', address_line2: '06420 Ankara, Türkiye', lat: 40.0278, lon: 32.8908 },
  { place_id: 'c1', name: 'İstiklal Caddesi', address_line1: 'İstiklal Caddesi', address_line2: '34433 Beyoğlu, Türkiye', lat: 41.0339, lon: 28.9782 },
  { place_id: 'c2', name: 'İstiklal Caddesi', address_line1: 'İstiklal Caddesi', address_line2: '34433 Beyoğlu, Türkiye', lat: 41.0341, lon: 28.9785 },
  { place_id: 'd1', name: 'No position' },
];

const make = (body: unknown, urls: string[], status = 200) =>
  new GeoapifyGeocodingProvider({
    baseUrl: 'https://g.example', apiKey: 'k', userAgent: 'test', language: 'tr', throttle: new Throttle(0),
    fetchImpl: (async (url: string) => {
      urls.push(url);
      return { ok: status === 200, status, json: async () => body } as Response;
    }) as unknown as typeof fetch,
  });

describe('Geoapify search', () => {
  it('names places and addresses', () => {
    expect(geoapifyToPlace(RESULTS[0])).toEqual({
      id: 'geoapify-a1', name: 'Galata Kulesi', detail: 'Büyük Hendek Caddesi, 34420 Beyoğlu, Türkiye', location: { lat: 41.0256406, lng: 28.9742134 },
    });
    expect(geoapifyToPlace(RESULTS[1])).toMatchObject({ name: 'Atatürk Bulvarı 8', detail: '06420 Ankara, Türkiye' });
    expect(geoapifyToPlace(RESULTS[4])).toBeNull();
  });

  it('prefers places nearby, lists a split street once and caches', async () => {
    const urls: string[] = [];
    const provider = make({ results: RESULTS }, urls);
    const places = await provider.search(' galata ', { near: { lat: 41.037, lng: 28.977 } });
    expect(places.map((p) => p.id)).toEqual(['geoapify-a1', 'geoapify-b1', 'geoapify-c1']);
    await provider.search('galata', { near: { lat: 41.037, lng: 28.977 } });
    expect(urls).toEqual(['https://g.example/v1/geocode/autocomplete?text=galata&limit=8&bias=proximity:28.9770,41.0370&lang=tr&format=json&apiKey=k']);
  });

  it('describes a pin and keeps its position', async () => {
    const at = { lat: 41.0256, lng: 28.9741 };
    expect(await make({ results: RESULTS }, []).reverse(at)).toMatchObject({ id: 'pin-41.02560,28.97410', name: 'Galata Kulesi', location: at });
    expect(await make({ results: [] }, []).reverse(at)).toBeNull();
  });

  it('fails without naming the key when the key is refused or used up', async () => {
    const error = await make({ message: 'no' }, [], 429).search('x').catch((e: Error) => e);
    expect(error).toMatchObject({ kind: 'bad_response' });
    expect((error as Error).message).not.toContain('apiKey');
  });
});
