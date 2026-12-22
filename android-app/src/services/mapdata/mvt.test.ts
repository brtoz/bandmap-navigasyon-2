import { describe, expect, it } from 'vitest';

import { readPolygons, tileAt } from './mvt';

// A tiny protobuf writer, enough to build a vector tile by hand for the reader to read back.
const varint = (n: number): number[] => {
  const out: number[] = [];
  while (n > 0x7f) {
    out.push((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return out;
};
const field = (number: number, wire: number, body: number[]) => [...varint(number * 8 + wire), ...body];
const bytesField = (number: number, body: number[]) => field(number, 2, [...varint(body.length), ...body]);
const text = (s: string) => [...s].map((c) => c.charCodeAt(0));
const zig = (n: number) => (n < 0 ? -n * 2 - 1 : n * 2);

/** MoveTo, LineTo…, ClosePath for one ring given as absolute tile coordinates. */
function ringCommands(points: [number, number][], from: [number, number]): number[] {
  const out = [1 * 8 + 1, zig(points[0][0] - from[0]), zig(points[0][1] - from[1]), (points.length - 1) * 8 + 2];
  for (let i = 1; i < points.length; i++) out.push(zig(points[i][0] - points[i - 1][0]), zig(points[i][1] - points[i - 1][1]));
  out.push(1 * 8 + 7);
  return out;
}

function layer(name: string, features: number[][]): number[] {
  return bytesField(3, [
    ...bytesField(1, text(name)),
    ...features.flatMap((f) => bytesField(2, f)),
    ...bytesField(3, text('kind')), // a key, to be skipped
    ...field(5, 0, varint(4096)),
    ...field(15, 0, varint(2)),
  ]);
}

const polygon = (commands: number[]) => [...field(1, 0, varint(7)), ...field(3, 0, varint(3)), ...bytesField(4, commands.flatMap(varint))];

describe('readPolygons', () => {
  // A square with a hole, in a "building" layer that follows a "water" layer to be ignored.
  const outer: [number, number][] = [[1024, 1024], [3072, 1024], [3072, 3072], [1024, 3072]];
  const hole: [number, number][] = [[1500, 1500], [1500, 2000], [2000, 2000], [2000, 1500]];
  const tile = new Uint8Array([
    ...layer('water', [polygon(ringCommands([[0, 0], [10, 0], [10, 10]], [0, 0]))]),
    ...layer('building', [
      polygon([...ringCommands(outer, [0, 0]), ...ringCommands(hole, outer[outer.length - 1])]),
      // A line feature in the same layer is not a polygon and is left out.
      [...field(3, 0, varint(2)), ...bytesField(4, [9, 2, 2, 10, 4, 4].flatMap(varint))],
    ]),
  ]);

  it('returns the outer ring of each polygon in the named layer, as coordinates', () => {
    const polygons = readPolygons(tile, 'building', 14, 9510, 6139);
    expect(polygons).toHaveLength(1);
    expect(polygons[0]).toHaveLength(4);
    // Tile 14/9510/6139 spans a known box; the square sits in its middle half.
    const west = (9510 / 2 ** 14) * 360 - 180;
    const width = 360 / 2 ** 14;
    expect(polygons[0][0].lng).toBeCloseTo(west + width * 0.25, 9);
    expect(polygons[0][1].lng).toBeCloseTo(west + width * 0.75, 9);
    expect(polygons[0][0].lat).toBeGreaterThan(polygons[0][2].lat);
    // Every corner falls back into the tile it came from.
    for (const corner of polygons[0]) expect(tileAt(corner, 14)).toEqual({ x: 9510, y: 6139 });
  });

  it('returns nothing for a layer the tile does not have', () => {
    expect(readPolygons(tile, 'park', 14, 9510, 6139)).toEqual([]);
  });
});
