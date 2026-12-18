"use client";

import { useEffect, useState, type ChangeEvent } from "react";
import { Loader2, Shield, ShieldAlert, ShieldCheck, Upload } from "lucide-react";
import { cn } from "@/lib/utils";

type CheckState = "pass" | "fail" | "not_recorded" | "not_archived";
type VerifyStatus = "verified" | "mismatch" | "unavailable";

type VerifyResponse = {
  success?: boolean;
  status?: VerifyStatus;
  checks?: {
    report_pdf?: CheckState;
    entries?: CheckState;
    signed_pages?: CheckState;
    external_pdf?: CheckState;
  };
  content_hash?: string | null;
  error?: string;
};

type Props = {
  reportId: string;
  className?: string;
};

const STATUS_COPY: Record<
  VerifyStatus,
  { label: string; className: string; icon: typeof ShieldCheck }
> = {
  verified: {
    label: "Integrity verified",
    className: "text-success",
    icon: ShieldCheck,
  },
  mismatch: {
    label: "Integrity mismatch detected",
    className: "text-error",
    icon: ShieldAlert,
  },
  unavailable: {
    label: "No integrity baseline for this revision",
    className: "text-text-inverse/65",
    icon: Shield,
  },
};

async function readJson(response: Response): Promise<VerifyResponse | null> {
  return (await response.json().catch(() => null)) as VerifyResponse | null;
}

/**
 * Fetches the stored-report integrity check and lets a reviewer compare an
 * external PDF copy against the same approval baseline. Used on the inverse
 * report cards on adviser, admin, and treasurer report pages.
 */
export function ReportIntegrityCheck({ reportId, className }: Props) {
  const [result, setResult] = useState<VerifyResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [copyBusy, setCopyBusy] = useState(false);
  const [copyState, setCopyState] = useState<
    "match" | "mismatch" | "unavailable" | "error" | null
  >(null);
  const [copyError, setCopyError] = useState("");

  useEffect(() => {
    let active = true;
    async function verify() {
      try {
        const response = await fetch(`/api/reports/${reportId}/verify`);
        const body = await readJson(response);
        if (!response.ok || !body?.status) {
          throw new Error(body?.error || "Verification failed");
        }
        if (active) {
          setResult(body);
          setLoadError(false);
          setLoading(false);
        }
      } catch {
        if (active) {
          setLoadError(true);
          setLoading(false);
        }
      }
    }
    void verify();
    return () => {
      active = false;
    };
  }, [reportId]);

  async function checkCopy(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCopyBusy(true);
    setCopyState(null);
    setCopyError("");
    try {
      const formData = new FormData();
      formData.append("file", file);
      const response = await fetch(`/api/reports/${reportId}/verify`, {
        method: "POST",
        body: formData,
      });
      const body = await readJson(response);
      if (!response.ok || !body?.checks?.external_pdf) {
        setCopyState("error");
        setCopyError(body?.error || "Couldn't check that PDF.");
        return;
      }
      if (body.checks.external_pdf === "pass") setCopyState("match");
      else if (body.checks.external_pdf === "not_recorded") setCopyState("unavailable");
      else setCopyState("mismatch");
    } catch {
      setCopyState("error");
      setCopyError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setCopyBusy(false);
    }
  }

  const status = result?.status;
  const statusDisplay = loading
    ? {
        label: "Checking integrity…",
        className: "text-text-inverse/65",
        icon: Loader2,
      }
    : loadError || !status
      ? {
          label: "Couldn't verify report integrity",
          className: "text-text-inverse/65",
          icon: Shield,
        }
      : STATUS_COPY[status];
  const StatusIcon = statusDisplay.icon;
  const canCheckCopy = Boolean(result?.content_hash) && !loading;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <p
          role="status"
          aria-live="polite"
          title={result?.content_hash ? `Content hash: ${result.content_hash}` : undefined}
          className={cn(
            "inline-flex items-center gap-1.5 text-[11px] font-medium leading-4 sm:text-xs",
            statusDisplay.className,
          )}
        >
          <StatusIcon
            className={cn("h-4 w-4 shrink-0", loading && "animate-spin")}
            aria-hidden
          />
          {statusDisplay.label}
        </p>
        {status === "verified" && result?.content_hash && (
          <span
            className="text-[10px] leading-4 tabular-nums text-text-inverse/55 sm:text-[11px]"
            title={result.content_hash}
          >
            SHA-256 {result.content_hash.slice(0, 16)}…
          </span>
        )}
      </div>

      {canCheckCopy && (
        <>
          <label
            className={cn(
              "inline-flex min-h-11 w-fit cursor-pointer items-center gap-1.5 rounded-full border border-text-inverse/25 px-3 text-[11px] font-medium text-text-inverse/85 transition-colors hover:bg-text-inverse/10 focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-text-inverse sm:text-xs",
              copyBusy && "pointer-events-none opacity-50",
            )}
          >
            {copyBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
            ) : (
              <Upload className="h-3.5 w-3.5" aria-hidden />
            )}
            {copyBusy ? "Checking copy…" : "Check a PDF copy"}
            <input
              type="file"
              accept="application/pdf,.pdf"
              className="sr-only"
              onChange={checkCopy}
              disabled={copyBusy}
            />
          </label>
          {copyState === "match" && (
            <p role="status" className="text-[11px] leading-4 text-success sm:text-xs">
              Uploaded copy matches this report.
            </p>
          )}
          {copyState === "mismatch" && (
            <p role="status" className="text-[11px] leading-4 text-error sm:text-xs">
              Uploaded copy does not match this report.
            </p>
          )}
          {copyState === "unavailable" && (
            <p role="status" className="text-[11px] leading-4 text-text-inverse/65 sm:text-xs">
              No integrity baseline is recorded for this revision.
            </p>
          )}
          {copyState === "error" && (
            <p role="status" className="text-[11px] leading-4 text-error sm:text-xs">
              {copyError}
            </p>
          )}
        </>
      )}
    </div>
  );
}
