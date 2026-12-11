import test from "node:test";
import assert from "node:assert/strict";
import { createLocalAdminServer } from "../scripts/local-admin.mjs";
import { makePasswordHash } from "../src/auth.js";

test("đăng nhập quản trị bảo vệ API, giới hạn thử và hủy phiên", async () => {
  const password = "test-only-password-at-least-20-characters";
  const authConfig = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD_HASH: await makePasswordHash(password) };
  await assert.rejects(makePasswordHash("quá ngắn"), /20 ký tự/);
  const server = createLocalAdminServer({ authConfig });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const login = (value, origin = base) => fetch(`${base}/admin/api/login`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password: value })
  });
  try {
    assert.equal((await fetch(`${base}/admin/api/articles`)).status, 401);
    assert.equal((await fetch(`${base}/admin/`, { redirect: "manual" })).headers.get("location"), "/admin/login.html");
    assert.equal((await login(password, "https://other.example")).status, 403);
    for (let i = 0; i < 4; i++) assert.equal((await login("mật khẩu sai")).status, 401);
    const success = await login(password);
    assert.equal(success.status, 200);
    const setCookie = success.headers.get("set-cookie");
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Strict/);
    const cookie = setCookie.split(";")[0];
    assert.equal((await fetch(`${base}/admin/api/articles`, { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await login(password)).status, 429);
    assert.equal((await fetch(`${base}/admin/api/logout`, { method: "POST", headers: { Cookie: cookie, Origin: "https://other.example" } })).status, 403);
    assert.equal((await fetch(`${base}/admin/api/articles`, { headers: { Cookie: cookie } })).status, 200);
    assert.equal((await fetch(`${base}/admin/api/logout`, { method: "POST", headers: { Cookie: cookie, Origin: base } })).status, 200);
    assert.equal((await fetch(`${base}/admin/api/articles`, { headers: { Cookie: cookie } })).status, 401);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

test("không cấu hình tài khoản thì không cho truy cập quản trị", async () => {
  const server = createLocalAdminServer({ authConfig: {} });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/admin/api/articles`)).status, 503);
    assert.equal((await fetch(`${base}/admin/login.html`)).status, 200);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
