# medical-ai (web)

Drop a chest X-ray and see 18 model scores, computed on your own device. For each finding over the threshold the edge of
where the model looked can be drawn in a colour of its own (the three highest at first); it is not the outline of a
lesion, and it can fall outside the lungs. The image is not sent
anywhere.

A chatbot answers questions about lung and heart findings, in Vietnamese, with its sources. The server gets your question,
the last two exchanges, the name of the finding if you press "Ask about", and your useful/not useful votes. No login; the server
does not log questions or answers. Suggested questions carry their answers in the page and send nothing.

A chest X-ray DICOM file (CR, or DX For Presentation) can be dropped too: the page shows the film, asks whether it is
a frontal chest film, upright and not mirrored, and only then scores it. The file is turned into a PNG in memory by
`film` of the Rust repo (kinds read and refused: its README); no tag is shown, logged or sent. The decoder,
`medical_ai_film_wasm_bg.wasm` (984,880 bytes, 407,152 gzipped with `gzip -9`, 2026-12-23), is fetched on the first DICOM file only.

**For research and learning only. Not a substitute for a doctor.** The model does not detect tuberculosis and has not
been evaluated by us on an outside test set. A score is not the probability of disease.

## CT and MRI

The "CT, MRI" section shows three planes and a 3D view (drag to turn it, wheel or pinch on a trackpad to zoom).
Nothing is read as a disease.

On a computer, one button on a CT finds the five lung lobes and the trachea and draws them on the planes and in 3D, with
a switch for each. A second button, offered after it, draws the airway tree. These are the only AI of the section, and
each runs only when asked:

- TotalSegmentator v2, 3 mm (Apache-2.0), 33.5 MB, downloaded on the first use; it runs in the browser on WebGPU with
  16-bit floats and JSPI (Chromium). Elsewhere the button is off and says why; phones and tablets get one line of text.
  A file that does not say which way it lies gets no lobes, as left and right would be a guess.
- The viewer is closed while it runs, to make room in memory, and drawn again when it ends.
- It can be wrong, above all in diseased lungs; a mask is not a finding. Measured by us on four CTs of the
  TotalSegmentator dataset only (see [docs/benchmarks.md](docs/benchmarks.md)); not an outside evaluation.

The airway tree:

- TotalSegmentator v2.5 `lung_vessels` (Apache-2.0), 62 MB, downloaded on the first use; same browser requirements. It
  searches the box around the lobes, takes about a minute and closes the viewer while it runs.
- It needs more memory than the lobes (up to 3.1 GB in our runs, under a 4 GB cap). A computer short of it gets a
  message and keeps the images and the lobes.
- Pieces under 50 mm3 are dropped as noise. Small branches can be missing or added, and slices over 2.5 mm lose many
  branches (the page says so). Measured on four AeroPath CTs only (see [docs/benchmarks.md](docs/benchmarks.md)).

The low density share, offered once the lobes are found:

- The percentage of each lobe, and of both lungs, under -950 HU. No model and no download; it counts voxels of the planes
  inside the lobe labels, so it is as rough as they are.
- It asks first whether the scan was made without contrast agent, and measures only on a yes: files do not reliably say.
- It refuses slices or pixels over 1.5 mm and scans the viewer reduced to fit, as averaging lowers the share. The effect of
  contrast and of the reconstruction kernel was not measured.
- It is a measurement, not a finding, and names no disease. Effusion and nodules are not located: the page says so.

The viewer:

- Opens: a DICOM folder, a ZIP of one, or a NIfTI file (`.nii`, `.nii.gz`). CT and MRI only; several series are
  offered to choose from, by kind and size (no tag text is shown).
- Limits: 8 to 1,000 slices, 600 MB of voxels per series, 5,000 files, 1 GB per ZIP. Planes are reduced to at most
  512x512x300 voxels, with a notice; the 3D view always draws a copy of at most 256^3. The patient's right is on the
  left of the picture.
- A touch device (phone, tablet) opens the two sample CTs only, never the visitor's files.
- For CT the 3D copy hides what is outside the body (the scanner table, and any part under 30% of the largest);
  the planes are never changed.
- Files and tags stay on the device. NiiVue, dcm2niix and zip.js are fetched when the section is first opened;
  licences in `public/licenses/ct-viewer.txt`. `scripts/niivue-no-gradient.mjs` keeps NiiVue from building
  gradient textures it never samples (without it a 512x512x133 CT ran past 3 GB and lost WebGL).
- Sample CTs: built by the Python repo (`samples/make.py`), pinned in `samples.lock`, credits in `licenses/`.
  Synthetic test scans: `e2e/ct/make.py` (command in its header).

## Bone X-ray: signs of a fracture (experimental)

A section of its own (`#bone`), on phones too. One PNG, JPEG or WebP film of a hand, leg, hip or shoulder; the page gives one
score (0.50 is the threshold) and outlines what most influenced it, which is not the place of the fracture.

- Model: `bone-fracture`, DenseNet121 trained on FracAtlas (CC BY 4.0) by `python-medical-ai` (`training/bone/`), 14 MB, FP16.
- Test split (607 films, scored once): AUROC 0.907 (95% interval 0.869 to 0.941), 94 of 110 fractures found, false alarms on
  130 of 497. Details and limits: `MODELS.md` in `python-medical-ai`.
- `film-kind` (MobileNetV2, 4.5 MB) looks first, here and in the chest section: a picture that is not the section's kind of film is
  refused, not scored. On its test pictures: 0 of 877 films refused wrongly, 1 of 540 other pictures let through.
- `src/cxr/serve.ts` is the worker body it shares with the chest section.

## Brain MRI: tumour regions (experimental)

A section of its own (`#brain`), computers only, on WebGPU as above. It takes four NIfTI files (T1, T1 with contrast,
T2, FLAIR) that are skull-stripped, aligned and about 1 mm, or a sample case, and marks three regions: swelling around
the tumour, non-enhancing core, enhancing part, with their volumes.

- MONAI `brats_mri_segmentation` (Apache-2.0 bundle), 9.9 MB, run in windows of 128x96x96 voxels. Its training data,
  BraTS 2018, is offered for research, and its authors say it is not for diagnosis. The page says both.
- It learned gliomas only. A missing or shifted sequence gives wrong marks without any sign of it; raw hospital scans
  do not work, and the page can only ask whether they were stripped and aligned.
- Measured on 10 cases of the Medical Segmentation Decathlon, which most likely overlap the training data: mean Dice
  0.87 for the whole tumour, 14 to 15 points under the full-size window on 2 of the 10 cases. On the sample case the
  browser's volumes are within 3% of Python's (e2e/brain.spec.ts).
- Sample case: BRATS_145, CC BY-SA 4.0 (`licenses/brain-sample.LICENSE`), built by the Python repo (`samples/brain.py`).

## Run

Needs Node 22.18+, pnpm, and next to this repo: `rust/apps/medical-ai`, `python/apps/medical-ai`, `react/shared`.

```sh
# in rust/apps/medical-ai
wasm-pack build crates/imgcore-wasm --target web --release
wasm-pack build crates/film-wasm --target web --release
# in python/apps/medical-ai/training
uv run python -m cxr.export
uv run python -m cxr.golden
uv run python -m lobes.export   # the lung lobe model; downloads 135 MB of weights once
uv run python -m airway.export  # the airway model; downloads 230 MB of weights once
uv run python -m brain.export   # the brain tumour model; downloads 19 MB of weights once
# the sample brain MRI, from one case of the Medical Segmentation Decathlon (Task01, imagesTr-BRATS_145.nii.gz)
cd .. && uv run python samples/brain.py <imagesTr-BRATS_145.nii.gz> out/samples && cd training
# the two sample CTs; where their source files come from: the Python repo's README
cd .. && uv run python samples/make.py <samples folder> out/samples
# here (SKIP_MODELS=1 builds without the model and the sample CTs)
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
pnpm e2e:chat       # the chat against the four Workers, on port 8817
```

Run these one after the other: they rewrite `vendor/wasm`.

## Chat

`pnpm preview` has no server, so the chat cannot connect there. To try it, build, then run
`node scripts/chat-stack.mjs` and open http://localhost:8817: the four Workers with a **fake** model and **fake**
retrieval. It needs wrangler 4.171.0 installed globally, `worker-build` 0.9.0 and network access (Turnstile's test
keys). Limits and what has not been verified: the README of `rust/apps/medical-ai`.

Numbers: [docs/benchmarks.md](docs/benchmarks.md). Data: [DATA.md](DATA.md). Code: MIT. Weights: Apache-2.0.
