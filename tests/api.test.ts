import JSZip from 'jszip';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.ts';
import { clearAuditLogsForTest } from '../server/logger.ts';
import {
  SESSION_COOKIE_NAME,
  createSessionForUser,
  resetLocalAuthForTest,
  upsertGoogleUser,
} from '../server/services/authService.ts';
import { cacheService } from '../server/services/cacheService.ts';
import { spatialService } from '../server/services/spatialService.ts';

describe('Nusantara Atlas 3D — Unit & Integration API Tests', () => {
  beforeEach(async () => {
    process.env['NODE_ENV'] = 'test';
    process.env['APP_URL'] = 'http://localhost:3000';
    delete process.env['ADMIN_PASSCODE'];
    await cacheService.flushAll();
    spatialService.resetForTest();
    clearAuditLogsForTest();
    resetLocalAuthForTest();
  });

  it('GET /api/health mengembalikan status sehat dan metadata sistem', async () => {
    const app = createApp({ enableRateLimit: false });
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('healthy');
    expect(res.body.totalFeatures).toBeGreaterThan(20);
    expect(['postgis', 'local_spatial_fallback']).toContain(res.body.storageMode);
  });

  it('GET /api/tiles/:z/:x/:y.pbf merender MVT protobuf dan memanfaatkan cache HIT/MISS', async () => {
    const app = createApp({ enableRateLimit: false });
    const binaryParser = (
      res: request.Response,
      cb: (err: Error | null, body: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };
    // Jakarta coordinate ~ (106.827, -6.175) at z=12 -> x=3263, y=2118
    const tilePath = '/api/tiles/12/3263/2118.pbf';

    const first = await request(app).get(tilePath).buffer(true).parse(binaryParser);
    expect(first.status).toBe(200);
    expect(first.headers['content-type']).toContain('application/x-protobuf');
    expect(first.headers['x-cache']).toBe('MISS');
    expect(Buffer.isBuffer(first.body)).toBe(true);
    expect(first.body.length).toBeGreaterThan(0);

    const second = await request(app).get(tilePath).buffer(true).parse(binaryParser);
    expect(second.status).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
    expect(second.body.length).toBe(first.body.length);
  });

  it('GET /api/tiles/:z/:x/:y.pbf merender garis pantai kepulauan Indonesia presisi di zoom 22 tanpa terfilter kategori', async () => {
    const app = createApp({ enableRateLimit: false });
    const binaryParser = (
      res: request.Response,
      cb: (err: Error | null, body: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };

    // Exact Pantai Kuta BIG coastline coordinate [115.169493, -8.721692] at zoom 22
    const z = 22;
    const n = 2 ** z;
    const lng = 115.169493;
    const lat = -8.721692;
    const x = Math.floor(((lng + 180) / 360) * n);
    const latRad = (lat * Math.PI) / 180;
    const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
    const z22Path = `/api/tiles/${z}/${x}/${y}.pbf?category=kesehatan`;

    const first = await request(app).get(z22Path).buffer(true).parse(binaryParser);
    expect(first.status).toBe(200);
    expect(first.headers['content-type']).toContain('application/x-protobuf');
    expect(first.headers['x-cache']).toBe('MISS');
    expect(Buffer.isBuffer(first.body)).toBe(true);
    expect(first.body.length).toBeGreaterThan(20);
    expect(first.body.toString('utf8')).toContain('land_polygons');

    const second = await request(app).get(z22Path).buffer(true).parse(binaryParser);
    expect(second.status).toBe(200);
    expect(second.headers['x-cache']).toBe('HIT');
  });

  it('GET /api/tiles menolak koordinat tile tidak valid dengan 400 VALIDATION_ERROR', async () => {
    const app = createApp({ enableRateLimit: false });
    const res = await request(app).get('/api/tiles/25/0/0.pbf');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/locations/search mendukung pencarian teks, filter kategori, bbox, dan cache', async () => {
    const app = createApp({ enableRateLimit: false });

    const searchRes = await request(app).get('/api/locations/search?q=Monas&category=wisata');
    expect(searchRes.status).toBe(200);
    expect(searchRes.headers['x-cache']).toBe('MISS');
    expect(searchRes.body.items.length).toBeGreaterThanOrEqual(1);
    expect(searchRes.body.items[0].name).toContain('Monas');

    const cachedRes = await request(app).get('/api/locations/search?q=Monas&category=wisata');
    expect(cachedRes.status).toBe(200);
    expect(cachedRes.headers['x-cache']).toBe('HIT');

    const bboxRes = await request(app).get(
      '/api/locations/search?bbox=106.7,-6.3,106.9,-6.1',
    );
    expect(bboxRes.status).toBe(200);
    expect(bboxRes.body.items.some((f: { province: string }) => f.province === 'DKI Jakarta')).toBe(
      true,
    );

    const badBbox = await request(app).get('/api/locations/search?bbox=110,0,100,1');
    expect(badBbox.status).toBe(400);
  });

  it('GET /api/locations/categories dan /api/locations/:id berfungsi dengan benar', async () => {
    const app = createApp({ enableRateLimit: false });
    const catRes = await request(app).get('/api/locations/categories');
    expect(catRes.status).toBe(200);
    expect(catRes.body.provinces).toContain('DKI Jakarta');

    const detailRes = await request(app).get('/api/locations/osm-jkt-monas');
    expect(detailRes.status).toBe(200);
    expect(detailRes.body.heightMeters).toBe(132);

    const notFound = await request(app).get('/api/locations/tidak-ada-id');
    expect(notFound.status).toBe(404);
    expect(notFound.body.code).toBe('NOT_FOUND');
  });

  it('GET /api/export/geojson dan /api/export/shapefile menghasilkan berkas GeoJSON & ZIP valid', async () => {
    const app = createApp({ enableRateLimit: false });
    const binaryParser = (
      res: request.Response,
      cb: (err: Error | null, body: Buffer) => void,
    ) => {
      const chunks: Buffer[] = [];
      res.on('data', (chunk: Buffer) => chunks.push(Buffer.from(chunk)));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    };

    const geoRes = await request(app).get('/api/export/geojson?province=DKI%20Jakarta');
    expect(geoRes.status).toBe(200);
    expect(geoRes.headers['content-type']).toContain('application/geo+json');
    const parsedGeo = JSON.parse(geoRes.text) as GeoJSON.FeatureCollection;
    expect(parsedGeo.type).toBe('FeatureCollection');
    expect(parsedGeo.features.length).toBeGreaterThan(5);

    const shpRes = await request(app)
      .get('/api/export/shapefile?province=DKI%20Jakarta')
      .buffer(true)
      .parse(binaryParser);
    expect(shpRes.status).toBe(200);
    expect(shpRes.headers['content-type']).toContain('application/zip');

    const zip = await JSZip.loadAsync(shpRes.body);
    const filenames = Object.keys(zip.files);
    expect(filenames).toContain('nusantara_points.shp');
    expect(filenames).toContain('nusantara_points.shx');
    expect(filenames).toContain('nusantara_points.dbf');
    expect(filenames).toContain('nusantara_points.prj');
    expect(filenames).toContain('nusantara_polygons.shp');
  });

  it('Alur Google OAuth2 URL, PKCE state validation, dan Swagger API docs berfungsi', async () => {
    process.env['GOOGLE_CLIENT_ID'] = 'test-google-client-id';
    process.env['GOOGLE_CLIENT_SECRET'] = 'test-google-client-secret';
    const app = createApp({ enableRateLimit: false });

    const urlRes = await request(app).get('/api/auth/url');
    expect(urlRes.status).toBe(200);
    expect(urlRes.body.url).toContain('https://accounts.google.com/o/oauth2/v2/auth');
    expect(urlRes.body.url).toContain('code_challenge_method=S256');
    expect(urlRes.headers['set-cookie']).toBeDefined();

    const badCallback = await request(app).get('/auth/callback?code=abc&state=invalid');
    expect(badCallback.status).toBe(400);
    expect(badCallback.text).toContain('OAUTH_AUTH_ERROR');

    const swaggerJson = await request(app).get('/api/openapi.json');
    expect(swaggerJson.status).toBe(200);
    expect(swaggerJson.body.openapi).toBe('3.0.3');
    expect(swaggerJson.body.paths['/api/tiles/{z}/{x}/{y}.pbf']).toBeDefined();
  });

  it('RBAC Kontributor vs Admin, Origin CSRF guard, CRUD Spasial, dan Audit Log berjalan ketat', async () => {
    process.env['ADMIN_EMAILS'] = 'superadmin@nusantara.id';
    const app = createApp({ enableRateLimit: false });

    const contribUser = upsertGoogleUser({
      sub: 'sub-contrib-1',
      email: 'survei@nusantara.id',
      name: 'Kontributor Survei',
    });
    const adminUser = upsertGoogleUser({
      sub: 'sub-admin-1',
      email: 'superadmin@nusantara.id',
      name: 'Super Admin',
    });

    const contribSid = createSessionForUser(contribUser);
    const adminSid = createSessionForUser(adminUser);

    // 1. Mutasi tanpa Origin ditolak (CSRF check)
    const noOrigin = await request(app)
      .post('/api/locations')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${contribSid}`)
      .send({});
    expect(noOrigin.status).toBe(403);

    // 2. Kontributor dapat membuat fitur baru
    const createRes = await request(app)
      .post('/api/locations')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${contribSid}`)
      .send({
        name: 'Stasiun Halim Uji',
        category: 'transportasi',
        geometryType: 'Point',
        coordinates: [106.889, -6.246],
        heightMeters: 25,
        levels: 3,
        province: 'DKI Jakarta',
        city: 'Jakarta Timur',
      });
    expect(createRes.status).toBe(201);
    const createdId = createRes.body.id as string;

    // 3. Kontributor tidak boleh menghapus permanen atau membuka daftar user admin
    const forbiddenDelete = await request(app)
      .delete(`/api/locations/${createdId}`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${contribSid}`);
    expect(forbiddenDelete.status).toBe(403);

    const forbiddenUsers = await request(app)
      .get('/api/admin/users')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${contribSid}`);
    expect(forbiddenUsers.status).toBe(403);

    // 4. Admin dapat memperbarui role, melihat audit log, flush cache, dan menghapus fitur
    const adminUsers = await request(app)
      .get('/api/admin/users')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${adminSid}`);
    expect(adminUsers.status).toBe(200);
    expect(adminUsers.body.users.length).toBeGreaterThanOrEqual(2);

    const roleUpdate = await request(app)
      .patch(`/api/admin/users/${contribUser.id}`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${adminSid}`)
      .send({ role: 'viewer' });
    expect(roleUpdate.status).toBe(200);
    expect(roleUpdate.body.role).toBe('viewer');

    const auditRes = await request(app)
      .get('/api/admin/audit-logs')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${adminSid}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.logs.some((l: { action: string }) => l.action === 'SPATIAL_CREATE')).toBe(
      true,
    );

    const flushRes = await request(app)
      .post('/api/admin/cache/flush')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${adminSid}`);
    expect(flushRes.status).toBe(200);

    const delRes = await request(app)
      .delete(`/api/locations/${createdId}`)
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', `${SESSION_COOKIE_NAME}=${adminSid}`);
    expect(delRes.status).toBe(200);
  });

  it('Klaim admin pertama kali, penguncian bootstrap, login scrypt, dan override ADMIN_PASSCODE bekerja aman', async () => {
    const app = createApp({ enableRateLimit: false });

    const statusBefore = await request(app).get('/api/auth/status');
    expect(statusBefore.status).toBe(200);
    expect(statusBefore.body.needsAdminBootstrap).toBe(true);

    const claimRes = await request(app)
      .post('/api/auth/setup-admin')
      .set('Origin', 'http://localhost:3000')
      .send({
        name: 'Admin Pertama',
        email: 'admin1@nusantara.id',
        password: 'PasswordKuat123!',
      });
    expect(claimRes.status).toBe(201);
    expect(claimRes.body.user.role).toBe('admin');
    expect(claimRes.headers['set-cookie']).toBeDefined();

    // Bootstrap mengunci diri setelah diklaim
    const secondClaim = await request(app)
      .post('/api/auth/setup-admin')
      .set('Origin', 'http://localhost:3000')
      .send({
        name: 'Penyerang',
        email: 'attacker@nusantara.id',
        password: 'PasswordKuat123!',
      });
    expect(secondClaim.status).toBe(409);

    // Login ulang menggunakan kata sandi yang valid
    const loginOk = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'admin1@nusantara.id', password: 'PasswordKuat123!' });
    expect(loginOk.status).toBe(200);
    expect(loginOk.body.user.role).toBe('admin');

    // Kata sandi salah ditolak 401
    const loginBad = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'admin1@nusantara.id', password: 'salah' });
    expect(loginBad.status).toBe(401);

    // ADMIN_PASSCODE dari server env menimpa bootstrap
    process.env['ADMIN_PASSCODE'] = 'SecretPasscode999!';
    const statusEnv = await request(app).get('/api/auth/status');
    expect(statusEnv.body.needsAdminBootstrap).toBe(false);

    const envLogin = await request(app)
      .post('/api/auth/login')
      .set('Origin', 'http://localhost:3000')
      .send({ email: 'envadmin@nusantara.id', password: 'SecretPasscode999!' });
    expect(envLogin.status).toBe(200);
    expect(envLogin.body.user.role).toBe('admin');
  });

  it('POST /api/routing/calculate menghitung rute pgRouting, beda jalur tol per moda, instruksi belokan, dan cache', async () => {
    const app = createApp({ enableRateLimit: false });

    // 1. Mobil dari Bandara Ngurah Rai ke GWK (melewati Tol Bali Mandara)
    const carRoute = await request(app)
      .post('/api/routing/calculate')
      .send({
        origin: { lng: 115.16717, lat: -8.74817, label: 'Bandara Ngurah Rai' },
        destination: { lng: 115.16679, lat: -8.81042, label: 'GWK Bali' },
        mode: 'car',
      });
    expect(carRoute.status).toBe(200);
    expect(carRoute.headers['x-cache']).toBe('MISS');
    expect(carRoute.body.geometry.type).toBe('LineString');
    expect(carRoute.body.geometry.coordinates.length).toBeGreaterThanOrEqual(2);
    expect(carRoute.body.distanceMeters).toBeGreaterThan(1000);
    expect(carRoute.body.durationSeconds).toBeGreaterThan(60);
    expect(carRoute.body.steps.length).toBeGreaterThanOrEqual(2);
    expect(carRoute.body.steps[0].maneuver).toBe('depart');
    expect(carRoute.body.steps[carRoute.body.steps.length - 1].maneuver).toBe('arrive');

    // Cache HIT pada kueri identik
    const carCached = await request(app)
      .post('/api/routing/calculate')
      .send({
        origin: { lng: 115.16717, lat: -8.74817, label: 'Bandara Ngurah Rai' },
        destination: { lng: 115.16679, lat: -8.81042, label: 'GWK Bali' },
        mode: 'car',
      });
    expect(carCached.status).toBe(200);
    expect(carCached.headers['x-cache']).toBe('HIT');

    // 2. Motor/Sepeda menghindari Jalan Tol Bali Mandara dan melewati Jl. By Pass Ngurah Rai / Jimbaran
    const motoRoute = await request(app)
      .post('/api/routing/calculate')
      .send({
        origin: { lng: 115.16717, lat: -8.74817, label: 'Bandara Ngurah Rai' },
        destination: { lng: 115.16679, lat: -8.81042, label: 'GWK Bali' },
        mode: 'motorcycle',
      });
    expect(motoRoute.status).toBe(200);
    expect(
      motoRoute.body.steps.some((s: { roadName: string }) => s.roadName.includes('Tol Bali Mandara')),
    ).toBe(false);

    // 3. Jalan kaki menghasilkan durasi lebih lama dari motor/mobil
    const walkRoute = await request(app)
      .post('/api/routing/calculate')
      .send({
        origin: { lng: 106.82715, lat: -6.17539, label: 'Monas' },
        destination: { lng: 106.82301, lat: -6.19312, label: 'Bundaran HI' },
        mode: 'walking',
      });
    expect(walkRoute.status).toBe(200);
    expect(walkRoute.body.mode).toBe('walking');
    expect(walkRoute.body.durationSeconds).toBeGreaterThan(300);

    // 4. Koordinat di luar rentang WGS84 ditolak 400 VALIDATION_ERROR
    const badRoute = await request(app)
      .post('/api/routing/calculate')
      .send({
        origin: { lng: 250, lat: -6.17 },
        destination: { lng: 106.82, lat: -6.19 },
        mode: 'car',
      });
    expect(badRoute.status).toBe(400);
    expect(badRoute.body.code).toBe('VALIDATION_ERROR');
  });

  it('Rate limiting memblokir burst permintaan berlebih dengan 429 RATE_LIMIT_EXCEEDED', async () => {
    process.env['RATE_LIMIT_MAX'] = '3';
    process.env['RATE_LIMIT_WINDOW_MS'] = '60000';
    const app = createApp({ enableRateLimit: true });

    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);
    await request(app).get('/api/health').expect(200);
    const blocked = await request(app).get('/api/health');
    expect(blocked.status).toBe(429);
    expect(blocked.body.code).toBe('RATE_LIMIT_EXCEEDED');

    delete process.env['RATE_LIMIT_MAX'];
  });
});
