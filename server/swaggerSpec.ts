export const swaggerSpec = {
  openapi: '3.0.3',
  info: {
    title: 'Nusantara Atlas 3D — Geospasial API',
    version: '1.0.0',
    description:
      'Dokumentasi resmi API peta Indonesia interaktif berbasis PostGIS MVT Vector Tiles, Redis Cache, Google OAuth2 RBAC, serta ekspor GeoJSON dan Shapefile.',
    contact: {
      name: 'Tim Infrastruktur Geospasial Nusantara',
    },
  },
  servers: [
    {
      url: '/',
      description: 'Server Aplikasi Aktif',
    },
  ],
  tags: [
    { name: 'Kesehatan Sistem', description: 'Status runtime PostGIS, Redis, dan layanan.' },
    { name: 'Vector Tiles (MVT)', description: 'Rendering tile protobuf Mapbox Vector Tile dari PostGIS.' },
    { name: 'Lokasi & Spasial', description: 'Pencarian lokasi, filter kategori, dan CRUD fitur spasial.' },
    { name: 'Navigasi & Perutean', description: 'Kalkulasi rute pgRouting PostGIS lokal dengan petunjuk belokan turn-by-turn.' },
    { name: 'Ekspor Data', description: 'Unduh dataset terfilter ke format GeoJSON dan ESRI Shapefile.' },
    { name: 'Autentikasi OAuth2', description: 'Alur Google OAuth2 Authorization Code + PKCE dan sesi.' },
    { name: 'Administrasi & Audit', description: 'Manajemen peran pengguna, jejak audit Winston, dan cache Redis.' },
  ],
  components: {
    securitySchemes: {
      cookieAuth: {
        type: 'apiKey',
        in: 'cookie',
        name: 'oauth_session',
        description: 'Cookie sesi HttpOnly SameSite=None hasil autentikasi Google OAuth2.',
      },
    },
    schemas: {
      SpatialFeature: {
        type: 'object',
        properties: {
          id: { type: 'string', example: 'osm-jkt-monas' },
          osmId: { type: 'string', example: 'way/24589101' },
          name: { type: 'string', example: 'Monumen Nasional (Monas)' },
          category: {
            type: 'string',
            enum: [
              'pendidikan',
              'kesehatan',
              'transportasi',
              'pemerintah',
              'komersial',
              'wisata',
              'infrastruktur',
              'ruang_hijau',
            ],
          },
          subcategory: { type: 'string', example: 'monumen' },
          layer: {
            type: 'string',
            enum: ['buildings_3d', 'poi', 'roads', 'boundaries', 'green_spaces', 'water'],
          },
          geometryType: { type: 'string', enum: ['Point', 'LineString', 'Polygon'] },
          heightMeters: { type: 'number', example: 132 },
          levels: { type: 'integer', example: 22 },
          province: { type: 'string', example: 'DKI Jakarta' },
          city: { type: 'string', example: 'Jakarta Pusat' },
          address: { type: 'string' },
          description: { type: 'string' },
        },
      },
      CreateSpatialFeature: {
        type: 'object',
        required: ['name', 'category', 'geometryType', 'coordinates', 'province', 'city'],
        properties: {
          name: { type: 'string', minLength: 2, example: 'Stasiun Halim KCJB' },
          category: {
            type: 'string',
            enum: [
              'pendidikan',
              'kesehatan',
              'transportasi',
              'pemerintah',
              'komersial',
              'wisata',
              'infrastruktur',
              'ruang_hijau',
            ],
          },
          subcategory: { type: 'string', example: 'stasiun_kereta_cepat' },
          geometryType: { type: 'string', enum: ['Point', 'LineString', 'Polygon'] },
          coordinates: {
            description: 'Koordinat WGS84 GeoJSON sesuai tipe geometri',
            example: [106.8891, -6.2463],
          },
          heightMeters: { type: 'number', example: 28 },
          levels: { type: 'integer', example: 3 },
          province: { type: 'string', example: 'DKI Jakarta' },
          city: { type: 'string', example: 'Jakarta Timur' },
          address: { type: 'string' },
          description: { type: 'string' },
        },
      },
      ErrorResponse: {
        type: 'object',
        properties: {
          error: { type: 'string' },
          code: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Kesehatan Sistem'],
        summary: 'Memeriksa status layanan, PostGIS, dan Redis cache',
        responses: {
          200: { description: 'Informasi kesehatan sistem dan mode penyimpanan aktif.' },
        },
      },
    },
    '/api/tiles/{z}/{x}/{y}.pbf': {
      get: {
        tags: ['Vector Tiles (MVT)'],
        summary: 'Mengambil Mapbox Vector Tile (.pbf) termasuk garis pantai presisi hingga zoom 22',
        parameters: [
          { name: 'z', in: 'path', required: true, schema: { type: 'integer', minimum: 0, maximum: 22 } },
          { name: 'x', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } },
          { name: 'y', in: 'path', required: true, schema: { type: 'integer', minimum: 0 } },
          { name: 'category', in: 'query', required: false, schema: { type: 'string' } },
        ],
        responses: {
          200: {
            description: 'Binary MVT protobuf tile (disertai header X-Cache: HIT|MISS).',
            content: { 'application/x-protobuf': { schema: { type: 'string', format: 'binary' } } },
          },
          400: { description: 'Koordinat tile tidak valid.' },
        },
      },
    },
    '/api/locations/search': {
      get: {
        tags: ['Lokasi & Spasial'],
        summary: 'Pencarian lokasi Indonesia dengan filter kategori, provinsi, dan bbox',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' }, description: 'Kata kunci nama, kota, atau alamat' },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'province', in: 'query', schema: { type: 'string' } },
          { name: 'layer', in: 'query', schema: { type: 'string' } },
          { name: 'bbox', in: 'query', schema: { type: 'string' }, description: 'minLng,minLat,maxLng,maxLat' },
          { name: 'limit', in: 'query', schema: { type: 'integer', default: 50 } },
          { name: 'offset', in: 'query', schema: { type: 'integer', default: 0 } },
        ],
        responses: {
          200: { description: 'Daftar fitur spasial yang cocok beserta jumlah total.' },
        },
      },
    },
    '/api/locations/categories': {
      get: {
        tags: ['Lokasi & Spasial'],
        summary: 'Ringkasan kategori dan daftar provinsi tersedia',
        responses: {
          200: { description: 'Statistik per kategori dan daftar provinsi.' },
        },
      },
    },
    '/api/locations/{id}': {
      get: {
        tags: ['Lokasi & Spasial'],
        summary: 'Detail fitur spasial berdasarkan ID',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Detail fitur spasial.' },
          404: { description: 'Fitur tidak ditemukan.' },
        },
      },
      put: {
        tags: ['Lokasi & Spasial'],
        summary: 'Memperbarui fitur spasial (Admin / Kontributor)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateSpatialFeature' } } },
        },
        responses: {
          200: { description: 'Fitur berhasil diperbarui dan cache MVT diinvalidasi.' },
          401: { description: 'Autentikasi diperlukan.' },
          403: { description: 'Akses ditolak.' },
        },
      },
      delete: {
        tags: ['Lokasi & Spasial'],
        summary: 'Menghapus fitur spasial (Khusus Admin)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Fitur berhasil dihapus.' },
          403: { description: 'Khusus peran Admin.' },
        },
      },
    },
    '/api/locations': {
      post: {
        tags: ['Lokasi & Spasial'],
        summary: 'Menambahkan fitur spasial baru ke peta (Admin / Kontributor)',
        security: [{ cookieAuth: [] }],
        requestBody: {
          required: true,
          content: { 'application/json': { schema: { $ref: '#/components/schemas/CreateSpatialFeature' } } },
        },
        responses: {
          201: { description: 'Fitur spasial baru berhasil disimpan.' },
          401: { description: 'Autentikasi diperlukan.' },
        },
      },
    },
    '/api/routing/calculate': {
      post: {
        tags: ['Navigasi & Perutean'],
        summary: 'Menghitung rute navigasi dan instruksi belokan berbasis pgRouting PostGIS',
        requestBody: {
          required: true,
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['origin', 'destination'],
                properties: {
                  origin: {
                    type: 'object',
                    properties: {
                      lng: { type: 'number', example: 106.827153 },
                      lat: { type: 'number', example: -6.175392 },
                      label: { type: 'string', example: 'Monumen Nasional (Monas)' },
                    },
                  },
                  destination: {
                    type: 'object',
                    properties: {
                      lng: { type: 'number', example: 106.80205 },
                      lat: { type: 'number', example: -6.21862 },
                      label: { type: 'string', example: 'Stadion Utama Gelora Bung Karno' },
                    },
                  },
                  mode: { type: 'string', enum: ['car', 'motorcycle', 'walking'], default: 'car' },
                },
              },
            },
          },
        },
        responses: {
          200: { description: 'Geometri rute GeoJSON, estimasi jarak & waktu, serta langkah belokan.' },
          400: { description: 'Koordinat atau moda perjalanan tidak valid.' },
        },
      },
    },
    '/api/export/geojson': {
      get: {
        tags: ['Ekspor Data'],
        summary: 'Ekspor fitur spasial terfilter sebagai berkas GeoJSON (RFC 7946)',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'province', in: 'query', schema: { type: 'string' } },
          { name: 'bbox', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Berkas unduhan application/geo+json.' },
        },
      },
    },
    '/api/export/shapefile': {
      get: {
        tags: ['Ekspor Data'],
        summary: 'Ekspor fitur spasial terfilter sebagai arsip Shapefile (.zip)',
        parameters: [
          { name: 'q', in: 'query', schema: { type: 'string' } },
          { name: 'category', in: 'query', schema: { type: 'string' } },
          { name: 'province', in: 'query', schema: { type: 'string' } },
          { name: 'bbox', in: 'query', schema: { type: 'string' } },
        ],
        responses: {
          200: { description: 'Arsip ZIP berisi .shp, .shx, .dbf, dan .prj (WGS 84).' },
        },
      },
    },
    '/api/auth/setup-admin': {
      post: {
        tags: ['Autentikasi OAuth2'],
        summary: 'Klaim akun Admin pertama kali saat startup awal',
        responses: {
          201: { description: 'Akun admin pertama berhasil dibuat dan sesi aktif.' },
          409: { description: 'Admin pertama sudah diklaim sebelumnya.' },
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Autentikasi OAuth2'],
        summary: 'Masuk dengan email dan kata sandi akun lokal / Admin',
        responses: {
          200: { description: 'Berhasil masuk dan sesi cookie aktif.' },
          401: { description: 'Email atau kata sandi salah.' },
        },
      },
    },
    '/api/auth/url': {
      get: {
        tags: ['Autentikasi OAuth2'],
        summary: 'Mendapatkan URL otorisasi Google OAuth2 dengan state & PKCE',
        responses: {
          200: { description: 'URL otorisasi Google siap dibuka pada popup.' },
        },
      },
    },
    '/api/auth/status': {
      get: {
        tags: ['Autentikasi OAuth2'],
        summary: 'Memeriksa status sesi pengguna aktif dan konfigurasi OAuth2',
        responses: {
          200: { description: 'Status koneksi dan informasi profil + peran pengguna.' },
        },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Autentikasi OAuth2'],
        summary: 'Mengakhiri sesi pengguna saat ini (dilindungi verifikasi Origin)',
        responses: {
          200: { description: 'Sesi dihapus.' },
        },
      },
    },
    '/api/admin/users': {
      get: {
        tags: ['Administrasi & Audit'],
        summary: 'Melihat daftar akun pengguna dan perannya (Khusus Admin)',
        security: [{ cookieAuth: [] }],
        responses: {
          200: { description: 'Daftar pengguna terdaftar.' },
          403: { description: 'Hak akses Admin diperlukan.' },
        },
      },
    },
    '/api/admin/users/{id}': {
      patch: {
        tags: ['Administrasi & Audit'],
        summary: 'Mengubah peran atau status aktif pengguna (Khusus Admin)',
        security: [{ cookieAuth: [] }],
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: { description: 'Peran pengguna berhasil diperbarui.' },
        },
      },
    },
    '/api/admin/audit-logs': {
      get: {
        tags: ['Administrasi & Audit'],
        summary: 'Mengambil jejak audit aktivitas pengguna dari Winston buffer',
        security: [{ cookieAuth: [] }],
        responses: {
          200: { description: 'Daftar entri log audit terbaru.' },
        },
      },
    },
    '/api/admin/cache/stats': {
      get: {
        tags: ['Administrasi & Audit'],
        summary: 'Statistik cache Redis / LRU (hit, miss, rasio, jumlah kunci)',
        security: [{ cookieAuth: [] }],
        responses: {
          200: { description: 'Metrik kinerja cache.' },
        },
      },
    },
    '/api/admin/cache/flush': {
      post: {
        tags: ['Administrasi & Audit'],
        summary: 'Membersihkan seluruh cache tile dan pencarian (Khusus Admin)',
        security: [{ cookieAuth: [] }],
        responses: {
          200: { description: 'Cache berhasil dibersihkan.' },
        },
      },
    },
  },
};
