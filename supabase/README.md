# Liquifi Supabase migration

Target: dedicated `liquifi` project (`heatahinkwpipnzjqzhi`, Singapore). Do not link or apply migrations to `pinyagrade`.

## Stage 1: schema and access foundation

The first migration carries over the 12 app tables, constraints, foreign keys, and indexes from the recovery dump. It does not import rows or InsForge's managed schemas, policies, grants, functions, or triggers. All tables have RLS enabled. The second migration grants authenticated users read access to their own profile and grants event reads only to active users with a matching department or the admin role. There are no client mutation grants.

All three migrations were applied via Supabase MCP. Transactional fixtures verified adviser and treasurer department isolation, admin access across all read surfaces, anonymous denial, pending/deactivated denial, and loss of event access immediately after deactivation. The fixtures were rolled back. This was a database authorization test, not a test of Supabase Auth or Next.js sessions.

`20261206190000_liquifi_read_policies.sql` adds active-account helpers and read policies for departments, profiles, events, entries, reports, signatories, comments, budget proofs, report counters, audit logs, notifications, and push subscriptions. It grants no INSERT, UPDATE, or DELETE access. Mutation grants stay per workflow.

## Stage 2: isolated password-session preview

`/api/auth/supabase-preview` is disabled by default and unavailable in production builds. To rehearse, use a development server bound to loopback and set `LIQUIFI_SUPABASE_AUTH_PREVIEW=1`, `NEXT_PUBLIC_SUPABASE_URL`, and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for a disposable Supabase instance. Never put a secret or service-role key in these variables.

With a confirmed synthetic Auth user and a matching active `public.users` profile, `POST` signs in with JSON `email` and `password`, `GET` checks the session and current account status, and `DELETE` signs out. Send the exact local `Origin` on `POST` and `DELETE`. The preview cookie is HTTP-only and scoped to this route. Existing Liquifi login, signup, dashboards, and InsForge cookies remain unchanged.

Run `node scripts/check-supabase-auth-preview.mjs` for the SSR SDK regression check with mocked upstream Auth and PostgREST. This checks cookie isolation, login, refresh, deactivation, logout, and rejection without a login cookie. Hosted Auth and OTP are separate verification gates.

For a real local HTTP check, start a separate Supabase instance on `127.0.0.1:55481` with these migrations and the opt-in Liquifi development server on `127.0.0.1:3187`. Provide the local instance's secret key to the test process only as `LIQUIFI_REHEARSAL_SECRET_KEY`, then run `node scripts/check-supabase-auth-live.mjs`. It creates and removes one synthetic account; both endpoints are hardcoded to loopback.

## Stage 3: compatibility adapter and password login

Set `LIQUIFI_DATA_BACKEND=supabase` and `NEXT_PUBLIC_DATA_BACKEND=supabase` to route server reads and the login, logout, refresh, status, proxy-session, and guard paths through Supabase. Without them, the existing InsForge path is unchanged. The public flag selects the event refresh polling path; it is not a security boundary.

`lib/supabase-compat.ts` maps the existing InsForge-shaped server client onto Supabase. Database calls use Supabase directly; storage is normalized for the older upload/remove shapes. `lib/insforge-server.ts` selects the adapter only behind the flag. Browser realtime, signup, OTP, password recovery, mutation routes, and storage still use InsForge until their own ports land.

Verified against a local Supabase stack with synthetic data: admin and treasurer password login, role redirect, `/admin/departments`, `/treasurer/home`, authenticated redirect away from `/login`, logout, and post-logout protection. `scripts/check-supabase-app-smoke.mjs` reproduces the HTTP flow with env-provided credentials.

## Stage 4: write policies and storage

`20261206200000_liquifi_write_policies.sql` grants workflow writes for events, entries, reports, signatories, comments, budget proofs, report counters, audit logs, notifications, push subscriptions, departments, and profiles. Role/department scope is enforced by RLS; the app’s state-machine and lock guards remain authoritative.

`20261206210000_liquifi_storage.sql` creates the four buckets and policies. Private documents are readable by active department members and admin, writable only by the department treasurer (or admin). Avatars are public for reading and writable only inside the owner’s folder.

Transactional fixtures verified same-department writes, cross-department denial, adviser event-write denial, admin department management, own-profile insert, notification scope, push subscription ownership, and storage path ownership. The hosted security advisor reports no issues. Storage HTTP transfer and realtime remain separate verification gates.

## Stage 5: profile privilege guard

`20261206220000_liquifi_profile_guard.sql` adds before-insert/before-update triggers on `public.users`. Self-service signup can only create adviser/treasurer profiles in `pending_approval`; a user cannot promote their own role, department, status, email, or approval fields. Advisers may change status for profiles inside their own department; admins remain unrestricted. The guard was tested transactionally for self-escalation, own avatar updates, adviser approval, cross-department denial, admin role changes, and self-signup as admin.

## Stage 6: real data import

The recovered dump was imported into the hosted project in dependency order: auth users and identities, departments, profiles, events, entries, reports, signatories, comments, counters, budget proofs, notifications, push subscriptions, audit logs.

Verified counts: 18 auth users, 9 profiles, 6 departments, 14 events, 101 entries, 39 reports, 566 audit rows, 125 notifications. A deliberately wrong password returns `invalid_credentials`, proving the imported auth rows are readable by GoTrue. Existing bcrypt hashes were preserved; a real successful login was confirmed on production.

The 140 historical storage files were recovered from the InsForge platform storage export and uploaded to the matching Supabase buckets and keys:

```
receipts        96 files  31,371,671 bytes
signed-reports  41 files   1,718,714 bytes
budget-proofs    1 file       80,753 bytes
avatars          2 files     804,321 bytes
```

Supabase `storage.objects` counts match, and the production receipt-image proxy returned `200 image/jpeg` for an imported entry.

## Stage 7: signup, OTP, and password recovery port

`signup`, `signup/complete`, `create-profile`, `otp/send`, `otp/verify`, `change-password`, and `change-password/verify` now branch on `LIQUIFI_DATA_BACKEND=supabase`:

- Signup validation uses the Admin API only when `SUPABASE_SECRET_KEY` is present; otherwise duplicate detection degrades to the final Auth response.
- Signup creates the Supabase Auth user and sends the confirmation code. The profile is created only after OTP verification, through the user session and RLS.
- Signup OTP uses `verifyOtp({ type: "signup" })`; recovery OTP uses `verifyOtp({ type: "recovery" })`.
- Password changes use the verified recovery session and `updateUser({ password })`.
- The profile guard still restricts self-signup to adviser/treasurer + `pending_approval`.

Hosted setup still required:

- Configure custom SMTP.
- Set the confirmation and recovery email templates to show `{{ .Token }}` as a six-digit code; the default link-only template will not satisfy the OTP UI.
- Set server-only `SUPABASE_SECRET_KEY` for duplicate-email checks.
- Signup-approver push notifications are not restored yet; approval queues still show pending profiles.

Code compiles and builds; live OTP/email verification remains pending.

## Stage 8: production cutover and email

Production and preview now point at hosted Supabase. Production InsForge URL/anon/project env vars were removed. `SUPABASE_SECRET_KEY` was added from the project's service-role key.

Supabase Auth SMTP is configured with the existing Liquifi Gmail sender. Confirmation and recovery templates show `{{ .Token }}` as a six-digit code; OTP length is 6 and expiry is 10 minutes.

Verified on production:

- Existing-user password login
- Signup creation, generated six-digit OTP verification, session cookie, pending profile creation
- Admin approval then login
- Recovery OTP, password update, and login with the new password
- Storage upload, same-department read, admin read, anonymous denial
- SMTP transport verification and a real test email

## Stage 9: signup notifications and role-page smoke

`create-profile` now inserts approver notification rows through the server-only Supabase admin client and sends push using the same client for cross-user subscription reads. Production smoke checks passed for admin departments/approvals/profile, treasurer home/events/event detail/reports/notifications/profile, and adviser home/approvals/reports/notifications/profile.

Remaining: broader mutation regression for event creation, entries, report generation/approval, archiving, and push delivery.

Production write-flow smoke passed on a disposable QA department: create event with verified budget proof, submit a manual expense, adviser batch approve, generate a PDF report, approve the report, and archive it with a synthetic signed page. Report approval returned `success`, but `polygon_tx_hash` was `null`: the production function logged `POLYGON_RPC_URL / POLYGON_PRIVATE_KEY missing — skipping anchor`. The archive verifier passed and the event became `archived`. QA data and storage objects were removed afterward.

Remaining: push delivery to a real subscribed browser remains manual verification. Polygon anchoring is optional and intentionally dormant while its keys are unset (see Phase 1 report tamper-evidence below).

**Report tamper-evidence (Phase 1):** migration `20261219000000_liquifi_report_integrity.sql` adds `reports.content_hash`, `reports.content_entries`, and `reports.signed_content_hash`. Approval records the local SHA-256 baseline (fs document number + stored PDF bytes + sorted deducted `{id, amount}[]` snapshot); archive blocks on stored-PDF/entry drift and records the signed-page bundle hash; `GET/POST /api/reports/[reportId]/verify` checks stored or uploaded copies; report cards show `ReportIntegrityCheck`. Legacy rows keep null baselines (`not_recorded`). Polygon anchoring remains dormant and `polygon_tx_hash` stays null; no blockchain-secured claims.

## Remaining rollout

1. Verify the password-session preview against actual Supabase Auth. Then port the browser client, `proxy.ts`, guards, and remaining auth routes. Rehearse OTP with synthetic accounts and configured SMTP. Preserve account IDs and bcrypt hashes only if a supported import and login test pass; otherwise plan a password reset while preserving IDs or remapping all foreign keys.
2. Port the remaining grants, policies, and mutations by workflow. Test cross-department denial, pending/deactivated restrictions, locks, report revisions, and concurrent mutations before enabling writes. Do not copy privileged legacy RPCs without reviewing their permissions.
3. Port the four storage buckets and private file proxies. Restore object bytes separately from database rows. Keep the event refresh signal private and free of row data. Verify with synthetic uploads; do not replay Polygon anchoring for historical reports.
4. Import into the dedicated target with client writes closed. Reconcile row counts, references, money totals, report numbering, and recovered file keys. Keep raw dumps and credentials outside Git.
5. Cut over Vercel only after parity checks pass and the source is frozen. Keep the previous deployment and backend configuration for rollback if that backend remains available. After any writes to Supabase, stop and reconcile them before switching back.

For hosted OTP, configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) before testing with school users. The default SMTP service sends only to project team addresses. New Free projects using the default service also cannot customize auth email templates for numeric codes.
