import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { VisionReadingError } from "./vision-reading-error";
import fc from "fast-check";
import { describe, it } from "vitest";

import { fuzzRuns, fuzzTestTimeout } from "./fuzz-runs.test.support";
import { readPdfWithVision } from "./read";

/** A one-page document read whole: every answer of the reader goes through the gate. */
const PAGE = new Uint8Array(
  readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../fixtures/59-Document-Chiffre-RC4.pdf")),
);

describe("the gate of a transcription, on any answer", () => {
  it(
    "accepted exactly when its confidence is within [0.6, 1] and its text is not blank; else OCR_LOW_CONFIDENCE",
    async () => {
      await fc.assert(
        fc.asyncProperty(
          fc.oneof(fc.double({ noNaN: false }), fc.constantFrom(0.6, 1, Number.NaN, Number.POSITIVE_INFINITY)),
          fc.oneof(fc.string(), fc.constantFrom("", "   ", "\n\n", "text")),
          async (confidence, text) => {
            const reader = { readPages: () => Promise.resolve([{ text, confidence }]) };
            const trusted = confidence >= 0.6 && confidence <= 1 && text.trim().length > 0;
            try {
              await readPdfWithVision(PAGE, reader, { shouldReadAllPages: true });
              return trusted;
            } catch (error) {
              return !trusted && error instanceof VisionReadingError && error.code === "OCR_LOW_CONFIDENCE";
            }
          },
        ),
        { numRuns: fuzzRuns(40, process.env) },
      );
    },
    fuzzTestTimeout(60_000, process.env),
  );
});
