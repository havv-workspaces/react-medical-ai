# Benchmarks (2026-12-22)

Machine: AMD Ryzen 5 5600X, 32 GB RAM, NVIDIA GeForce RTX 5060, Windows 11, Microsoft Edge 159.0.4402.72 (headless).
Served by `vite preview` on localhost, so download times exclude the network.

## Size

| Item | Bytes on disk | gzip |
|---|---|---|
| First-load JS (without model and runtime) | 243 KB | 78 KB (target < 300 KB) |
| CSS | 31 KB | 7 KB |
| Inference worker | 12 KB | |
| Preprocessing wasm | 58 KB | 26 KB |
| ONNX Runtime wasm, CPU / WebGPU (downloaded on first use) | 14.8 MB / 17.9 MB | 3.9 MB / 4.5 MB |
| Model (FP16) | 14,207,497 bytes | |

## Time from choosing a file to the scores

| Backend | First image (new page: load model, create session) | Next image (median of 3) |
|---|---|---|
| WebGPU | 2.3 s and 2.8 s (two runs) | about 80 ms |
| WASM (CPU) | 1.5 s | about 130 ms |

One X-ray from the local set; small sample, measured with Playwright, so read these as rough figures.

## Parity with Python (largest score difference, 5 images)

| Backend | Largest difference | Limit |
|---|---|---|
| WASM | 0.0043 | 0.01 |
| WebGPU FP16 | 0.0068 | 0.02 |

## CT and MRI viewer (2026-12-24)

Same machine, Microsoft Edge with a window, `pnpm build` + `pnpm preview`, one scan at a time under a 3 GB memory cap.
**Chưa đo trên laptop và điện thoại** (not measured on a laptop or a phone yet).

| Scan | Size | To the first picture | Peak memory of the run | Reduced |
|---|---|---|---|---|
| Sample s1100 | 231x231x286 | 4.0 s | 1.57 GB | no |
| Sample LIDC | 256x256x133 | 3.5 s | 1.01 GB | no |
| LIDC-IDRI-0001, DICOM folder | 512x512x133 | 4.5 s | 1.84 GB | no |
| Colorectal CT, ZIP | 512x512x87 | 4.0 s | 1.70 GB | no |
| AeroPath, NIfTI | 512x512x241 | 5.0 s | 2.45 GB | no |
| UPENN-GBM MRI, folder | 192x256x160 | 3.4 s | 0.88 GB | no |
| 600 slices, folder | 512x512x600 | 7.8 s | 2.67 GB | to 512x512x300 |
| 1,000 slices, folder | 512x512x1000 | 10.7 s | 2.59 GB | to 256x512x500 |

The peak is the committed memory of the whole job (browser processes and the script that drives them). Three scans
opened in a row and five trips to the X-ray section and back: private memory of the browser stayed within 190 MB of
its level after the first scan. A phone or a laptop with shared graphics memory has far less room than this.

Code of the section, fetched when it is first opened (bytes, gzip -9): page with NiiVue 906,939 (333,333), worker
137,134 (59,621), dcm2niix worker 56,860 (19,262) and wasm 932,305 (345,221); zstd, blosc and lz4 only if a file
needs them.
