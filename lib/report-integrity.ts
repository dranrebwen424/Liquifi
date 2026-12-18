import { createHash } from "crypto";
import type { ReportContentEntry } from "@/types";

/** Sort and normalize report entries so approval, verification, and archive hash the same input. */
export function canonicalReportEntries(
  entries: readonly { id: string; amount: number | string }[],
): ReportContentEntry[] {
  return entries
    .map((entry) => ({ id: entry.id, amount: Number(entry.amount) }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Parse the stored JSONB snapshot; null means the baseline is missing or malformed. */
export function parseReportContentEntries(value: unknown): ReportContentEntry[] | null {
  if (!Array.isArray(value)) return null;
  const entries: ReportContentEntry[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const { id, amount } = item as { id?: unknown; amount?: unknown };
    if (typeof id !== "string" || typeof amount !== "number" || !Number.isFinite(amount)) {
      return null;
    }
    entries.push({ id, amount });
  }
  return canonicalReportEntries(entries);
}

export function sameReportEntries(
  a: readonly ReportContentEntry[],
  b: readonly ReportContentEntry[],
): boolean {
  return (
    a.length === b.length &&
    a.every((entry, index) => entry.id === b[index].id && entry.amount === b[index].amount)
  );
}

/**
 * Local tamper-evidence digest for an approved report:
 * SHA-256(fs_document_number + generated PDF bytes + JSON.stringify(sorted {id, amount}[])).
 */
export function hashReportContent(input: {
  fsDocumentNumber: string;
  pdfBytes: Uint8Array;
  entries: readonly ReportContentEntry[];
}): string {
  const entries = canonicalReportEntries(input.entries);
  return createHash("sha256")
    .update(input.fsDocumentNumber)
    .update(Buffer.from(input.pdfBytes))
    .update(JSON.stringify(entries))
    .digest("hex");
}

/**
 * SHA-256 of the uploaded signed pages in order. Each page is length-prefixed
 * so page boundaries are part of the digest.
 */
export function hashSignedReportPages(pages: readonly Uint8Array[]): string {
  const hash = createHash("sha256");
  for (const page of pages) {
    const length = Buffer.allocUnsafe(4);
    length.writeUInt32BE(page.byteLength, 0);
    hash.update(length).update(Buffer.from(page));
  }
  return hash.digest("hex");
}
