/**
 * Sharded Ciphertext Blob Store (`data/blobs/{thumbs,originals}/aa/bb/<uuid>.enc`)
 *
 * Security & Reliability Invariants:
 * 1. User-supplied filenames NEVER touch filesystem paths; all IDs are strict UUIDv4.
 * 2. Uploads write into `staging/<uploadId>/` and only enter `thumbs/` or `originals/`
 *    via atomic `fsync` + `fs.renameSync` prior to SQLite commit.
 * 3. Byte-range reads (`start`, `end`) allow constant-memory 4 MB chunk streaming.
 * 4. Trash purge deletes SQLite metadata BEFORE unlinking blobs so crashes never create
 *    dangling database rows.
 */

import fs from 'node:fs';
import path from 'node:path';
import { generateUuid } from '../../lib/crypto/keyGen.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type BlobTier = 'thumbs' | 'originals';

export interface StagingSession {
  uploadId: string;
  ownerUuid: string;
  assetId: string;
  origBlobId: string;
  thumbBlobId: string;
  expectedPlainSizeBytes: number;
  expectedChunks: number;
  receivedChunks: number;
  thumbWritten: boolean;
  createdAtMs: number;
}

export class BlobStoreError extends Error {
  readonly statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'BlobStoreError';
    this.statusCode = statusCode;
  }
}

export function assertValidUuid(id: string, label = 'identifier'): string {
  const clean = (id ?? '').trim().toLowerCase();
  if (!UUID_RE.test(clean)) {
    throw new BlobStoreError(`Invalid ${label} format`, 400);
  }
  return clean;
}

export class ShardedBlobStore {
  private readonly rootDir: string;
  private readonly stagingDir: string;
  private readonly sessions = new Map<string, StagingSession>();

  constructor(dataDir: string) {
    this.rootDir = path.join(dataDir, 'blobs');
    this.stagingDir = path.join(this.rootDir, 'staging');
    fs.mkdirSync(path.join(this.rootDir, 'thumbs'), { recursive: true });
    fs.mkdirSync(path.join(this.rootDir, 'originals'), { recursive: true });
    fs.mkdirSync(this.stagingDir, { recursive: true });
    this.sweepStaleStaging();
  }

  private shardedPath(tier: BlobTier, blobId: string): string {
    const clean = assertValidUuid(blobId, 'blobId');
    const hex = clean.replace(/-/g, '');
    const shardA = hex.slice(0, 2);
    const shardB = hex.slice(2, 4);
    return path.join(this.rootDir, tier, shardA, shardB, `${clean}.enc`);
  }

  private stagingSessionDir(uploadId: string): string {
    return path.join(this.stagingDir, assertValidUuid(uploadId, 'uploadId'));
  }

  private stagingMetaPath(uploadId: string): string {
    return path.join(this.stagingSessionDir(uploadId), 'session.json');
  }

  private persistSession(session: StagingSession): void {
    fs.writeFileSync(this.stagingMetaPath(session.uploadId), JSON.stringify(session), 'utf8');
  }

  initStaging(params: {
    ownerUuid: string;
    assetId: string;
    origBlobId: string;
    thumbBlobId: string;
    expectedPlainSizeBytes: number;
    expectedChunks: number;
  }): StagingSession {
    const assetId = assertValidUuid(params.assetId, 'assetId');
    const origBlobId = assertValidUuid(params.origBlobId, 'origBlobId');
    const thumbBlobId = assertValidUuid(params.thumbBlobId, 'thumbBlobId');
    const uploadId = generateUuid();

    const dir = this.stagingSessionDir(uploadId);
    fs.mkdirSync(dir, { recursive: true });

    const session: StagingSession = {
      uploadId,
      ownerUuid: params.ownerUuid,
      assetId,
      origBlobId,
      thumbBlobId,
      expectedPlainSizeBytes: params.expectedPlainSizeBytes,
      expectedChunks: params.expectedChunks,
      receivedChunks: 0,
      thumbWritten: false,
      createdAtMs: Date.now(),
    };
    this.sessions.set(uploadId, session);
    this.persistSession(session);
    return session;
  }

  getSession(uploadId: string, ownerUuid: string): StagingSession {
    const cleanId = assertValidUuid(uploadId, 'uploadId');
    let session = this.sessions.get(cleanId);
    if (!session) {
      const metaPath = this.stagingMetaPath(cleanId);
      if (fs.existsSync(metaPath)) {
        try {
          session = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as StagingSession;
          this.sessions.set(cleanId, session);
        } catch {
          session = undefined;
        }
      }
    }
    if (!session || session.ownerUuid !== ownerUuid) {
      throw new BlobStoreError('Upload session not found', 404);
    }
    return session;
  }

  writeStagingThumb(uploadId: string, ownerUuid: string, bytes: Buffer): void {
    const session = this.getSession(uploadId, ownerUuid);
    if (bytes.byteLength < 36) {
      throw new BlobStoreError('Encrypted thumbnail payload is too small', 400);
    }
    const thumbPart = path.join(this.stagingSessionDir(session.uploadId), 'thumb.part');
    fs.writeFileSync(thumbPart, bytes);
    session.thumbWritten = true;
    this.persistSession(session);
  }

  appendStagingChunk(uploadId: string, ownerUuid: string, chunkIndex: number, bytes: Buffer): void {
    const session = this.getSession(uploadId, ownerUuid);
    if (chunkIndex === session.receivedChunks - 1 && chunkIndex >= 0) {
      // Idempotent retry of the immediately preceding chunk (e.g., response timeout)
      return;
    }
    if (chunkIndex !== session.receivedChunks) {
      throw new BlobStoreError(
        `Out-of-order chunk index ${chunkIndex} (expected ${session.receivedChunks})`,
        409,
      );
    }
    if (chunkIndex >= session.expectedChunks) {
      throw new BlobStoreError('Chunk index exceeds declared chunk count', 400);
    }
    const origPart = path.join(this.stagingSessionDir(session.uploadId), 'orig.part');
    const flags = chunkIndex === 0 ? 'w' : 'a';
    const fd = fs.openSync(origPart, flags);
    try {
      fs.writeSync(fd, bytes);
    } finally {
      fs.closeSync(fd);
    }
    session.receivedChunks += 1;
    this.persistSession(session);
  }

  commitStaging(uploadId: string, ownerUuid: string): { origBytesOnDisk: number; thumbBytesOnDisk: number } {
    const session = this.getSession(uploadId, ownerUuid);
    if (!session.thumbWritten) {
      throw new BlobStoreError('Thumbnail has not been uploaded for this session', 400);
    }
    if (session.receivedChunks !== session.expectedChunks) {
      throw new BlobStoreError(
        `Incomplete upload (${session.receivedChunks}/${session.expectedChunks} chunks received)`,
        400,
      );
    }

    const dir = this.stagingSessionDir(session.uploadId);
    const thumbPart = path.join(dir, 'thumb.part');
    const origPart = path.join(dir, 'orig.part');

    const thumbDest = this.shardedPath('thumbs', session.thumbBlobId);
    const origDest = this.shardedPath('originals', session.origBlobId);

    fs.mkdirSync(path.dirname(thumbDest), { recursive: true });
    fs.mkdirSync(path.dirname(origDest), { recursive: true });

    for (const file of [thumbPart, origPart]) {
      const fd = fs.openSync(file, 'r+');
      try {
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
    }

    const thumbBytesOnDisk = fs.statSync(thumbPart).size;
    const origBytesOnDisk = fs.statSync(origPart).size;

    fs.renameSync(thumbPart, thumbDest);
    fs.renameSync(origPart, origDest);

    this.sessions.delete(session.uploadId);
    fs.rmSync(dir, { recursive: true, force: true });

    return { origBytesOnDisk, thumbBytesOnDisk };
  }

  abortStaging(uploadId: string, ownerUuid: string): void {
    const cleanId = assertValidUuid(uploadId, 'uploadId');
    const session = this.sessions.get(cleanId);
    if (session && session.ownerUuid === ownerUuid) {
      this.sessions.delete(cleanId);
      fs.rmSync(this.stagingSessionDir(cleanId), { recursive: true, force: true });
    }
  }

  statBlob(tier: BlobTier, blobId: string): { size: number; filePath: string } {
    const filePath = this.shardedPath(tier, blobId);
    if (!fs.existsSync(filePath)) {
      throw new BlobStoreError('Encrypted media blob missing on disk', 404);
    }
    const stat = fs.statSync(filePath);
    return { size: stat.size, filePath };
  }

  createReadStream(tier: BlobTier, blobId: string, range?: { start: number; end: number }): fs.ReadStream {
    const { filePath } = this.statBlob(tier, blobId);
    return range ? fs.createReadStream(filePath, { start: range.start, end: range.end }) : fs.createReadStream(filePath);
  }

  deleteBlobIfExists(tier: BlobTier, blobId: string): void {
    try {
      const filePath = this.shardedPath(tier, blobId);
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch (err) {
      console.error(`[BlobStore] Failed to unlink ${tier}/${blobId}:`, err);
    }
  }

  sweepStaleStaging(maxAgeMs = 24 * 60 * 60 * 1000): void {
    const cutoff = Date.now() - maxAgeMs;
    for (const [id, session] of this.sessions.entries()) {
      if (session.createdAtMs < cutoff) {
        this.sessions.delete(id);
      }
    }
    if (!fs.existsSync(this.stagingDir)) return;
    for (const entry of fs.readdirSync(this.stagingDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const fullPath = path.join(this.stagingDir, entry.name);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.mtimeMs < cutoff) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        }
      } catch {
        // Ignore concurrent cleanup
      }
    }
  }

  getStorageStats(): { originalsCount: number; originalsBytes: number; thumbsCount: number; thumbsBytes: number } {
    const walkEncStats = (dir: string): { count: number; bytes: number } => {
      if (!fs.existsSync(dir)) return { count: 0, bytes: 0 };
      let count = 0;
      let bytes = 0;
      const stack = [dir];
      while (stack.length > 0) {
        const current = stack.pop()!;
        for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
          const full = path.join(current, entry.name);
          if (entry.isDirectory()) {
            stack.push(full);
          } else if (entry.isFile() && entry.name.endsWith('.enc')) {
            count += 1;
            bytes += fs.statSync(full).size;
          }
        }
      }
      return { count, bytes };
    };

    const originals = walkEncStats(path.join(this.rootDir, 'originals'));
    const thumbs = walkEncStats(path.join(this.rootDir, 'thumbs'));
    return {
      originalsCount: originals.count,
      originalsBytes: originals.bytes,
      thumbsCount: thumbs.count,
      thumbsBytes: thumbs.bytes,
    };
  }
}
