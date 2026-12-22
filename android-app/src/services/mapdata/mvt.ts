import type { LatLng } from '@/types';

/**
 * A minimal reader for Mapbox Vector Tiles: it pulls the polygons of one layer out of a tile and
 * nothing else. Written here instead of pulling in a general decoder because the app needs only
 * building outlines, and this much of the format is small.
 * Format: https://github.com/mapbox/vector-tile-spec (version 2).
 */

class Reader {
  pos = 0;
  constructor(readonly bytes: Uint8Array, readonly end = bytes.length) {}

  varint(): number {
    let result = 0;
    let shift = 0;
    for (;;) {
      const b = this.bytes[this.pos++];
      // Multiplication instead of << keeps values above 2^31 correct.
      result += (b & 0x7f) * 2 ** shift;
      if ((b & 0x80) === 0) return result;
      shift += 7;
    }
  }

  /** Skips a field of the given wire type. */
  skip(wire: number): void {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) {
      // Read the length first: `pos += varint()` would add to the position from before the read.
      const length = this.varint();
      this.pos += length;
    }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`Unsupported protobuf wire type ${wire}`);
  }

  /** A length-delimited field as its own reader. */
  sub(): Reader {
    const length = this.varint();
    const r = new Reader(this.bytes, this.pos + length);
    r.pos = this.pos;
    this.pos += length;
    return r;
  }
}

const zigzag = (n: number) => (n % 2 === 0 ? n / 2 : -(n + 1) / 2);

/** Outer rings of a polygon feature's geometry, in tile units. Holes are dropped. */
function outerRings(geometry: number[]): [number, number][][] {
  const rings: [number, number][][] = [];
  let ring: [number, number][] = [];
  let x = 0;
  let y = 0;
  for (let i = 0; i < geometry.length; ) {
    const command = geometry[i] & 7;
    let count = geometry[i] >> 3;
    i += 1;
    if (command === 7) {
      // ClosePath. The sign of the area tells an outer ring from a hole.
      let area = 0;
      for (let k = 0; k < ring.length; k++) {
        const [ax, ay] = ring[k];
        const [bx, by] = ring[(k + 1) % ring.length];
        area += ax * by - bx * ay;
      }
      if (area > 0 && ring.length >= 3) rings.push(ring);
      ring = [];
      continue;
    }
    for (; count > 0; count--) {
      x += zigzag(geometry[i]);
      y += zigzag(geometry[i + 1]);
      i += 2;
      if (command === 1) ring = [];
      ring.push([x, y]);
    }
  }
  return rings;
}

/** The outer rings of every polygon in one layer of a tile, as coordinates. */
export function readPolygons(tile: Uint8Array, layerName: string, z: number, tileX: number, tileY: number): LatLng[][] {
  const out: LatLng[][] = [];
  const root = new Reader(tile);
  while (root.pos < root.end) {
    const tag = root.varint();
    if (tag >> 3 !== 3 || (tag & 7) !== 2) {
      root.skip(tag & 7);
      continue;
    }
    const layer = root.sub();
    let name = '';
    let extent = 4096;
    const features: Reader[] = [];
    while (layer.pos < layer.end) {
      const t = layer.varint();
      const field = t >> 3;
      if (field === 1) {
        const s = layer.sub();
        name = decodeUtf8(s.bytes, s.pos, s.end);
      } else if (field === 2) {
        features.push(layer.sub());
      } else if (field === 5) {
        extent = layer.varint();
      } else {
        layer.skip(t & 7);
      }
    }
    if (name !== layerName) continue;

    const scale = 2 ** z;
    for (const feature of features) {
      let type = 0;
      let geometry: number[] = [];
      while (feature.pos < feature.end) {
        const t = feature.varint();
        const field = t >> 3;
        if (field === 3) {
          type = feature.varint();
        } else if (field === 4) {
          const packed = feature.sub();
          geometry = [];
          while (packed.pos < packed.end) geometry.push(packed.varint());
        } else {
          feature.skip(t & 7);
        }
      }
      if (type !== 3) continue;
      for (const ring of outerRings(geometry)) {
        out.push(
          ring.map(([px, py]) => {
            const wx = (tileX + px / extent) / scale;
            const wy = (tileY + py / extent) / scale;
            return {
              lng: wx * 360 - 180,
              lat: (Math.atan(Math.sinh(Math.PI * (1 - 2 * wy))) * 180) / Math.PI,
            };
          }),
        );
      }
    }
  }
  return out;
}

/** Layer names are ASCII in practice; this handles the general case without TextDecoder. */
function decodeUtf8(bytes: Uint8Array, start: number, end: number): string {
  let s = '';
  for (let i = start; i < end; i++) s += String.fromCharCode(bytes[i]);
  try {
    return decodeURIComponent(escape(s));
  } catch {
    return s;
  }
}

/** The tile that contains a point at a zoom level. */
export function tileAt(p: LatLng, z: number): { x: number; y: number } {
  const scale = 2 ** z;
  const lat = (p.lat * Math.PI) / 180;
  return {
    x: Math.floor(((p.lng + 180) / 360) * scale),
    y: Math.floor(((1 - Math.log(Math.tan(lat) + 1 / Math.cos(lat)) / Math.PI) / 2) * scale),
  };
}
