# Panduan Manajemen Cabang Git (Git Flow)

Proyek **Nusantara Atlas 3D** menerapkan alur kerja **Git Flow** agar pengembangan fitur, integrasi, rilis produksi, dan perbaikan darurat berjalan rapi dan terukur.

## 1. Struktur Cabang Utama
- `main`: Selalu berisi kode stabil yang siap atau sedang berjalan di produksi. Setiap *merge* ke `main` wajib ditandai dengan tag versi SemVer (misalnya `v1.0.0`) dan lulus seluruh test.
- `develop`: Cabang integrasi utama untuk fitur yang telah selesai dikembangkan sebelum masuk tahap rilis.

## 2. Cabang Pendukung
- `feature/<nama-fitur>` (dibuat dari `develop`, digabung kembali ke `develop`)
  - Contoh: `feature/postgis-mvt-tiles`, `feature/shapefile-export`, `feature/oauth2-rbac`
- `release/<versi>` (dibuat dari `develop`, digabung ke `main` dan `develop`)
  - Contoh: `release/1.0.0` — hanya berisi perbaikan bug minor, pembaruan versi, dan dokumentasi rilis.
- `hotfix/<isu>` (dibuat dari `main`, digabung ke `main` dan `develop`)
  - Contoh: `hotfix/redis-timeout-guard`

## 3. Contoh Alur Kerja Harian
```bash
# 1. Mulai fitur baru dari develop
git checkout develop
git pull origin develop
git checkout -b feature/filter-kategori-3d

# 2. Commit secara atomik menggunakan Conventional Commits
git add .
git commit -m "feat(map): tambah filter kategori dan skala ekstrusi 3D"

# 3. Pastikan seluruh tes & lint lolos sebelum Pull Request
npm run lint
npm test

# 4. Gabung ke develop melalui Pull Request
git checkout develop
git merge --no-ff feature/filter-kategori-3d
git branch -d feature/filter-kategori-3d
```

## 4. Checklist Sebelum Rilis ke `main`
1. `npm run lint` bebas galat TypeScript.
2. `npm test` seluruh unit & integration test lulus 100%.
3. `npm run build` berhasil membangun bundel produksi.
4. Dokumentasi Swagger (`/api/docs`) dan `.env.example` sinkron dengan perubahan terbaru.
