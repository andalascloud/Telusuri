-- Skrip Optimasi PostGIS untuk Vector Tiles (ST_AsMVT) dan Pencarian Cepat
CREATE EXTENSION IF NOT EXISTS postgis;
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

-- Indeks Spasial GIST pada EPSG:4326 dan proyeksi Web Mercator (3857) untuk ST_AsMVT
CREATE INDEX IF NOT EXISTS idx_spatial_features_geom_4326
  ON spatial_features USING GIST (geom);

CREATE INDEX IF NOT EXISTS idx_spatial_features_geom_3857
  ON spatial_features USING GIST (ST_Transform(geom, 3857));

-- Indeks Filter Layer & Kategori
CREATE INDEX IF NOT EXISTS idx_spatial_features_layer_cat
  ON spatial_features (layer, category);

CREATE INDEX IF NOT EXISTS idx_spatial_features_province
  ON spatial_features (LOWER(province));

-- Indeks Trigram GIN untuk pencarian lokasi cepat (ILIKE '%kata%')
CREATE INDEX IF NOT EXISTS idx_spatial_features_name_trgm
  ON spatial_features USING GIN (LOWER(name) gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_spatial_features_city_trgm
  ON spatial_features USING GIN (LOWER(city) gin_trgm_ops);

-- Klasterisasi fisik tabel berdasarkan indeks spasial untuk mempercepat pembacaan tile
CLUSTER spatial_features USING idx_spatial_features_geom_4326;
VACUUM ANALYZE spatial_features;
