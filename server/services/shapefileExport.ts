import JSZip from 'jszip';
import type { SpatialFeatureRecord } from '../../shared/types.ts';

const WGS84_PRJ =
  'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

function sanitizeDbfStr(value: string, length: number): Buffer {
  const clean = value.replace(/[^\x20-\x7E]/g, ' ').slice(0, length);
  const buf = Buffer.alloc(length, 0x20);
  buf.write(clean, 0, 'ascii');
  return buf;
}

function sanitizeDbfNum(value: number, length: number): Buffer {
  const str = String(Math.round(value)).slice(0, length).padStart(length, ' ');
  return Buffer.from(str, 'ascii');
}

function buildDbf(records: SpatialFeatureRecord[]): Buffer {
  const fields = [
    { name: 'ID', type: 'C', len: 24 },
    { name: 'NAME', type: 'C', len: 64 },
    { name: 'CATEGORY', type: 'C', len: 20 },
    { name: 'PROVINCE', type: 'C', len: 32 },
    { name: 'CITY', type: 'C', len: 32 },
    { name: 'HEIGHT_M', type: 'N', len: 8 },
    { name: 'LEVELS', type: 'N', len: 6 },
  ];

  const headerSize = 32 + fields.length * 32 + 1;
  const recordSize = 1 + fields.reduce((acc, f) => acc + f.len, 0);
  const totalSize = headerSize + records.length * recordSize + 1;

  const buf = Buffer.alloc(totalSize);
  const now = new Date();
  buf.writeUInt8(0x03, 0); // dBASE III
  buf.writeUInt8(now.getUTCFullYear() - 1900, 1);
  buf.writeUInt8(now.getUTCMonth() + 1, 2);
  buf.writeUInt8(now.getUTCDate(), 3);
  buf.writeUInt32LE(records.length, 4);
  buf.writeUInt16LE(headerSize, 8);
  buf.writeUInt16LE(recordSize, 10);

  let offset = 32;
  for (const field of fields) {
    buf.write(field.name, offset, 'ascii');
    buf.write(field.type, offset + 11, 'ascii');
    buf.writeUInt8(field.len, offset + 16);
    buf.writeUInt8(0, offset + 17);
    offset += 32;
  }
  buf.writeUInt8(0x0d, offset);
  offset += 1;

  for (const rec of records) {
    buf.writeUInt8(0x20, offset); // Active record
    offset += 1;
    sanitizeDbfStr(rec.id, 24).copy(buf, offset);
    offset += 24;
    sanitizeDbfStr(rec.name, 64).copy(buf, offset);
    offset += 64;
    sanitizeDbfStr(rec.category, 20).copy(buf, offset);
    offset += 20;
    sanitizeDbfStr(rec.province, 32).copy(buf, offset);
    offset += 32;
    sanitizeDbfStr(rec.city, 32).copy(buf, offset);
    offset += 32;
    sanitizeDbfNum(rec.heightMeters || 0, 8).copy(buf, offset);
    offset += 8;
    sanitizeDbfNum(rec.levels || 0, 6).copy(buf, offset);
    offset += 6;
  }
  buf.writeUInt8(0x1a, offset); // EOF marker
  return buf;
}

function writeShpHeader(
  buf: Buffer,
  fileLengthWords: number,
  shapeType: number,
  bbox: [number, number, number, number],
): void {
  buf.writeInt32BE(9994, 0);
  buf.writeInt32BE(fileLengthWords, 24);
  buf.writeInt32LE(1000, 28);
  buf.writeInt32LE(shapeType, 32);
  buf.writeDoubleLE(bbox[0], 36);
  buf.writeDoubleLE(bbox[1], 44);
  buf.writeDoubleLE(bbox[2], 52);
  buf.writeDoubleLE(bbox[3], 60);
}

function computeBbox(points: number[][]): [number, number, number, number] {
  if (points.length === 0) return [95, -11, 141, 6];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return [minX, minY, maxX, maxY];
}

function encodePointLayer(records: SpatialFeatureRecord[]): { shp: Buffer; shx: Buffer } {
  const shpParts: Buffer[] = [Buffer.alloc(100)];
  const shxBuf = Buffer.alloc(100 + records.length * 8);
  const allPts: number[][] = [];
  let wordOffset = 50; // 100 bytes / 2

  records.forEach((rec, idx) => {
    const coords = rec.geometry.coordinates as number[];
    const x = Number(coords[0] ?? rec.centroid[0]);
    const y = Number(coords[1] ?? rec.centroid[1]);
    allPts.push([x, y]);

    const contentLenWords = 10; // 4 (type) + 8 (X) + 8 (Y) = 20 bytes = 10 words
    const recBuf = Buffer.alloc(8 + contentLenWords * 2);
    recBuf.writeInt32BE(idx + 1, 0);
    recBuf.writeInt32BE(contentLenWords, 4);
    recBuf.writeInt32LE(1, 8); // Point
    recBuf.writeDoubleLE(x, 12);
    recBuf.writeDoubleLE(y, 20);
    shpParts.push(recBuf);

    shxBuf.writeInt32BE(wordOffset, 100 + idx * 8);
    shxBuf.writeInt32BE(contentLenWords, 100 + idx * 8 + 4);
    wordOffset += 4 + contentLenWords;
  });

  const shp = Buffer.concat(shpParts);
  const bbox = computeBbox(allPts);
  writeShpHeader(shp, shp.length / 2, 1, bbox);
  writeShpHeader(shxBuf, shxBuf.length / 2, 1, bbox);
  return { shp, shx: shxBuf };
}

function encodePolyLayer(
  records: SpatialFeatureRecord[],
  shapeType: 3 | 5, // 3 = PolyLine, 5 = Polygon
): { shp: Buffer; shx: Buffer } {
  const shpParts: Buffer[] = [Buffer.alloc(100)];
  const shxBuf = Buffer.alloc(100 + records.length * 8);
  const allPts: number[][] = [];
  let wordOffset = 50;

  records.forEach((rec, idx) => {
    const rings: number[][][] =
      shapeType === 3
        ? [rec.geometry.coordinates as number[][]]
        : (rec.geometry.coordinates as number[][][]);
    const flatPts: number[][] = [];
    const partStarts: number[] = [];
    for (const ring of rings) {
      partStarts.push(flatPts.length);
      for (const pt of ring) {
        flatPts.push(pt);
        allPts.push(pt);
      }
    }

    const rBbox = computeBbox(flatPts);
    const numParts = partStarts.length;
    const numPoints = flatPts.length;
    const contentBytes = 4 + 32 + 4 + 4 + numParts * 4 + numPoints * 16;
    const contentLenWords = contentBytes / 2;
    const recBuf = Buffer.alloc(8 + contentBytes);

    recBuf.writeInt32BE(idx + 1, 0);
    recBuf.writeInt32BE(contentLenWords, 4);
    recBuf.writeInt32LE(shapeType, 8);
    recBuf.writeDoubleLE(rBbox[0], 12);
    recBuf.writeDoubleLE(rBbox[1], 20);
    recBuf.writeDoubleLE(rBbox[2], 28);
    recBuf.writeDoubleLE(rBbox[3], 36);
    recBuf.writeInt32LE(numParts, 44);
    recBuf.writeInt32LE(numPoints, 48);

    let pos = 52;
    for (const start of partStarts) {
      recBuf.writeInt32LE(start, pos);
      pos += 4;
    }
    for (const [px, py] of flatPts) {
      recBuf.writeDoubleLE(px, pos);
      recBuf.writeDoubleLE(py, pos + 8);
      pos += 16;
    }

    shpParts.push(recBuf);
    shxBuf.writeInt32BE(wordOffset, 100 + idx * 8);
    shxBuf.writeInt32BE(contentLenWords, 100 + idx * 8 + 4);
    wordOffset += 4 + contentLenWords;
  });

  const shp = Buffer.concat(shpParts);
  const bbox = computeBbox(allPts);
  writeShpHeader(shp, shp.length / 2, shapeType, bbox);
  writeShpHeader(shxBuf, shxBuf.length / 2, shapeType, bbox);
  return { shp, shx: shxBuf };
}

export async function buildShapefileZipBuffer(records: SpatialFeatureRecord[]): Promise<Buffer> {
  const zip = new JSZip();
  const points = records.filter((r) => r.geometryType === 'Point');
  const lines = records.filter((r) => r.geometryType === 'LineString');
  const polygons = records.filter((r) => r.geometryType === 'Polygon');

  if (points.length > 0) {
    const { shp, shx } = encodePointLayer(points);
    zip.file('nusantara_points.shp', shp);
    zip.file('nusantara_points.shx', shx);
    zip.file('nusantara_points.dbf', buildDbf(points));
    zip.file('nusantara_points.prj', WGS84_PRJ);
  }

  if (lines.length > 0) {
    const { shp, shx } = encodePolyLayer(lines, 3);
    zip.file('nusantara_lines.shp', shp);
    zip.file('nusantara_lines.shx', shx);
    zip.file('nusantara_lines.dbf', buildDbf(lines));
    zip.file('nusantara_lines.prj', WGS84_PRJ);
  }

  if (polygons.length > 0) {
    const { shp, shx } = encodePolyLayer(polygons, 5);
    zip.file('nusantara_polygons.shp', shp);
    zip.file('nusantara_polygons.shx', shx);
    zip.file('nusantara_polygons.dbf', buildDbf(polygons));
    zip.file('nusantara_polygons.prj', WGS84_PRJ);
  }

  if (records.length === 0) {
    zip.file('README.txt', 'Tidak ada fitur spasial yang cocok dengan filter ekspor saat ini.');
  } else {
    zip.file(
      'README.txt',
      `Nusantara Atlas 3D Export\nTotal Fitur: ${records.length}\nProyeksi: WGS 84 (EPSG:4326)\nDibuat pada: ${new Date().toISOString()}\n`,
    );
  }

  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
