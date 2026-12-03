/** The public surface of the package: the values the entry exports, by name, and nothing more. A new export is a
 *  decision, written here first. The types are held by `npm run typecheck` on this file's type imports. */
import { describe, expect, it } from "vitest";

import * as entry from "./index";
import type { PageText, PageTextReader, PdfReading, PdfVisionOptions } from "./index";

describe("the entry of pdf-vizyr", () => {
  it("exports exactly the reading, the pages reading, the paragraphs, the batch bound and the reading's error", () => {
    expect(Object.keys(entry).sort()).toEqual([
      "OCR_BATCH_MAX_BYTES",
      "VisionReadingError",
      "readPdfWithVision",
      "readScannedPages",
      "textToParagraphs",
    ]);
  });

  it("names the types the signatures need", () => {
    const options: PdfVisionOptions = { shouldReadAllPages: true, languages: ["en"] };
    const text: PageText = { text: "a", confidence: 1 };
    const reader: PageTextReader = { readPages: () => Promise.resolve([text]) };
    const pages: Pick<PdfReading, "pageCount"> = { pageCount: 1 };
    expect([options.shouldReadAllPages, typeof reader.readPages, pages.pageCount]).toEqual([true, "function", 1]);
  });
});
