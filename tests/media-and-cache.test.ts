import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ThumbnailUrlCache } from '../src/lib/cache/thumbnailUrlCache.js';
import { parseExifFromBytes, resolveCaptureTimestamp } from '../src/lib/media/exifParser.js';
import { pairDroppedFilesWithTakeout, parseTakeoutSidecarJson } from '../src/lib/media/takeoutSidecar.js';
import { decodeThumbHashToSvgDataUrl, encodeCompactThumbHash } from '../src/lib/media/thumbHash.js';

describe('EXIF, Google Takeout Sidecar, ThumbHash & Bounded Blob URL Cache', () => {
  it('parses TIFF/EXIF make, model, camera wall-clock date, and resolves fallback timestamps', () => {
    // Minimal valid little-endian TIFF header with Make ("Ricoh"), Model ("Ricoh GR III"), DateTime ("2024:10:31 23:45:10")
    const buf = new Uint8Array(160);
    const view = new DataView(buf.buffer);
    buf[0] = 0x49; buf[1] = 0x49; // "II"
    view.setUint16(2, 0x002a, true);
    view.setUint32(4, 8, true); // IFD0 offset = 8
    view.setUint16(8, 3, true); // 3 entries

    const writeAsciiEntry = (idx: number, tag: number, str: string, valOffset: number) => {
      const off = 10 + idx * 12;
      view.setUint16(off, tag, true);
      view.setUint16(off + 2, 2, true); // ASCII
      view.setUint32(off + 4, str.length + 1, true);
      view.setUint32(off + 8, valOffset, true);
      for (let i = 0; i < str.length; i++) buf[valOffset + i] = str.charCodeAt(i);
      buf[valOffset + str.length] = 0;
    };

    writeAsciiEntry(0, 0x010f, 'Ricoh', 60);
    writeAsciiEntry(1, 0x0110, 'Ricoh GR III', 72);
    writeAsciiEntry(2, 0x0132, '2024:10:31 23:45:10', 96);

    const parsed = parseExifFromBytes(buf);
    assert.equal(parsed.cameraLabel, 'Ricoh GR III'); // Deduplicated prefix
    assert.equal(parsed.capturedYear, 2024);
    assert.equal(parsed.capturedMonth, 10);
    assert.equal(parsed.capturedDay, 31); // Stays Oct 31 even near midnight!

    // Filename fallback date parsing
    const resolved = resolveCaptureTimestamp({
      fileName: 'PXL_20230815_142201.jpg',
      lastModifiedMs: 0,
    });
    assert.equal(resolved.capturedYear, 2023);
    assert.equal(resolved.capturedMonth, 8);
    assert.equal(resolved.capturedDay, 15);
  });

  it('pairs Google Takeout .supplemental-metadata.json sidecars and ignores 0,0 null-island GPS', async () => {
    const sidecarJson = JSON.stringify({
      photoTakenTime: { timestamp: '1700000000' },
      description: 'Trip to Kyoto',
      geoData: { latitude: 0.0, longitude: 0.0 },
    });
    const parsed = parseTakeoutSidecarJson(sidecarJson);
    assert.equal(parsed?.timestampSec, 1700000000);
    assert.equal(parsed?.description, 'Trip to Kyoto');
    assert.equal(parsed?.latitude, undefined);

    const mockFiles = [
      { name: 'IMG_9001.JPG', type: 'image/jpeg', text: async () => '' },
      { name: 'IMG_9001.JPG.supplemental-metadata.json', type: 'application/json', text: async () => sidecarJson },
    ];
    const paired = await pairDroppedFilesWithTakeout(mockFiles);
    assert.equal(paired.length, 1);
    assert.equal(paired[0].file.name, 'IMG_9001.JPG');
    assert.equal(paired[0].takeout?.timestampSec, 1700000000);
  });

  it('encodes 3x3 RGBA color cells into compact thumbHash and decodes blurred SVG data URL', () => {
    const rgba = new Uint8Array(6 * 6 * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 12;
      rgba[i + 1] = 148;
      rgba[i + 2] = 196;
      rgba[i + 3] = 255;
    }
    const hash = encodeCompactThumbHash(rgba, 6, 6);
    assert.ok(hash.length > 10);
    const svgUrl = decodeThumbHashToSvgDataUrl(hash);
    assert.ok(svgUrl?.startsWith('data:image/svg+xml;utf8,'));
  });

  it('evicts oldest decrypted Blob URLs via URL.revokeObjectURL and purges cleanly on lock', async () => {
    const created: string[] = [];
    const revoked: string[] = [];
    let counter = 0;

    const cache = new ThumbnailUrlCache(8, {
      createUrl: () => {
        const u = `blob:hc-${++counter}`;
        created.push(u);
        return u;
      },
      revokeUrl: (u) => revoked.push(u),
    });

    for (let i = 1; i <= 10; i++) {
      await cache.getOrLoad(`asset-${i}`, async () => new Blob([`img-${i}`]));
    }
    assert.equal(cache.size, 8);
    assert.deepEqual(revoked, ['blob:hc-1', 'blob:hc-2']);

    cache.clearAll();
    assert.equal(cache.size, 0);
    assert.equal(revoked.length, 10);
  });
});
