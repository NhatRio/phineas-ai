import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { prepareArticle, readArticles, readCourseDescriptions, readHomepageSelection, readVisibility, updateCourseDescription, updateHomepageSelection, updateSeriesLessonTopic, updateVisibility, validateLessonSeriesTopic, writeArticles } from "../src/articles.js";
import worker, { DraftStore } from "../src/worker.js";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const originalArticles = readArticles(html);

test("giới thiệu khóa học được lưu an toàn, có thể sửa và xóa", () => {
  const series = "Claude Căn Bản";
  const initial = readCourseDescriptions(html);
  assert.equal(initial.length, 4);
  const text = "Giới thiệu </script> & ví dụ";
  const updated = updateCourseDescription(html, series, `  ${text}  `);
  assert.equal(readCourseDescriptions(updated).find(item => item.series === series).description, text);
  assert.ok(!updated.includes(text));
  assert.deepEqual(readArticles(updated), originalArticles);
  assert.deepEqual(readVisibility(updated), readVisibility(html));
  assert.equal(updateCourseDescription(updated, series, text), updated);
  const cleared = updateCourseDescription(updated, series, " ");
  assert.equal(readCourseDescriptions(cleared).some(item => item.series === series), false);
  assert.throws(() => updateCourseDescription(html, "Không có", "Nội dung"), /Không tìm thấy/);
  assert.throws(() => updateCourseDescription(html, series, "x".repeat(251)), /không hợp lệ/);
  assert.throws(() => readCourseDescriptions(html.replace("// COURSE_DESCRIPTIONS_END", "// OTHER_END")), /Không tìm thấy/);
});

test("các chủ đề mới trên banner có bài kiến thức hợp lệ", () => {
  for (const [id, category] of [
    ["tac-nhan-ai-tu-muc-tieu-den-hanh-dong", "Tác nhân AI"],
    ["robotics-robot-cam-nhan-va-hanh-dong", "Robot"],
    ["tu-dong-hoa-tu-quy-trinh-den-kiem-soat", "Tự động hóa"]
  ]) {
    const article = originalArticles.find(item => item.id === id);
    assert.ok(article, `Thiếu bài ${id}`);
    assert.equal(article.category, category);
    assert.notEqual(article.kind, "lesson");
    const result = prepareArticle({ ...article, minutes: parseInt(article.time, 10) }, article);
    assert.equal(result.sanitized, false);
    assert.equal(result.article.body, article.body);
    assert.equal(readVisibility(html).categories.includes(category), false);
    assert.equal(readVisibility(html).articles.includes(id), false);
  }
});

test("lựa chọn trang chủ giới hạn năm bài kiến thức và giữ dữ liệu khác", () => {
  const knowledge = originalArticles.filter(item => item.kind !== "lesson");
  const lesson = originalArticles.find(item => item.kind === "lesson");
  const chosen = knowledge.slice(0, 5).map(item => item.id);
  const updated = updateHomepageSelection(html, chosen);
  assert.deepEqual(readHomepageSelection(updated), chosen);
  assert.deepEqual(readArticles(updated), originalArticles);
  assert.deepEqual(readVisibility(updated), readVisibility(html));
  assert.equal(updateHomepageSelection(updated, chosen), updated);
  assert.throws(() => updateHomepageSelection(html, [...chosen, knowledge[5].id]), /tối đa 5/);
  assert.throws(() => updateHomepageSelection(html, [chosen[0], chosen[0]]), /khác nhau/);
  assert.throws(() => updateHomepageSelection(html, [lesson.id]), /bài viết kiến thức/);
  assert.throws(() => updateHomepageSelection(html, ["khong-ton-tai"]), /bài viết kiến thức/);
  assert.throws(() => readHomepageSelection(html.replace("// HOMEPAGE_DATA_END", "// OTHER_END")), /Không tìm thấy/);
});

test("khối bài viết trong HTML có thể cập nhật an toàn và giữ các phần khác", () => {
  const articles = readArticles(html);
  assert.ok(articles.length > 0);
  articles[0].title = "AI </script> & dữ liệu    // ARTICLE_DATA_END";
  const result = writeArticles(html, articles);
  assert.equal(readArticles(result)[0].title, articles[0].title);
  assert.equal(result.includes("AI </script>"), false);
  assert.equal(result.slice(0, result.indexOf("    // ARTICLE_DATA_START")), html.slice(0, html.indexOf("    // ARTICLE_DATA_START")));
  assert.equal(result.slice(result.lastIndexOf("    // ARTICLE_DATA_END")), html.slice(html.lastIndexOf("    // ARTICLE_DATA_END")));
});

test("trạng thái ẩn giữ riêng từng bài, chủ đề và series và không làm thay đổi nội dung", () => {
  const article = originalArticles.find(item => item.kind !== "lesson");
  const lesson = originalArticles.find(item => item.kind === "lesson");
  let updated = html;
  for (const [type, values] of Object.entries(readVisibility(html))) {
    for (const value of values) updated = updateVisibility(updated, { type, value, hidden: false });
  }
  updated = updateVisibility(updated, { type: "articles", value: article.id, hidden: true });
  updated = updateVisibility(updated, { type: "categories", value: lesson.category, hidden: true });
  updated = updateVisibility(updated, { type: "series", value: lesson.series, hidden: true });
  assert.deepEqual(readVisibility(updated), { articles: [article.id], categories: [lesson.category], series: [lesson.series] });
  assert.deepEqual(readArticles(updated), originalArticles);
  assert.equal(updateVisibility(updated, { type: "series", value: lesson.series, hidden: true }), updated);
  updated = writeArticles(updated, readArticles(updated));
  updated = updateVisibility(updated, { type: "categories", value: lesson.category, hidden: false });
  assert.deepEqual(readVisibility(updated), { articles: [article.id], categories: [], series: [lesson.series] });
  assert.throws(() => updateVisibility(updated, { type: "articles", value: "khong-ton-tai", hidden: true }), /Không tìm thấy/);
  assert.throws(() => updateVisibility(updated, { type: "series", value: lesson.series, hidden: "true" }), /không hợp lệ/);
  assert.throws(() => readVisibility(updated.replace("// VISIBILITY_DATA_END", "// OTHER_END")), /Không tìm thấy/);
});

test("hai mươi bài mới có đường dẫn duy nhất và dữ liệu hợp lệ", () => {
  const ids = [
    "agentic-ai-la-gi", "agent-va-workflow-khac-nhau", "thiet-ke-cong-cu-cho-ai-agent", "danh-gia-ai-agent", "agentic-ai-trong-doanh-nghiep",
    "knowledge-graph-la-gi", "thiet-ke-knowledge-graph", "knowledge-graph-va-vector-search", "graphrag-la-gi", "quan-tri-chat-luong-knowledge-graph",
    "vibe-coding-la-gi", "vibe-coding-tu-y-tuong-den-ban-mau", "vibe-coding-viet-yeu-cau", "vibe-coding-bao-mat", "vibe-coding-kiem-thu-va-bao-tri",
    "fde-la-ai", "fde-va-software-engineer", "ky-nang-can-co-cua-fde", "fde-trien-khai-ai", "fde-do-luong-gia-tri"
  ];
  assert.equal(new Set(originalArticles.map(article => article.id)).size, originalArticles.length);
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    assert.ok(article, `Thiếu bài ${id}`);
    const prepared = prepareArticle({ ...article, minutes: parseInt(article.time, 10) }, article);
    assert.equal(prepared.sanitized, false, `HTML không hợp lệ trong ${id}`);
    assert.equal(prepared.article.body, article.body.trim());
  }
});

test("năm bài Agentic AI đầu tiên có nội dung dài trong khoảng đã chọn", () => {
  const ids = [
    "agentic-ai-la-gi",
    "agent-va-workflow-khac-nhau",
    "thiet-ke-cong-cu-cho-ai-agent",
    "danh-gia-ai-agent",
    "agentic-ai-trong-doanh-nghiep"
  ];
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
    assert.ok(wordCount >= 800 && wordCount <= 1000, `${id}: ${wordCount} từ`);
    assert.equal(article.time, "5 phút đọc");
  }
});

test("năm bài Knowledge Graph có nội dung dài trong khoảng đã chọn", () => {
  const ids = [
    "knowledge-graph-la-gi",
    "thiet-ke-knowledge-graph",
    "knowledge-graph-va-vector-search",
    "graphrag-la-gi",
    "quan-tri-chat-luong-knowledge-graph"
  ];
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
    assert.ok(wordCount >= 800 && wordCount <= 1000, `${id}: ${wordCount} từ`);
    assert.equal(article.time, "5 phút đọc");
  }
});

test("năm bài Vibe Coding có nội dung dài trong khoảng đã chọn", () => {
  const ids = [
    "vibe-coding-la-gi",
    "vibe-coding-tu-y-tuong-den-ban-mau",
    "vibe-coding-viet-yeu-cau",
    "vibe-coding-bao-mat",
    "vibe-coding-kiem-thu-va-bao-tri"
  ];
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
    assert.ok(wordCount >= 800 && wordCount <= 1000, `${id}: ${wordCount} từ`);
    assert.equal(article.time, "5 phút đọc");
  }
});

test("năm bài FDE có nội dung dài trong khoảng đã chọn", () => {
  const ids = [
    "fde-la-ai",
    "fde-va-software-engineer",
    "ky-nang-can-co-cua-fde",
    "fde-trien-khai-ai",
    "fde-do-luong-gia-tri"
  ];
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
    assert.ok(wordCount >= 800 && wordCount <= 1000, `${id}: ${wordCount} từ`);
    assert.equal(article.time, "5 phút đọc");
  }
});

test("năm bài nền tảng có nội dung dài trong khoảng đã chọn", () => {
  const ids = [
    "ai-la-gi",
    "doanh-nghiep-bat-dau-voi-ai",
    "du-lieu-ke-chuyen",
    "lam-viec-cung-ai",
    "may-hoc-la-gi"
  ];
  for (const id of ids) {
    const article = originalArticles.find(item => item.id === id);
    const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
    assert.ok(wordCount >= 800 && wordCount <= 1000, `${id}: ${wordCount} từ`);
    assert.equal(article.time, "5 phút đọc");
  }
});

test("bài văn hóa dữ liệu có nội dung dài trong khoảng đã chọn", () => {
  const article = originalArticles.find(item => item.id === "van-hoa-du-lieu");
  assert.ok(article);
  const wordCount = article.body.replace(/<[^>]*>/g, " ").trim().split(/\s+/).length;
  assert.ok(wordCount >= 800 && wordCount <= 1000, `${wordCount} từ`);
  assert.equal(article.time, "5 phút đọc");
});

test("kiểm tra dữ liệu, không đổi đường dẫn cũ và loại HTML không an toàn", () => {
  const input = { id: "bai-viet", title: "Ví dụ", excerpt: "Giới thiệu", category: "AI căn bản", minutes: 3, body: '<p>Xin chào<script>alert(1)</script><a href="javascript:alert(1)">bạn</a></p>' };
  const { article, sanitized } = prepareArticle(input);
  assert.equal(sanitized, true);
  assert.equal(article.body, "<p>Xin chào<a>bạn</a></p>");
  assert.throws(() => prepareArticle({ ...input, id: "sai dấu" }), /Đường dẫn/);
  assert.throws(() => prepareArticle({ ...input, id: "doi-id" }, article), /Không thể thay đổi/);
  assert.throws(() => prepareArticle({ ...input, minutes: 0 }), /Thời gian/);
  const withImage = { ...article, image: "images/su-binh-tam.png", imageAlt: "Hồ nước yên bình" };
  const edited = prepareArticle({ ...input, body: "<p>Nội dung</p>" }, withImage).article;
  assert.equal(edited.image, withImage.image);
  assert.equal(edited.imageAlt, withImage.imageAlt);
});

test("chủ đề mới được lưu an toàn và dùng lại khi sửa", () => {
  const input = { id: "chu-de-moi", title: "Ví dụ", excerpt: "Giới thiệu", category: "Kỹ thuật dữ liệu", minutes: 3, body: "<p>Nội dung</p>" };
  const article = prepareArticle(input).article;
  assert.equal(article.category, "Kỹ thuật dữ liệu");
  assert.ok(article.color && article.symbol);
  assert.equal(prepareArticle(input, article).article.category, article.category);
  assert.throws(() => prepareArticle({ ...input, category: "Tất cả" }), /Chủ đề/);
  assert.throws(() => prepareArticle({ ...input, category: "Dữ liệu\nAI" }), /Chủ đề/);
});

test("bài học giữ series và thứ tự khi lưu, sửa và chuyển loại", () => {
  const input = { id: "bai-hoc-moi", title: "Bài học", excerpt: "Giới thiệu", category: "AI căn bản", minutes: 3, body: "<p>Nội dung</p>", kind: "lesson", series: "Series mới", lessonTopic: "Claude", lessonOrder: "2" };
  const article = prepareArticle(input).article;
  assert.equal(article.kind, "lesson");
  assert.equal(article.series, "Series mới");
  assert.equal(article.lessonTopic, "Claude");
  assert.equal(article.lessonOrder, 2);
  assert.deepEqual(readArticles(writeArticles(html, [article]))[0], article);
  const { kind, series, lessonTopic, lessonOrder, ...legacyInput } = input;
  assert.equal(prepareArticle(legacyInput, article).article.series, "Series mới");
  assert.equal(prepareArticle({ ...input, kind: "article" }, article).article.series, undefined);
  assert.equal(prepareArticle({ ...input, kind: "article" }, article).article.lessonTopic, undefined);
  for (const topic of ["Agentic AI", "Claude", "Vibe Coding", "Xử Lý Dữ Liệu"]) assert.equal(prepareArticle({ ...input, lessonTopic: topic }).article.lessonTopic, topic);
  for (const topic of [undefined, "", "claude", " Claude", null, 1]) assert.throws(() => prepareArticle({ ...input, lessonTopic: topic }), /chủ đề bài học/);
  assert.throws(() => prepareArticle({ ...input, lessonTopic: null }, article), /chủ đề bài học/);
  assert.throws(() => prepareArticle(legacyInput, { ...article, lessonTopic: undefined }), /chủ đề bài học/);
  assert.throws(() => prepareArticle({ ...input, series: "Tất cả" }), /Series/);
  assert.throws(() => prepareArticle({ ...input, lessonOrder: "0" }), /Thứ tự/);
  assert.throws(() => prepareArticle({ ...input, lessonOrder: "1.5" }), /Thứ tự/);
  assert.throws(() => prepareArticle({ ...input, kind: "unknown" }), /Loại nội dung/);
});

test("chủ đề series không xung đột với bài khác, kể cả dữ liệu cũ", () => {
  const lesson = { kind: "lesson", series: "Khóa học", lessonTopic: "Claude" };
  const legacy = { ...lesson, lessonTopic: undefined };
  assert.doesNotThrow(() => validateLessonSeriesTopic(lesson, [legacy, lesson]));
  assert.doesNotThrow(() => validateLessonSeriesTopic({ ...lesson, lessonTopic: "Agentic AI" }, [legacy, lesson], 1));
  assert.throws(() => validateLessonSeriesTopic({ ...lesson, lessonTopic: "Agentic AI" }, [legacy, lesson]), /cùng series.*cùng chủ đề/);
  assert.doesNotThrow(() => validateLessonSeriesTopic({ ...lesson, series: "Khóa khác" }, [lesson]));
});

test("đổi chủ đề cả series giữ bài khác và cập nhật cả bài cũ", () => {
  const lessons = [
    { id: "hoc-1", kind: "lesson", series: "Khóa học", lessonTopic: "Claude" },
    { id: "hoc-2", kind: "lesson", series: "Khóa học" },
    { id: "hoc-3", kind: "lesson", series: "Khóa khác", lessonTopic: "Claude" },
    { id: "bai-viet", series: "Khóa học" }
  ];
  const source = writeArticles(html, lessons);
  const updated = updateSeriesLessonTopic(source, "Khóa học", "Vibe Coding");
  assert.deepEqual(readArticles(updated), [{ ...lessons[0], lessonTopic: "Vibe Coding" }, { ...lessons[1], lessonTopic: "Vibe Coding" }, lessons[2], lessons[3]]);
  assert.deepEqual(readVisibility(updated), readVisibility(source));
  assert.equal(updateSeriesLessonTopic(updated, "Khóa học", "Vibe Coding"), updated);
  assert.throws(() => updateSeriesLessonTopic(source, "Khóa học", "claude"), /không hợp lệ/);
  assert.throws(() => updateSeriesLessonTopic(source, "Không có", "Claude"), /Không tìm thấy/);
});

test("bốn series ban đầu đều có ba bài học hợp lệ", () => {
  const lessons = originalArticles.filter(article => article.kind === "lesson");
  const names = ["Claude Căn Bản", "Agentic AI Căn Bản", "Xử Lý Dữ Liệu Căn Bản", "Vibe Coding Căn Bản"];
  assert.equal(lessons.length, 12);
  for (const name of names) {
    const series = lessons.filter(article => article.series === name).sort((a, b) => a.lessonOrder - b.lessonOrder);
    assert.deepEqual(series.map(article => article.lessonOrder), [1, 2, 3]);
    for (const article of series) {
      const topics = { "Claude Căn Bản": "Claude", "Agentic AI Căn Bản": "Agentic AI", "Xử Lý Dữ Liệu Căn Bản": "Xử Lý Dữ Liệu", "Vibe Coding Căn Bản": "Vibe Coding" };
      const prepared = prepareArticle({ ...article, lessonTopic: article.lessonTopic || topics[name], minutes: parseInt(article.time, 10) }, article);
      assert.equal(prepared.sanitized, false);
      assert.equal(prepared.article.body, article.body);
    }
  }
});

test("lưu ảnh bìa và ảnh nội dung trong thư mục ảnh, loại đường dẫn không an toàn", () => {
  const input = {
    id: "anh-thu", title: "Ảnh thử", excerpt: "Giới thiệu", category: "Dữ liệu", minutes: 3,
    image: "images/anh-thu.png", imageAlt: "Ảnh bìa",
    body: '<p>Nội dung</p><img src="images/anh-thu.png" alt="Mô tả"><img src="https://example.com/a.png"><img src="images/../a.png"><img src="images/anh-thu.png" onerror="alert(1)">'
  };
  const result = prepareArticle(input);
  assert.equal(result.article.image, input.image);
  assert.equal(result.article.imageAlt, input.imageAlt);
  assert.equal(result.article.body, '<p>Nội dung</p><img src="images/anh-thu.png" alt="Mô tả" /><img src="images/anh-thu.png" />');
  assert.equal(result.sanitized, true);
  assert.equal(prepareArticle({ ...input, body: '<p>Nội dung</p><img src="images/anh-thu.png" alt="Mô tả &amp; ví dụ" />' }).sanitized, false);
  assert.throws(() => prepareArticle({ ...input, image: "https://example.com/a.png" }), /ảnh bìa/);
  assert.equal(prepareArticle({ ...input, image: "", imageAlt: "" }, result.article).article.image, undefined);
});

test("bản nháp Cloudflare kiểm tra phiên bản và giữ nội dung chưa hoàn chỉnh", async () => {
  const values = new Map();
  const storage = {
    get: async key => values.get(key),
    put: async (key, value) => values.set(key, value),
    delete: async key => values.delete(key),
    list: async ({ prefix, limit = Infinity }) => new Map([...values].filter(([key]) => key.startsWith(prefix)).slice(0, limit))
  };
  storage.transaction = async callback => callback(storage);
  const store = new DraftStore({ storage });
  const draft = { id: "c53ae0df-2c78-4b86-a673-c7c1638a12fa", version: 0, baseSha: "a".repeat(40), originalId: null, idEdited: false, imageChoice: "", imageDescription: "", pendingCategory: "", article: { id: "", title: "", category: "Chủ đề mới", excerpt: "", minutes: "", body: "<p>Chưa xong", image: "", imageAlt: "" } };
  const call = (method, body) => store.fetch(new Request("https://example.test/admin/api/drafts", { method, ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}) }));
  const saved = await (await call("PUT", draft)).json();
  assert.equal(saved.draft.version, 1);
  assert.equal(saved.draft.article.body, "<p>Chưa xong");
  assert.equal((await call("PUT", draft)).status, 409);
  assert.equal((await call("DELETE", { id: draft.id, version: 0 })).status, 409);
  assert.equal((await (await call("GET")).json()).drafts.length, 1);
  assert.equal((await call("DELETE", { id: draft.id, version: 1 })).status, 200);
  assert.equal((await (await call("GET")).json()).drafts.length, 0);
  const lessonDraft = { ...draft, article: { ...draft.article, kind: "lesson", series: "Series mới", lessonTopic: "Claude", lessonOrder: "2" } };
  const savedLesson = await (await call("PUT", lessonDraft)).json();
  assert.equal(savedLesson.draft.article.series, "Series mới");
  assert.equal(savedLesson.draft.article.lessonTopic, "Claude");
  assert.equal(savedLesson.draft.article.lessonOrder, "2");
  assert.equal((await call("PUT", { ...lessonDraft, version: 1, article: { ...lessonDraft.article, lessonOrder: 2 } })).status, 400);
  assert.equal((await call("PUT", { ...lessonDraft, version: 1, article: { ...lessonDraft.article, lessonTopic: "" } })).status, 200);
  assert.equal((await call("PUT", { ...lessonDraft, version: 2, article: { ...lessonDraft.article, lessonTopic: 1 } })).status, 400);
});

test("Worker yêu cầu phiên đăng nhập, kiểm tra nguồn và chống ghi đè GitHub", async () => {
  const assetPaths = [];
  const env = {
    AUTH: { idFromName: name => name, get: () => ({ fetch: async request => request.headers.get("cookie") === "test-session" ? Response.json({ username: "admin" }) : Response.json({ error: "Cần đăng nhập" }, { status: 401 }) }) },
    GITHUB_TOKEN: "test-only", GITHUB_REPOSITORY: "owner/repo", GITHUB_BRANCH: "main",
    ASSETS: { fetch: async request => { assetPaths.push(new URL(request.url).pathname); return new Response("asset"); } }
  };
  let sha = "a".repeat(40);
  let version = 0;
  let content = html;
  for (const [type, values] of Object.entries(readVisibility(content))) {
    for (const value of values) content = updateVisibility(content, { type, value, hidden: false });
  }
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    const target = String(url);
    assert.ok(target.startsWith("https://api.github.com/repos/owner/repo/contents/index.html"));
    if (options.method === "PUT") {
      const request = JSON.parse(options.body);
      assert.equal(request.sha, sha);
      content = Buffer.from(request.content, "base64").toString("utf8");
      sha = (++version).toString(16).padStart(40, "0");
      return Response.json({ content: { sha } });
    }
    return Response.json({ type: "file", encoding: "base64", content: Buffer.from(content).toString("base64"), sha });
  };
  try {
    const headers = { Cookie: "test-session" };
    const base = "https://example.com";
    const call = (path, options = {}) => worker.fetch(new Request(base + path, options), env);
    assert.equal((await call("/images/anh-thu.webp")).status, 200);
    assert.equal((await call("/images/ai_technology_banner.svg")).status, 200);
    assert.equal((await call("/images/tech2do-logo.svg")).status, 200);
    assert.equal((await call("/images/tech2do-logo-dark.svg")).status, 200);
    assert.equal((await call("/images/favicon.svg")).status, 200);
    assert.equal((await call("/images/anh-thu.svg")).status, 404);
    assert.equal((await call("/admin/api/articles")).status, 401);
    assert.equal((await call("/admin/api/visibility", { method: "POST" })).status, 401);
    assert.equal((await call("/admin/api/homepage", { method: "POST" })).status, 401);
    assert.equal((await call("/admin/api/course-description", { method: "POST" })).status, 401);
    assert.equal((await call("/admin/api/drafts")).status, 401);
    const loginPage = await call("/admin/login");
    assert.equal(loginPage.status, 200);
    assert.equal(assetPaths.at(-1), "/admin/login");
    assert.equal((await call("/admin/api/drafts", { headers })).status, 503);
    let draftOwner;
    env.DRAFTS = { idFromName: name => { draftOwner = name; return name; }, get: () => ({ fetch: async () => Response.json({ drafts: [] }) }) };
    assert.equal((await call("/admin/api/drafts", { headers })).status, 200);
    assert.equal(draftOwner, "user:admin");
    assert.equal((await call("/admin/api/drafts", { method: "PUT", headers: { ...headers, Origin: "https://other.example" } })).status, 403);
    const adminPage = await call("/admin/", { headers });
    assert.equal(assetPaths.at(-1), "/admin/");
    assert.match(adminPage.headers.get("Content-Security-Policy"), /style-src 'self' https:\/\/fonts\.googleapis\.com/);
    assert.match(adminPage.headers.get("Content-Security-Policy"), /font-src https:\/\/fonts\.gstatic\.com/);
    const loaded = await (await call("/admin/api/articles", { headers })).json();
    assert.equal(loaded.articles.length, originalArticles.length);
    assert.deepEqual(loaded.visibility, { articles: [], categories: [], series: [] });
    assert.deepEqual(loaded.homepageSelection, []);
    assert.deepEqual(loaded.courseDescriptions, readCourseDescriptions(content));
    const article = { id: "bai-moi", title: "Bài mới", category: "Dữ liệu", excerpt: "Nội dung", minutes: 5, body: "<p>Xin chào</p>" };
    const preview = (origin, authHeaders = headers) => call("/admin/api/preview", { method: "POST", headers: { ...authHeaders, "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ article: { ...article, body: "<p>Nháp</p><script>alert(1)</script>" } }) });
    assert.equal((await preview(base, {})).status, 401);
    assert.equal((await preview("https://other.example")).status, 403);
    const previewResult = await (await preview(base)).json();
    assert.equal(previewResult.article.body, "<p>Nháp</p>");
    assert.equal(readArticles(content).some(item => item.id === article.id), false);
    const post = (origin, revision) => call("/admin/api/articles", { method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: origin }, body: JSON.stringify({ sha: revision, originalId: null, article }) });
    assert.equal((await post("https://other.example", loaded.sha)).status, 403);
    assert.equal((await post(base, loaded.sha)).status, 200);
    assert.equal(readArticles(content)[0].title, "Bài mới");
    assert.ok(Number.isFinite(Date.parse(readArticles(content)[0].publishedAt)));
    assert.equal((await post(base, loaded.sha)).status, 409);
    const lesson = { ...article, id: "bai-hoc-worker", kind: "lesson", series: "Series worker", lessonTopic: "Claude", lessonOrder: "1" };
    const saveLesson = (candidate, originalId = null) => call("/admin/api/articles", { method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: base }, body: JSON.stringify({ sha, originalId, article: candidate }) });
    assert.equal((await saveLesson(lesson)).status, 200);
    assert.equal(readArticles(content)[0].lessonTopic, "Claude");
    const conflict = await saveLesson({ ...lesson, id: "bai-hoc-khac", lessonTopic: "Agentic AI" });
    assert.equal(conflict.status, 400);
    assert.match((await conflict.json()).error, /cùng series.*cùng chủ đề/);
    assert.equal((await saveLesson({ ...lesson, lessonTopic: "Agentic AI" }, lesson.id)).status, 200);
    assert.equal((await saveLesson({ ...lesson, id: "bai-hoc-thu-hai", lessonTopic: "Agentic AI" })).status, 200);
    content = updateVisibility(content, { type: "series", value: lesson.series, hidden: true });
    const changeTopic = (revision, series, lessonTopic, origin = base) => call("/admin/api/series-topic", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, series, lessonTopic })
    });
    assert.equal((await changeTopic(sha, lesson.series, "Claude", "https://other.example")).status, 403);
    assert.equal((await changeTopic(loaded.sha, lesson.series, "Claude")).status, 409);
    assert.equal((await changeTopic(sha, lesson.series, "không hợp lệ")).status, 400);
    assert.equal((await changeTopic(sha, "Không có", "Claude")).status, 400);
    assert.equal((await changeTopic(sha, lesson.series, "Claude")).status, 200);
    assert.deepEqual(readArticles(content).filter(item => item.series === lesson.series).map(item => item.lessonTopic), ["Claude", "Claude"]);
    assert.ok(readVisibility(content).series.includes(lesson.series));
    const unchangedSha = sha;
    assert.equal((await changeTopic(sha, lesson.series, "Claude")).status, 200);
    assert.equal(sha, unchangedSha);
    const changeDescription = (revision, description, origin = base) => call("/admin/api/course-description", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, series: lesson.series, description })
    });
    assert.equal((await changeDescription(sha, "Giới thiệu", "https://other.example")).status, 403);
    assert.equal((await changeDescription(loaded.sha, "Giới thiệu")).status, 409);
    assert.equal((await changeDescription(sha, "x".repeat(251))).status, 400);
    const descriptionResponse = await changeDescription(sha, "Giới thiệu khóa học");
    assert.equal(descriptionResponse.status, 200);
    assert.equal((await descriptionResponse.json()).courseDescriptions.find(item => item.series === lesson.series).description, "Giới thiệu khóa học");
    assert.equal(readCourseDescriptions(content).find(item => item.series === lesson.series).description, "Giới thiệu khóa học");
    const changeVisibility = (origin, revision) => call("/admin/api/visibility", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, type: "articles", value: article.id, hidden: true })
    });
    assert.equal((await changeVisibility("https://other.example", sha)).status, 403);
    assert.equal((await changeVisibility(base, loaded.sha)).status, 409);
    assert.equal((await changeVisibility(base, sha)).status, 200);
    assert.deepEqual(readVisibility(content).articles, [article.id]);
    const selectHomepage = (origin, revision, selected) => call("/admin/api/homepage", {
      method: "POST", headers: { ...headers, "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify({ sha: revision, selected })
    });
    assert.equal((await selectHomepage("https://other.example", sha, [article.id])).status, 403);
    assert.equal((await selectHomepage(base, loaded.sha, [article.id])).status, 409);
    assert.equal((await selectHomepage(base, sha, ["khong-ton-tai"])).status, 400);
    assert.equal((await selectHomepage(base, sha, [article.id])).status, 200);
    assert.deepEqual(readHomepageSelection(content), [article.id]);
    assert.equal((await call("/admin/api/articles", { headers: { Cookie: "invalid" } })).status, 401);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
