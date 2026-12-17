import test from "node:test";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { get } from "node:http";
import { createLocalAdminServer } from "../scripts/local-admin.mjs";
import { readArticles, readCourseDescriptions, readHomepageSelection, readVisibility } from "../src/articles.js";
import { makePasswordHash } from "../src/auth.js";

const password = "test-only-password-at-least-20-characters";
const authConfig = { ADMIN_USERNAME: "admin", ADMIN_PASSWORD_HASH: await makePasswordHash(password) };

async function login(base) {
  const response = await globalThis.fetch(`${base}/admin/api/login`, {
    method: "POST", headers: { Origin: base, "Content-Type": "application/json" },
    body: JSON.stringify({ username: "admin", password })
  });
  assert.equal(response.status, 200);
  return response.headers.get("set-cookie").split(";")[0];
}

test("quản trị local lưu vào tệp, từ chối yêu cầu không an toàn và phiên bản cũ", async () => {
  const htmlPath = join(process.cwd(), `.phineas-local-test-${randomUUID()}.html`);
  await writeFile(htmlPath, await readFile(new URL("../index.html", import.meta.url)));
  const server = createLocalAdminServer({ htmlPath, authConfig });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });

  const base = `http://127.0.0.1:${server.address().port}`;
  const cookie = await login(base);
  const fetch = (url, options = {}) => globalThis.fetch(url, { ...options, headers: { ...options.headers, Cookie: cookie } });
  const article = { id: "thu-local", title: "Bài thử", category: "Dữ liệu", excerpt: "Giới thiệu", minutes: 3, body: "<p>Nội dung<script>alert(1)</script></p>" };
  const post = (body, origin = base) => fetch(`${base}/admin/api/articles`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(body)
  });

  try {
    assert.equal((await fetch(`${base}/admin/`)).status, 200);
    const invalidHostStatus = await new Promise((resolve, reject) => {
      get(`${base}/admin/api/articles`, { headers: { Host: "attacker.example" } }, response => {
        response.resume();
        resolve(response.statusCode);
      }).on("error", reject);
    });
    assert.equal(invalidHostStatus, 403);
    const loaded = await (await fetch(`${base}/admin/api/articles`)).json();
    assert.equal(loaded.storage, "local");
    const preview = (origin = base) => fetch(`${base}/admin/api/preview`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ article })
    });
    assert.equal((await preview("https://attacker.example")).status, 403);
    const previewResult = await (await preview()).json();
    assert.equal(previewResult.article.body, "<p>Nội dung</p>");
    assert.equal(previewResult.sanitized, true);
    assert.equal((await (await fetch(`${base}/admin/api/articles`)).json()).sha, loaded.sha);
    assert.equal((await fetch(`${base}/`)).headers.get("x-frame-options"), "DENY");
    const heroImage = await fetch(`${base}/images/ai_technology_banner.svg`);
    assert.equal(heroImage.status, 200);
    assert.match(heroImage.headers.get("content-type"), /^image\/svg\+xml/);
    for (const path of ["/images/tech2do-logo.svg", "/images/tech2do-logo-dark.svg", "/images/favicon.svg"]) {
      const image = await globalThis.fetch(`${base}${path}`);
      assert.equal(image.status, 200);
      assert.match(image.headers.get("content-type"), /^image\/svg\+xml/);
    }
    const input = { sha: loaded.sha, originalId: null, article };
    assert.equal((await post(input, "https://attacker.example")).status, 403);
    assert.equal((await fetch(`${base}/admin/api/articles`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input)
    })).status, 403);
    const beforeCreate = Date.now();
    const createdResponse = await post(input);
    assert.equal(createdResponse.status, 200);
    const created = await createdResponse.json();
    assert.equal(created.sanitized, true);
    let stored = readArticles(await readFile(htmlPath, "utf8"));
    assert.equal(stored[0].id, article.id);
    assert.equal(stored[0].body, "<p>Nội dung</p>");
    const publishedAt = stored[0].publishedAt;
    assert.ok(Date.parse(publishedAt) >= beforeCreate && Date.parse(publishedAt) <= Date.now());
    assert.equal((await post(input)).status, 409);
    assert.equal((await post({ ...input, sha: created.sha })).status, 409);
    const edit = { sha: created.sha, originalId: article.id, article: { ...article, title: "Đã sửa", body: "<p>Đã sửa</p>" } };
    const concurrent = await Promise.all([post(edit), post(edit)]);
    assert.deepEqual(concurrent.map(response => response.status).sort(), [200, 409]);
    stored = readArticles(await readFile(htmlPath, "utf8"));
    assert.equal(stored[0].title, "Đã sửa");
    assert.equal(stored[0].publishedAt, publishedAt);
    const revision = await (await fetch(`${base}/admin/api/articles`)).json();
    const lesson = { ...article, id: "hoc-local", kind: "lesson", series: "Series thử", lessonTopic: "Claude", lessonOrder: "2" };
    const lessonPreview = await fetch(`${base}/admin/api/preview`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ article: lesson })
    });
    const previewLesson = (await lessonPreview.json()).article;
    assert.equal(previewLesson.series, "Series thử");
    assert.equal(previewLesson.lessonTopic, "Claude");
    const invalidPreview = await fetch(`${base}/admin/api/preview`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ article: { ...lesson, lessonTopic: "" } })
    });
    assert.equal(invalidPreview.status, 400);
    assert.match((await invalidPreview.json()).error, /chủ đề bài học/);
    assert.equal((await post({ sha: revision.sha, originalId: null, article: lesson })).status, 200);
    stored = readArticles(await readFile(htmlPath, "utf8"));
    assert.equal(stored[0].kind, "lesson");
    assert.equal(stored[0].series, "Series thử");
    assert.equal(stored[0].lessonTopic, "Claude");
    assert.equal(stored[0].lessonOrder, 2);
    const homepageRevision = await (await fetch(`${base}/admin/api/articles`)).json();
    const saveHomepage = (body, origin = base) => fetch(`${base}/admin/api/homepage`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body)
    });
    const homepageInput = { sha: homepageRevision.sha, selected: [article.id] };
    assert.equal((await saveHomepage(homepageInput, "https://attacker.example")).status, 403);
    assert.equal((await saveHomepage({ ...homepageInput, selected: [lesson.id] })).status, 400);
    assert.equal((await saveHomepage(homepageInput)).status, 200);
    assert.deepEqual(readHomepageSelection(await readFile(htmlPath, "utf8")), [article.id]);
    assert.equal((await saveHomepage(homepageInput)).status, 409);
    const beforeConversion = await (await fetch(`${base}/admin/api/articles`)).json();
    assert.equal((await post({ sha: beforeConversion.sha, originalId: article.id, article: { ...article, title: "Đã sửa", kind: "lesson", series: "Series thử", lessonTopic: "Claude", lessonOrder: "1" } })).status, 200);
    assert.deepEqual(readHomepageSelection(await readFile(htmlPath, "utf8")), []);
    const beforeVisibility = await (await fetch(`${base}/admin/api/articles`)).json();
    const visibilityInput = { sha: beforeVisibility.sha, type: "categories", value: "Dữ liệu", hidden: true };
    const changeVisibility = (body, origin = base) => fetch(`${base}/admin/api/visibility`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin }, body: JSON.stringify(body)
    });
    assert.equal((await changeVisibility(visibilityInput, "https://attacker.example")).status, 403);
    const changed = await changeVisibility(visibilityInput);
    assert.equal(changed.status, 200);
    assert.deepEqual(readVisibility(await readFile(htmlPath, "utf8")).categories, ["Dữ liệu"]);
    assert.equal((await changeVisibility(visibilityInput)).status, 409);
    const visibilitySha = (await changed.json()).sha;
    const concurrentVisibility = await Promise.all([
      changeVisibility({ sha: visibilitySha, type: "series", value: "Series thử", hidden: true }),
      changeVisibility({ sha: visibilitySha, type: "articles", value: lesson.id, hidden: true })
    ]);
    assert.deepEqual(concurrentVisibility.map(response => response.status).sort(), [200, 409]);
    const latest = await (await fetch(`${base}/admin/api/articles`)).json();
    const conflict = await post({ sha: latest.sha, originalId: null, article: { ...lesson, id: "hoc-khac", lessonTopic: "Agentic AI" } });
    assert.equal(conflict.status, 400);
    assert.match((await conflict.json()).error, /cùng series.*cùng chủ đề/);
    const changeTopic = (revision, lessonTopic, origin = base) => fetch(`${base}/admin/api/series-topic`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, series: "Series thử", lessonTopic })
    });
    assert.equal((await changeTopic(latest.sha, "Agentic AI", "https://attacker.example")).status, 403);
    assert.equal((await changeTopic(loaded.sha, "Agentic AI")).status, 409);
    assert.equal((await changeTopic(latest.sha, "Sai")).status, 400);
    const changedTopic = await changeTopic(latest.sha, "Agentic AI");
    assert.equal(changedTopic.status, 200);
    const topicSha = (await changedTopic.json()).sha;
    const currentHtml = await readFile(htmlPath, "utf8");
    assert.deepEqual(readArticles(currentHtml).filter(item => item.series === "Series thử").map(item => item.lessonTopic), ["Agentic AI", "Agentic AI"]);
    assert.equal((await changeTopic(latest.sha, "Claude")).status, 409);
    const changeDescription = (revision, description, origin = base) => fetch(`${base}/admin/api/course-description`, {
      method: "POST", headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, series: "Series thử", description })
    });
    assert.equal((await changeDescription(topicSha, "Giới thiệu", "https://attacker.example")).status, 403);
    assert.equal((await changeDescription(latest.sha, "Giới thiệu")).status, 409);
    const savedDescription = await changeDescription(topicSha, "Giới thiệu local");
    assert.equal(savedDescription.status, 200);
    const descriptionSha = (await savedDescription.json()).sha;
    const describedHtml = await readFile(htmlPath, "utf8");
    assert.equal(readCourseDescriptions(describedHtml).find(item => item.series === "Series thử").description, "Giới thiệu local");
    assert.equal((await changeDescription(topicSha, "Khác")).status, 409);
    await writeFile(htmlPath, `${describedHtml}\n`);
    assert.equal((await post({ ...edit, sha: descriptionSha })).status, 409);
    assert.match(await (await fetch(`${base}/`)).text(), /Đã sửa/);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    await unlink(htmlPath);
  }
});

test("thư viện ảnh local tải, liệt kê và phục vụ ảnh với giới hạn an toàn", async () => {
  const dir = await mkdtemp(join(tmpdir(), "phineas-images-test-"));
  const imagesPath = join(dir, "images");
  await mkdir(imagesPath);
  const server = createLocalAdminServer({ imagesPath, authConfig });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const cookie = await login(base);
  const fetch = (url, options = {}) => globalThis.fetch(url, { ...options, headers: { ...options.headers, Cookie: cookie } });
  const gif = Buffer.from("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", "base64");
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
  const upload = (body, origin = base) => fetch(`${base}/admin/api/images?name=Anh%20thu.gif`, {
    method: "POST", headers: { Origin: origin, "Content-Type": "application/octet-stream" }, body
  });
  let uploaded;
  let uploadedJpeg;
  try {
    assert.equal((await upload(gif, "https://attacker.example")).status, 403);
    assert.equal((await upload(Buffer.from("<svg>"))).status, 400);
    assert.equal((await upload(Buffer.alloc(5 * 1024 * 1024 + 1))).status, 400);
    const response = await upload(gif);
    assert.equal(response.status, 201);
    uploaded = (await response.json()).image;
    assert.match(uploaded, /^images\/anh-thu-[a-f0-9]{8}\.gif$/);
    assert.deepEqual((await (await fetch(`${base}/admin/api/images`)).json()).images, [uploaded]);
    const imageResponse = await fetch(`${base}/${uploaded}`);
    assert.equal(imageResponse.headers.get("content-type"), "image/gif");
    assert.deepEqual(Buffer.from(await imageResponse.arrayBuffer()), gif);
    const jpgResponse = await upload(jpeg);
    assert.equal(jpgResponse.status, 201);
    uploadedJpeg = (await jpgResponse.json()).image;
    assert.match(uploadedJpeg, /^images\/anh-thu-[a-f0-9]{8}\.jpg$/);
    const jpg = await fetch(`${base}/${uploadedJpeg}`);
    assert.equal(jpg.headers.get("content-type"), "image/jpeg");
    assert.deepEqual(Buffer.from(await jpg.arrayBuffer()), jpeg);
    assert.equal((await fetch(`${base}/images/absent.png`)).status, 404);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    if (uploaded) await unlink(join(dir, uploaded));
    if (uploadedJpeg) await unlink(join(dir, uploadedJpeg));
    await rmdir(imagesPath);
    await rmdir(dir);
  }
});
