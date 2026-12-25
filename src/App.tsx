import { useCallback, useEffect, useRef, useState } from 'react';
import { LogIn, LogOut } from 'lucide-react';
import type {
  SpatialCategory,
  SpatialFeatureRecord,
  SystemHealthInfo,
  UserRole,
} from '../shared/types.ts';
import { AdminPanel } from './components/AdminPanel.tsx';
import { AuthLoginCard } from './components/AuthLoginCard.tsx';
import { DocsAndDockerView } from './components/DocsAndDockerView.tsx';
import { IndonesiaMap3D } from './components/IndonesiaMap3D.tsx';
import { isTrustedOAuthOrigin } from './lib/oauthClient.ts';

type AppView = 'map' | 'admin' | 'docs';

interface AuthUser {
  id: string;
  email: string;
  name: string;
  avatarUrl?: string;
  role: UserRole;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('map');
  const [features, setFeatures] = useState<SpatialFeatureRecord[]>([]);
  const [selectedFeature, setSelectedFeature] = useState<SpatialFeatureRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<SpatialCategory | 'all'>('all');
  const [selectedProvince, setSelectedProvince] = useState('');
  const [provinces, setProvinces] = useState<string[]>([]);
  const [categorySummary, setCategorySummary] = useState<
    Array<{ category: SpatialCategory; label: string; count: number }>
  >([]);
  const [isLoadingSearch, setIsLoadingSearch] = useState(false);

  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [oauthConfigured, setOauthConfigured] = useState(false);
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [connectingOAuth, setConnectingOAuth] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [health, setHealth] = useState<SystemHealthInfo | null>(null);

  const [pickCoordinateMode, setPickCoordinateMode] = useState(false);
  const [pickedCoordinate, setPickedCoordinate] = useState<[number, number] | null>(null);
  const [toast, setToast] = useState<{ message: string; isError?: boolean } | null>(null);

  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const showToast = useCallback((message: string, isError = false) => {
    setToast({ message, isError });
    window.setTimeout(() => {
      setToast((curr) => (curr?.message === message ? null : curr));
    }, 4000);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchAuthStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/status', { credentials: 'include' });
      if (!res.ok) return;
      const data = (await res.json()) as {
        connected: boolean;
        user: AuthUser | null;
        oauthConfigured: boolean;
        needsAdminBootstrap?: boolean;
      };
      setAuthUser(data.user);
      setOauthConfigured(data.oauthConfigured);
      setNeedsAdminBootstrap(Boolean(data.needsAdminBootstrap));
    } catch {
      // Ignore transient check errors
    }
  }, []);

  const fetchHealthAndCategories = useCallback(async () => {
    try {
      const [healthRes, catRes] = await Promise.all([
        fetch('/api/health'),
        fetch('/api/locations/categories'),
      ]);
      if (healthRes.ok) {
        setHealth((await healthRes.json()) as SystemHealthInfo);
      }
      if (catRes.ok) {
        const data = (await catRes.json()) as {
          categories: Array<{ category: SpatialCategory; label: string; count: number }>;
          provinces: string[];
        };
        setCategorySummary(data.categories);
        setProvinces(data.provinces);
      }
    } catch {
      // Ignore initial metadata fetch failure
    }
  }, []);

  const fetchLocations = useCallback(async () => {
    setIsLoadingSearch(true);
    try {
      const params = new URLSearchParams();
      if (searchQuery.trim()) params.set('q', searchQuery.trim());
      if (selectedCategory !== 'all') params.set('category', selectedCategory);
      if (selectedProvince) params.set('province', selectedProvince);
      params.set('limit', '100');

      const res = await fetch(`/api/locations/search?${params.toString()}`);
      if (!res.ok) throw new Error('Gagal memuat data lokasi');
      const data = (await res.json()) as { items: SpatialFeatureRecord[] };
      setFeatures(data.items);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memuat peta lokasi', true);
    } finally {
      setIsLoadingSearch(false);
    }
  }, [searchQuery, selectedCategory, selectedProvince, showToast]);

  useEffect(() => {
    void fetchAuthStatus();
    void fetchHealthAndCategories();
  }, [fetchAuthStatus, fetchHealthAndCategories]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchLocations();
    }, 150);
    return () => window.clearTimeout(timer);
  }, [fetchLocations]);

  // Listen for Google OAuth2 popup completion message (strict exact same-origin check)
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnectingOAuth(false);
        setOauthError(null);
        setShowLoginModal(false);
        void fetchAuthStatus();
        showToast('Berhasil masuk melalui Google OAuth2.');
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnectingOAuth(false);
        setOauthError(String(event.data.error || 'Autentikasi gagal'));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [fetchAuthStatus, showToast, stopPolling]);

  const handleConnectGoogle = async () => {
    setOauthError(null);
    setConnectingOAuth(true);
    try {
      const response = await fetch('/api/auth/url', { credentials: 'include' });
      const data = (await response.json()) as { url?: string; error?: string };
      if (!response.ok || !data.url) {
        throw new Error(data.error || 'Gagal mendapatkan URL otorisasi Google');
      }

      const popup = window.open(data.url, 'oauth_popup', 'width=560,height=680');
      if (!popup) {
        setConnectingOAuth(false);
        setOauthError('Popup diblokir browser. Izinkan jendela popup untuk masuk dengan Google.');
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnectingOAuth(false);
        await fetchAuthStatus();
      }, 500);
    } catch (err) {
      setConnectingOAuth(false);
      setOauthError(err instanceof Error ? err.message : 'Gagal menghubungkan Google OAuth2');
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'include',
      });
      setAuthUser(null);
      await fetchAuthStatus();
      showToast('Anda telah keluar dari sesi.');
    } catch {
      showToast('Gagal keluar dari sesi.', true);
    }
  };

  const buildExportQueryString = () => {
    const params = new URLSearchParams();
    if (searchQuery.trim()) params.set('q', searchQuery.trim());
    if (selectedCategory !== 'all') params.set('category', selectedCategory);
    if (selectedProvince) params.set('province', selectedProvince);
    return params.toString();
  };

  const handleExportGeoJson = () => {
    const qs = buildExportQueryString();
    window.location.assign(`/api/export/geojson${qs ? `?${qs}` : ''}`);
    showToast('Mengunduh data spasial sebagai GeoJSON...');
  };

  const handleExportShapefile = () => {
    const qs = buildExportQueryString();
    window.location.assign(`/api/export/shapefile${qs ? `?${qs}` : ''}`);
    showToast('Menyiapkan arsip ESRI Shapefile (.zip)...');
  };

  const handleStartPickFromMap = () => {
    setPickCoordinateMode(true);
    setActiveView('map');
    showToast('Klik lokasi di peta untuk mengambil koordinat.');
  };

  const handlePickCoordinate = useCallback(
    (lngLat: [number, number]) => {
      setPickedCoordinate(lngLat);
      setPickCoordinateMode(false);
      setActiveView('admin');
      showToast(`Koordinat dipilih: ${lngLat[1]}, ${lngLat[0]}`);
    },
    [showToast],
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-8 border-b border-slate-200 bg-white px-6">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('map')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Nusantara Atlas
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium text-slate-600">
          <button
            type="button"
            onClick={() => setActiveView('map')}
            className={`transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'map'
                ? 'font-semibold text-blue-600 underline decoration-2 underline-offset-8'
                : 'hover:text-slate-900'
            }`}
          >
            Peta 3D
          </button>
          <button
            type="button"
            onClick={() => setActiveView('admin')}
            className={`transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'admin'
                ? 'font-semibold text-blue-600 underline decoration-2 underline-offset-8'
                : 'hover:text-slate-900'
            }`}
          >
            Panel Admin
          </button>
          <button
            type="button"
            onClick={() => setActiveView('docs')}
            className={`transition-colors whitespace-nowrap shrink-0 ${
              activeView === 'docs'
                ? 'font-semibold text-blue-600 underline decoration-2 underline-offset-8'
                : 'hover:text-slate-900'
            }`}
          >
            API & Docker
          </button>
          <a
            href="/api/docs"
            target="_blank"
            rel="noreferrer"
            className="hidden sm:inline-block transition-colors hover:text-slate-900 whitespace-nowrap shrink-0"
          >
            Swagger
          </a>
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center gap-3 shrink-0">
          {authUser ? (
            <div className="flex items-center gap-3">
              <span className="hidden md:inline text-xs font-medium text-slate-600 whitespace-nowrap">
                {authUser.name} · {authUser.role}
              </span>
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
              >
                <LogOut className="h-3.5 w-3.5" />
                Keluar
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowLoginModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap shrink-0"
            >
              <LogIn className="h-3.5 w-3.5" />
              Masuk
            </button>
          )}
        </div>
      </header>

      {/* Main Content View */}
      <main>
        {activeView === 'map' && (
          <IndonesiaMap3D
            features={features}
            selectedFeature={selectedFeature}
            onSelectFeature={setSelectedFeature}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            selectedCategory={selectedCategory}
            onCategoryChange={setSelectedCategory}
            selectedProvince={selectedProvince}
            onProvinceChange={setSelectedProvince}
            provinces={provinces}
            categorySummary={categorySummary}
            onExportGeoJson={handleExportGeoJson}
            onExportShapefile={handleExportShapefile}
            isLoadingSearch={isLoadingSearch}
            pickCoordinateMode={pickCoordinateMode}
            onPickCoordinate={handlePickCoordinate}
          />
        )}

        {activeView === 'admin' && (
          <AdminPanel
            authUser={authUser}
            oauthConfigured={oauthConfigured}
            needsAdminBootstrap={needsAdminBootstrap}
            onConnectGoogle={() => void handleConnectGoogle()}
            connectingOAuth={connectingOAuth}
            oauthError={oauthError}
            onAuthSuccess={async () => {
              await fetchAuthStatus();
              showToast('Berhasil masuk ke Nusantara Atlas.');
            }}
            features={features}
            health={health}
            onRefreshFeatures={async () => {
              await fetchLocations();
              await fetchHealthAndCategories();
            }}
            onStartPickFromMap={handleStartPickFromMap}
            pickedCoordinate={pickedCoordinate}
            onClearPickedCoordinate={() => setPickedCoordinate(null)}
            onNotify={showToast}
          />
        )}

        {activeView === 'docs' && <DocsAndDockerView />}
      </main>

      {/* Login Modal (Form Login + First-Run Admin Claim + Google OAuth2 Button) */}
      {showLoginModal && !authUser && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Masuk ke Nusantara Atlas"
        >
          <AuthLoginCard
            oauthConfigured={oauthConfigured}
            needsAdminBootstrap={needsAdminBootstrap}
            onConnectGoogle={() => void handleConnectGoogle()}
            connectingOAuth={connectingOAuth}
            oauthError={oauthError}
            onAuthSuccess={async () => {
              await fetchAuthStatus();
              showToast('Selamat datang! Sesi Anda telah aktif sebagai Admin.');
            }}
            onClose={() => setShowLoginModal(false)}
          />
        </div>
      )}

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-6 bottom-6 z-50 rounded-lg border px-4 py-2.5 text-xs font-medium shadow-md ${
            toast.isError
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-slate-200 bg-white text-slate-900'
          }`}
        >
          {toast.message}
        </div>
      )}
    </div>
  );
}
