import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ReaderError, type PageTextReader } from "doc-ir";
import { describe, expect, it, vi } from "vitest";

import { readScannedPages } from "./read";

// Every batch PDF the reading writes, counted by wrapping pdf-skryba's own page copier.
const copied: number[][] = [];
vi.mock("pdf-skryba/pages", async (importOriginal) => {
  const original = await importOriginal<typeof import("pdf-skryba/pages")>();
  return {
    ...original,
    copyPdfPages: (bytes: Uint8Array, pages: readonly number[]) => {
      copied.push([...pages]);
      return original.copyPdfPages(bytes, pages);
    },
  };
});

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURES, name)));

describe("the batches are written one at a time, just before their call", () => {
  // 03/12/2026: every batch was written before the first call, all held in memory together while the reader worked
  // (40 scanned pages: four batch PDFs at once). A reading that fails on its first batch now writes no other.
  it("a reader refusing the first batch of a 40-page scan: one batch written, the three others never", async () => {
    const refusing: PageTextReader = {
      async readPages() {
        throw new ReaderError("OCR_LOW_CONFIDENCE", "refused");
      },
    };
    const pages = Array.from({ length: 40 }, (_, index) => index);
    copied.length = 0;
    await expect(readScannedPages(fixture("05b-Archive-Scannee-40p.pdf"), pages, refusing)).rejects.toThrow("refused");
    expect(copied).toEqual([pages.slice(0, 10)]);
  });
});
