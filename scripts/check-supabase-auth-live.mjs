import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";

const backend = "http://127.0.0.1:55481";
const origin = "http://127.0.0.1:3187";
const secret = process.env.LIQUIFI_REHEARSAL_SECRET_KEY;
assert.ok(secret, "Set the disposable local Supabase secret key.");
const db = createClient(backend, secret, { auth: { persistSession: false, autoRefreshToken: false } });
const email = `liquifi-${randomUUID()}@example.com`;
const password = randomUUID();

async function call(method, cookie = "") {
  return fetch(`${origin}/api/auth/supabase-preview`, {
    method,
    headers: { origin, cookie, "content-type": "application/json" },
    body: method === "POST" ? JSON.stringify({ email, password }) : undefined,
  });
}

const { data, error } = await db.auth.admin.createUser({ email, password, email_confirm: true });
assert.ok(!error && data.user, `Synthetic Auth creation failed (${error?.code ?? "no user"}).`);
const id = data.user.id;
try {
  const absent = await call("POST");
  assert.equal(absent.status, 403);
  assert.equal(absent.headers.getSetCookie().length, 0);
  const profile = await db.from("users").insert({
    id, email, first_name: "Synthetic", last_name: "Fixture", role: "admin", account_status: "pending_approval",
  });
  assert.ok(!profile.error, `Synthetic profile creation failed (${profile.error?.code}).`);
  const pending = await call("POST");
  assert.equal(pending.status, 403);
  assert.equal(pending.headers.getSetCookie().length, 0);
  assert.equal((await db.from("users").update({ account_status: "active" }).eq("id", id)).error, null);

  const login = await call("POST");
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { success: true, role: "admin" });
  const cookie = login.headers.getSetCookie().map((entry) => entry.split(";")[0]).join("; ");
  assert.match(cookie, /^liquifi-supabase-preview/);
  assert.equal((await call("GET", cookie)).status, 200);
  assert.equal((await db.from("users").update({ account_status: "deactivated" }).eq("id", id)).error, null);
  assert.equal((await call("GET", cookie)).status, 403);
  assert.equal((await call("DELETE", cookie)).status, 200);
  assert.equal((await call("GET")).status, 401);
} finally {
  const removed = await db.from("users").delete().eq("id", id);
  const deleted = await db.auth.admin.deleteUser(id);
  assert.ok(!removed.error && !deleted.error, "Synthetic fixture cleanup failed.");
}

console.log("Live local Supabase Auth and Next.js HTTP preview checks passed.");
