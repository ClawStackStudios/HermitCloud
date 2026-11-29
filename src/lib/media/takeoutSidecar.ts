/**
 * Google Takeout Sidecar JSON Pairing (`IMG_1234.JPG.supplemental-metadata.json`)
 *
 * When migrating from Google Photos, Google Takeout places `photoTakenTime`,
 * `description`, and `geoData` into companion `.json` sidecars. Pairing them
 * client-side before encryption preserves authentic capture dates with zero server leakage.
 */

export interface TakeoutMetadata {
  timestampSec?: number;
  description?: string;
  latitude?: number;
  longitude?: number;
}

const SUPPORTED_MEDIA_EXT = /\.(jpe?g|png|webp|gif|avif|bmp|mp4|webm|mov|m4v)$/i;

export function normalizeSidecarTargetKey(jsonFileName: string): string | null {
  const base = jsonFileName.trim();
  if (!base.toLowerCase().endsWith('.json')) return null;

  // Strip ".supplemental-metadata.json", ".suppl.json", or plain ".json"
  const stripped = base
    .replace(/\.supplemental-metadata\.json$/i, '')
    .replace(/\.suppl[^.]*\.json$/i, '')
    .replace(/\.json$/i, '');

  return stripped.toLowerCase();
}

export function parseTakeoutSidecarJson(jsonText: string): TakeoutMetadata | null {
  try {
    const data = JSON.parse(jsonText) as Record<string, unknown>;
    if (!data || typeof data !== 'object') return null;

    const out: TakeoutMetadata = {};
    const takenObj = data.photoTakenTime as Record<string, unknown> | undefined;
    if (takenObj && (typeof takenObj.timestamp === 'string' || typeof takenObj.timestamp === 'number')) {
      const ts = Number.parseInt(String(takenObj.timestamp), 10);
      if (Number.isFinite(ts) && ts > 0) out.timestampSec = ts;
    }

    if (typeof data.description === 'string' && data.description.trim()) {
      out.description = data.description.trim();
    }

    const geo = (data.geoDataExif ?? data.geoData) as Record<string, unknown> | undefined;
    if (geo && typeof geo.latitude === 'number' && typeof geo.longitude === 'number') {
      if (geo.latitude !== 0 || geo.longitude !== 0) {
        out.latitude = Number(geo.latitude.toFixed(6));
        out.longitude = Number(geo.longitude.toFixed(6));
      }
    }

    return out;
  } catch {
    return null;
  }
}

export function isSupportedMediaFile(file: { name: string; type?: string }): boolean {
  const mime = (file.type ?? '').toLowerCase();
  if (mime.startsWith('image/') || mime.startsWith('video/')) return true;
  return SUPPORTED_MEDIA_EXT.test(file.name);
}

export async function pairDroppedFilesWithTakeout<T extends { name: string; type?: string; text: () => Promise<string> }>(
  files: Iterable<T>,
): Promise<Array<{ file: T; takeout?: TakeoutMetadata }>> {
  const mediaFiles: T[] = [];
  const sidecarMap = new Map<string, TakeoutMetadata>();

  for (const f of files) {
    if (f.name.toLowerCase().endsWith('.json')) {
      const key = normalizeSidecarTargetKey(f.name);
      if (key) {
        const meta = parseTakeoutSidecarJson(await f.text());
        if (meta) sidecarMap.set(key, meta);
      }
    } else if (isSupportedMediaFile(f)) {
      mediaFiles.push(f);
    }
  }

  return mediaFiles.map((file) => {
    const exactKey = file.name.toLowerCase();
    const stemKey = file.name.replace(/\.[^.]+$/, '').toLowerCase();
    const takeout = sidecarMap.get(exactKey) ?? sidecarMap.get(stemKey);
    return takeout ? { file, takeout } : { file };
  });
}
