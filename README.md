# medical-ai (web)

Drop a chest X-ray and see 18 model scores and an influence map, computed on your own device. The image is not sent
anywhere.

**For research and learning only. Not a substitute for a doctor.** The model does not detect tuberculosis and has not
been evaluated by us on an outside test set. A score is not the probability of disease.

## Run

Needs Node 22.18+, pnpm, and next to this repo: `rust/apps/medical-ai`, `python/apps/medical-ai`, `react/shared`.

```sh
# in rust/apps/medical-ai
wasm-pack build crates/imgcore-wasm --target web --release
# in python/apps/medical-ai/training
uv run python -m cxr.export
uv run python -m cxr.golden
# here
pnpm install --ignore-workspace
pnpm build
pnpm preview        # http://localhost:4210
```

`pnpm dev` (5210) does not serve the model or the ONNX Runtime files; use build and preview.

## Check

```sh
pnpm test
pnpm exec tsc --noEmit
pnpm e2e            # builds in e2e mode, then Playwright on Microsoft Edge
```

Run `pnpm test` and `pnpm e2e` one after the other: both rewrite `vendor/wasm`.

Numbers: [docs/benchmarks.md](docs/benchmarks.md). Data: [DATA.md](DATA.md). Code: MIT. Weights: Apache-2.0.
