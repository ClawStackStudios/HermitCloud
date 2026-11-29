/**
 * Pure-TypeScript Binary EXIF & Capture Timestamp Parser
 *
 * Parses JPEG APP1 (`Exif\0\0`) and raw TIFF (`II` / `MM`) headers from the first
 * 128 KB slice of an image without external dependencies. Preserves camera wall-clock
 * `year`, `month`, `day` so evening photos never drift across UTC midnight.
 */

export interface ParsedExifData {
  make?: string;
  model?: string;
  cameraLabel?: string;
  lens?: string;
  fNumber?: number;
  exposureTime?: string;
  iso?: number;
  orientation?: number;
  latitude?: number;
  longitude?: number;
  capturedIsoWall?: string;
  capturedAtMs?: number;
  capturedYear?: number;
  capturedMonth?: number;
  capturedDay?: number;
}

export interface ResolvedCaptureDate {
  capturedAtMs: number;
  capturedYear: number;
  capturedMonth: number;
  capturedDay: number;
}

function readAscii(view: DataView, offset: number, count: number): string {
  const max = Math.min(view.byteLength, offset + count);
  let out = '';
  for (let i = offset; i < max; i++) {
    const ch = view.getUint8(i);
    if (ch === 0) break;
    out += String.fromCharCode(ch);
  }
  return out.trim();
}

function parseExifDateString(raw: string): {
  isoWall: string;
  ms: number;
  year: number;
  month: number;
  day: number;
} | null {
  // Format: "YYYY:MM:DD HH:MM:SS"
  const m = raw.match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const hour = Number.parseInt(m[4], 10);
  const min = Number.parseInt(m[5], 10);
  const sec = Number.parseInt(m[6], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const isoWall = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  const ms = Date.UTC(year, month - 1, day, hour, min, sec);
  return { isoWall, ms, year, month, day };
}

function formatExposureTime(num: number, den: number): string | undefined {
  if (!den || num <= 0) return undefined;
  const val = num / den;
  if (val >= 1) return `${Number(val.toFixed(1))}s`;
  const inv = Math.round(1 / val);
  return inv > 0 ? `1/${inv}s` : undefined;
}

function parseTiffRegion(bytes: Uint8Array, tiffStart: number): ParsedExifData {
  const result: ParsedExifData = {};
  if (tiffStart + 8 > bytes.byteLength) return result;
  const view = new DataView(bytes.buffer, bytes.byteOffset + tiffStart, bytes.byteLength - tiffStart);

  const byteOrder = view.getUint16(0, false);
  const little = byteOrder === 0x4949;
  if (!little && byteOrder !== 0x4d4d) return result;
  if (view.getUint16(2, little) !== 0x002a) return result;

  const typeSizes: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

  const resolveValueOffset = (entryOffset: number, type: number, count: number): number | null => {
    const unit = typeSizes[type];
    if (!unit) return null;
    const byteLen = unit * count;
    if (byteLen <= 4) return entryOffset + 8;
    const rel = view.getUint32(entryOffset + 8, little);
    return rel + byteLen <= view.byteLength ? rel : null;
  };

  const readRational = (off: number): [number, number] | null => {
    if (off + 8 > view.byteLength) return null;
    return [view.getUint32(off, little), view.getUint32(off + 4, little)];
  };

  let exifIfdOffset = 0;
  let gpsIfdOffset = 0;

  const scanIfd = (ifdOffset: number, kind: 'ifd0' | 'exif' | 'gps') => {
    if (ifdOffset <= 0 || ifdOffset + 2 > view.byteLength) return;
    const entries = view.getUint16(ifdOffset, little);
    let gpsLatRef = 'N';
    let gpsLonRef = 'E';
    let gpsLatAbs: number | undefined;
    let gpsLonAbs: number | undefined;

    for (let i = 0; i < entries; i++) {
      const entryOff = ifdOffset + 2 + i * 12;
      if (entryOff + 12 > view.byteLength) break;
      const tag = view.getUint16(entryOff, little);
      const type = view.getUint16(entryOff + 2, little);
      const count = view.getUint32(entryOff + 4, little);
      const valOff = resolveValueOffset(entryOff, type, count);
      if (valOff === null) continue;

      if (kind === 'ifd0') {
        if (tag === 0x010f && type === 2) result.make = readAscii(view, valOff, count);
        else if (tag === 0x0110 && type === 2) result.model = readAscii(view, valOff, count);
        else if (tag === 0x0112 && type === 3) result.orientation = view.getUint16(valOff, little);
        else if (tag === 0x8769 && type === 4) exifIfdOffset = view.getUint32(valOff, little);
        else if (tag === 0x8825 && type === 4) gpsIfdOffset = view.getUint32(valOff, little);
        else if (tag === 0x0132 && type === 2 && !result.capturedAtMs) {
          const dt = parseExifDateString(readAscii(view, valOff, count));
          if (dt) {
            result.capturedIsoWall = dt.isoWall;
            result.capturedAtMs = dt.ms;
            result.capturedYear = dt.year;
            result.capturedMonth = dt.month;
            result.capturedDay = dt.day;
          }
        }
      } else if (kind === 'exif') {
        if ((tag === 0x9003 || tag === 0x9004) && type === 2) {
          const dt = parseExifDateString(readAscii(view, valOff, count));
          if (dt && (tag === 0x9003 || !result.capturedAtMs)) {
            result.capturedIsoWall = dt.isoWall;
            result.capturedAtMs = dt.ms;
            result.capturedYear = dt.year;
            result.capturedMonth = dt.month;
            result.capturedDay = dt.day;
          }
        } else if (tag === 0xa434 && type === 2) {
          result.lens = readAscii(view, valOff, count);
        } else if (tag === 0x829d && type === 5) {
          const rat = readRational(valOff);
          if (rat && rat[1] > 0) result.fNumber = Number((rat[0] / rat[1]).toFixed(1));
        } else if (tag === 0x829a && type === 5) {
          const rat = readRational(valOff);
          if (rat) result.exposureTime = formatExposureTime(rat[0], rat[1]);
        } else if (tag === 0x8827) {
          result.iso = type === 3 ? view.getUint16(valOff, little) : view.getUint32(valOff, little);
        }
      } else if (kind === 'gps') {
        if (tag === 0x0001 && type === 2) gpsLatRef = readAscii(view, valOff, count).toUpperCase() || 'N';
        else if (tag === 0x0003 && type === 2) gpsLonRef = readAscii(view, valOff, count).toUpperCase() || 'E';
        else if ((tag === 0x0002 || tag === 0x0004) && type === 5 && count === 3) {
          const d = readRational(valOff);
          const m = readRational(valOff + 8);
          const s = readRational(valOff + 16);
          if (d && m && s && d[1] > 0 && m[1] > 0 && s[1] > 0) {
            const deg = d[0] / d[1] + m[0] / m[1] / 60 + s[0] / s[1] / 3600;
            if (Number.isFinite(deg)) {
              if (tag === 0x0002) gpsLatAbs = deg;
              else gpsLonAbs = deg;
            }
          }
        }
      }
    }

    if (kind === 'gps' && gpsLatAbs !== undefined && gpsLonAbs !== undefined) {
      const lat = Number((gpsLatRef === 'S' ? -gpsLatAbs : gpsLatAbs).toFixed(6));
      const lon = Number((gpsLonRef === 'W' ? -gpsLonAbs : gpsLonAbs).toFixed(6));
      if (lat !== 0 || lon !== 0) {
        result.latitude = lat;
        result.longitude = lon;
      }
    }
  };

  const firstIfd = view.getUint32(4, little);
  scanIfd(firstIfd, 'ifd0');
  if (exifIfdOffset > 0) scanIfd(exifIfdOffset, 'exif');
  if (gpsIfdOffset > 0) scanIfd(gpsIfdOffset, 'gps');

  const make = (result.make ?? '').trim();
  const model = (result.model ?? '').trim();
  if (make && model) {
    result.cameraLabel = model.toLowerCase().startsWith(make.toLowerCase()) ? model : `${make} ${model}`;
  } else if (model || make) {
    result.cameraLabel = model || make;
  }

  return result;
}

export function parseExifFromBytes(bytes: Uint8Array): ParsedExifData {
  if (bytes.byteLength < 12) return {};
  // Raw TIFF check
  if (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  ) {
    return parseTiffRegion(bytes, 0);
  }

  // JPEG SOI (`FF D8`) marker walk
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let offset = 2;
    while (offset + 4 <= bytes.byteLength) {
      if (bytes[offset] !== 0xff) break;
      const marker = bytes[offset + 1];
      if (marker === 0xda || marker === 0xd9) break; // SOS or EOI
      const segLen = view.getUint16(offset + 2, false);
      if (segLen < 2 || offset + 2 + segLen > bytes.byteLength) break;

      if (
        marker === 0xe1 &&
        segLen >= 10 &&
        bytes[offset + 4] === 0x45 &&
        bytes[offset + 5] === 0x78 &&
        bytes[offset + 6] === 0x69 &&
        bytes[offset + 7] === 0x66 &&
        bytes[offset + 8] === 0x00 &&
        bytes[offset + 9] === 0x00
      ) {
        return parseTiffRegion(bytes, offset + 10);
      }
      offset += 2 + segLen;
    }
  }
  return {};
}

export function parseDateFromFileName(fileName: string): ResolvedCaptureDate | null {
  const m = fileName.match(
    /(?:^|\D)(19\d{2}|20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[-_ T.]?([01]\d|2[0-3])[-_.]?([0-5]\d)[-_.]?([0-5]\d))?/,
  );
  if (!m) return null;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const hour = m[4] ? Number.parseInt(m[4], 10) : 12;
  const min = m[5] ? Number.parseInt(m[5], 10) : 0;
  const sec = m[6] ? Number.parseInt(m[6], 10) : 0;
  return {
    capturedAtMs: Date.UTC(year, month - 1, day, hour, min, sec),
    capturedYear: year,
    capturedMonth: month,
    capturedDay: day,
  };
}

export function resolveCaptureTimestamp(params: {
  takeoutTimestampSec?: number;
  exif?: ParsedExifData;
  fileName: string;
  lastModifiedMs: number;
}): ResolvedCaptureDate {
  if (params.takeoutTimestampSec && params.takeoutTimestampSec > 0) {
    const ms = params.takeoutTimestampSec * 1000;
    const d = new Date(ms);
    return {
      capturedAtMs: ms,
      capturedYear: d.getUTCFullYear(),
      capturedMonth: d.getUTCMonth() + 1,
      capturedDay: d.getUTCDate(),
    };
  }
  if (
    params.exif?.capturedAtMs !== undefined &&
    params.exif.capturedYear &&
    params.exif.capturedMonth &&
    params.exif.capturedDay
  ) {
    return {
      capturedAtMs: params.exif.capturedAtMs,
      capturedYear: params.exif.capturedYear,
      capturedMonth: params.exif.capturedMonth,
      capturedDay: params.exif.capturedDay,
    };
  }
  const fromName = parseDateFromFileName(params.fileName);
  if (fromName) return fromName;

  const fallback = new Date(params.lastModifiedMs || Date.now());
  return {
    capturedAtMs: fallback.getTime(),
    capturedYear: fallback.getFullYear(),
    capturedMonth: fallback.getMonth() + 1,
    capturedDay: fallback.getDate(),
  };
}
