import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import geojsonvt, { type GeoJSONVTIndex, type TileResult } from 'geojson-vt';
import { Pool } from 'pg';
import vtpbf from 'vt-pbf';
import type {
  SpatialCategory,
  SpatialFeatureRecord,
  SpatialLayerType,
} from '../../shared/types.ts';
import { CATEGORY_LABELS_ID } from '../../shared/types.ts';
import { INDONESIA_SEED_FEATURES } from '../data/indonesiaSeed.ts';
import { NotFoundError, ValidationError, logger } from '../logger.ts';
import { cacheService } from './cacheService.ts';

export interface SearchQueryOptions {
  q?: string;
  category?: SpatialCategory | 'all';
  province?: string;
  layer?: SpatialLayerType | 'all';
  bbox?: [number, number, number, number]; // [minLng, minLat, maxLng, maxLat]
  limit?: number;
  offset?: number;
}

export interface CreateFeatureInput {
  name: string;
  category: SpatialCategory;
  subcategory?: string;
  layer?: SpatialLayerType;
  geometryType: 'Point' | 'LineString' | 'Polygon';
  coordinates: number[] | number[][] | number[][][];
  heightMeters?: number;
  levels?: number;
  province: string;
  city: string;
  address?: string;
  description?: string;
  tags?: Record<string, string | number | boolean>;
}

const LAYER_KEYS: SpatialLayerType[] = [
  'buildings_3d',
  'poi',
  'roads',
  'green_spaces',
  'boundaries',
  'water',
];

function computeCentroid(
  geometryType: 'Point' | 'LineString' | 'Polygon',
  coordinates: number[] | number[][] | number[][][],
): [number, number] {
  if (geometryType === 'Point') {
    const pt = coordinates as number[];
    return [Number(pt[0] ?? 106.827), Number(pt[1] ?? -6.175)];
  }
  if (geometryType === 'LineString') {
    const pts = coordinates as number[][];
    if (pts.length === 0) return [106.827, -6.175];
    const mid = pts[Math.floor(pts.length / 2)];
    return [Number(mid[0] ?? 106.827), Number(mid[1] ?? -6.175)];
  }
  const rings = coordinates as number[][][];
  const outer = rings[0] ?? [];
  if (outer.length === 0) return [106.827, -6.175];
  let sumX = 0;
  let sumY = 0;
  for (const [x, y] of outer) {
    sumX += x;
    sumY += y;
  }
  return [sumX / outer.length, sumY / outer.length];
}

function defaultLayerFor(
  geometryType: 'Point' | 'LineString' | 'Polygon',
  category: SpatialCategory,
): SpatialLayerType {
  if (geometryType === 'LineString') return 'roads';
  if (geometryType === 'Polygon') {
    if (category === 'ruang_hijau') return 'green_spaces';
    return 'buildings_3d';
  }
  return 'poi';
}

class SpatialService {
  private pool: Pool | null = null;
  private postgisAvailable = false;
  private features: SpatialFeatureRecord[] = structuredClone(INDONESIA_SEED_FEATURES);
  private vtIndexes: Partial<Record<SpatialLayerType, GeoJSONVTIndex>> = {};
  private coastlineOverviewIndex: GeoJSONVTIndex | null = null;
  private coastlinePrecisionIndex: GeoJSONVTIndex | null = null;

  constructor() {
    const pgHost = process.env['POSTGRES_HOST']?.trim();
    if (pgHost) {
      this.pool = new Pool({
        host: pgHost,
        port: Number(process.env['POSTGRES_PORT'] || 5432),
        database: process.env['POSTGRES_DB'] || 'indonesia_gis',
        user: process.env['POSTGRES_USER'] || 'gis_admin',
        password: process.env['POSTGRES_PASSWORD'] || '',
        max: 20,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2500,
      });
      this.postgisAvailable = true;
    }
    this.initCoastlineIndexes();
    this.rebuildVectorIndexes();
  }

  public getStorageMode(): 'postgis' | 'local_spatial_fallback' {
    return this.pool && this.postgisAvailable ? 'postgis' : 'local_spatial_fallback';
  }

  private initCoastlineIndexes(): void {
    try {
      const gzPath = path.resolve(process.cwd(), 'server/data/indonesia-coastline.geojson.gz');
      if (!fs.existsSync(gzPath)) {
        logger.warn('Berkas garis pantai Nusantara belum ditemukan di server/data.', { gzPath });
        return;
      }
      const rawJson = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
      const coastlineFc = JSON.parse(rawJson) as GeoJSON.FeatureCollection;

      // Overview index (z <= 11) keeps archipelago pan/zoom tiles compact
      this.coastlineOverviewIndex = new geojsonvt(coastlineFc, {
        maxZoom: 11,
        indexMaxZoom: 5,
        tolerance: 1.5,
        extent: 4096,
        buffer: 64,
      });

      // Zero-loss precision index (z 12..22) preserves full 6-decimal shoreline coordinates down to Zoom 22
      this.coastlinePrecisionIndex = new geojsonvt(coastlineFc, {
        maxZoom: 22,
        indexMaxZoom: 6,
        tolerance: 0,
        extent: 4096,
        buffer: 64,
      });
    } catch (err) {
      logger.warn('Gagal mengindeks garis pantai kepulauan Indonesia.', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private rebuildVectorIndexes(): void {
    const nextIndexes: Partial<Record<SpatialLayerType, GeoJSONVTIndex>> = {};
    for (const layer of LAYER_KEYS) {
      const layerFeatures = this.features.filter((f) => f.layer === layer);
      const fc: GeoJSON.FeatureCollection = {
        type: 'FeatureCollection',
        features: layerFeatures.map((f) => ({
          type: 'Feature',
          id: f.id,
          geometry: f.geometry as GeoJSON.Geometry,
          properties: {
            id: f.id,
            osmId: f.osmId,
            name: f.name,
            category: f.category,
            subcategory: f.subcategory,
            layer: f.layer,
            height: f.heightMeters,
            levels: f.levels,
            province: f.province,
            city: f.city,
          },
        })),
      };
      nextIndexes[layer] = new geojsonvt(fc, {
        maxZoom: 22,
        indexMaxZoom: 6,
        tolerance: 0,
        extent: 4096,
        buffer: 64,
        promoteId: 'id',
      });
    }
    this.vtIndexes = nextIndexes;
  }

  public async getVectorTile(
    z: number,
    x: number,
    y: number,
    categoryFilter?: string,
  ): Promise<{ buffer: Buffer; cacheHit: boolean }> {
    if (!Number.isInteger(z) || z < 0 || z > 22 || !Number.isInteger(x) || !Number.isInteger(y)) {
      throw new ValidationError('Koordinat tile z/x/y tidak valid (mendukung zoom 0–22).');
    }
    const maxTile = Math.pow(2, z);
    if (x < 0 || y < 0 || x >= maxTile || y >= maxTile) {
      throw new ValidationError('Koordinat tile di luar batas proyeksi Web Mercator.');
    }

    const catKey = categoryFilter && categoryFilter !== 'all' ? categoryFilter : 'all';
    const cacheKey = `tile:${z}:${x}:${y}:${catKey}`;
    const cached = await cacheService.getBuffer(cacheKey);
    if (cached) {
      return { buffer: cached, cacheHit: true };
    }

    let tileBuffer: Buffer | null = null;

    if (this.pool && this.postgisAvailable) {
      try {
        const sql = `
          WITH bounds AS (SELECT ST_TileEnvelope($1, $2, $3) AS geom),
          mvt_land AS (
            SELECT
              id, name,
              ST_AsMVTGeom(
                CASE
                  WHEN $1 <= 8 THEN ST_SimplifyPreserveTopology(ST_Transform(geom, 3857), 450)
                  WHEN $1 <= 13 THEN ST_SimplifyPreserveTopology(ST_Transform(geom, 3857), 15)
                  ELSE ST_Transform(geom, 3857)
                END,
                bounds.geom, 4096, 64, true
              ) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'land_polygons'
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          ),
          mvt_coastlines AS (
            SELECT
              id, name,
              ST_AsMVTGeom(
                CASE
                  WHEN $1 <= 8 THEN ST_SimplifyPreserveTopology(ST_Transform(geom, 3857), 450)
                  WHEN $1 <= 13 THEN ST_SimplifyPreserveTopology(ST_Transform(geom, 3857), 15)
                  ELSE ST_Transform(geom, 3857)
                END,
                bounds.geom, 4096, 64, true
              ) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'coastlines'
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          ),
          mvt_buildings AS (
            SELECT
              id, osm_id AS "osmId", name, category, subcategory, height_meters AS height, levels, province, city,
              ST_AsMVTGeom(ST_Transform(geom, 3857), bounds.geom, 4096, 64, true) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'buildings_3d'
              AND ($4 = 'all' OR category = $4)
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          ),
          mvt_poi AS (
            SELECT
              id, osm_id AS "osmId", name, category, subcategory, height_meters AS height, province, city,
              ST_AsMVTGeom(ST_Transform(geom, 3857), bounds.geom, 4096, 64, true) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'poi'
              AND ($4 = 'all' OR category = $4)
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          ),
          mvt_roads AS (
            SELECT
              id, osm_id AS "osmId", name, category, subcategory,
              ST_AsMVTGeom(ST_Transform(geom, 3857), bounds.geom, 4096, 64, true) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'roads'
              AND ($4 = 'all' OR category = $4)
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          ),
          mvt_green AS (
            SELECT
              id, osm_id AS "osmId", name, category, subcategory,
              ST_AsMVTGeom(ST_Transform(geom, 3857), bounds.geom, 4096, 64, true) AS geom
            FROM spatial_features, bounds
            WHERE layer = 'green_spaces'
              AND ($4 = 'all' OR category = $4)
              AND ST_Intersects(ST_Transform(geom, 3857), bounds.geom)
          )
          SELECT
            COALESCE((SELECT ST_AsMVT(mvt_land.*, 'land_polygons', 4096, 'geom') FROM mvt_land), ''::bytea) ||
            COALESCE((SELECT ST_AsMVT(mvt_coastlines.*, 'coastlines', 4096, 'geom') FROM mvt_coastlines), ''::bytea) ||
            COALESCE((SELECT ST_AsMVT(mvt_buildings.*, 'buildings_3d', 4096, 'geom') FROM mvt_buildings), ''::bytea) ||
            COALESCE((SELECT ST_AsMVT(mvt_poi.*, 'poi', 4096, 'geom') FROM mvt_poi), ''::bytea) ||
            COALESCE((SELECT ST_AsMVT(mvt_roads.*, 'roads', 4096, 'geom') FROM mvt_roads), ''::bytea) ||
            COALESCE((SELECT ST_AsMVT(mvt_green.*, 'green_spaces', 4096, 'geom') FROM mvt_green), ''::bytea) AS mvt
        `;
        const result = await this.pool.query<{ mvt: Buffer }>(sql, [z, x, y, catKey]);
        if (result.rows[0]?.mvt) {
          tileBuffer = result.rows[0].mvt;
        }
      } catch (err) {
        logger.warn('Query PostGIS MVT gagal, beralih ke generator vector tile lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
        this.postgisAvailable = false;
      }
    }

    if (!tileBuffer) {
      const layerMap: Record<string, TileResult> = {};

      // Always render Indonesia archipelago coastline & land polygons unfiltered up to Zoom 22
      const coastIdx = z <= 11 ? this.coastlineOverviewIndex : this.coastlinePrecisionIndex;
      if (coastIdx) {
        const coastTile = coastIdx.getTile(z, x, y);
        if (coastTile && coastTile.features.length > 0) {
          layerMap['land_polygons'] = coastTile;
        }
      }

      for (const layer of LAYER_KEYS) {
        const index = this.vtIndexes[layer];
        if (!index) continue;
        const tile = index.getTile(z, x, y);
        if (tile && tile.features.length > 0) {
          if (catKey !== 'all') {
            const filteredFeatures = tile.features.filter(
              (ft) => ft.tags['category'] === catKey,
            );
            if (filteredFeatures.length > 0) {
              layerMap[layer] = { ...tile, features: filteredFeatures };
            }
          } else {
            layerMap[layer] = tile;
          }
        }
      }
      const pbf = vtpbf.fromGeojsonVt(layerMap, { version: 2, extent: 4096 });
      tileBuffer = Buffer.from(pbf);
    }

    await cacheService.setBuffer(cacheKey, tileBuffer, 300);
    return { buffer: tileBuffer, cacheHit: false };
  }

  public async searchLocations(options: SearchQueryOptions): Promise<{
    items: SpatialFeatureRecord[];
    total: number;
    cacheHit: boolean;
  }> {
    const q = (options.q || '').trim().toLowerCase();
    const category = options.category && options.category !== 'all' ? options.category : 'all';
    const province = (options.province || '').trim().toLowerCase();
    const layer = options.layer && options.layer !== 'all' ? options.layer : 'all';
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 250);
    const offset = Math.max(options.offset ?? 0, 0);
    const bboxKey = options.bbox ? options.bbox.map((n) => n.toFixed(3)).join(',') : 'none';

    const cacheKey = `search:${q}:${category}:${province}:${layer}:${bboxKey}:${limit}:${offset}`;
    const cached = await cacheService.getJson<{ items: SpatialFeatureRecord[]; total: number }>(
      cacheKey,
    );
    if (cached) {
      return { ...cached, cacheHit: true };
    }

    if (this.pool && this.postgisAvailable) {
      try {
        const conditions: string[] = ['1=1'];
        const params: unknown[] = [];
        let idx = 1;

        if (q) {
          conditions.push(
            `(LOWER(name) LIKE $${idx} OR LOWER(city) LIKE $${idx} OR LOWER(province) LIKE $${idx} OR LOWER(address) LIKE $${idx})`,
          );
          params.push(`%${q}%`);
          idx += 1;
        }
        if (category !== 'all') {
          conditions.push(`category = $${idx}`);
          params.push(category);
          idx += 1;
        }
        if (province) {
          conditions.push(`LOWER(province) = $${idx}`);
          params.push(province);
          idx += 1;
        }
        if (layer !== 'all') {
          conditions.push(`layer = $${idx}`);
          params.push(layer);
          idx += 1;
        }
        if (options.bbox) {
          const [minLng, minLat, maxLng, maxLat] = options.bbox;
          conditions.push(
            `ST_Intersects(geom, ST_MakeEnvelope($${idx}, $${idx + 1}, $${idx + 2}, $${idx + 3}, 4326))`,
          );
          params.push(minLng, minLat, maxLng, maxLat);
          idx += 4;
        }

        const whereClause = conditions.join(' AND ');
        const countSql = `SELECT COUNT(*)::int AS total FROM spatial_features WHERE ${whereClause}`;
        const dataSql = `
          SELECT
            id, osm_id AS "osmId", name, category, subcategory, layer,
            geometry_type AS "geometryType", ST_AsGeoJSON(geom)::json AS geometry,
            ARRAY[ST_X(ST_Centroid(geom)), ST_Y(ST_Centroid(geom))] AS centroid,
            height_meters AS "heightMeters", levels, province, city, address,
            description, tags, updated_by AS "updatedBy", updated_at AS "updatedAt"
          FROM spatial_features
          WHERE ${whereClause}
          ORDER BY height_meters DESC, name ASC
          LIMIT $${idx} OFFSET $${idx + 1}
        `;
        const countRes = await this.pool.query<{ total: number }>(countSql, params);
        const dataRes = await this.pool.query<SpatialFeatureRecord>(dataSql, [
          ...params,
          limit,
          offset,
        ]);
        const payload = {
          items: dataRes.rows,
          total: countRes.rows[0]?.total ?? 0,
        };
        await cacheService.setJson(cacheKey, payload, 120);
        return { ...payload, cacheHit: false };
      } catch (err) {
        logger.warn('Query PostGIS search gagal, beralih ke indeks spasial lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
        this.postgisAvailable = false;
      }
    }

    let matched = this.features;
    if (q) {
      matched = matched.filter(
        (f) =>
          f.name.toLowerCase().includes(q) ||
          f.city.toLowerCase().includes(q) ||
          f.province.toLowerCase().includes(q) ||
          f.address.toLowerCase().includes(q) ||
          f.subcategory.toLowerCase().includes(q),
      );
    }
    if (category !== 'all') {
      matched = matched.filter((f) => f.category === category);
    }
    if (province) {
      matched = matched.filter((f) => f.province.toLowerCase() === province);
    }
    if (layer !== 'all') {
      matched = matched.filter((f) => f.layer === layer);
    }
    if (options.bbox) {
      const [minLng, minLat, maxLng, maxLat] = options.bbox;
      matched = matched.filter((f) => {
        const [lng, lat] = f.centroid;
        return lng >= minLng && lng <= maxLng && lat >= minLat && lat <= maxLat;
      });
    }

    const total = matched.length;
    const items = matched.slice(offset, offset + limit);
    const payload = { items, total };
    await cacheService.setJson(cacheKey, payload, 120);
    return { ...payload, cacheHit: false };
  }

  public async getFeatureById(id: string): Promise<SpatialFeatureRecord> {
    const found = this.features.find((f) => f.id === id);
    if (!found) {
      throw new NotFoundError('Fitur spasial dengan ID tersebut tidak ditemukan.');
    }
    return found;
  }

  public async createFeature(
    input: CreateFeatureInput,
    actorEmail: string,
  ): Promise<SpatialFeatureRecord> {
    const now = new Date().toISOString();
    const id = `custom-${crypto.randomBytes(6).toString('hex')}`;
    const layer = input.layer || defaultLayerFor(input.geometryType, input.category);
    const centroid = computeCentroid(input.geometryType, input.coordinates);

    const record: SpatialFeatureRecord = {
      id,
      osmId: `custom/${id}`,
      name: input.name.trim(),
      category: input.category,
      subcategory: (input.subcategory || 'umum').trim(),
      layer,
      geometryType: input.geometryType,
      geometry: {
        type: input.geometryType,
        coordinates: input.coordinates,
      },
      centroid,
      heightMeters: Math.max(0, Number(input.heightMeters ?? (input.geometryType === 'Polygon' ? 24 : 10))),
      levels: Math.max(0, Number(input.levels ?? 1)),
      province: input.province.trim(),
      city: input.city.trim(),
      address: (input.address || '').trim(),
      description: (input.description || '').trim(),
      tags: input.tags || {},
      updatedBy: actorEmail,
      updatedAt: now,
    };

    if (this.pool && this.postgisAvailable) {
      try {
        await this.pool.query(
          `INSERT INTO spatial_features
            (id, osm_id, name, category, subcategory, layer, geometry_type, geom, height_meters, levels, province, city, address, description, tags, updated_by, updated_at)
           VALUES
            ($1, $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_GeomFromGeoJSON($8), 4326), $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17)`,
          [
            record.id,
            record.osmId,
            record.name,
            record.category,
            record.subcategory,
            record.layer,
            record.geometryType,
            JSON.stringify(record.geometry),
            record.heightMeters,
            record.levels,
            record.province,
            record.city,
            record.address,
            record.description,
            JSON.stringify(record.tags),
            record.updatedBy,
            record.updatedAt,
          ],
        );
      } catch (err) {
        logger.warn('Gagal menyimpan ke PostGIS, menyimpan di store lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    this.features.unshift(record);
    this.rebuildVectorIndexes();
    await cacheService.invalidatePrefix('tile:');
    await cacheService.invalidatePrefix('search:');
    return record;
  }

  public async updateFeature(
    id: string,
    patch: Partial<CreateFeatureInput>,
    actorEmail: string,
  ): Promise<SpatialFeatureRecord> {
    const idx = this.features.findIndex((f) => f.id === id);
    if (idx === -1) {
      throw new NotFoundError('Fitur spasial yang akan diperbarui tidak ditemukan.');
    }

    const current = this.features[idx];
    const nextGeomType = patch.geometryType ?? current.geometryType;
    const nextCoords = patch.coordinates ?? current.geometry.coordinates;
    const updated: SpatialFeatureRecord = {
      ...current,
      name: patch.name !== undefined ? patch.name.trim() : current.name,
      category: patch.category ?? current.category,
      subcategory: patch.subcategory !== undefined ? patch.subcategory.trim() : current.subcategory,
      layer: patch.layer ?? current.layer,
      geometryType: nextGeomType,
      geometry: { type: nextGeomType, coordinates: nextCoords },
      centroid: computeCentroid(nextGeomType, nextCoords),
      heightMeters: patch.heightMeters !== undefined ? Math.max(0, Number(patch.heightMeters)) : current.heightMeters,
      levels: patch.levels !== undefined ? Math.max(0, Number(patch.levels)) : current.levels,
      province: patch.province !== undefined ? patch.province.trim() : current.province,
      city: patch.city !== undefined ? patch.city.trim() : current.city,
      address: patch.address !== undefined ? patch.address.trim() : current.address,
      description: patch.description !== undefined ? patch.description.trim() : current.description,
      tags: patch.tags ?? current.tags,
      updatedBy: actorEmail,
      updatedAt: new Date().toISOString(),
    };

    if (this.pool && this.postgisAvailable) {
      try {
        await this.pool.query(
          `UPDATE spatial_features
           SET name = $2, category = $3, subcategory = $4, layer = $5,
               geometry_type = $6, geom = ST_SetSRID(ST_GeomFromGeoJSON($7), 4326),
               height_meters = $8, levels = $9, province = $10, city = $11,
               address = $12, description = $13, tags = $14::jsonb, updated_by = $15, updated_at = $16
           WHERE id = $1`,
          [
            id,
            updated.name,
            updated.category,
            updated.subcategory,
            updated.layer,
            updated.geometryType,
            JSON.stringify(updated.geometry),
            updated.heightMeters,
            updated.levels,
            updated.province,
            updated.city,
            updated.address,
            updated.description,
            JSON.stringify(updated.tags),
            updated.updatedBy,
            updated.updatedAt,
          ],
        );
      } catch (err) {
        logger.warn('Gagal memperbarui PostGIS, memperbarui store lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    this.features[idx] = updated;
    this.rebuildVectorIndexes();
    await cacheService.invalidatePrefix('tile:');
    await cacheService.invalidatePrefix('search:');
    return updated;
  }

  public async deleteFeature(id: string): Promise<SpatialFeatureRecord> {
    const idx = this.features.findIndex((f) => f.id === id);
    if (idx === -1) {
      throw new NotFoundError('Fitur spasial yang akan dihapus tidak ditemukan.');
    }
    const [removed] = this.features.splice(idx, 1);

    if (this.pool && this.postgisAvailable) {
      try {
        await this.pool.query('DELETE FROM spatial_features WHERE id = $1', [id]);
      } catch (err) {
        logger.warn('Gagal menghapus di PostGIS, menghapus dari store lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    this.rebuildVectorIndexes();
    await cacheService.invalidatePrefix('tile:');
    await cacheService.invalidatePrefix('search:');
    return removed;
  }

  public getCategorySummary(): Array<{
    category: SpatialCategory;
    label: string;
    count: number;
  }> {
    const counts = new Map<SpatialCategory, number>();
    for (const key of Object.keys(CATEGORY_LABELS_ID) as SpatialCategory[]) {
      counts.set(key, 0);
    }
    for (const f of this.features) {
      counts.set(f.category, (counts.get(f.category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).map(([category, count]) => ({
      category,
      label: CATEGORY_LABELS_ID[category],
      count,
    }));
  }

  public getProvinces(): string[] {
    return Array.from(new Set(this.features.map((f) => f.province))).sort();
  }

  public getTotalCount(): number {
    return this.features.length;
  }

  public buildGeoJsonExport(features: SpatialFeatureRecord[]): GeoJSON.FeatureCollection {
    return {
      type: 'FeatureCollection',
      features: features.map((f) => ({
        type: 'Feature',
        id: f.id,
        geometry: f.geometry as GeoJSON.Geometry,
        properties: {
          id: f.id,
          osmId: f.osmId,
          name: f.name,
          category: f.category,
          subcategory: f.subcategory,
          layer: f.layer,
          heightMeters: f.heightMeters,
          levels: f.levels,
          province: f.province,
          city: f.city,
          address: f.address,
          description: f.description,
          updatedBy: f.updatedBy,
          updatedAt: f.updatedAt,
        },
      })),
    };
  }

  public resetForTest(): void {
    this.features = structuredClone(INDONESIA_SEED_FEATURES);
    this.rebuildVectorIndexes();
  }
}

const globalSpatial = globalThis as typeof globalThis & {
  __nusantaraSpatialService?: SpatialService;
};

export const spatialService = (globalSpatial.__nusantaraSpatialService ??= new SpatialService());
