import type { LatLng } from '@/types';
import { distance } from '@/utils/geo';

import { readPolygons, tileAt } from './mvt';

/** A building outline with what the band's map needs to place and rank it. */
export interface Building {
  ring: LatLng[];
  center: LatLng;
}

export interface BuildingSource {
  /**
   * Buildings within `radius` metres of a point, from what is already loaded. Never waits: the
   * first call for an area returns few or none and starts loading it for later calls.
   */
  near(center: LatLng, radius: number): Building[];
}

const ZOOM = 14;
const MAX_TILES = 16;

function centreOf(ring: LatLng[]): LatLng {
  let lat = 0;
  let lng = 0;
  for (const p of ring) {
    lat += p.lat;
    lng += p.lng;
  }
  return { lat: lat / ring.length, lng: lng / ring.length };
}

/**
 * Building outlines from the same OpenStreetMap vector tiles the phone map is drawn from. Tiles
 * are fetched as the traveller comes near them and a few are kept in memory.
 */
export class TileBuildingSource implements BuildingSource {
  private tiles = new Map<string, Building[]>();
  private loading = new Set<string>();
  private template: string | null = null;
  private templateRequest: Promise<string | null> | null = null;

  constructor(
    /** TileJSON address of an OpenMapTiles-schema tile set (it has a "building" layer). */
    private tileJsonUrl: string,
    private fetchImpl: typeof fetch = fetch,
  ) {}

  near(center: LatLng, radius: number): Building[] {
    // The tiles under the circle's bounding box.
    const dLat = radius / 111_195;
    const dLng = radius / (111_195 * Math.cos((center.lat * Math.PI) / 180));
    const a = tileAt({ lat: center.lat + dLat, lng: center.lng - dLng }, ZOOM);
    const b = tileAt({ lat: center.lat - dLat, lng: center.lng + dLng }, ZOOM);
    const found: Building[] = [];
    for (let x = a.x; x <= b.x; x++) {
      for (let y = a.y; y <= b.y; y++) {
        const key = `${x}/${y}`;
        const loaded = this.tiles.get(key);
        if (!loaded) {
          void this.load(x, y, key);
          continue;
        }
        for (const building of loaded) {
          if (distance(center, building.center) <= radius) found.push(building);
        }
      }
    }
    return found;
  }

  private async load(x: number, y: number, key: string): Promise<void> {
    if (this.loading.has(key)) return;
    this.loading.add(key);
    try {
      const template = await this.resolveTemplate();
      if (!template) return;
      const url = template.replace('{z}', String(ZOOM)).replace('{x}', String(x)).replace('{y}', String(y));
      const response = await this.fetchImpl(url);
      if (!response.ok) return;
      const bytes = new Uint8Array(await response.arrayBuffer());
      const buildings = readPolygons(bytes, 'building', ZOOM, x, y).map((ring) => ({ ring, center: centreOf(ring) }));
      this.tiles.set(key, buildings);
      if (this.tiles.size > MAX_TILES) this.tiles.delete(this.tiles.keys().next().value as string);
    } catch {
      // No buildings for this tile: the map simply shows the route without them.
    } finally {
      this.loading.delete(key);
    }
  }

  /** The tile address pattern, read once from the tile set's TileJSON. */
  private resolveTemplate(): Promise<string | null> {
    if (this.template) return Promise.resolve(this.template);
    this.templateRequest ??= this.fetchImpl(this.tileJsonUrl)
      .then((r) => r.json() as Promise<{ tiles?: string[] }>)
      .then((json) => {
        this.template = json.tiles?.[0] ?? null;
        return this.template;
      })
      .catch(() => null)
      .finally(() => {
        this.templateRequest = null;
      });
    return this.templateRequest;
  }
}
