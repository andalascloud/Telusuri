-- Skrip Optimasi PostGIS & pgRouting untuk Vector Tiles (ST_AsMVT), Pencarian Cepat, dan Perutean Lokal
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgrouting;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS spatial_features (
  id TEXT PRIMARY KEY,
  osm_id TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  subcategory TEXT NOT NULL DEFAULT 'umum',
  layer TEXT NOT NULL,
  geometry_type TEXT NOT NULL,
  geom GEOMETRY(Geometry, 4326) NOT NULL,
  height_meters REAL NOT NULL DEFAULT 0,
  levels INTEGER NOT NULL DEFAULT 1,
  province TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  tags JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_by TEXT NOT NULL DEFAULT 'system',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tabel Graf Jaringan Jalan untuk pgRouting (pgr_dijkstra)
CREATE TABLE IF NOT EXISTS road_edges (
  id BIGSERIAL PRIMARY KEY,
  osm_id TEXT NOT NULL DEFAULT '',
  source BIGINT,
  target BIGINT,
  name TEXT NOT NULL DEFAULT 'Jalan Tanpa Nama',
  highway TEXT NOT NULL DEFAULT 'residential',
  is_toll BOOLEAN NOT NULL DEFAULT FALSE,
  allow_car BOOLEAN NOT NULL DEFAULT TRUE,
  allow_motorcycle BOOLEAN NOT NULL DEFAULT TRUE,
  allow_walking BOOLEAN NOT NULL DEFAULT TRUE,
  length_meters DOUBLE PRECISION NOT NULL DEFAULT 0,
  cost_car DOUBLE PRECISION NOT NULL DEFAULT 1,
  reverse_cost_car DOUBLE PRECISION NOT NULL DEFAULT 1,
  cost_motorcycle DOUBLE PRECISION NOT NULL DEFAULT 1,
  reverse_cost_motorcycle DOUBLE PRECISION NOT NULL DEFAULT 1,
  cost_walking DOUBLE PRECISION NOT NULL DEFAULT 1,
  reverse_cost_walking DOUBLE PRECISION NOT NULL DEFAULT 1,
  geom GEOMETRY(LineString, 4326) NOT NULL
);

CREATE TABLE IF NOT EXISTS road_edges_vertices_pgr (
  id BIGSERIAL PRIMARY KEY,
  cnt INTEGER,
  chk INTEGER,
  ein INTEGER,
  eout INTEGER,
  the_geom GEOMETRY(Point, 4326)
);

-- Indeks Spasial GIST pada EPSG:4326 dan proyeksi Web Mercator (3857) untuk ST_AsMVT
CREATE INDEX IF NOT EXISTS idx_spatial_features_geom_4326
  ON spatial_features USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_spatial_features_geom_3857
  ON spatial_features USING GIST (ST_Transform(geom, 3857));

CREATE INDEX IF NOT EXISTS idx_road_edges_geom_4326
  ON road_edges USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_road_vertices_geom_4326
  ON road_edges_vertices_pgr USING GIST (the_geom);

-- Indeks Filter Layer & Kategori
CREATE INDEX IF NOT EXISTS idx_spatial_features_layer_cat
  ON spatial_features (layer, category);

CREATE INDEX IF NOT EXISTS idx_spatial_features_coastline_3857
  ON spatial_features USING GIST (ST_Transform(geom, 3857))
  WHERE layer IN ('coastlines', 'land_polygons');

CREATE INDEX IF NOT EXISTS idx_spatial_features_province
  ON spatial_features (LOWER(province));

-- Indeks Trigram GIN untuk pencarian lokasi cepat (ILIKE '%kata%')
CREATE INDEX IF NOT EXISTS idx_spatial_features_name_trgm
  ON spatial_features USING GIN (LOWER(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_spatial_features_city_trgm
  ON spatial_features USING GIN (LOWER(city) gin_trgm_ops);

-- Hitung bobot biaya per moda dan bangun topologi pgRouting apabila road_edges terisi
UPDATE road_edges
SET
  length_meters = ST_Length(geom::geography),
  cost_car = CASE WHEN allow_car THEN GREATEST(ST_Length(geom::geography) / 13.89, 1) ELSE -1 END,
  reverse_cost_car = CASE WHEN allow_car THEN GREATEST(ST_Length(geom::geography) / 13.89, 1) ELSE -1 END,
  cost_motorcycle = CASE WHEN allow_motorcycle AND NOT is_toll THEN GREATEST(ST_Length(geom::geography) / 11.11, 1) ELSE -1 END,
  reverse_cost_motorcycle = CASE WHEN allow_motorcycle AND NOT is_toll THEN GREATEST(ST_Length(geom::geography) / 11.11, 1) ELSE -1 END,
  cost_walking = CASE WHEN allow_walking AND NOT is_toll THEN GREATEST(ST_Length(geom::geography) / 1.39, 1) ELSE -1 END,
  reverse_cost_walking = CASE WHEN allow_walking AND NOT is_toll THEN GREATEST(ST_Length(geom::geography) / 1.39, 1) ELSE -1 END
WHERE length_meters = 0;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM road_edges WHERE source IS NULL LIMIT 1) THEN
    PERFORM pgr_createTopology('road_edges', 0.00005, 'geom', 'id');
  END IF;
END $$;

-- Klasterisasi fisik tabel berdasarkan indeks spasial untuk mempercepat pembacaan tile
CLUSTER spatial_features USING idx_spatial_features_geom_4326;
VACUUM ANALYZE spatial_features;
VACUUM ANALYZE road_edges;
