/** The AI reading of a PDF's scanned pages: the pages with no digital text sent to a page-text reader in batches, its
 *  transcriptions checked, and the document composed again with them, in page order.
 *  Decides: which pages go (`pdf-skryba`'s plan: every page of a scan, or every page when asked, else the pages with no
 *  text); the batches (at most `BATCH_SIZE` pages, each batch PDF at most `OCR_BATCH_MAX_BYTES`, halved until it fits);
 *  the gate a transcription must pass (a confidence in [`LOW_CONFIDENCE_THRESHOLD`, 1] and some text, else the WHOLE
 *  reading fails, `OCR_LOW_CONFIDENCE`); how a transcription becomes paragraphs (a blank line is the only break).
 *  NOT here: reading the PDF and composing its document (`pdf-skryba`, its `pages` entry), slicing the pages
 *  (`pdf-skryba`'s `copyPdfPages`, our own writer, through its reader's bounds), the model (the caller's reader). */

import { ReaderError, type IRBlock, type PageTextReader } from "doc-ir";
import {
  composePdfReading,
  copyPdfPages,
  planPdfReading,
  readPdfPages,
  type ExtractOptions,
  type PdfReading,
} from "pdf-skryba/pages";

/** Pages per call to the reader, not one call per page: a document with a handful of scanned pages fits in one batch. */
const BATCH_SIZE = 10;

/** A page read below this confidence fails the reading (`OCR_LOW_CONFIDENCE`): no page is published nearly empty.
 *  Starting value to calibrate. */
const LOW_CONFIDENCE_THRESHOLD = 0.6;

/** 🔴 SECURITY BOUND: the largest size of one batch PDF sent to the reader, kept below the usual model services'
 *  limits (base64 inflates the payload by a third). A single page above it still goes alone. Starting value to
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

interface Batch {
  readonly pages: number[];
  readonly bytes: Uint8Array;
}

/** The batch PDF of `pages`, halved recursively while it passes `OCR_BATCH_MAX_BYTES` with more than one page; the
 *  batches come out in page order, each written only when asked for. */
function* boundedBatches(bytes: Uint8Array, pages: number[], maxBytes: number): Generator<Batch> {
  const batch = copyPdfPages(bytes, pages);
  if (batch.length <= maxBytes || pages.length === 1) {
    yield { pages, bytes: batch };
    return;
  }
  const half = Math.ceil(pages.length / 2);
  yield* boundedBatches(bytes, pages.slice(0, half), maxBytes);
  yield* boundedBatches(bytes, pages.slice(half), maxBytes);
}

/** Every batch of `pageIndices`, in page order: groups of `BATCH_SIZE`, each halved while above `maxBytes`, written ONE
 *  AT A TIME as the reading asks for it (03/12/2026: all were written before the first call and held together). */
function* batchesOf(bytes: Uint8Array, pageIndices: readonly number[], maxBytes: number): Generator<Batch> {
  for (const group of groupsOf(pageIndices, BATCH_SIZE)) yield* boundedBatches(bytes, group, maxBytes);
}

/** Every batch of `pageIndices`, written at once: for the tests, which pass a smaller bound than
 *  `OCR_BATCH_MAX_BYTES` on real documents. The reading itself takes them one at a time (`batchesOf`). */
export const planBatches = (
  bytes: Uint8Array,
  pageIndices: readonly number[],
  maxBytes = OCR_BATCH_MAX_BYTES,
): Batch[] => [...batchesOf(bytes, pageIndices, maxBytes)];

/** Every page of `pageIndices` (0-based) read by `reader`, as blocks keyed by that index. Throws
 *  `ReaderError("OCR_LOW_CONFIDENCE")` — the whole call, not the page — when a batch's count is wrong or a page fails
 *  the gate: an unreadable scan fails loudly, never as a partial document. NO FALLBACK on an invisible OCR layer. */
export const readScannedPages = async (
  bytes: Uint8Array,
  pageIndices: readonly number[],
  reader: PageTextReader,
  opts?: { readonly languages?: readonly string[] },
): Promise<Map<number, IRBlock[]>> => {
  const results = new Map<number, IRBlock[]>();
  const readerOpts = opts?.languages ? { languages: [...opts.languages] } : undefined;
  // One batch written at a time, just before its call: a reading that fails early writes no other.
  for (const { pages, bytes: batch } of batchesOf(bytes, pageIndices, OCR_BATCH_MAX_BYTES)) {
    const texts = await reader.readPages({ bytes: batch, mimeType: "application/pdf" }, readerOpts);
    if (texts.length !== pages.length)
      throw new ReaderError(
        "OCR_LOW_CONFIDENCE",
        `vision returned ${texts.length} page results for a ${pages.length}-page batch`,
      );
    pages.forEach((pageIndex, index) => {
      const text = texts[index];
      // IN RANGE, not merely « not below the floor »: NaN and any confidence above 1 are refused too.
      const trusted = text !== undefined && text.confidence >= LOW_CONFIDENCE_THRESHOLD && text.confidence <= 1;
      if (!trusted || text.text.trim().length === 0)
        throw new ReaderError(
          "OCR_LOW_CONFIDENCE",
          `page ${pageIndex}: confidence=${text?.confidence ?? "n/a"}, textLength=${text?.text.length ?? 0}`,
        );
      results.set(pageIndex, textToParagraphs(text.text));
    });
  }
  return results;
};

/** The error a failed reading becomes: its own code kept, the file's counts carried; another error rides as `cause`
 *  (what the model service threw is not ours to repeat). */
const readingFailure = (error: unknown, counts: { pageCount: number; scannedPageCount: number }): ReaderError =>
  error instanceof ReaderError
    ? new ReaderError(error.code, error.message, counts)
    : new ReaderError("UNKNOWN", "the AI reading failed", counts, { cause: error });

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
