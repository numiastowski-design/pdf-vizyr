# Changelog

All notable changes to `pdf-vizyr` are written here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the package follows
[Semantic Versioning](https://semver.org/spec/v2.0.0.html): before 1.0, a minor version may break the published
surface, a patch never does. Dates are the publication dates on the npm registry (UTC).

## [0.3.5] - 2026-12-17

- doc-ir 0.9.0 (cards sur un bloc table).

## [0.3.4] - 2026-12-17

### Changed

- Requires `doc-ir` 0.8.0 (an `image` block may carry `align`).

## [0.3.3] - 2026-12-15

### Changed

- Requires `doc-ir` 0.7.1 (the text conservation check reads a list number glued to its item's first word).

## [0.3.2] - 2026-12-13

### Changed

- Requires `doc-ir` 0.7.0 (a table may carry `keepsBlankColumns`) and `pdf-skryba` 4.14.0.

## [0.3.1] - 2026-12-12

### Changed

- Needs `doc-ir` 0.6.0 and `pdf-skryba` 4.12.0, which reads a glyph written in Wingdings as what it draws.

## [0.3.0] - 2026-12-03

### Changed

- A single page above `OCR_BATCH_MAX_BYTES` is refused with a code of its own, `OCR_PAGE_TOO_LARGE` (was
  `OCR_LOW_CONFIDENCE` in 0.2.1): a fact of the file, which a caller need not retry until the file changes.
- 0.2.1 changed two published behaviours in a patch release, which should have been a minor one: a page index that does
  not exist no longer passes through as a `RangeError` from `readPdfWithVision` (it becomes `VisionReadingError`
  `UNKNOWN`), and a single oversized page is refused instead of sent. Said here.

### Fixed

- Requires `pdf-skryba` 4.0.2 (measuring a batch keeps no stream's bytes).

## [0.2.1] - 2026-12-03

### Fixed

- A RangeError the reader throws (or a hostile file raises while being sliced) is no longer passed through raw:
  it rides as the `cause` of a `VisionReadingError` `UNKNOWN`, with the file's counts.
- A single page above `OCR_BATCH_MAX_BYTES` is refused while planning, before any call (`OCR_LOW_CONFIDENCE`), instead of
  being sent alone after the earlier batches were read.
- Requires `pdf-skryba` 4.0.1: a batch that measures is one that copies, one object is copied once whatever generation
  numbers name it, and no parsed document is kept while the reader works.

## [0.2.0] - 2026-12-03

### Changed

- The page-text reader's contract (`PageTextReader`, `PageText`, and `PdfToRead` for what it receives) is declared
  here: `doc-ir`, `pdf-skryba` and `docs-scribe` no longer know of an AI reading. A failed reading throws
  `VisionReadingError` (`OCR_LOW_CONFIDENCE`, `UNKNOWN`) instead of `ReaderError`; a refusal of the file stays a
  `ReaderError`. Needs `doc-ir` 0.5.0 and `pdf-skryba` 4.0.0 (the range now requires them: users can no longer keep the slow page copier of 3.0 and 3.1).

### Fixed

- Every batch is planned, by its measured size, before the first call: a file that cannot be sliced fails before any
  page is read (and charged). A batch above the size bound is never written, the source is opened once for measuring,
  and only the batch being read is held.

## [0.1.1] - 2026-12-03

### Fixed

- The batches sent to the reader are written one at a time, just before their call. All were written before the first
  call and held in memory together (a 40-page scan: four batch PDFs at once); a reading that fails on its first batch
  now writes no other.

## [0.1.0] - 2026-12-02

First version: the AI reading of scanned PDF pages, out of `pdf-skryba` (which no longer reads with a model since its
3.0.0), on pdf-skryba's `pages` entry.

### Added

- `readPdfWithVision(bytes, reader, options?)`, `readScannedPages(bytes, pageIndices, reader, options?)`,
  `textToParagraphs(text)`, `OCR_BATCH_MAX_BYTES`; types `PdfVisionOptions`, `PageTextReader`, `PageText`,
  `PdfReading`.
- The batches are sliced by pdf-skryba's own PDF writer (`copyPdfPages`), no longer by `@cantoo/pdf-lib`, which opened
  the whole file with none of the reader's bounds.

[0.1.1]: https://www.npmjs.com/package/pdf-vizyr/v/0.1.1
[0.1.0]: https://www.npmjs.com/package/pdf-vizyr/v/0.1.0
