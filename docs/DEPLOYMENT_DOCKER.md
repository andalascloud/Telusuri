# Panduan Instalasi & Deployment Docker — Nusantara Atlas 3D

Dokumen ini menjelaskan langkah lengkap menyiapkan **PostGIS (`indonesia.osm.pbf`)**, **Redis Cache**, **Google OAuth2**, serta menjalankan seluruh layanan menggunakan **Docker Compose**.

## 1. Prasyarat Sistem
- Docker Engine 24+ & Docker Compose v2
- Minimal 8 GB RAM (disarankan 16 GB saat mengimpor penuh `indonesia-latest.osm.pbf`)
- Kredensial OAuth 2.0 dari Google Cloud Console

## 2. Pengaturan Environment Variables
Salin `.env.example` menjadi `.env`:

```bash
cp .env.example .env
```

Isi variabel wajib berikut pada `.env`:
- `APP_URL`: URL publik aplikasi (contoh: `https://peta.domainanda.id` atau `http://localhost:3000`)
- `GOOGLE_CLIENT_ID` & `GOOGLE_CLIENT_SECRET`: Kredensial OAuth2 Google
- `ADMIN_EMAILS`: Daftar email yang otomatis diberikan peran `admin` (pisahkan koma)
- `POSTGRES_PASSWORD`: Kata sandi kuat untuk PostGIS

Pastikan Callback URI berikut didaftarkan di Google Cloud Console:
- `<APP_URL>/auth/callback`

## 3. Menjalankan Stack Docker (App + PostGIS + Redis)
```bash
docker compose up -d --build
```

Verifikasi status seluruh kontainer:
```bash
docker compose ps
curl http://localhost:3000/api/health
```

## 4. Impor Data `indonesia.osm.pbf` ke PostGIS dengan `osm2pgsql`
Unduh berkas OpenStreetMap Indonesia dari Geofabrik:
```bash
mkdir -p data
curl -L -o data/indonesia.osm.pbf https://download.geofabrik.de/asia/indonesia-latest.osm.pbf
```

Jalankan skrip optimasi impor (menggunakan `scripts/indonesia-flex.lua` dan `scripts/postgis-optimize.sql`):
```bash
chmod +x scripts/osm2pgsql-indonesia.sh
POSTGRES_HOST=localhost POSTGRES_PASSWORD=<password_anda> ./scripts/osm2pgsql-indonesia.sh data/indonesia.osm.pbf
```

Skrip di atas akan:
1. Mengaktifkan ekstensi `postgis` dan `pg_trgm`.
2. Mengimpor node POI, bangunan 3D (`building:levels` / `height`), jaringan jalan, dan ruang hijau ke tabel `spatial_features`.
3. Membangun indeks `GIST` (EPSG:4326 & EPSG:3857) untuk query `ST_AsMVT` super cepat serta indeks `GIN` trigram untuk pencarian nama lokasi.
4. Melakukan `CLUSTER` spasial dan `VACUUM ANALYZE`.

## 5. Pengujian Sebelum Produksi
Pastikan seluruh uji unit, integrasi, type-check, dan build lolos sebelum deployment:
```bash
npm run lint
npm test
npm run build
```

## 6. Dokumentasi API & Monitoring
- **Swagger UI**: `http://localhost:3000/api/docs`
- **Log Aplikasi (Winston)**: `docker compose logs -f app`
- **Monitoring Cache Redis**: Pantau melalui **Panel Admin > Cache Redis & Performa** atau endpoint `GET /api/admin/cache/stats`.
