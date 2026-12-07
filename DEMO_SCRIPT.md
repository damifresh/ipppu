# Demo video — 170-second shot list

Target **2:45** (165 s) with a 10 s buffer under the 3-minute limit. Recorded
against the local UI (`npm run dev`) at `http://127.0.0.1:5173`, 1440×900,
browser zoom 110% so the mono text is legible on video. Subtitles on every
line — judges often watch muted.

Prepare once: keep a copy of the 64 MB fixture as `demo-take-01.mp4`, and have
a second copy you will *not* touch (so the sealed record stays valid).

---

## 0:00 – 0:12 — Cold open

**Screen:** idle UI. Header badges visible: `112 NAND · 1 LATCH`,
`16-bit comparator`, `X Layer · TapeOut`.

**VO:** "You made the file. Proving it later is the hard part — every
timestamp service is only as good as the company keeping it."

---

## 0:12 – 0:30 — Drop and seal

**Action:** drag `demo-take-01.mp4` onto the drop zone.

**Screen:** progress bar runs over the 64 MB file; result panel appears with
`SEALED`, root sha256, `0x…` digest, published pattern, chunk count, and
`OUT = 1`.

**VO:** "IPPU hashes the file locally — nothing is uploaded. 64 KB chunks, a
root hash, and a 16-bit digest. That digest becomes the published seal."

**Callout (lower third):** `root sha256 → top 16 bits → digest16`

---

## 0:30 – 0:52 — The circuit

**Screen:** slow push-in on the 16-bit comparator strip (digest row over
pattern row), then cut to `circuit/NETLIST.md` scrolled to the netlist block.

**VO:** "The verdict is computed by a NAND pattern-comparator taped out on
X Layer, gated by an armed latch: `OUT = ARMED AND digest equals pattern`.
112 NAND gates, one latch. Small enough to be cheap, real enough that anyone
can recompute it."

**Callout:** `OUT = ARMED ∧ (digest16 == pattern16)`

---

## 0:52 – 1:15 — Verify (happy path)

**Action:** click **Verify this file**.

**Screen:** three checks land green — `content root`, `chunk hashes`,
`circuit seal` — and the banner flips to **VERIFIED**.

**VO:** "Drop the same file again. The root matches, all 1024 chunk hashes
match, and the comparator outputs 1. Verified — without asking anyone to
trust us."

---

## 1:15 – 1:40 — Tamper (the money shot)

**Action:** click **Simulate tampering**.

**Screen:** verdict flips to **REJECTED**; the comparator strip shows red
mismatch cells; the reasons list shows the digest change
(`0x… → 0x…`, `OUT 0`).

**VO:** "Now flip one byte. The digest moves, the comparator outputs 0, and
the record is rejected. A single bit is the difference between your cut and
someone else's."

**Callout:** `1 byte changed → digest moves → OUT = 0`

---

## 1:40 – 1:58 — Reproducibility

**Screen:** terminal, run `npm run check`. Show parity, dry-run and UI smoke
all green, ending on the evidence pin hash.

**VO:** "Everything on screen is reproducible from the repo: the browser
chunker is parity-tested against the CLI, and the same netlist runs in both."

---

## 1:58 – 2:15 — Honest status

**Screen:** `README.md` status table, highlighting "Tape-out on X Layer
mainnet — not executed".

**VO:** "Tape-out is irreversible, so we have not burned it yet — the verdict
you just saw is a faithful simulation of the netlist, and switching it to a
live `blockCall` after tape-out touches one function. No fake addresses, no
fake circuit ID."

---

## 2:15 – 2:35 — Market + close

**Screen:** three-cell pricing panel (Seal / Verify API / Pro).

**VO:** "One-time sealing fee, free verification for creators, paid API and
pro tier for teams. The chain keeps every seal we ever publish."

**End card:**
```
IPPU — On-Chain Post-Production Unit
X Layer × TapeOut Accelerate
Source: <repo>   Demo: <link>   Video: <link>
```

---

## Required cuts
- One close-up of the comparator actually *evaluating* (mismatch cells going
  red on tamper) — do not merely show the netlist.
- No bare "decentralised" claims; every claim on screen maps to a check in the
  reasons list.
- Do not show a `tape://` URL or circuit ID that does not exist.
- Subtitles on every VO line.
