---
description: Liquifi project instructions (hosted Supabase backend)
globs: *
alwaysApply: true
---

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.

<!-- END:nextjs-agent-rules -->

**Backend is hosted Supabase** — not InsForge. InsForge SDK code survives only behind the legacy compatibility flag. Full SDK rules are in [Supabase Backend](#supabase-backend) below.

## Read Before Anything Else

Read in this exact order before any implementation:

1. context/project-overview.md
2. context/architecture.md
3. context/ui-tokens.md
4. context/ui-rules.md
5. context/ui-registry.md
6. context/code-standards.md
7. context/library-docs.md
8. context/build-plan.md
9. context/progress-tracker.md

## Rules That Never Change

- **Never use hardcoded hex values or raw Tailwind color classes** — always use `@theme` tokens from `ui-tokens.md` via generated utility classes (`bg-surface`, `text-text-primary`, `border-border`)
- **State machines are law** — `Event.status`, `Event.budget_locked`, `Event.is_locked`, `Entry.status`, `Report.status` each have strict transition rules. Never shortcut a precondition check, even if it seems safe in one case.
- **`budget_locked` and `is_locked` are derived** — never persist them as independent booleans. `budget_locked` = EXISTS(entry WHERE event_id = X) — any entry row, statuses irrelevant; locks never reopen. `is_locked` = EXISTS(report WHERE event_id = X AND status IN ('pending_adviser_approval','approved')).
- **A failed AI parse never creates an Entry row** — the image stays client-side as a retryable upload. Only a successful parse creates the row at `ai_parsed`.
- **Reports are never overwritten** — every regeneration after rejection/cancellation creates a new `Report` row reusing the same `fs_document_number` with `revision_count` incremented.
- **Report integrity baselines are set once** — `content_hash` + `content_entries` when `Report.status` transitions to `approved` (SHA-256 of `fs_document_number` + PDF bytes + canonical sorted `{id, amount}[]` JSON); `signed_content_hash` when the event is archived (uploaded signed pages in order). `agent/report-anchor.ts` Polygon anchoring is optional/dormant, runs only at that same approval transition, and never blocks approval.
- **Once `Event.status = archived`**, every mutation under that event is rejected at the guard layer, regardless of role.
- **Void authority belongs to the current active treasurer** of the department — looked up fresh at void time, never assumed from `created_by`.
- **Role checks are server-side** in route group layouts — navigation visibility is cosmetic only, never the security boundary.
- Before any third-party library — load its installed skill first, then read `context/library-docs.md` for project-specific rules.
- Update `progress-tracker.md` and `ui-registry.md` after every feature.
- If the same problem persists after one corrective prompt — stop and run `/recover`.
- The `@/` path alias maps to the project root. Always use it — never relative imports going up more than one level.

## Available Skills

- `/architect` — before any complex feature. Think before building.
- `/audit` — bootstrap AI context for a greenfield project or existing codebase.
- `/check` — verify acceptance criteria before merge, or run a senior code review.
- `/debug` — fix bugs when a test fails or behavior is unexpected.
- `/develop` — build a feature, UI, or backend from an approved spec.
- `/document` — write changelog, release notes, or postmortem from real commits.
- `/imprint` — after any new UI component. Capture patterns.
- `/recover` — when something breaks after one failed correction.
- `/remember save` — when a feature spans multiple sessions.
- `/remember restore` — when returning after a multi-session feature.
- `/review` — pre-landing PR review.
- `/scope` — turn a product idea into a living scope in `docs/scope/`.
- `/sync` — keep AGENTS.md and scope current after changes.
- `/test` — write a test suite for code you just built or changed.

---

# Supabase Backend

Production runs on hosted **Supabase**, project ref `heatahinkwpipnzjqzhi` (Singapore). Never link, migrate, or query the unrelated `pinyagrade` project.

Packages: `@supabase/supabase-js` (service-role client) and `@supabase/ssr` (cookie-based server client). `@insforge/sdk` stays installed only for the legacy compatibility path — it is not a target.

## Clients — Four Entry Points, Never Mix

| Entry point | File | Use for |
|---|---|---|
| `createSupabaseServer(cookies, cookieOptions?)` | `lib/supabase-server.ts` | Session-scoped reads/writes in Server Components, route handlers, Server Actions |
| `createSupabaseAdmin()` | `lib/supabase-admin.ts` | Service-role work: Auth admin API, cross-user reads RLS cannot serve. Server only |
| `createInsforgeServer()` | `lib/insforge-server.ts` | Existing call sites only. Returns the Supabase compat client when `LIQUIFI_DATA_BACKEND=supabase` |
| `insforge` browser client | `lib/insforge-client.ts` | Unused, zero imports. Do not add usage |

```typescript
// Session client — @supabase/ssr. Build per request; never at module scope.
import type { CookieMethodsServer } from "@supabase/ssr";
import { createSupabaseServer } from "@/lib/supabase-server";

const pending = new Map<
  string,
  Parameters<NonNullable<CookieMethodsServer["setAll"]>>[0][number]
>();
const supabase = createSupabaseServer({
  getAll: () => req.cookies.getAll(),
  setAll: (updates) => {
    for (const cookie of updates) pending.set(cookie.name, cookie);
  },
});

const { data, error } = await supabase.auth.signInWithPassword({ email, password });
// write `pending` onto the response so refreshed tokens reach the browser
```

```typescript
// Service-role client — bypasses RLS. Never import in client code.
import { createSupabaseAdmin } from "@/lib/supabase-admin";

const admin = createSupabaseAdmin();
const { data, error } = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 });
```

**Rules:**
- `SUPABASE_SECRET_KEY` bypasses RLS. Reserve it for the Auth admin API (`supabaseEmailExists`), cross-user notification/push reads (`lib/web-push.ts`, `create-profile`), and signup duplicate checks.
- `createSupabaseServer` throws unless `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` starts with `sb_publishable_`.
- Prefer the session client; reach for admin only when RLS structurally blocks the read.
- No Supabase client ships to the browser today. Auth is cookie/SSR through API routes.
- Never hardcode keys or commit `.env.local`; production values live in Vercel env.

## Compatibility Shim (existing call sites)

`lib/insforge-server.ts` selects `lib/supabase-compat.ts` when `LIQUIFI_DATA_BACKEND=supabase` (current production setting); otherwise it builds the old InsForge server client.

The compat object keeps the legacy shape so existing code compiles unchanged:

- `insforge.database` **is** the Supabase client — `.from()`, `.select()`, `.rpc()`, `.insert()` are Supabase PostgREST methods.
- `insforge.auth.getCurrentUser()` maps `supabase.auth.getUser()` into `{ data: { user: { id, email } } }`.
- `insforge.storage.from(bucket)` normalizes Supabase storage: `upload(key, file)` returns `{ data: { url, key } }`, `remove(key)` wraps the array argument, `download` and `getPublicUrl` pass through.

New code imports `createSupabaseServer` directly. Do not add new `createInsforgeServer()` call sites and do not follow InsForge SDK docs — the migration is complete; the shim only keeps untouched call sites alive.

## Proxy & Session Refresh

`proxy.ts` runs first on every request except `_next`, `/api`, and `favicon.ico`.

1. Builds a `@supabase/ssr` client bound to request cookies; `setAll` writes onto the response (and mirrors onto the request so redirect decisions see fresh state).
2. Calls `supabase.auth.getClaims()`. Valid claims = authenticated.
3. Redirects: authenticated on `/` or an auth route → role dashboard (`treasurer`, `adviser`, `admin`); unauthenticated on `/treasurer|/adviser|/admin|/profile` → `/login?redirect=…`.
4. Sets `Cache-Control: private, no-store` on every response.

`POST /api/auth/refresh` (`app/api/auth/refresh/route.ts`) runs the same `getClaims()` for client auto-refresh, collects cookies from `setAll`, and returns 200/401 (503 on failure) with the cookies attached.

- Sliding window: refresh cookie pinned to `REFRESH_COOKIE_MAX_AGE` (2 days) in `lib/session.ts`, applied on login, proxy refresh, and client refresh. A browser-session cookie here logs users out on close — keep the max-age.
- The proxy is UX routing, not the security boundary. `requireRole` in route-group layouts is.

## Authentication (Supabase Auth + Custom SMTP)

- OTP is a 6-digit code rendered from the `{{ .Token }}` email template; expiry is 10 minutes. SMTP sender and templates live in the Supabase dashboard, not this repo.
- Resend and attempt limits are Supabase Auth's own rate limits. The old InsForge 60s resend / 5-per-hour / 5-wrong-attempt lock is **not** reimplemented in app code — do not assume it exists.
- Imported auth users kept their IDs and bcrypt hashes. Never re-create or reset an imported account.

| Flow | Route | Supabase calls |
|---|---|---|
| Login | `app/api/auth/login` | `signInWithPassword`, then `users` profile read; sets `user_role` + refresh cookies |
| Logout | `app/api/auth/logout` | `signOut({ scope: "local" })` |
| Refresh | `app/api/auth/refresh` | `getClaims()` |
| Signup validate | `app/api/auth/signup` | `rpc("check_signup_email")` + admin email check |
| Signup create | `app/api/auth/signup/complete` | `signUp`, `rpc("purge_signup_ghost")` |
| OTP verify | `app/api/auth/otp/verify` | `verifyOtp({ type: "signup" \| "recovery" })` |
| OTP send | `app/api/auth/otp/send` | `auth.resend({ type: "signup" })`, `resetPasswordForEmail` |
| Profile create | `app/api/auth/create-profile` | session insert into `users` (RLS + trigger guard) |
| Change password | `app/api/auth/change-password` | `getUser()`, `updateUser({ password })` |

- Signup creates the Auth user first; the `public.users` profile exists only after OTP verification.
- Admin accounts are never created through `/signup` — the role selector excludes Admin and the profile guard trigger rejects self-signup as admin.
- New adviser/treasurer profiles land `pending_approval` and notify approvers through `rpc("notify_signup_approvers")`.
- Login maps `invalid_credentials` to the account/network lockout handler; `429` maps to a network lock; other codes return 503 without leaking details.

```typescript
// Guarded server read — lib/auth-guard.ts (cache()d per render pass)
const { data: { user }, error } = await supabase.auth.getUser();
if (error || !user) return null;
const { data: profile } = await supabase
  .from("users")
  .select("role, department_id, account_status")
  .eq("id", user.id)
  .maybeSingle();
```

## Data Access (PostgREST + RLS)

RLS is enabled on every table. Migrations in `supabase/migrations/` are the schema and authorization source of truth:

| Migration | Scope |
|---|---|
| `…_locked_schema_baseline` | Tables, constraints, FKs, indexes |
| `…_read_access_bootstrap` | Active-user profile read, department-scoped event reads |
| `…_read_policies` | Read policies for all app tables |
| `…_write_policies` | Per-workflow write grants |
| `…_storage` | Four buckets + storage policies |
| `…_profile_guard` | `public.users` privilege triggers |
| `…_adviser_approval_scope` | Adviser approval write scope |
| `…_push_rpc` | `get_user_push_subscriptions` SECURITY DEFINER RPC |

```typescript
// Read — filter department explicitly even though RLS enforces it
const { data, error } = await supabase
  .from("events")
  .select("*")
  .eq("department_id", departmentId)
  .order("created_at", { ascending: false });

// Insert — array form, return the row
const { data, error } = await supabase
  .from("events")
  .insert([{ name, department_id, created_by: user.id, budget_total }])
  .select()
  .single();

// RPC — named args object
const { data, error } = await supabase.rpc("get_user_push_subscriptions", {
  target_user: userId,
});
```

**Rules:**
- Always handle `{ data, error }`. `maybeSingle()` when absence is valid, `single()` when absence is a bug.
- Inserts use array format `insert([{ ... }])`; updates are `.update({ ... }).eq("id", id)`.
- App code filters by department even with RLS — RLS is belt-and-suspenders, not the only check.
- Schema or policy changes need a new migration file. Never hand-edit the hosted database without recording the migration.
- Budget increases go through `POST /api/proofs` (multipart, verified proof upload), never a direct `budget_total` update.
- There are no client mutation grants. Writes happen through route handlers and server actions under RLS.

## Database Schema

### `departments`
| Column | Type | Notes |
|---|---|---|
| id | uuid | |
| name | text | |
| code | text | Short dept code (e.g. "CCS") — used in `fs_document_number` |
| is_active | boolean | |
| has_active_adviser | boolean | Derived, informational |
| has_active_treasurer | boolean | Derived, informational |

### `users`
| Column | Type | Notes |
|---|---|---|
| id | uuid | References auth.users |
| first_name / middle_name / last_name | text | |
| email | text | |
| role | text | admin / adviser / treasurer |
| department_id | uuid | Null for admin |
| account_status | text | pending_approval / active / deactivated / rejected |
| approved_by / approved_at | uuid / timestamptz | |

Partial unique indexes:
```sql
UNIQUE(department_id) WHERE role = 'adviser'   AND account_status = 'active'
UNIQUE(department_id) WHERE role = 'treasurer' AND account_status = 'active'
```

### `events`
| Column | Type | Notes |
|---|---|---|
| id | uuid | |
| name | text | |
| department_id | uuid | |
| created_by | uuid | Attribution only |
| budget_total | decimal(12,2) | Never directly edited — increases via verified proof upload (`POST /api/proofs`), gated by `is_locked` |
| budget_locked | boolean | **Derived** — true once any entry row exists for the event (statuses irrelevant) |
| status | text | open / archived |
| is_locked | boolean | **Derived** — true while a Report is pending/approved |
| has_unresolved_overspend | boolean | Blocks archiving |

### `entries`
| Column | Type | Notes |
|---|---|---|
| id | uuid | |
| event_id | uuid | |
| type | text | receipt / manual |
| status | text | draft / ai_parsed / pending_ai_parse / treasurer_reviewed / pending_approval / approved / rejected / resubmitted / voided / deducted / discarded |
| amount | decimal(12,2) | |
| document_type_raw | text | Verbatim printed label |
| document_number | text | Tied to `document_type_raw` label |
| issuer / supplier_name / item_breakdown | text / text / jsonb | |
| causes_overspend / overspend_explanation | boolean / text | |

Entry status transitions: see `project-overview.md` → Logging Expenses and Voiding Entries.

`status` is CHECK-constrained in Postgres — the constraint is authoritative, not this list and not `types/index.ts`. `pending_ai_parse` is a real, written value: the receipt route inserts it when Gemini fails transiently so the retry route can re-parse the same `entryId`. `treasurer_reviewed` is typed but unused; `discarded` is unreachable (discard is a hard delete).

### `reports`
| Column | Type | Notes |
|---|---|---|
| id | uuid | |
| event_id | uuid | |
| fs_document_number | text | `FS-{DEPTCODE}-{YYYY}-{00001}` — assigned once, persists across regeneration |
| status | text | pending_adviser_approval / approved / rejected / cancelled |
| pdf_url | text | |
| revision_count | integer | Audit-only, never printed on PDF |
| content_hash | text | Local SHA-256 baseline, set on approval; null on historical rows |
| content_entries | jsonb | Sorted `{id, amount}[]` snapshot used in `content_hash`, set on approval |
| signed_content_hash | text | SHA-256 of signed-page bytes in page order, set on archive |
| polygon_tx_hash | text | Optional Polygon self-tx hash — null while anchoring is dormant |

See `architecture.md` for the full schema: `report_signatories`, `entry_comments`, `department_report_counters`, `notifications`, `push_subscriptions`, `audit_logs`.

**Report tamper-evidence (local baseline):** `lib/report-integrity.ts` owns canonicalization and hashing. Approval snapshots the deducted `{id, amount}` entries sorted by `id` and stores `content_hash` + `content_entries` atomically with `status = approved`. Archive rejects (409) if the stored report PDF or current deducted entries drift from that snapshot; legacy rows with null baseline are allowed. `GET /api/reports/[reportId]/verify` re-hashes the stored PDF, current entries, and archived signed pages against the recorded baselines without an upload; `POST` accepts one external PDF (`file`, ≤ 10 MB) and compares it to the same baseline. No stored copy is modified. This detects accidental corruption and normal-user edits; it is not a third-party-verified seal. Never claim "blockchain-secured".

## Storage

Four buckets: `receipts` (private), `signed-reports` (private), `budget-proofs` (private), `avatars` (public).

Keyed by ID, not name — stable across renames:

```
receipts/{department_id}/events/{event_id}/receipts/{entry_id}.jpg
signed-reports/{department_id}/reports/{report_id}/page-{n}.jpg
budget-proofs/{department_id}/events/{event_id}/proofs/{proof_id}-{index}.jpg
avatars/{user_id}/{version}.jpg
```

**All storage access goes through `lib/storage.ts`** — never call `supabase.storage` directly. Helpers verify ownership through DB joins and then use the compat bucket wrapper.

```typescript
// Upload receipt (treasurer only, ownership verified via event)
import { uploadReceipt } from "@/lib/storage";

const { url, key } = await uploadReceipt(eventId, entryId, file);

// Download receipt blob (auth enforced by the caller via requireRole)
const blob = await getReceiptBlob(entryId);
```

**Rules:**
- `upsert: false` everywhere — never overwrite existing files.
- Private bucket reads go through `GET /api/entries/{entryId}/image` — a session-authed proxy (`requireRole(["treasurer","adviser"], event.department_id)`) that streams the blob. `image_url` stores the storage **key**, never a browser-loadable URL.
- Never use `URL.createObjectURL` server-side — it produces a server-only object URL.
- Ownership verified via DB joins: `entries → event → department_id`.
- `deptId` never passed as a parameter — derived from the authenticated user.
- Never write files to disk — upload the buffer directly to storage.
- `avatars` is public and safe for `getPublicUrl`; the other three buckets are not.
- Storage policies: private documents readable by active department members + admin, writable by the department treasurer (or admin); avatars writable only inside the owner's folder.

## Realtime → Polling

Supabase Realtime channels are **not** wired. `components/events/EventLiveRefresh.tsx` polls `router.refresh()` every 5 seconds when `NEXT_PUBLIC_DATA_BACKEND=supabase`, behind a 2s throttle. The public flag selects the refresh path; it is not a security boundary.

If realtime is added later: private Broadcast channel `event:{eventId}`, empty payload as a "something changed" signal only, then re-query through the session client. Never put row data in the broadcast, and never subscribe globally.

## RLS & Guard Layer

- Department-scoped tables: adviser/treasurer restricted to `department_id = current_user.department_id`; admin unrestricted.
- Admin-only surfaces (`departments`, cross-department `audit_logs` reads) use role checks in policies.
- Profile guard trigger: self-service signup can only insert adviser/treasurer at `pending_approval`; nobody can self-promote role, department, status, email, or approval fields. Advisers may change status for profiles inside their department; admins are unrestricted.
- `lib/auth-guard.ts` reads the Auth user + `public.users` profile and enforces role and department before state-machine preconditions. `getCurrentUser` is `cache()`d per render pass; a mutation triggers its own fresh read.
- Build the Route × Role × Precondition Matrix before implementing routes — it drives both RLS policies and the guard layer.

---

# AI Gateway

**Receipt OCR/parsing and signed-document verification both call Google Gemini directly** (`lib/gemini.ts`, free tier, `gemini-3.5-flash-lite`, multi-image `inline_data`). We never call OpenAI directly.

**Credentials:** `GOOGLE_GENERATIVE_AI_API_KEY` (Gemini — receipt parsing and document verification) in `.env.local` — server-side only, never exposed to the client. (`OPENROUTER_API_KEY` is legacy/unused — can be removed from env at any time.)

## Receipt Parsing (`agent/receipt-parser.ts`)

One document per upload — AI never auto-splits multiple documents from one image.

```typescript
const { text } = await geminiChatCompletion({
  model: GEMINI_MODEL, // gemini-3.5-flash-lite — pinned in lib/gemini.ts
  messages: [
    { role: "system", content: RECEIPT_EXTRACTION_PROMPT },
    { role: "user", content: [{ type: "image_url", image_url: { url: imageUrl } }] },
  ],
  responseFormat: { type: "json_object" }, // mapped to responseMimeType: application/json
});
```

**Extracted fields:**

| Field | Rule |
|---|---|
| `document_type_raw` | Verbatim printed label, never forced into an enum; `""` when none exists (handwritten slips) |
| `document_type_category` | System-normalized enum — for reporting only |
| `category` | Expense category inferred from supplier + line items: one of `transportation`, `meals`, `honorarium`, `supplies`, `printing`, `rental`, `others` — normalized; falls back to `others` when unclear |
| `document_number` | Tied to `document_type_raw` label (Rule A); `""` when no label-tied number exists — never null, never made up |
| `issue_date` / `issue_time` | `issue_time` optional, never combined |
| `supplier_name` | |
| `amount` | Final Amount Due (Rule B) — never sub-total |
| `item_breakdown` | Required — description, qty, unit price, line amount |

**Classification (guided-upload outcomes):** every response self-classifies before extraction — `valid` (vendor + amount readable, printed or handwritten, any doc type, number optional), `borderline` (clearly a document but blurry/cropped/low-contrast), `invalid` (blank, illegible, or nothing traceable). Doubt → `borderline`, never `invalid`. Never guess: unreadable fields are `null` — if vendor or amount is unreadable, outcome must be `borderline`.

**Rules:**
- Verdicts short-circuit: `borderline`/`invalid` → 422 `entry.receipt_borderline` / `entry.receipt_invalid_document` with guidance + audit — no `Entry` row, no retry
- A failed/malformed parse never creates an `Entry` row — image stays client-side; 3-attempt retry applies only to zod-inconsistent responses
- After 3 failed attempts, UI surfaces manual-entry fallback
- Duplicate check: reject if `(document_type_raw + document_number)` already exists in the same event (`""` numbers skip the check)
- Always wrap in try/catch; always validate parsed JSON with zod before using
- Log every failure/verdict to `audit_logs` with enough context to trace back

## Document Verification (`agent/document-verifier.ts`)

Signed-document completeness check — **not** a forgery/authenticity check.

**Checks:**
1. `fs_document_number` on the signed document matches the stored value
2. Signature-like marks present for each signatory
3. Page count matches `signed_page_count`

**Rules:**
- 3-attempt retry with the same image, then fail gracefully
- Always use `response_format: { type: "json_object" }` for structured output
- Always wrap in try/catch — agent failures must never crash the API route
- Model is always `GEMINI_MODEL` (`gemini-3.5-flash-lite`) via `lib/gemini.ts` (free tier, multi-image supported)

---

# Other Libraries

## @react-pdf/renderer

- Server-side only — never import in client components
- Always use `renderToBuffer` — never `renderToStream` or `PDFDownloadLink`
- PDF generation only in `app/api/reports/generate`
- Generated buffer uploaded directly to Supabase Storage — never written to disk
- `revision_count` is audit-only — never render it on the PDF
- Supported CSS: `padding`, `margin`, `fontSize`, `color`, `fontFamily`, `flexDirection`, `alignItems`, `justifyContent`, `borderRadius`, `width`, `height`, `fontWeight`, `textAlign`, `lineHeight`, `borderTopWidth`, `paddingTop`, `position`, `absolute`, `top`, `right`

## web-push (`lib/web-push.ts`)

- All push notifications go through `lib/web-push.ts` — never call the Web Push API directly
- On 410 Gone response, delete the subscription from `push_subscriptions` immediately
- Report-ready-for-approval notifications fire on **every** regeneration, not just the first
- Service Worker: `public/sw.js`
- Cross-user subscription reads use the server-only admin client (`createSupabaseAdmin`) when `LIQUIFI_DATA_BACKEND=supabase`; RLS `user_id = auth.uid()` otherwise returns zero rows for another user's subscriptions

| Type | When | Recipient |
|---|---|---|
| `report_ready_for_approval` | Report → `pending_adviser_approval` | Adviser |
| `adviser_signup_pending` | New adviser signup | Admin |
| `treasurer_signup_pending` | New treasurer signup | Dept Adviser |
| `signup_approved` / `signup_rejected` | Signup resolved | Applicant |
| `report_rejected` | Adviser rejects report | Treasurer |

## ethers (Optional Polygon Anchoring — Dormant)

- Only used in `agent/report-anchor.ts` — one specific self-transaction per approved report
- Digest comes from `hashReportContent()` in `lib/report-integrity.ts`: SHA-256 of `fs_document_number` + PDF bytes + canonical sorted `{id, amount}[]` JSON (the same value stored in `reports.content_hash`), submitted as `data: "0x" + hex`
- Always use `ethers.JsonRpcProvider` (not `ethers.providers` — v5 API removed in v6)
- Keys: `POLYGON_RPC_URL` + `POLYGON_PRIVATE_KEY` in `.env.local`, server-side only
- **Dormant:** keys are intentionally unset in production; `anchorReport` logs `[report-anchor] … skipping anchor` and returns null. Approval still succeeds with the local SHA-256 baseline. Enable keys only when an external witness is explicitly required; do not claim blockchain security

## zod

- Use `safeParse` over `parse` — never throw on validation failure, handle gracefully
- Validate every Gemini response and API route input body
- Schemas for agent responses in `agent/types.ts`; for API routes inline

## shadcn/ui

- Components added via `npx shadcn@latest add <component>`
- Use `@theme` CSS variables from `app/globals.css` — never `tailwind.config.ts` for colors
- All components live in `components/ui/` — never nested in feature directories
- Components are Server Components unless interactive — add `"use client"` only when required
- See `ui-registry.md` before adding new components — check if the equivalent primitive already exists

## Poppins (Font)

```typescript
import { Poppins } from "next/font/google";
const poppins = Poppins({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-sans" });
```

- Load once in root layout only — never in individual page layouts
- Token wired in `@theme`: `--font-sans: "Poppins", sans-serif;`
- Use via `font-sans` utility class

---

# Environment Variables

| Variable | Used In |
|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | `lib/supabase-server.ts`, `lib/supabase-admin.ts`, `proxy.ts`, browser clients |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | `lib/supabase-server.ts`, `proxy.ts` — must start with `sb_publishable_` |
| `SUPABASE_SECRET_KEY` | `lib/supabase-admin.ts` — server only, bypasses RLS |
| `LIQUIFI_DATA_BACKEND` | server backend selector (`supabase` in production) |
| `NEXT_PUBLIC_DATA_BACKEND` | client event-refresh/polling selector |
| `GOOGLE_GENERATIVE_AI_API_KEY` | `lib/gemini.ts` (receipt parsing + document verification) |
| `WEB_PUSH_PUBLIC_KEY` | `lib/web-push.ts`, client subscription |
| `WEB_PUSH_PRIVATE_KEY` | `lib/web-push.ts` |
| `WEB_PUSH_SUBJECT` | `lib/web-push.ts` |
| `POLYGON_RPC_URL` | `agent/report-anchor.ts` (optional; dormant — unset in production) |
| `POLYGON_PRIVATE_KEY` | `agent/report-anchor.ts` (optional; dormant — unset in production) |

`NEXT_PUBLIC_` prefix means the variable is exposed to the browser. Never add `NEXT_PUBLIC_` to secret keys.

Legacy `NEXT_PUBLIC_INSFORGE_URL` / `NEXT_PUBLIC_INSFORGE_ANON_KEY` are read only by the InsForge fallback branch and are not set in production. Do not add new uses.
