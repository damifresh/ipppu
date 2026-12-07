/**
 * IPPU chunker — isomorphic (browser + Node) over Blob.
 *
 * The Node dry-run uses lib/chunker.js (fs streams). The browser UI cannot
 * touch fs, so this module does the same job over a `File`/`Blob` using
 * Web Crypto (`crypto.subtle.digest`). Both produce identical roots and
 * digests — `scripts/parity.js` proves it on the 64 MB fixture.
 *
 * Digests are ONLY ever taken over 32-byte hash outputs, so hex conversion
 * costs nothing even for a 64 MB asset.
 *
 * Note: `crypto.subtle` requires a secure context. `localhost` and
 * `127.0.0.1` count as secure, so `npm run dev` works.
 */

import { digestFromRoot } from './core.mjs';

/** Chunker chunk size for local verification (matches chunker.js). */
export const CHUNK_SIZE = 64 * 1024;

/** Above this we refuse to buffer the whole asset (root hash needs it). */
export const MAX_BUFFERED_BYTES = 512 * 1024 * 1024;

const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));

/** Lowercase hex of an ArrayBuffer/Uint8Array (used on 32-byte hashes). */
export function bytesToHex(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < u8.length; i++) out += HEX[u8[i]];
  return out;
}

/** SHA-256 hex of arbitrary bytes via Web Crypto. */
export async function sha256HexBytes(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buf);
  return bytesToHex(digest);
}

function assertSecureContext() {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error(
      'Web Crypto unavailable. Open the app over http://localhost (dev) or HTTPS.',
    );
  }
}

/**
 * Content-address a Blob/File.
 *
 * Returns the same shape as lib/chunker.js::chunkFile:
 *   { root, chunks:[{offset,size,sha256}], digestHex, digest4, inputBinary,
 *     size, chunkCount }
 */
export async function chunkBlob(file, { size = CHUNK_SIZE, onProgress } = {}) {
  assertSecureContext();
  if (file.size > MAX_BUFFERED_BYTES) {
    throw new Error(
      'File is larger than ' + (MAX_BUFFERED_BYTES / (1024 * 1024)) +
      ' MB, which this browser demo will not buffer. Use the CLI dry-run.',
    );
  }

  const all = new Uint8Array(await file.arrayBuffer());

  // Root = sha256 over the whole byte stream.
  const root = await sha256HexBytes(all);

  // Per-chunk content addresses.
  const chunks = [];
  for (let offset = 0, i = 0; offset < all.length; offset += size, i++) {
    const end = Math.min(offset + size, all.length);
    const sha256 = await sha256HexBytes(all.subarray(offset, end));
    chunks.push({ offset, size: end - offset, sha256 });
    if (onProgress) {
      onProgress({ phase: 'chunk', done: end, total: all.length, index: i });
    }
  }

  const { digestHex, digest4, inputBinary } = digestFromRoot(root);
  return {
    root,
    chunks,
    digestHex,
    digest4,
    inputBinary,
    size: file.size,
    chunkCount: chunks.length,
  };
}

/**
 * Re-read the blob and confirm every chunk hash still matches the recorded
 * set (the browser analogue of verification: a user re-drops the file).
 *
 * Returns { ok, detail:{ sameCount, sameHashes, nowRoot, firstBadIndex } }.
 */
export async function verifyBlob(file, recordedChunks, { size = CHUNK_SIZE } = {}) {
  assertSecureContext();
  const all = new Uint8Array(await file.arrayBuffer());
  const nowRoot = await sha256HexBytes(all);
  const expected = Array.isArray(recordedChunks) ? recordedChunks : [];

  const sameCount = expected.length === Math.ceil(all.length / size || 0);
  let firstBadIndex = -1;
  const limit = Math.min(expected.length, Math.ceil(all.length / size || 0));
  for (let i = 0; i < limit; i++) {
    const offset = i * size;
    const sha256 = await sha256HexBytes(all.subarray(offset, Math.min(offset + size, all.length)));
    if (expected[i] && expected[i].sha256 !== sha256) {
      firstBadIndex = i;
      break;
    }
  }
  const sameHashes = sameCount && firstBadIndex === -1;
  return {
    ok: sameHashes,
    detail: { sameCount, sameHashes, nowRoot, firstBadIndex },
  };
}
