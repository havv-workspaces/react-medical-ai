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
