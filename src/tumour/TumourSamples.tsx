// One slice of each tumour kind to try, for a visitor with no picture of their own.
import type { Translate } from "../i18n";

/** The kinds, which are also the file names under public/samples/tumour/. */
export const SAMPLES = ["glioma", "meningioma", "pituitary"] as const;
export type Sample = (typeof SAMPLES)[number];
export const sampleUrl = (name: Sample) => `/samples/tumour/${name}.jpg`;

export function TumourSamples({ t, onPick }: { t: Translate; onPick(name: Sample): void }) {
  return (
    <>
      <p>{t("tumour.try")}</p>
      <div className="ct-row">
        {SAMPLES.map((name) => (
          <button type="button" key={name} className="tumour-sample" data-testid={`tumour-sample-${name}`} onClick={() => onPick(name)}>
            <img src={sampleUrl(name)} alt="" width={72} height={72} />
            <span>{t(`tumour.${name}`)}</span>
          </button>
        ))}
      </div>
    </>
  );
}
