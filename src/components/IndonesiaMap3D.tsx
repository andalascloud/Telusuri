import { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import {
  Compass,
  Download,
  Eye,
  EyeOff,
  Filter,
  Layers,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  SpatialCategory,
  SpatialFeatureRecord,
  SpatialLayerType,
} from '../../shared/types.ts';
import { CATEGORY_COLORS, CATEGORY_LABELS_ID } from '../../shared/types.ts';
import {
  INDONESIA_ARCHIPELAGO_GEOJSON,
  INDONESIA_CITY_PRESETS,
  type CityPreset,
} from '../data/indonesiaBasemap.ts';

export type MapThemePreset = 'atlas_light' | 'topo_nusantara' | 'carto_contrast' | 'night_ops';

interface StylePalette {
  label: string;
  sea: string;
  land: string;
  landStroke: string;
  green: string;
  road: string;
  building: string;
  text: string;
  textHalo: string;
}

const STYLE_PALETTES: Record<MapThemePreset, StylePalette> = {
  atlas_light: {
    label: 'Atlas Terang',
    sea: '#E0F2FE',
    land: '#F8FAFC',
    landStroke: '#94A3B8',
    green: '#BBF7D0',
    road: '#64748B',
    building: '#2563EB',
    text: '#0F172A',
    textHalo: '#FFFFFF',
  },
  topo_nusantara: {
    label: 'Topografi Nusantara',
    sea: '#DBEAFE',
    land: '#F4F7F2',
    landStroke: '#64748B',
    green: '#86EFAC',
    road: '#D97706',
    building: '#0F766E',
    text: '#1E293B',
    textHalo: '#FFFFFF',
  },
  carto_contrast: {
    label: 'Kontras Kartografi',
    sea: '#E2E8F0',
    land: '#FFFFFF',
    landStroke: '#475569',
    green: '#A7F3D0',
    road: '#334155',
    building: '#1D4ED8',
    text: '#020617',
    textHalo: '#FFFFFF',
  },
  night_ops: {
    label: 'Peta Malam',
    sea: '#0B1324',
    land: '#1E293B',
    landStroke: '#475569',
    green: '#065F46',
    road: '#94A3B8',
    building: '#38BDF8',
    text: '#F8FAFC',
    textHalo: '#0F172A',
  },
};

export interface LayerVisibilityState {
  buildings_3d: boolean;
  poi: boolean;
  roads: boolean;
  green_spaces: boolean;
  labels: boolean;
}

interface IndonesiaMap3DProps {
  features: SpatialFeatureRecord[];
  selectedFeature: SpatialFeatureRecord | null;
  onSelectFeature: (feature: SpatialFeatureRecord | null) => void;
  searchQuery: string;
  onSearchQueryChange: (q: string) => void;
  selectedCategory: SpatialCategory | 'all';
  onCategoryChange: (cat: SpatialCategory | 'all') => void;
  selectedProvince: string;
  onProvinceChange: (prov: string) => void;
  provinces: string[];
  categorySummary: Array<{ category: SpatialCategory; label: string; count: number }>;
  onExportGeoJson: () => void;
  onExportShapefile: () => void;
  isLoadingSearch: boolean;
  pickCoordinateMode?: boolean;
  onPickCoordinate?: (lngLat: [number, number]) => void;
}

function buildMapStyle(
  palette: StylePalette,
  categoryFilter: SpatialCategory | 'all',
  extrusionScale: number,
  visibility: LayerVisibilityState,
): StyleSpecification {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const tileUrl = `${origin}/api/tiles/{z}/{x}/{y}.pbf?category=${encodeURIComponent(categoryFilter)}`;

  const categoryColorExpr: maplibregl.ExpressionSpecification = [
    'match',
    ['get', 'category'],
    'pendidikan',
    CATEGORY_COLORS.pendidikan,
    'kesehatan',
    CATEGORY_COLORS.kesehatan,
    'transportasi',
    CATEGORY_COLORS.transportasi,
    'pemerintah',
    CATEGORY_COLORS.pemerintah,
    'komersial',
    CATEGORY_COLORS.komersial,
    'wisata',
    CATEGORY_COLORS.wisata,
    'infrastruktur',
    CATEGORY_COLORS.infrastruktur,
    'ruang_hijau',
    CATEGORY_COLORS.ruang_hijau,
    palette.building,
  ];

  return {
    version: 8,
    name: palette.label,
    sources: {
      archipelago: {
        type: 'geojson',
        data: INDONESIA_ARCHIPELAGO_GEOJSON,
      },
      nusantara_mvt: {
        type: 'vector',
        tiles: [tileUrl],
        minzoom: 0,
        maxzoom: 18,
      },
    },
    layers: [
      {
        id: 'background-sea',
        type: 'background',
        paint: {
          'background-color': palette.sea,
        },
      },
      {
        id: 'archipelago-land',
        type: 'fill',
        source: 'archipelago',
        paint: {
          'fill-color': palette.land,
          'fill-outline-color': palette.landStroke,
        },
      },
      {
        id: 'archipelago-coastline',
        type: 'line',
        source: 'archipelago',
        paint: {
          'line-color': palette.landStroke,
          'line-width': 1.2,
          'line-opacity': 0.75,
        },
      },
      {
        id: 'mvt-green-spaces',
        type: 'fill',
        source: 'nusantara_mvt',
        'source-layer': 'green_spaces',
        layout: {
          visibility: visibility.green_spaces ? 'visible' : 'none',
        },
        paint: {
          'fill-color': palette.green,
          'fill-opacity': 0.75,
          'fill-outline-color': '#10B981',
        },
      },
      {
        id: 'mvt-roads',
        type: 'line',
        source: 'nusantara_mvt',
        'source-layer': 'roads',
        layout: {
          visibility: visibility.roads ? 'visible' : 'none',
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.road,
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 1.5, 12, 3.5, 16, 6],
          'line-opacity': 0.88,
        },
      },
      {
        id: 'mvt-buildings-3d',
        type: 'fill-extrusion',
        source: 'nusantara_mvt',
        'source-layer': 'buildings_3d',
        layout: {
          visibility: visibility.buildings_3d ? 'visible' : 'none',
        },
        paint: {
          'fill-extrusion-color': categoryColorExpr,
          'fill-extrusion-height': [
            '*',
            ['coalesce', ['get', 'height'], 20],
            extrusionScale,
          ],
          'fill-extrusion-base': 0,
          'fill-extrusion-opacity': 0.88,
        },
      },
      {
        id: 'mvt-poi-circles',
        type: 'circle',
        source: 'nusantara_mvt',
        'source-layer': 'poi',
        layout: {
          visibility: visibility.poi ? 'visible' : 'none',
        },
        paint: {
          'circle-color': categoryColorExpr,
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, 4.5, 11, 7, 15, 9],
          'circle-stroke-width': 2,
          'circle-stroke-color': '#FFFFFF',
        },
      },
      {
        id: 'mvt-poi-labels',
        type: 'symbol',
        source: 'nusantara_mvt',
        'source-layer': 'poi',
        layout: {
          visibility: visibility.poi && visibility.labels ? 'visible' : 'none',
          'text-field': ['get', 'name'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 4, 10, 13, 12],
          'text-offset': [0, 1.3],
          'text-anchor': 'top',
          'text-max-width': 12,
        },
        paint: {
          'text-color': palette.text,
          'text-halo-color': palette.textHalo,
          'text-halo-width': 1.5,
        },
      },
      {
        id: 'mvt-buildings-labels',
        type: 'symbol',
        source: 'nusantara_mvt',
        'source-layer': 'buildings_3d',
        minzoom: 11,
        layout: {
          visibility: visibility.buildings_3d && visibility.labels ? 'visible' : 'none',
          'text-field': ['get', 'name'],
          'text-size': 11,
          'text-offset': [0, 1.1],
          'text-anchor': 'top',
          'text-max-width': 14,
        },
        paint: {
          'text-color': palette.text,
          'text-halo-color': palette.textHalo,
          'text-halo-width': 1.5,
        },
      },
    ],
  };
}

export function IndonesiaMap3D({
  features,
  selectedFeature,
  onSelectFeature,
  searchQuery,
  onSearchQueryChange,
  selectedCategory,
  onCategoryChange,
  selectedProvince,
  onProvinceChange,
  provinces,
  categorySummary,
  onExportGeoJson,
  onExportShapefile,
  isLoadingSearch,
  pickCoordinateMode,
  onPickCoordinate,
}: IndonesiaMap3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const markersRef = useRef<maplibregl.Marker[]>([]);

  const [themePreset, setThemePreset] = useState<MapThemePreset>('atlas_light');
  const [extrusionScale, setExtrusionScale] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(45);
  const [cameraHud, setCameraHud] = useState({ lng: 117.5, lat: -2.5, zoom: 4.3, bearing: 0 });
  const [showLayerPanel, setShowLayerPanel] = useState<boolean>(true);
  const [visibility, setVisibility] = useState<LayerVisibilityState>({
    buildings_3d: true,
    poi: true,
    roads: true,
    green_spaces: true,
    labels: true,
  });

  const palette = STYLE_PALETTES[themePreset];

  const styleSpec = useMemo(
    () => buildMapStyle(palette, selectedCategory, extrusionScale, visibility),
    [palette, selectedCategory, extrusionScale, visibility],
  );

  // Initialize MapLibre GL JS
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleSpec,
      center: [117.5, -2.5],
      zoom: 4.3,
      pitch: 45,
      bearing: 0,
      maxPitch: 75,
      attributionControl: false,
    });

    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'bottom-right');
    map.addControl(new maplibregl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    map.on('move', () => {
      const c = map.getCenter();
      setCameraHud({
        lng: Number(c.lng.toFixed(4)),
        lat: Number(c.lat.toFixed(4)),
        zoom: Number(map.getZoom().toFixed(2)),
        bearing: Math.round(map.getBearing()),
      });
      setPitch(Math.round(map.getPitch()));
    });

    const handleLayerClick = (e: maplibregl.MapLayerMouseEvent) => {
      const feat = e.features?.[0];
      if (!feat) return;
      const id = String(feat.properties?.['id'] || feat.id || '');
      const matched = features.find((f) => f.id === id);
      if (matched) {
        onSelectFeature(matched);
      }
    };

    map.on('click', 'mvt-buildings-3d', handleLayerClick);
    map.on('click', 'mvt-poi-circles', handleLayerClick);

    for (const layerId of ['mvt-buildings-3d', 'mvt-poi-circles']) {
      map.on('mouseenter', layerId, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        map.getCanvas().style.cursor = '';
      });
    }

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Coordinate picker listener for Admin spatial creation
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const handlePick = (e: maplibregl.MapMouseEvent) => {
      if (pickCoordinateMode && onPickCoordinate) {
        onPickCoordinate([
          Number(e.lngLat.lng.toFixed(6)),
          Number(e.lngLat.lat.toFixed(6)),
        ]);
      }
    };
    map.getCanvas().style.cursor = pickCoordinateMode ? 'crosshair' : '';
    map.on('click', handlePick);
    return () => {
      map.off('click', handlePick);
      map.getCanvas().style.cursor = '';
    };
  }, [pickCoordinateMode, onPickCoordinate]);

  // Apply style updates cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(styleSpec);
  }, [styleSpec]);

  // Sync filtered interactive markers for fast overview & direct click selection
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    for (const feat of features.slice(0, 60)) {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = feat.name;
      const isSelected = selectedFeature?.id === feat.id;
      el.className = `w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm transition-transform ${
        isSelected ? 'scale-150 ring-2 ring-blue-600' : 'hover:scale-125'
      }`;
      el.style.backgroundColor = CATEGORY_COLORS[feat.category];
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        onSelectFeature(feat);
        map.flyTo({
          center: feat.centroid,
          zoom: Math.max(map.getZoom(), 14.2),
          pitch: feat.geometryType === 'Polygon' ? 58 : 48,
          duration: 900,
        });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat(feat.centroid)
        .addTo(map);
      markersRef.current.push(marker);
    }
  }, [features, selectedFeature, onSelectFeature]);

  // Fly to selected feature when clicked from sidebar list
  const flyToFeature = (feat: SpatialFeatureRecord) => {
    onSelectFeature(feat);
    mapRef.current?.flyTo({
      center: feat.centroid,
      zoom: feat.geometryType === 'Polygon' ? 15.2 : 14.2,
      pitch: feat.geometryType === 'Polygon' ? 60 : 48,
      duration: 900,
    });
  };

  const flyToPreset = (preset: CityPreset) => {
    mapRef.current?.flyTo({
      center: [preset.lng, preset.lat],
      zoom: preset.zoom,
      pitch: preset.pitch,
      bearing: preset.bearing,
      duration: 1100,
    });
  };

  const toggleLayer = (key: keyof LayerVisibilityState) => {
    setVisibility((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const handlePitchSlider = (val: number) => {
    setPitch(val);
    mapRef.current?.easeTo({ pitch: val, duration: 150 });
  };

  return (
    <div className="relative flex h-[calc(100vh-64px)] w-full overflow-hidden bg-slate-100">
      {/* Left Explorer & Search Sidebar */}
      <aside className="z-10 flex w-80 shrink-0 flex-col border-r border-slate-200 bg-white lg:w-96">
        <div className="border-b border-slate-200 p-4">
          <label htmlFor="spatial-search" className="sr-only">
            Cari lokasi di Indonesia
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              id="spatial-search"
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchQueryChange(e.target.value)}
              placeholder="Cari lokasi, kota, atau alamat..."
              className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                aria-label="Hapus pencarian"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="mt-3 flex items-center gap-2">
            <div className="flex flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5">
              <Filter className="h-3.5 w-3.5 shrink-0 text-slate-500" />
              <select
                aria-label="Filter Provinsi"
                value={selectedProvince}
                onChange={(e) => onProvinceChange(e.target.value)}
                className="w-full bg-transparent text-xs font-medium text-slate-700 focus:outline-none"
              >
                <option value="">Seluruh Provinsi</option>
                {provinces.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={onExportGeoJson}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              title="Unduh hasil filter sebagai GeoJSON"
            >
              <Download className="h-3.5 w-3.5 text-blue-600" />
              GeoJSON
            </button>
            <button
              type="button"
              onClick={onExportShapefile}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
              title="Unduh hasil filter sebagai Shapefile (.zip)"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              SHP
            </button>
          </div>

          {/* Interactive Category Filter Tabs */}
          <div className="mt-3 flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => onCategoryChange('all')}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === 'all'
                  ? 'bg-blue-600 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              Semua
            </button>
            {categorySummary.map((cat) => (
              <button
                key={cat.category}
                type="button"
                onClick={() => onCategoryChange(cat.category)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  selectedCategory === cat.category
                    ? 'bg-blue-600 text-white'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Location Results List */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
          <span className="font-medium text-slate-700">
            {isLoadingSearch ? 'Memuat fitur spasial...' : `${features.length} lokasi ditemukan`}
          </span>
          <span className="font-mono tabular-nums">EPS:4326</span>
        </div>

        <div className="flex-1 divide-y divide-slate-100 overflow-y-auto">
          {features.length === 0 ? (
            <div className="p-8 text-center">
              <MapPin className="mx-auto mb-2 h-6 w-6 text-slate-300" />
              <p className="text-sm font-medium text-slate-700">Tidak ada lokasi yang cocok</p>
              <p className="mt-1 text-xs text-slate-500">
                Ubah kata kunci pencarian atau pilih kategori wilayah lain.
              </p>
            </div>
          ) : (
            features.map((feat) => {
              const active = selectedFeature?.id === feat.id;
              return (
                <button
                  key={feat.id}
                  type="button"
                  onClick={() => flyToFeature(feat)}
                  className={`w-full px-4 py-3 text-left transition-colors ${
                    active ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900">{feat.name}</span>
                    {feat.heightMeters > 0 && (
                      <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                        {feat.heightMeters}m
                      </span>
                    )}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                    <span style={{ color: CATEGORY_COLORS[feat.category] }} className="font-medium">
                      {CATEGORY_LABELS_ID[feat.category]}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{feat.city}</span>
                    <span aria-hidden="true">·</span>
                    <span>{feat.province}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </aside>

      {/* Main MapLibre 3D Canvas */}
      <div className="relative flex-1">
        <div ref={containerRef} className="h-full w-full" />

        {pickCoordinateMode && (
          <div className="pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-lg border border-blue-200 bg-white/95 px-4 py-2 text-xs font-medium text-blue-900 shadow-sm backdrop-blur-sm">
            Mode Pilih Koordinat Aktif — Klik titik di peta untuk mengisi koordinat fitur baru
          </div>
        )}

        {/* Quick City Jump Strip */}
        <div className="absolute top-4 left-4 z-10 flex max-w-[calc(100%-22rem)] flex-wrap items-center gap-1.5 rounded-lg border border-slate-200 bg-white/95 p-1.5 shadow-sm backdrop-blur-sm">
          <Navigation className="ml-1.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
          {INDONESIA_CITY_PRESETS.slice(0, 7).map((preset) => (
            <button
              key={preset.name}
              type="button"
              onClick={() => flyToPreset(preset)}
              className="rounded-md px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900 whitespace-nowrap shrink-0"
            >
              {preset.name}
            </button>
          ))}
        </div>

        {/* Custom Layer & 3D Style Controls Panel */}
        <div className="absolute top-4 right-4 z-10 w-72 rounded-lg border border-slate-200 bg-white/95 shadow-sm backdrop-blur-sm">
          <div className="flex items-center justify-between border-b border-slate-200 px-3.5 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
              <Layers className="h-4 w-4 text-blue-600" />
              <span>Kontrol Layer & Gaya 3D</span>
            </div>
            <button
              type="button"
              onClick={() => setShowLayerPanel((v) => !v)}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Toggle panel layer"
            >
              {showLayerPanel ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            </button>
          </div>

          {showLayerPanel && (
            <div className="space-y-3.5 p-3.5 text-xs">
              {/* Theme Selector */}
              <div>
                <p className="mb-1.5 font-medium text-slate-700">Gaya Peta</p>
                <div className="grid grid-cols-2 gap-1.5">
                  {(Object.keys(STYLE_PALETTES) as MapThemePreset[]).map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setThemePreset(key)}
                      className={`rounded-md border px-2 py-1.5 text-left font-medium transition-colors whitespace-nowrap truncate ${
                        themePreset === key
                          ? 'border-blue-600 bg-blue-50 text-blue-700'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {STYLE_PALETTES[key].label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Layer Toggles */}
              <div>
                <p className="mb-1.5 font-medium text-slate-700">Visibilitas Layer MVT</p>
                <div className="space-y-1">
                  {(
                    [
                      ['buildings_3d', 'Bangunan 3D (Extrusion)'],
                      ['poi', 'Titik Lokasi (POI)'],
                      ['roads', 'Jaringan Jalan & Jembatan'],
                      ['green_spaces', 'Ruang Terbuka Hijau'],
                      ['labels', 'Label Nama Lokasi'],
                    ] as Array<[keyof LayerVisibilityState, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleLayer(key)}
                      className="flex w-full items-center justify-between rounded-md px-2 py-1 text-slate-700 hover:bg-slate-50"
                    >
                      <span>{label}</span>
                      {visibility[key] ? (
                        <Eye className="h-3.5 w-3.5 text-blue-600" />
                      ) : (
                        <EyeOff className="h-3.5 w-3.5 text-slate-400" />
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* 3D Pitch & Extrusion Sliders */}
              <div className="space-y-2 border-t border-slate-100 pt-2.5">
                <div className="flex items-center justify-between text-slate-700">
                  <span className="flex items-center gap-1 font-medium">
                    <Compass className="h-3.5 w-3.5 text-slate-500" />
                    Kemiringan 3D (Pitch)
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">{pitch}°</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={75}
                  value={pitch}
                  onChange={(e) => handlePitchSlider(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />

                <div className="flex items-center justify-between text-slate-700">
                  <span className="flex items-center gap-1 font-medium">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-slate-500" />
                    Skala Tinggi 3D
                  </span>
                  <span className="font-mono tabular-nums text-slate-500">
                    {extrusionScale.toFixed(1)}x
                  </span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={3}
                  step={0.1}
                  value={extrusionScale}
                  onChange={(e) => setExtrusionScale(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            </div>
          )}
        </div>

        {/* Selected Feature Detail Drawer */}
        {selectedFeature && (
          <div className="absolute bottom-10 left-4 z-10 w-80 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-slate-900">{selectedFeature.name}</h3>
                <p className="mt-0.5 text-xs text-slate-500">
                  {CATEGORY_LABELS_ID[selectedFeature.category]} · {selectedFeature.city},{' '}
                  {selectedFeature.province}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectFeature(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Tutup detail"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-600">
              {selectedFeature.description || selectedFeature.address}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 text-xs">
              <div>
                <span className="block text-slate-400">Koordinat</span>
                <span className="font-mono text-slate-700 tabular-nums">
                  {selectedFeature.centroid[1].toFixed(3)}, {selectedFeature.centroid[0].toFixed(3)}
                </span>
              </div>
              <div>
                <span className="block text-slate-400">Tinggi 3D</span>
                <span className="font-mono text-slate-700 tabular-nums">
                  {selectedFeature.heightMeters} m
                </span>
              </div>
              <div>
                <span className="block text-slate-400">Sumber OSM</span>
                <span className="font-mono text-slate-700 truncate block">
                  {selectedFeature.osmId}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Coordinate Telemetry Bar */}
        <div className="pointer-events-none absolute right-14 bottom-2 z-10 rounded-md border border-slate-200 bg-white/90 px-2.5 py-1 font-mono text-[11px] text-slate-600 shadow-xs tabular-nums">
          Lat {cameraHud.lat} · Lng {cameraHud.lng} · Zoom {cameraHud.zoom} · Pitch {pitch}°
        </div>
      </div>
    </div>
  );
}
