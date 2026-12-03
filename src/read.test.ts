import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { ReaderError, type IRBlock } from "doc-ir";
import { extractPdf } from "pdf-skryba";
import { openPdfPageCopier, readPdfPages } from "pdf-skryba/pages";
import { describe, expect, it } from "vitest";

import type { PageText, PageTextReader, PdfToRead } from "./page-text-reader";
import { OCR_BATCH_MAX_BYTES, planBatches, readPdfWithVision, readScannedPages, textToParagraphs } from "./read";
import { VisionReadingError } from "./vision-reading-error";

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), "../fixtures");
const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(join(FIXTURES, name)));
const pageCountOf = async (bytes: Uint8Array): Promise<number> => (await readPdfPages(bytes)).pages.length;

/** A page-text reader that answers « page N » for each page of the batch it receives, and records each batch. */
class RecordingReader implements PageTextReader {
  readonly batches: { pages: number; languages: readonly string[] | undefined; encrypted: boolean }[] = [];
  constructor(
    private readonly answer: (index: number) => PageText = (index) => ({ text: `page ${index}`, confidence: 0.95 }),
  ) {}
  async readPages(pdf: PdfToRead, opts?: { languages?: string[] }): Promise<PageText[]> {
    const pages = await pageCountOf(pdf.bytes);
    const encrypted = Buffer.from(pdf.bytes).includes("/Encrypt");
    this.batches.push({ pages, languages: opts?.languages, encrypted });
    return Array.from({ length: pages }, (_, index) => this.answer(index));
  }
}

const textOf = (block: IRBlock): string =>
  block.kind === "paragraph" ? block.inlines.map((inline) => inline.text).join("") : `<${block.kind}>`;
const tabsOf = (blocks: IRBlock[]) => {
  const [first] = blocks;
  return first?.kind === "tabs" ? first.tabs : [];
};

const refusal = async (promise: Promise<unknown>): Promise<ReaderError | VisionReadingError> => {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ReaderError || error instanceof VisionReadingError) return error;
    throw error;
  }
  throw new Error("expected a refusal");
};

describe("textToParagraphs: a transcription's blank lines are its only breaks", () => {
  it("joins the lines of a paragraph, splits on a blank line, drops empty ones", () => {
    expect(textToParagraphs("one \n two\n  \n three\n\nfour").map(textOf)).toEqual(["one two three", "four"]);
  });

  it("a long whitespace run with no newline is one paragraph, in linear time", () => {
    const start = performance.now();
    expect(textToParagraphs(`a${" ".repeat(60_000)}b`)).toHaveLength(1);
    expect(performance.now() - start).toBeLessThan(500);
  });
});

describe("readPdfWithVision: which pages go, in which batches", () => {
  it("a digital PDF: the reader is never called, the document is pdf-skryba's own reading", async () => {
    const reader = new RecordingReader();
    const bytes = fixture("05a-Rapport-Annuel-Digital.pdf");
    const read = await readPdfWithVision(bytes, reader);
    expect(reader.batches).toEqual([]);
    expect(read.document).toEqual((await extractPdf(bytes)).document);
    expect(read.scannedPages).toBeUndefined();
  });

  it("a mixed PDF: only its pages without text are read, merged in page order, the digital page kept", async () => {
    const reader = new RecordingReader((index) => ({ text: `scanned ${index}`, confidence: 0.9 }));
    const bytes = fixture("05d-Dossier-Mixte.pdf");
    const read = await readPdfWithVision(bytes, reader);
    expect(reader.batches.map((batch) => batch.pages)).toEqual([2]);
    const tabs = tabsOf(read.document.blocks);
    expect(tabs.map((tab) => tab.pageNumber)).toEqual([1, 2, 3]);
    expect(tabs[1]!.blocks.map(textOf)).toEqual(["scanned 0"]);
    expect(tabs[2]!.blocks.map(textOf)).toEqual(["scanned 1"]);
    expect(tabs[0]!.blocks.map(textOf)).toEqual(
      tabsOf((await readPdfPagesDocument(bytes)).blocks)[0]!.blocks.map(textOf),
    );
    expect(read.scannedPages).toBe(2);
  });

  it("a scan of 40 pages travels in four batches of ten, every page read once", async () => {
    const reader = new RecordingReader();
    const read = await readPdfWithVision(fixture("05b-Archive-Scannee-40p.pdf"), reader);
    expect(reader.batches.map((batch) => batch.pages)).toEqual([10, 10, 10, 10]);
    expect(tabsOf(read.document.blocks)).toHaveLength(40);
  }, 120_000);

  it("a real public scan with an invisible OCR layer on its 11 pages: read whole, in batches of 10 and 1", async () => {
    const reader = new RecordingReader();
    const read = await readPdfWithVision(fixture("Dominion-Saw-Works-1886.pdf"), reader);
    expect(reader.batches.map((batch) => batch.pages)).toEqual([10, 1]);
    expect(read.scannedPages).toBe(11);
  }, 120_000);

  it("shouldReadAllPages: every page of a digital PDF goes, the reader's words are published", async () => {
    const reader = new RecordingReader((index) => ({ text: `ai ${index}`, confidence: 0.99 }));
    const read = await readPdfWithVision(fixture("05a-Rapport-Annuel-Digital.pdf"), reader, {
      shouldReadAllPages: true,
    });
    expect(reader.batches.map((batch) => batch.pages)).toEqual([2]);
    expect(tabsOf(read.document.blocks).map((tab) => tab.blocks.map(textOf))).toEqual([["ai 0"], ["ai 1"]]);
  });

  it("an encrypted PDF is sent decrypted (no /Encrypt in the batch); the languages reach the reader", async () => {
    const reader = new RecordingReader();
    await readPdfWithVision(fixture("59-Document-Chiffre-RC4.pdf"), reader, {
      shouldReadAllPages: true,
      languages: ["fr", "en"],
    });
    expect(reader.batches).toEqual([{ pages: 1, languages: ["fr", "en"], encrypted: false }]);
  });

  it("the batch byte bound: halved until each batch fits, page order kept, a page above the bound alone", async () => {
    expect(OCR_BATCH_MAX_BYTES).toBe(12_000_000);
    const copier = openPdfPageCopier(fixture("05b-Archive-Scannee-40p.pdf"));
    const pages = Array.from({ length: 10 }, (_, index) => index);
    expect(planBatches(copier, pages, OCR_BATCH_MAX_BYTES)).toEqual([pages]);
    const bound = Math.floor(copier.sizeOf(pages) / 3);
    const cut = planBatches(copier, pages, bound);
    expect(cut.length).toBeGreaterThan(2);
    expect(cut.flat()).toEqual(pages);
    for (const batch of cut) expect(copier.sizeOf(batch) <= bound || batch.length === 1).toBe(true);
  }, 120_000);

  it("the batches are planned by size alone: groups of ten, each halved while above the bound, in page order", () => {
    const sizes = [5, 5, 5, 5, 18, 5, 5, 5, 5, 5, 1, 1];
    const sizer = { sizeOf: (batch: readonly number[]) => batch.reduce((total, page) => total + sizes[page]!, 0) };
    const pages = sizes.map((_, index) => index);
    expect(planBatches(sizer, pages, 20)).toEqual([[0, 1, 2], [3], [4], [5, 6, 7], [8, 9], [10, 11]]);
  });

  // Counter-review of 03/12/2026: a single page above the bound was still sent alone, after the earlier batches were paid,
  // and refused by the model service. It is now refused while planning, before any call, under a code of its own
  // (`OCR_PAGE_TOO_LARGE`: a fact of the file, which the caller does not retry until the file changes).
  it("a single page above the bound is refused while planning, before any call", () => {
    const sizes = [5, 5, 30, 5];
    const sizer = { sizeOf: (batch: readonly number[]) => batch.reduce((total, page) => total + sizes[page]!, 0) };
    let caught: unknown;
    try {
      planBatches(sizer, [0, 1, 2, 3], 20);
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(VisionReadingError);
    expect((caught as VisionReadingError).code).toBe("OCR_PAGE_TOO_LARGE");
  });
});

describe("readPdfWithVision: a reading that cannot be trusted fails as a whole", () => {
  const scan = () => fixture("Dominion-Saw-Works-1886.pdf");

  it("a confidence below 0.6, NaN, above 1 (1.5, Infinity), or an empty text: OCR_LOW_CONFIDENCE, with the file's counts", async () => {
    for (const answer of [
      { text: "blurred", confidence: 0.3 },
      { text: "nan", confidence: Number.NaN },
      { text: "too sure", confidence: Number.POSITIVE_INFINITY },
      { text: "over", confidence: 1.5 },
      { text: "   ", confidence: 1 },
    ]) {
      const error = await refusal(readPdfWithVision(scan(), new RecordingReader(() => answer)));
      expect(error.code, JSON.stringify(answer)).toBe("OCR_LOW_CONFIDENCE");
      expect(error.pageCount).toBe(11);
      expect(error.scannedPageCount).toBe(11);
    }
  }, 120_000);

  it("a reader that returns the wrong number of pages fails the reading", async () => {
    const short: PageTextReader = { readPages: async () => [{ text: "one", confidence: 0.9 }] };
    expect((await refusal(readPdfWithVision(scan(), short))).code).toBe("OCR_LOW_CONFIDENCE");
  }, 120_000);

  it("what the reader itself threw is not ours: UNKNOWN, the counts carried, the error as `cause`", async () => {
    const broken = new Error("service text we never repeat");
    const throwing: PageTextReader = { readPages: async () => Promise.reject(broken) };
    const error = await refusal(readPdfWithVision(scan(), throwing));
    expect(error.code).toBe("UNKNOWN");
    expect(error.message).not.toContain("service text");
    expect(error.cause).toBe(broken);
  }, 120_000);

  // Counter-review of 03/12/2026: every RangeError went through raw, a reader's or a hostile file's included (a stack
  // overflow, a string too long), without the file's counts.
  it("a RangeError the reader throws is no exception: UNKNOWN, the counts carried, the error as `cause`", async () => {
    const overflow = new RangeError("Maximum call stack size exceeded");
    const throwing: PageTextReader = { readPages: async () => Promise.reject(overflow) };
    const error = await refusal(readPdfWithVision(scan(), throwing));
    expect(error).toBeInstanceOf(VisionReadingError);
    expect(error.code).toBe("UNKNOWN");
    expect(error.pageCount).toBe(11);
    expect(error.cause).toBe(overflow);
  }, 120_000);

  it("bytes that are not a PDF: refused before any call to the reader", async () => {
    const reader = new RecordingReader();
    await expect(readPdfWithVision(new TextEncoder().encode("not a pdf"), reader)).rejects.toThrow();
    expect(reader.batches).toEqual([]);
  });

  // Review of 03/12/2026: batches written one by one meant a later batch that could not be copied failed AFTER the
  // first had gone to the reader (the pages it read are charged). Every batch is now planned, and measured, first.
  it("a page that cannot be copied in a later batch fails the reading before any call to the reader", async () => {
    const reader = new RecordingReader();
    const pages = [...Array.from({ length: 10 }, (_, index) => index), 99];
    await expect(readScannedPages(fixture("05b-Archive-Scannee-40p.pdf"), pages, reader)).rejects.toThrow(RangeError);
    expect(reader.batches).toEqual([]);
  }, 120_000);

  it("a failure of the reading is a VisionReadingError; a refusal of the file stays pdf-skryba's ReaderError", async () => {
    expect(
      await refusal(readPdfWithVision(scan(), new RecordingReader(() => ({ text: "x", confidence: 0 })))),
    ).toBeInstanceOf(VisionReadingError);
    const pdf = await refusal(
      readPdfWithVision(fixture("05b-Archive-Scannee-40p.pdf"), new RecordingReader(), { limits: { pageLimit: 15 } }),
    );
    expect(pdf).toBeInstanceOf(ReaderError);
    expect(pdf.code).toBe("DOCUMENT_TOO_MANY_PAGES");
  }, 120_000);

  it("readScannedPages alone: the pages asked, keyed by their index", async () => {
    const read = await readScannedPages(fixture("05d-Dossier-Mixte.pdf"), [2, 1], new RecordingReader());
    expect([...read.keys()]).toEqual([2, 1]);
  });
});

/** pdf-skryba's own reading of a document, for the pages a reading leaves as they are. */
const readPdfPagesDocument = async (bytes: Uint8Array) => (await extractPdf(bytes)).document;
