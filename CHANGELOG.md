# Changelog

All notable changes to `pdf-vision` are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html): before 1.0, a minor version may break the published
surface, a patch never does. Dates are the publication dates on the npm registry (UTC).

## [0.1.0] - 2026-12-02

First version: the AI reading of scanned PDF pages, out of `pdf-skryba` (which no longer reads with a model since its
3.0.0), on pdf-skryba's `pages` entry.

### Added

- `readPdfWithVision(bytes, reader, options?)`, `readScannedPages(bytes, pageIndices, reader, options?)`,
  `textToParagraphs(text)`, `OCR_BATCH_MAX_BYTES`; types `PdfVisionOptions`, `PageTextReader`, `PageText`,
  `PdfReading`.
- The batches are sliced by pdf-skryba's own PDF writer (`copyPdfPages`), no longer by `@cantoo/pdf-lib`, which opened
  the whole file with none of the reader's bounds.

[0.1.0]: https://www.npmjs.com/package/pdf-vision/v/0.1.0
