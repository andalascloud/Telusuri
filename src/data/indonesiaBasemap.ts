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
  { name: 'Pantai Kuta (Zoom 22)', province: 'Bali', lng: 115.169493, lat: -8.721692, zoom: 22, pitch: 25, bearing: 0 },
  { name: 'Pelabuhan Benoa (Zoom 22)', province: 'Bali', lng: 115.211753, lat: -8.746759, zoom: 22, pitch: 35, bearing: -15 },
  { name: 'Kep. Seribu (Zoom 22)', province: 'DKI Jakarta', lng: 106.74727, lat: -6.036806, zoom: 22, pitch: 30, bearing: 10 },
  { name: 'IKN Nusantara', province: 'Kalimantan Timur', lng: 116.71, lat: -0.965, zoom: 14.2, pitch: 52, bearing: 20 },
  { name: 'Bandung', province: 'Jawa Barat', lng: 107.612, lat: -6.901, zoom: 13.8, pitch: 48, bearing: 10 },
  { name: 'Yogyakarta', province: 'DI Yogyakarta', lng: 110.366, lat: -7.795, zoom: 13.8, pitch: 45, bearing: -10 },
  { name: 'Surabaya', province: 'Jawa Timur', lng: 112.76, lat: -7.23, zoom: 12.7, pitch: 48, bearing: 15 },
  { name: 'Denpasar & Badung', province: 'Bali', lng: 115.167, lat: -8.78, zoom: 12.6, pitch: 50, bearing: -12 },
  { name: 'Medan', province: 'Sumatera Utara', lng: 98.672, lat: 3.57, zoom: 13.6, pitch: 45, bearing: 5 },
  { name: 'Makassar', province: 'Sulawesi Selatan', lng: 119.435, lat: -5.133, zoom: 13.1, pitch: 45, bearing: -15 },
  { name: 'Jayapura', province: 'Papua', lng: 140.66, lat: -2.593, zoom: 12.2, pitch: 50, bearing: 12 },
];
