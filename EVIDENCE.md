# Evidence — IPPU local demo

Captured 2026-12-07 21:24 UTC on
Darwin arm64, Node v26.13.0. Every command below is reproducible from this
repository with no dependencies and no network access.

```
npm run check    # parity + dry-run + UI smoke, exit 0
```

> Note: this evidence proves the *client and the netlist simulation* are
> correct and mutually consistent. It does **not** claim a mainnet tape-out,
> a circuit ID, or a processor contract address. Those do not exist yet and
> are marked `[NEEDS USER]` in `SUBMISSION.md`.

## 1. Browser ↔ CLI parity (`npm run parity`)

```
[1/3] node chunker vs browser chunker
  ok    root equal  f3e87b03e2a5c4c5…
  ok    chunk count equal  1024 vs 1024
  ok    digest equal  0xf3e8
  ok    binary equal
  ok    all per-chunk hashes equal

[2/3] CommonJS bridge vs ESM core
  ok    mode 'seal' identical  OUT=1
  ok    mode 'tamper' identical  OUT=1
  ok    mode 'unarmed' identical  OUT=0

[3/3] comparator truth table (armed)
  ok    20 armed comparisons correct
  ok    unarmed always rejects

PARITY OK
```

## 2. End-to-end dry-run (`npm run e2e`)

```
[1/6] chunk + digest fixtures/sample_64mb.mp4
  root sha256    : f3e87b03e2a5c4c50589cbaf514b47ed7fd195fa2c54e83221587e2740862093
  chunk count    : 1024
  chunk size     : 65536 bytes
  digest16 (hex) : 0xf3e8
  digest16 (bin) : 1111001111101000
  chunked in     : 142 ms

[2/6] circuit seal (16-bit comparator + armed latch)
  published      : 0xf3e8
  unarmed  OUT   : 0 (expected 0)  ok
  armed    OUT   : 1 (expected 1)  ok

[3/6] build + persist DeWEB manifest
  manifest       : /Users/apple/Desktop/forge 4/workspace/ipppu/fixtures/manifest-f3e87b03e2a5.json

[4/6] verify end-to-end (mode='seal')
  content        : OK
  manifest       : OK
  seal           : ACCEPT (in=0xf3e8, pattern=0xf3e8, OUT=1)
  verdict        : VERIFIED

[5/6] tamper: flip one byte, re-verify (mode='tamper')
  tampered root  : 1dd50ca4a515282c0f7912d7aeb3864ad7b5f4014d66bc5174eb0e2a05988af4
  tampered digest: 0x1dd5
  seal           : OUT=0 (expected 0)  detected
  full check     : REJECTED (good)

[6/6] evidence pin
  payload sha256 : 6811d7cc5b18323b4121df89d8d158df4a44962a38d0276519822341bccce697

EXIT 0 — submission evidence ready
```

## 3. Headless UI smoke test (`npm run ui`)

Runs the real `frontend/src/main.mjs` against a minimal DOM shim and drives
the real drop / click handlers.

```
[1/4] module loads and renders
  ok    header rendered
  ok    netlist badge rendered
  ok    drop zone rendered

[2/4] drop a file → SEALED
  ok    sealed verdict shown
  ok    root displayed
  ok    circuit output shown

[3/4] re-verify same file → VERIFIED
  ok    verified verdict shown
  ok    three checks listed  root=true chunks=true seal=true

[4/4] tamper one byte → REJECTED
[ipppu] tampered byte at offset 2097151 → digest 0xc04b
  ok    rejected verdict shown
  ok    mismatch highlighted

UI SMOKE OK
```

## Artifact hashes (sha256)

```
8f0405844fca0bbc1988149ec9fae21a820c194dfc08238f0457453a5f8ec202  frontend/src/lib/core.mjs
9794b660f8363d60831b2bab1c3f418ee575abc59bb67f306c558e2c6fd36354  frontend/src/lib/blob-chunker.mjs
064cbdd8a8f5f8c37e5cc14d862eabc51e8a41e3ff2905bef6fa03db5fea4c1f  circuit/NETLIST.md
f3e87b03e2a5c4c50589cbaf514b47ed7fd195fa2c54e83221587e2740862093  fixtures/sample_64mb.mp4
```

## What each number means

| Number | Meaning |
| --- | --- |
| `f3e87b03…` | sha256 of the 64 MB fixture (1024 chunks × 64 KB) |
| `0xf3e8` | top 16 bits of that root — the digest fed to the comparator |
| `OUT = 1` | armed comparator, digest == published pattern (accept) |
| `0x1dd5` | digest after flipping one byte (tamper) |
| `OUT = 0` | armed comparator, digest != pattern (reject) |
| evidence pin | sha256 over the whole verdict bundle, printed by `e2e` |

## Limitations, stated plainly

- No X Layer RPC endpoint or funded wallet was available, and tape-out is
  irreversible, so no on-chain write was executed.
- The verdict is a faithful local simulation of the netlist, not a
  `blockCall`. `circuit.js`/`core.mjs` isolate that swap to one function.
- The 16-bit digest is a public comparison seal; the full 256-bit root is
  stored and checked alongside it.
