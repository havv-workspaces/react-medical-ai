import { existsSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";
import type { Page } from "@playwright/test";

/** An opaque 8-bit RGBA PNG built in memory: the pixels arrive in the browser exactly as given. */
export function png(rgba: Uint8Array, width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const out = Buffer.alloc(12 + data.length);
    out.writeUInt32BE(data.length, 0);
    out.write(type, 4, "latin1");
    data.copy(out, 8);
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const rows = Buffer.alloc((width * 4 + 1) * height); // filter byte 0 before every row
  for (let y = 0; y < height; y++) rows.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", header), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

const python = fileURLToPath(new URL("../../../../python/apps/medical-ai/", import.meta.url));

export interface Golden {
  name: string;
  png: Buffer;
  /** Python's scores, in model output order. */
  scores: number[];
}

function golden(dir: string, name: string): Golden {
  const { width, height, scores } = JSON.parse(readFileSync(`${dir}/${name}.json`, "utf8")) as { width: number; height: number; scores: number[] };
  return { name, png: png(readFileSync(`${dir}/${name}.rgba.bin`), width, height), scores };
}

/** Committed in the Python repo. */
export const synthetic = () => golden(`${python}tests/golden`, "synthetic");

/** Real X-rays exported on this machine only; none in CI. */
export function localGoldens(): Golden[] {
  const dir = `${python}out/golden`;
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== "synthetic.json")
    .map((f) => golden(dir, f.slice(0, -5)));
}

/** A warm colour cast, as on a phone photo of a lit film. */
export function colouredPhoto(): Buffer {
  const side = 400;
  const rgba = new Uint8Array(side * side * 4);
  for (let i = 0; i < side * side; i++) {
    const v = (i % side) / 2;
    rgba.set([v + 40, v + 10, v / 2, 255], i * 4);
  }
  return png(rgba, side, side);
}

export const file = (name: string, buffer: Buffer) => ({ name, mimeType: "image/png", buffer });

/** The made-up pictures are no films: the e2e build then skips the check of the kind (gate.spec.ts tests it). */
export const anyKind = (page: Page) => page.evaluate(() => localStorage.setItem("any-kind", "1"));

export async function choose(page: Page, name: string, buffer: Buffer): Promise<void> {
  await anyKind(page);
  await page.getByTestId("file-input").setInputFiles(file(name, buffer));
}

/** A real drop event on the window. */
export async function drop(page: Page, name: string, buffer: Buffer): Promise<void> {
  await anyKind(page);
  const data = await page.evaluateHandle(
    ([b64, fileName]) => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([Uint8Array.from(atob(b64!), (c) => c.charCodeAt(0))], fileName!, { type: "image/png" }));
      return transfer;
    },
    [buffer.toString("base64"), name],
  );
  await page.dispatchEvent("body", "drop", { dataTransfer: data });
}

const dicomDir = fileURLToPath(new URL("../../../../rust/apps/medical-ai/tests/dicom/", import.meta.url));

/** A synthetic file committed in the Rust repo (tests/dicom/make.py). */
export const dicom = (name: string): Buffer => readFileSync(`${dicomDir}${name}.dcm`);

/** The PNG export of an accepted synthetic file: pydicom's grey, not the page's. */
export function dicomExport(name: string): Buffer {
  const { width, height } = JSON.parse(readFileSync(`${dicomDir}${name}.json`, "utf8")) as { width: number; height: number };
  const grey = readFileSync(`${dicomDir}${name}.grey.bin`);
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < grey.length; i++) rgba.set([grey[i]!, grey[i]!, grey[i]!, 255], i * 4);
  return png(rgba, width, height);
}

export async function chooseDicom(page: Page, name: string, buffer: Buffer): Promise<void> {
  await anyKind(page);
  await page.getByTestId("file-input").setInputFiles({ name, mimeType: "application/dicom", buffer });
}

const ctDir = fileURLToPath(new URL("ct/", import.meta.url));

/** A synthetic scan of e2e/ct/make.py. */
export const scan = (name: string): Buffer => readFileSync(`${ctDir}${name}`);
