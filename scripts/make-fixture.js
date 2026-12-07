#!/usr/bin/env node
/**
 * Generate the 64 MB demo fixture if it is missing.
 *
 * The committed fixture in fixtures/ is the reference asset used by
 * scripts/e2e.js and scripts/parity.js (root sha256 f3e87b03…). Regenerating
 * produces DIFFERENT bytes (random), so the documented sample output would
 * change — that is expected and harmless: both scripts compute and compare
 * hashes at runtime.
 *
 *   node scripts/make-fixture.js           # only if missing
 *   node scripts/make-fixture.js --force   # overwrite
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SIZE = 64 * 1024 * 1024;
const OUT = path.resolve(__dirname, '..', 'fixtures', 'sample_64mb.mp4');
const force = process.argv.includes('--force');

if (fs.existsSync(OUT) && !force) {
  console.log('fixture exists: ' + OUT);
  console.log('pass --force to regenerate (bytes and hashes will change)');
  process.exit(0);
}

fs.mkdirSync(path.dirname(OUT), { recursive: true });

// Minimal MP4 header so the file is recognised as video by players/tools.
const header = Buffer.from([
  0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, // size + 'ftyp'
  0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02, 0x00, // 'isom' + minor version
  0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32, // compatible brands
  0x61, 0x76, 0x63, 0x31, 0x6d, 0x70, 0x34, 0x31,
]);

const fd = fs.openSync(OUT, 'w');
try {
  fs.writeSync(fd, header);
  const remaining = SIZE - header.length;
  const block = 4 * 1024 * 1024;
  let written = 0;
  while (written < remaining) {
    const n = Math.min(block, remaining - written);
    fs.writeSync(fd, crypto.randomBytes(n));
    written += n;
  }
} finally {
  fs.closeSync(fd);
}

const st = fs.statSync(OUT);
const hash = crypto.createHash('sha256').update(fs.readFileSync(OUT)).digest('hex');
console.log('wrote   : ' + OUT);
console.log('size    : ' + st.size + ' bytes');
console.log('sha256  : ' + hash);
