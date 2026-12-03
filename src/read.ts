/** The AI reading of a PDF's scanned pages: the pages with no digital text sent to a page-text reader in batches, its
 *  transcriptions checked, and the document composed again with them, in page order.
 *  Decides: which pages go (`pdf-skryba`'s plan: every page of a scan, or every page when asked, else the pages with no
 *  text); the batches (at most `BATCH_SIZE` pages, each batch PDF at most `OCR_BATCH_MAX_BYTES`, halved until it fits);
 *  that every batch is planned, by its size, BEFORE the first call (a file that cannot be sliced fails before anything is
 *  read, so before anything is charged); the gate a transcription must pass (a confidence in
 *  [`LOW_CONFIDENCE_THRESHOLD`, 1] and some text, else the WHOLE reading fails, `OCR_LOW_CONFIDENCE`); how a
 *  transcription becomes paragraphs (a blank line is the only break).
 *  NOT here: reading the PDF and composing its document (`pdf-skryba`, its `pages` entry), slicing and measuring the pages
 *  (`pdf-skryba`'s `openPdfPageCopier`, through its reader's bounds), the model (the caller's reader, `page-text-reader.ts`),
 *  the error's shape (`vision-reading-error.ts`). */

import { ReaderError, type IRBlock } from "doc-ir";
import {
  composePdfReading,
  openPdfPageCopier,
  planPdfReading,
  readPdfPages,
  type ExtractOptions,
  type PdfPageCopier,
  type PdfReading,
} from "pdf-skryba/pages";

import type { PageTextReader } from "./page-text-reader";
import { VisionReadingError } from "./vision-reading-error";

/** Pages per call to the reader, not one call per page: a document with a handful of scanned pages fits in one batch. */
const BATCH_SIZE = 10;

/** A page read below this confidence fails the reading (`OCR_LOW_CONFIDENCE`): no page is published nearly empty.
 *  Starting value to calibrate. */
const LOW_CONFIDENCE_THRESHOLD = 0.6;

/** 🔴 SECURITY BOUND: the largest size of one batch PDF sent to the reader, kept below the usual model services'
 *  limits (base64 inflates the payload by a third). A single page above it is refused before any call. Starting value to
 *  calibrate. */
export const OCR_BATCH_MAX_BYTES = 12_000_000;

export interface PdfVisionOptions extends ExtractOptions {
  /** Send every page, not only the pages with no text: the reader's transcription replaces the text layer. */
  readonly shouldReadAllPages?: boolean;
  /** The languages the reader may use, when the caller knows them. */
  readonly languages?: readonly string[];
}

/** A transcription's paragraphs: it has no structure but its blank lines, the only break a reader keeps consistently. */
export const textToParagraphs = (text: string): IRBlock[] =>
  text
    .split(/\n{2,}/)
    .map((paragraph) =>
      paragraph
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length > 0)
        .join(" "),
    )
    .filter((paragraph) => paragraph.length > 0)
    .map((paragraph) => ({ kind: "paragraph" as const, inlines: [{ text: paragraph }] }));

/** The pages split in groups of at most `size`, in order. */
const groupsOf = (pages: readonly number[], size: number): number[][] => {
  const groups: number[][] = [];
  for (let start = 0; start < pages.length; start += size) groups.push(pages.slice(start, start + size));
  return groups;
};

/** `pages` as batches whose copy measures at most `maxBytes`, halved while above it with more than one page, in page
 *  order. Every batch is measured, a single page too: a page that cannot be copied fails here. */
const boundedBatches = (sizer: Pick<PdfPageCopier, "sizeOf">, pages: number[], maxBytes: number): number[][] => {
  const size = sizer.sizeOf(pages);
  if (size <= maxBytes) return [pages];
  // A single page above the bound cannot be sent at all: refused here, before any call is paid (counter-review of 03/12/2026).
  if (pages.length === 1)
    throw new VisionReadingError(
      "OCR_PAGE_TOO_LARGE",
      `page ${pages[0]} measures ${size} bytes, above the batch bound`,
    );
  const half = Math.ceil(pages.length / 2);
  return [
    ...boundedBatches(sizer, pages.slice(0, half), maxBytes),
    ...boundedBatches(sizer, pages.slice(half), maxBytes),
  ];
};

/** Every batch of `pageIndices`, planned by size alone, in page order: groups of `BATCH_SIZE`, each halved while its copy
 *  would pass `maxBytes`. Nothing is written: a batch above the bound is never copied (review of 03/12/2026: it was
 *  written in full, then halved, then written again). The reading plans with it, and so do the tests. */
export const planBatches = (
  sizer: Pick<PdfPageCopier, "sizeOf">,
  pageIndices: readonly number[],
  maxBytes: number,
): number[][] => groupsOf(pageIndices, BATCH_SIZE).flatMap((group) => boundedBatches(sizer, group, maxBytes));

/** Every page of `pageIndices` (0-based) read by `reader`, as blocks keyed by that index. Throws
 *  `VisionReadingError("OCR_LOW_CONFIDENCE")` — the whole call, not the page — when a batch's count is wrong or a page
 *  fails the gate: an unreadable scan fails loudly, never as a partial document. NO FALLBACK on an invisible OCR layer.
 *  Every batch is planned before the first call; each is copied just before its own call, so one batch PDF at a time is
 *  held. Measuring does the copy's own work (pdf-skryba 4.0.1), so a batch that measures is one that copies. */
export const readScannedPages = async (
  bytes: Uint8Array,
  pageIndices: readonly number[],
  reader: PageTextReader,
  opts?: { readonly languages?: readonly string[] },
): Promise<Map<number, IRBlock[]>> => {
  const results = new Map<number, IRBlock[]>();
  const readerOpts = opts?.languages ? { languages: [...opts.languages] } : undefined;
  const copier = openPdfPageCopier(bytes);
  const batches = planBatches(copier, pageIndices, OCR_BATCH_MAX_BYTES);
  for (const pages of batches) {
    const texts = await reader.readPages({ bytes: copier.copy(pages), mimeType: "application/pdf" }, readerOpts);
    if (texts.length !== pages.length)
      throw new VisionReadingError(
        "OCR_LOW_CONFIDENCE",
        `vision returned ${texts.length} page results for a ${pages.length}-page batch`,
      );
    pages.forEach((pageIndex, index) => {
      const text = texts[index];
      // IN RANGE, not merely « not below the floor »: NaN and any confidence above 1 are refused too.
      const trusted = text !== undefined && text.confidence >= LOW_CONFIDENCE_THRESHOLD && text.confidence <= 1;
      if (!trusted || text.text.trim().length === 0)
        throw new VisionReadingError(
          "OCR_LOW_CONFIDENCE",
          `page ${pageIndex}: confidence=${text?.confidence ?? "n/a"}, textLength=${text?.text.length ?? 0}`,
        );
      results.set(pageIndex, textToParagraphs(text.text));
    });
  }
  return results;
};

/** The error a failed reading becomes, the file's counts carried: a refusal of the file stays `pdf-skryba`'s
 *  `ReaderError`, a failure of the reading a `VisionReadingError`; anything else rides as `cause` of an `UNKNOWN` one
 *  (what the model service threw is not ours to repeat), a RangeError included (counter-review of 03/12/2026). */
const readingFailure = (error: unknown, counts: { pageCount: number; scannedPageCount: number }): Error => {
  if (error instanceof ReaderError) return new ReaderError(error.code, error.message, counts);
  if (error instanceof VisionReadingError) return new VisionReadingError(error.code, error.message, counts);
  return new VisionReadingError("UNKNOWN", "the AI reading failed", counts, { cause: error });
};

/** A PDF read whole, its scanned pages (or every page, `shouldReadAllPages`) transcribed by `reader`, the document
 *  composed in page order: one tab per page, digital or transcribed alike. Same result shape as `pdf-skryba`'s
 *  `extractPdf`. */
export const readPdfWithVision = async (
  bytes: Uint8Array,
  reader: PageTextReader,
  opts?: PdfVisionOptions,
): Promise<PdfReading> => {
  const reading = await readPdfPages(bytes, opts);
  const plan = planPdfReading(reading, opts?.shouldReadAllPages === true);
  if (plan.toRead.length === 0) return composePdfReading(reading, plan, opts);
  const transcribed = await readScannedPages(bytes, plan.toRead, reader, opts).catch((error: unknown) => {
    throw readingFailure(error, { pageCount: reading.pages.length, scannedPageCount: plan.scannedPages });
  });
  return composePdfReading(reading, plan, opts, transcribed);
};
