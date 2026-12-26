import {
  ArrowUp,
  ArrowUpDown,
  Bike,
  Car,
  ChevronDown,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  Flag,
  Footprints,
  Loader2,
  LocateFixed,
  Navigation,
  Route,
  X,
} from 'lucide-react';
import type {
  RouteCalculationResult,
  RouteManeuverType,
  RouteStepInstruction,
  RouteTravelMode,
  RouteWaypoint,
  SpatialFeatureRecord,
} from '../../shared/types.ts';
import { TRAVEL_MODE_LABELS_ID } from '../../shared/types.ts';
import { INDONESIA_CITY_PRESETS } from '../data/indonesiaBasemap.ts';

interface RoutingPanelProps {
  origin: RouteWaypoint | null;
  destination: RouteWaypoint | null;
  travelMode: RouteTravelMode;
  onTravelModeChange: (mode: RouteTravelMode) => void;
  onRequestGpsOrigin: () => void;
  isLocatingGps: boolean;
  onStartPickOnMap: (target: 'origin' | 'destination') => void;
  pickTarget: 'origin' | 'destination' | null;
  onSelectPresetLocation: (target: 'origin' | 'destination', wp: RouteWaypoint) => void;
  onSwapEndpoints: () => void;
  onClearRoute: () => void;
  availableFeatures: SpatialFeatureRecord[];
  routeResult: RouteCalculationResult | null;
  isCalculating: boolean;
  routeError: string | null;
  activeStepIndex: number | null;
  onSelectStep: (step: RouteStepInstruction) => void;
  variant: 'desktop' | 'mobile';
  onCollapseMobile?: () => void;
}

export function formatDistanceId(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return `${km >= 100 ? km.toFixed(0) : km.toFixed(1)} km`;
}

export function formatDurationId(seconds: number): string {
  if (seconds < 60) return '< 1 mnt';
  const totalMinutes = Math.round(seconds / 60);
  if (totalMinutes < 60) return `${totalMinutes} mnt`;
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} j ${mins} mnt` : `${hours} j`;
}

function ManeuverIcon({ type }: { type: RouteManeuverType }) {
  switch (type) {
    case 'depart':
      return <Navigation className="h-4 w-4 text-emerald-600" />;
    case 'arrive':
      return <Flag className="h-4 w-4 text-red-600" />;
    case 'left':
    case 'slight_left':
    case 'sharp_left':
      return <CornerUpLeft className="h-4 w-4 text-blue-600" />;
    case 'right':
    case 'slight_right':
    case 'sharp_right':
      return <CornerUpRight className="h-4 w-4 text-blue-600" />;
    default:
      return <ArrowUp className="h-4 w-4 text-slate-600" />;
  }
}

function ModeIcon({ mode }: { mode: RouteTravelMode }) {
  if (mode === 'car') return <Car className="h-3.5 w-3.5" />;
  if (mode === 'motorcycle') return <Bike className="h-3.5 w-3.5" />;
  return <Footprints className="h-3.5 w-3.5" />;
}

export function RoutingPanel({
  origin,
  destination,
  travelMode,
  onTravelModeChange,
  onRequestGpsOrigin,
  isLocatingGps,
  onStartPickOnMap,
  pickTarget,
  onSelectPresetLocation,
  onSwapEndpoints,
  onClearRoute,
  availableFeatures,
  routeResult,
  isCalculating,
  routeError,
  activeStepIndex,
  onSelectStep,
  variant,
  onCollapseMobile,
}: RoutingPanelProps) {
  const isMobile = variant === 'mobile';

  const handleSelectOption = (target: 'origin' | 'destination', value: string) => {
    if (!value) return;
    if (value.startsWith('feat:')) {
      const id = value.slice(5);
      const found = availableFeatures.find((f) => f.id === id);
      if (found) {
        onSelectPresetLocation(target, {
          lng: found.centroid[0],
          lat: found.centroid[1],
          label: found.name,
        });
      }
      return;
    }
    if (value.startsWith('city:')) {
      const cityName = value.slice(5);
      const preset = INDONESIA_CITY_PRESETS.find((p) => p.name === cityName);
      if (preset) {
        onSelectPresetLocation(target, {
          lng: preset.lng,
          lat: preset.lat,
          label: preset.name,
        });
      }
    }
  };

  return (
    <div className="flex h-full flex-col">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Route className="h-4 w-4 text-blue-600 shrink-0" />
          <div>
            <h2 className="text-xs font-bold text-slate-900">Navigasi & Rute Perjalanan</h2>
            {routeResult && (
              <p className="text-[11px] text-slate-500">
                {routeResult.engine === 'pgrouting_postgis' ? 'pgRouting PostGIS' : 'Graf Jalan Lokal'}
                {routeResult.cacheHit ? ' · Cache' : ''}
              </p>
            )}
          </div>
        </div>
        <div className="flex items-center gap-1">
          {isMobile && onCollapseMobile && (
            <button
              type="button"
              onClick={onCollapseMobile}
              className="flex h-10 w-10 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70"
              aria-label="Perkecil panel rute"
              title="Perkecil"
            >
              <ChevronDown className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClearRoute}
            className="flex h-10 w-10 md:h-7 md:w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
            aria-label="Tutup dan bersihkan rute"
            title="Bersihkan rute"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 space-y-3 overflow-y-auto p-3.5">
        {/* Waypoints Origin (A) & Destination (B) */}
        <div className="flex items-stretch gap-2">
          <div className="flex-1 space-y-2 min-w-0">
            {/* Origin Block */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-[10px] font-bold text-white">
                  A
                </span>
                <span className="truncate text-xs font-semibold text-slate-900">
                  {origin?.label || 'Pilih titik awal...'}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={onRequestGpsOrigin}
                  disabled={isLocatingGps}
                  className="inline-flex min-h-[36px] md:min-h-[28px] items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60 whitespace-nowrap"
                >
                  {isLocatingGps ? (
                    <Loader2 className="h-3 w-3 animate-spin text-blue-600" />
                  ) : (
                    <LocateFixed className="h-3 w-3 text-emerald-600" />
                  )}
                  GPS Saya
                </button>
                <button
                  type="button"
                  onClick={() => onStartPickOnMap('origin')}
                  className={`inline-flex min-h-[36px] md:min-h-[28px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    pickTarget === 'origin'
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  Klik Peta
                </button>
                <select
                  aria-label="Pilih titik awal dari daftar lokasi"
                  value=""
                  onChange={(e) => handleSelectOption('origin', e.target.value)}
                  className="min-h-[36px] md:min-h-[28px] flex-1 min-w-[110px] rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="">Pilih lokasi...</option>
                  <optgroup label="Lokasi Spasial">
                    {availableFeatures.slice(0, 35).map((f) => (
                      <option key={f.id} value={`feat:${f.id}`}>
                        {f.name} ({f.city})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Kota Utama">
                    {INDONESIA_CITY_PRESETS.map((p) => (
                      <option key={p.name} value={`city:${p.name}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>

            {/* Destination Block */}
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-2">
              <div className="flex items-center gap-2">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white">
                  B
                </span>
                <span className="truncate text-xs font-semibold text-slate-900">
                  {destination?.label || 'Pilih titik tujuan...'}
                </span>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onStartPickOnMap('destination')}
                  className={`inline-flex min-h-[36px] md:min-h-[28px] items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap ${
                    pickTarget === 'destination'
                      ? 'border-blue-600 bg-blue-600 text-white'
                      : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <Crosshair className="h-3 w-3" />
                  Klik Peta
                </button>
                <select
                  aria-label="Pilih titik tujuan dari daftar lokasi"
                  value=""
                  onChange={(e) => handleSelectOption('destination', e.target.value)}
                  className="min-h-[36px] md:min-h-[28px] flex-1 min-w-[130px] rounded-md border border-slate-200 bg-white px-1.5 py-1 text-[11px] font-medium text-slate-700 focus:border-blue-600 focus:outline-none"
                >
                  <option value="">Ganti tujuan...</option>
                  <optgroup label="Lokasi Spasial">
                    {availableFeatures.slice(0, 35).map((f) => (
                      <option key={f.id} value={`feat:${f.id}`}>
                        {f.name} ({f.city})
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Kota Utama">
                    {INDONESIA_CITY_PRESETS.map((p) => (
                      <option key={p.name} value={`city:${p.name}`}>
                        {p.name}
                      </option>
                    ))}
                  </optgroup>
                </select>
              </div>
            </div>
          </div>

          {/* Swap Direction Button */}
          <button
            type="button"
            onClick={onSwapEndpoints}
            disabled={!origin && !destination}
            className="flex w-10 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-40"
            aria-label="Tukar titik awal dan tujuan"
            title="Tukar arah (A ↔ B)"
          >
            <ArrowUpDown className="h-4 w-4" />
          </button>
        </div>

        {/* 3 Travel Mode Tabs */}
        <div className="grid grid-cols-3 gap-1 rounded-lg bg-slate-100 p-1">
          {(['car', 'motorcycle', 'walking'] as RouteTravelMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onTravelModeChange(mode)}
              className={`inline-flex min-h-[40px] md:min-h-[32px] items-center justify-center gap-1.5 rounded-md px-2 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                travelMode === mode
                  ? 'bg-white text-blue-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <ModeIcon mode={mode} />
              <span>{TRAVEL_MODE_LABELS_ID[mode]}</span>
            </button>
          ))}
        </div>

        {/* Error / Loading / Prompt States */}
        {routeError && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {routeError}
          </div>
        )}

        {isCalculating && (
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-600">
            <Loader2 className="h-4 w-4 animate-spin text-blue-600" />
            <span>Menghitung jalur pgRouting...</span>
          </div>
        )}

        {!isCalculating && !routeResult && (!origin || !destination) && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-600">
            Tentukan titik awal menggunakan <span className="font-semibold text-slate-800">GPS Saya</span>,{' '}
            <span className="font-semibold text-slate-800">Klik Peta</span>, atau pilih dari daftar lokasi untuk memulai navigasi.
          </div>
        )}

        {/* Route Summary + Turn-by-Turn Steps */}
        {routeResult && !isCalculating && (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-2.5">
              <div>
                <p className="font-mono text-base font-bold text-slate-900 tabular-nums">
                  {formatDurationId(routeResult.durationSeconds)}
                </p>
                <p className="text-[11px] text-slate-600">
                  Jarak tempuh{' '}
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatDistanceId(routeResult.distanceMeters)}
                  </span>
                  {travelMode !== 'car' && ' · Non-tol'}
                </p>
              </div>
              <div className="text-right text-[11px] text-slate-500">
                <span className="block font-medium text-blue-700">
                  {TRAVEL_MODE_LABELS_ID[routeResult.mode]}
                </span>
                <span className="font-mono tabular-nums">{routeResult.steps.length} langkah</span>
              </div>
            </div>

            {/* Turn-by-Turn Steps */}
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {routeResult.steps.map((step) => {
                const active = activeStepIndex === step.index;
                return (
                  <button
                    key={step.index}
                    type="button"
                    onClick={() => onSelectStep(step)}
                    className={`flex min-h-[48px] w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors ${
                      active ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-slate-100">
                      <ManeuverIcon type={step.maneuver} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold leading-snug text-slate-900">
                        {step.instruction}
                      </p>
                      {step.distanceMeters > 0 && (
                        <p className="mt-0.5 font-mono text-[11px] text-slate-500 tabular-nums">
                          {formatDistanceId(step.distanceMeters)} · {formatDurationId(step.durationSeconds)}
                        </p>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
