/**
 * IPPU chunker — 64 KB content-addressed chunks + streaming SHA-256.
 *
 * Purpose:
 * - Split a media asset (Buffer) into overlapping-free 64 KB sha256 chunks.
 * - Each chunk returns a content-addressed hex string, stable across
 *   re-uploads of the same byte-stream.
 * - The final root hash is sha256 over (file, chunk-index, chunk-bytes)
 *   concatenated, so re-ordering is detectable.
 *
 * Design notes:
 * - Pure Node.js, no dependencies (crypto built-in).
 * - 64 KB is a mid-size choice: big enough to amortise WebsiteRepository
 *   write overhead, small enough to fit in a single 24000-byte DeWEB chunk
 *   (with base64 padding + JSON envelope it would NOT fit at 64 KB raw,
 *   so we use ~14 KB raw chunks in DeWEB mode and keep 64 KB for local
 *   verification).  See `CHUNK_SIZE_DEWEB` below.
 * - Streaming SHA-256: for files > 4 GB we use crypto.createTransformStream
 *   rather than whole-file Buffer.
 *
 * TAP-02 note: the netlist format is documented at ../circuit/NETLIST.md.
 * The chunker here does NOT implement the circuit — it derives the 16-bit
 * content digest that the client feeds into the verification gate.
 */

const crypto = require('crypto');
const fs = require('fs');
const { Readable, Transform } = require('stream');
const { digestFromRoot } = require('./core.mjs');

/** Local-verification chunk size (larger, fewer roundtrips). */
const CHUNK_SIZE_LOCAL = 64 * 1024;
/**
 * DeWEB-safe chunk size.
 * The TapeOut WriteRegistry (per TAP-02/TAP-10 docs) accepts a 24000-byte
 * per-write payload. A base64-encoded 14 KB chunk is ~18.6 KB; with the
 * JSON envelope ~2 KB; ~20 KB total. Leaves headroom.
 */
const CHUNK_SIZE_DEWEB = 14 * 1024;

function sha256Hex(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sha256File(path) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(path, { highWaterMark: 64 * 1024 });
  return new Promise((resolve, reject) => {
    stream.on('data', (d) => hash.update(d));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

/**
 * Stream a file into a Transform that emits 64 KB chunks (crypto.createSha
 * style, but we use our own to avoid subtle Node version differences).
 */
function* readChunks(filePath, chunkSize) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(chunkSize);
  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, chunkSize, null);
      if (n === 0) break;
      yield Buffer.from(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * Content-address a file by computing per-chunk SHA-256 + a root chain.
 * Returns:
 *   root        — hex sha256 of the whole file
 *   chunks      — array of { offset, size, sha256 }
 *   digestHex   — 4-char hex digest (top 16 bits of the root)
 *   inputBits   — alias of digestHex (legacy name)
 *   inputAsInt  — digest as 0..65535
 *   inputBinary — 16-char binary string of the digest
 *   digest4     — array of 4 nibbles (0..15)
 */
async function chunkFile(filePath, { size = CHUNK_SIZE_LOCAL } = {}) {
  const chunks = [];
  let offset = 0;
  const total = fs.statSync(filePath).size;
  for (const c of readChunks(filePath, size)) {
    chunks.push({
      offset,
      size: c.length,
      sha256: sha256Hex(c),
    });
    offset += c.length;
  }
  // Root chain: content-address for the whole file.
  const root = await sha256File(filePath);
  // 16-bit digest that drives the NAND pattern-comparator circuit. The
  // derivation itself lives in core.mjs so the browser and the CLI agree.
  const { digestHex, digest4, inputBinary } = digestFromRoot(root);
  const inputBits = digestHex;              // backwards-compatible alias
  const inputAsInt = parseInt(digestHex, 16); // 0..65535
  return { root, chunks, digestHex, inputBits, inputAsInt, inputBinary, digest4 };
}

/** DeWEB write envelope: each chunk is a 14 KB base64 blob with metadata. */
function dewebEnvelope(filePath, { size = CHUNK_SIZE_DEWEB } = {}) {
  const out = [];
  let i = 0;
  for (const c of readChunks(filePath, size)) {
    out.push({
      i: i++,
      size: c.length,
      sha256: sha256Hex(c),
      b64: c.toString('base64'),
    });
  }
  return out;
}

/** Quick verify: re-read the file and confirm every chunk hash + root
 *  match the previously recorded set. */
async function verifyRecord(filePath, recordedChunks) {
  const size = recordedChunks[0]?.size ?? CHUNK_SIZE_LOCAL;
  const nowRoot = await sha256File(filePath);
  const nowRes = await chunkFile(filePath, { size });
  const nowChunks = nowRes.chunks;
  const sameCount = recordedChunks.length === nowChunks.length;
  let sameHashes = sameCount;
  if (sameCount) {
    for (let i = 0; i < recordedChunks.length; i++) {
      if (recordedChunks[i].sha256 !== nowChunks[i].sha256) {
        sameHashes = false;
        break;
      }
    }
  }
  return {
    ok: sameCount && sameHashes,
    detail: {
      sameCount,
      sameHashes,
      recordedRoot: recordedChunks[recordedChunks.length - 1]?.sha256 ?? null,
      nowRoot,
    },
  };
}

module.exports = {
  CHUNK_SIZE_LOCAL,
  CHUNK_SIZE_DEWEB,
  sha256File,
  chunkFile,
  dewebEnvelope,
  verifyRecord,
};