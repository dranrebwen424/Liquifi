import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  canonicalReportEntries,
  hashReportContent,
  hashSignedReportPages,
  parseReportContentEntries,
  sameReportEntries,
} from "../lib/report-integrity.ts";

// Entry snapshot order is deterministic regardless of query order.
const entries = [
  { id: "b", amount: "20.5" },
  { id: "a", amount: 10 },
];
const canonical = canonicalReportEntries(entries);
assert.deepEqual(canonical, [
  { id: "a", amount: 10 },
  { id: "b", amount: 20.5 },
]);
assert.deepEqual(parseReportContentEntries(canonical), canonical);
assert.equal(parseReportContentEntries([{ id: "a", amount: "10" }]), null);
assert.equal(parseReportContentEntries({ id: "a", amount: 10 }), null);
assert.equal(sameReportEntries(canonical, canonicalReportEntries([...entries].reverse())), true);
assert.equal(sameReportEntries(canonical, canonical.slice(1)), false);

// Content hash matches the documented formula and ignores caller entry order.
const pdfBytes = new Uint8Array([1, 2, 3, 4]);
const fsDocumentNumber = "FS-CCS-2026-00001";
const expectedContentHash = createHash("sha256")
  .update(fsDocumentNumber)
  .update(Buffer.from(pdfBytes))
  .update(JSON.stringify(canonical))
  .digest("hex");
assert.equal(
  hashReportContent({ fsDocumentNumber, pdfBytes, entries }),
  expectedContentHash,
);
assert.equal(
  hashReportContent({ fsDocumentNumber, pdfBytes, entries: [...entries].reverse() }),
  expectedContentHash,
);
assert.notEqual(
  hashReportContent({ fsDocumentNumber, pdfBytes: new Uint8Array([1, 2, 3, 5]), entries }),
  expectedContentHash,
);
assert.notEqual(
  hashReportContent({
    fsDocumentNumber,
    pdfBytes,
    entries: [{ ...canonical[0], amount: 11 }, canonical[1]],
  }),
  expectedContentHash,
);

// Signed bundle hash is order-sensitive and length-prefixed at page boundaries.
const [a, b] = [new Uint8Array([1, 2]), new Uint8Array([3])];
const expectedSignedHash = createHash("sha256")
  .update(Buffer.from([0, 0, 0, 2, 1, 2]))
  .update(Buffer.from([0, 0, 0, 1, 3]))
  .digest("hex");
assert.equal(hashSignedReportPages([a, b]), expectedSignedHash);
assert.notEqual(hashSignedReportPages([a, b]), hashSignedReportPages([b, a]));
assert.notEqual(
  hashSignedReportPages([new Uint8Array([1, 2, 3])]),
  hashSignedReportPages([new Uint8Array([1]), new Uint8Array([2, 3])]),
);

console.log("report-integrity checks passed");
