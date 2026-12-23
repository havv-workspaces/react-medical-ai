import { BlobReader, BlobWriter, TextReader, Uint8ArrayReader, ZipWriter, configure } from "@zip.js/zip.js";
import { describe, expect, it } from "vitest";
import { unzip } from "./unzip";

configure({ useWebWorkers: false });

async function zip(files: Record<string, string | Uint8Array | null>, password?: string): Promise<Blob> {
  const writer = new ZipWriter(new BlobWriter(), password ? { password } : {});
  for (const [name, content] of Object.entries(files)) {
    if (content === null) await writer.add(name, undefined, { directory: true });
    else await writer.add(name, typeof content === "string" ? new TextReader(content) : new Uint8ArrayReader(content));
  }
  return writer.close();
}
const fails = (file: Blob, code: string, limits?: { entries: number; bytes: number }) => expect(unzip(file, limits)).rejects.toThrow(new RegExp(`^${code}$`));

describe("unzip", () => {
  it("returns the files by their own names, without folders or __MACOSX", async () => {
    const files = await unzip(await zip({ "scan/": null, "scan/a.dcm": "one", "scan/deep/b.dcm": "two", "__MACOSX/scan/._a.dcm": "x" }));
    expect(files.map((f) => f.name).sort()).toEqual(["a.dcm", "b.dcm"]);
    expect(await files.find((f) => f.name === "b.dcm")!.text()).toBe("two");
  });

  it("refuses a password", async () => {
    await fails(await zip({ "a.dcm": "one" }, "secret"), "ct_zip_locked");
  });

  it("refuses too many entries", async () => {
    await fails(await zip({ a: "1", b: "2", c: "3" }), "ct_many_files", { entries: 2, bytes: 1000 });
  });

  it("holds the byte limit, and refuses headers that claim less than they hold", async () => {
    const honest = await zip({ a: new Uint8Array(600), b: new Uint8Array(600) });
    await fails(honest, "ct_too_large", { entries: 10, bytes: 1000 });

    const bytes = new Uint8Array(await (await zip({ a: new Uint8Array(5000) })).arrayBuffer());
    const view = new DataView(bytes.buffer);
    for (let at = 0; at + 4 <= bytes.length; at++) {
      const mark = view.getUint32(at, true);
      // the uncompressed size in the central directory and in the local header
      if (mark === 0x02014b50) view.setUint32(at + 24, 10, true);
      if (mark === 0x04034b50 && view.getUint32(at + 22, true) === 5000) view.setUint32(at + 22, 10, true);
    }
    await expect(unzip(new Blob([bytes]), { entries: 10, bytes: 1000 })).rejects.toThrow(/^ct_corrupt$/);
  });

  it("does not take an entry whose bytes were damaged", async () => {
    const writer = new ZipWriter(new BlobWriter(), { level: 0 });
    await writer.add("a.dcm", new TextReader("AAAAAAAAAAAAAAAA"));
    const bytes = new Uint8Array(await (await writer.close()).arrayBuffer());
    bytes[bytes.indexOf(65) + 3] = 66;
    await fails(new Blob([bytes]), "ct_corrupt");
  });

  it("calls a cut or fake ZIP corrupt", async () => {
    const whole = await zip({ a: "content ".repeat(200) });
    await fails(whole.slice(0, whole.size - 30), "ct_corrupt");
    await fails(new Blob(["not a zip at all"]), "ct_corrupt");
  });
});
