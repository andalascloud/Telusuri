#!/usr/bin/env bash
set -euo pipefail

PBF_FILE="${1:-data/indonesia.osm.pbf}"
PG_HOST="${POSTGRES_HOST:-localhost}"
PG_PORT="${POSTGRES_PORT:-5432}"
PG_DB="${POSTGRES_DB:-indonesia_gis}"
PG_USER="${POSTGRES_USER:-gis_admin}"

if [ ! -f "$PBF_FILE" ]; then
  echo "Berkas PBF tidak ditemukan: $PBF_FILE"
  echo "Unduh dari Geofabrik: https://download.geofabrik.de/asia/indonesia-latest.osm.pbf"
  exit 1
fi

echo "==> [1/3] Menyiapkan ekstensi & skema PostGIS..."
PGPASSWORD="${POSTGRES_PASSWORD:-}" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -f scripts/postgis-optimize.sql

echo "==> [2/3] Mengimpor $PBF_FILE dengan osm2pgsql Flex output..."
PGPASSWORD="${POSTGRES_PASSWORD:-}" osm2pgsql \
  --create \
  --slim \
  --output=flex \
  --style=scripts/indonesia-flex.lua \
  --cache=4096 \
  --number-processes="$(nproc 2>/dev/null || echo 4)" \
  --flat-nodes=/tmp/osm2pgsql-indonesia.nodes \
  --host="$PG_HOST" \
  --port="$PG_PORT" \
  --database="$PG_DB" \
  --username="$PG_USER" \
  "$PBF_FILE"

echo "==> [3/3] Menjalankan indeksasi ulang GIST, GIN, dan CLUSTER..."
PGPASSWORD="${POSTGRES_PASSWORD:-}" psql -h "$PG_HOST" -p "$PG_PORT" -U "$PG_USER" -d "$PG_DB" -f scripts/postgis-optimize.sql

echo "Impor dan optimasi PostGIS selesai."
