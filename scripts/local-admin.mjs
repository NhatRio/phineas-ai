import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import { readFile, readdir, rename, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { darkLogoImagePath, faviconImagePath, heroImagePath, imagePathPattern, logoImagePath, prepareArticle, readArticles, readCourseDescriptions, readHomepageSelection, readVisibility, updateCourseDescription, updateHomepageSelection, updateSeriesLessonTopic, updateVisibility, validateLessonSeriesTopic, writeArticles } from "../src/articles.js";
import { AuthStore } from "../src/auth.js";

const root = fileURLToPath(new URL("..", import.meta.url));
const defaultHtmlPath = join(root, "index.html");
const assets = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/index.html": ["index.html", "text/html; charset=utf-8"],
  [`/${heroImagePath}`]: [heroImagePath, "image/svg+xml; charset=utf-8"],
  [`/${logoImagePath}`]: [logoImagePath, "image/svg+xml; charset=utf-8"],
  [`/${darkLogoImagePath}`]: [darkLogoImagePath, "image/svg+xml; charset=utf-8"],
  [`/${faviconImagePath}`]: [faviconImagePath, "image/svg+xml; charset=utf-8"],
  "/admin/": ["admin/index.html", "text/html; charset=utf-8"],
  "/admin/index.html": ["admin/index.html", "text/html; charset=utf-8"],
  "/admin/app.js": ["admin/app.js", "text/javascript; charset=utf-8"],
  "/admin/login.html": ["admin/login.html", "text/html; charset=utf-8"],
  "/admin/login.js": ["admin/login.js", "text/javascript; charset=utf-8"],
  "/admin/style.css": ["admin/style.css", "text/css; charset=utf-8"]
};

function digest(html) {
  return createHash("sha1").update(html).digest("hex");
}

function json(response, status, data) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
  response.end(JSON.stringify(data));
}

async function readBytes(request, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of request) {
    length += chunk.length;
    if (length <= limit) chunks.push(chunk);
  }
  if (length > limit) throw new Error("Dữ liệu gửi lên quá lớn.");
  return Buffer.concat(chunks);
}

async function readJson(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers["content-type"] || "")) throw new Error("Yêu cầu phải dùng JSON.");
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(await readBytes(request, 100000)));
}

function imageType(bytes) {
  if (bytes.length >= 24 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "png";
  if (bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "jpg";
  if (bytes.length >= 13 && ["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "gif";
  if (bytes.length >= 16 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

export function createLocalAdminServer({ htmlPath = defaultHtmlPath, imagesPath = join(root, "images"), authConfig = process.env } = {}) {
  let pendingSave = Promise.resolve();
  async function writeHtml(updated) {
    const tempPath = join(dirname(htmlPath), `.phineas-${randomUUID()}.tmp`);
    try {
      await writeFile(tempPath, updated, { encoding: "utf8", flag: "wx" });
      await rename(tempPath, htmlPath);
    } catch (error) {
      await unlink(tempPath).catch(cleanupError => {
        if (cleanupError.code !== "ENOENT") console.error("Không thể xóa tệp tạm:", cleanupError.message);
      });
      throw error;
    }
  }
  const values = new Map();
  let pendingTransaction = Promise.resolve();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
    delete: async key => values.delete(key),
    list: async ({ prefix }) => new Map([...values].filter(([key]) => key.startsWith(prefix))),
    transaction: callback => {
      const result = pendingTransaction.then(() => callback(storage));
      pendingTransaction = result.then(() => undefined, () => undefined);
      return result;
    }
  };
  const auth = new AuthStore({ storage }, authConfig);
  const server = createServer(async (request, response) => {
    const address = server.address();
    const host = address && `127.0.0.1:${address.port}`;
    if (!host || request.headers.host !== host || (request.headers.origin && request.headers.origin !== `http://${host}`)) {
      return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
    }

    const url = new URL(request.url, `http://${host}`);
    const pathname = url.pathname;
    try {
      if (pathname.startsWith("/admin/")) {
        const headers = new Headers(request.headers);
        if (["/admin/api/login", "/admin/api/logout"].includes(pathname)) {
          const options = { method: request.method, headers };
          if (!["GET", "HEAD"].includes(request.method)) {
            options.body = Readable.toWeb(request);
            options.duplex = "half";
          }
          const result = await auth.fetch(new Request(url, options));
          response.writeHead(result.status, Object.fromEntries(result.headers));
          response.end(Buffer.from(await result.arrayBuffer()));
          return;
        }
        const publicAsset = request.method === "GET" && ["/admin/login.html", "/admin/login.js", "/admin/style.css"].includes(pathname);
        if (!publicAsset) {
          const check = await auth.fetch(new Request(new URL("/admin/api/auth-check", url), { headers }));
          if (!check.ok) {
            if (check.status !== 401) return json(response, check.status, await check.json());
            if (pathname.startsWith("/admin/api/")) return json(response, 401, { error: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại ở tab mới." });
            response.writeHead(302, { Location: "/admin/login.html", "Cache-Control": "no-store" });
            return response.end();
          }
        }
      }
      if (pathname === "/admin/api/session") {
        if (request.method !== "GET") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        return json(response, 200, { storage: "local", draftScope: "local" });
      }
      if (pathname === "/admin/api/preview") {
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        try {
          const input = await readJson(request);
          return json(response, 200, prepareArticle(input.article));
        } catch (error) {
          return json(response, 400, { error: `Không thể xem trước: ${error.message}` });
        }
      }
      if (pathname === "/admin/api/images") {
        if (request.method === "GET") {
          const entries = await readdir(imagesPath, { withFileTypes: true });
          const images = entries.filter(entry => entry.isFile() && imagePathPattern.test(`images/${entry.name}`))
            .map(entry => `images/${entry.name}`).sort();
          return json(response, 200, { images });
        }
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        if (request.headers["content-type"] !== "application/octet-stream") return json(response, 400, { error: "Định dạng yêu cầu không hợp lệ." });
        let bytes;
        try {
          bytes = await readBytes(request, 5 * 1024 * 1024);
        } catch (error) {
          return json(response, 400, { error: error.message });
        }
        const type = imageType(bytes);
        if (!type) return json(response, 400, { error: "Chỉ hỗ trợ ảnh PNG, JPG/JPEG, GIF hoặc WebP hợp lệ." });
        const name = (url.searchParams.get("name") || "anh").replace(/\.[^.]*$/, "").normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "").slice(0, 60).replace(/-+$/g, "") || "anh";
        const filename = `${name}-${randomUUID().slice(0, 8)}.${type}`;
        await writeFile(join(imagesPath, filename), bytes, { flag: "wx" });
        return json(response, 201, { image: `images/${filename}` });
      }
      if (pathname === "/admin/api/articles") {
        if (request.method === "GET") {
          const html = await readFile(htmlPath, "utf8");
          return json(response, 200, { sha: digest(html), articles: readArticles(html), visibility: readVisibility(html), homepageSelection: readHomepageSelection(html), courseDescriptions: readCourseDescriptions(html), storage: "local" });
        }
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return json(response, 400, { error: `Dữ liệu không hợp lệ: ${error.message}` });
        }
        if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "") || (input.originalId !== null && typeof input.originalId !== "string")) {
          return json(response, 400, { error: "Thiếu phiên bản tệp hoặc mã bài viết." });
        }
        const save = async () => {
          const html = await readFile(htmlPath, "utf8");
          if (digest(html) !== input.sha) return json(response, 409, { error: "Tệp trên máy đã thay đổi. Hãy tải lại trước khi lưu để tránh ghi đè." });
          const articles = readArticles(html);
          const index = input.originalId === null ? -1 : articles.findIndex(article => article.id === input.originalId);
          if (input.originalId !== null && index < 0) return json(response, 404, { error: "Không tìm thấy bài viết cần sửa." });
          let prepared;
          try {
            prepared = prepareArticle(input.article, index < 0 ? null : articles[index]);
            validateLessonSeriesTopic(prepared.article, articles, index);
          } catch (error) {
            return json(response, 400, { error: error.message });
          }
          if (articles.some((article, i) => article.id === prepared.article.id && i !== index)) return json(response, 409, { error: "Đường dẫn này đã được sử dụng." });
          if (index < 0) {
            prepared.article.publishedAt = new Date().toISOString();
            articles.unshift(prepared.article);
          }
          else articles[index] = prepared.article;
          let updated = writeArticles(html, articles);
          if (index >= 0 && prepared.article.kind === "lesson") {
            updated = updateHomepageSelection(updated, readHomepageSelection(updated).filter(id => id !== prepared.article.id));
          }
          await writeHtml(updated);
          return json(response, 200, { sha: digest(updated), sanitized: prepared.sanitized });
        };
        const result = pendingSave.then(save);
        pendingSave = result.catch(() => {});
        await result;
        return;
      }
      if (pathname === "/admin/api/visibility") {
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return json(response, 400, { error: `Dữ liệu không hợp lệ: ${error.message}` });
        }
        if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json(response, 400, { error: "Thiếu phiên bản tệp." });
        const save = async () => {
          const html = await readFile(htmlPath, "utf8");
          if (digest(html) !== input.sha) return json(response, 409, { error: "Tệp trên máy đã thay đổi. Hãy tải lại trước khi lưu để tránh ghi đè." });
          let updated;
          try {
            updated = updateVisibility(html, input);
          } catch (error) {
            return json(response, 400, { error: error.message });
          }
          if (updated !== html) await writeHtml(updated);
          return json(response, 200, { sha: digest(updated), visibility: readVisibility(updated) });
        };
        const result = pendingSave.then(save);
        pendingSave = result.catch(() => {});
        await result;
        return;
      }
      if (pathname === "/admin/api/series-topic") {
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return json(response, 400, { error: `Dữ liệu không hợp lệ: ${error.message}` });
        }
        if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json(response, 400, { error: "Thiếu phiên bản tệp." });
        const save = async () => {
          const html = await readFile(htmlPath, "utf8");
          if (digest(html) !== input.sha) return json(response, 409, { error: "Tệp trên máy đã thay đổi. Hãy tải lại trước khi lưu để tránh ghi đè." });
          let updated;
          try {
            updated = updateSeriesLessonTopic(html, input.series, input.lessonTopic);
          } catch (error) {
            return json(response, 400, { error: error.message });
          }
          if (updated !== html) await writeHtml(updated);
          return json(response, 200, { sha: digest(updated) });
        };
        const result = pendingSave.then(save);
        pendingSave = result.catch(() => {});
        await result;
        return;
      }
      if (pathname === "/admin/api/course-description") {
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return json(response, 400, { error: `Dữ liệu không hợp lệ: ${error.message}` });
        }
        if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json(response, 400, { error: "Thiếu phiên bản tệp." });
        const save = async () => {
          const html = await readFile(htmlPath, "utf8");
          if (digest(html) !== input.sha) return json(response, 409, { error: "Tệp trên máy đã thay đổi. Hãy tải lại trước khi lưu để tránh ghi đè." });
          let updated;
          try {
            updated = updateCourseDescription(html, input.series, input.description);
          } catch (error) {
            return json(response, 400, { error: error.message });
          }
          if (updated !== html) await writeHtml(updated);
          return json(response, 200, { sha: digest(updated), courseDescriptions: readCourseDescriptions(updated) });
        };
        const result = pendingSave.then(save);
        pendingSave = result.catch(() => {});
        await result;
        return;
      }
      if (pathname === "/admin/api/homepage") {
        if (request.method !== "POST") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
        if (request.headers.origin !== `http://${host}`) return json(response, 403, { error: "Nguồn yêu cầu không hợp lệ." });
        let input;
        try {
          input = await readJson(request);
        } catch (error) {
          return json(response, 400, { error: `Dữ liệu không hợp lệ: ${error.message}` });
        }
        if (!input || typeof input !== "object" || !/^[a-f0-9]{40}$/i.test(input.sha || "")) return json(response, 400, { error: "Thiếu phiên bản tệp." });
        const save = async () => {
          const html = await readFile(htmlPath, "utf8");
          if (digest(html) !== input.sha) return json(response, 409, { error: "Tệp trên máy đã thay đổi. Hãy tải lại trước khi lưu để tránh ghi đè." });
          let updated;
          try {
            updated = updateHomepageSelection(html, input.selected);
          } catch (error) {
            return json(response, 400, { error: error.message });
          }
          if (updated !== html) await writeHtml(updated);
          return json(response, 200, { sha: digest(updated), homepageSelection: readHomepageSelection(updated) });
        };
        const result = pendingSave.then(save);
        pendingSave = result.catch(() => {});
        await result;
        return;
      }

      if (request.method !== "GET" && request.method !== "HEAD") return json(response, 405, { error: "Phương thức không được hỗ trợ." });
      if (pathname === "/admin") {
        response.writeHead(302, { Location: "/admin/" });
        return response.end();
      }
      if (imagePathPattern.test(pathname.slice(1))) {
        const name = pathname.slice("/images/".length);
        const ext = name.split(".").pop().toLowerCase();
        const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp" }[ext];
        let data;
        try {
          data = await readFile(join(imagesPath, name));
        } catch (error) {
          if (error.code === "ENOENT") return json(response, 404, { error: "Không tìm thấy ảnh." });
          throw error;
        }
        response.writeHead(200, { "Content-Type": mime, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" });
        return response.end(request.method === "HEAD" ? undefined : data);
      }
      const asset = Object.hasOwn(assets, pathname) ? assets[pathname] : null;
      if (!asset) return json(response, 404, { error: "Không tìm thấy trang." });
      const data = await readFile(pathname === "/" || pathname === "/index.html" ? htmlPath : join(root, asset[0]));
      response.writeHead(200, {
        "Content-Type": asset[1],
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer"
      });
      response.end(request.method === "HEAD" ? undefined : data);
    } catch (error) {
      console.error("Lỗi máy chủ local:", error);
      if (!response.headersSent) json(response, 500, { error: "Không thể hoàn tất yêu cầu. Kiểm tra terminal để biết chi tiết." });
      else response.destroy(error);
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.loadEnvFile(".env");
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    console.error("Chưa có tài khoản local. Hãy chạy npm run setup:admin trước.");
    process.exitCode = 1;
  }
  if (!process.env.ADMIN_USERNAME || !process.env.ADMIN_PASSWORD_HASH) {
    console.error("Thiếu cấu hình tài khoản quản trị trong .env.");
    process.exitCode = 1;
  }
  if (process.exitCode) process.exit();
  const server = createLocalAdminServer();
  server.on("error", error => {
    console.error("Không thể khởi động máy chủ local:", error.message);
    process.exitCode = 1;
  });
  server.listen(8787, "127.0.0.1", () => {
    console.log("Trang quản trị local: http://127.0.0.1:8787/admin/");
    console.log("Bài viết được lưu trực tiếp vào index.html trên máy. Nhấn Ctrl+C để dừng.");
  });
}
