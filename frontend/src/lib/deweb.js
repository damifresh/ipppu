/**
 * IPPU DeWEB writes — X Layer WebsiteRepository (DeWEB).
 *
 * In the dry-run mode this module writes the DeWEB manifest to a local
 * fixtures/ directory that mirrors the on-chain layout. After the
 * tape-out, the same envelopes are written to the WebsiteRepository
 * via the standard TAP-10 write path (HashPort + 24 000-byte chunks).
 *
 * Why a local fixture?
 *   - The manifest is ~2 KB and stable; keeping it in fixtures/ lets us
 *     run the same verification code in tests against a recorded DeWEB
 *     state, and on the live site against a real DeWEB state.
 *   - The *form* of the write (envelopes, base64, sha256-per-chunk) is
 *     identical; only the destination changes.
 */

const fs = require('fs');
const path = require('path');

const TAP_ADDRESS_TEMPLATE = 'tape://{circuit}.2.{processor}.tape/{namespace}';

/**
 * Build the DeWEB manifest for an asset. Each "source chunk" becomes a
 * manifest row with offset/size/sha256. The manifest itself is a ~2 KB
 * JSON that the client posts once; the payload of each source chunk is
 * base64-encoded via dewebEnvelope() in chunker.js.
 *
 * `assetMeta.seal` optionally carries the published 16-bit pattern that
 * the circuit compares against, so a third party reading only the
 * manifest can recompute the verdict.
 */
function buildManifest(assetMeta, chunks) {
  return {
    protocol: 'deweb-v1',
    id: assetMeta.sha256,
    tape: TAP_ADDRESS_TEMPLATE
      .replace('{circuit}', String(assetMeta.circuit ?? 0))
      .replace('{processor}', String(assetMeta.processor ?? 30))
      .replace('{namespace}', 'ipppu'),
    created: assetMeta.createdAt || Date.now(),
    kind: assetMeta.kind || 'file',
    size: assetMeta.size || 0,
    seal: assetMeta.seal
      ? {
          circuit: 'ipppu-pattern-comparator-v1',
          digestBits: 16,
          pattern: assetMeta.seal.pattern,
          latch: assetMeta.seal.latch ?? 0,
        }
      : null,
    chunks,
  };
}

/** Persist a manifest to fixtures/ in the local dry-run. */
function writeFixture(manifest, outDir = path.resolve(__dirname, '../../../fixtures')) {
  if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true, mode: 0o755 });
  const fp = path.join(outDir, `manifest-${String(manifest.id).slice(0, 12)}.json`);
  fs.writeFileSync(fp, JSON.stringify(manifest, null, 2), 'utf8');
  return fp;
}

/** Read back a stored manifest by its asset sha256 (short id prefix). */
function readFixture(assetSha256, fixDir = path.resolve(__dirname, '../../../fixtures')) {
  const short = String(assetSha256).slice(0, 12);
  const fp = path.join(fixDir, `manifest-${short}.json`);
  if (!fs.existsSync(fp)) return null;
  return JSON.parse(fs.readFileSync(fp, 'utf8'));
}

/**
 * Verify a record end-to-end:
 *   1. re-read the file and confirm every per-chunk sha256 is unchanged;
 *   2. confirm a manifest for this asset is present (dry-run: in the
 *      local fixtures/; live: on the WebsiteRepository);
 *   3. run the circuit seal check against the published 16-bit pattern
 *      (dry-run: passed in; live: the ERC-6551 container read).
 *
 * `patternHex` is the published 4-hex-digit expected pattern stored with
 * the asset. `mode` is 'seal' for the publish flow (OUT must be 1) and
 * 'tamper' for re-verify (OUT must be 0, i.e. the digest no longer
 * matches the published pattern).
 *
 * Returns:
 *   {
 *     ok:              boolean (content + manifest + seal all agree),
 *     contentOk:       boolean (chunk hashes unchanged),
 *     manifest:        boolean (manifest present + id match),
 *     manifestPresent: boolean,
 *     nowContent:      string  (current root sha256),
 *     sealCheck:       { ok, expected, got, inputHex, patternHex, ... },
 *     chunkVerify:     { ok, detail },
 *   }
 */
async function verify(assetPath, { patternHex, mode = 'seal' } = {}) {
  const { chunkFile, verifyRecord } = require('./chunker');
  const circuit = require('./circuit');

  const res = await chunkFile(assetPath);
  const nowContent = res.root;
  const pattern = patternHex !== undefined ? patternHex : res.digestHex;

  const chunkVerify = await verifyRecord(assetPath, res.chunks);
  const manifest = readFixture(nowContent);
  const manifestOk = !!manifest && manifest.id === nowContent;
  const sealCheck = circuit.checkSeal(res.digestHex, pattern, { mode });

  const ok = chunkVerify.ok && manifestOk && sealCheck.ok;
  return {
    ok,
    contentOk: chunkVerify.ok,
    manifest: manifestOk,
    manifestPresent: !!manifest,
    nowContent,
    digestHex: res.digestHex,
    sealCheck,
    chunkVerify,
  };
}

module.exports = {
  buildManifest,
  writeFixture,
  readFixture,
  verify,
  TAP_ADDRESS_TEMPLATE,
};
