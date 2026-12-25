export const INDONESIA_ARCHIPELAGO_GEOJSON: GeoJSON.FeatureCollection = {
  type: 'FeatureCollection',
  features: [
    {
      type: 'Feature',
      properties: { name: 'Sumatera' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [95.3, 5.5], [97.5, 5.2], [99.6, 3.6], [102.2, 1.9], [104.1, 0.7],
          [104.9, -1.6], [105.9, -3.2], [105.8, -5.8], [104.4, -5.9], [102.2, -4.1],
          [100.3, -1.0], [98.4, 1.5], [96.2, 3.8], [95.3, 5.5],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Jawa' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [105.3, -6.1], [106.9, -6.0], [108.6, -6.7], [110.5, -6.9], [112.7, -7.1],
          [114.4, -7.8], [114.4, -8.7], [111.7, -8.3], [109.0, -7.8], [106.4, -7.4],
          [105.3, -6.7], [105.3, -6.1],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Bali & Nusa Tenggara' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[114.4, -8.2], [115.6, -8.3], [115.5, -8.8], [114.5, -8.6], [114.4, -8.2]]],
          [[[115.8, -8.3], [116.7, -8.3], [116.6, -8.9], [115.9, -8.8], [115.8, -8.3]]],
          [[[116.9, -8.4], [119.1, -8.4], [119.0, -9.0], [117.1, -9.0], [116.9, -8.4]]],
          [[[119.8, -8.4], [122.9, -8.3], [122.8, -8.8], [119.9, -8.8], [119.8, -8.4]]],
          [[[123.5, -9.6], [125.2, -9.0], [125.1, -9.6], [123.4, -10.3], [123.5, -9.6]]],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Kalimantan' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [108.9, 1.5], [111.8, 2.0], [114.9, 4.3], [117.9, 4.2], [118.9, 1.2],
          [117.5, -1.2], [116.2, -3.5], [114.5, -3.6], [111.6, -3.2], [109.9, -1.6],
          [108.9, 1.5],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Sulawesi' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [119.1, 1.3], [121.8, 1.2], [125.1, 1.6], [124.7, 0.4], [121.9, 0.3],
          [123.2, -1.1], [122.7, -4.4], [121.5, -4.8], [120.3, -2.9], [120.4, -5.5],
          [119.3, -5.4], [118.8, -2.7], [119.1, 1.3],
        ]],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Maluku' },
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [[[127.3, 1.9], [128.7, 1.4], [128.4, -0.3], [127.4, 0.1], [127.3, 1.9]]],
          [[[127.9, -2.8], [130.8, -3.2], [130.5, -3.8], [127.8, -3.5], [127.9, -2.8]]],
        ],
      },
    },
    {
      type: 'Feature',
      properties: { name: 'Papua' },
      geometry: {
        type: 'Polygon',
        coordinates: [[
          [130.8, -1.0], [134.1, -0.8], [136.3, -2.2], [140.9, -2.6], [141.0, -8.9],
          [138.3, -8.3], [135.2, -5.2], [132.4, -3.9], [130.8, -1.0],
        ]],
      },
    },
  ],
};

export interface CityPreset {
  name: string;
  province: string;
  lng: number;
  lat: number;
  zoom: number;
  pitch: number;
  bearing: number;
}

export const INDONESIA_CITY_PRESETS: CityPreset[] = [
  { name: 'Nusantara (Seluruh)', province: 'Indonesia', lng: 117.5, lat: -2.5, zoom: 4.3, pitch: 18, bearing: 0 },
  { name: 'Jakarta (Thamrin 3D)', province: 'DKI Jakarta', lng: 106.8235, lat: -6.193, zoom: 14.3, pitch: 58, bearing: -18 },
  { name: 'IKN Nusantara', province: 'Kalimantan Timur', lng: 116.71, lat: -0.965, zoom: 14.2, pitch: 52, bearing: 20 },
  { name: 'Bandung', province: 'Jawa Barat', lng: 107.612, lat: -6.901, zoom: 13.8, pitch: 48, bearing: 10 },
  { name: 'Yogyakarta', province: 'DI Yogyakarta', lng: 110.366, lat: -7.795, zoom: 13.8, pitch: 45, bearing: -10 },
  { name: 'Surabaya', province: 'Jawa Timur', lng: 112.76, lat: -7.23, zoom: 12.7, pitch: 48, bearing: 15 },
  { name: 'Denpasar & Badung', province: 'Bali', lng: 115.167, lat: -8.78, zoom: 12.6, pitch: 50, bearing: -12 },
  { name: 'Medan', province: 'Sumatera Utara', lng: 98.672, lat: 3.57, zoom: 13.6, pitch: 45, bearing: 5 },
  { name: 'Makassar', province: 'Sulawesi Selatan', lng: 119.435, lat: -5.133, zoom: 13.1, pitch: 45, bearing: -15 },
  { name: 'Jayapura', province: 'Papua', lng: 140.66, lat: -2.593, zoom: 12.2, pitch: 50, bearing: 12 },
];
