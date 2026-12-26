import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl';
import {
  ChevronDown,
  ChevronUp,
  Compass,
  Download,
  Eye,
  EyeOff,
  Filter,
  Layers,
  List,
  MapPin,
  Maximize2,
  Minimize2,
  Navigation,
  Route,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type {
  RouteCalculationResult,
  RouteStepInstruction,
  RouteTravelMode,
  RouteWaypoint,
  SpatialCategory,
  SpatialFeatureRecord,
} from '../../shared/types.ts';
import { CATEGORY_COLORS, CATEGORY_LABELS_ID } from '../../shared/types.ts';
import {
  INDONESIA_CITY_PRESETS,
  type CityPreset,
} from '../data/indonesiaBasemap.ts';
import {
  RoutingPanel,
  formatDistanceId,
  formatDurationId,
} from './RoutingPanel.tsx';

export type MapThemePreset = 'atlas_light' | 'topo_nusantara' | 'carto_contrast' | 'night_ops';

interface StylePalette {
  label: string;
  sea: string;
  land: string;
  landStroke: string;
  coastline: string;
  coastHalo: string;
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
    coastline: '#0284C7',
    coastHalo: '#7DD3FC',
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
    coastline: '#0369A1',
    coastHalo: '#93C5FD',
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
    coastline: '#1E40AF',
    coastHalo: '#93C5FD',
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
    coastline: '#38BDF8',
    coastHalo: '#0369A1',
    green: '#065F46',
    road: '#94A3B8',
    building: '#38BDF8',
    text: '#F8FAFC',
    textHalo: '#0F172A',
  },
};

export interface LayerVisibilityState {
  coastlines: boolean;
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

const EMPTY_ROUTE_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

function buildMapStyle(
  palette: StylePalette,
  categoryFilter: SpatialCategory | 'all',
  extrusionScale: number,
  visibility: LayerVisibilityState,
  routeGeoJson: GeoJSON.FeatureCollection,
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
      nusantara_mvt: {
        type: 'vector',
        tiles: [tileUrl],
        minzoom: 0,
        maxzoom: 22,
      },
      nusantara_route: {
        type: 'geojson',
        data: routeGeoJson,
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
        id: 'mvt-coastline-halo',
        type: 'line',
        source: 'nusantara_mvt',
        'source-layer': 'land_polygons',
        minzoom: 8,
        layout: {
          visibility: visibility.coastlines ? 'visible' : 'none',
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.coastHalo,
          'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.5, 15, 6, 22, 10],
          'line-opacity': 0.28,
        },
      },
      {
        id: 'mvt-land-polygons',
        type: 'fill',
        source: 'nusantara_mvt',
        'source-layer': 'land_polygons',
        paint: {
          'fill-color': palette.land,
          'fill-outline-color': palette.landStroke,
        },
      },
      {
        id: 'mvt-coastlines-land',
        type: 'line',
        source: 'nusantara_mvt',
        'source-layer': 'land_polygons',
        layout: {
          visibility: visibility.coastlines ? 'visible' : 'none',
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.coastline,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.75, 10, 1.25, 16, 2.0, 22, 2.8],
          'line-opacity': 0.88,
        },
      },
      {
        id: 'mvt-coastlines-osm',
        type: 'line',
        source: 'nusantara_mvt',
        'source-layer': 'coastlines',
        layout: {
          visibility: visibility.coastlines ? 'visible' : 'none',
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': palette.coastline,
          'line-width': ['interpolate', ['linear'], ['zoom'], 4, 0.75, 10, 1.25, 16, 2.0, 22, 2.8],
          'line-opacity': 0.92,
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
        id: 'route-casing',
        type: 'line',
        source: 'nusantara_route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#1E3A8A',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 6, 13, 9, 17, 11],
          'line-opacity': 0.9,
        },
      },
      {
        id: 'route-line',
        type: 'line',
        source: 'nusantara_route',
        layout: {
          'line-cap': 'round',
          'line-join': 'round',
        },
        paint: {
          'line-color': '#3B82F6',
          'line-width': ['interpolate', ['linear'], ['zoom'], 5, 3.5, 13, 5.5, 17, 7],
          'line-opacity': 1,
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
  const routeMarkersRef = useRef<maplibregl.Marker[]>([]);
  const featuresRef = useRef<SpatialFeatureRecord[]>(features);
  const onSelectFeatureRef = useRef(onSelectFeature);

  featuresRef.current = features;
  onSelectFeatureRef.current = onSelectFeature;

  const [themePreset, setThemePreset] = useState<MapThemePreset>('atlas_light');
  const [extrusionScale, setExtrusionScale] = useState<number>(1.0);
  const [pitch, setPitch] = useState<number>(45);
  const [cameraHud, setCameraHud] = useState({ lng: 117.5, lat: -2.5, zoom: 4.3, bearing: 0 });
  const [showLayerPanel, setShowLayerPanel] = useState<boolean>(false);
  const [showMobileLayerSheet, setShowMobileLayerSheet] = useState<boolean>(false);
  const [isResultsOpen, setIsResultsOpen] = useState<boolean>(false);
  const [showFilters, setShowFilters] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true,
  );
  const [visibility, setVisibility] = useState<LayerVisibilityState>({
    coastlines: true,
    buildings_3d: true,
    poi: true,
    roads: true,
    green_spaces: true,
    labels: true,
  });

  // Routing & Turn-by-turn State
  const [isRoutePanelOpen, setIsRoutePanelOpen] = useState<boolean>(false);
  const [isMobileRouteSheetOpen, setIsMobileRouteSheetOpen] = useState<boolean>(false);
  const [routeOrigin, setRouteOrigin] = useState<RouteWaypoint | null>(null);
  const [routeDestination, setRouteDestination] = useState<RouteWaypoint | null>(null);
  const [travelMode, setTravelMode] = useState<RouteTravelMode>('car');
  const [routeResult, setRouteResult] = useState<RouteCalculationResult | null>(null);
  const [isCalculatingRoute, setIsCalculatingRoute] = useState<boolean>(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [pickRouteTarget, setPickRouteTarget] = useState<'origin' | 'destination' | null>(null);
  const [isLocatingGps, setIsLocatingGps] = useState<boolean>(false);
  const [activeStepIndex, setActiveStepIndex] = useState<number | null>(null);

  const pickRouteTargetRef = useRef<'origin' | 'destination' | null>(null);
  const pickCoordinateModeRef = useRef<boolean>(false);
  pickRouteTargetRef.current = pickRouteTarget;
  pickCoordinateModeRef.current = Boolean(pickCoordinateMode);

  const routeGeoJson = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!routeResult) return EMPTY_ROUTE_GEOJSON;
    return {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { mode: routeResult.mode },
          geometry: routeResult.geometry,
        },
      ],
    };
  }, [routeResult]);

  const routeGeoJsonRef = useRef<GeoJSON.FeatureCollection>(routeGeoJson);
  routeGeoJsonRef.current = routeGeoJson;

  const palette = STYLE_PALETTES[themePreset];
  const hasActiveFilter = Boolean(searchQuery.trim() || selectedCategory !== 'all' || selectedProvince);

  // Build style without regenerating styleSpec on every routeResult tweak so setData can update smoothly
  const styleSpec = useMemo(
    () => buildMapStyle(palette, selectedCategory, extrusionScale, visibility, routeGeoJsonRef.current),
    [palette, selectedCategory, extrusionScale, visibility],
  );

  // Initialize MapLibre GL JS on full-bleed viewport
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: styleSpec,
      center: [117.5, -2.5],
      zoom: 4.3,
      minZoom: 3.2,
      maxZoom: 22,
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
      if (pickRouteTargetRef.current || pickCoordinateModeRef.current) return;
      const feat = e.features?.[0];
      if (!feat) return;
      const id = String(feat.properties?.['id'] || feat.id || '');
      const matched = featuresRef.current.find((f) => f.id === id);
      if (matched) {
        onSelectFeatureRef.current(matched);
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

    const resizeObserver = new ResizeObserver(() => {
      map.resize();
    });
    resizeObserver.observe(containerRef.current);

    return () => {
      resizeObserver.disconnect();
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      routeMarkersRef.current.forEach((m) => m.remove());
      routeMarkersRef.current = [];
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Coordinate picker listener for Admin spatial creation OR Routing origin/destination map click
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const pickingActive = Boolean(pickCoordinateMode || pickRouteTarget);

    const handlePick = (e: maplibregl.MapMouseEvent) => {
      const lng = Number(e.lngLat.lng.toFixed(6));
      const lat = Number(e.lngLat.lat.toFixed(6));

      if (pickCoordinateMode && onPickCoordinate) {
        onPickCoordinate([lng, lat]);
        return;
      }

      if (pickRouteTarget === 'origin') {
        setRouteOrigin({
          lng,
          lat,
          label: `Titik Peta (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        });
        setPickRouteTarget(null);
        setRouteError(null);
        setIsMobileRouteSheetOpen(true);
      } else if (pickRouteTarget === 'destination') {
        setRouteDestination({
          lng,
          lat,
          label: `Titik Peta (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        });
        setPickRouteTarget(null);
        setRouteError(null);
        setIsMobileRouteSheetOpen(true);
      }
    };

    map.getCanvas().style.cursor = pickingActive ? 'crosshair' : '';
    map.on('click', handlePick);
    return () => {
      map.off('click', handlePick);
      map.getCanvas().style.cursor = '';
    };
  }, [pickCoordinateMode, onPickCoordinate, pickRouteTarget]);

  // Apply style updates cleanly while preserving current route polyline
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(styleSpec);
  }, [styleSpec]);

  // Push route polyline GeoJSON updates directly without style flicker
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const applyRouteSource = () => {
      const source = map.getSource('nusantara_route') as maplibregl.GeoJSONSource | undefined;
      if (source) {
        source.setData(routeGeoJson);
      }
    };
    if (map.isStyleLoaded()) {
      applyRouteSource();
    }
    map.once('styledata', applyRouteSource);
  }, [routeGeoJson, styleSpec]);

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
      el.setAttribute('aria-label', feat.name);
      const isSelected = selectedFeature?.id === feat.id;
      el.className = `w-3.5 h-3.5 rounded-full border-2 border-white shadow-sm transition-transform ${
        isSelected ? 'scale-150 ring-2 ring-blue-600' : 'hover:scale-125'
      }`;
      el.style.backgroundColor = CATEGORY_COLORS[feat.category];
      el.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (pickRouteTarget === 'origin') {
          setRouteOrigin({
            lng: feat.centroid[0],
            lat: feat.centroid[1],
            label: feat.name,
          });
          setPickRouteTarget(null);
          setIsMobileRouteSheetOpen(true);
          return;
        }
        if (pickRouteTarget === 'destination') {
          setRouteDestination({
            lng: feat.centroid[0],
            lat: feat.centroid[1],
            label: feat.name,
          });
          setPickRouteTarget(null);
          setIsMobileRouteSheetOpen(true);
          return;
        }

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
  }, [features, selectedFeature, onSelectFeature, pickRouteTarget]);

  // Render Origin (A), Destination (B), and active Step highlight markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    routeMarkersRef.current.forEach((m) => m.remove());
    routeMarkersRef.current = [];

    const makePin = (letter: string, bgClass: string, title: string) => {
      const el = document.createElement('div');
      el.title = title;
      el.className = `flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-xs font-bold text-white shadow-md ${bgClass}`;
      el.textContent = letter;
      return el;
    };

    if (routeOrigin) {
      const markerA = new maplibregl.Marker({
        element: makePin('A', 'bg-emerald-600', routeOrigin.label || 'Titik Awal'),
      })
        .setLngLat([routeOrigin.lng, routeOrigin.lat])
        .addTo(map);
      routeMarkersRef.current.push(markerA);
    }

    if (routeDestination) {
      const markerB = new maplibregl.Marker({
        element: makePin('B', 'bg-red-600', routeDestination.label || 'Titik Tujuan'),
      })
        .setLngLat([routeDestination.lng, routeDestination.lat])
        .addTo(map);
      routeMarkersRef.current.push(markerB);
    }

    if (routeResult && activeStepIndex !== null) {
      const step = routeResult.steps.find((s) => s.index === activeStepIndex);
      if (step) {
        const ringEl = document.createElement('div');
        ringEl.className =
          'h-5 w-5 rounded-full border-2 border-blue-600 bg-white shadow-md ring-4 ring-blue-500/30';
        const stepMarker = new maplibregl.Marker({ element: ringEl })
          .setLngLat(step.coordinate)
          .addTo(map);
        routeMarkersRef.current.push(stepMarker);
      }
    }
  }, [routeOrigin, routeDestination, routeResult, activeStepIndex]);

  // Calculate route automatically when origin, destination, and mode are ready
  useEffect(() => {
    if (!routeOrigin || !routeDestination) {
      setRouteResult(null);
      return;
    }

    let cancelled = false;
    const compute = async () => {
      setIsCalculatingRoute(true);
      setRouteError(null);
      setActiveStepIndex(null);
      try {
        const res = await fetch('/api/routing/calculate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            origin: routeOrigin,
            destination: routeDestination,
            mode: travelMode,
          }),
        });
        const body = (await res.json()) as RouteCalculationResult & { error?: string };
        if (!res.ok) {
          throw new Error(body.error || 'Gagal menghitung rute perjalanan.');
        }
        if (cancelled) return;
        setRouteResult(body);

        // Fit map bounds around route geometry
        const coords = body.geometry.coordinates;
        if (coords.length >= 2 && mapRef.current) {
          const bounds = new maplibregl.LngLatBounds(coords[0], coords[0]);
          for (const pt of coords) {
            bounds.extend(pt);
          }
          const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768;
          mapRef.current.fitBounds(bounds, {
            padding: isDesktop
              ? { top: 80, bottom: 80, left: 440, right: 320 }
              : { top: 90, bottom: 260, left: 40, right: 40 },
            pitch: 40,
            duration: 1000,
            maxZoom: 15.5,
          });
        }
      } catch (err) {
        if (!cancelled) {
          setRouteError(err instanceof Error ? err.message : 'Gagal menghitung rute.');
        }
      } finally {
        if (!cancelled) {
          setIsCalculatingRoute(false);
        }
      }
    };

    void compute();
    return () => {
      cancelled = true;
    };
  }, [routeOrigin, routeDestination, travelMode]);

  const requestGpsOrigin = useCallback((silentIfUnavailable = false) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      if (!silentIfUnavailable) {
        setRouteError('Peramban tidak mendukung layanan GPS. Gunakan Klik Peta atau Pilih Lokasi.');
      }
      return;
    }

    setIsLocatingGps(true);
    if (!silentIfUnavailable) {
      setRouteError(null);
    }

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setIsLocatingGps(false);
        const lng = Number(pos.coords.longitude.toFixed(6));
        const lat = Number(pos.coords.latitude.toFixed(6));
        setRouteOrigin({
          lng,
          lat,
          label: `Lokasi Saya (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
        });
        setRouteError(null);
      },
      (err) => {
        setIsLocatingGps(false);
        if (!silentIfUnavailable) {
          const msg =
            err.code === err.PERMISSION_DENIED
              ? 'Izin akses lokasi ditolak. Silakan gunakan Klik Peta atau Pilih Lokasi.'
              : 'Gagal memperoleh koordinat GPS perangkat. Silakan pilih titik awal manual.';
          setRouteError(msg);
        }
      },
      { enableHighAccuracy: true, timeout: 6500, maximumAge: 60000 },
    );
  }, []);

  const startRouteToFeature = (feat: SpatialFeatureRecord) => {
    setRouteDestination({
      lng: feat.centroid[0],
      lat: feat.centroid[1],
      label: feat.name,
    });
    setIsRoutePanelOpen(true);
    setIsMobileRouteSheetOpen(true);
    setIsResultsOpen(false);
    setShowMobileLayerSheet(false);
    onSelectFeature(null);
    setRouteError(null);

    if (!routeOrigin) {
      requestGpsOrigin(true);
    }
  };

  const setFeatureAsOrigin = (feat: SpatialFeatureRecord) => {
    setRouteOrigin({
      lng: feat.centroid[0],
      lat: feat.centroid[1],
      label: feat.name,
    });
    setIsRoutePanelOpen(true);
    setIsMobileRouteSheetOpen(true);
    setIsResultsOpen(false);
    setShowMobileLayerSheet(false);
    onSelectFeature(null);
    setRouteError(null);
  };

  const handleSwapEndpoints = () => {
    const prevOrigin = routeOrigin;
    const prevDest = routeDestination;
    setRouteOrigin(prevDest);
    setRouteDestination(prevOrigin);
  };

  const handleClearRoute = () => {
    setIsRoutePanelOpen(false);
    setIsMobileRouteSheetOpen(false);
    setRouteOrigin(null);
    setRouteDestination(null);
    setRouteResult(null);
    setRouteError(null);
    setPickRouteTarget(null);
    setActiveStepIndex(null);
  };

  const handleSelectStep = (step: RouteStepInstruction) => {
    setActiveStepIndex(step.index);
    mapRef.current?.flyTo({
      center: step.coordinate,
      zoom: Math.max(mapRef.current.getZoom(), 14.8),
      pitch: 52,
      duration: 750,
    });
  };

  // Fly to selected feature from floating/mobile results list
  const flyToFeature = (feat: SpatialFeatureRecord, closeSheetOnMobile = false) => {
    onSelectFeature(feat);
    if (closeSheetOnMobile) {
      setIsResultsOpen(false);
    }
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

  const handleSearchChange = (value: string) => {
    onSearchQueryChange(value);
    if (value.trim()) {
      setIsResultsOpen(true);
    }
  };

  const handleCategorySelect = (cat: SpatialCategory | 'all') => {
    onCategoryChange(cat);
    setIsResultsOpen(true);
  };

  const handleProvinceSelect = (prov: string) => {
    onProvinceChange(prov);
    setIsResultsOpen(true);
  };

  const renderLayerControlsBody = (includePresets = false) => (
    <div className="space-y-4 text-xs">
      {includePresets && (
        <div>
          <p className="mb-1.5 font-medium text-slate-700">Lompat ke Kota & Garis Pantai</p>
          <div className="flex flex-wrap gap-1.5">
            {INDONESIA_CITY_PRESETS.map((preset) => (
              <button
                key={preset.name}
                type="button"
                onClick={() => {
                  flyToPreset(preset);
                  setShowMobileLayerSheet(false);
                }}
                className="min-h-[38px] rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 whitespace-nowrap"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Theme Selector */}
      <div>
        <p className="mb-1.5 font-medium text-slate-700">Gaya Peta</p>
        <div className="grid grid-cols-2 gap-1.5">
          {(Object.keys(STYLE_PALETTES) as MapThemePreset[]).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setThemePreset(key)}
              className={`min-h-[40px] md:min-h-0 rounded-md border px-2.5 py-1.5 text-left font-medium transition-colors whitespace-nowrap truncate ${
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
              ['coastlines', 'Garis Pantai Kepulauan (Zoom 22)'],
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
              className="flex min-h-[44px] md:min-h-0 w-full items-center justify-between rounded-md px-2 py-1.5 text-slate-700 hover:bg-slate-50"
            >
              <span>{label}</span>
              {visibility[key] ? (
                <Eye className="h-4 w-4 md:h-3.5 md:w-3.5 text-blue-600" />
              ) : (
                <EyeOff className="h-4 w-4 md:h-3.5 md:w-3.5 text-slate-400" />
              )}
            </button>
          ))}
        </div>
      </div>

      {/* 3D Pitch & Extrusion Sliders */}
      <div className="space-y-2.5 border-t border-slate-100 pt-3">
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
          className="h-6 md:h-auto w-full accent-blue-600"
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
          className="h-6 md:h-auto w-full accent-blue-600"
        />
      </div>
    </div>
  );

  return (
    <div className="relative h-[calc(100dvh-56px)] md:h-[calc(100vh-64px)] w-full overflow-hidden bg-slate-100">
      {/* Full-Bleed MapLibre 3D Canvas */}
      <div ref={containerRef} className="h-full w-full" />

      {pickCoordinateMode && (
        <div className="pointer-events-none absolute top-20 left-1/2 z-30 w-[calc(100%-2rem)] max-w-md -translate-x-1/2 rounded-lg border border-blue-200 bg-white/95 px-4 py-2 text-center text-xs font-medium text-blue-900 shadow-sm backdrop-blur-sm">
          Mode Pilih Koordinat Aktif — Klik titik di peta untuk mengisi koordinat fitur baru
        </div>
      )}

      {pickRouteTarget && !pickCoordinateMode && (
        <div className="absolute top-20 left-1/2 z-30 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center justify-between gap-3 rounded-lg border border-blue-200 bg-white/95 px-4 py-2 text-xs font-medium text-blue-900 shadow-md backdrop-blur-sm">
          <span>
            {pickRouteTarget === 'origin'
              ? 'Klik titik awal perjalanan di peta'
              : 'Klik titik tujuan perjalanan di peta'}
          </span>
          <button
            type="button"
            onClick={() => setPickRouteTarget(null)}
            className="rounded px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-50"
          >
            Batal
          </button>
        </div>
      )}

      {/* Floating Search, Routing & Collapsible Results Stack (Top-Left over Map) */}
      <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 flex flex-col gap-2 md:right-auto md:w-[400px]">
        <div className="pointer-events-auto rounded-xl border border-slate-200 bg-white/95 p-2.5 shadow-md backdrop-blur-sm">
          <label htmlFor="spatial-search" className="sr-only">
            Cari lokasi di Indonesia
          </label>
          <div className="flex items-center gap-1.5">
            <div className="relative flex-1 min-w-0">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="spatial-search"
                type="text"
                value={searchQuery}
                onChange={(e) => handleSearchChange(e.target.value)}
                onFocus={() => {
                  if (searchQuery.trim() || features.length > 0) {
                    setIsResultsOpen(true);
                  }
                }}
                placeholder="Cari lokasi, kota, atau alamat..."
                className="min-h-[44px] md:min-h-[38px] w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pr-9 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  className="absolute top-1/2 right-1 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              aria-label="Tampilkan atau sembunyikan filter"
              className={`inline-flex min-h-[44px] min-w-[44px] md:min-h-[38px] md:min-w-[38px] shrink-0 items-center justify-center rounded-lg border transition-colors ${
                showFilters || selectedCategory !== 'all' || selectedProvince
                  ? 'border-blue-200 bg-blue-50 text-blue-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
              title="Filter wilayah & kategori"
            >
              <Filter className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !isRoutePanelOpen;
                setIsRoutePanelOpen(next);
                setIsMobileRouteSheetOpen(next);
                if (next) {
                  setIsResultsOpen(false);
                }
              }}
              aria-expanded={isRoutePanelOpen}
              aria-label="Buka perencana rute"
              className={`inline-flex min-h-[44px] min-w-[44px] md:min-h-[38px] md:min-w-[38px] shrink-0 items-center justify-center rounded-lg border transition-colors ${
                isRoutePanelOpen
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
              title="Navigasi & Rute"
            >
              <Route className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => {
                const next = !isResultsOpen;
                setIsResultsOpen(next);
                if (next) {
                  setIsRoutePanelOpen(false);
                  setIsMobileRouteSheetOpen(false);
                }
              }}
              aria-expanded={isResultsOpen}
              aria-label={isResultsOpen ? 'Tutup hasil pencarian' : 'Buka hasil pencarian'}
              className={`inline-flex min-h-[44px] md:min-h-[38px] shrink-0 items-center gap-1 rounded-lg border px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                isResultsOpen
                  ? 'border-blue-600 bg-blue-600 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              <span className="font-mono tabular-nums">{features.length}</span>
              <span className="hidden sm:inline">Hasil</span>
              {isResultsOpen ? (
                <ChevronUp className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" />
              )}
            </button>
          </div>

          {/* Collapsible Filter & Export Controls */}
          {showFilters && (
            <div className="mt-2.5 space-y-2.5 border-t border-slate-100 pt-2.5">
              <div className="flex items-center gap-1.5">
                <div className="flex min-h-[40px] md:min-h-[34px] flex-1 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1">
                  <select
                    aria-label="Filter Provinsi"
                    value={selectedProvince}
                    onChange={(e) => handleProvinceSelect(e.target.value)}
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
                  className="inline-flex min-h-[40px] md:min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  title="Unduh hasil filter sebagai GeoJSON"
                >
                  <Download className="h-3.5 w-3.5 text-blue-600" />
                  GeoJSON
                </button>
                <button
                  type="button"
                  onClick={onExportShapefile}
                  className="inline-flex min-h-[40px] md:min-h-[34px] shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  title="Unduh hasil filter sebagai Shapefile (.zip)"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" />
                  SHP
                </button>
              </div>

              {/* Horizontally Scrollable Category Filter Tabs */}
              <div className="flex gap-1.5 overflow-x-auto pb-0.5 md:flex-wrap">
                <button
                  type="button"
                  onClick={() => handleCategorySelect('all')}
                  className={`min-h-[36px] md:min-h-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
                    onClick={() => handleCategorySelect(cat.category)}
                    className={`min-h-[36px] md:min-h-0 rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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
          )}
        </div>

        {/* Desktop Routing & Turn-by-Turn Panel */}
        {isRoutePanelOpen && (
          <div className="pointer-events-auto hidden max-h-[calc(100vh-195px)] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur-sm md:flex">
            <RoutingPanel
              origin={routeOrigin}
              destination={routeDestination}
              travelMode={travelMode}
              onTravelModeChange={setTravelMode}
              onRequestGpsOrigin={() => requestGpsOrigin(false)}
              isLocatingGps={isLocatingGps}
              onStartPickOnMap={(target) =>
                setPickRouteTarget((prev) => (prev === target ? null : target))
              }
              pickTarget={pickRouteTarget}
              onSelectPresetLocation={(target, wp) => {
                if (target === 'origin') setRouteOrigin(wp);
                else setRouteDestination(wp);
                setRouteError(null);
              }}
              onSwapEndpoints={handleSwapEndpoints}
              onClearRoute={handleClearRoute}
              availableFeatures={features}
              routeResult={routeResult}
              isCalculating={isCalculatingRoute}
              routeError={routeError}
              activeStepIndex={activeStepIndex}
              onSelectStep={handleSelectStep}
              variant="desktop"
            />
          </div>
        )}

        {/* Desktop Collapsible Search Results Dropdown Card (with Rute button per row) */}
        {isResultsOpen && !isRoutePanelOpen && (
          <div className="pointer-events-auto hidden max-h-[48vh] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white/95 shadow-lg backdrop-blur-sm md:flex">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-3.5 py-2 text-xs">
              <div className="flex items-center gap-2 text-slate-700">
                <span className="font-semibold">
                  {isLoadingSearch ? 'Memuat fitur spasial...' : `${features.length} lokasi ditemukan`}
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={() => {
                      onSearchQueryChange('');
                      onCategoryChange('all');
                      onProvinceChange('');
                    }}
                    className="text-blue-600 hover:underline"
                  >
                    Reset
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setIsResultsOpen(false)}
                className="inline-flex items-center gap-1 rounded px-2 py-1 font-medium text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
                aria-label="Tutup daftar hasil pencarian"
              >
                <span>Tutup</span>
                <X className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="divide-y divide-slate-100 overflow-y-auto">
              {features.length === 0 ? (
                <div className="p-6 text-center">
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
                    <div
                      key={feat.id}
                      className={`flex items-center justify-between gap-2 px-3.5 py-2.5 transition-colors ${
                        active ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => flyToFeature(feat)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {feat.name}
                          </span>
                          {feat.heightMeters > 0 && (
                            <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                              {feat.heightMeters}m
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span style={{ color: CATEGORY_COLORS[feat.category] }} className="font-medium">
                            {CATEGORY_LABELS_ID[feat.category]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{feat.city}</span>
                          <span aria-hidden="true">·</span>
                          <span>{feat.province}</span>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => startRouteToFeature(feat)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs font-semibold text-blue-700 transition-colors hover:bg-blue-600 hover:text-white whitespace-nowrap"
                        title={`Rute ke ${feat.name}`}
                      >
                        <Navigation className="h-3 w-3" />
                        Rute
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>

      {/* Desktop Wide Quick City & Coastal Zoom 22 Jump Strip (Only on >= xl screens to prevent overlap) */}
      <div className="hidden xl:flex absolute top-3 left-[424px] z-10 max-w-[calc(100%-728px)] items-center gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white/95 p-1.5 shadow-sm backdrop-blur-sm">
        <Navigation className="ml-1.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
        {INDONESIA_CITY_PRESETS.slice(0, 9).map((preset) => (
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

      {/* Desktop Custom Layer & 3D Style Controls Panel (Top-Right) */}
      <div className="hidden md:block absolute top-3 right-3 z-10 w-72 rounded-xl border border-slate-200 bg-white/95 shadow-sm backdrop-blur-sm">
        <div className="flex items-center justify-between px-3.5 py-2.5">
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
          <div className="max-h-[calc(100vh-140px)] overflow-y-auto border-t border-slate-200 p-3.5">
            {renderLayerControlsBody(true)}
          </div>
        )}
      </div>

      {/* Mobile Layer & Style Trigger Button (Thumb-friendly 44x44 clear of NavigationControl) */}
      {!isResultsOpen && !selectedFeature && !showMobileLayerSheet && !isMobileRouteSheetOpen && (
        <button
          type="button"
          onClick={() => {
            setIsResultsOpen(false);
            setShowMobileLayerSheet(true);
          }}
          className="md:hidden fixed bottom-4 right-14 z-20 flex h-11 w-11 items-center justify-center rounded-xl border border-slate-200 bg-white/95 text-slate-700 shadow-md backdrop-blur-sm active:bg-slate-100"
          aria-label="Buka Kontrol Layer & Gaya 3D"
        >
          <Layers className="h-5 w-5 text-blue-600" />
        </button>
      )}

      {/* Mobile Reopen Route Summary Bar (when route active & sheet collapsed) */}
      {isRoutePanelOpen && !isMobileRouteSheetOpen && !isResultsOpen && !selectedFeature && !showMobileLayerSheet && (
        <button
          type="button"
          onClick={() => setIsMobileRouteSheetOpen(true)}
          className="md:hidden fixed bottom-4 left-3 z-20 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-blue-200 bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-md"
        >
          <Route className="h-4 w-4" />
          <span>
            {routeResult
              ? `${formatDurationId(routeResult.durationSeconds)} · ${formatDistanceId(routeResult.distanceMeters)}`
              : 'Buka Panel Rute'}
          </span>
          <ChevronUp className="h-3.5 w-3.5" />
        </button>
      )}

      {/* Mobile Reopen Results Floating Button (when results & route collapsed & no sheet open) */}
      {!isRoutePanelOpen && !isResultsOpen && !selectedFeature && !showMobileLayerSheet && (
        <button
          type="button"
          onClick={() => setIsResultsOpen(true)}
          className="md:hidden fixed bottom-4 left-3 z-20 inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-200 bg-white/95 px-3.5 py-2 text-xs font-semibold text-slate-800 shadow-md backdrop-blur-sm active:bg-slate-100"
        >
          <List className="h-4 w-4 text-blue-600" />
          <span>Hasil Pencarian ({features.length})</span>
          <ChevronUp className="h-3.5 w-3.5 text-slate-500" />
        </button>
      )}

      {/* Mobile Search Results Bottom Sheet (with Rute button per row) */}
      {isResultsOpen && !isRoutePanelOpen && (
        <div
          className="md:hidden fixed inset-x-0 bottom-0 z-30 flex max-h-[62dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl"
          role="region"
          aria-label="Daftar hasil pencarian lokasi"
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300" />
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
            <div>
              <p className="text-xs font-bold text-slate-900">
                {isLoadingSearch ? 'Memuat fitur spasial...' : `${features.length} Lokasi Ditemukan`}
              </p>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    onSearchQueryChange('');
                    onCategoryChange('all');
                    onProvinceChange('');
                  }}
                  className="text-[11px] font-medium text-blue-600"
                >
                  Reset filter aktif
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setIsResultsOpen(false)}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Tutup hasil pencarian"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="flex-1 divide-y divide-slate-100 overflow-y-auto pb-6">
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
                  <div
                    key={feat.id}
                    className={`flex min-h-[60px] items-center justify-between gap-2.5 px-4 py-3 transition-colors ${
                      active ? 'bg-blue-50/90' : 'active:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => flyToFeature(feat, true)}
                      className="min-w-0 flex-1 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {feat.name}
                        </span>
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

                    <button
                      type="button"
                      onClick={() => startRouteToFeature(feat)}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center gap-1 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-700 active:bg-blue-600 active:text-white whitespace-nowrap"
                      aria-label={`Rute ke ${feat.name}`}
                    >
                      <Navigation className="h-3.5 w-3.5" />
                      Rute
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Mobile Routing & Turn-by-Turn Bottom Sheet */}
      {isRoutePanelOpen && isMobileRouteSheetOpen && (
        <div
          className="md:hidden fixed inset-x-0 bottom-0 z-30 flex max-h-[62dvh] flex-col overflow-hidden rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl"
          role="region"
          aria-label="Panel navigasi rute dan petunjuk belokan"
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300" />
          <RoutingPanel
            origin={routeOrigin}
            destination={routeDestination}
            travelMode={travelMode}
            onTravelModeChange={setTravelMode}
            onRequestGpsOrigin={() => requestGpsOrigin(false)}
            isLocatingGps={isLocatingGps}
            onStartPickOnMap={(target) => {
              setPickRouteTarget((prev) => (prev === target ? null : target));
              setIsMobileRouteSheetOpen(false);
            }}
            pickTarget={pickRouteTarget}
            onSelectPresetLocation={(target, wp) => {
              if (target === 'origin') setRouteOrigin(wp);
              else setRouteDestination(wp);
              setRouteError(null);
            }}
            onSwapEndpoints={handleSwapEndpoints}
            onClearRoute={handleClearRoute}
            availableFeatures={features}
            routeResult={routeResult}
            isCalculating={isCalculatingRoute}
            routeError={routeError}
            activeStepIndex={activeStepIndex}
            onSelectStep={handleSelectStep}
            variant="mobile"
            onCollapseMobile={() => setIsMobileRouteSheetOpen(false)}
          />
        </div>
      )}

      {/* Mobile Layer & City Preset Bottom Sheet */}
      {showMobileLayerSheet && (
        <div
          className="md:hidden fixed inset-x-0 bottom-0 z-40 flex max-h-[75dvh] flex-col rounded-t-2xl border-t border-slate-200 bg-white shadow-2xl"
          role="dialog"
          aria-label="Kontrol Layer dan Gaya 3D"
        >
          <div className="mx-auto mt-2.5 h-1.5 w-10 shrink-0 rounded-full bg-slate-300" />
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2">
            <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
              <Layers className="h-4 w-4 text-blue-600" />
              <span>Kontrol Layer & Gaya 3D</span>
            </div>
            <button
              type="button"
              onClick={() => setShowMobileLayerSheet(false)}
              className="flex h-11 w-11 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Tutup kontrol layer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <div className="overflow-y-auto p-4 pb-8">{renderLayerControlsBody(true)}</div>
        </div>
      )}

      {/* Selected Feature Detail Drawer (Desktop Bottom-Left Card / Mobile Bottom Sheet with Rute CTA) */}
      {selectedFeature && (
        <div className="fixed inset-x-0 bottom-0 z-40 rounded-t-2xl border-t border-slate-200 bg-white px-4 pt-2 pb-6 shadow-2xl md:absolute md:inset-x-auto md:bottom-10 md:left-3 md:z-20 md:w-80 md:rounded-xl md:border md:bg-white/95 md:p-4 md:shadow-md md:backdrop-blur-sm">
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-slate-300 md:hidden" />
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
              className="flex h-10 w-10 md:h-7 md:w-7 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700"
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

          {/* Direct Routing Buttons for Clicked Point / Building */}
          <div className="mt-3.5 flex items-center gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => startRouteToFeature(selectedFeature)}
              className="inline-flex min-h-[44px] md:min-h-[36px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-700 whitespace-nowrap"
            >
              <Navigation className="h-3.5 w-3.5" />
              Rute ke Sini
            </button>
            <button
              type="button"
              onClick={() => setFeatureAsOrigin(selectedFeature)}
              className="inline-flex min-h-[44px] md:min-h-[36px] items-center justify-center rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
            >
              Jadikan Asal
            </button>
          </div>
        </div>
      )}

      {/* Coordinate Telemetry Bar (Desktop only so mobile bottom viewport stays clean) */}
      <div className="pointer-events-none hidden md:block absolute right-14 bottom-2 z-10 rounded-md border border-slate-200 bg-white/90 px-2.5 py-1 font-mono text-[11px] text-slate-600 shadow-xs tabular-nums">
        Lat {cameraHud.lat} · Lng {cameraHud.lng} · Zoom {cameraHud.zoom} · Pitch {pitch}°
      </div>
    </div>
  );
}
