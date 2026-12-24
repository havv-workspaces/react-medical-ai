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

## Lung lobes and trachea (2026-12-24)

Same machine, Microsoft Edge with a window, `pnpm build` + `pnpm preview`, one scan at a time under a 3 GB memory cap.
**Not measured on a laptop, on integrated graphics or without `shader-f16`.**

| Scan | Button to picture | Peak memory of the run |
|---|---|---|
| Sample s1100 (231x231x286) | 7.4 s | 2.61 GB |
| Sample LIDC (256x256x133) | 6.7 s | 2.50 GB |
| AeroPath, NIfTI (512x512x241) | 8.5 s | 2.73 GB |
| 512x512x300 (the most the viewer shows) | 8.8 s | 2.95 GB |

The time includes reading the model from the server on the same machine and, on the two large scans, 2.5 s in which the
viewer stays closed: without that wait the browser dropped the 3D context when the viewer was drawn again. The largest
scan has no room left under the cap (measured up to 3.03 GB in other runs); a browser short of memory drops the picture,
and "draw again" brings it back with the lobes.

Dice against the dataset's own labels, the app's own resampling and WebGPU model, four CTs (they may be in the model's
training set):

| Case | LUL | LLL | RUL | RML | RLL | Trachea |
|---|---|---|---|---|---|---|
| s0459 | 0.972 | 0.952 | 0.974 | 0.954 | 0.975 | 0.906 |
| s0994 | 0.965 | 0.953 | 0.965 | 0.949 | 0.951 | 0.868 |
| s1240 | 0.972 | 0.967 | 0.976 | 0.956 | 0.971 | 0.889 |
| s1323 | 0.968 | 0.960 | 0.964 | 0.940 | 0.962 | 0.879 |

Code fetched only when the button is pressed: the lobe worker (11 kB), the ONNX Runtime JSPI build and the model.
The whole browser test of the CT section does not fit under 3 GB in one browser: run it as
`--grep lobes` and `--grep-invert lobes`.

## Airway tree (2026-12-25)

Same machine (RTX 5060), Microsoft Edge with a window, the e2e build, one scan at a time under a 4 GB memory cap: the
lobes found, the viewer closed, then the airway search. **Not measured on a laptop, on integrated graphics or without
`shader-f16`.** Test data: AeroPath (Støverud et al., CC BY 4.0), four cases; whether it is in the model's training data
is not known. "Branches found": pieces of the label's centre line between forks with 80% inside the answer.

| AeroPath case | Scan | Branches found | Dice | Search time | Peak of the whole run |
|---|---|---|---|---|---|
| 1 | 512x512x767, reduced by the viewer | 175 of 217 | 0.73 | 57 s | 2.57 GB |
| 6 | 487x441x575 | 77 of 81 | 0.83 | 41 s | 2.86 GB |
| 10 | 512x512x241 | 151 of 154 | 0.79 | 68 s | 3.11 GB |
| 20 | 512x512x286 | 101 of 103 | 0.84 | 50 s | 2.93 GB |

- Thick slices, case 20 with slices averaged: 100 of 103 branches at 2 mm, 85 at 3 mm; at 5 mm (measured outside the app,
  same model and patch) 50.
- About half of the drawn centre line lies beyond the label's tips. These may be real branches that the label stops short
  of, or false ones; this data cannot tell.
- The labels stop at another depth than the model in places, and in case 1 an enlarged trachea is partly missed by the
  model (the lobe model's trachea is drawn there too).
