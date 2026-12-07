#!/usr/bin/env node
/**
 * Headless smoke test for the demo UI (frontend/src/main.mjs).
 *
 * There is no browser in this environment, so we provide the minimal DOM
 * surface main.mjs touches and drive the real module through its real event
 * handlers:
 *
 *   drop file  → SEALED
 *   verify     → VERIFIED
 *   tamper     → REJECTED
 *
 * The file is small (2 MB) so the test is fast; the 64 MB fixture is covered
 * by scripts/e2e.js and scripts/parity.js.
 *
 * Exit 0 = the UI renders and reaches all three verdicts.
 */

const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '..');
const MAIN = pathToFileURL(path.join(ROOT, 'frontend/src/main.mjs')).href;

/* ---------------- tiny DOM shim ---------------- */

function makeEl(id = '') {
  return {
    id,
    innerHTML: '',
    textContent: '',
    style: {},
    dataset: {},
    files: null,
    classList: { add() {}, remove() {} },
    click() {},
    addEventListener() {},
    querySelector() { return null; },
  };
}

const listeners = Object.create(null);
const els = new Map();
const store = new Map();

function getEl(id) {
  if (!els.has(id)) els.set(id, makeEl(id));
  return els.get(id);
}

globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};

globalThis.document = {
  getElementById: (id) => getEl(id),
  addEventListener: (type, fn) => {
    (listeners[type] || (listeners[type] = [])).push(fn);
  },
  createElement: () => makeEl(),
  documentElement: {},
};

globalThis.URL.createObjectURL = () => 'blob:stub';
globalThis.URL.revokeObjectURL = () => {};

/* ---------------- helpers ---------------- */

const rootEl = () => getEl('root');
const html = () => rootEl().innerHTML;

async function waitFor(pred, label, ms = 60000) {
  const t0 = Date.now();
  for (;;) {
    if (pred()) return;
    if (Date.now() - t0 > ms) {
      throw new Error('timeout waiting for ' + label + '\n---\n' + html().slice(0, 600));
    }
    await new Promise((r) => setTimeout(r, 40));
  }
}

async function fire(type, event) {
  for (const fn of listeners[type] || []) await fn(event);
}

async function clickAction(action) {
  await fire('click', {
    target: { closest: () => ({ dataset: { action } }) },
  });
}

const check = (() => {
  let pass = true;
  return {
    ok(label, cond, detail) {
      console.log('  ' + (cond ? 'ok  ' : 'FAIL') + '  ' + label + (detail ? '  ' + detail : ''));
      if (!cond) pass = false;
    },
    result: () => pass,
  };
})();

/* ---------------- run ---------------- */

async function main() {
  console.log('\n[1/4] module loads and renders');
  await import(MAIN);
  check.ok('header rendered', html().includes('On-Chain Post-Production Unit'));
  check.ok('netlist badge rendered', html().includes('112') && html().includes('NAND'));
  check.ok('drop zone rendered', html().includes('Drop an asset to seal'));

  console.log('\n[2/4] drop a file → SEALED');
  const bytes = Buffer.alloc(2 * 1024 * 1024);
  for (let i = 0; i < bytes.length; i += 4096) bytes[i] = i & 0xff;
  const file = new File([bytes], 'demo-take-01.mp4', { type: 'video/mp4' });
  await fire('drop', { preventDefault() {}, dataTransfer: { files: [file] } });
  await waitFor(() => html().includes('class="label">SEALED<'), 'sealed verdict');
  check.ok('sealed verdict shown', html().includes('class="label">SEALED<'));
  check.ok('root displayed', /root sha256/.test(html()));
  check.ok('circuit output shown', html().includes('OUT ='));

  console.log('\n[3/4] re-verify same file → VERIFIED');
  await clickAction('verify-current');
  await waitFor(() => html().includes('class="label">VERIFIED<'), 'verified verdict');
  check.ok('verified verdict shown', html().includes('class="label">VERIFIED<'));
  const hasRoot = html().includes('content root');
  const hasChunks = html().includes('chunk hashes');
  const hasSeal = html().includes('circuit seal');
  check.ok('three checks listed', hasRoot && hasChunks && hasSeal,
    `root=${hasRoot} chunks=${hasChunks} seal=${hasSeal}`);

  console.log('\n[4/4] tamper one byte → REJECTED');
  await clickAction('tamper');
  await waitFor(() => html().includes('class="label">REJECTED<'), 'rejected verdict');
  check.ok('rejected verdict shown', html().includes('class="label">REJECTED<'));
  check.ok('mismatch highlighted', /bitcell[^"]*\bbad\b/.test(html()));

  console.log('\n' + (check.result() ? 'UI SMOKE OK' : 'UI SMOKE FAILED'));
  process.exit(check.result() ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
