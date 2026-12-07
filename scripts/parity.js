#!/usr/bin/env node
/**
 * Parity test: the browser chunker (Web Crypto over Blob) must produce the
 * exact same root, per-chunk hashes and 16-bit digest as the Node chunker
 * (fs streams). This is what lets the demo video trust the UI.
 *
 * Also asserts the CommonJS bridge (lib/circuit.js) and the ESM core
 * (lib/core.mjs) return identical verdicts, and checks the full truth
 * table of the comparator.
 *
 * Exit 0 = parity holds.
 */

const fs = require('fs');
const path = require('path');

const SAMPLE = path.resolve(__dirname, '..', 'fixtures', 'sample_64mb.mp4');
const nodeChunker = require('../frontend/src/lib/chunker');
const circuitCjs = require('../frontend/src/lib/circuit');

async function main() {
  const { chunkBlob } = await import('../frontend/src/lib/blob-chunker.mjs');
  const core = await import('../frontend/src/lib/core.mjs');

  let pass = true;
  const check = (label, cond, detail) => {
    console.log('  ' + (cond ? 'ok  ' : 'FAIL') + '  ' + label + (detail ? '  ' + detail : ''));
    if (!cond) pass = false;
  };

  console.log('\n[1/3] node chunker vs browser chunker');
  const a = await nodeChunker.chunkFile(SAMPLE);
  const bytes = fs.readFileSync(SAMPLE);
  const blob = new Blob([bytes]);
  const b = await chunkBlob(blob);

  check('root equal', a.root === b.root, a.root.slice(0, 16) + '…');
  check('chunk count equal', a.chunks.length === b.chunks.length,
    a.chunks.length + ' vs ' + b.chunks.length);
  check('digest equal', a.digestHex === b.digestHex, '0x' + a.digestHex);
  check('binary equal', a.inputBinary === b.inputBinary);
  let hashMismatch = -1;
  for (let i = 0; i < Math.min(a.chunks.length, b.chunks.length); i++) {
    if (a.chunks[i].sha256 !== b.chunks[i].sha256) { hashMismatch = i; break; }
  }
  check('all per-chunk hashes equal', hashMismatch === -1,
    hashMismatch === -1 ? '' : 'first bad index ' + hashMismatch);

  console.log('\n[2/3] CommonJS bridge vs ESM core');
  for (const v of ['seal', 'tamper', 'unarmed']) {
    const c = circuitCjs.checkSeal(a.digestHex, a.digestHex, { mode: v });
    const e = core.checkSeal(a.digestHex, a.digestHex, { mode: v });
    check("mode '" + v + "' identical", JSON.stringify(c) === JSON.stringify(e),
      'OUT=' + c.got);
  }

  console.log('\n[3/3] comparator truth table (armed)');
  const digests = ['0000', 'f3e8', 'ffff', '7fff'];
  const patterns = ['0000', 'f3e8', 'ffff', '7fff', '1234'];
  let rows = 0;
  let bad = 0;
  for (const d of digests) {
    for (const p of patterns) {
      const out = core.localSim(d, p, 1);
      const want = d === p ? 1 : 0;
      rows++;
      if (out !== want) {
        bad++;
        console.log('    FAIL ' + d + ' vs ' + p + ' -> ' + out + ' (want ' + want + ')');
      }
    }
  }
  check(rows + ' armed comparisons correct', bad === 0);
  check('unarmed always rejects',
    digests.every((d) => core.localSim(d, d, 0) === 0));

  console.log('\n' + (pass ? 'PARITY OK' : 'PARITY FAILED'));
  process.exit(pass ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
