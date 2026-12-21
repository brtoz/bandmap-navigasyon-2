import type { LatLng } from '@/types';

/**
 * Decodes an encoded polyline (the Google algorithm) into coordinates. `precision` is the number
 * of decimal places the encoder kept: 5 for Google and OSRM, 6 for Valhalla.
 */
export function decodePolyline(encoded: string, precision: number): LatLng[] {
  const factor = 10 ** precision;
  const out: LatLng[] = [];
  let lat = 0;
  let lng = 0;
  let i = 0;
  const next = () => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(i++) - 63;
      result += (byte & 0x1f) * 2 ** shift;
      shift += 5;
    } while (byte >= 0x20);
    // The lowest bit is the sign.
    return result % 2 === 1 ? -(result + 1) / 2 : result / 2;
  };
  while (i < encoded.length) {
    lat += next();
    lng += next();
    out.push({ lat: lat / factor, lng: lng / factor });
  }
  return out;
}
