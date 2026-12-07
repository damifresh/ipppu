# IPPU — On-Chain Post-Production Unit

**Submission package for X Layer × TapeOut "Accelerate" (Build X Series)**
Round: Oct 16 – Dec 7 2026, 23:59 UTC · Prize pool 100,000 USDT

IPPU is a content-proof layer for creators: hash a media file locally, publish
a 16-bit seal, and let a small TapeOut circuit on X Layer deliver the **public
verdict**. Anyone can recompute that verdict from the file, the published
pattern and the netlist — no trust in IPPU's servers required.

---

## What actually works today

| Capability | Status |
| --- | --- |
| 64 KB content-addressed chunking + streaming SHA-256 | working (`frontend/src/lib/chunker.js`) |
| Browser chunker (Web Crypto, no upload) | working, parity-tested against the CLI |
| 16-bit digest derivation (top 16 bits of sha256) | working |
| NAND comparator netlist + armed latch, simulated | working (`frontend/src/lib/core.mjs`) |
| End-to-end seal → verify → tamper pipeline | working (`npm run e2e`) |
| Demo UI (drop, seal, verify, tamper) | working (`npm run dev`) |
| DeWEB manifest shape + local fixture persistence | working |
| **Tape-out on X Layer mainnet** | **not executed** — irreversible, needs explicit approval |
| **On-chain read of the circuit output** | **not wired** — needs the tape-out + RPC |
| **`tape://` gallery hosted on the WebsiteRepository** | **not published** |

The whole pipeline is therefore demoable *offline* and verifiable by a third
party from this repo. The only thing that changes after tape-out is the
*source* of the verdict bit: a local simulation becomes a `blockCall` against
the circuit NFT. That swap touches one function.

---

## How the verdict works

```
sha256(file bytes) → top 16 bits → digest16
creator publishes → pattern16 (the seal)
circuit computes  → OUT = ARMED AND (digest16 == pattern16)
```

`ARMED` is a 1-bit latch set once at tape-out. Before arming, `OUT` is 0 for
every input. After arming, `OUT` is 1 only when the content still hashes to the
published pattern.

- Honest re-read → digest matches pattern → `OUT = 1` → **VERIFIED**
- One flipped byte → digest moves → `OUT = 0` → **REJECTED**

The circuit is deliberately tiny: **112 NAND + 1 LATCH** worst case (a 28 NAND
+ 1 LATCH 4-bit fallback exists if a gate ceiling is hit). Full derivation,
gate counts and truth table: [`circuit/NETLIST.md`](circuit/NETLIST.md).

### Why a comparator and not "a circuit that hashes"

An XOR/parity netlist or a bare AND chain just mirrors its inputs, so the latch
alone can drive the output — the seal becomes decorative. A comparator is the
smallest non-degenerate netlist that answers the real question: *does this
content hash to the published seal?* It stays meaningful under a 1-bit change
and can be evaluated by anyone from public data.

---

## Repo layout

```
ipppu/
  README.md                  this file
  SUBMISSION.md              text for the Google Form
  SUBMIT_CHECKLIST.md        the remaining human steps, time-boxed
  EVIDENCE.md                captured test output + artifact hashes
  DEMO_SCRIPT.md             170-second demo video shot list
  package.json               scripts only — zero dependencies
  circuit/NETLIST.md         netlist spec, gate counts, truth table
  fixtures/
    manifest-*.json          generated DeWEB manifests (also git-ignored)
    (sample_64mb.mp4 — generate locally with `npm run fixture`; git-ignored)
  scripts/
    e2e.js                   dry-run: seal → verify → tamper, prints evidence pin
    parity.js                browser chunker ↔ CLI chunker parity + truth table
    ui-smoke.js              headless DOM test of the real UI module
    serve.js                 zero-dependency static server (localhost:5173)
  frontend/
    index.html
    src/main.mjs             the demo UI (vanilla ES modules)
    src/styles.css
    src/lib/
      core.mjs               netlist + digest logic (shared by browser and CLI)
      circuit.js             CommonJS bridge over core.mjs
      chunker.js             Node chunker (fs streams)
      blob-chunker.mjs       browser/Node chunker (Web Crypto over Blob)
      deweb.js               manifest, fixture persistence, verify
```

There is **no build step and no `npm install`** — Node ≥ 22 and any modern
browser are enough.

---

## Run it

```bash
# 1. the 64 MB demo fixture (kept out of git to keep the repo under
#    GitHub's file-size limit — the scripts below compute and compare
#    hashes at runtime, so a freshly generated fixture works)
npm run fixture

# 2. the demo UI
npm run dev            # → http://127.0.0.1:5173

# 3. full dry-run (chunk → seal → manifest → verify → tamper)
npm run e2e

# 4. browser ↔ CLI chunker parity + comparator truth table
npm run parity

# 5. headless test of the real UI module
npm run ui

# everything
npm run check

# regenerate the fixture any time (or only if it is missing)
npm run fixture
# npm run fixture -- --force              # force overwrite
```

Expected dry-run output on the 64 MB fixture (`npm run fixture` generates the
bytes, so the hashes on your machine will differ from the ones captured in
`EVIDENCE.md` for the original fixture — the structure is identical):

```
root sha256    : f3e87b03e2a5c4c50589cbaf514b47ed7fd195fa2c54e83221587e2740862093
digest16 (hex) : 0xf3e8
unarmed  OUT   : 0   armed OUT: 1
verdict        : VERIFIED
tampered digest: 0x1dd5 → OUT 0 → REJECTED
```

---

## Judging-rubric mapping

- **User value & commercial potential** — tamper-evident, self-validating
  provenance for creators, journalists and legal teams; one-time seal cost,
  free re-verification.
- **Innovation** — circuit-as-verifier rather than circuit-as-storage: the
  verdict is recomputable from public data and the netlist alone.
- **Ecosystem use** — DeWEB (`WebsiteRepository`) for the record, a TapeOut
  circuit on X Layer for the verdict, `tape://` addressing for retrieval.
- **Readiness** — working client, working verifier semantics, honest status
  table above, and a one-function swap to live on-chain reads after tape-out.

---

## Limitations (stated deliberately)

- **No tape-out yet.** Circuit ID and processor instance address are generated
  at tape-out; none are claimed here.
- **No chain reads yet.** The verdict is a faithful local simulation of the
  netlist, parity-tested in `npm run parity`.
- **16-bit digest is a seal, not a signature.** It is a public comparison, not
  a cryptographic commitment to the full 256-bit hash. The full root sha256 is
  stored alongside it and checked in both the CLI and UI.
- The browser demo buffers files up to 512 MB; larger assets need the CLI path.
