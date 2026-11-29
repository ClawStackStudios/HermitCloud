/**
 * Compact 3x3 Color-Cell Placeholder Codec (`thumbHash` string inside Layer 1 `privateExif`)
 *
 * Encodes a downsampled RGBA pixel buffer into a 27-byte (36-char Base64) 3x3 RGB
 * grid stored strictly inside Layer 1 `ShellCryption`. Decodes into an inline SVG
 * blurred data URL for zero-layout-shift justified timeline rendering prior to
 * full WebP thumbnail decryption.
 */

import { base64ToBytes, bytesToBase64 } from '../crypto/keyGen.js';

export function encodeCompactThumbHash(rgba: Uint8Array, width: number, height: number): string {
  if (width <= 0 || height <= 0 || rgba.byteLength < width * height * 4) {
    return '';
  }
  const grid = new Uint8Array(27); // 3x3 RGB cells = 9 * 3 bytes

  for (let gy = 0; gy < 3; gy++) {
    const yStart = Math.floor((gy * height) / 3);
    const yEnd = Math.max(yStart + 1, Math.floor(((gy + 1) * height) / 3));

    for (let gx = 0; gx < 3; gx++) {
      const xStart = Math.floor((gx * width) / 3);
      const xEnd = Math.max(xStart + 1, Math.floor(((gx + 1) * width) / 3));

      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;

      for (let y = yStart; y < yEnd && y < height; y++) {
        for (let x = xStart; x < xEnd && x < width; x++) {
          const idx = (y * width + x) * 4;
          rSum += rgba[idx];
          gSum += rgba[idx + 1];
          bSum += rgba[idx + 2];
          count += 1;
        }
      }

      const cellIdx = (gy * 3 + gx) * 3;
      grid[cellIdx] = count > 0 ? Math.round(rSum / count) : 24;
      grid[cellIdx + 1] = count > 0 ? Math.round(gSum / count) : 32;
      grid[cellIdx + 2] = count > 0 ? Math.round(bSum / count) : 40;
    }
  }

  return bytesToBase64(grid);
}

export function decodeThumbHashToSvgDataUrl(hashB64?: string): string | null {
  if (!hashB64) return null;
  try {
    const bytes = base64ToBytes(hashB64);
    if (bytes.byteLength !== 27) return null;

    let rects = '';
    for (let gy = 0; gy < 3; gy++) {
      for (let gx = 0; gx < 3; gx++) {
        const idx = (gy * 3 + gx) * 3;
        const hex =
          bytes[idx].toString(16).padStart(2, '0') +
          bytes[idx + 1].toString(16).padStart(2, '0') +
          bytes[idx + 2].toString(16).padStart(2, '0');
        rects += `<rect x="${gx * 10}" y="${gy * 10}" width="11" height="11" fill="#${hex}"/>`;
      }
    }

    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 30" preserveAspectRatio="none">` +
      `<filter id="b" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="4.5"/></filter>` +
      `<g filter="url(#b)" transform="scale(1.18) translate(-2.5,-2.5)">${rects}</g></svg>`;

    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  } catch {
    return null;
  }
}
