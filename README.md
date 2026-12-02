# pdf-vision

Reads the scanned pages of a PDF with an AI model of your own, and gives the whole document back, page by page.

It builds on [pdf-skryba](https://www.npmjs.com/package/pdf-skryba), which reads the digital text of a PDF and tells
which pages have none. pdf-vision sends those pages to your model in small batches, checks what comes back, and composes
the document again in page order: one tab per page, read or transcribed alike.

## Install

```sh
npm install pdf-vision
```

ES modules only, for Node.js 24 or later; the types ship with the package.

## Example

```ts
import { readFileSync } from "node:fs";
import { readPdfWithVision, type PageTextReader } from "pdf-vision";

// Your model: it receives a small PDF holding the pages to read, and returns one { text, confidence } per page, in
// order. This document has text on every page, so it is never called.
const reader: PageTextReader = {
  readPages: () => Promise.reject(new Error("call your model here")),
};

const { pageCount, scannedPages } = await readPdfWithVision(new Uint8Array(readFileSync("report.pdf")), reader);
console.log(`pages: ${pageCount}, scanned: ${scannedPages ?? 0}`);
```

## What it does

- **Which pages go.** Every page of a scan (a PDF with no text at all, or with an invisible OCR layer, which is never
  trusted), else only the pages with no text; every page with `shouldReadAllPages`.
- **Batches.** At most 10 pages per call, and at most 12 MB per batch PDF (`OCR_BATCH_MAX_BYTES`): a larger batch is
  halved until it fits, page order kept. The pages are written as a new PDF by pdf-skryba's own writer
  (`copyPdfPages`): decrypted, through the reader's bounds, no third-party PDF library.
- **A reading that cannot be trusted fails as a whole.** A confidence outside [0.6, 1], an empty text, or a wrong
  number of pages: `ReaderError` `OCR_LOW_CONFIDENCE`, never a partial document. What your model threw is not repeated:
  `UNKNOWN`, with your error as `cause`.
- **Paragraphs.** A transcription has no structure but its blank lines: each blank line starts a paragraph.

## API

- `readPdfWithVision(bytes, reader, options?)` — the whole document, the same result as pdf-skryba's `extractPdf`.
  Options: pdf-skryba's (`pageLanguage`, `limits`, `labels`, `shouldReturnScansAsImages`), plus `shouldReadAllPages`
  and `languages` (handed to your reader).
- `readScannedPages(bytes, pageIndices, reader, options?)` — the transcribed blocks of some pages, by page index.
- `textToParagraphs(text)` — a transcription as paragraphs.
- `OCR_BATCH_MAX_BYTES` — the batch size bound.
- Types: `PdfVisionOptions`, `PageTextReader`, `PageText`, `PdfReading`.

## Versioning

The package follows [Semantic Versioning](https://semver.org): while it is `0.x`, a minor version may break the
published surface, and a patch never does. Each release is described in `CHANGELOG.md`.

## Contributing and security

See `CONTRIBUTING.md` and `SECURITY.md` in the [repository](https://github.com/numiastowski-design/pdf-vision). A
contribution is received under the MIT licence of the repository. Author: Miksumia.

## Licence

MIT (`LICENSE`). The test documents of the repository are not under the MIT licence: each keeps its own, written in
`fixtures/SOURCES.md`.
