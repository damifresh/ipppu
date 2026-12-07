/**
 * IPPU core — the circuit netlist + digest derivation.
 *
 * One implementation, used by BOTH:
 *   - the Node dry-run / tests  (via the CommonJS bridge in ./circuit.js)
 *   - the browser UI            (imported directly as ESM by Vite)
 *
 * Nothing here touches the filesystem, the network, or Node built-ins, so
 * the browser and the dry-run cannot drift apart.
 *
 * Netlist (see ../../circuit/NETLIST.md):
 *
 *     OUT = ARMED AND (digest16 == publishedPattern16)
 *
 * Vite resolves `.mjs` as ESM; Node ≥ 22 can also `require()` it, which is
 * how `lib/circuit.js` keeps the old CommonJS surface for scripts/e2e.js.
 */

/** Component counts (see ../../circuit/NETLIST.md). */
export const netlist = {
  NAND: 112,
  LATCH: 1,
  digestBits: 16,
  patternBits: 16,
  outputBits: 1,
  // Reduced fallback if the full comparator exceeds the gate ceiling.
  NAND_reduced: 32,
  LATCH_reduced: 1,
  digestBits_reduced: 4,
};

/** Top 16 bits of a root hex string, as 4 hex chars. */
export function digestFromRoot(rootHex) {
  const root = String(rootHex || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(root)) {
    throw new Error('digestFromRoot expects a 64-char hex sha256, got: ' + root.slice(0, 24));
  }
  const digestHex = root.slice(0, 4);
  const digest4 = digestHex.split('').map((c) => parseInt(c, 16));
  return { digestHex, digest4, inputBinary: toBinary16(digestHex) };
}

/** "f3e8" → "1111001111101000" */
export function toBinary16(hex4) {
  return normaliseHex4(hex4)
    .split('')
    .map((n) => parseInt(n, 16).toString(2).padStart(4, '0'))
    .join('');
}

/**
 * Normalise any input (hex string, decimal, int, binary) to 4 lowercase hex
 * digits. Examples: "FE70"→"fe70", 0xfe70→"fe70", 65136→"fe70",
 * "1111111001110000"→"fe70".
 */
export function normaliseHex4(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input)) throw new Error('bad digest: ' + input);
    return (input & 0xffff).toString(16).padStart(4, '0');
  }
  const s = String(input).trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]{4}$/.test(s)) return s;
  if (/^[01]{16}$/.test(s)) return parseInt(s, 2).toString(16).padStart(4, '0');
  if (/^\d+$/.test(s)) {
    const v = parseInt(s, 10);
    if (Number.isFinite(v)) return (v & 0xffff).toString(16).padStart(4, '0');
  }
  if (/^[0-9a-f]+$/.test(s)) {
    const v = parseInt(s, 16);
    if (Number.isFinite(v)) return (v & 0xffff).toString(16).padStart(4, '0');
  }
  throw new Error('cannot normalise to 4 hex digits: ' + input);
}

/**
 * Simulate the netlist:
 *   OUT = ARMED AND (digest16 == publishedPattern16)
 * `armed01` is the LATCH (0 = not armed, 1 = armed).
 * Returns 1 (accept) or 0 (reject).
 */
export function localSim(digestHex, patternHex, armed01 = 1) {
  const d = normaliseHex4(digestHex);
  const p = normaliseHex4(patternHex);
  const match = d === p ? 1 : 0;          // 16-bit NAND equality comparator
  const armed = armed01 ? 1 : 0;          // 1-bit LATCH
  return armed && match ? 1 : 0;          // arm gate
}

/**
 * Seal check.
 *
 *   digest  — 4-hex-digit content digest
 *   pattern — 4-hex-digit published pattern
 *   mode    — 'unarmed' | 'seal' | 'tamper'
 *             ('seal'   ⇒ ARMED=1, expect 1
 *              'tamper' ⇒ ARMED=1, expect 0
 *              'unarmed'⇒ ARMED=0, expect 0)
 *   latchState / expected — explicit overrides (used by the UI's advanced view)
 *
 * Returns { ok, expected, got, armed, inputHex, patternHex, inputBinary, mode }.
 */
export function checkSeal(digest, pattern, { mode, latchState, expected } = {}) {
  let armed;
  let ex;
  if (mode === 'seal') { armed = 1; ex = 1; }
  else if (mode === 'tamper') { armed = 1; ex = 0; }
  else if (mode === 'unarmed') { armed = 0; ex = 0; }
  else {
    armed = latchState !== undefined ? (latchState ? 1 : 0) : 1;
    ex = expected !== undefined ? (expected ? 1 : 0) : armed;
  }
  const inputHex = normaliseHex4(digest);
  const patternHex = normaliseHex4(pattern);
  const got = localSim(inputHex, patternHex, armed);
  return {
    ok: got === ex,
    expected: ex,
    got,
    armed,
    inputHex,
    patternHex,
    inputBinary: toBinary16(inputHex),
    mode: mode || null,
  };
}

/**
 * TAP-10 sealed commitment from the creator's device.
 *
 * In a full build this is a TAP-10 message routed to the circuit's container
 * channel (TapeSend). Here it is a payload that binds the content hash to the
 * published pattern so the seal flow is testable before tape-out.
 */
export function generatorTAP10Commitment(fileSha256, digestHex, creatorLabel) {
  const payload = JSON.stringify({
    sha256: fileSha256,
    digestHex,
    creatorLabel,
    ts: Date.now(),
  });
  return { commitment: payload };
}

export default {
  netlist,
  digestFromRoot,
  toBinary16,
  normaliseHex4,
  localSim,
  checkSeal,
  generatorTAP10Commitment,
};
