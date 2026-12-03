/** The only entry of `pdf-vizyr`: a PDF read whole by `pdf-skryba`, its scanned pages transcribed by a page-text reader
 *  of the caller's (an AI model), the document composed again. Nothing else of `src/` is public; `index.test.ts` pins
 *  the list. */

export {
  OCR_BATCH_MAX_BYTES,
  readPdfWithVision,
  readScannedPages,
  textToParagraphs,
  type PdfVisionOptions,
} from "./read";
export type { PageText, PageTextReader, PdfToRead } from "./page-text-reader";
export { VisionReadingError, type VisionReadingErrorCode } from "./vision-reading-error";
export type { PdfReading } from "pdf-skryba/pages";
