declare module 'geojson-vt' {
  export interface GeoJSONVTOptions {
    maxZoom?: number;
    indexMaxZoom?: number;
    indexMaxPoints?: number;
    tolerance?: number;
    extent?: number;
    buffer?: number;
    lineMetrics?: boolean;
    debug?: number;
    promoteId?: string;
    generateId?: boolean;
  }

  export interface TileFeature {
    geometry: number[][][] | number[][];
    type: 1 | 2 | 3;
    tags: Record<string, string | number | boolean | null>;
    id?: string | number;
  }

  export interface TileResult {
    features: TileFeature[];
    numPoints: number;
    numSimplified: number;
    numFeatures: number;
    source: unknown;
    x: number;
    y: number;
    z: number;
    transformed: boolean;
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
  }

  export interface GeoJSONVTIndex {
    getTile(z: number, x: number, y: number): TileResult | null;
  }

  export default class GeoJSONVT {
    constructor(data: GeoJSON.GeoJSON, options?: GeoJSONVTOptions);
    getTile(z: number, x: number, y: number): TileResult | null;
  }
}

declare module 'vt-pbf' {
  import type { TileResult } from 'geojson-vt';
  export function fromGeojsonVt(
    layers: Record<string, TileResult>,
    options?: { version?: number; extent?: number },
  ): Uint8Array;
}
