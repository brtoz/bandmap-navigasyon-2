import { describe, expect, it } from 'vitest';

import { Throttle } from '../throttle';
import { FallbackGeocodingProvider } from './fallback';
import { GeocodingError, type GeocodingProvider } from './GeocodingProvider';
import { PhotonGeocodingProvider, photonToPlace } from './photon';

// Answers of photon.komoot.io on 2026-12-21 (lang=default).
const GALATA = {
  type: 'FeatureCollection',
  features: [
    { type: 'Feature', properties: { osm_type: 'W', osm_id: 23236783, osm_key: 'man_made', osm_value: 'tower', type: 'house', name: 'Galata Kulesi', street: 'Bereketzade Mahallesi', locality: 'Kuledibi', district: 'Bereketzade', city: 'İstanbul', state: 'İstanbul', country: 'Türkiye', postcode: '34420', countrycode: 'TR' }, geometry: { type: 'Point', coordinates: [28.9742134, 41.0256406] } },
    { type: 'Feature', properties: { osm_type: 'W', osm_id: 41679630, osm_key: 'highway', osm_value: 'residential', type: 'street', name: 'Galata Kulesi Sokağı', locality: 'Kuledibi', district: 'Bereketzade', city: 'Beyoğlu', state: 'İstanbul', country: 'Türkiye', postcode: '34421', countrycode: 'TR' }, geometry: { type: 'Point', coordinates: [28.97415, 41.0254118] } },
    { type: 'Feature', properties: { osm_type: 'W', osm_id: 41679630, osm_key: 'highway', osm_value: 'residential', type: 'street', name: 'Galata Kulesi Sokağı' }, geometry: { type: 'Point', coordinates: [28.97415, 41.0254118] } },
    { type: 'Feature', properties: { osm_type: 'W', osm_id: 700862126, osm_key: 'building', osm_value: 'yes', type: 'house', housenumber: '10', street: 'Istiklal Caddesi', district: 'İçmeler', city: 'Marmaris', state: 'Muğla', country: 'Türkiye' }, geometry: { type: 'Point', coordinates: [28.2327536, 36.80184] } },
    { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [1, 2] } },
    { type: 'Feature', properties: { name: 'No position' } },
  ],
};

function fetchOf(answer: unknown, urls: string[], status = 200): typeof fetch {
  return (async (url: string) => {
    urls.push(url);
    return { ok: status === 200, status, json: async () => answer } as Response;
  }) as unknown as typeof fetch;
}

const make = (answer: unknown, urls: string[], language?: string, status = 200) =>
  new PhotonGeocodingProvider({ baseUrl: 'https://p.example', userAgent: 'test', language, fetchImpl: fetchOf(answer, urls, status), throttle: new Throttle(0) });

describe('photonToPlace', () => {
  it('names a place and lists where it is, without repeats', () => {
    expect(photonToPlace(GALATA.features[0])).toEqual({
      id: 'photon-W23236783',
      name: 'Galata Kulesi',
      detail: 'Bereketzade Mahallesi, Kuledibi, Bereketzade, İstanbul, Türkiye',
      location: { lat: 41.0256406, lng: 28.9742134 },
    });
  });

  it('uses street and house number when there is no name', () => {
    const place = photonToPlace(GALATA.features[3])!;
    expect(place.name).toBe('Istiklal Caddesi No: 10');
    expect(place.detail).toBe('İçmeler, Marmaris, Muğla, Türkiye');
  });

  it('drops features without text or position', () => {
    expect(photonToPlace(GALATA.features[4])).toBeNull();
    expect(photonToPlace(GALATA.features[5])).toBeNull();
  });
});

describe('PhotonGeocodingProvider', () => {
  it('sends only documented parameters and never an unsupported language', async () => {
    const urls: string[] = [];
    const places = await make(GALATA, urls, 'tr').search(' Galata Kulesi ', { near: { lat: 41.037, lng: 28.977 } });
    expect(urls).toEqual(['https://p.example/api/?q=Galata%20Kulesi&limit=8&lang=default&lat=41.0370&lon=28.9770']);
    // One object came back twice; two features were unusable.
    expect(places.map((p) => p.id)).toEqual(['photon-W23236783', 'photon-W41679630', 'photon-W700862126-10']);
  });

  it('asks for English names on an English device', async () => {
    const urls: string[] = [];
    await make(GALATA, urls, 'en').search('x');
    expect(urls[0]).toContain('lang=en');
  });

  it('answers a repeated query from its cache and skips empty ones', async () => {
    const urls: string[] = [];
    const provider = make(GALATA, urls);
    await provider.search('galata');
    await provider.search('galata');
    expect(await provider.search('   ')).toEqual([]);
    expect(urls).toHaveLength(1);
  });

  it('describes a point and keeps the point itself', async () => {
    const urls: string[] = [];
    const at = { lat: 41.0256, lng: 28.9741 };
    const place = await make(GALATA, urls).reverse(at);
    expect(urls).toEqual(['https://p.example/reverse?lat=41.025600&lon=28.974100&lang=default']);
    expect(place).toMatchObject({ id: 'pin-41.02560,28.97410', name: 'Galata Kulesi', location: at });
    expect(await make({ features: [] }, urls).reverse(at)).toBeNull();
  });

  it('reports a refused request as a failure', async () => {
    await expect(make({ message: 'bad' }, [], undefined, 400).search('x')).rejects.toBeInstanceOf(GeocodingError);
    await expect(make({ nothing: true }, []).search('x')).rejects.toBeInstanceOf(GeocodingError);
  });
});

describe('FallbackGeocodingProvider', () => {
  const place = (id: string) => ({ id, name: id, detail: '', location: { lat: 0, lng: 0 } });
  function pair(now: () => number) {
    const calls: string[] = [];
    let primaryDown = true;
    const primary: GeocodingProvider = {
      name: 'P',
      allowsAutocomplete: true,
      search: async () => {
        calls.push('P');
        if (primaryDown) throw new GeocodingError('down', 'network');
        return [place('p')];
      },
      reverse: async () => null,
    };
    const secondary: GeocodingProvider = {
      name: 'S',
      allowsAutocomplete: false,
      search: async () => {
        calls.push('S');
        return [place('s')];
      },
      reverse: async () => place('s'),
    };
    return { provider: new FallbackGeocodingProvider(primary, secondary, 1000, now), calls, up: () => (primaryDown = false) };
  }

  it('falls back for a submitted search and follows the second service\'s typing rule', async () => {
    let now = 0;
    const { provider, calls, up } = pair(() => now);
    expect(provider.allowsAutocomplete).toBe(true);
    expect((await provider.search('a'))[0].id).toBe('s');
    expect(provider.allowsAutocomplete).toBe(false);
    expect(provider.name).toBe('S');
    // Typed suggestions are not sent to a service that forbids them.
    await expect(provider.search('ab', { whileTyping: true })).rejects.toMatchObject({ kind: 'unavailable' });
    expect(calls).toEqual(['P', 'S']);
    now = 5000;
    up();
    expect((await provider.search('abc', { whileTyping: true }))[0].id).toBe('p');
    expect(provider.allowsAutocomplete).toBe(true);
  });

  it('does not treat a cancelled request as a failure', async () => {
    const abort = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    const primary: GeocodingProvider = { name: 'P', allowsAutocomplete: true, search: async () => { throw abort; }, reverse: async () => null };
    const secondary: GeocodingProvider = { name: 'S', allowsAutocomplete: false, search: async () => [place('s')], reverse: async () => null };
    const provider = new FallbackGeocodingProvider(primary, secondary);
    await expect(provider.search('a')).rejects.toBe(abort);
    expect(provider.name).toBe('P');
  });
});
