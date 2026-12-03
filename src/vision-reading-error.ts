/** The failure of an AI reading: a code from a closed list, a message composed by us, the file's two page counts, and
 *  what the reader threw as `cause`, unread. A refusal of the FILE (a password, too many pages, a file that cannot be
 *  read) is not this: it stays `pdf-skryba`'s `ReaderError`, with the same counts.
 *  NOT here: what a code means to a caller (retry, quota, wording).
 *  Called by: `read.ts`, which throws it; the caller, which catches it. */

/** The closed list, in one array so a test reads the same words the type is made of. */
export const VISION_READING_ERROR_CODES = [
  /** A transcription below the confidence floor, above 1, not a number, or empty, or a wrong count of pages. */
  "OCR_LOW_CONFIDENCE",
  /** A page too heavy to be sent at all (above `OCR_BATCH_MAX_BYTES` alone), refused before any call: a fact of the file. */
  "OCR_PAGE_TOO_LARGE",
  /** The reader itself threw: its error rides as `cause`, never in the message. */
  "UNKNOWN",
] as const;

export type VisionReadingErrorCode = (typeof VISION_READING_ERROR_CODES)[number];

export class VisionReadingError extends Error {
  readonly pageCount?: number;
  readonly scannedPageCount?: number;

  constructor(
    public readonly code: VisionReadingErrorCode,
    message: string,
    counts?: { readonly pageCount?: number; readonly scannedPageCount?: number },
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "VisionReadingError";
    if (counts?.pageCount !== undefined) this.pageCount = counts.pageCount;
    if (counts?.scannedPageCount !== undefined) this.scannedPageCount = counts.scannedPageCount;
  }
}
