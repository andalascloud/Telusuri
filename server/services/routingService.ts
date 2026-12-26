import { Pool } from 'pg';
import type {
  RouteCalculationResult,
  RouteManeuverType,
  RouteStepInstruction,
  RouteTravelMode,
  RouteWaypoint,
} from '../../shared/types.ts';
import { logger, ValidationError } from '../logger.ts';
import { cacheService } from './cacheService.ts';

interface RoadEdgeDef {
  id: number;
  from: string;
  to: string;
  roadName: string;
  highway: 'motorway' | 'trunk' | 'primary' | 'secondary' | 'residential' | 'ferry';
  isToll: boolean;
  allowCar: boolean;
  allowMotorcycle: boolean;
  allowWalking: boolean;
  waypoints: [number, number][]; // [lng, lat] from -> to
}

const ROAD_NODES: Record<string, [number, number]> = {
  // === DKI JAKARTA ===
  jkt_istana: [106.82414, -6.17017],
  jkt_monas: [106.82715, -6.17539],
  jkt_gambir: [106.83061, -6.17665],
  jkt_medan_merdeka_barat: [106.82295, -6.1802],
  jkt_bundaran_hi: [106.82301, -6.19312],
  jkt_thamrin_nine: [106.82265, -6.19742],
  jkt_wisma46: [106.82012, -6.20315],
  jkt_dukuh_atas: [106.8224, -6.2041],
  jkt_astra: [106.82145, -6.20728],
  jkt_semanggi: [106.8141, -6.2165],
  jkt_gbk: [106.80205, -6.21862],
  jkt_scbd: [106.80778, -6.22862],
  jkt_senayan_south: [106.8032, -6.2289],
  jkt_salemba_rscm: [106.84688, -6.19733],
  jkt_salemba_ui: [106.84925, -6.19412],
  jkt_senen: [106.8428, -6.1758],
  jkt_priok: [106.8825, -6.1036],
  jkt_cawang: [106.8732, -6.2452],
  jkt_halim: [106.8891, -6.2463],

  // === JAWA BARAT (BANDUNG) ===
  bdg_rshs: [107.59911, -6.89758],
  bdg_stasiun: [107.60245, -6.91255],
  bdg_asia_afrika: [107.6095, -6.9214],
  bdg_gedung_sate: [107.61861, -6.90248],
  bdg_itb: [107.61066, -6.89148],
  bdg_pasteur_gate: [107.5842, -6.8925],

  // === DI YOGYAKARTA ===
  diy_ugm: [110.37749, -7.77138],
  diy_tugu: [110.3670, -7.7829],
  diy_malioboro_n: [110.3660, -7.7895],
  diy_malioboro_m: [110.3657, -7.7945],
  diy_malioboro_s: [110.3653, -7.8005],
  diy_kraton: [110.36421, -7.80528],

  // === JAWA TIMUR (SURABAYA) ===
  sby_tugu: [112.73782, -7.24542],
  sby_tunjungan: [112.7392, -7.2615],
  sby_gubeng: [112.7521, -7.2654],
  sby_its: [112.79492, -7.28235],
  sby_suramadu_s: [112.7795, -7.2111],
  sby_suramadu_n: [112.7812, -7.1618],

  // === BALI ===
  bali_kuta_gateway: [115.1765, -8.7245],
  bali_ngurah_rai: [115.16717, -8.74817],
  bali_benoa_toll: [115.1995, -8.7485],
  bali_nusa_dua_gate: [115.2065, -8.7865],
  bali_jimbaran: [115.1725, -8.7798],
  bali_gwk: [115.16679, -8.81042],

  // === SUMATERA UTARA (MEDAN) ===
  mdn_usu: [98.65629, 3.56241],
  mdn_imam_bonjol: [98.6742, 3.5831],
  mdn_maimun: [98.68386, 3.57521],

  // === KALIMANTAN TIMUR (IKN NUSANTARA) ===
  ikn_istana: [116.70972, -0.96167],
  ikn_sumbu: [116.7105, -0.9688],
  ikn_sepaku: [116.7425, -0.9425],
  ikn_balikpapan: [116.8482, -1.2421],

  // === SULAWESI SELATAN (MAKASSAR) ===
  mks_rotterdam: [119.40528, -5.13389],
  mks_losari: [119.4075, -5.1432],
  mks_unhas: [119.48823, -5.13075],

  // === PAPUA (JAYAPURA) ===
  jyp_sentani: [140.59444, -2.59167],
  jyp_abepura: [140.6655, -2.6025],
  jyp_youtefa_w: [140.7082, -2.5924],
  jyp_youtefa_e: [140.7186, -2.5988],
};

const RAW_ROAD_EDGES: Omit<RoadEdgeDef, 'id'>[] = [
  // Jakarta Central Grid
  {
    from: 'jkt_istana',
    to: 'jkt_monas',
    roadName: 'Jl. Medan Merdeka Utara',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82414, -6.17017],
      [106.8261, -6.1715],
      [106.82715, -6.17539],
    ],
  },
  {
    from: 'jkt_istana',
    to: 'jkt_medan_merdeka_barat',
    roadName: 'Jl. Medan Merdeka Barat',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82414, -6.17017],
      [106.82285, -6.1748],
      [106.82295, -6.1802],
    ],
  },
  {
    from: 'jkt_monas',
    to: 'jkt_gambir',
    roadName: 'Jl. Medan Merdeka Timur',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82715, -6.17539],
      [106.83061, -6.17665],
    ],
  },
  {
    from: 'jkt_monas',
    to: 'jkt_medan_merdeka_barat',
    roadName: 'Jl. Silang Monas Barat',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82715, -6.17539],
      [106.82295, -6.1802],
    ],
  },
  {
    from: 'jkt_medan_merdeka_barat',
    to: 'jkt_bundaran_hi',
    roadName: 'Jl. M.H. Thamrin',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82295, -6.1802],
      [106.8231, -6.1872],
      [106.82301, -6.19312],
    ],
  },
  {
    from: 'jkt_bundaran_hi',
    to: 'jkt_thamrin_nine',
    roadName: 'Jl. M.H. Thamrin Selatan',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82301, -6.19312],
      [106.82265, -6.19742],
    ],
  },
  {
    from: 'jkt_thamrin_nine',
    to: 'jkt_dukuh_atas',
    roadName: 'Jl. Jend. Sudirman Utara',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82265, -6.19742],
      [106.8224, -6.2041],
    ],
  },
  {
    from: 'jkt_dukuh_atas',
    to: 'jkt_wisma46',
    roadName: 'Jl. K.H. Mas Mansyur / Dukuh Atas',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8224, -6.2041],
      [106.82012, -6.20315],
    ],
  },
  {
    from: 'jkt_dukuh_atas',
    to: 'jkt_astra',
    roadName: 'Jl. Jend. Sudirman Tengah',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8224, -6.2041],
      [106.82145, -6.20728],
    ],
  },
  {
    from: 'jkt_astra',
    to: 'jkt_semanggi',
    roadName: 'Jl. Jend. Sudirman (Karet - Semanggi)',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82145, -6.20728],
      [106.8185, -6.2121],
      [106.8141, -6.2165],
    ],
  },
  {
    from: 'jkt_semanggi',
    to: 'jkt_gbk',
    roadName: 'Jl. Gatot Subroto / Pintu Satu Senayan',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8141, -6.2165],
      [106.8075, -6.2178],
      [106.80205, -6.21862],
    ],
  },
  {
    from: 'jkt_semanggi',
    to: 'jkt_scbd',
    roadName: 'Jl. Jend. Sudirman (SCBD)',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8141, -6.2165],
      [106.8102, -6.2232],
      [106.80778, -6.22862],
    ],
  },
  {
    from: 'jkt_gbk',
    to: 'jkt_senayan_south',
    roadName: 'Jl. Asia Afrika / Senayan',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.80205, -6.21862],
      [106.8005, -6.2248],
      [106.8032, -6.2289],
    ],
  },
  {
    from: 'jkt_senayan_south',
    to: 'jkt_scbd',
    roadName: 'Jl. Senopati / SCBD',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8032, -6.2289],
      [106.80778, -6.22862],
    ],
  },
  {
    from: 'jkt_gambir',
    to: 'jkt_senen',
    roadName: 'Jl. Kwitang / Senen Raya',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.83061, -6.17665],
      [106.8385, -6.1795],
      [106.8428, -6.1758],
    ],
  },
  {
    from: 'jkt_senen',
    to: 'jkt_salemba_ui',
    roadName: 'Jl. Kramat Raya - Salemba',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8428, -6.1758],
      [106.8465, -6.1852],
      [106.84925, -6.19412],
    ],
  },
  {
    from: 'jkt_salemba_ui',
    to: 'jkt_salemba_rscm',
    roadName: 'Jl. Pangeran Diponegoro',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.84925, -6.19412],
      [106.84688, -6.19733],
    ],
  },
  {
    from: 'jkt_bundaran_hi',
    to: 'jkt_salemba_rscm',
    roadName: 'Jl. Imam Bonjol - Diponegoro',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.82301, -6.19312],
      [106.8352, -6.1995],
      [106.84688, -6.19733],
    ],
  },
  {
    from: 'jkt_senen',
    to: 'jkt_priok',
    roadName: 'Jl. Yos Sudarso',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8428, -6.1758],
      [106.8752, -6.1445],
      [106.8825, -6.1036],
    ],
  },
  {
    from: 'jkt_semanggi',
    to: 'jkt_cawang',
    roadName: 'Jl. Tol Dalam Kota Jakarta',
    highway: 'motorway',
    isToll: true,
    allowCar: true,
    allowMotorcycle: false,
    allowWalking: false,
    waypoints: [
      [106.8141, -6.2165],
      [106.8415, -6.2385],
      [106.8732, -6.2452],
    ],
  },
  {
    from: 'jkt_salemba_rscm',
    to: 'jkt_cawang',
    roadName: 'Jl. Matraman Raya - Otista - Dewi Sartika',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.84688, -6.19733],
      [106.8615, -6.2185],
      [106.8732, -6.2452],
    ],
  },
  {
    from: 'jkt_cawang',
    to: 'jkt_halim',
    roadName: 'Jl. Mayjen Sutoyo / Halim Perdanakusuma',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8732, -6.2452],
      [106.8891, -6.2463],
    ],
  },

  // Jakarta -> Bandung (Tol Cipularang vs Arteri Puncak/Purwakarta)
  {
    from: 'jkt_halim',
    to: 'bdg_pasteur_gate',
    roadName: 'Jalan Tol Jakarta - Cikampek - Cipularang',
    highway: 'motorway',
    isToll: true,
    allowCar: true,
    allowMotorcycle: false,
    allowWalking: false,
    waypoints: [
      [106.8891, -6.2463],
      [107.145, -6.345],
      [107.432, -6.585],
      [107.5842, -6.8925],
    ],
  },
  {
    from: 'jkt_cawang',
    to: 'bdg_asia_afrika',
    roadName: 'Jalan Raya Bogor - Puncak - Cianjur - Padalarang',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [106.8732, -6.2452],
      [106.845, -6.605],
      [107.139, -6.821],
      [107.6095, -6.9214],
    ],
  },

  // Bandung Grid
  {
    from: 'bdg_pasteur_gate',
    to: 'bdg_rshs',
    roadName: 'Jl. Dr. Djunjunan - Jl. Pasteur',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.5842, -6.8925],
      [107.59911, -6.89758],
    ],
  },
  {
    from: 'bdg_rshs',
    to: 'bdg_stasiun',
    roadName: 'Jl. Pasirkaliki - Kebon Kawung',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.59911, -6.89758],
      [107.5985, -6.9068],
      [107.60245, -6.91255],
    ],
  },
  {
    from: 'bdg_stasiun',
    to: 'bdg_asia_afrika',
    roadName: 'Jl. Otto Iskandardinata - Asia Afrika',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.60245, -6.91255],
      [107.6095, -6.9214],
    ],
  },
  {
    from: 'bdg_asia_afrika',
    to: 'bdg_gedung_sate',
    roadName: 'Jl. Merdeka - Jl. Diponegoro',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.6095, -6.9214],
      [107.6145, -6.9112],
      [107.61861, -6.90248],
    ],
  },
  {
    from: 'bdg_rshs',
    to: 'bdg_itb',
    roadName: 'Jl. Cihampelas - Jl. Ganesa',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.59911, -6.89758],
      [107.6058, -6.8935],
      [107.61066, -6.89148],
    ],
  },
  {
    from: 'bdg_itb',
    to: 'bdg_gedung_sate',
    roadName: 'Jl. Ir. H. Juanda (Dago) - Diponegoro',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.61066, -6.89148],
      [107.6152, -6.8981],
      [107.61861, -6.90248],
    ],
  },

  // Bandung -> Yogyakarta
  {
    from: 'bdg_gedung_sate',
    to: 'diy_tugu',
    roadName: 'Koridor Jalan Nasional Lintas Selatan Jawa',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [107.61861, -6.90248],
      [108.535, -7.325],
      [109.245, -7.424],
      [110.3670, -7.7829],
    ],
  },

  // Yogyakarta Grid
  {
    from: 'diy_ugm',
    to: 'diy_tugu',
    roadName: 'Jl. Cik Di Tiro / Jl. Jenderal Sudirman',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.37749, -7.77138],
      [110.3725, -7.7812],
      [110.3670, -7.7829],
    ],
  },
  {
    from: 'diy_tugu',
    to: 'diy_malioboro_n',
    roadName: 'Jl. Margo Utomo',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.3670, -7.7829],
      [110.3660, -7.7895],
    ],
  },
  {
    from: 'diy_malioboro_n',
    to: 'diy_malioboro_m',
    roadName: 'Jl. Malioboro',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.3660, -7.7895],
      [110.3657, -7.7945],
    ],
  },
  {
    from: 'diy_malioboro_m',
    to: 'diy_malioboro_s',
    roadName: 'Jl. Margo Mulyo',
    highway: 'secondary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.3657, -7.7945],
      [110.3653, -7.8005],
    ],
  },
  {
    from: 'diy_malioboro_s',
    to: 'diy_kraton',
    roadName: 'Alun-Alun Utara - Jl. Rotowijayan',
    highway: 'residential',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.3653, -7.8005],
      [110.36421, -7.80528],
    ],
  },

  // Yogyakarta -> Surabaya
  {
    from: 'diy_ugm',
    to: 'sby_tugu',
    roadName: 'Jalan Tol Solo - Ngawi - Kertosono - Surabaya',
    highway: 'motorway',
    isToll: true,
    allowCar: true,
    allowMotorcycle: false,
    allowWalking: false,
    waypoints: [
      [110.37749, -7.77138],
      [110.828, -7.556],
      [111.448, -7.405],
      [112.115, -7.555],
      [112.73782, -7.24542],
    ],
  },
  {
    from: 'diy_kraton',
    to: 'sby_tunjungan',
    roadName: 'Jalan Raya Solo - Madiun - Mojokerto',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [110.36421, -7.80528],
      [110.825, -7.571],
      [111.523, -7.629],
      [112.433, -7.472],
      [112.7392, -7.2615],
    ],
  },

  // Surabaya Grid
  {
    from: 'sby_tugu',
    to: 'sby_tunjungan',
    roadName: 'Jl. Pahlawan - Jl. Tunjungan',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.73782, -7.24542],
      [112.7385, -7.2535],
      [112.7392, -7.2615],
    ],
  },
  {
    from: 'sby_tunjungan',
    to: 'sby_gubeng',
    roadName: 'Jl. Pemuda - Jl. Gubeng Pojok',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.7392, -7.2615],
      [112.7465, -7.2638],
      [112.7521, -7.2654],
    ],
  },
  {
    from: 'sby_gubeng',
    to: 'sby_its',
    roadName: 'Jl. Raya Kertajaya Indah - Arif Rahman Hakim',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.7521, -7.2654],
      [112.7755, -7.2788],
      [112.79492, -7.28235],
    ],
  },
  {
    from: 'sby_tugu',
    to: 'sby_suramadu_s',
    roadName: 'Jl. Kenjeran - Akses Suramadu',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.73782, -7.24542],
      [112.7625, -7.2265],
      [112.7795, -7.2111],
    ],
  },
  {
    from: 'sby_suramadu_s',
    to: 'sby_suramadu_n',
    roadName: 'Jembatan Nasional Suramadu',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: false,
    waypoints: [
      [112.7795, -7.2111],
      [112.7801, -7.1965],
      [112.7806, -7.1778],
      [112.7812, -7.1618],
    ],
  },

  // Surabaya -> Bali
  {
    from: 'sby_its',
    to: 'bali_kuta_gateway',
    roadName: 'Koridor Pantura Timur - Penyeberangan Ketapang Gilimanuk',
    highway: 'ferry',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.79492, -7.28235],
      [113.215, -7.754],
      [114.395, -8.146],
      [114.437, -8.163],
      [115.1765, -8.7245],
    ],
  },

  // Bali Grid (Includes Toll vs Arterial differentiation!)
  {
    from: 'bali_kuta_gateway',
    to: 'bali_ngurah_rai',
    roadName: 'Jl. Sunset Road - Jl. Bandara Ngurah Rai',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [115.1765, -8.7245],
      [115.1742, -8.7385],
      [115.16717, -8.74817],
    ],
  },
  {
    from: 'bali_ngurah_rai',
    to: 'bali_benoa_toll',
    roadName: 'Akses Gerbang Tol Ngurah Rai',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [115.16717, -8.74817],
      [115.1845, -8.7482],
      [115.1995, -8.7485],
    ],
  },
  {
    from: 'bali_benoa_toll',
    to: 'bali_nusa_dua_gate',
    roadName: 'Jalan Tol Bali Mandara',
    highway: 'motorway',
    isToll: true,
    allowCar: true,
    allowMotorcycle: false,
    allowWalking: false,
    waypoints: [
      [115.1995, -8.7485],
      [115.2115, -8.7652],
      [115.2065, -8.7865],
    ],
  },
  {
    from: 'bali_nusa_dua_gate',
    to: 'bali_gwk',
    roadName: 'Jl. By Pass Ngurah Rai - Jl. Raya Uluwatu',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [115.2065, -8.7865],
      [115.1852, -8.7985],
      [115.16679, -8.81042],
    ],
  },
  {
    from: 'bali_ngurah_rai',
    to: 'bali_jimbaran',
    roadName: 'Jl. By Pass Ngurah Rai (Jimbaran)',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [115.16717, -8.74817],
      [115.1745, -8.7625],
      [115.1725, -8.7798],
    ],
  },
  {
    from: 'bali_jimbaran',
    to: 'bali_gwk',
    roadName: 'Jl. Raya Uluwatu',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [115.1725, -8.7798],
      [115.1702, -8.7955],
      [115.16679, -8.81042],
    ],
  },

  // Medan Grid & Sumatra Link
  {
    from: 'mdn_usu',
    to: 'mdn_imam_bonjol',
    roadName: 'Jl. Dr. Mansur - Jl. Jamin Ginting',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [98.65629, 3.56241],
      [98.6655, 3.5725],
      [98.6742, 3.5831],
    ],
  },
  {
    from: 'mdn_imam_bonjol',
    to: 'mdn_maimun',
    roadName: 'Jl. Imam Bonjol - Jl. Brigjend Katamso',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [98.6742, 3.5831],
      [98.6805, 3.5798],
      [98.68386, 3.57521],
    ],
  },
  {
    from: 'mdn_maimun',
    to: 'jkt_priok',
    roadName: 'Koridor Lintas Sumatera - Penyeberangan Bakauheni Merak',
    highway: 'ferry',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [98.68386, 3.57521],
      [101.447, 0.507],
      [104.775, -2.976],
      [105.752, -5.869],
      [105.995, -5.931],
      [106.8825, -6.1036],
    ],
  },

  // IKN Nusantara Grid & Java Maritime Link
  {
    from: 'ikn_istana',
    to: 'ikn_sumbu',
    roadName: 'Jl. Sumbu Kebangsaan Barat IKN',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [116.70972, -0.96167],
      [116.7105, -0.9688],
    ],
  },
  {
    from: 'ikn_sumbu',
    to: 'ikn_sepaku',
    roadName: 'Jl. Negara Sepaku - KIPP Nusantara',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [116.7105, -0.9688],
      [116.7265, -0.9555],
      [116.7425, -0.9425],
    ],
  },
  {
    from: 'ikn_sepaku',
    to: 'ikn_balikpapan',
    roadName: 'Jalan Tol Akses IKN - Balikpapan',
    highway: 'motorway',
    isToll: true,
    allowCar: true,
    allowMotorcycle: false,
    allowWalking: false,
    waypoints: [
      [116.7425, -0.9425],
      [116.805, -1.105],
      [116.8482, -1.2421],
    ],
  },
  {
    from: 'ikn_sepaku',
    to: 'ikn_balikpapan',
    roadName: 'Jl. Provinsi Sepaku - Samboja - Balikpapan',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [116.7425, -0.9425],
      [116.885, -1.032],
      [116.8482, -1.2421],
    ],
  },
  {
    from: 'sby_suramadu_s',
    to: 'ikn_balikpapan',
    roadName: 'Lintas Laut Jawa - Selat Makassar (Rute Maritim)',
    highway: 'ferry',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [112.7795, -7.2111],
      [114.612, -3.321],
      [116.8482, -1.2421],
    ],
  },

  // Makassar Grid & Sulawesi Maritime Link
  {
    from: 'mks_rotterdam',
    to: 'mks_losari',
    roadName: 'Jl. Penghibur Pantai Losari',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [119.40528, -5.13389],
      [119.4075, -5.1432],
    ],
  },
  {
    from: 'mks_rotterdam',
    to: 'mks_unhas',
    roadName: 'Jl. Jenderal Sudirman - Jl. Perintis Kemerdekaan',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [119.40528, -5.13389],
      [119.4425, -5.1342],
      [119.48823, -5.13075],
    ],
  },
  {
    from: 'ikn_balikpapan',
    to: 'mks_rotterdam',
    roadName: 'Penyeberangan Selat Makassar Balikpapan - Makassar',
    highway: 'ferry',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [116.8482, -1.2421],
      [118.215, -3.45],
      [119.40528, -5.13389],
    ],
  },

  // Jayapura Grid & Eastern Archipelago Link
  {
    from: 'jyp_sentani',
    to: 'jyp_abepura',
    roadName: 'Jl. Raya Sentani - Abepura',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [140.59444, -2.59167],
      [140.6655, -2.6025],
    ],
  },
  {
    from: 'jyp_abepura',
    to: 'jyp_youtefa_w',
    roadName: 'Jl. Lingkar Abe - Akses Jembatan Youtefa',
    highway: 'primary',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [140.6655, -2.6025],
      [140.7082, -2.5924],
    ],
  },
  {
    from: 'jyp_youtefa_w',
    to: 'jyp_youtefa_e',
    roadName: 'Jembatan Youtefa Teluk Jayapura',
    highway: 'trunk',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [140.7082, -2.5924],
      [140.7135, -2.5955],
      [140.7186, -2.5988],
    ],
  },
  {
    from: 'mks_unhas',
    to: 'jyp_sentani',
    roadName: 'Koridor Maritim Indonesia Timur Makassar - Jayapura',
    highway: 'ferry',
    isToll: false,
    allowCar: true,
    allowMotorcycle: true,
    allowWalking: true,
    waypoints: [
      [119.48823, -5.13075],
      [128.181, -3.695],
      [131.251, -0.876],
      [140.59444, -2.59167],
    ],
  },
];

const ROAD_EDGES: RoadEdgeDef[] = RAW_ROAD_EDGES.map((edge, idx) => ({
  ...edge,
  id: idx + 1,
}));

export function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b[1] - a[1]);
  const dLng = toRad(b[0] - a[0]);
  const lat1 = toRad(a[1]);
  const lat2 = toRad(b[1]);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function polylineMeters(coords: [number, number][]): number {
  let total = 0;
  for (let i = 1; i < coords.length; i += 1) {
    total += haversineMeters(coords[i - 1], coords[i]);
  }
  return total;
}

function calculateBearing(from: [number, number], to: [number, number]): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const lat1 = toRad(from[1]);
  const lat2 = toRad(to[1]);
  const dLng = toRad(to[0] - from[0]);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function compassDirectionId(bearing: number): string {
  const dirs = [
    'Utara',
    'Timur Laut',
    'Timur',
    'Tenggara',
    'Selatan',
    'Barat Daya',
    'Barat',
    'Barat Laut',
  ];
  return dirs[Math.round(bearing / 45) % 8] ?? 'Utara';
}

function classifyTurn(prevBearing: number, nextBearing: number): {
  maneuver: RouteManeuverType;
  phrase: string;
} {
  let delta = nextBearing - prevBearing;
  if (delta > 180) delta -= 360;
  if (delta < -180) delta += 360;

  const abs = Math.abs(delta);
  if (abs < 22) return { maneuver: 'straight', phrase: 'Lanjutkan lurus ke' };
  if (delta >= 22 && delta < 58) return { maneuver: 'slight_right', phrase: 'Ambil sedikit ke kanan menuju' };
  if (delta >= 58 && delta < 125) return { maneuver: 'right', phrase: 'Belok kanan ke' };
  if (delta >= 125) return { maneuver: 'sharp_right', phrase: 'Belok tajam ke kanan menuju' };
  if (delta <= -22 && delta > -58) return { maneuver: 'slight_left', phrase: 'Ambil sedikit ke kiri menuju' };
  if (delta <= -58 && delta > -125) return { maneuver: 'left', phrase: 'Belok kiri ke' };
  return { maneuver: 'sharp_left', phrase: 'Belok tajam ke kiri menuju' };
}

function speedMpsForEdge(
  highway: RoadEdgeDef['highway'],
  mode: RouteTravelMode,
): number {
  if (mode === 'walking') return 1.39; // ~5 km/h
  if (mode === 'motorcycle') {
    if (highway === 'trunk') return 13.8; // ~50 km/h
    if (highway === 'primary') return 11.1; // ~40 km/h
    if (highway === 'ferry') return 7.5;
    return 9.2; // ~33 km/h
  }
  // Car
  if (highway === 'motorway') return 22.2; // ~80 km/h
  if (highway === 'trunk') return 16.6; // ~60 km/h
  if (highway === 'primary') return 11.6; // ~42 km/h
  if (highway === 'ferry') return 8.3;
  return 8.8; // ~32 km/h
}

interface DirectedEdge {
  to: string;
  roadName: string;
  highway: RoadEdgeDef['highway'];
  waypoints: [number, number][];
  distanceMeters: number;
  durationSeconds: number;
}

function edgeAllowed(edge: RoadEdgeDef, mode: RouteTravelMode): boolean {
  if (mode === 'car') return edge.allowCar;
  if (mode === 'motorcycle') return edge.allowMotorcycle && !edge.isToll;
  return edge.allowWalking && !edge.isToll;
}

function buildStepsFromSegments(
  segments: Array<{ roadName: string; coords: [number, number][]; distanceMeters: number; durationSeconds: number }>,
  destinationLabel: string,
): RouteStepInstruction[] {
  if (segments.length === 0) return [];

  // Merge consecutive segments with identical roadName
  const merged: Array<{
    roadName: string;
    coords: [number, number][];
    distanceMeters: number;
    durationSeconds: number;
  }> = [];

  for (const seg of segments) {
    if (seg.coords.length < 2) continue;
    const prev = merged[merged.length - 1];
    if (prev && prev.roadName === seg.roadName) {
      prev.coords = [...prev.coords, ...seg.coords.slice(1)];
      prev.distanceMeters += seg.distanceMeters;
      prev.durationSeconds += seg.durationSeconds;
    } else {
      merged.push({
        roadName: seg.roadName,
        coords: [...seg.coords],
        distanceMeters: seg.distanceMeters,
        durationSeconds: seg.durationSeconds,
      });
    }
  }

  const steps: RouteStepInstruction[] = [];
  for (let i = 0; i < merged.length; i += 1) {
    const seg = merged[i];
    const startPt = seg.coords[0];
    const nextPt = seg.coords[1] ?? seg.coords[seg.coords.length - 1];
    const curBearing = calculateBearing(startPt, nextPt);

    if (i === 0) {
      const dir = compassDirectionId(curBearing);
      steps.push({
        index: 1,
        maneuver: 'depart',
        instruction: `Mulai ke arah ${dir} melalui ${seg.roadName}`,
        roadName: seg.roadName,
        distanceMeters: Math.round(seg.distanceMeters),
        durationSeconds: Math.round(seg.durationSeconds),
        coordinate: startPt,
      });
    } else {
      const prevCoords = merged[i - 1].coords;
      const prevStart = prevCoords[Math.max(0, prevCoords.length - 2)];
      const prevEnd = prevCoords[prevCoords.length - 1];
      const prevBearing = calculateBearing(prevStart, prevEnd);
      const { maneuver, phrase } = classifyTurn(prevBearing, curBearing);
      steps.push({
        index: steps.length + 1,
        maneuver,
        instruction: `${phrase} ${seg.roadName}`,
        roadName: seg.roadName,
        distanceMeters: Math.round(seg.distanceMeters),
        durationSeconds: Math.round(seg.durationSeconds),
        coordinate: startPt,
      });
    }
  }

  const lastCoords = merged[merged.length - 1].coords;
  const destPt = lastCoords[lastCoords.length - 1];
  steps.push({
    index: steps.length + 1,
    maneuver: 'arrive',
    instruction: `Tiba di ${destinationLabel}`,
    roadName: destinationLabel,
    distanceMeters: 0,
    durationSeconds: 0,
    coordinate: destPt,
  });

  return steps;
}

class RoutingService {
  private pool: Pool | null = null;

  constructor() {
    const pgHost = process.env['POSTGRES_HOST']?.trim();
    if (pgHost) {
      this.pool = new Pool({
        host: pgHost,
        port: Number(process.env['POSTGRES_PORT'] || 5432),
        database: process.env['POSTGRES_DB'] || 'indonesia_gis',
        user: process.env['POSTGRES_USER'] || 'gis_admin',
        password: process.env['POSTGRES_PASSWORD'] || '',
        max: 10,
        idleTimeoutMillis: 30000,
        connectionTimeoutMillis: 2500,
      });
    }
  }

  public async calculateRoute(input: {
    origin: RouteWaypoint;
    destination: RouteWaypoint;
    mode: RouteTravelMode;
  }): Promise<RouteCalculationResult> {
    const { origin, destination, mode } = input;
    if (
      !Number.isFinite(origin.lng) ||
      !Number.isFinite(origin.lat) ||
      !Number.isFinite(destination.lng) ||
      !Number.isFinite(destination.lat)
    ) {
      throw new ValidationError('Koordinat asal dan tujuan harus berupa angka valid.');
    }

    const cacheKey = `routing:${mode}:${origin.lng.toFixed(5)},${origin.lat.toFixed(5)}->${destination.lng.toFixed(5)},${destination.lat.toFixed(5)}`;
    const cached = await cacheService.getJson<RouteCalculationResult>(cacheKey);
    if (cached) {
      return { ...cached, cacheHit: true };
    }

    const directMeters = haversineMeters([origin.lng, origin.lat], [destination.lng, destination.lat]);
    const destLabel = destination.label?.trim() || 'Tujuan Anda';

    // Handle very short (< 45m) point-to-point distance cleanly
    if (directMeters < 45) {
      const coords: [number, number][] = [
        [origin.lng, origin.lat],
        [destination.lng, destination.lat],
      ];
      const durationSeconds = Math.max(5, Math.round(directMeters / speedMpsForEdge('residential', mode)));
      const result: RouteCalculationResult = {
        engine: 'local_road_graph',
        mode,
        origin,
        destination,
        distanceMeters: Math.round(directMeters),
        durationSeconds,
        geometry: { type: 'LineString', coordinates: coords },
        steps: buildStepsFromSegments(
          [
            {
              roadName: 'Akses Lokal Tujuan',
              coords,
              distanceMeters: directMeters,
              durationSeconds,
            },
          ],
          destLabel,
        ),
        cacheHit: false,
      };
      await cacheService.setJson(cacheKey, result, 600);
      return result;
    }

    // 1. Try local PostGIS pgRouting when PostgreSQL + road_edges topology is provisioned
    if (this.pool) {
      try {
        const pgResult = await this.calculateViaPgRouting(origin, destination, mode, destLabel);
        if (pgResult) {
          await cacheService.setJson(cacheKey, pgResult, 600);
          return pgResult;
        }
      } catch (err) {
        logger.debug('pgRouting tidak tersedia atau tabel road_edges kosong, beralih ke graf lokal.', {
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    // 2. Fallback: Local Nusantara Road Graph (Dijkstra)
    const localResult = this.calculateViaLocalRoadGraph(origin, destination, mode, destLabel, directMeters);
    await cacheService.setJson(cacheKey, localResult, 600);
    return localResult;
  }

  private async calculateViaPgRouting(
    origin: RouteWaypoint,
    destination: RouteWaypoint,
    mode: RouteTravelMode,
    destLabel: string,
  ): Promise<RouteCalculationResult | null> {
    if (!this.pool) return null;

    // Strict allowlisted cost column names (never user-concatenated)
    let costColumn = 'cost_car';
    let revCostColumn = 'reverse_cost_car';
    if (mode === 'motorcycle') {
      costColumn = 'cost_motorcycle';
      revCostColumn = 'reverse_cost_motorcycle';
    } else if (mode === 'walking') {
      costColumn = 'cost_walking';
      revCostColumn = 'reverse_cost_walking';
    }

    const snapSql = `
      SELECT id, ST_X(the_geom) AS lng, ST_Y(the_geom) AS lat
      FROM road_edges_vertices_pgr
      ORDER BY the_geom <-> ST_SetSRID(ST_MakePoint($1, $2), 4326)
      LIMIT 1
    `;
    const [startSnap, endSnap] = await Promise.all([
      this.pool.query(snapSql, [origin.lng, origin.lat]),
      this.pool.query(snapSql, [destination.lng, destination.lat]),
    ]);
    if (startSnap.rows.length === 0 || endSnap.rows.length === 0) {
      return null;
    }

    const startVid = Number(startSnap.rows[0].id);
    const endVid = Number(endSnap.rows[0].id);

    const routeSql = `
      SELECT
        d.seq,
        d.node,
        d.cost,
        r.name AS road_name,
        r.length_meters,
        r.source,
        r.target,
        ST_AsGeoJSON(r.geom)::json AS geojson
      FROM pgr_dijkstra(
        'SELECT id, source, target, ${costColumn} AS cost, ${revCostColumn} AS reverse_cost FROM road_edges WHERE ${costColumn} > 0',
        $1::bigint,
        $2::bigint,
        directed := false
      ) AS d
      JOIN road_edges r ON d.edge = r.id
      ORDER BY d.seq
    `;
    const routeRes = await this.pool.query(routeSql, [startVid, endVid]);
    if (routeRes.rows.length === 0) {
      return null;
    }

    const segments: Array<{
      roadName: string;
      coords: [number, number][];
      distanceMeters: number;
      durationSeconds: number;
    }> = [];
    const stitchedCoords: [number, number][] = [[origin.lng, origin.lat]];

    for (const row of routeRes.rows) {
      const geo = row.geojson as { coordinates?: [number, number][] };
      let coords = Array.isArray(geo?.coordinates) ? [...geo.coordinates] : [];
      if (coords.length < 2) continue;

      if (Number(row.node) === Number(row.target)) {
        coords = coords.reverse();
      }

      const prevPt = stitchedCoords[stitchedCoords.length - 1];
      const firstPt = coords[0];
      if (haversineMeters(prevPt, firstPt) > 15 && segments.length === 0) {
        const accessDist = haversineMeters(prevPt, firstPt);
        const accessDur = accessDist / speedMpsForEdge('residential', mode);
        segments.push({
          roadName: origin.label?.trim() ? `Akses dari ${origin.label.trim()}` : 'Jalan Akses Awal',
          coords: [prevPt, firstPt],
          distanceMeters: accessDist,
          durationSeconds: accessDur,
        });
      }

      for (const pt of coords) {
        const last = stitchedCoords[stitchedCoords.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          stitchedCoords.push(pt);
        }
      }

      const dist = Number(row.length_meters) || polylineMeters(coords);
      const dur = Number(row.cost) || dist / speedMpsForEdge('primary', mode);
      segments.push({
        roadName: String(row.road_name || 'Jalan Umum'),
        coords,
        distanceMeters: dist,
        durationSeconds: dur,
      });
    }

    const lastPt = stitchedCoords[stitchedCoords.length - 1];
    const finalPt: [number, number] = [destination.lng, destination.lat];
    if (haversineMeters(lastPt, finalPt) > 15) {
      const endDist = haversineMeters(lastPt, finalPt);
      const endDur = endDist / speedMpsForEdge('residential', mode);
      segments.push({
        roadName: `Akses menuju ${destLabel}`,
        coords: [lastPt, finalPt],
        distanceMeters: endDist,
        durationSeconds: endDur,
      });
      stitchedCoords.push(finalPt);
    }

    const distanceMeters = Math.round(segments.reduce((acc, s) => acc + s.distanceMeters, 0));
    const durationSeconds = Math.max(10, Math.round(segments.reduce((acc, s) => acc + s.durationSeconds, 0)));

    return {
      engine: 'pgrouting_postgis',
      mode,
      origin,
      destination,
      distanceMeters,
      durationSeconds,
      geometry: {
        type: 'LineString',
        coordinates: stitchedCoords,
      },
      steps: buildStepsFromSegments(segments, destLabel),
      cacheHit: false,
    };
  }

  private findNearestGraphNode(coord: [number, number]): { id: string; distance: number } {
    let bestId = 'jkt_monas';
    let bestDist = Infinity;
    for (const [id, nodeCoord] of Object.entries(ROAD_NODES)) {
      const d = haversineMeters(coord, nodeCoord);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return { id: bestId, distance: bestDist };
  }

  private buildAdjacency(mode: RouteTravelMode): Map<string, DirectedEdge[]> {
    const adj = new Map<string, DirectedEdge[]>();
    const pushEdge = (from: string, e: DirectedEdge) => {
      const list = adj.get(from) ?? [];
      list.push(e);
      adj.set(from, list);
    };

    for (const edge of ROAD_EDGES) {
      if (!edgeAllowed(edge, mode)) continue;
      const dist = polylineMeters(edge.waypoints);
      const dur = dist / speedMpsForEdge(edge.highway, mode);
      pushEdge(edge.from, {
        to: edge.to,
        roadName: edge.roadName,
        highway: edge.highway,
        waypoints: edge.waypoints,
        distanceMeters: dist,
        durationSeconds: dur,
      });
      pushEdge(edge.to, {
        to: edge.from,
        roadName: edge.roadName,
        highway: edge.highway,
        waypoints: [...edge.waypoints].reverse(),
        distanceMeters: dist,
        durationSeconds: dur,
      });
    }
    return adj;
  }

  private calculateViaLocalRoadGraph(
    origin: RouteWaypoint,
    destination: RouteWaypoint,
    mode: RouteTravelMode,
    destLabel: string,
    directMeters: number,
  ): RouteCalculationResult {
    const startSnap = this.findNearestGraphNode([origin.lng, origin.lat]);
    const endSnap = this.findNearestGraphNode([destination.lng, destination.lat]);

    // If direct point-to-point distance is much shorter than snapping to distant nodes (e.g., off-network island spots)
    if (
      (startSnap.distance > 40_000 || endSnap.distance > 40_000) &&
      directMeters < startSnap.distance + endSnap.distance
    ) {
      const midLng = (origin.lng + destination.lng) / 2;
      const midLat = (origin.lat + destination.lat) / 2;
      const coords: [number, number][] = [
        [origin.lng, origin.lat],
        [midLng, midLat],
        [destination.lng, destination.lat],
      ];
      const dist = Math.round(directMeters);
      const dur = Math.max(15, Math.round(directMeters / speedMpsForEdge('primary', mode)));
      return {
        engine: 'local_road_graph',
        mode,
        origin,
        destination,
        distanceMeters: dist,
        durationSeconds: dur,
        geometry: { type: 'LineString', coordinates: coords },
        steps: buildStepsFromSegments(
          [
            {
              roadName: 'Koridor Penghubung Regional',
              coords,
              distanceMeters: dist,
              durationSeconds: dur,
            },
          ],
          destLabel,
        ),
        cacheHit: false,
      };
    }

    const adj = this.buildAdjacency(mode);
    const distScore = new Map<string, number>();
    const prevEdge = new Map<string, { from: string; edge: DirectedEdge }>();
    const visited = new Set<string>();
    const queue = new Set<string>(Object.keys(ROAD_NODES));

    for (const id of queue) {
      distScore.set(id, id === startSnap.id ? 0 : Infinity);
    }

    while (queue.size > 0) {
      let current: string | null = null;
      let smallest = Infinity;
      for (const candidate of queue) {
        const d = distScore.get(candidate) ?? Infinity;
        if (d < smallest) {
          smallest = d;
          current = candidate;
        }
      }
      if (!current || smallest === Infinity || current === endSnap.id) {
        break;
      }
      queue.delete(current);
      visited.add(current);

      const neighbors = adj.get(current) ?? [];
      for (const edge of neighbors) {
        if (visited.has(edge.to)) continue;
        // Minimize travel duration (realistic routing)
        const alt = smallest + edge.durationSeconds;
        if (alt < (distScore.get(edge.to) ?? Infinity)) {
          distScore.set(edge.to, alt);
          prevEdge.set(edge.to, { from: current, edge });
        }
      }
    }

    const chosenEdges: DirectedEdge[] = [];
    let cursor = endSnap.id;
    while (cursor !== startSnap.id) {
      const link = prevEdge.get(cursor);
      if (!link) break;
      chosenEdges.unshift(link.edge);
      cursor = link.from;
    }

    const segments: Array<{
      roadName: string;
      coords: [number, number][];
      distanceMeters: number;
      durationSeconds: number;
    }> = [];
    const coords: [number, number][] = [[origin.lng, origin.lat]];

    const startNodeCoord = ROAD_NODES[startSnap.id];
    if (startSnap.distance > 25) {
      const snapDur = startSnap.distance / speedMpsForEdge('residential', mode);
      segments.push({
        roadName: origin.label?.trim() ? `Akses dari ${origin.label.trim()}` : 'Jalan Akses Awal',
        coords: [[origin.lng, origin.lat], startNodeCoord],
        distanceMeters: startSnap.distance,
        durationSeconds: snapDur,
      });
      coords.push(startNodeCoord);
    }

    for (const edge of chosenEdges) {
      segments.push({
        roadName: edge.roadName,
        coords: edge.waypoints,
        distanceMeters: edge.distanceMeters,
        durationSeconds: edge.durationSeconds,
      });
      for (const pt of edge.waypoints) {
        const last = coords[coords.length - 1];
        if (!last || last[0] !== pt[0] || last[1] !== pt[1]) {
          coords.push(pt);
        }
      }
    }

    const endNodeCoord = ROAD_NODES[endSnap.id];
    if (endSnap.distance > 25) {
      const snapDur = endSnap.distance / speedMpsForEdge('residential', mode);
      segments.push({
        roadName: `Akses menuju ${destLabel}`,
        coords: [endNodeCoord, [destination.lng, destination.lat]],
        distanceMeters: endSnap.distance,
        durationSeconds: snapDur,
      });
      coords.push([destination.lng, destination.lat]);
    } else if (coords.length === 1) {
      coords.push([destination.lng, destination.lat]);
    }

    const totalDistanceMeters = Math.round(segments.reduce((acc, s) => acc + s.distanceMeters, 0));
    const totalDurationSeconds = Math.max(
      10,
      Math.round(segments.reduce((acc, s) => acc + s.durationSeconds, 0)),
    );

    return {
      engine: 'local_road_graph',
      mode,
      origin,
      destination,
      distanceMeters: totalDistanceMeters,
      durationSeconds: totalDurationSeconds,
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
      steps: buildStepsFromSegments(segments, destLabel),
      cacheHit: false,
    };
  }
}

const globalRouting = globalThis as typeof globalThis & {
  __nusantaraRoutingService?: RoutingService;
};

export const routingService = (globalRouting.__nusantaraRoutingService ??= new RoutingService());
