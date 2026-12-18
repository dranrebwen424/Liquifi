-- Phase 1 report tamper-evidence baselines.
-- content_hash = SHA-256(fs_document_number + generated PDF bytes + sorted {id, amount}[] JSON).
-- content_entries = sorted deducted-entry snapshot used in that digest at approval.
-- signed_content_hash = SHA-256 of uploaded signed-page bytes in page order.
-- Historical rows keep NULL: no baseline was recorded for them.
ALTER TABLE public.reports
  ADD COLUMN IF NOT EXISTS content_hash text,
  ADD COLUMN IF NOT EXISTS content_entries jsonb,
  ADD COLUMN IF NOT EXISTS signed_content_hash text;
