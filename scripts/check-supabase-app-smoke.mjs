import assert from "node:assert/strict";

const base = process.env.LIQUIFI_SMOKE_BASE_URL ?? "http://127.0.0.1:3000";
const email = process.env.LIQUIFI_SMOKE_EMAIL;
const password = process.env.LIQUIFI_SMOKE_PASSWORD;
assert.ok(email && password, "Set LIQUIFI_SMOKE_EMAIL and LIQUIFI_SMOKE_PASSWORD.");

function cookies(response) {
  return response.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
}

async function login() {
  const response = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
    redirect: "manual",
  });
  assert.equal(response.status, 200, "login");
  const body = await response.json();
  assert.equal(body.success, true);
  return { cookie: cookies(response), redirectTo: body.redirectTo };
}

const session = await login();
assert.ok(session.redirectTo.startsWith("/"), "role redirect");
const page = await fetch(base + session.redirectTo, {
  headers: { cookie: session.cookie },
  redirect: "manual",
});
assert.equal(page.status, 200, "role home");
assert.match(await page.text(), /<main/i, "server-rendered role home");

const loginPage = await fetch(`${base}/login`, {
  headers: { cookie: session.cookie },
  redirect: "manual",
});
assert.equal(loginPage.status, 307, "authenticated auth route redirects");
assert.equal(new URL(loginPage.headers.get("location"), base).pathname, session.redirectTo);

const logout = await fetch(`${base}/api/auth/logout`, {
  method: "POST",
  headers: { cookie: session.cookie },
});
assert.equal(logout.status, 200);

const afterLogout = await fetch(`${base}${session.redirectTo}`, {
  headers: { cookie: cookies(logout) },
  redirect: "manual",
});
assert.equal(afterLogout.status, 307, "protected route redirects after logout");
assert.match(afterLogout.headers.get("location"), /\/login\?redirect=/);

console.log("Supabase app login, role redirect, read page, and logout checks passed.");
