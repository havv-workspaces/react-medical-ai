// The share of each lung lobe under -950 HU. A measurement on the planes and the lobe labels, not a reading.
import type { RasView } from "../lobes/grid";

export const LAA_HU = -950;
/** Over this, a voxel averages air with tissue and the share drops (2.9% at 1.5 mm was 0.0% at 3 mm). */
const MAX_MM = 1.501;

export const tooThick = (view: RasView): boolean => Math.max(...view.spacing) > MAX_MM;

/** Percent, for lobes 1..5 and for the five together; null where no voxel carries the label. */
export interface Laa {
  lobes: (number | null)[];
  all: number | null;
}

export function measureLaa({ voxels, base, stride: [sz, sy, sx], size: [nz, ny, nx], slope, inter }: RasView, labels: Uint8Array): Laa {
  const total = [0, 0, 0, 0, 0];
  const low = [0, 0, 0, 0, 0];
  for (let z = 0, p = 0; z < nz; z++)
    for (let y = 0; y < ny; y++)
      for (let x = 0; x < nx; x++, p++) {
        const lobe = labels[p]! - 1;
        if (lobe < 0 || lobe > 4) continue;
        total[lobe]!++;
        if (voxels[base + z * sz + y * sy + x * sx]! * slope + inter < LAA_HU) low[lobe]!++;
      }
  const share = (n: number, of: number) => (of ? (100 * n) / of : null);
  const sum = (a: number[]) => a.reduce((n, v) => n + v, 0);
  return { lobes: total.map((of, i) => share(low[i]!, of)), all: share(sum(low), sum(total)) };
}
