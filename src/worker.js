import { AuthStore } from "./auth.js";
import { darkLogoImagePath, faviconImagePath, heroImagePath, imagePathPattern, logoImagePath, prepareArticle, readArticles, readCourseDescriptions, readHomepageSelection, readVisibility, updateCourseDescription, updateHomepageSelection, updateSeriesLessonTopic, updateVisibility, validateLessonSeriesTopic, writeArticles } from "./articles.js";

export { AuthStore };
const jsonHeaders = { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" };

function json(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: jsonHeaders });
}

async function draftScopeFor(identity) {
  if (typeof identity.sub !== "string" || !identity.sub) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(identity.sub));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, "0")).join("");
}

function githubConfig(env) {
  if (!env.GITHUB_TOKEN || !env.GITHUB_REPOSITORY || !env.GITHUB_BRANCH) throw new Error("Chưa cấu hình GitHub.");
  const parts = env.GITHUB_REPOSITORY.split("/");
  if (parts.length !== 2 || parts.some(part => !/^[a-zA-Z0-9_.-]+$/.test(part))) throw new Error("GITHUB_REPOSITORY không hợp lệ.");
  return `https://api.github.com/repos/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}/contents/index.html`;
}

async function githubRequest(url, env, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      "Accept": "application/vnd.github+json",
      "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
      "User-Agent": "hoc-voi-phineas-admin",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(options.body ? { "Content-Type": "application/json" } : {})
    }
  });
  if (!response.ok) {
    if (response.status === 409 || response.status === 422) {
      const error = new Error("Không thể cập nhật GitHub. Tệp đã thay đổi hoặc nhánh không cho phép ghi; hãy tải lại và kiểm tra quyền.");
      error.status = 409;
      throw error;
    }
    console.error("GitHub API trả về:", response.status);
    throw new Error("Không thể truy cập GitHub. Hãy kiểm tra cấu hình, quyền và trạng thái kho.");
  }
  return response.json();
}

async function loadFile(env) {
  const url = new URL(githubConfig(env));
  url.searchParams.set("ref", env.GITHUB_BRANCH);
  const file = await githubRequest(url, env);
  if (file.type !== "file" || file.encoding !== "base64" || typeof file.content !== "string" || !/^[a-f0-9]{40}$/i.test(file.sha)) {
    throw new Error("GitHub không trả về tệp index.html hợp lệ.");
  }
  const html = new TextDecoder("utf-8", { fatal: true }).decode(Uint8Array.from(atob(file.content.replace(/\s/g, "")), char => char.charCodeAt(0)));
  return { html, sha: file.sha };
}

async function readJson(request, limit = 100000) {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new Error("Yêu cầu phải dùng JSON.");
  if (!request.body) throw new Error("Thiếu dữ liệu.");
  const reader = request.body.getReader();
  const parts = [];
  let length = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.length;
    if (length > limit) {
      await reader.cancel();
      throw new Error("Dữ liệu gửi lên quá lớn.");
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

function validDraft(input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id || "") ||
      !Number.isSafeInteger(input.version) || input.version < 0 ||
      !/^[a-f0-9]{40}$/i.test(input.baseSha || "") ||
      !(input.originalId === null || (typeof input.originalId === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.originalId) && input.originalId.length <= 80)) ||
      typeof input.idEdited !== "boolean" || !input.article || typeof input.article !== "object" || Array.isArray(input.article)) return false;
  const limits = { id: 80, title: 180, category: 50, excerpt: 500, minutes: 10, body: 50000, image: 200, imageAlt: 500 };
  return Object.entries(limits).every(([name, limit]) => typeof input.article[name] === "string" && input.article[name].length <= limit) &&
    ["kind", "series", "lessonTopic", "lessonOrder"].every(name => input.article[name] === undefined || (typeof input.article[name] === "string" && input.article[name].length <= ({ kind: 10, series: 80, lessonTopic: 20, lessonOrder: 10 })[name])) &&
    typeof input.imageChoice === "string" && input.imageChoice.length <= 200 &&
    typeof input.imageDescription === "string" && input.imageDescription.length <= 500 &&
    typeof input.pendingCategory === "string" && input.pendingCategory.length <= 50;
}

export class DraftStore {
  constructor(state) {
    this.storage = state.storage;
  }

  async fetch(request) {
    if (request.method === "GET") {
      const drafts = await this.storage.list({ prefix: "draft:" });
      return json({ drafts: [...drafts.values()] });
    }
    if (request.method !== "PUT" && request.method !== "DELETE") return json({ error: "Phương thức không được hỗ trợ." }, 405);
    let input;
    try {
      input = await readJson(request, 250000);
    } catch (error) {
      return json({ error: `Dữ liệu bản nháp không hợp lệ: ${error.message}` }, 400);
    }
    if (!input || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.id || "") ||
        !Number.isSafeInteger(input.version) || input.version < 0 || (request.method === "PUT" && !validDraft(input))) {
      return json({ error: "Dữ liệu bản nháp không hợp lệ." }, 400);
    }
    return this.storage.transaction(async txn => {
      const key = `draft:${input.id}`;
      const current = await txn.get(key);
      if ((current?.version || 0) !== input.version) return json({ error: "Bản nháp đã thay đổi trên thiết bị khác. Hãy giữ bản sao trên máy và kiểm tra lại." }, 409);
      if (request.method === "DELETE") {
        if (current) await txn.delete(key);
        return json({ deleted: Boolean(current) });
      }
      if (!current && (await txn.list({ prefix: "draft:", limit: 100 })).size >= 100) return json({ error: "Đã đạt giới hạn 100 bản nháp. Hãy xóa bớt bản nháp cũ." }, 400);
      const draft = { id: input.id, version: input.version + 1, baseSha: input.baseSha, originalId: input.originalId, idEdited: input.idEdited, article: input.article, imageChoice: input.imageChoice, imageDescription: input.imageDescription, pendingCategory: input.pendingCategory, updatedAt: new Date().toISOString() };
      await txn.put(key, draft);
      return json({ draft });
    });
  }
}

async function saveArticle(request, env) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
  let input;
  try {
    input = await readJson(request);
  } catch (error) {
    return json({ error: `Dữ liệu không hợp lệ: ${error.message}` }, 400);
  }
  if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "") || (input.originalId !== null && typeof input.originalId !== "string")) {
    return json({ error: "Thiếu phiên bản tệp hoặc mã bài viết." }, 400);
  }
  const file = await loadFile(env);
  if (file.sha !== input.sha) return json({ error: "Tệp đã thay đổi trên GitHub. Hãy tải lại trước khi lưu để tránh ghi đè." }, 409);
  const articles = readArticles(file.html);
  const index = input.originalId === null ? -1 : articles.findIndex(article => article.id === input.originalId);
  if (input.originalId !== null && index < 0) return json({ error: "Không tìm thấy bài viết cần sửa." }, 404);
  let prepared;
  try {
    prepared = prepareArticle(input.article, index < 0 ? null : articles[index]);
    validateLessonSeriesTopic(prepared.article, articles, index);
  } catch (error) {
    return json({ error: error.message }, 400);
  }
  if (articles.some((article, i) => article.id === prepared.article.id && i !== index)) return json({ error: "Đường dẫn này đã được sử dụng." }, 409);
  if (index < 0) {
    prepared.article.publishedAt = new Date().toISOString();
    articles.unshift(prepared.article);
  }
  else articles[index] = prepared.article;
  let updated = writeArticles(file.html, articles);
  if (index >= 0 && prepared.article.kind === "lesson") {
    updated = updateHomepageSelection(updated, readHomepageSelection(updated).filter(id => id !== prepared.article.id));
  }
  const sha = await saveGithubHtml(env, file, updated, index < 0 ? "Thêm bài viết" : "Cập nhật bài viết");
  return json({ sha, sanitized: prepared.sanitized });
}

async function saveGithubHtml(env, file, updated, message) {
  const bytes = new TextEncoder().encode(updated);
  if (bytes.length > 950000) {
    const error = new Error("Tệp HTML quá lớn để cập nhật qua GitHub.");
    error.status = 400;
    throw error;
  }
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  const result = await githubRequest(githubConfig(env), env, {
    method: "PUT",
    body: JSON.stringify({ message, content: btoa(binary), sha: file.sha, branch: env.GITHUB_BRANCH })
  });
  return result.content.sha;
}

async function saveVisibility(request, env) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
  let input;
  try {
    input = await readJson(request);
  } catch (error) {
    return json({ error: `Dữ liệu không hợp lệ: ${error.message}` }, 400);
  }
  if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json({ error: "Thiếu phiên bản tệp." }, 400);
  const file = await loadFile(env);
  if (file.sha !== input.sha) return json({ error: "Tệp đã thay đổi trên GitHub. Hãy tải lại trước khi lưu để tránh ghi đè." }, 409);
  let updated;
  try {
    updated = updateVisibility(file.html, input);
  } catch (error) {
    return json({ error: error.message }, 400);
  }
  const sha = updated === file.html ? file.sha : await saveGithubHtml(env, file, updated, "Cập nhật trạng thái hiển thị");
  return json({ sha, visibility: readVisibility(updated) });
}

async function saveHomepageSelection(request, env) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
  let input;
  try {
    input = await readJson(request);
  } catch (error) {
    return json({ error: `Dữ liệu không hợp lệ: ${error.message}` }, 400);
  }
  if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json({ error: "Thiếu phiên bản tệp." }, 400);
  const file = await loadFile(env);
  if (file.sha !== input.sha) return json({ error: "Tệp đã thay đổi trên GitHub. Hãy tải lại trước khi lưu để tránh ghi đè." }, 409);
  let updated;
  try {
    updated = updateHomepageSelection(file.html, input.selected);
  } catch (error) {
    return json({ error: error.message }, 400);
  }
  const sha = updated === file.html ? file.sha : await saveGithubHtml(env, file, updated, "Cập nhật bài viết trang chủ");
  return json({ sha, homepageSelection: readHomepageSelection(updated) });
}

async function saveSeriesTopic(request, env) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
  let input;
  try {
    input = await readJson(request);
  } catch (error) {
    return json({ error: `Dữ liệu không hợp lệ: ${error.message}` }, 400);
  }
  if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json({ error: "Thiếu phiên bản tệp." }, 400);
  const file = await loadFile(env);
  if (file.sha !== input.sha) return json({ error: "Tệp đã thay đổi trên GitHub. Hãy tải lại trước khi lưu để tránh ghi đè." }, 409);
  let updated;
  try {
    updated = updateSeriesLessonTopic(file.html, input.series, input.lessonTopic);
  } catch (error) {
    return json({ error: error.message }, 400);
  }
  const sha = updated === file.html ? file.sha : await saveGithubHtml(env, file, updated, "Cập nhật chủ đề series");
  return json({ sha });
}

async function saveCourseDescription(request, env) {
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
  let input;
  try {
    input = await readJson(request);
  } catch (error) {
    return json({ error: `Dữ liệu không hợp lệ: ${error.message}` }, 400);
  }
  if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json({ error: "Thiếu phiên bản tệp." }, 400);
  const file = await loadFile(env);
  if (file.sha !== input.sha) return json({ error: "Tệp đã thay đổi trên GitHub. Hãy tải lại trước khi lưu để tránh ghi đè." }, 409);
  let updated;
  try {
    updated = updateCourseDescription(file.html, input.series, input.description);
  } catch (error) {
    return json({ error: error.message }, 400);
  }
  const sha = updated === file.html ? file.sha : await saveGithubHtml(env, file, updated, "Cập nhật giới thiệu khóa học");
  return json({ sha, courseDescriptions: readCourseDescriptions(updated) });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if ((["/", "/index.html", `/${heroImagePath}`, `/${logoImagePath}`, `/${darkLogoImagePath}`, `/${faviconImagePath}`].includes(url.pathname) || imagePathPattern.test(url.pathname.slice(1))) && (request.method === "GET" || request.method === "HEAD")) {
      return env.ASSETS.fetch(request);
    }
    if (url.pathname === "/admin" && request.method === "GET") return Response.redirect(new URL("/admin/", url), 302);
    if (!url.pathname.startsWith("/admin/")) return new Response("Không tìm thấy trang.", { status: 404 });
    try {
      if (!env.AUTH) return json({ error: "Chưa cấu hình đăng nhập quản trị." }, 503);
      const auth = env.AUTH.get(env.AUTH.idFromName("admin"));
      if (["/admin/api/login", "/admin/api/logout"].includes(url.pathname)) return await auth.fetch(request);
      const loginAssets = ["/admin/login", "/admin/login.html", "/admin/login.js", "/admin/style.css"];
      const isLoginAsset = request.method === "GET" && loginAssets.includes(url.pathname);
      const checkUrl = new URL("/admin/api/auth-check", url);
      const check = isLoginAsset ? null : await auth.fetch(new Request(checkUrl, { headers: { Cookie: request.headers.get("cookie") || "" } }));
      if (check && !check.ok) {
        if (check.status !== 401) return check;
        if (url.pathname.startsWith("/admin/api/")) return json({ error: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại ở tab mới." }, 401);
        return Response.redirect(new URL("/admin/login", url), 302);
      }
      const identity = check ? { sub: `user:${(await check.json()).username}` } : null;
      if (url.pathname === "/admin/api/session") {
        if (request.method !== "GET") return json({ error: "Phương thức không được hỗ trợ." }, 405);
        return json({ storage: "cloud", draftScope: await draftScopeFor(identity) });
      }
      if (url.pathname === "/admin/api/drafts") {
        if (!["GET", "PUT", "DELETE"].includes(request.method)) return json({ error: "Phương thức không được hỗ trợ." }, 405);
        if (request.method !== "GET" && request.headers.get("origin") !== url.origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
        if (!env.DRAFTS) return json({ error: "Chưa cấu hình lưu bản nháp Cloudflare." }, 503);
        const stub = env.DRAFTS.get(env.DRAFTS.idFromName(identity.sub));
        return await stub.fetch(request);
      }
      if (url.pathname === "/admin/api/preview") {
        if (request.method !== "POST") return json({ error: "Phương thức không được hỗ trợ." }, 405);
        if (request.headers.get("origin") !== url.origin) return json({ error: "Nguồn yêu cầu không hợp lệ." }, 403);
        try {
          const input = await readJson(request);
          return json(prepareArticle(input.article));
        } catch (error) {
          return json({ error: `Không thể xem trước: ${error.message}` }, 400);
        }
      }
      if (url.pathname === "/admin/api/articles") {
        if (request.method === "GET") {
          const file = await loadFile(env);
          return json({ sha: file.sha, articles: readArticles(file.html), visibility: readVisibility(file.html), homepageSelection: readHomepageSelection(file.html), courseDescriptions: readCourseDescriptions(file.html), draftScope: await draftScopeFor(identity) });
        }
        if (request.method === "POST") return await saveArticle(request, env);
        return json({ error: "Phương thức không được hỗ trợ." }, 405);
      }
      if (url.pathname === "/admin/api/visibility") {
        if (request.method === "POST") return await saveVisibility(request, env);
        return json({ error: "Phương thức không được hỗ trợ." }, 405);
      }
      if (url.pathname === "/admin/api/homepage") {
        if (request.method === "POST") return await saveHomepageSelection(request, env);
        return json({ error: "Phương thức không được hỗ trợ." }, 405);
      }
      if (url.pathname === "/admin/api/series-topic") {
        if (request.method === "POST") return await saveSeriesTopic(request, env);
        return json({ error: "Phương thức không được hỗ trợ." }, 405);
      }
      if (url.pathname === "/admin/api/course-description") {
        if (request.method === "POST") return await saveCourseDescription(request, env);
        return json({ error: "Phương thức không được hỗ trợ." }, 405);
      }
      if (request.method !== "GET" || !["/admin/", "/admin/index.html", "/admin/app.js", ...loginAssets].includes(url.pathname)) {
        return new Response("Không tìm thấy trang.", { status: 404 });
      }
      const asset = await env.ASSETS.fetch(new Request(url, request));
      const headers = new Headers(asset.headers);
      headers.set("Cache-Control", "no-store");
      headers.set("X-Content-Type-Options", "nosniff");
      headers.set("X-Frame-Options", "DENY");
      headers.set("Referrer-Policy", "no-referrer");
      headers.set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
      return new Response(asset.body, { status: asset.status, headers });
    } catch (error) {
      console.error("Lỗi trang quản trị:", error.message);
      return json({ error: error.status ? error.message : "Không thể hoàn tất yêu cầu. Kiểm tra cấu hình và nhật ký Worker." }, error.status || 500);
    }
  }
};
