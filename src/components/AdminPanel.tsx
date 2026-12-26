import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BookOpen,
  Database,
  Edit3,
  MapPin,
  Plus,
  RefreshCw,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type {
  AuditLogEntry,
  CacheStats,
  SpatialCategory,
  SpatialFeatureRecord,
  SystemHealthInfo,
  UserAccount,
  UserRole,
} from '../../shared/types.ts';
import { CATEGORY_LABELS_ID } from '../../shared/types.ts';
import { AuthLoginCard } from './AuthLoginCard.tsx';
import { DocsAndDockerView } from './DocsAndDockerView.tsx';

interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: UserRole;
}

interface AdminPanelProps {
  authUser: AuthUser | null;
  oauthConfigured: boolean;
  needsAdminBootstrap: boolean;
  onConnectGoogle: () => void;
  connectingOAuth: boolean;
  oauthError: string | null;
  onAuthSuccess: () => Promise<void>;
  features: SpatialFeatureRecord[];
  health: SystemHealthInfo | null;
  onRefreshFeatures: () => Promise<void>;
  onStartPickFromMap: () => void;
  pickedCoordinate: [number, number] | null;
  onClearPickedCoordinate: () => void;
  onNotify: (msg: string, isError?: boolean) => void;
}

type AdminTab = 'spatial' | 'users' | 'audit' | 'cache' | 'docs';

export function AdminPanel({
  authUser,
  oauthConfigured,
  needsAdminBootstrap,
  onConnectGoogle,
  connectingOAuth,
  oauthError,
  onAuthSuccess,
  features,
  health,
  onRefreshFeatures,
  onStartPickFromMap,
  pickedCoordinate,
  onClearPickedCoordinate,
  onNotify,
}: AdminPanelProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('spatial');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [loadingAdminData, setLoadingAdminData] = useState(false);

  // Spatial create/edit form state
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<SpatialCategory>('komersial');
  const [subcategory, setSubcategory] = useState('gedung');
  const [geometryType, setGeometryType] = useState<'Point' | 'Polygon'>('Polygon');
  const [lng, setLng] = useState('106.827153');
  const [lat, setLat] = useState('-6.175392');
  const [heightMeters, setHeightMeters] = useState('45');
  const [levels, setLevels] = useState('8');
  const [province, setProvince] = useState('DKI Jakarta');
  const [city, setCity] = useState('Jakarta Pusat');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [saving, setSaving] = useState(false);

  // Admin create-user form state
  const [newUserName, setNewUserName] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('kontributor');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);

  useEffect(() => {
    if (pickedCoordinate) {
      setLng(String(pickedCoordinate[0]));
      setLat(String(pickedCoordinate[1]));
      setShowForm(true);
      onClearPickedCoordinate();
    }
  }, [pickedCoordinate, onClearPickedCoordinate]);

  const canContribute = authUser?.role === 'admin' || authUser?.role === 'kontributor';
  const isAdmin = authUser?.role === 'admin';

  const loadAdminResources = useCallback(async () => {
    if (!authUser || !canContribute) return;
    setLoadingAdminData(true);
    try {
      const cacheRes = await fetch('/api/admin/cache/stats', { credentials: 'include' });
      if (cacheRes.ok) {
        setCacheStats((await cacheRes.json()) as CacheStats);
      }
      if (isAdmin) {
        const [usersRes, auditRes] = await Promise.all([
          fetch('/api/admin/users', { credentials: 'include' }),
          fetch('/api/admin/audit-logs?limit=80', { credentials: 'include' }),
        ]);
        if (usersRes.ok) {
          const data = (await usersRes.json()) as { users: UserAccount[] };
          setUsers(data.users);
        }
        if (auditRes.ok) {
          const data = (await auditRes.json()) as { logs: AuditLogEntry[] };
          setAuditLogs(data.logs);
        }
      }
    } catch {
      onNotify('Gagal memuat data administrasi.', true);
    } finally {
      setLoadingAdminData(false);
    }
  }, [authUser, canContribute, isAdmin, onNotify]);

  useEffect(() => {
    void loadAdminResources();
  }, [loadAdminResources]);

  const openCreateForm = () => {
    setEditingId(null);
    setName('');
    setCategory('komersial');
    setSubcategory('gedung');
    setGeometryType('Polygon');
    setLng('106.827153');
    setLat('-6.175392');
    setHeightMeters('45');
    setLevels('8');
    setProvince('DKI Jakarta');
    setCity('Jakarta Pusat');
    setAddress('');
    setDescription('');
    setShowForm(true);
  };

  const openEditForm = (feat: SpatialFeatureRecord) => {
    setEditingId(feat.id);
    setName(feat.name);
    setCategory(feat.category);
    setSubcategory(feat.subcategory);
    setGeometryType(feat.geometryType === 'Polygon' ? 'Polygon' : 'Point');
    setLng(String(feat.centroid[0]));
    setLat(String(feat.centroid[1]));
    setHeightMeters(String(feat.heightMeters));
    setLevels(String(feat.levels));
    setProvince(feat.province);
    setCity(feat.city);
    setAddress(feat.address);
    setDescription(feat.description);
    setShowForm(true);
  };

  const handleSaveFeature = async (e: React.FormEvent) => {
    e.preventDefault();
    const numLng = Number(lng);
    const numLat = Number(lat);
    if (!Number.isFinite(numLng) || !Number.isFinite(numLat)) {
      onNotify('Koordinat bujur dan lintang harus berupa angka valid.', true);
      return;
    }

    const coordinates =
      geometryType === 'Point'
        ? [numLng, numLat]
        : [
            [
              [numLng - 0.0005, numLat - 0.0005],
              [numLng + 0.0005, numLat - 0.0005],
              [numLng + 0.0005, numLat + 0.0005],
              [numLng - 0.0005, numLat + 0.0005],
              [numLng - 0.0005, numLat - 0.0005],
            ],
          ];

    setSaving(true);
    try {
      const url = editingId ? `/api/locations/${editingId}` : '/api/locations';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          category,
          subcategory,
          geometryType,
          coordinates,
          heightMeters: Number(heightMeters) || 0,
          levels: Number(levels) || 1,
          province,
          city,
          address,
          description,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(body.error || 'Gagal menyimpan fitur spasial');
      }
      setShowForm(false);
      onNotify(editingId ? 'Fitur spasial diperbarui & cache diinvalidasi.' : 'Fitur spasial baru ditambahkan ke peta.');
      await onRefreshFeatures();
      await loadAdminResources();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Terjadi kesalahan saat menyimpan.', true);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteFeature = async (id: string, featName: string) => {
    try {
      const res = await fetch(`/api/locations/${id}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal menghapus fitur');
      onNotify(`Fitur '${featName}' dihapus.`);
      await onRefreshFeatures();
      await loadAdminResources();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus fitur.', true);
    }
  };

  const handleUpdateUser = async (userId: string, role: UserRole, isActive: boolean) => {
    try {
      const res = await fetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role, isActive }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal mengubah pengguna');
      onNotify('Peran dan status pengguna diperbarui.');
      await loadAdminResources();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memperbarui pengguna.', true);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingUser(true);
    try {
      const res = await fetch('/api/admin/users', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newUserName,
          email: newUserEmail,
          role: newUserRole,
          password: newUserPassword,
        }),
      });
      const body = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal menambahkan pengguna');
      setNewUserName('');
      setNewUserEmail('');
      setNewUserPassword('');
      onNotify('Akun pengguna baru berhasil ditambahkan.');
      await loadAdminResources();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menambahkan pengguna.', true);
    } finally {
      setCreatingUser(false);
    }
  };

  const handleFlushCache = async () => {
    try {
      const res = await fetch('/api/admin/cache/flush', {
        method: 'POST',
        credentials: 'include',
      });
      const body = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) throw new Error(body.error || 'Gagal membersihkan cache');
      onNotify(body.message || 'Cache Redis & LRU dibersihkan.');
      await loadAdminResources();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal membersihkan cache.', true);
    }
  };

  if (!authUser) {
    return (
      <div className="mx-auto flex max-w-4xl flex-col items-center px-6 py-12">
        <AuthLoginCard
          oauthConfigured={oauthConfigured}
          needsAdminBootstrap={needsAdminBootstrap}
          onConnectGoogle={onConnectGoogle}
          connectingOAuth={connectingOAuth}
          oauthError={oauthError}
          onAuthSuccess={onAuthSuccess}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
      {/* Header & Top Metrics */}
      <div className="flex flex-col gap-4 border-b border-slate-200 pb-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Panel Manajemen Spasial & Sistem</h1>
          <p className="mt-1 text-sm text-slate-500">
            Masuk sebagai <span className="font-medium text-slate-800">{authUser.email}</span> · Peran{' '}
            <span className="font-semibold text-blue-700 uppercase">{authUser.role}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void loadAdminResources()}
            className="inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingAdminData ? 'animate-spin' : ''}`} />
            Muat Ulang
          </button>
          {canContribute && (
            <button
              type="button"
              onClick={openCreateForm}
              className="inline-flex min-h-[44px] md:min-h-0 items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Fitur Spasial
            </button>
          )}
        </div>
      </div>

      {/* Summary Metrics Strip */}
      <div className="mt-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Total Fitur Spasial</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {features.length}
          </p>
          <span className="mt-1 block text-xs text-slate-500">
            Mode: {health?.storageMode === 'postgis' ? 'PostGIS Aktif' : 'Fallback Spasial Lokal'}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Rasio Hit Cache</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {cacheStats ? `${cacheStats.hitRatePercent}%` : '—'}
          </p>
          <span className="mt-1 block text-xs text-slate-500">
            Mesin: {cacheStats?.backend === 'redis' ? 'Redis Cluster' : 'LRU Memori'}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Hit Vector Tile (MVT)</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {cacheStats?.tileHits ?? 0}
          </p>
          <span className="mt-1 block text-xs text-slate-500">
            Total kunci tersimpan: {cacheStats?.keysCount ?? 0}
          </span>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white p-4">
          <span className="text-xs font-medium text-slate-500">Pengguna & Audit</span>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {isAdmin ? users.length : 'Terbatas'}
          </p>
          <span className="mt-1 block text-xs text-slate-500">
            Log aktivitas tercatat: {auditLogs.length}
          </span>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="mt-6 flex gap-1.5 overflow-x-auto border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('spatial')}
          className={`inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'spatial'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-600 hover:bg-slate-100'
          }`}
        >
          <MapPin className="h-3.5 w-3.5" />
          Data Spasial
        </button>

        {isAdmin && (
          <>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className={`inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'users'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              Pengguna & Role
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('audit')}
              className={`inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
                activeTab === 'audit'
                  ? 'bg-blue-600 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-100'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              Log Audit Winston
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setActiveTab('cache')}
          className={`inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'cache'
              ? 'bg-blue-600 text-white'
              : 'bg-white text-slate-600 hover:bg-slate-100'
          }`}
        >
          <Database className="h-3.5 w-3.5" />
          Cache Redis & Performa
        </button>

        {isAdmin && (
          <button
            type="button"
            onClick={() => setActiveTab('docs')}
            className={`inline-flex min-h-[44px] md:min-h-0 shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === 'docs'
                ? 'bg-blue-600 text-white'
                : 'bg-white text-slate-600 hover:bg-slate-100'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            API, Swagger & Docker
          </button>
        )}
      </div>

      {/* Create / Edit Modal Drawer */}
      {showForm && (
        <form
          onSubmit={handleSaveFeature}
          className="mt-6 rounded-xl border border-slate-200 bg-white p-6"
        >
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h2 className="text-base font-bold text-slate-900">
              {editingId ? 'Sunting Fitur Spasial' : 'Tambah Fitur Spasial Baru'}
            </h2>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onStartPickFromMap}
                className="rounded-md border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
              >
                Pilih Koordinat di Peta
              </button>
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Batal
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="block text-xs font-medium text-slate-700">Nama Lokasi</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Menara Nusantara"
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as SpatialCategory)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                {(Object.keys(CATEGORY_LABELS_ID) as SpatialCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS_ID[cat]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Tipe Geometri</label>
              <select
                value={geometryType}
                onChange={(e) => setGeometryType(e.target.value as 'Point' | 'Polygon')}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              >
                <option value="Polygon">Polygon (Bangunan 3D)</option>
                <option value="Point">Point (Titik POI)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Bujur (Longitude)</label>
              <input
                required
                value={lng}
                onChange={(e) => setLng(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Lintang (Latitude)</label>
              <input
                required
                value={lat}
                onChange={(e) => setLat(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Tinggi 3D (Meter)</label>
              <input
                type="number"
                min={0}
                max={1000}
                value={heightMeters}
                onChange={(e) => setHeightMeters(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700">Provinsi</label>
              <input
                required
                value={province}
                onChange={(e) => setProvince(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Kota / Kabupaten</label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-700">Alamat Singkat</label>
              <input
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="mt-4">
            <label className="block text-xs font-medium text-slate-700">Deskripsi</label>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-600 px-5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              {saving ? 'Menyimpan...' : 'Simpan Fitur Spasial'}
            </button>
          </div>
        </form>
      )}

      {/* TAB 1: SPATIAL FEATURES TABLE */}
      {activeTab === 'spatial' && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-3 font-semibold">Nama Lokasi</th>
                <th className="px-4 py-3 font-semibold">Kategori</th>
                <th className="px-4 py-3 font-semibold">Wilayah</th>
                <th className="px-4 py-3 font-semibold text-right">Tinggi 3D</th>
                <th className="px-4 py-3 font-semibold">Koordinat</th>
                <th className="px-4 py-3 font-semibold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {features.map((feat) => (
                <tr key={feat.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{feat.name}</td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {CATEGORY_LABELS_ID[feat.category]} · {feat.geometryType}
                  </td>
                  <td className="px-4 py-2.5 text-slate-600">
                    {feat.city}, {feat.province}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums text-slate-700">
                    {feat.heightMeters} m
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                    {feat.centroid[1].toFixed(4)}, {feat.centroid[0].toFixed(4)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex items-center gap-2">
                      {canContribute && (
                        <button
                          type="button"
                          onClick={() => openEditForm(feat)}
                          className="rounded p-2.5 md:p-1 text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                          title="Sunting fitur"
                        >
                          <Edit3 className="h-4 w-4 md:h-3.5 md:w-3.5" />
                        </button>
                      )}
                      {isAdmin && (
                        <button
                          type="button"
                          onClick={() => void handleDeleteFeature(feat.id, feat.name)}
                          className="rounded p-2.5 md:p-1 text-slate-500 hover:bg-red-50 hover:text-red-600"
                          title="Hapus fitur"
                        >
                          <Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 2: USER ROLE MANAGEMENT */}
      {activeTab === 'users' && isAdmin && (
        <div className="mt-6 space-y-4">
          <form
            onSubmit={handleCreateUser}
            className="grid grid-cols-1 gap-3 rounded-lg border border-slate-200 bg-white p-4 md:grid-cols-5"
          >
            <input
              required
              minLength={2}
              value={newUserName}
              onChange={(e) => setNewUserName(e.target.value)}
              placeholder="Nama lengkap"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            />
            <input
              required
              type="email"
              value={newUserEmail}
              onChange={(e) => setNewUserEmail(e.target.value)}
              placeholder="email@instansi.id"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            />
            <select
              value={newUserRole}
              onChange={(e) => setNewUserRole(e.target.value as UserRole)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700"
            >
              <option value="kontributor">Kontributor</option>
              <option value="admin">Admin</option>
              <option value="viewer">Viewer</option>
            </select>
            <input
              required
              type="password"
              minLength={8}
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
              placeholder="Kata sandi (min 8)"
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-blue-600 focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingUser}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <UserPlus className="h-3.5 w-3.5" />
              {creatingUser ? 'Menyimpan...' : 'Tambah Akun'}
            </button>
          </form>

          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="px-4 py-3 font-semibold">Nama Pengguna</th>
                  <th className="px-4 py-3 font-semibold">Email</th>
                  <th className="px-4 py-3 font-semibold">Peran (RBAC)</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Login Terakhir</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-medium text-slate-900">{u.name}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{u.email}</td>
                    <td className="px-4 py-2.5">
                      <select
                        aria-label={`Ubah role untuk ${u.email}`}
                        value={u.role}
                        onChange={(e) =>
                          void handleUpdateUser(u.id, e.target.value as UserRole, u.isActive)
                        }
                        className="rounded border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700"
                      >
                        <option value="admin">Admin</option>
                        <option value="kontributor">Kontributor</option>
                        <option value="viewer">Viewer</option>
                      </select>
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => void handleUpdateUser(u.id, u.role, !u.isActive)}
                        className={`font-medium ${u.isActive ? 'text-emerald-700' : 'text-red-600'}`}
                      >
                        {u.isActive ? 'Aktif' : 'Dinonaktifkan'}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500">
                      {new Date(u.lastLoginAt).toLocaleString('id-ID')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WINSTON AUDIT LOGS */}
      {activeTab === 'audit' && isAdmin && (
        <div className="mt-6 overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="px-4 py-3 font-semibold">Waktu</th>
                <th className="px-4 py-3 font-semibold">Pengguna</th>
                <th className="px-4 py-3 font-semibold">Aksi</th>
                <th className="px-4 py-3 font-semibold">Sumber Daya</th>
                <th className="px-4 py-3 font-semibold">Detail</th>
                <th className="px-4 py-3 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {auditLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                    Belum ada peristiwa audit yang tercatat pada sesi ini.
                  </td>
                </tr>
              ) : (
                auditLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {new Date(log.createdAt).toLocaleTimeString('id-ID')}
                    </td>
                    <td className="px-4 py-2.5 text-slate-700">
                      {log.userEmail} · {log.userRole}
                    </td>
                    <td className="px-4 py-2.5 font-mono font-medium text-slate-900">
                      {log.action}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-slate-600">{log.resource}</td>
                    <td className="px-4 py-2.5 text-slate-600">{log.details}</td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        log.status === 'success' ? 'text-emerald-700' : 'text-red-600'
                      }`}
                    >
                      {log.status === 'success' ? 'Berhasil' : 'Ditolak'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* TAB 4: REDIS CACHE MANAGEMENT */}
      {activeTab === 'cache' && (
        <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Manajemen Cache Vector Tile & Pencarian
              </h2>
              <p className="mt-1 text-xs text-slate-500">
                Tile MVT (.pbf) dan hasil kueri pencarian disimpan di Redis (atau fallback LRU memori) untuk mempercepat muat peta secara bersamaan.
              </p>
            </div>
            {isAdmin && (
              <button
                type="button"
                onClick={() => void handleFlushCache()}
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
              >
                Bersihkan Seluruh Cache
              </button>
            )}
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 border-t border-slate-100 pt-5 md:grid-cols-5">
            <div>
              <span className="text-xs text-slate-500">Backend Aktif</span>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900">
                {cacheStats?.backend ?? 'memory_lru'}
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-500">Total Hit</span>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {cacheStats?.hits ?? 0}
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-500">Total Miss</span>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {cacheStats?.misses ?? 0}
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-500">Hit Pencarian</span>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {cacheStats?.searchHits ?? 0}
              </p>
            </div>
            <div>
              <span className="text-xs text-slate-500">Kunci Cache Aktif</span>
              <p className="mt-1 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {cacheStats?.keysCount ?? 0}
              </p>
            </div>
          </div>
        </div>
      )}
      {/* TAB 5: API, SWAGGER & DOCKER */}
      {activeTab === 'docs' && isAdmin && <DocsAndDockerView embedded />}
    </div>
  );
}
