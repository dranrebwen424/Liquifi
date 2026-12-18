import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createInsforgeServer } from "@/lib/insforge-server";
import { requireRole } from "@/lib/auth-guard";
import { getReportPdfBlob, getSignedReportPageBlob } from "@/lib/storage";
import {
  canonicalReportEntries,
  hashReportContent,
  hashSignedReportPages,
  parseReportContentEntries,
  sameReportEntries,
} from "@/lib/report-integrity";

const MAX_PDF_BYTES = 10 * 1024 * 1024;
const PDF_MAGIC = "%PDF-";

const UploadedPdfSchema = z.object({
  name: z.string().trim().min(1),
  size: z.number().int().positive().max(MAX_PDF_BYTES),
  type: z.string(),
});

type CheckState = "pass" | "fail" | "not_recorded" | "not_archived";
type VerifyStatus = "verified" | "mismatch" | "unavailable";

type Props = {
  params: Promise<{ reportId: string }>;
};

function errorResponse(message: string, status: number) {
  return NextResponse.json({ success: false, error: message }, { status });
}

async function loadAuthorizedReport(reportId: string) {
  const insforge = await createInsforgeServer();
  const { data: report, error } = await insforge.database
    .from("reports")
    .select(
      "id, event_id, fs_document_number, content_hash, content_entries, signed_content_hash, signed_document_urls, signed_page_count",
    )
    .eq("id", reportId)
    .single();
  if (error || !report) return { error: errorResponse("Report not found.", 404) };

  const { data: event, error: eventError } = await insforge.database
    .from("events")
    .select("department_id")
    .eq("id", report.event_id)
    .single();
  if (eventError || !event) return { error: errorResponse("Event not found.", 404) };

  // Treasurers/advisers scoped to the owning department; admin unrestricted.
  await requireRole(["treasurer", "adviser", "admin"], event.department_id);

  return { insforge, report };
}

function authError(err: unknown, route: string) {
  if (err instanceof Error && "code" in err) {
    const status = (err as Error & { status?: unknown }).status;
    return errorResponse(err.message, typeof status === "number" ? status : 403);
  }
  console.error(route, err);
  return errorResponse("Something went wrong.", 500);
}

/**
 * Verify the stored report against its approval baseline without uploading:
 * stored PDF digest, current deducted entries vs the saved snapshot, and the
 * archived signed-page bundle when present.
 */
export async function GET(
  _request: NextRequest,
  { params }: Props,
) {
  try {
    const { reportId } = await params;
    const loaded = await loadAuthorizedReport(reportId);
    if ("error" in loaded) return loaded.error;
    const { insforge, report } = loaded;

    const hasContentBaseline = Boolean(report.content_hash || report.content_entries);
    const snapshot = parseReportContentEntries(report.content_entries);
    const checks: {
      report_pdf: CheckState;
      entries: CheckState;
      signed_pages: CheckState;
    } = {
      report_pdf: "not_recorded",
      entries: "not_recorded",
      signed_pages: "not_archived",
    };

    if (hasContentBaseline) {
      if (!report.content_hash || !snapshot) {
        checks.report_pdf = "fail";
        checks.entries = "fail";
      } else {
        try {
          const pdfBlob = await getReportPdfBlob(report.id);
          const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
          const actualHash = hashReportContent({
            fsDocumentNumber: report.fs_document_number,
            pdfBytes,
            entries: snapshot,
          });
          checks.report_pdf = actualHash === report.content_hash ? "pass" : "fail";
        } catch (pdfErr) {
          console.error("[api/reports/verify] stored PDF check failed:", pdfErr);
          checks.report_pdf = "fail";
        }

        const { data: currentEntries, error: entriesError } = await insforge.database
          .from("entries")
          .select("id, amount")
          .eq("event_id", report.event_id)
          .eq("status", "deducted");
        if (entriesError) {
          console.error("[api/reports/verify] entry check failed:", entriesError);
          checks.entries = "fail";
        } else {
          checks.entries = sameReportEntries(
            canonicalReportEntries(currentEntries ?? []),
            snapshot,
          )
            ? "pass"
            : "fail";
        }
      }
    }

    if (report.signed_content_hash) {
      const pageCount = report.signed_document_urls?.length ?? 0;
      if (pageCount === 0) {
        checks.signed_pages = "fail";
      } else {
        try {
          const pages: Uint8Array[] = [];
          for (let index = 0; index < pageCount; index++) {
            const blob = await getSignedReportPageBlob(report.id, index);
            pages.push(new Uint8Array(await blob.arrayBuffer()));
          }
          checks.signed_pages =
            hashSignedReportPages(pages) === report.signed_content_hash
              ? "pass"
              : "fail";
        } catch (pageErr) {
          console.error("[api/reports/verify] signed-page check failed:", pageErr);
          checks.signed_pages = "fail";
        }
      }
    } else if (report.signed_document_urls?.length) {
      checks.signed_pages = "not_recorded";
    }

    const failed = Object.values(checks).includes("fail");
    const status: VerifyStatus = failed
      ? "mismatch"
      : checks.report_pdf === "pass"
        ? "verified"
        : "unavailable";

    return NextResponse.json({
      success: true,
      status,
      checks,
      content_hash: report.content_hash,
      signed_content_hash: report.signed_content_hash,
    });
  } catch (err) {
    return authError(err, "[api/reports/verify]");
  }
}

/**
 * Check an external PDF copy against the stored report baseline. The uploaded
 * bytes are hashed and discarded; nothing is stored.
 */
export async function POST(request: NextRequest, { params }: Props) {
  try {
    const { reportId } = await params;
    const loaded = await loadAuthorizedReport(reportId);
    if ("error" in loaded) return loaded.error;
    const { report } = loaded;

    const formData = await request.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return errorResponse("Upload a PDF file.", 400);
    }
    if (file.size === 0) {
      return errorResponse("Upload a non-empty PDF file.", 400);
    }
    if (file.size > MAX_PDF_BYTES) {
      return errorResponse("PDF must be 10 MB or smaller.", 400);
    }
    const fileMeta = UploadedPdfSchema.safeParse({
      name: file.name,
      size: file.size,
      type: file.type,
    });
    if (!fileMeta.success) {
      return errorResponse("Upload a PDF file.", 400);
    }

    const pdfBytes = new Uint8Array(await file.arrayBuffer());
    if (
      pdfBytes.byteLength < PDF_MAGIC.length ||
      Buffer.from(pdfBytes.subarray(0, PDF_MAGIC.length)).toString("latin1") !==
        PDF_MAGIC
    ) {
      return errorResponse("File must be a PDF.", 400);
    }

    const snapshot = parseReportContentEntries(report.content_entries);
    if (!report.content_hash || !snapshot) {
      return NextResponse.json({
        success: true,
        status: "unavailable",
        checks: { external_pdf: "not_recorded" },
        content_hash: report.content_hash,
      });
    }

    const matches =
      hashReportContent({
        fsDocumentNumber: report.fs_document_number,
        pdfBytes,
        entries: snapshot,
      }) === report.content_hash;

    return NextResponse.json({
      success: true,
      status: matches ? "verified" : "mismatch",
      checks: { external_pdf: matches ? "pass" : "fail" },
      content_hash: report.content_hash,
    });
  } catch (err) {
    return authError(err, "[api/reports/verify]");
  }
}
