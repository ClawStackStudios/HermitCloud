/**
 * Browser-Side Orientation-Safe Thumbnail & Poster Extractor
 *
 * Generates encrypted-ready `360px` WebP thumbnails and 27-byte blurred grid
 * placeholders completely inside the browser, releasing `ImageBitmap` and temporary
 * `ObjectURL` handles immediately so batch imports keep flat GPU/heap memory.
 */

import { encodeCompactThumbHash } from './thumbHash.js';

export interface GeneratedMediaPreview {
  mediaKind: 'image' | 'video';
  width: number;
  height: number;
  durationMs: number;
  thumbBytes: Uint8Array;
  thumbHash: string;
}

const THUMB_MAX_EDGE = 360;

async function canvasToWebpBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else {
          canvas.toBlob(
            (fallback) => (fallback ? resolve(fallback) : reject(new Error('Canvas thumbnail encode failed'))),
            'image/jpeg',
            0.82,
          );
        }
      },
      'image/webp',
      0.8,
    );
  });
  return new Uint8Array(await blob.arrayBuffer());
}

function sampleThumbHashFromSource(source: CanvasImageSource, srcW: number, srcH: number): string {
  const sampleCanvas = document.createElement('canvas');
  sampleCanvas.width = 18;
  sampleCanvas.height = 18;
  const ctx = sampleCanvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, srcW, srcH, 0, 0, 18, 18);
  const imgData = ctx.getImageData(0, 0, 18, 18);
  return encodeCompactThumbHash(new Uint8Array(imgData.data.buffer), 18, 18);
}

export async function generateImageThumbnail(file: File): Promise<GeneratedMediaPreview> {
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const width = Math.max(1, bitmap.width);
    const height = Math.max(1, bitmap.height);
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(width, height));
    const thumbW = Math.max(1, Math.round(width * scale));
    const thumbH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    ctx.drawImage(bitmap, 0, 0, thumbW, thumbH);

    const thumbHash = sampleThumbHashFromSource(canvas, thumbW, thumbH);
    const thumbBytes = await canvasToWebpBytes(canvas);
    canvas.width = 0;
    canvas.height = 0;

    return {
      mediaKind: 'image',
      width,
      height,
      durationMs: 0,
      thumbBytes,
      thumbHash,
    };
  } finally {
    bitmap.close();
  }
}

export async function generateVideoPoster(file: File): Promise<GeneratedMediaPreview> {
  const tempUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error(`Unable to decode video metadata for ${file.name}`));
      video.src = tempUrl;
    });

    const durationSec = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const seekTarget = durationSec > 0 ? Math.min(1.0, durationSec * 0.1) : 0;

    await new Promise<void>((resolve) => {
      const onSeeked = () => {
        video.removeEventListener('seeked', onSeeked);
        resolve();
      };
      video.addEventListener('seeked', onSeeked);
      try {
        video.currentTime = seekTarget;
      } catch {
        resolve();
      }
      setTimeout(resolve, 1200);
    });

    const width = Math.max(1, video.videoWidth || 1280);
    const height = Math.max(1, video.videoHeight || 720);
    const scale = Math.min(1, THUMB_MAX_EDGE / Math.max(width, height));
    const thumbW = Math.max(1, Math.round(width * scale));
    const thumbH = Math.max(1, Math.round(height * scale));

    const canvas = document.createElement('canvas');
    canvas.width = thumbW;
    canvas.height = thumbH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D canvas context unavailable');
    ctx.drawImage(video, 0, 0, thumbW, thumbH);

    const thumbHash = sampleThumbHashFromSource(canvas, thumbW, thumbH);
    const thumbBytes = await canvasToWebpBytes(canvas);
    canvas.width = 0;
    canvas.height = 0;

    return {
      mediaKind: 'video',
      width,
      height,
      durationMs: Math.round(durationSec * 1000),
      thumbBytes,
      thumbHash,
    };
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(tempUrl);
  }
}

export async function generateBrowserMediaPreview(file: File): Promise<GeneratedMediaPreview> {
  const isVideo =
    file.type.toLowerCase().startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
  return isVideo ? generateVideoPoster(file) : generateImageThumbnail(file);
}
