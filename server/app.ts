import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import rateLimit from 'express-rate-limit';
import swaggerUi from 'swagger-ui-express';
import { z } from 'zod';
import type {
  RouteTravelMode,
  SpatialCategory,
  SpatialLayerType,
  UserRole,
} from '../shared/types.ts';
import {
  ValidationError,
  errorHandler,
  getAuditLogs,
  logger,
  recordAuditEvent,
} from './logger.ts';
import {
  type AuthenticatedRequest,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  attachOptionalAuth,
  authenticateLocalUser,
  claimFirstAdminAccount,
  consumeOAuthState,
  createLocalUserByAdmin,
  createOAuthState,
  createSessionForUser,
  deleteSession,
  getRedirectUri,
  getUserFromSession,
  isFirstRunAdminSetupRequired,
  isGoogleOAuthConfigured,
  listUsers,
  renderOAuthCallbackHtml,
  requireOriginForCookieMutation,
  requireRole,
  updateUserRoleAndStatus,
  upsertGoogleUser,
} from './services/authService.ts';
import { cacheService } from './services/cacheService.ts';
import { routingService } from './services/routingService.ts';
import { buildShapefileZipBuffer } from './services/shapefileExport.ts';
import { spatialService } from './services/spatialService.ts';
import { swaggerSpec } from './swaggerSpec.ts';

const GOOGLE_AUTHORIZE_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_USERINFO_URL = 'https://openidconnect.googleapis.com/v1/userinfo';

const BASE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env['NODE_ENV'] !== 'test',
  sameSite: (process.env['NODE_ENV'] === 'test' ? 'lax' : 'none') as 'none' | 'lax',
  path: '/',
};

const STATE_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env['NODE_ENV'] !== 'test',
  sameSite: (process.env['NODE_ENV'] === 'test' ? 'lax' : 'none') as 'none' | 'lax',
  path: '/auth/callback',
};

const CATEGORY_VALUES = [
  'pendidikan',
  'kesehatan',
  'transportasi',
  'pemerintah',
  'komersial',
  'wisata',
  'infrastruktur',
  'ruang_hijau',
] as const;

const LAYER_VALUES = [
  'buildings_3d',
  'poi',
  'roads',
  'boundaries',
  'green_spaces',
  'water',
] as const;

const createFeatureSchema = z.object({
  name: z.string().trim().min(2, 'Nama lokasi minimal 2 karakter').max(140),
  category: z.enum(CATEGORY_VALUES),
  subcategory: z.string().trim().max(60).optional(),
  layer: z.enum(LAYER_VALUES).optional(),
  geometryType: z.enum(['Point', 'LineString', 'Polygon']),
  coordinates: z.union([
    z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    z.array(z.tuple([z.number(), z.number()])).min(2),
    z.array(z.array(z.tuple([z.number(), z.number()])).min(4)).min(1),
  ]),
  heightMeters: z.number().min(0).max(1000).optional(),
  levels: z.number().int().min(0).max(200).optional(),
  province: z.string().trim().min(2, 'Provinsi wajib diisi').max(80),
  city: z.string().trim().min(2, 'Kota/Kabupaten wajib diisi').max(80),
  address: z.string().trim().max(240).optional(),
  description: z.string().trim().max(600).optional(),
  tags: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
});

const updateFeatureSchema = createFeatureSchema.partial();

const updateUserSchema = z.object({
  role: z.enum(['admin', 'kontributor', 'viewer']).optional(),
  isActive: z.boolean().optional(),
});

const setupAdminSchema = z.object({
  name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(80),
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(8, 'Kata sandi minimal 8 karakter').max(128),
});

const localLoginSchema = z.object({
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(1, 'Kata sandi wajib diisi').max(128),
});

const createUserByAdminSchema = z.object({
  name: z.string().trim().min(2, 'Nama lengkap minimal 2 karakter').max(80),
  email: z.string().trim().email('Format email tidak valid'),
  role: z.enum(['admin', 'kontributor', 'viewer']),
  password: z.string().min(8, 'Kata sandi minimal 8 karakter').max(128),
});

const waypointSchema = z.object({
  lng: z.number().min(-180, 'Bujur minimal -180').max(180, 'Bujur maksimal 180'),
  lat: z.number().min(-90, 'Lintang minimal -90').max(90, 'Lintang maksimal 90'),
  label: z.string().trim().max(160).optional(),
});

const calculateRouteSchema = z.object({
  origin: waypointSchema,
  destination: waypointSchema,
  mode: z.enum(['car', 'motorcycle', 'walking']).default('car'),
});

function parseBboxParam(raw: unknown): [number, number, number, number] | undefined {
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const parts = raw.split(',').map((s) => Number(s.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
    throw new ValidationError('Format parameter bbox harus minLng,minLat,maxLng,maxLat.');
  }
  const [minLng, minLat, maxLng, maxLat] = parts;
  if (minLng > maxLng || minLat > maxLat) {
    throw new ValidationError('Nilai koordinat bbox tidak valid (min > max).');
  }
  return [minLng, minLat, maxLng, maxLat];
}

export function createApp(options?: { enableRateLimit?: boolean }) {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(cookieParser());
  app.use(attachOptionalAuth);

  // Winston HTTP access logger
  app.use((req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const start = Date.now();
    res.on('finish', () => {
      if (req.path.startsWith('/api/') || req.path.startsWith('/auth/')) {
        logger.info('HTTP_REQUEST', {
          method: req.method,
          path: req.path,
          status: res.statusCode,
          durationMs: Date.now() - start,
          user: req.authUser?.email || 'anonymous',
        });
      }
    });
    next();
  });

  const rateLimitEnabled = options?.enableRateLimit ?? true;
  const windowMs = Number(process.env['RATE_LIMIT_WINDOW_MS'] || 60_000);
  const maxGeneral = Number(process.env['RATE_LIMIT_MAX'] || 240);

  const makeLimiter = (max: number, scope: string) =>
    rateLimit({
      windowMs,
      max,
      standardHeaders: true,
      legacyHeaders: false,
      skip: () => !rateLimitEnabled,
      handler: (req: AuthenticatedRequest, res: Response) => {
        recordAuditEvent({
          userId: req.authUser?.id || 'anonymous',
          userEmail: req.authUser?.email || 'anonymous',
          userRole: req.authUser?.role || 'anonymous',
          action: 'RATE_LIMIT_TRIGGERED',
          resource: `${scope}:${req.path}`,
          status: 'denied',
          details: `Batas permintaan ${max} req/${windowMs}ms terlampaui`,
          ipAddress: req.ip || 'unknown',
        });
        res.status(429).json({
          error: 'Terlalu banyak permintaan dari alamat Anda. Silakan tunggu beberapa saat.',
          code: 'RATE_LIMIT_EXCEEDED',
        });
      },
    });

  const apiLimiter = makeLimiter(maxGeneral, 'api');
  const tileLimiter = makeLimiter(2500, 'tiles');
  const exportLimiter = makeLimiter(40, 'export');
  const authLimiter = makeLimiter(40, 'auth');

  // === SWAGGER DOCS ===
  app.get('/api/openapi.json', (_req, res) => {
    res.json(swaggerSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec, {
    customSiteTitle: 'Nusantara Atlas 3D — Dokumentasi API',
  }));

  // === HEALTH ===
  app.get('/api/health', apiLimiter, (_req, res) => {
    res.json({
      status: 'healthy',
      storageMode: spatialService.getStorageMode(),
      cacheMode: cacheService.isRedisActive() ? 'redis' : 'memory_lru',
      oauthConfigured: isGoogleOAuthConfigured(),
      totalFeatures: spatialService.getTotalCount(),
      uptimeSeconds: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  // === GOOGLE OAUTH2 ROUTES ===
  app.get('/api/auth/url', authLimiter, (_req, res) => {
    const clientId = process.env['GOOGLE_CLIENT_ID']?.trim();
    const clientSecret = process.env['GOOGLE_CLIENT_SECRET']?.trim();
    if (!clientId || !clientSecret) {
      res.status(503).json({
        error:
          'GOOGLE_CLIENT_ID dan GOOGLE_CLIENT_SECRET belum dikonfigurasi di Settings > Secrets.',
        code: 'OAUTH_NOT_CONFIGURED',
      });
      return;
    }

    const { state, nonce, codeChallenge } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...STATE_COOKIE_OPTIONS,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      access_type: 'online',
      prompt: 'select_account',
    });

    res.json({ url: `${GOOGLE_AUTHORIZE_URL}?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], authLimiter, async (req, res) => {
    const oauthError = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, STATE_COOKIE_OPTIONS);

    const stateCheck = consumeOAuthState(state, stateNonce);
    if (oauthError || !code || !stateCheck.valid || !stateCheck.codeVerifier) {
      recordAuditEvent({
        userId: 'anonymous',
        userEmail: 'anonymous',
        userRole: 'anonymous',
        action: 'OAUTH_LOGIN_FAILED',
        resource: '/auth/callback',
        status: 'denied',
        details: oauthError || 'Validasi state/nonce OAuth2 gagal',
        ipAddress: req.ip || 'unknown',
      });
      res
        .status(400)
        .type('html')
        .send(renderOAuthCallbackHtml(false, oauthError || 'State OAuth tidak valid atau kedaluwarsa'));
      return;
    }

    try {
      const tokenResp = await fetch(GOOGLE_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: process.env['GOOGLE_CLIENT_ID'] || '',
          client_secret: process.env['GOOGLE_CLIENT_SECRET'] || '',
          code,
          code_verifier: stateCheck.codeVerifier,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json()) as {
        access_token?: string;
        error?: string;
        error_description?: string;
      };
      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(tokenData.error_description || tokenData.error || 'Token exchange failed');
      }

      const profileResp = await fetch(GOOGLE_USERINFO_URL, {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      const profile = (await profileResp.json()) as {
        sub?: string;
        email?: string;
        name?: string;
        picture?: string;
      };
      if (!profileResp.ok || !profile.sub || !profile.email) {
        throw new Error('Gagal membaca profil pengguna Google');
      }

      const user = upsertGoogleUser({
        sub: profile.sub,
        email: profile.email,
        name: profile.name,
        picture: profile.picture,
      });

      if (!user.isActive) {
        recordAuditEvent({
          userId: user.id,
          userEmail: user.email,
          userRole: user.role,
          action: 'OAUTH_LOGIN_BLOCKED',
          resource: '/auth/callback',
          status: 'denied',
          details: 'Akun dinonaktifkan oleh administrator',
          ipAddress: req.ip || 'unknown',
        });
        res
          .status(403)
          .type('html')
          .send(renderOAuthCallbackHtml(false, 'Akun Anda sedang dinonaktifkan oleh Administrator.'));
        return;
      }

      const sessionId = createSessionForUser(user);
      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });

      recordAuditEvent({
        userId: user.id,
        userEmail: user.email,
        userRole: user.role,
        action: 'OAUTH_LOGIN',
        resource: 'google-oauth2',
        status: 'success',
        details: `Masuk sebagai ${user.role}`,
        ipAddress: req.ip || 'unknown',
      });

      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      logger.error('Google OAuth callback error', {
        error: err instanceof Error ? err.message : String(err),
      });
      // Avoid 502/503/504 because AI Studio Nginx intercepts them with warmup.html
      res
        .status(500)
        .type('html')
        .send(renderOAuthCallbackHtml(false, 'Pertukaran token OAuth2 gagal'));
    }
  });

  app.post(
    '/api/auth/setup-admin',
    authLimiter,
    requireOriginForCookieMutation,
    (req, res, next) => {
      try {
        if (!isFirstRunAdminSetupRequired()) {
          res.status(409).json({
            error: 'Akun admin pertama sudah diklaim. Silakan masuk melalui form login atau Google.',
            code: 'ADMIN_ALREADY_CLAIMED',
          });
          return;
        }
        const parsed = setupAdminSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const adminUser = claimFirstAdminAccount(parsed.data);
        const sessionId = createSessionForUser(adminUser);
        res.cookie(SESSION_COOKIE_NAME, sessionId, {
          ...BASE_COOKIE_OPTIONS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });

        recordAuditEvent({
          userId: adminUser.id,
          userEmail: adminUser.email,
          userRole: adminUser.role,
          action: 'ADMIN_BOOTSTRAP_CLAIM',
          resource: 'auth',
          status: 'success',
          details: 'Login pertama berhasil diklaim sebagai Admin',
          ipAddress: req.ip || 'unknown',
        });

        res.status(201).json({
          connected: true,
          user: {
            id: adminUser.id,
            email: adminUser.email,
            name: adminUser.name,
            role: adminUser.role,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/auth/login',
    authLimiter,
    requireOriginForCookieMutation,
    (req, res, next) => {
      try {
        const parsed = localLoginSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const user = authenticateLocalUser(parsed.data.email, parsed.data.password);
        const sessionId = createSessionForUser(user);
        res.cookie(SESSION_COOKIE_NAME, sessionId, {
          ...BASE_COOKIE_OPTIONS,
          maxAge: 7 * 24 * 60 * 60 * 1000,
        });

        recordAuditEvent({
          userId: user.id,
          userEmail: user.email,
          userRole: user.role,
          action: 'LOCAL_LOGIN',
          resource: 'auth',
          status: 'success',
          details: `Masuk melalui form login sebagai ${user.role}`,
          ipAddress: req.ip || 'unknown',
        });

        res.json({
          connected: true,
          user: {
            id: user.id,
            email: user.email,
            name: user.name,
            avatarUrl: user.avatarUrl,
            role: user.role,
          },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  app.get('/api/auth/status', authLimiter, (req: AuthenticatedRequest, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const user = getUserFromSession(sid);
    res.json({
      connected: Boolean(user),
      user: user
        ? {
            id: user.id,
            email: user.email,
            name: user.name,
            avatarUrl: user.avatarUrl,
            role: user.role,
          }
        : null,
      oauthConfigured: isGoogleOAuthConfigured(),
      needsAdminBootstrap: isFirstRunAdminSetupRequired(),
    });
  });

  app.post(
    '/api/auth/logout',
    authLimiter,
    requireOriginForCookieMutation,
    (req: AuthenticatedRequest, res) => {
      const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
      const user = getUserFromSession(sid);
      deleteSession(sid);
      res.clearCookie(SESSION_COOKIE_NAME, BASE_COOKIE_OPTIONS);
      if (user) {
        recordAuditEvent({
          userId: user.id,
          userEmail: user.email,
          userRole: user.role,
          action: 'OAUTH_LOGOUT',
          resource: 'session',
          status: 'success',
          details: 'Pengguna keluar dari sesi',
          ipAddress: req.ip || 'unknown',
        });
      }
      res.json({ ok: true });
    },
  );

  // === VECTOR TILES (MVT) ===
  app.get('/api/tiles/:z/:x/:y.pbf', tileLimiter, async (req, res, next) => {
    try {
      const z = Number(req.params['z']);
      const x = Number(req.params['x']);
      const y = Number(req.params['y']);
      const category = typeof req.query['category'] === 'string' ? req.query['category'] : undefined;
      const { buffer, cacheHit } = await spatialService.getVectorTile(z, x, y, category);

      res.setHeader('Content-Type', 'application/x-protobuf');
      res.setHeader('X-Cache', cacheHit ? 'HIT' : 'MISS');
      res.setHeader('Cache-Control', 'public, max-age=120');
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // === LOCATIONS SEARCH & CATEGORIES ===
  app.get('/api/locations/categories', apiLimiter, (_req, res) => {
    res.json({
      categories: spatialService.getCategorySummary(),
      provinces: spatialService.getProvinces(),
      total: spatialService.getTotalCount(),
    });
  });

  app.get('/api/locations/search', apiLimiter, async (req, res, next) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
      const rawCat = typeof req.query['category'] === 'string' ? req.query['category'] : undefined;
      const category =
        rawCat && rawCat !== 'all' && CATEGORY_VALUES.includes(rawCat as SpatialCategory)
          ? (rawCat as SpatialCategory)
          : 'all';
      const rawLayer = typeof req.query['layer'] === 'string' ? req.query['layer'] : undefined;
      const layer =
        rawLayer && rawLayer !== 'all' && LAYER_VALUES.includes(rawLayer as SpatialLayerType)
          ? (rawLayer as SpatialLayerType)
          : 'all';
      const province = typeof req.query['province'] === 'string' ? req.query['province'] : undefined;
      const bbox = parseBboxParam(req.query['bbox']);
      const limit = req.query['limit'] ? Number(req.query['limit']) : 50;
      const offset = req.query['offset'] ? Number(req.query['offset']) : 0;

      if (!Number.isFinite(limit) || !Number.isFinite(offset)) {
        throw new ValidationError('Parameter limit dan offset harus berupa angka.');
      }

      const result = await spatialService.searchLocations({
        q,
        category,
        province,
        layer,
        bbox,
        limit,
        offset,
      });

      res.setHeader('X-Cache', result.cacheHit ? 'HIT' : 'MISS');
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/locations/:id', apiLimiter, async (req, res, next) => {
    try {
      const id = String(req.params['id'] || '');
      const feature = await spatialService.getFeatureById(id);
      res.json(feature);
    } catch (err) {
      next(err);
    }
  });

  app.post(
    '/api/locations',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin', 'kontributor']),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createFeatureSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const actor = req.authUser!;
        const created = await spatialService.createFeature(parsed.data, actor.email);

        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'SPATIAL_CREATE',
          resource: `spatial_features/${created.id}`,
          status: 'success',
          details: `Menambahkan '${created.name}' (${created.category}) di ${created.city}`,
          ipAddress: req.ip || 'unknown',
        });

        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },
  );

  app.put(
    '/api/locations/:id',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin', 'kontributor']),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateFeatureSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const id = String(req.params['id'] || '');
        const actor = req.authUser!;
        const updated = await spatialService.updateFeature(id, parsed.data, actor.email);

        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'SPATIAL_UPDATE',
          resource: `spatial_features/${id}`,
          status: 'success',
          details: `Memperbarui '${updated.name}'`,
          ipAddress: req.ip || 'unknown',
        });

        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  app.delete(
    '/api/locations/:id',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        const id = String(req.params['id'] || '');
        const actor = req.authUser!;
        const deleted = await spatialService.deleteFeature(id);

        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'SPATIAL_DELETE',
          resource: `spatial_features/${id}`,
          status: 'success',
          details: `Menghapus '${deleted.name}'`,
          ipAddress: req.ip || 'unknown',
        });

        res.json({ ok: true, deletedId: deleted.id });
      } catch (err) {
        next(err);
      }
    },
  );

  // === PGROUTING NAVIGATION & TURN-BY-TURN ===
  app.post('/api/routing/calculate', apiLimiter, async (req: AuthenticatedRequest, res, next) => {
    try {
      const parsed = calculateRouteSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
      }

      const route = await routingService.calculateRoute({
        origin: {
          lng: parsed.data.origin.lng,
          lat: parsed.data.origin.lat,
          label: parsed.data.origin.label,
        },
        destination: {
          lng: parsed.data.destination.lng,
          lat: parsed.data.destination.lat,
          label: parsed.data.destination.label,
        },
        mode: parsed.data.mode as RouteTravelMode,
      });

      res.setHeader('X-Cache', route.cacheHit ? 'HIT' : 'MISS');
      res.json(route);
    } catch (err) {
      next(err);
    }
  });

  // === EXPORT GEOJSON & SHAPEFILE ===
  app.get('/api/export/geojson', exportLimiter, async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
      const rawCat = typeof req.query['category'] === 'string' ? req.query['category'] : undefined;
      const category =
        rawCat && rawCat !== 'all' && CATEGORY_VALUES.includes(rawCat as SpatialCategory)
          ? (rawCat as SpatialCategory)
          : 'all';
      const province = typeof req.query['province'] === 'string' ? req.query['province'] : undefined;
      const bbox = parseBboxParam(req.query['bbox']);

      const { items } = await spatialService.searchLocations({
        q,
        category,
        province,
        bbox,
        limit: 250,
      });

      const geojson = spatialService.buildGeoJsonExport(items);

      recordAuditEvent({
        userId: req.authUser?.id || 'anonymous',
        userEmail: req.authUser?.email || 'anonymous',
        userRole: req.authUser?.role || 'anonymous',
        action: 'EXPORT_GEOJSON',
        resource: 'spatial_features',
        status: 'success',
        details: `Ekspor ${items.length} fitur ke GeoJSON`,
        ipAddress: req.ip || 'unknown',
      });

      res.setHeader('Content-Type', 'application/geo+json; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="nusantara-atlas.geojson"');
      res.send(JSON.stringify(geojson, null, 2));
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/export/shapefile', exportLimiter, async (req: AuthenticatedRequest, res, next) => {
    try {
      const q = typeof req.query['q'] === 'string' ? req.query['q'] : undefined;
      const rawCat = typeof req.query['category'] === 'string' ? req.query['category'] : undefined;
      const category =
        rawCat && rawCat !== 'all' && CATEGORY_VALUES.includes(rawCat as SpatialCategory)
          ? (rawCat as SpatialCategory)
          : 'all';
      const province = typeof req.query['province'] === 'string' ? req.query['province'] : undefined;
      const bbox = parseBboxParam(req.query['bbox']);

      const { items } = await spatialService.searchLocations({
        q,
        category,
        province,
        bbox,
        limit: 250,
      });

      const zipBuf = await buildShapefileZipBuffer(items);

      recordAuditEvent({
        userId: req.authUser?.id || 'anonymous',
        userEmail: req.authUser?.email || 'anonymous',
        userRole: req.authUser?.role || 'anonymous',
        action: 'EXPORT_SHAPEFILE',
        resource: 'spatial_features',
        status: 'success',
        details: `Ekspor ${items.length} fitur ke Shapefile (.zip)`,
        ipAddress: req.ip || 'unknown',
      });

      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="nusantara-atlas-shapefile.zip"',
      );
      res.send(zipBuf);
    } catch (err) {
      next(err);
    }
  });

  // === ADMIN & MONITORING ===
  app.get(
    '/api/admin/users',
    apiLimiter,
    requireRole(['admin']),
    (_req, res) => {
      res.json({ users: listUsers() });
    },
  );

  app.post(
    '/api/admin/users',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin']),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = createUserByAdminSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const created = createLocalUserByAdmin({
          name: parsed.data.name,
          email: parsed.data.email,
          role: parsed.data.role as UserRole,
          password: parsed.data.password,
        });
        const actor = req.authUser!;
        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'USER_CREATE',
          resource: `users/${created.id}`,
          status: 'success',
          details: `Menambahkan akun ${created.email} sebagai ${created.role}`,
          ipAddress: req.ip || 'unknown',
        });
        res.status(201).json(created);
      } catch (err) {
        next(err);
      }
    },
  );

  app.patch(
    '/api/admin/users/:id',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin']),
    (req: AuthenticatedRequest, res, next) => {
      try {
        const parsed = updateUserSchema.safeParse(req.body);
        if (!parsed.success) {
          throw new ValidationError(parsed.error.issues.map((i) => i.message).join('; '));
        }
        const targetId = String(req.params['id'] || '');
        const updated = updateUserRoleAndStatus(targetId, {
          role: parsed.data.role as UserRole | undefined,
          isActive: parsed.data.isActive,
        });

        const actor = req.authUser!;
        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'USER_ROLE_UPDATE',
          resource: `users/${targetId}`,
          status: 'success',
          details: `Role -> ${updated.role}, Aktif -> ${updated.isActive}`,
          ipAddress: req.ip || 'unknown',
        });

        res.json(updated);
      } catch (err) {
        next(err);
      }
    },
  );

  app.get(
    '/api/admin/audit-logs',
    apiLimiter,
    requireRole(['admin']),
    (req, res) => {
      const limit = req.query['limit'] ? Number(req.query['limit']) : 100;
      const action = typeof req.query['action'] === 'string' ? req.query['action'] : undefined;
      res.json({ logs: getAuditLogs({ limit, action }) });
    },
  );

  app.get(
    '/api/admin/cache/stats',
    apiLimiter,
    requireRole(['admin', 'kontributor']),
    async (_req, res, next) => {
      try {
        const stats = await cacheService.getStats();
        res.json(stats);
      } catch (err) {
        next(err);
      }
    },
  );

  app.post(
    '/api/admin/cache/flush',
    apiLimiter,
    requireOriginForCookieMutation,
    requireRole(['admin']),
    async (req: AuthenticatedRequest, res, next) => {
      try {
        await cacheService.flushAll();
        const actor = req.authUser!;
        recordAuditEvent({
          userId: actor.id,
          userEmail: actor.email,
          userRole: actor.role,
          action: 'CACHE_FLUSH',
          resource: 'redis_cache',
          status: 'success',
          details: 'Seluruh cache tile MVT & pencarian dibersihkan',
          ipAddress: req.ip || 'unknown',
        });
        res.json({ ok: true, message: 'Cache berhasil dibersihkan.' });
      } catch (err) {
        next(err);
      }
    },
  );

  // API 404 fallback before central errorHandler
  app.use('/api', (_req, res) => {
    res.status(404).json({
      error: 'Endpoint API tidak ditemukan.',
      code: 'API_NOT_FOUND',
    });
  });

  app.use(errorHandler);
  return app;
}
