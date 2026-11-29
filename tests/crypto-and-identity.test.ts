import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  CLAW_KEY_RE,
  LOBSTER_KEY_RE,
  API_TOKEN_RE,
  generateApiToken,
  generateClawKey,
  generateLobsterKey,
  generateShareSecret,
  generateUuid,
  sha256Hex,
} from '../src/lib/crypto/keyGen.js';
import {
  ShellCryptionError,
  decryptEnvelope,
  deriveShellKey,
  encryptEnvelope,
} from '../src/lib/crypto/shellCryption.js';
import {
  computeDedupHmacBuffer,
  decryptPrivateMeta,
  decryptSanitizedShareMeta,
  decryptWholeStream,
  deriveAssetSubkey,
  deriveDedupKey,
  deriveShareKey,
  encryptPrivateMeta,
  encryptSanitizedShareMeta,
  encryptWholeStream,
  generateAssetFek,
  unwrapAssetFek,
  unwrapFekFromShare,
  wrapAssetFek,
  wrapFekForShare,
} from '../src/lib/crypto/assetCrypto.js';
import {
  IdentityFileError,
  buildIdentityFile,
  identityFileName,
  parseIdentityFileText,
  serializeIdentityFile,
} from '../src/lib/identityFile.js';

describe('ClawKeys & ShellCryption Primitives', () => {
  it('mints canonical hu-, lb-, and api- prefixed keys', () => {
    const hu = generateClawKey();
    const lb = generateLobsterKey();
    const api = generateApiToken();
    assert.match(hu, CLAW_KEY_RE);
    assert.equal(hu.length, 67);
    assert.match(lb, LOBSTER_KEY_RE);
    assert.equal(lb.length, 67);
    assert.match(api, API_TOKEN_RE);
    assert.equal(api.length, 36);
  });

  it('produces byte-compatible envelopes across native WebCrypto and HTTP LAN fallback', async () => {
    const hu = generateClawKey();
    const uuid = generateUuid();
    const nativeKey = await deriveShellKey(hu, uuid, false);
    const fallbackKey = await deriveShellKey(hu, uuid, true);

    // Seal with native WebCrypto, open with pure-TS fallback (and vice-versa)
    const envNative = await encryptEnvelope('secret-pearl-123', nativeKey, 'test:1');
    assert.equal(await decryptEnvelope(envNative, fallbackKey, 'test:1'), 'secret-pearl-123');

    const envFallback = await encryptEnvelope('lan-http-origin-ok', fallbackKey, 'test:2');
    assert.equal(await decryptEnvelope(envFallback, nativeKey, 'test:2'), 'lan-http-origin-ok');
  });

  it('fails closed on AAD mismatch or tampered ciphertext', async () => {
    const hu = generateClawKey();
    const key = await deriveShellKey(hu, generateUuid());
    const env = await encryptEnvelope('top-secret', key, 'assets_fek:abc');

    await assert.rejects(() => decryptEnvelope(env, key, 'assets_fek:wrong'), ShellCryptionError);

    const parsed = JSON.parse(env);
    parsed.ct = parsed.ct.slice(0, -4) + 'AAAA';
    await assert.rejects(() => decryptEnvelope(JSON.stringify(parsed), key, 'assets_fek:abc'), ShellCryptionError);
  });
});

describe('Per-Asset FEK, HC-STREAM-v1 Chunking, Share Wrapping & Dedup HMAC', () => {
  it('wraps/unwraps FEK, seals private EXIF + thumbHash, and sanitizes GPS on share', async () => {
    const hu = generateClawKey();
    const ownerUuid = generateUuid();
    const assetId = generateUuid();
    const shareId = generateUuid();
    const shareToken = 'shr_testtoken123';
    const shareSecret = generateShareSecret();

    const shellKey = await deriveShellKey(hu, ownerUuid);
    const fek = generateAssetFek();
    const wrapped = await wrapAssetFek(fek, shellKey, assetId);
    const unwrapped = await unwrapAssetFek(wrapped, shellKey, assetId);
    assert.deepEqual(unwrapped, fek);

    const meta = {
      thumbHash: 'dGh1bWJoYXNo',
      description: 'Golden Gate at dusk',
      latitude: 37.8199,
      longitude: -122.4783,
      make: 'Fujifilm',
      model: 'X100VI',
      iso: 400,
    };
    const encMeta = await encryptPrivateMeta(meta, fek, assetId);
    assert.ok(!encMeta.includes('37.8199'));
    assert.deepEqual(await decryptPrivateMeta(encMeta, fek, assetId), meta);

    // Zero-knowledge share link re-wrapping (GPS stripped when includeExif = false)
    const shareKey = await deriveShareKey(shareSecret, shareToken);
    const shareWrappedFek = await wrapFekForShare(fek, shareKey, shareId, assetId);
    assert.deepEqual(await unwrapFekFromShare(shareWrappedFek, shareKey, shareId, assetId), fek);

    const sanitized = await encryptSanitizedShareMeta(meta, shareKey, shareId, assetId, false);
    const openedSanitized = await decryptSanitizedShareMeta(sanitized, shareKey, shareId, assetId);
    assert.equal(openedSanitized.thumbHash, 'dGh1bWJoYXNo');
    assert.equal(openedSanitized.latitude, undefined);
    assert.equal(openedSanitized.longitude, undefined);
  });

  it('streams multi-chunk HC01 media and rejects swapped or truncated chunks', async () => {
    const fek = generateAssetFek();
    const assetId = generateUuid();
    const blobId = generateUuid();
    const origSubkeyNative = await deriveAssetSubkey(fek, assetId, 'orig', false);
    const origSubkeyFallback = await deriveAssetSubkey(fek, assetId, 'orig', true);

    // Exercise all 256 byte values across 3 chunks (chunkSize = 2048 bytes, total = 5000 bytes)
    const plain = new Uint8Array(5000);
    for (let i = 0; i < plain.length; i++) plain[i] = (i * 37 + 13) & 0xff;

    const stream = await encryptWholeStream(plain, origSubkeyFallback, blobId, 2048);
    const recovered = await decryptWholeStream(stream, origSubkeyNative, blobId);
    assert.deepEqual(recovered, plain);

    // Truncate final chunk -> chunk 1 is treated as isFinal=true, AAD mismatch fails closed!
    const stride = 2048 + 16;
    const truncated = stream.subarray(0, 20 + stride * 2);
    await assert.rejects(() => decryptWholeStream(truncated, origSubkeyNative, blobId), ShellCryptionError);

    // Wrong blobId -> AAD mismatch fails closed!
    await assert.rejects(() => decryptWholeStream(stream, origSubkeyNative, generateUuid()), ShellCryptionError);
  });

  it('computes deterministic owner-keyed deduplication HMACs across chunk boundaries', async () => {
    const hu = generateClawKey();
    const uuidA = generateUuid();
    const uuidB = generateUuid();
    const bytes = new TextEncoder().encode('identical-jpeg-bytes-payload-0123456789');

    const keyA = deriveDedupKey(hu, uuidA);
    const keyB = deriveDedupKey(hu, uuidB);

    const mac1 = computeDedupHmacBuffer(keyA, bytes, 16);
    const mac2 = computeDedupHmacBuffer(keyA, bytes, 16);
    const macOtherUser = computeDedupHmacBuffer(keyB, bytes, 16);
    const rawSha = await sha256Hex(bytes);

    assert.equal(mac1, mac2);
    assert.notEqual(mac1, macOtherUser);
    assert.notEqual(mac1, rawSha);
  });
});

describe('Identity File JSON Contract', () => {
  it('validates, serializes, and rejects malformed or oversized identity files', () => {
    const hu = generateClawKey();
    const id = buildIdentityFile({ username: 'lucas', uuid: generateUuid(), token: hu });
    assert.equal(identityFileName('Lucas!'), 'hermitcloud_identity_lucas_.json');

    const text = serializeIdentityFile(id);
    const parsed = parseIdentityFileText(text);
    assert.equal(parsed.username, 'lucas');
    assert.equal(parsed.token, hu);

    // Reject lb- token in human identity file
    assert.throws(
      () => parseIdentityFileText(JSON.stringify({ username: 'bot', uuid: '1', token: generateLobsterKey() })),
      IdentityFileError,
    );

    // Reject >64KB payload before JSON.parse
    const huge = '{"a":"' + 'x'.repeat(70_000) + '"}';
    assert.throws(() => parseIdentityFileText(huge), IdentityFileError);
  });
});
