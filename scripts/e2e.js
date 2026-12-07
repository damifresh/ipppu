#!/usr/bin/env node
/**
 * IPPU end-to-end dry-run (pre-tape-out).
 *
 * Steps:
 *   1. Chunk the 64 MB sample fixture in fixtures/ (64 KB chunks) and derive
 *      the 16-bit content digest (top 16 bits of sha256; see chunker.js).
 *   2. Simulate the circuit seal. A "fresh seal" publishes pattern = digest,
 *      so the armed comparator must output 1. Also prove that an unarmed
 *      circuit (ARMED=0) rejects even matching content.
 *   3. Build + persist the DeWEB manifest (including the published pattern).
 *   4. Verify end-to-end in 'seal' mode: content match + manifest present +
 *      seal accepts  →  VERIFIED.
 *   5. Tamper: flip one byte, re-verify in 'tamper' mode with the SAME
 *      published pattern  →  seal outputs 0  →  REJECTED.
 *   6. Print an evidence pin (sha256 over the verdict bundle).
 *
 * Exit 0 = all checks agree; 1 = anything is off.
 */

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const FIXTURES_ABS = path.resolve(__dirname, '..', 'fixtures');
const SAMPLE = path.join(FIXTURES_ABS, 'sample_64mb.mp4');
const TEMP_DIR = path.join(__dirname, '..', 'temp');

const chunker = require('../frontend/src/lib/chunker');
const circuit = require('../frontend/src/lib/circuit');
const deweb = require('../frontend/src/lib/deweb');

const toBin = (hex) => hex.split('')
  .map((n) => parseInt(n, 16).toString(2).padStart(4, '0')).join('');

async function main() {
  if (!fs.existsSync(SAMPLE)) {
    console.error('fixture missing: ' + SAMPLE);
    process.exit(1);
  }
  if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

  // ------------------------------------------------------------------
  console.log('\n[1/6] chunk + digest ' + path.relative(process.cwd(), SAMPLE));
  const t0 = Date.now();
  const res = await chunker.chunkFile(SAMPLE);
  const { root, chunks, digestHex } = res;
  const ms = Date.now() - t0;
  console.log('  root sha256    : ' + root);
  console.log('  chunk count    : ' + chunks.length);
  console.log('  chunk size     : ' + chunks[0].size + ' bytes');
  console.log('  digest16 (hex) : 0x' + digestHex);
  console.log('  digest16 (bin) : ' + toBin(digestHex));
  console.log('  chunked in     : ' + ms + ' ms');

  // ------------------------------------------------------------------
  // Fresh seal: creator publishes pattern = digest of the content.
  const publishedPattern = digestHex;
  console.log('\n[2/6] circuit seal (16-bit comparator + armed latch)');
  console.log('  published      : 0x' + publishedPattern);
  const unarmed = circuit.checkSeal(digestHex, publishedPattern, { mode: 'unarmed' });
  const seal = circuit.checkSeal(digestHex, publishedPattern, { mode: 'seal' });
  console.log('  unarmed  OUT   : ' + unarmed.got + ' (expected ' + unarmed.expected +
    ')  ' + (unarmed.ok ? 'ok' : 'FAIL'));
  console.log('  armed    OUT   : ' + seal.got + ' (expected ' + seal.expected +
    ')  ' + (seal.ok ? 'ok' : 'FAIL'));
  if (!unarmed.ok || !seal.ok) {
    console.error('\nseal simulation failed — aborting');
    process.exit(1);
  }

  // ------------------------------------------------------------------
  console.log('\n[3/6] build + persist DeWEB manifest');
  const manifest = deweb.buildManifest(
    {
      sha256: root,
      kind: 'file',
      size: fs.statSync(SAMPLE).size,
      circuit: 0,
      processor: 30,
      seal: { pattern: publishedPattern, latch: 1 },
    },
    chunks,
  );
  const manifestPath = deweb.writeFixture(manifest);
  console.log('  manifest       : ' + manifestPath);

  // ------------------------------------------------------------------
  console.log("\n[4/6] verify end-to-end (mode='seal')");
  const v = await deweb.verify(SAMPLE, {
    patternHex: publishedPattern,
    mode: 'seal',
  });
  console.log('  content        : ' + (v.contentOk ? 'OK' : 'MISMATCH'));
  console.log('  manifest       : ' + (v.manifest ? 'OK' : 'MISSING'));
  console.log('  seal           : ' +
    (v.sealCheck.ok ? 'ACCEPT' : 'REJECT') +
    ' (in=0x' + v.sealCheck.inputHex + ', pattern=0x' + v.sealCheck.patternHex +
    ', OUT=' + v.sealCheck.got + ')');
  console.log('  verdict        : ' + (v.ok ? 'VERIFIED' : 'REJECTED'));

  // ------------------------------------------------------------------
  console.log("\n[5/6] tamper: flip one byte, re-verify (mode='tamper')");
  const tampered = path.join(TEMP_DIR, 'tamper-test.mp4');
  const baseBuf = fs.readFileSync(SAMPLE);
  let tv = null;
  let tamperedDigest = null;
  // Flip candidate bytes from the end until the 16-bit digest actually moves.
  for (let back = 1; back <= 64 && tv === null; back++) {
    const buf = Buffer.from(baseBuf);
    buf[buf.length - back] ^= 0x01;
    fs.writeFileSync(tampered, buf);
    const cand = await chunker.chunkFile(tampered);
    if (cand.digestHex === digestHex) continue;   // digest unchanged, try another
    tamperedDigest = cand.digestHex;
    tv = await deweb.verify(tampered, {
      patternHex: publishedPattern,
      mode: 'tamper',
    });
  }
  if (!tv) {
    console.error('  could not produce a digest-changing tamper in 64 tries');
    process.exit(1);
  }
  console.log('  tampered root  : ' + tv.nowContent);
  console.log('  tampered digest: 0x' + tamperedDigest);
  console.log('  seal           : OUT=' + tv.sealCheck.got +
    ' (expected ' + tv.sealCheck.expected + ')  ' +
    (tv.sealCheck.ok ? 'detected' : 'FAIL'));
  console.log('  full check     : ' + (tv.ok ? 'PASSED (bad!)' : 'REJECTED (good)'));

  // ------------------------------------------------------------------
  const pass = v.ok === true
    && !tv.ok
    && tv.sealCheck.ok === true
    && tv.sealCheck.got === 0
    && tamperedDigest !== digestHex;

  const evidencePayload = JSON.stringify({
    root,
    digestHex,
    publishedPattern,
    chunkCount: chunks.length,
    seal: { unarmed: unarmed.got, armed: seal.got },
    verdict: v.ok,
    tamper: {
      digestHex: tamperedDigest,
      sealOut: tv.sealCheck.got,
      rejected: !tv.ok,
    },
    pass,
  });
  const evidenceHash = crypto.createHash('sha256')
    .update(evidencePayload).digest('hex');

  console.log('\n[6/6] evidence pin');
  console.log('  payload sha256 : ' + evidenceHash);
  console.log('\n' + (pass
    ? 'EXIT 0 — submission evidence ready'
    : 'EXIT 1 — verification failed'));
  process.exit(pass ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
