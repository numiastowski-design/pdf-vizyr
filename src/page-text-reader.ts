/** The contract this library asks of its caller's page-text reader (an AI model, the caller's): pages in, one text per
 *  page out. Declared here, the only library of the family that reads with an AI (03/12/2026: the reading libraries
 *  `doc-ir`, `pdf-skryba` and `docs-scribe` no longer know of one).
 *  NOT here: any implementation (the caller's), nor what a transcription must be to be trusted (`read.ts`).
 *  Called by: `read.ts`, which sends each batch through it; the entry re-exports the types. */

/** A PDF holding the pages to read (a slice of a larger document), and its media type. */
export interface PdfToRead {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
}

/** The text of one page. */
export interface PageText {
  /** The page's text, "" when it holds none (a signature, a logo, a picture with no words). */
  text: string;
  /** How sure the reader is of `text`, from 0 to 1. */
  confidence: number;
}

/** Reads the text of pages. */
export interface PageTextReader {
  /** The result holds exactly one entry per page of `pdf`, in page order. `languages`: BCP 47 tags (RFC 5646) of the
   *  languages the pages are likely in, a hint the reader may ignore. */
  readPages(pdf: PdfToRead, opts?: { languages?: string[] }): Promise<PageText[]>;
}
