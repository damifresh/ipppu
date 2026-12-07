/**
 * IPPU demo UI — vanilla ES modules, no dependencies, no build step.
 *
 * Flow:
 *   1. Drop an asset  → 64 KB chunks + sha256 root + 16-bit digest (Web Crypto)
 *   2. Seal           → publish {pattern = digest} as the DeWEB record
 *   3. Verify         → re-drop the asset: chunk hashes must match AND the
 *                       circuit seal must output 1
 *   4. Tamper         → flip one byte: the digest moves, the seal outputs 0,
 *                       the record is rejected
 *
 * The verdict logic mirrors scripts/e2e.js exactly, and the chunker is
 * parity-tested against the Node implementation by scripts/parity.js.
 */

import { chunkBlob, sha256HexBytes } from './lib/blob-chunker.mjs';
import { checkSeal, digestFromRoot, netlist, toBinary16 } from './lib/core.mjs';

const STORE_KEY = 'ipppu.records.v1';
const LAST_KEY = 'ipppu.last.v1';
const MAX_BYTES = 512 * 1024 * 1024;

const root = document.getElementById('root');

const state = {
  view: 'idle',        // idle | busy | sealed | verified | rejected | error
  mode: 'seal',        // seal | verify
  file: null,
  res: null,
  record: null,
  reasons: [],
  tampered: false,
  error: null,
  label: '',
  progress: null,      // { done, total }
};

/* ------------------------------------------------------------------ */
/* small helpers                                                       */
/* ------------------------------------------------------------------ */

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  if (n < 1024 * 1024 * 1024) return (n / (1024 * 1024)).toFixed(1) + ' MB';
  return (n / (1024 * 1024 * 1024)).toFixed(2) + ' GB';
}

const short = (hex, n = 12) => (hex.length > n ? hex.slice(0, n) + '…' : hex);

function loadRecords() {
  try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch { return {}; }
}
function saveRecord(rec) {
  const all = loadRecords();
  all[rec.root] = rec;
  localStorage.setItem(STORE_KEY, JSON.stringify(all));
  localStorage.setItem(LAST_KEY, rec.root);
}
function getLastRoot() { return localStorage.getItem(LAST_KEY); }
function getLastRecord() {
  const r = getLastRoot();
  if (!r) return null;
  return loadRecords()[r] || null;
}
function recordCount() { return Object.keys(loadRecords()).length; }

function compareChunks(recorded, now) {
  const sameCount = recorded.length === now.length;
  let firstBadIndex = -1;
  const limit = Math.min(recorded.length, now.length);
  for (let i = 0; i < limit; i++) {
    if (recorded[i].sha256 !== now[i].sha256) { firstBadIndex = i; break; }
  }
  return { ok: sameCount && firstBadIndex === -1, sameCount, firstBadIndex };
}

/* ------------------------------------------------------------------ */
/* render                                                              */
/* ------------------------------------------------------------------ */

function renderHeader() {
  return `
    <header class="top">
      <div class="brand">
        <div class="logo">IP</div>
        <div>
          <h1>IPPU <span>— On-Chain Post-Production Unit</span></h1>
          <p class="tagline">Content-proof for creators: hash locally, publish a seal, let a
            TapeOut circuit deliver the public verdict on X Layer.</p>
        </div>
      </div>
      <div class="badges">
        <span class="badge accent"><b>${netlist.NAND}</b> NAND · <b>${netlist.LATCH}</b> LATCH</span>
        <span class="badge"><b>${netlist.digestBits}</b>-bit comparator</span>
        <span class="badge">X Layer · TapeOut</span>
      </div>
    </header>`;
}

function renderDrop() {
  const rec = getLastRecord();
  const modeBtn = (m, label) =>
    `<button data-action="mode-${m}" aria-pressed="${state.mode === m}">${label}</button>`;
  return `
    <section class="panel">
      <h2>Step 1 — Content</h2>
      <p class="hint">
        ${rec
          ? 'A seal is published. Drop a file to <b>verify</b> it against that seal, or switch to seal mode.'
          : 'Drop a media file. It is hashed in this tab and never uploaded anywhere.'}
      </p>
      <div class="seg" role="group" aria-label="mode">
        ${modeBtn('seal', 'Seal')}
        ${modeBtn('verify', 'Verify')}
      </div>
      <label class="drop" id="drop">
        <input type="file" id="file" data-action="pick" />
        <div class="big">${state.mode === 'seal' ? 'Drop an asset to seal' : 'Drop an asset to verify'}</div>
        <div class="small">64 KB chunks · SHA-256 · 16-bit digest · up to ${fmtBytes(MAX_BYTES)}</div>
      </label>
      ${state.view === 'busy' ? renderProgress() : ''}
      ${state.error ? `<div class="err">${esc(state.error)}</div>` : ''}
    </section>`;
}

function renderProgress() {
  const p = state.progress || { done: 0, total: 1 };
  const pct = Math.max(0, Math.min(100, Math.round((p.done / Math.max(1, p.total)) * 100)));
  return `
    <div class="progress">
      <div class="bar"><div class="fill" id="fill" style="width:${pct}%"></div></div>
      <div class="t" id="ptext">${state.label || 'working'} · ${pct}% · ${fmtBytes(p.done)} / ${fmtBytes(p.total)}</div>
    </div>`;
}

function renderBits(digestHex, patternHex) {
  if (!digestHex || !patternHex) return '';
  const d = toBinary16(digestHex);
  const p = toBinary16(patternHex);
  const row = (bits, other, cls) => bits.split('')
    .map((b, i) => {
      const bad = b !== other[i];
      return `<div class="bitcell ${b === '1' ? 'one' : ''} ${bad ? 'bad' : ''}">${b}</div>`;
    }).join('');
  return `
    <div class="bits">
      <div class="legend"><span>16-bit comparator</span><span>red = mismatch</span></div>
      <div class="bitrow"><div class="rl">digest</div><div class="bitcells">${row(d, p)}</div></div>
      <div class="bitrow"><div class="rl">pattern</div><div class="bitcells">${row(p, d)}</div></div>
    </div>`;
}

function renderCells(res, rec) {
  const seal = checkSeal(res.digestHex, rec.patternHex, { mode: 'seal' });
  return `
    <div class="grid">
      <div class="cell"><div class="k">root sha256</div><div class="v">${esc(res.root)}</div></div>
      <div class="cell"><div class="k">16-bit digest</div><div class="v big">0x${esc(res.digestHex)}</div></div>
      <div class="cell"><div class="k">published pattern</div><div class="v big">0x${esc(rec.patternHex)}</div></div>
      <div class="cell"><div class="k">chunks</div><div class="v">${res.chunkCount} × ${fmtBytes(res.chunks[0]?.size || 0)}
        <br><span style="color:var(--muted)">${fmtBytes(res.size)} total</span></div></div>
      <div class="cell"><div class="k">circuit output</div><div class="v">OUT = <b style="color:${seal.got ? 'var(--ok)' : 'var(--danger)'}">${seal.got}</b>
        <br><span style="color:var(--muted)">armed=${seal.armed} · ${netlist.NAND} NAND + ${netlist.LATCH} LATCH</span></div></div>
      <div class="cell"><div class="k">record</div><div class="v">${esc(rec.name || 'unnamed')}
        <br><span style="color:var(--muted)">${new Date(rec.created).toLocaleString()}</span></div></div>
    </div>`;
}

function renderActions() {
  if (state.view === 'sealed') {
    return `<div class="actions">
      <button class="btn primary" data-action="verify-current">Verify this file</button>
      <button class="btn danger" data-action="tamper">Simulate tampering</button>
      <button class="btn" data-action="download">Download record JSON</button>
      <button class="btn ghost" data-action="reset">Seal another file</button>
    </div>`;
  }
  if (state.view === 'verified' || state.view === 'rejected') {
    return `<div class="actions">
      <button class="btn danger" data-action="tamper">Simulate tampering</button>
      <button class="btn" data-action="verify-current">Re-verify this file</button>
      <button class="btn ghost" data-action="reset">Seal another file</button>
      <button class="btn ghost" data-action="forget">Forget all seals</button>
    </div>`;
  }
  return '';
}

function renderResult() {
  if (state.view === 'idle' || state.view === 'busy' || state.view === 'error') {
    const rec = getLastRecord();
    const seals = recordCount();
    return `
      <section class="panel">
        <h2>How the verdict works</h2>
        <p class="hint">The circuit is deliberately small and public:</p>
        <ol class="reasons" style="margin-top:4px">
          <li><span class="mark ok">1</span><span>sha256 the bytes → take the top 16 bits → <b>digest</b>.
            <span class="d">the only crypto step, runs locally</span></span></li>
          <li><span class="mark ok">2</span><span>The creator publishes a 16-bit <b>pattern</b> as the seal.
            <span class="d">stored in the DeWEB record; after tape-out, in the ERC-6551 container</span></span></li>
          <li><span class="mark ok">3</span><span>The circuit computes <b>OUT = ARMED AND (digest == pattern)</b>.
            <span class="d">${netlist.NAND} NAND + ${netlist.LATCH} LATCH · readable by anyone</span></span></li>
        </ol>
        ${seals ? `<p class="hint" style="margin-top:16px">${seals} seal${seals === 1 ? '' : 's'} in this browser.
          Latest: <code style="font-family:var(--mono)">0x${esc((rec && rec.patternHex) || '')}</code></p>` : ''}
        <ul class="reasons">
          <li><span class="mark ok">OK</span><span>honest re-read → digest matches pattern → OUT=1 → <b>VERIFIED</b></span></li>
          <li><span class="mark no">NO</span><span>one flipped byte → digest moves → OUT=0 → <b>REJECTED</b></span></li>
        </ul>
      </section>`;
  }

  const { res, record } = state;
  let cls = 'ok';
  let label = 'SEALED';
  let why = 'Record published. Re-drop the file to verify, or flip a byte to see the circuit reject it.';

  if (state.view === 'verified') {
    label = 'VERIFIED';
    why = 'Content hashes and the circuit seal both agree with the published record.';
  } else if (state.view === 'rejected') {
    cls = 'bad';
    label = 'REJECTED';
    why = state.tampered
      ? 'A single flipped byte moved the digest: the circuit output 0 and the chunk hashes no longer match.'
      : 'Content does not match the published record.';
  }

  const reasonList = (state.reasons || []).map((r) => `
    <li>
      <span class="mark ${r.ok ? 'ok' : 'no'}">${r.ok ? 'OK' : 'NO'}</span>
      <span>${esc(r.label)} <span class="d">${esc(r.detail)}</span></span>
    </li>`).join('');

  return `
    <section class="panel">
      <div class="verdict ${cls}">
        <div class="dot"></div>
        <div>
          <div class="label">${label}</div>
          <div class="why">${esc(why)}</div>
        </div>
      </div>
      ${reasonList ? `<ul class="reasons">${reasonList}</ul>` : ''}
      ${renderCells(res, record)}
      ${renderBits(res.digestHex, record.patternHex)}
      ${renderActions()}
    </section>`;
}

function renderFooter() {
  return `
    <footer class="foot">
      <p><b>Reproduce this verdict without the UI:</b>
        <code>npm run e2e</code> (dry-run) and <code>npm run parity</code> (browser ↔ CLI chunker parity).</p>
      <p>Circuit spec: <code>circuit/NETLIST.md</code> · tap-out target: X Layer, TapeOut processor #30.</p>
      <p>Nothing in this page is uploaded. Files are read with the Web Crypto API in this tab.</p>
    </footer>`;
}

function render() {
  root.innerHTML = `
    ${renderHeader()}
    ${renderDrop()}
    ${renderResult()}
    ${renderFooter()}`;
}

/* ------------------------------------------------------------------ */
/* progress (hot path, avoids full re-render)                          */
/* ------------------------------------------------------------------ */

function setProgress(p) {
  state.progress = p;
  const pct = Math.max(0, Math.min(100, Math.round((p.done / Math.max(1, p.total)) * 100)));
  const fill = document.getElementById('fill');
  const text = document.getElementById('ptext');
  if (fill) fill.style.width = pct + '%';
  if (text) {
    text.textContent = `${state.label || 'working'} · ${pct}% · ${fmtBytes(p.done)} / ${fmtBytes(p.total)}`;
  }
}

/* ------------------------------------------------------------------ */
/* flows                                                               */
/* ------------------------------------------------------------------ */

function publishRecord(res, file) {
  const rec = {
    protocol: 'ipppu/deweb-v1',
    name: file.name,
    size: res.size,
    root: res.root,
    digestHex: res.digestHex,
    patternHex: res.digestHex,          // fresh seal: pattern = digest of the content
    chunkSize: res.chunks[0]?.size || 0,
    chunkCount: res.chunkCount,
    chunks: res.chunks,
    circuit: {
      netlist: 'ipppu-pattern-comparator-v1',
      digestBits: netlist.digestBits,
      nand: netlist.NAND,
      latch: netlist.LATCH,
      armed: true,
      tape: 'tape://0.2.30.tape/ipppu',
    },
    created: Date.now(),
  };
  saveRecord(rec);
  return rec;
}

async function doSeal(file) {
  if (file.size > MAX_BYTES) {
    state.view = 'error';
    state.error = `File is ${fmtBytes(file.size)}; this demo buffers up to ${fmtBytes(MAX_BYTES)}.`;
    render();
    return;
  }
  state.view = 'busy';
  state.label = 'chunking + hashing';
  state.progress = { done: 0, total: file.size || 1 };
  state.error = null;
  render();
  try {
    const res = await chunkBlob(file, { onProgress: setProgress });
    const rec = publishRecord(res, file);
    Object.assign(state, {
      view: 'sealed', file, res, record: rec, reasons: [], tampered: false,
      // Next drop should verify against the seal we just published.
      mode: 'verify',
    });
  } catch (err) {
    state.view = 'error';
    state.error = err.message;
  }
  render();
}

async function doVerify(blob, { label = 'verify', tampered = false } = {}) {
  const rec = getLastRecord();
  if (!rec) {
    state.view = 'error';
    state.error = 'No published seal in this browser. Seal a file first.';
    render();
    return;
  }
  state.view = 'busy';
  state.label = label;
  state.progress = { done: 0, total: blob.size || 1 };
  state.error = null;
  render();
  try {
    const res = await chunkBlob(blob, { onProgress: setProgress });
    const cmp = compareChunks(rec.chunks, res.chunks);
    const seal = checkSeal(res.digestHex, rec.patternHex, { mode: 'seal' });
    const reasons = [
      {
        ok: res.root === rec.root,
        label: 'content root',
        detail: `${short(res.root)} vs ${short(rec.root)}`,
      },
      {
        ok: cmp.ok,
        label: 'chunk hashes',
        detail: cmp.ok
          ? `${res.chunkCount} chunks match`
          : (cmp.firstBadIndex === -1
              ? `chunk count ${res.chunkCount} vs ${rec.chunkCount}`
              : `first bad chunk #${cmp.firstBadIndex}`),
      },
      {
        ok: seal.ok,
        label: 'circuit seal',
        detail: `digest 0x${res.digestHex} vs pattern 0x${rec.patternHex} → OUT ${seal.got} (armed ${seal.armed})`,
      },
    ];
    Object.assign(state, {
      view: reasons.every((r) => r.ok) ? 'verified' : 'rejected',
      res, record: rec, reasons, tampered,
    });
  } catch (err) {
    state.view = 'error';
    state.error = err.message;
  }
  render();
}

async function doTamper() {
  const rec = state.record || getLastRecord();
  if (!rec) return;
  const file = state.file;
  if (!file) return;
  const base = new Uint8Array(await file.arrayBuffer());
  if (base.length === 0) return;

  // Flip bytes from the end until the top 16 bits actually move.
  let flipped = null;
  let digestHex = null;
  for (let back = 1; back <= 64; back++) {
    const buf = base.slice();
    buf[buf.length - back] ^= 0x01;
    const digest = digestFromRoot(await sha256HexBytes(buf));
    if (digest.digestHex !== rec.patternHex) {
      flipped = buf;
      digestHex = digest.digestHex;
      break;
    }
  }
  if (!flipped) {
    state.view = 'error';
    state.error = 'Could not perturb the digest in 64 attempts (astronomically unlikely).';
    render();
    return;
  }
  console.log('[ipppu] tampered byte at offset', flipped.length - 1,
    '→ digest 0x' + digestHex);
  await doVerify(new Blob([flipped]), { label: 'tampering + re-verifying', tampered: true });
}

function downloadRecord() {
  const rec = state.record || getLastRecord();
  if (!rec) return;
  const body = JSON.stringify({
    ...rec,
    verifyWith: 'node scripts/e2e.js   # or: npm run e2e',
  }, null, 2);
  const url = URL.createObjectURL(new Blob([body], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = `ipppu-record-${rec.root.slice(0, 12)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

/* ------------------------------------------------------------------ */
/* events                                                              */
/* ------------------------------------------------------------------ */

async function onPick(file) {
  if (!file) return;
  // Seal if asked, or if there is no seal to verify against yet.
  const wantVerify = state.mode === 'verify' && !!getLastRecord();
  if (wantVerify) {
    state.file = file;
    await doVerify(file, { label: 'verifying ' + file.name });
  } else {
    await doSeal(file);
  }
}

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;

  if (action === 'mode-seal' || action === 'mode-verify') {
    state.mode = action === 'mode-seal' ? 'seal' : 'verify';
    render();
    return;
  }
  if (action === 'reset') {
    Object.assign(state, { view: 'idle', file: null, res: null, record: null, reasons: [], tampered: false, error: null });
    render();
    return;
  }
  if (action === 'verify-current') {
    if (!state.file) return;
    doVerify(state.file, { label: 'verifying ' + (state.file.name || 'file') });
    return;
  }
  if (action === 'tamper') { doTamper(); return; }
  if (action === 'download') { downloadRecord(); return; }
  if (action === 'forget') {
    localStorage.removeItem(STORE_KEY);
    localStorage.removeItem(LAST_KEY);
    Object.assign(state, { view: 'idle', res: null, record: null, reasons: [], file: null });
    render();
  }
});

document.addEventListener('change', (e) => {
  if (e.target && e.target.id === 'file' && e.target.files && e.target.files[0]) {
    onPick(e.target.files[0]);
  }
});

document.addEventListener('dragover', (e) => {
  e.preventDefault();
  const d = document.getElementById('drop');
  if (d) d.classList.add('hot');
});

document.addEventListener('dragleave', (e) => {
  if (e.target === document.documentElement) {
    const d = document.getElementById('drop');
    if (d) d.classList.remove('hot');
  }
});

document.addEventListener('drop', (e) => {
  e.preventDefault();
  const d = document.getElementById('drop');
  if (d) d.classList.remove('hot');
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) onPick(f);
});

/* ------------------------------------------------------------------ */

render();
