# IPPU Circuit — netlist spec (TAP-02)

The IPPU circuit is a small NAND-only netlist taped out on X Layer. It is a
**16-bit pattern comparator gated by a 1-bit armed latch**:

```
OUT = ARMED AND (digest16 == publishedPattern16)
```

| Signal | Width | Source |
| --- | --- | --- |
| `digest16` | 16 | top 16 bits of `sha256(content)` — computed on the client |
| `publishedPattern16` | 16 | the pattern the creator commits to (DeWEB manifest now, ERC-6551 container after tape-out) |
| `ARMED` | 1 | the circuit's LATCH; set once at tape-out, cannot be un-armed |
| `OUT` | 1 | the public verdict bit |

## Why this shape

The expensive crypto (`sha256`) stays on the client. The circuit supplies the
**public verdict**: a third party reading only the on-chain netlist, the
published 16-bit pattern and the root sha256 can recompute the same verdict
bit — without trusting the client, the uploader, or IPPU's servers.

Shapes that do *not* work, and why:

- **A bare XOR/parity netlist** merely mirrors its inputs; it carries no
  independent information about the content, so "seal" and "tamper" are
  symmetric and the output can be driven by the latch alone (degenerate).
- **A single AND chain** is equally degenerate: the verdict is one AND of a
  few bits, and any input change flips it in a way unrelated to the hash.
- **A comparator** is the smallest netlist that answers the actual question
  ("does this content hash to the published pattern?") and stays non-trivial
  under a 1-bit input change.

## Netlist

```text
# 16-bit NAND equality comparator
for i in 0..15:
    n1_i = NAND(d_i, p_i)
    n2_i = NAND(d_i, n1_i)
    n3_i = NAND(p_i, n1_i)
    x_i  = NAND(n2_i, n3_i)        # = d_i XOR p_i
    eq_i = NAND(x_i, x_i)          # = NOT(x_i) = d_i XNOR p_i   (1 iff equal)

# AND tree over the 16 equality bits (AND(x,y) = NOT NAND(x,y))
level0 : 8 ANDs   (eq0&eq1, eq2&eq3, …)
level1 : 4 ANDs
level2 : 2 ANDs
level3 : 1 AND    → match

# Arm gate
OUT = AND(match, ARMED)
```

### Gate count (worst case)

| Block | Gates |
| --- | --- |
| per-bit XNOR (5 NAND × 16) | 80 |
| AND tree (15 AND × 2 NAND) | 30 |
| arm gate (AND = NAND + inverter) | 2 |
| **total** | **112 NAND + 1 LATCH** |

### Reduced fallback

If the full 16-bit comparator exceeds TapeOut's per-circuit gate ceiling we
ship a 4-bit version:

| Block | Gates |
| --- | --- |
| per-bit XNOR (5 NAND × 4) | 20 |
| AND tree (3 AND × 2 NAND) | 6 |
| arm gate | 2 |
| **total** | **28 NAND + 1 LATCH** |

(`circuit.js` exposes `netlist.NAND_reduced = 32` as a conservative bound,
accounting for an extra buffer stage.)

## Verdict semantics

`localSim(digest16, publishedPattern16, ARMED)`:

| ARMED | digest == pattern | OUT | Meaning |
| --- | --- | --- | --- |
| 0 | any | 0 | circuit not armed yet — nothing passes |
| 1 | yes | 1 | **accept** — content matches the published seal |
| 1 | no | 0 | **reject** — content does not match the published seal |

Client modes:

- `mode 'unarmed'` → ARMED=0, expect `OUT=0`
- `mode 'seal'`    → ARMED=1, expect `OUT=1`
- `mode 'tamper'`  → ARMED=1, expect `OUT=0`

## Digest derivation (third-party reproducible)

```
root        = sha256(entire file bytes)          # 64 hex chars
digestHex   = root[0..3]                         # first 4 hex chars = 16 bits
digestBits  = nibbles of digestHex               # [15, 14, 7, 0] for "fe70"
```

Exactly one line of code, no secret salts, and it can be recomputed from the
public root alone:

```js
const digestHex = sha256Hex(fileBytes).slice(0, 4);
```

The creator publishes `digestHex` as `publishedPattern16` at seal time. A
tampered byte changes `sha256` (and therefore almost always the top 16 bits),
so `OUT` flips to 0 on re-verify.

## Tape-out sizing rationale

112 NAND + 1 LATCH is a *small* circuit by TapeOut's standards, but each gate
costs one evaluation step per block. At X Layer's ~2.2 Hz block cadence a
full tick is one block's worth of gas, paid once by the creator at tape-out.
Re-verification is a **read** (`blockCall`), i.e. free.

## Dry-run behaviour (pre-tape-out)

`localSim` reproduces the netlist exactly in JavaScript, so the whole
pipeline — chunk → digest → seal → manifest → verify → tamper — runs and is
tested before any X Layer transaction. The only thing that changes after
tape-out is the *source* of the verdict: a local simulation becomes a
`blockCall` against the circuit NFT. Swapping it touches one function.

## Files

- `frontend/src/lib/circuit.js` — the simulator, `checkSeal`, netlist sizes
- `frontend/src/lib/chunker.js` — sha256 root + 16-bit digest derivation
- `frontend/src/lib/deweb.js` — manifest, fixture persistence, verify
- `scripts/e2e.js` — the dry-run that proves all of the above
