// A ZIP of a scan to its files, held to limits on what is really written, not on what the headers claim.
import { BlobReader, ZipReader, configure } from "@zip.js/zip.js";
import { CT_ERROR_CODES } from "./types";

// this already runs in our own worker
configure({ useWebWorkers: false });

const DEFAULT_LIMITS = { entries: 5000, bytes: 1024 ** 3 };

export async function unzip(file: Blob, limits = DEFAULT_LIMITS): Promise<File[]> {
  const reader = new ZipReader(new BlobReader(file));
  try {
    const entries = (await reader.getEntries()).flatMap((e) => (e.directory || e.filename.startsWith("__MACOSX/") ? [] : [e]));
    if (entries.length > limits.entries) throw new Error("ct_many_files");
    if (entries.some((e) => e.encrypted)) throw new Error("ct_zip_locked");
    if (entries.reduce((n, e) => n + e.uncompressedSize, 0) > limits.bytes) throw new Error("ct_too_large");
    const files: File[] = [];
    let written = 0;
    let over = false;
    for (const entry of entries) {
      const parts: Uint8Array<ArrayBuffer>[] = [];
      const sink = new WritableStream<Uint8Array>({
        write(chunk) {
          written += chunk.length;
          if (written > limits.bytes) {
            over = true;
            throw new Error("ct_too_large");
          }
          parts.push(chunk.slice());
        },
      });
      try {
        await entry.getData(sink);
      } catch (e) {
        throw over ? new Error("ct_too_large") : e;
      }
      files.push(new File(parts, entry.filename.split("/").pop() || "file"));
    }
    return files;
  } catch (e) {
    if (e instanceof RangeError) throw new Error("ct_memory");
    // only our codes leave: a library's message may name the file
    throw new Error(CT_ERROR_CODES.find((c) => e instanceof Error && e.message === c) ?? "ct_corrupt");
  } finally {
    void reader.close().catch(() => undefined);
  }
}
