import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";

const require = createRequire(import.meta.url);
const { NextRequest } = require("next/server");
const modules = new Map();
function load(path) {
  if (modules.has(path)) return modules.get(path);
  const loaded = { exports: {} };
  const source = readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const resolve = (id) => id.startsWith("@/") ? load(`${id.slice(2)}.ts`) : require(id);
  new Function("require", "module", "exports", js)(resolve, loaded, loaded.exports);
  modules.set(path, loaded.exports);
  return loaded.exports;
}

const route = load("app/api/auth/supabase-preview/route.ts");
const origin = "http://localhost:3000";
const path = "/api/auth/supabase-preview";
const email = "fixture@example.invalid";
const id = "fd4c9b11-c2f0-4bbb-ba42-b09981900000";
const user = { id, email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };
const expiresAt = Math.floor(Date.now() / 1000) + 3600;
const jwt = `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: id, exp: expiresAt })).toString("base64url")}.test`;
const session = { user, access_token: jwt, refresh_token: "fixture-refresh", expires_at: expiresAt, expires_in: 3600, token_type: "bearer" };
let profile = { role: "treasurer", account_status: "active" };
let authReads = 0;
let logoutCalls = 0;
let refreshCalls = 0;

process.env.NEXT_PUBLIC_SUPABASE_URL = "https://preview.example.invalid";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_fixture";
process.env.NODE_ENV = "development";
delete process.env.LIQUIFI_SUPABASE_AUTH_PREVIEW;
globalThis.fetch = async (input, options) => {
  const request = new Request(input, options);
  const url = new URL(request.url);
  assert.equal(url.hostname, "preview.example.invalid");
  if (url.pathname === "/auth/v1/token") {
    const body = await request.json();
    if (url.searchParams.get("grant_type") === "refresh_token") {
      assert.equal(body.refresh_token, session.refresh_token);
      refreshCalls++;
      return Response.json({ ...session, refresh_token: "fixture-rotated" });
    }
    return body.password === "fixture-password"
      ? Response.json(session)
      : Response.json({ code: "invalid_credentials", msg: "Invalid login credentials" },
        { status: 400, headers: { "x-supabase-api-version": "2024-01-01" } });
  }
  if (url.pathname === "/auth/v1/user") {
    authReads++;
    assert.equal(request.headers.get("authorization"), `Bearer ${jwt}`);
    return Response.json(user);
  }
  if (url.pathname === "/auth/v1/logout") {
    logoutCalls++;
    return new Response(null, { status: 204 });
  }
  assert.equal(url.pathname, "/rest/v1/users");
  assert.equal(url.searchParams.get("id"), `eq.${id}`);
  assert.equal(request.headers.get("authorization"), `Bearer ${jwt}`);
  return Response.json(profile ? [profile] : []);
};

function call(method, { cookie = "", password = "fixture-password", source = origin, base = origin } = {}) {
  return route[method](new NextRequest(base + path, {
    method,
    headers: { origin: source, cookie, "content-type": "application/json" },
    body: method === "POST" ? JSON.stringify({ email, password }) : undefined,
  }));
}

assert.equal((await call("GET")).status, 404);
process.env.LIQUIFI_SUPABASE_AUTH_PREVIEW = "1";
assert.equal((await call("GET", { base: "http://example.test" })).status, 404);
process.env.NODE_ENV = "production";
assert.equal((await call("GET")).status, 404);
process.env.NODE_ENV = "development";
assert.equal((await call("POST", { source: "http://example.test" })).status, 403);
assert.equal((await call("GET", { cookie: "insforge_access_token=legacy" })).status, 401);

for (const state of ["pending_approval", "deactivated", "rejected", null]) {
  profile = state === null ? null : { role: "treasurer", account_status: state };
  const response = await call("POST");
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
}
profile = { role: "treasurer", account_status: "active" };
const login = await call("POST");
assert.deepEqual(await login.json(), { success: true, role: "treasurer" });
assert.match(login.headers.get("cache-control"), /no-store/);
const cookies = login.headers.getSetCookie();
assert.ok(cookies.length > 0);
for (const cookie of cookies) {
  assert.match(cookie, /^liquifi-supabase-preview/);
  assert.match(cookie, /Path=\/api\/auth\/supabase-preview/);
  assert.match(cookie, /HttpOnly/i);
}
const cookie = cookies.map((value) => value.split(";")[0]).join("; ");
assert.equal((await call("GET", { cookie })).status, 200);
assert.ok(authReads > 0);
const expired = Buffer.from(JSON.stringify({ ...session, expires_at: 1 })).toString("base64url");
const refreshed = await call("GET", { cookie: `liquifi-supabase-preview=base64-${expired}` });
assert.equal(refreshed.status, 200);
assert.equal(refreshCalls, 1);
assert.ok(refreshed.headers.getSetCookie().length > 0);
profile.account_status = "deactivated";
assert.equal((await call("GET", { cookie })).status, 403);
const logout = await call("DELETE", { cookie });
assert.equal(logout.status, 200);
assert.match(logout.headers.get("set-cookie"), /Max-Age=0/i);
assert.ok(logoutCalls > 0);

for (const expected of [401, 401, 401, 401, 429, 429]) {
  assert.equal((await call("POST", { password: "bad-password" })).status, expected);
}
console.log("Supabase Auth preview checks passed (real SSR SDK, mocked upstream).");
