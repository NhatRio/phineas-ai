const encoder = new TextEncoder();
const iterations = 100000;
const sessionLifetime = 24 * 60 * 60 * 1000;
const attemptWindow = 15 * 60 * 1000;

function hex(bytes) {
  return Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, "0")).join("");
}

function unhex(value) {
  return Uint8Array.from(value.match(/../g), byte => parseInt(byte, 16));
}

async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256));
}

export async function makePasswordHash(password) {
  if (typeof password !== "string" || password.length < 20 || encoder.encode(password).length > 512) {
    throw new Error("Mật khẩu phải có ít nhất 20 ký tự và tối đa 512 byte.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${iterations}$${hex(salt)}$${await passwordHash(password, salt)}`;
}

function configured(env) {
  return typeof env.ADMIN_USERNAME === "string" && /^[a-zA-Z0-9._-]{1,64}$/.test(env.ADMIN_USERNAME) &&
    typeof env.ADMIN_PASSWORD_HASH === "string" &&
    /^pbkdf2-sha256\$100000\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(env.ADMIN_PASSWORD_HASH);
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers } });
}

function sessionCookie(value, secure, age) {
  return `phineas_session=${value}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? "; Secure" : ""}`;
}

function sessionToken(request) {
  const match = (request.headers.get("cookie") || "").match(/(?:^|;\s*)phineas_session=([a-f0-9]{64})(?:;|$)/);
  return match?.[1] || null;
}

async function sessionKey(token) {
  return `session:${hex(await crypto.subtle.digest("SHA-256", encoder.encode(token)))}`;
}

async function readLogin(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "") || !request.body) throw new Error("Dữ liệu không hợp lệ.");
  const reader = request.body.getReader();
  const parts = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > 2048) {
      await reader.cancel();
      throw new Error("Dữ liệu quá lớn.");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    bytes.set(part, offset);
    offset += part.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
}

export class AuthStore {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
  }

  async fetch(request) {
    if (!configured(this.env)) return json({ error: "Chưa cấu hình tài khoản quản trị." }, 503);
    const url = new URL(request.url);
    const secure = url.protocol === "https:";
    if (url.pathname === "/admin/api/login" && request.method === "POST") {
      if (request.headers.get("origin") !== url.origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
      let input;
      try {
        input = await readLogin(request);
      } catch (error) {
        return json({ error: error.message }, 400);
      }
      if (!input || typeof input.username !== "string" || input.username.length > 64 ||
          typeof input.password !== "string" || encoder.encode(input.password).length > 512) return json({ error: "Thông tin đăng nhập không hợp lệ." }, 400);
      const now = Date.now();
      const allowed = await this.storage.transaction(async txn => {
        const saved = await txn.get("login-attempts");
        const attempts = saved && saved.until > now ? saved : { count: 0, until: now + attemptWindow };
        if (attempts.count >= 5) return false;
        attempts.count++;
        await txn.put("login-attempts", attempts);
        return true;
      });
      if (!allowed) return json({ error: "Đã thử đăng nhập quá nhiều lần. Hãy thử lại sau 15 phút." }, 429);
      const [, , salt, expected] = this.env.ADMIN_PASSWORD_HASH.split("$");
      const actual = await passwordHash(input.password, unhex(salt));
      let difference = 0;
      for (let i = 0; i < expected.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
      if (input.username !== this.env.ADMIN_USERNAME || difference !== 0) return json({ error: "Tên đăng nhập hoặc mật khẩu không đúng." }, 401);
      const token = hex(crypto.getRandomValues(new Uint8Array(32)));
      const key = await sessionKey(token);
      await this.storage.transaction(async txn => {
        const sessions = await txn.list({ prefix: "session:" });
        for (const [oldKey, session] of sessions) {
          if (session.expires <= now) await txn.delete(oldKey);
        }
        await txn.put(key, { username: this.env.ADMIN_USERNAME, credential: this.env.ADMIN_PASSWORD_HASH, expires: now + sessionLifetime });
      });
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie(token, secure, sessionLifetime / 1000) });
    }
    if (url.pathname === "/admin/api/logout" && request.method === "POST") {
      if (request.headers.get("origin") !== url.origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
      const token = sessionToken(request);
      if (token) await this.storage.delete(await sessionKey(token));
      return json({ ok: true }, 200, { "Set-Cookie": sessionCookie("", secure, 0) });
    }
    if (url.pathname === "/admin/api/auth-check" && request.method === "GET") {
      const token = sessionToken(request);
      if (!token) return json({ error: "Cần đăng nhập." }, 401);
      const key = await sessionKey(token);
      const session = await this.storage.get(key);
      if (!session || session.expires <= Date.now() || session.username !== this.env.ADMIN_USERNAME || session.credential !== this.env.ADMIN_PASSWORD_HASH) {
        if (session) await this.storage.delete(key);
        return json({ error: "Phiên đăng nhập đã hết hạn." }, 401);
      }
      return json({ username: session.username });
    }
    return json({ error: "Không tìm thấy trang." }, 404);
  }
}
