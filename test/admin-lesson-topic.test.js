import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const script = await readFile(new URL("../admin/app.js", import.meta.url), "utf8");
const html = await readFile(new URL("../admin/index.html", import.meta.url), "utf8");
const extract = (start, end) => script.slice(script.indexOf(start), script.indexOf(end));

test("trình soạn thảo giữ chủ đề bài học trong bản nháp và khi khôi phục", () => {
  const fields = Object.fromEntries(["id", "title", "category", "kind", "series", "lessonTopic", "lessonOrder", "excerpt", "minutes", "body", "image", "imageAlt"].map(name => [name, { value: "" }]));
  const elements = Object.fromEntries(["series-field", "lesson-topic-field", "lesson-order-field", "new-category"].map(id => [id, { hidden: true, value: "" }]));
  const context = vm.createContext({
    field: name => fields[name], document: { getElementById: id => elements[id] },
    heading: {}, originalId: null, currentDraft: { id: "draft" }, editSha: "sha", idEdited: false,
    imageChoice: { value: "" }, imageDescription: { value: "" }, localStorageMode: true
  });

  vm.runInContext(
    extract("function draftSnapshot()", "function updateDraftLabel") +
    extract("function updateLessonFields()", "function updateSeriesOptions()"), context
  );
  context.restoreLessonFields({ kind: "lesson", series: "Series", lessonTopic: "Claude", lessonOrder: 2 });
  context.updateLessonFields();
  assert.equal(fields.lessonTopic.value, "Claude");
  assert.equal(fields.lessonTopic.disabled, false);
  assert.equal(elements["lesson-topic-field"].hidden, false);
  assert.equal(context.draftSnapshot().article.lessonTopic, "Claude");
  context.restoreLessonFields({ kind: "lesson", series: "Cũ", lessonOrder: 1 });
  assert.equal(fields.lessonTopic.value, "");
  context.restoreLessonFields({});
  context.updateLessonFields();
  assert.equal(fields.lessonTopic.disabled, true);
  assert.equal(elements["lesson-topic-field"].hidden, true);
  const select = html.match(/<select name="lessonTopic"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(select);
  assert.match(select[0], /required disabled/);
  assert.deepEqual([...select[1].matchAll(/<option(?: value="")?>([^<]*)<\/option>/g)].map(match => match[1]),
    ["Chọn chủ đề bài học", "Agentic AI", "Claude", "Vibe Coding", "Xử Lý Dữ Liệu"]);
});

test("điều khiển đổi chủ đề gửi yêu cầu cho cả series và cập nhật thư viện", async () => {
  let handler;
  let sent;
  const articles = [
    { kind: "lesson", series: "Series", lessonTopic: "Claude" },
    { kind: "lesson", series: "Series" },
    { kind: "lesson", series: "Khác", lessonTopic: "Claude" }
  ];
  const context = vm.createContext({
    document: { getElementById: () => ({ addEventListener: (event, callback) => { handler = callback; } }) },
    articles, busy: false, sha: "old-sha", seriesTopicSeries: { value: "Series" },
    seriesTopicValue: { value: "Vibe Coding" }, localStorageMode: true,
    setBusy: () => {}, message: () => {},
    api: async (options, path) => { sent = { path, body: JSON.parse(options.body) }; return { sha: "new-sha" }; }
  });
  vm.runInContext(extract('document.getElementById("save-series-topic")', 'document.getElementById("save-course-description")'), context);
  await handler();
  assert.deepEqual(sent, { path: "/admin/api/series-topic", body: { sha: "old-sha", series: "Series", lessonTopic: "Vibe Coding" } });
  assert.deepEqual(articles.map(article => article.lessonTopic), ["Vibe Coding", "Vibe Coding", "Claude"]);
  assert.equal(context.sha, "new-sha");
});
