// The two sample CTs. Built by python-medical-ai (samples/make.py), pinned in samples.lock, served under /models/.
export type SampleId = "ct-s1100" | "ct-lidc-0001";

export interface Sample {
  id: SampleId;
  asset: { computer: string; phone: string };
  credit: string;
  licence: "CC BY 4.0" | "CC BY 3.0";
  source: string;
}

export const SAMPLES: readonly Sample[] = [
  {
    id: "ct-s1100",
    asset: { computer: "ct-s1100", phone: "ct-s1100-2mm" },
    credit: "Jakob Wasserthal, TotalSegmentator CT dataset 2.0.1, ca s1100",
    licence: "CC BY 4.0",
    source: "https://doi.org/10.5281/zenodo.10047263",
  },
  {
    id: "ct-lidc-0001",
    asset: { computer: "ct-lidc-0001", phone: "ct-lidc-0001" },
    credit: "Armato III và cộng sự (2015), Data From LIDC-IDRI, The Cancer Imaging Archive, ca LIDC-IDRI-0001",
    licence: "CC BY 3.0",
    source: "https://doi.org/10.7937/K9/TCIA.2015.LO9QL9SX",
  },
];
