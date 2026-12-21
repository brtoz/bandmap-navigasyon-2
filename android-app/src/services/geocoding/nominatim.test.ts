import { describe, expect, it } from 'vitest';

import { NominatimGeocodingProvider } from './nominatim';

function setup(body: unknown) {
  const calls: { url: string; at: number; headers: Record<string, string> }[] = [];
  let clock = 0;
  const provider = new NominatimGeocodingProvider({
    baseUrl: 'https://example.test',
    userAgent: 'BandMap-test',
    now: () => clock,
    sleep: async (ms) => { clock += ms; },
    fetchImpl: (async (url: string, init: { headers: Record<string, string> }) => {
      calls.push({ url, at: clock, headers: init.headers });
      return { ok: true, status: 200, json: async () => body };
    }) as unknown as typeof fetch,
  });
  return { provider, calls };
}

const ITEM = { place_id: 7, lat: '41.0369', lon: '28.9869', name: 'Taksim Meydanı', display_name: 'Taksim Meydanı, Beyoğlu, İstanbul, Türkiye' };

describe('NominatimGeocodingProvider', () => {
  it('turns results into places and identifies itself', async () => {
    const { provider, calls } = setup([ITEM]);
    const places = await provider.search(' Taksim ');
    expect(places).toEqual([{ id: 'nominatim-7', name: 'Taksim Meydanı', detail: 'Beyoğlu, İstanbul, Türkiye', location: { lat: 41.0369, lng: 28.9869 } }]);
    expect(calls[0].url).toContain('q=Taksim&');
    expect(calls[0].headers['User-Agent']).toBe('BandMap-test');
  });

  it('spaces requests a second apart and caches repeats', async () => {
    const { provider, calls } = setup([ITEM]);
    await Promise.all([provider.search('a'), provider.search('b'), provider.search('c')]);
    expect(calls.map((c) => c.at)).toEqual([0, 1000, 2000]);
    await provider.search('a');
    expect(calls).toHaveLength(3);
  });

  it('sends nothing for an empty query and returns null for an empty reverse lookup', async () => {
    const empty = setup({ error: 'Unable to geocode' });
    expect(await empty.provider.search('   ')).toEqual([]);
    expect(empty.calls).toHaveLength(0);
    expect(await empty.provider.reverse({ lat: 0, lng: 0 })).toBeNull();
  });
});
