export type UserRole = 'admin' | 'kontributor' | 'viewer';

export type SpatialCategory =
  | 'pendidikan'
  | 'kesehatan'
  | 'transportasi'
  | 'pemerintah'
  | 'komersial'
  | 'wisata'
  | 'infrastruktur'
  | 'ruang_hijau';

export type SpatialLayerType =
  | 'buildings_3d'
  | 'poi'
  | 'roads'
  | 'boundaries'
  | 'green_spaces'
  | 'water';

export type GeometryType = 'Point' | 'LineString' | 'Polygon';

export interface GeoJSONGeometry {
  type: GeometryType;
  coordinates: number[] | number[][] | number[][][];
}

export interface SpatialFeatureRecord {
  id: string;
  osmId: string;
  name: string;
  category: SpatialCategory;
  subcategory: string;
  layer: SpatialLayerType;
  geometryType: GeometryType;
  geometry: GeoJSONGeometry;
  centroid: [number, number]; // [lng, lat]
  heightMeters: number;
  levels: number;
  province: string;
  city: string;
  address: string;
  description: string;
  tags: Record<string, string | number | boolean>;
  updatedBy: string;
  updatedAt: string;
}

export interface UserAccount {
  id: string;
  googleSub?: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  lastLoginAt: string;
}

export interface AuditLogEntry {
  id: string;
  userId: string;
  userEmail: string;
  userRole: UserRole | 'system' | 'anonymous';
  action: string;
  resource: string;
  status: 'success' | 'denied' | 'error';
  details: string;
  ipAddress: string;
  createdAt: string;
}

export interface CacheStats {
  backend: 'redis' | 'memory_lru';
  hits: number;
  misses: number;
  keysCount: number;
  hitRatePercent: number;
  tileHits: number;
  searchHits: number;
}

export interface SystemHealthInfo {
  status: 'healthy' | 'degraded';
  storageMode: 'postgis' | 'local_spatial_fallback';
  cacheMode: 'redis' | 'memory_lru';
  oauthConfigured: boolean;
  totalFeatures: number;
  uptimeSeconds: number;
  timestamp: string;
}

export const CATEGORY_LABELS_ID: Record<SpatialCategory, string> = {
  pendidikan: 'Pendidikan',
  kesehatan: 'Kesehatan',
  transportasi: 'Transportasi',
  pemerintah: 'Pemerintah',
  komersial: 'Komersial',
  wisata: 'Wisata & Budaya',
  infrastruktur: 'Infrastruktur',
  ruang_hijau: 'Ruang Hijau',
};

export const CATEGORY_COLORS: Record<SpatialCategory, string> = {
  pendidikan: '#2563EB',
  kesehatan: '#DC2626',
  transportasi: '#D97706',
  pemerintah: '#4F46E5',
  komersial: '#0891B2',
  wisata: '#9333EA',
  infrastruktur: '#475569',
  ruang_hijau: '#059669',
};

export type RouteTravelMode = 'car' | 'motorcycle' | 'walking';

export type RouteManeuverType =
  | 'depart'
  | 'straight'
  | 'slight_left'
  | 'left'
  | 'sharp_left'
  | 'slight_right'
  | 'right'
  | 'sharp_right'
  | 'arrive';

export interface RouteWaypoint {
  lng: number;
  lat: number;
  label?: string;
}

export interface RouteStepInstruction {
  index: number;
  maneuver: RouteManeuverType;
  instruction: string;
  roadName: string;
  distanceMeters: number;
  durationSeconds: number;
  coordinate: [number, number];
}

export interface RouteCalculationResult {
  engine: 'pgrouting_postgis' | 'local_road_graph';
  mode: RouteTravelMode;
  origin: RouteWaypoint;
  destination: RouteWaypoint;
  distanceMeters: number;
  durationSeconds: number;
  geometry: {
    type: 'LineString';
    coordinates: [number, number][];
  };
  steps: RouteStepInstruction[];
  cacheHit: boolean;
}

export const TRAVEL_MODE_LABELS_ID: Record<RouteTravelMode, string> = {
  car: 'Mobil',
  motorcycle: 'Motor / Sepeda',
  walking: 'Jalan Kaki',
};
