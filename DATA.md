# Data

- **No sample X-rays ship with the app.** None with a confirmed licence to redistribute has been found yet, so there
  is no "try a sample" button on the X-ray page.
- **Two sample CTs** ship, pinned in `samples.lock` and built by `python-medical-ai` (`samples/make.py`); what was
  modified is written in `licenses/`:
  - Jakob Wasserthal, TotalSegmentator CT dataset 2.0.1, ca s1100, https://doi.org/10.5281/zenodo.10047263, CC BY 4.0.
  - Armato III và cộng sự (2015), Data From LIDC-IDRI, The Cancer Imaging Archive, ca LIDC-IDRI-0001,
    https://doi.org/10.7937/K9/TCIA.2015.LO9QL9SX, CC BY 3.0.
- The end-to-end tests use the synthetic golden image committed in `python-medical-ai` (a generated gradient, no
  patient data). Real X-rays used for local parity checks stay on the owner's machine and are never committed.
- Model weights and their training sets: see `MODELS.md` in `python-medical-ai`.
