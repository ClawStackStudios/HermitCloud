/**
 * Zero-Knowledge Client Photo Ingestion Pipeline (`photoIngestionService.ts`)
 *
 * Orchestrates:
 * 1. Google Takeout `.json` sidecar pairing
 * 2. Bounded 4 MB `File.slice()` keyed deduplication HMAC calculation
 * 3. Pre-upload server deduplication check (`/api/uploads/check-dedup`)
 * 4. Client-side EXIF extraction + orientation-safe `360px` WebP thumbnail + Layer-1 `thumbHash`
 * 5. Per-asset 32-byte `FEK` sealing + 4 MB `HC01` chunked `AES-GCM-256` upload
 */

import {
  DEFAULT_PLAIN_CHUNK_BYTES,
  type PrivateAssetMeta,
  computeDedupHmacFromAsyncChunks,
  createStreamHeader,
  deriveAssetSubkey,
  deriveDedupKey,
  encryptPrivateMeta,
  encryptStreamChunk,
  encryptWholeStream,
  generateAssetFek,
  wrapAssetFek,
} from '../../lib/crypto/assetCrypto.js';
import { generateUuid } from '../../lib/crypto/keyGen.js';
import type { ShellKey } from '../../lib/crypto/shellCryption.js';
import { generateBrowserMediaPreview } from '../../lib/media/browserThumbnailer.js';
import { parseExifFromBytes, resolveCaptureTimestamp } from '../../lib/media/exifParser.js';
import { type TakeoutMetadata, pairDroppedFilesWithTakeout } from '../../lib/media/takeoutSidecar.js';
import { restApi } from './restAdapter.js';

export type IngestionItemStatus = 'queued' | 'hashing' | 'duplicate' | 'encrypting' | 'uploading' | 'done' | 'error';

export interface IngestionJobItem {
  id: string;
  fileName: string;
  sizeBytes: number;
  status: IngestionItemStatus;
  progressPct: number;
  errorMessage?: string;
}

async function computeFileDedupHmac(file: File, dedupKey: Uint8Array): Promise<string> {
  async function* sliceStream(): AsyncGenerator<Uint8Array> {
    if (file.size === 0) {
      yield new Uint8Array(0);
      return;
    }
    for (let offset = 0; offset < file.size; offset += DEFAULT_PLAIN_CHUNK_BYTES) {
      const slice = file.slice(offset, Math.min(offset + DEFAULT_PLAIN_CHUNK_BYTES, file.size));
      yield new Uint8Array(await slice.arrayBuffer());
    }
  }
  return computeDedupHmacFromAsyncChunks(dedupKey, sliceStream());
}

export async function ingestDroppedFiles(params: {
  files: File[];
  huKey: string;
  ownerUuid: string;
  shellKey: ShellKey;
  concurrency?: number;
  onQueueUpdate: (items: IngestionJobItem[]) => void;
  onAssetUploaded?: () => void;
}): Promise<{ uploaded: number; duplicates: number; failed: number }> {
  const paired = await pairDroppedFilesWithTakeout(params.files);
  if (paired.length === 0) {
    return { uploaded: 0, duplicates: 0, failed: 0 };
  }

  const dedupKey = deriveDedupKey(params.huKey, params.ownerUuid);
  const jobs: Array<{ item: IngestionJobItem; file: File; takeout?: TakeoutMetadata }> = paired.map((p) => ({
    item: {
      id: generateUuid(),
      fileName: p.file.name,
      sizeBytes: p.file.size,
      status: 'queued',
      progressPct: 0,
    },
    file: p.file,
    takeout: p.takeout,
  }));

  const notify = () => params.onQueueUpdate(jobs.map((j) => ({ ...j.item })));
  notify();

  let uploaded = 0;
  let duplicates = 0;
  let failed = 0;
  let cursor = 0;
  const workerCount = Math.min(params.concurrency ?? 2, jobs.length);

  const runWorker = async () => {
    while (cursor < jobs.length) {
      const idx = cursor++;
      const job = jobs[idx];
      try {
        job.item.status = 'hashing';
        job.item.progressPct = 10;
        notify();

        const dedupHmac = await computeFileDedupHmac(job.file, dedupKey);
        const dedupCheck = await restApi.checkDedup([dedupHmac]);
        if (dedupCheck.existing[dedupHmac]) {
          job.item.status = 'duplicate';
          job.item.progressPct = 100;
          duplicates += 1;
          notify();
          continue;
        }

        job.item.status = 'encrypting';
        job.item.progressPct = 25;
        notify();

        const headerBytes = new Uint8Array(await job.file.slice(0, 131072).arrayBuffer());
        const exif = parseExifFromBytes(headerBytes);
        const preview = await generateBrowserMediaPreview(job.file);
        const capture = resolveCaptureTimestamp({
          takeoutTimestampSec: job.takeout?.timestampSec,
          exif,
          fileName: job.file.name,
          lastModifiedMs: job.file.lastModified,
        });

        const assetId = generateUuid();
        const origBlobId = generateUuid();
        const thumbBlobId = generateUuid();
        const fek = generateAssetFek();

        const wrappedFek = await wrapAssetFek(fek, params.shellKey, assetId);
        const privMeta: PrivateAssetMeta = {
          thumbHash: preview.thumbHash,
          description: job.takeout?.description,
          latitude: exif.latitude ?? job.takeout?.latitude,
          longitude: exif.longitude ?? job.takeout?.longitude,
          make: exif.make,
          model: exif.model,
          lens: exif.lens,
          fNumber: exif.fNumber,
          exposureTime: exif.exposureTime,
          iso: exif.iso,
          originalCapturedIso: exif.capturedIsoWall,
        };
        const privateExif = await encryptPrivateMeta(privMeta, fek, assetId);

        const thumbSubkey = await deriveAssetSubkey(fek, assetId, 'thumb');
        const origSubkey = await deriveAssetSubkey(fek, assetId, 'orig');
        const encryptedThumb = await encryptWholeStream(preview.thumbBytes, thumbSubkey, thumbBlobId);

        const totalChunks = Math.max(1, Math.ceil(job.file.size / DEFAULT_PLAIN_CHUNK_BYTES));
        job.item.status = 'uploading';
        job.item.progressPct = 40;
        notify();

        const { uploadId } = await restApi.initUpload({
          assetId,
          origBlobId,
          thumbBlobId,
          expectedPlainSizeBytes: job.file.size,
          expectedChunks: totalChunks,
        });

        await restApi.putUploadThumb(uploadId, encryptedThumb);

        const { header, baseNonce } = createStreamHeader(DEFAULT_PLAIN_CHUNK_BYTES);
        for (let c = 0; c < totalChunks; c++) {
          const start = c * DEFAULT_PLAIN_CHUNK_BYTES;
          const end = Math.min(start + DEFAULT_PLAIN_CHUNK_BYTES, job.file.size);
          const plainSlice = new Uint8Array(await job.file.slice(start, end).arrayBuffer());
          const encSlice = await encryptStreamChunk({
            subkey: origSubkey,
            baseNonce,
            blobId: origBlobId,
            chunkIndex: c,
            isFinal: c === totalChunks - 1,
            plaintext: plainSlice,
          });

          let wireChunk = encSlice;
          if (c === 0) {
            wireChunk = new Uint8Array(header.byteLength + encSlice.byteLength);
            wireChunk.set(header, 0);
            wireChunk.set(encSlice, header.byteLength);
          }

          await restApi.putUploadChunk(uploadId, c, wireChunk);
          job.item.progressPct = 45 + Math.round(((c + 1) / totalChunks) * 45);
          notify();
        }

        await restApi.completeUpload(uploadId, {
          dedupHmac,
          mediaKind: preview.mediaKind,
          width: preview.width,
          height: preview.height,
          durationMs: preview.durationMs,
          sizeBytes: job.file.size,
          capturedAtMs: capture.capturedAtMs,
          capturedYear: capture.capturedYear,
          capturedMonth: capture.capturedMonth,
          capturedDay: capture.capturedDay,
          wrappedFek,
          privateExif,
          fileName: job.file.name,
          mimeType: job.file.type || (preview.mediaKind === 'video' ? 'video/mp4' : 'image/jpeg'),
          cameraLabel: exif.cameraLabel ?? '',
          tags: [],
        });

        job.item.status = 'done';
        job.item.progressPct = 100;
        uploaded += 1;
        notify();
        params.onAssetUploaded?.();
      } catch (err) {
        job.item.status = 'error';
        job.item.errorMessage = err instanceof Error ? err.message : 'Upload failed';
        failed += 1;
        notify();
      }
    }
  };

  await Promise.all(Array.from({ length: workerCount }, () => runWorker()));
  return { uploaded, duplicates, failed };
}
