const form = document.getElementById("article-form");
const libraryView = document.getElementById("library-view");
const editorView = document.getElementById("editor-view");
const backToLibrary = document.getElementById("back-to-library");
const list = document.getElementById("article-list");
const status = document.getElementById("status");
const saveNotice = document.getElementById("save-notice");
const saveNoticeText = document.getElementById("save-notice-text");
const saveNoticeTitle = document.getElementById("save-notice-title");
const save = document.getElementById("save");
const saveDraft = document.getElementById("save-draft");
const create = document.getElementById("new-article");
const createFromLibrary = document.getElementById("new-article-library");
const refresh = document.getElementById("refresh");
const heading = document.getElementById("editor-heading");
const bodyField = document.getElementById("body");
const search = document.getElementById("article-search");
const categoryFilter = document.getElementById("filter-category");
const seriesFilter = document.getElementById("filter-series");
const visibilityFilter = document.getElementById("filter-visibility");
const noResults = document.getElementById("no-results");
const draftLabel = document.getElementById("draft-label");
const themeToggle = document.getElementById("theme-toggle");
const imageManager = document.getElementById("image-manager");
const imageChoice = document.getElementById("image-choice");
const imageDescription = document.getElementById("image-description");
const imagePreview = document.getElementById("image-preview");
const imageStatus = document.getElementById("image-status");
const imageUpload = document.getElementById("image-upload");
const previewButton = document.getElementById("preview");
const visibilityManager = document.getElementById("visibility-manager");
const seriesTopicManager = document.getElementById("series-topic-manager");
const seriesTopicSeries = document.getElementById("series-topic-series");
const seriesTopicValue = document.getElementById("series-topic-value");
const courseDescriptionManager = document.getElementById("course-description-manager");
const courseDescriptionSeries = document.getElementById("course-description-series");
const courseDescription = document.getElementById("course-description");
const homepageManager = document.getElementById("homepage-manager");
const homepageList = document.getElementById("homepage-list");
const field = name => form.elements.namedItem(name);
const listColors = {
  "AI căn bản": "ai",
  "Dữ liệu": "data",
  "Doanh nghiệp": "business",
  "Ứng dụng": "applied"
};

let articles = [];
let visibilityState = null;
let homepageSelection = [];
let courseDescriptions = [];
let sha = null;
let originalId = null;
let dirty = false;
let idEdited = false;
let localStorageMode = false;
let busy = false;
let currentEditorUrl = "";
let draftScope = "";
let drafts = new Map();
let currentDraft = null;
let initialDraft = null;
let draftSequence = 0;
let draftTimer;
let draftSync;
let draftSyncBlocked = false;
let localBackupOk = true;
let editSha = null;
let draftRecoveryWarning = "";
const retryDraft = document.getElementById("retry-draft");
let releaseDraftLock = null;

async function acquireDraftLock(id) {
  if (!navigator.locks) {
    document.getElementById("draft-list-status").textContent = "Trình duyệt không hỗ trợ bảo vệ khi mở cùng một bản nháp ở nhiều tab.";
    return true;
  }
  return new Promise(resolve => {
    navigator.locks.request(`phineas-draft:${draftScope}:${id}`, { ifAvailable: true }, async lock => {
      if (!lock) {
        resolve(false);
        return;
      }
      await new Promise(release => {
        releaseDraftLock = release;
        resolve(true);
      });
    }).catch(error => {
      console.warn("Không thể khóa bản nháp:", error);
      resolve(false);
    });
  });
}

function unlockDraft() {
  if (releaseDraftLock) releaseDraftLock();
  releaseDraftLock = null;
}

function markDirty() {
  dirty = true;
  persistDraft();
}

function draftKey(id) {
  return `phineas-draft-v1:${draftScope}:${id}`;
}

function saveLocalDraft(draft) {
  if (!draftScope) {
    localBackupOk = false;
    return false;
  }
  try {
    localStorage.setItem(draftKey(draft.id), JSON.stringify(draft));
    localBackupOk = true;
    return true;
  } catch (error) {
    localBackupOk = false;
    console.warn("Không thể lưu bản nháp trên trình duyệt:", error);
    return false;
  }
}

function removeLocalDraft(id) {
  try {
    localStorage.removeItem(draftKey(id));
    return true;
  } catch (error) {
    console.warn("Không thể xóa bản nháp trên trình duyệt:", error);
    return false;
  }
}

function draftSnapshot() {
  const article = {};
  for (const name of ["id", "title", "category", "kind", "series", "lessonTopic", "lessonOrder", "excerpt", "minutes", "body", "image", "imageAlt"]) article[name] = field(name).value;
  return { ...currentDraft, originalId, baseSha: editSha, idEdited, article, imageChoice: imageChoice.value, imageDescription: imageDescription.value, pendingCategory: document.getElementById("new-category").value, updatedAt: new Date().toISOString(), unsynced: !localStorageMode };
}

function updateDraftLabel(text) {
  draftLabel.textContent = text;
}

function persistDraft() {
  if (!currentDraft) return;
  currentDraft = draftSnapshot();
  draftSequence++;
  const backedUp = saveLocalDraft(currentDraft);
  drafts.set(currentDraft.id, currentDraft);
  if (!backedUp) {
    updateDraftLabel("Không lưu được nháp trên trình duyệt");
    message("Không thể lưu bản nháp trên trình duyệt. Hãy kiểm tra dung lượng hoặc quyền lưu trữ và sao chép nội dung.", "error");
  } else {
    updateDraftLabel(localStorageMode ? "Đã lưu nháp trên máy" : "Đã lưu nháp trên máy · chờ đồng bộ");
  }
  const url = new URL(location.href);
  if (url.searchParams.get("nhap") !== currentDraft.id) {
    url.searchParams.delete("moi");
    url.searchParams.delete("sua");
    url.searchParams.set("nhap", currentDraft.id);
    history.replaceState(null, "", url);
    currentEditorUrl = location.href;
  }
  if (!localStorageMode && !draftSyncBlocked) {
    clearTimeout(draftTimer);
    draftTimer = setTimeout(() => { void syncDraft(); }, 1200);
  }
}

async function syncDraft() {
  if (localStorageMode || !currentDraft || draftSyncBlocked) return !draftSyncBlocked;
  if (draftSync) {
    await draftSync;
    if (currentDraft?.unsynced && !draftSyncBlocked) return syncDraft();
    return !draftSyncBlocked && !currentDraft?.unsynced;
  }
  if (!currentDraft.unsynced) return true;
  const sent = currentDraft;
  const sequence = draftSequence;
  draftSync = (async () => {
    try {
      const { draft } = await api({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(sent) }, "/admin/api/drafts");
      if (!currentDraft || currentDraft.id !== sent.id) return;
      currentDraft = { ...currentDraft, version: draft.version, unsynced: draftSequence !== sequence };
      saveLocalDraft(currentDraft);
      drafts.set(currentDraft.id, currentDraft);
      if (!currentDraft.unsynced) {
        updateDraftLabel(localBackupOk ? "Đã đồng bộ nháp" : "Đã đồng bộ · không lưu được trên máy");
        retryDraft.hidden = true;
      }
    } catch (error) {
      draftSyncBlocked = true;
      retryDraft.hidden = false;
      updateDraftLabel(localBackupOk ? "Nháp trên máy · chưa đồng bộ" : "Không lưu được bản nháp");
      message(`Không đồng bộ được bản nháp: ${error.message} ${localBackupOk ? "Bản sao vẫn ở trình duyệt này." : "Hãy sao chép nội dung ngay."}`, "error");
    }
  })();
  await draftSync;
  draftSync = null;
  if (currentDraft?.unsynced && !draftSyncBlocked) return syncDraft();
  return !draftSyncBlocked;
}

retryDraft.addEventListener("click", () => {
  draftSyncBlocked = false;
  retryDraft.hidden = true;
  void syncDraft();
});

function renderDrafts() {
  const section = document.getElementById("drafts-section");
  const listElement = document.getElementById("draft-list");
  listElement.replaceChildren();
  const ordered = [...drafts.values()].sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  section.hidden = ordered.length === 0;
  for (const draft of ordered) {
    const item = document.createElement("li");
    item.className = "draft-item";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "draft-open";
    const title = document.createElement("strong");
    title.textContent = draft.article.title.trim() || "Bài viết chưa có tiêu đề";
    const info = document.createElement("small");
    info.textContent = `${draft.originalId ? "Sửa bài viết" : "Bài mới"} · ${draft.unsynced ? "Chưa đồng bộ" : (localStorageMode ? "Trên máy này" : "Đã đồng bộ")}`;
    open.append(title, info);
    open.addEventListener("click", () => navigateToDraft(draft));
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "draft-delete";
    remove.textContent = "Xóa nháp";
    remove.setAttribute("aria-label", `Xóa bản nháp ${title.textContent}`);
    remove.addEventListener("click", () => { void deleteDraft(draft); });
    item.append(open, remove);
    listElement.append(item);
  }
}

async function loadDrafts() {
  const local = new Map();
  const feedback = document.getElementById("draft-list-status");
  let localErrors = 0;
  let redirectedDraftId = null;
  feedback.className = "hint";
  feedback.textContent = "";
  if (draftScope) {
    try {
      const prefix = `phineas-draft-v1:${draftScope}:`;
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(prefix)) continue;
        try {
          const item = JSON.parse(localStorage.getItem(key));
          if (!item || typeof item.id !== "string" || !item.article || typeof item.article.title !== "string") throw new Error("Dữ liệu không hợp lệ");
          local.set(item.id, item);
        } catch (error) {
          localErrors++;
          console.warn("Không đọc được bản nháp trên máy:", key, error);
        }
      }
      if (localErrors) {
        feedback.className = "hint error";
        feedback.textContent = `Có ${localErrors} bản nháp trên máy không đọc được; các bản còn lại vẫn được hiển thị.`;
      }
    } catch (error) {
      feedback.className = "hint error";
      feedback.textContent = `Không đọc được toàn bộ bản nháp trên máy: ${error.message}`;
    }
  } else {
    feedback.className = "hint error";
    feedback.textContent = "Không xác định được tài khoản để lưu bản nháp. Hãy kiểm tra cấu hình đăng nhập.";
  }
  let remote = new Map();
  if (!localStorageMode) {
    try {
      const result = await api({}, "/admin/api/drafts");
      remote = new Map(result.drafts.map(draft => [draft.id, { ...draft, unsynced: false }]));
    } catch (error) {
      feedback.className = "hint error";
      feedback.textContent += ` Không tải được bản nháp Cloudflare: ${error.message} Chỉ hiển thị bản nháp trên trình duyệt này.`;
      drafts = local;
      renderDrafts();
      return;
    }
  }
  drafts = remote;
  for (const [id, draft] of local) {
    const cloud = remote.get(id);
    if (localStorageMode || draft.unsynced) {
      if (!localStorageMode && draft.unsynced && ((cloud && cloud.version !== draft.version) || (!cloud && draft.version > 0))) {
        const fork = { ...draft, id: crypto.randomUUID(), version: 0, unsynced: true };
        if (saveLocalDraft(fork)) {
          drafts.set(fork.id, fork);
          if (new URL(location.href).searchParams.get("nhap") === id) {
            redirectedDraftId = fork.id;
            draftRecoveryWarning = "Bản nháp đã thay đổi ở nơi khác. Bạn đang mở bản sao trên máy để tránh ghi đè.";
          }
          const removed = removeLocalDraft(id);
          feedback.className = "hint error";
          feedback.textContent += ` Bản nháp đã thay đổi ở nơi khác. Bản trên máy được giữ thành một bản nháp riêng để tránh ghi đè.${removed ? "" : " Không xóa được bản sao cũ trên máy."}`;
        } else {
          drafts.set(id, draft);
          feedback.className = "hint error";
          feedback.textContent = "Bản nháp có xung đột và không thể tạo bản sao trên máy. Hãy sao chép nội dung trước khi tiếp tục.";
        }
      } else drafts.set(id, draft);
    } else if (cloud) {
      drafts.set(id, cloud);
      saveLocalDraft(cloud);
    } else if (!removeLocalDraft(id)) {
      feedback.className = "hint error";
      feedback.textContent = "Không thể xóa bản sao nháp cũ trên trình duyệt.";
    }
  }
  if (redirectedDraftId) {
    const url = new URL(location.href);
    url.searchParams.set("nhap", redirectedDraftId);
    history.replaceState(null, "", url);
  }
  renderDrafts();
}

async function deleteDraft(draft) {
  if (!window.confirm("Xóa bản nháp này? Bài viết đã lưu không bị xóa.")) return;
  try {
    if (!await acquireDraftLock(draft.id)) throw new Error("Bản nháp đang được mở ở tab khác.");
    if (!localStorageMode && draft.version > 0) {
      await api({ method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: draft.id, version: draft.version }) }, "/admin/api/drafts");
    }
    if (!removeLocalDraft(draft.id)) throw new Error("Không thể xóa bản sao trên trình duyệt.");
    drafts.delete(draft.id);
    renderDrafts();
  } catch (error) {
    const feedback = document.getElementById("draft-list-status");
    feedback.className = "hint error";
    feedback.textContent = `Không thể xóa bản nháp: ${error.message}`;
  } finally {
    unlockDraft();
  }
}

function addCategoryOption(category) {
  const select = field("category");
  let option = Array.from(select.options).find(item => item.value.toLocaleLowerCase("vi") === category.toLocaleLowerCase("vi"));
  if (!option) {
    option = new Option(category, category);
    select.add(option);
  }
  return option.value;
}

function updateLessonFields() {
  const isLesson = field("kind").value === "lesson";
  heading.textContent = originalId ? (isLesson ? "Chỉnh sửa bài học" : "Chỉnh sửa bài viết") : (isLesson ? "Bài học mới" : "Bài viết mới");
  for (const [name, id] of [["series", "series-field"], ["lessonTopic", "lesson-topic-field"], ["lessonOrder", "lesson-order-field"]]) {
    field(name).disabled = !isLesson;
    document.getElementById(id).hidden = !isLesson;
  }
}

function restoreLessonFields(article) {
  field("kind").value = article.kind || "article";
  field("series").value = article.series || "";
  field("lessonTopic").value = article.lessonTopic || "";
  field("lessonOrder").value = article.lessonOrder || "";
}

function updateSeriesOptions() {
  const options = document.getElementById("series-options");
  options.replaceChildren();
  const selectedSeries = seriesTopicSeries.value;
  const selectedCourse = courseDescriptionSeries.value;
  seriesTopicSeries.replaceChildren(new Option("Chọn series", ""));
  courseDescriptionSeries.replaceChildren(new Option("Chọn khóa học", ""));
  for (const name of new Set(articles.filter(article => article.kind === "lesson" && article.series).map(article => article.series))) {
    options.append(new Option(name, name));
    seriesTopicSeries.add(new Option(name, name));
    courseDescriptionSeries.add(new Option(name, name));
  }
  seriesTopicSeries.value = selectedSeries;
  courseDescriptionSeries.value = selectedCourse;
  updateSelectedSeriesTopic();
  updateSelectedCourseDescription();
}

function updateSelectedSeriesTopic() {
  const topics = new Set(articles.filter(article => article.kind === "lesson" && article.series === seriesTopicSeries.value).map(article => article.lessonTopic || ""));
  seriesTopicValue.value = topics.size === 1 ? [...topics][0] : "";
}

seriesTopicSeries.addEventListener("change", updateSelectedSeriesTopic);
function updateSelectedCourseDescription() {
  courseDescription.value = courseDescriptions.find(item => item.series === courseDescriptionSeries.value)?.description || "";
}
courseDescriptionSeries.addEventListener("change", updateSelectedCourseDescription);

field("kind").addEventListener("change", updateLessonFields);

document.getElementById("add-category").addEventListener("click", () => {
  const input = document.getElementById("new-category");
  const category = input.value.trim();
  const feedback = document.getElementById("category-status");
  if (!category || category.length > 50 || /[\u0000-\u001f\u007f]/.test(category) || category.toLocaleLowerCase("vi") === "tất cả") {
    feedback.className = "hint error";
    feedback.textContent = "Hãy nhập tên chủ đề hợp lệ, tối đa 50 ký tự; không dùng tên Tất cả.";
    return;
  }
  field("category").value = addCategoryOption(category);
  input.value = "";
  feedback.className = "hint";
  feedback.textContent = "Đã chọn chủ đề. Chủ đề xuất hiện trên website sau khi lưu bài.";
  markDirty();
});

function updateImagePreview() {
  imagePreview.hidden = !imageChoice.value;
  if (imageChoice.value) imagePreview.src = `/${imageChoice.value}`;
  else imagePreview.removeAttribute("src");
}

function updateCoverInfo() {
  document.getElementById("cover-info").textContent = field("image").value ? `Ảnh bìa: ${field("image").value}` : "Chưa chọn ảnh bìa.";
}

async function imageApi(options) {
  const response = await fetch(options.url, { ...options, cache: "no-store" });
  const data = await response.json().catch(() => { throw new Error("Máy chủ trả về dữ liệu ảnh không hợp lệ."); });
  if (!response.ok) throw new Error(data.error || "Không thể xử lý ảnh.");
  return data;
}

async function loadImages(selected = imageChoice.value) {
  const data = await imageApi({ url: "/admin/api/images" });
  imageChoice.replaceChildren(new Option("Chọn ảnh", ""));
  for (const image of data.images) imageChoice.add(new Option(image.replace(/^images\//, ""), image));
  imageChoice.value = data.images.includes(selected) ? selected : "";
  updateImagePreview();
}

function message(text, type = "", title = "Đã lưu bài viết") {
  status.textContent = text;
  status.className = `status ${type}`;
  const editorStatus = document.getElementById("editor-status");
  editorStatus.textContent = text;
  editorStatus.className = `editor-status ${type}`;
  saveNotice.hidden = type !== "success";
  if (type === "success") {
    saveNoticeTitle.textContent = title;
    saveNoticeText.textContent = text;
  }
}

document.getElementById("close-save-notice").addEventListener("click", () => { saveNotice.hidden = true; });

function setBusy(isBusy) {
  busy = isBusy;
  create.disabled = isBusy || !sha;
  createFromLibrary.disabled = isBusy || !sha;
  refresh.disabled = isBusy;
  save.disabled = isBusy || !sha;
  saveDraft.disabled = isBusy;
  previewButton.disabled = isBusy || !sha;
  backToLibrary.disabled = isBusy;
  form.inert = isBusy;
  list.inert = isBusy;
  visibilityManager.inert = isBusy || !sha;
  seriesTopicManager.inert = isBusy || !sha;
  courseDescriptionManager.inert = isBusy || !sha;
  homepageManager.inert = isBusy || !sha;
  [categoryFilter, seriesFilter, visibilityFilter].forEach(select => { select.disabled = isBusy || !sha; });
}

async function api(options, path = "/admin/api/articles") {
  const response = await fetch(path, { ...options, cache: "no-store" });
  if (response.redirected) throw new Error("Phiên đăng nhập đã hết hạn. Hãy tải lại trang và đăng nhập.");
  const data = await response.json().catch(() => { throw new Error("Máy chủ trả về dữ liệu không hợp lệ."); });
  if (!response.ok) throw new Error(data.error || "Không thể hoàn tất yêu cầu.");
  return data;
}

async function mayLeave() {
  if (!dirty) return true;
  const dialog = document.getElementById("leave-dialog");
  const choice = await new Promise(resolve => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue), { once: true });
    dialog.returnValue = "stay";
    dialog.showModal();
  });
  return choice === "discard" && await discardChanges();
}

for (const [id, value] of [["leave-stay", "stay"], ["leave-discard", "discard"]]) {
  document.getElementById(id).addEventListener("click", () => document.getElementById("leave-dialog").close(value));
}

async function discardChanges() {
  setBusy(true);
  clearTimeout(draftTimer);
  draftSyncBlocked = true;
  try {
    if (draftSync) await draftSync;
    if (initialDraft) {
      let restored = { ...initialDraft, version: currentDraft.version };
      if (!localStorageMode) {
        const result = await api({ method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(restored) }, "/admin/api/drafts");
        restored = { ...result.draft, unsynced: false };
      }
      currentDraft = restored;
      if (!saveLocalDraft(restored)) throw new Error("Không thể khôi phục bản nháp trên trình duyệt.");
      drafts.set(restored.id, restored);
    } else {
      if (!localStorageMode) {
        await api({ method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: currentDraft.id, version: currentDraft.version }) }, "/admin/api/drafts");
      }
      if (!removeLocalDraft(currentDraft.id)) throw new Error("Không thể xóa bản nháp tự lưu trên trình duyệt.");
      drafts.delete(currentDraft.id);
    }
    dirty = false;
    return true;
  } catch (error) {
    if (!localStorageMode) retryDraft.hidden = false;
    message(`Không thể hủy thay đổi: ${error.message} Hãy kiểm tra kết nối hoặc xung đột trước khi rời đi.`, "error");
    return false;
  } finally {
    setBusy(false);
  }
}

document.querySelectorAll('a[href="/"]').forEach(link => link.addEventListener("click", async event => {
  if (editorView.hidden || !dirty || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (await mayLeave()) {
    dirty = false;
    location.assign(link.href);
  }
}));

document.getElementById("logout").addEventListener("click", async () => {
  if (busy || (!editorView.hidden && !await mayLeave())) return;
  setBusy(true);
  try {
    await api({ method: "POST" }, "/admin/api/logout");
    dirty = false;
    location.assign("/admin/login.html");
  } catch (error) {
    message(`Không thể đăng xuất: ${error.message}`, "error");
    setBusy(false);
  }
});

function visibilityReasons(article) {
  if (!visibilityState) return [];
  const reasons = [];
  if (visibilityState.articles.includes(article.id)) reasons.push("Đã ẩn riêng");
  if (visibilityState.categories.includes(article.category)) reasons.push("Ẩn do chủ đề");
  if (article.kind === "lesson" && visibilityState.series.includes(article.series)) reasons.push("Ẩn do series");
  return reasons;
}

function updateLibraryFilters() {
  const filters = [
    { select: categoryFilter, label: "Tất cả chủ đề", values: articles.map(article => article.category) },
    { select: seriesFilter, label: "Tất cả series", values: articles.filter(article => article.kind === "lesson").map(article => article.series) }
  ];
  for (const { select, label, values } of filters) {
    const selected = select.value;
    const options = [...new Set(values)].sort((a, b) => a.localeCompare(b, "vi"));
    select.replaceChildren(new Option(label, ""), ...options.map(value => new Option(value, value)));
    select.value = options.includes(selected) ? selected : "";
  }
}

function renderList() {
  list.replaceChildren();
  const query = search.value.trim().toLocaleLowerCase("vi");
  const visible = articles.filter(article => {
    const hidden = visibilityReasons(article).length > 0;
    return `${article.title} ${article.category} ${article.series || ""}`.toLocaleLowerCase("vi").includes(query) &&
      (!categoryFilter.value || article.category === categoryFilter.value) &&
      (!seriesFilter.value || (article.kind === "lesson" && article.series === seriesFilter.value)) &&
      (!visibilityFilter.value || (visibilityFilter.value === "hidden" ? hidden : !hidden));
  });
  document.getElementById("article-count").textContent = sha ? String(articles.length).padStart(2, "0") : "—";
  document.getElementById("list-count").textContent = sha ? visible.length : "—";
  noResults.hidden = !sha || visible.length > 0;
  for (const article of visible) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const icon = document.createElement("span");
    const category = document.createElement("span");
    const title = document.createElement("strong");
    const excerpt = document.createElement("span");
    const meta = document.createElement("span");
    button.type = "button";
    button.className = "article-open";
    icon.className = `list-icon list-${listColors[article.category] || "ai"}`;
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = article.symbol;
    category.className = "card-category";
    category.textContent = article.kind === "lesson" ? `Bài học · ${article.series}` : article.category;
    title.className = "card-title";
    title.textContent = article.title;
    excerpt.className = "card-excerpt";
    excerpt.textContent = article.excerpt;
    meta.className = "card-meta";
    meta.textContent = `${article.time}  ·  Chỉnh sửa ↗`;
    button.append(icon, category, title, excerpt, meta);
    if (visibilityState) {
      const reasons = visibilityReasons(article);
      if (reasons.length) {
        const visibilityLabel = document.createElement("span");
        visibilityLabel.className = "visibility-status";
        visibilityLabel.textContent = reasons.join(" · ");
        button.insertBefore(visibilityLabel, meta);
      }
    }
    button.addEventListener("click", () => navigateToArticle(article));
    item.append(button);
    if (visibilityState) item.append(visibilityButton("articles", article.id, visibilityState.articles.includes(article.id), article.kind === "lesson" ? `bài học ${article.title}` : `bài viết ${article.title}`));
    list.append(item);
  }
}

function visibilityButton(type, value, hidden, label) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "visibility-toggle";
  button.textContent = hidden ? "Hiện" : "Ẩn";
  button.setAttribute("aria-label", `${hidden ? "Hiện" : "Ẩn"} ${label}`);
  button.disabled = !sha;
  button.addEventListener("click", () => { void changeVisibility(type, value, !hidden); });
  return button;
}

function renderVisibility() {
  const groups = [
    { type: "categories", target: document.getElementById("visibility-categories"), label: "chủ đề", values: [...new Set([...Object.keys(listColors), ...articles.map(article => article.category), ...visibilityState.categories])] },
    { type: "series", target: document.getElementById("visibility-series"), label: "series", values: [...new Set([...articles.filter(article => article.kind === "lesson").map(article => article.series), ...visibilityState.series])] }
  ];
  for (const group of groups) {
    group.target.replaceChildren();
    if (!group.values.length) {
      const empty = document.createElement("p");
      empty.className = "hint";
      empty.textContent = "Chưa có nội dung.";
      group.target.append(empty);
    }
    for (const value of group.values.sort((a, b) => a.localeCompare(b, "vi"))) {
      const row = document.createElement("div");
      row.className = "visibility-row";
      const name = document.createElement("span");
      const hidden = visibilityState[group.type].includes(value);
      name.textContent = `${value}${hidden ? " · Đã ẩn" : ""}`;
      row.append(name, visibilityButton(group.type, value, hidden, `${group.label} ${value}`));
      group.target.append(row);
    }
  }
}

function renderHomepageSelection() {
  homepageList.replaceChildren();
  for (const article of articles.filter(item => item.kind !== "lesson")) {
    const label = document.createElement("label");
    const checkbox = document.createElement("input");
    const text = document.createElement("span");
    label.className = "homepage-option";
    checkbox.type = "checkbox";
    checkbox.value = article.id;
    checkbox.checked = homepageSelection.includes(article.id);
    text.textContent = `${article.title}${visibilityReasons(article).length ? " · Đang ẩn" : ""}`;
    checkbox.addEventListener("change", () => {
      if (checkbox.checked && homepageSelection.length >= 5) {
        checkbox.checked = false;
        document.getElementById("homepage-count").textContent = "Chỉ có thể chọn tối đa 5 bài viết.";
        return;
      }
      homepageSelection = checkbox.checked
        ? [...homepageSelection, article.id]
        : homepageSelection.filter(id => id !== article.id);
      document.getElementById("homepage-count").textContent = `Đã chọn ${homepageSelection.length}/5 bài viết.`;
    });
    label.append(checkbox, text);
    homepageList.append(label);
  }
  document.getElementById("homepage-count").textContent = `Đã chọn ${homepageSelection.length}/5 bài viết.`;
}

document.getElementById("save-series-topic").addEventListener("click", async () => {
  if (busy || !sha) return;
  const series = seriesTopicSeries.value;
  const lessonTopic = seriesTopicValue.value;
  if (!series || !lessonTopic) {
    message("Hãy chọn series và chủ đề bài học.", "error");
    return;
  }
  setBusy(true);
  message("Đang cập nhật chủ đề cả series…");
  try {
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sha, series, lessonTopic }) }, "/admin/api/series-topic");
    sha = result.sha;
    for (const article of articles) {
      if (article.kind === "lesson" && article.series === series) article.lessonTopic = lessonTopic;
    }
    message(localStorageMode ? "Đã cập nhật toàn bộ bài học trên máy." : "Đã lưu toàn bộ bài học vào GitHub. Website cập nhật sau khi Cloudflare triển khai.", "success", "Đã đổi chủ đề series");
  } catch (error) {
    message(`Không đổi được chủ đề: ${error.message} Hãy tải lại danh sách trước khi thử lại.`, "error");
  } finally {
    setBusy(false);
  }
});

document.getElementById("save-course-description").addEventListener("click", async () => {
  if (busy || !sha) return;
  if (!courseDescriptionSeries.value) {
    message("Hãy chọn khóa học.", "error");
    return;
  }
  setBusy(true);
  message("Đang lưu giới thiệu khóa học…");
  try {
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
      sha, series: courseDescriptionSeries.value, description: courseDescription.value
    }) }, "/admin/api/course-description");
    sha = result.sha;
    courseDescriptions = result.courseDescriptions;
    updateSelectedCourseDescription();
    message(localStorageMode ? "Đã cập nhật trên máy. Tải lại website để xem." : "Đã lưu vào GitHub. Website cập nhật sau khi Cloudflare triển khai.", "success", "Đã lưu giới thiệu");
  } catch (error) {
    message(`Không lưu được giới thiệu: ${error.message} Hãy tải lại danh sách trước khi thử lại.`, "error");
  } finally {
    setBusy(false);
  }
});

document.getElementById("save-homepage").addEventListener("click", async () => {
  if (busy || !sha) return;
  setBusy(true);
  message("Đang lưu lựa chọn trang chủ…");
  try {
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sha, selected: homepageSelection }) }, "/admin/api/homepage");
    sha = result.sha;
    homepageSelection = result.homepageSelection;
    renderHomepageSelection();
    message(localStorageMode ? "Đã cập nhật trên máy. Tải lại website để xem." : "Đã lưu vào GitHub. Website cập nhật sau khi Cloudflare triển khai.", "success", "Đã cập nhật trang chủ");
  } catch (error) {
    message(`Không lưu được lựa chọn: ${error.message} Hãy tải lại danh sách trước khi thử lại.`, "error");
  } finally {
    setBusy(false);
  }
});

async function changeVisibility(type, value, hidden) {
  if (busy || !sha) return;
  setBusy(true);
  message("Đang cập nhật trạng thái hiển thị…");
  try {
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sha, type, value, hidden }) }, "/admin/api/visibility");
    sha = result.sha;
    visibilityState = result.visibility;
    renderList();
    renderVisibility();
    renderHomepageSelection();
    message(localStorageMode ? "Đã cập nhật trên máy. Tải lại website để xem." : "Đã lưu vào GitHub. Website cập nhật sau khi Cloudflare triển khai.", "success", "Đã cập nhật hiển thị");
  } catch (error) {
    message(`Không cập nhật được trạng thái hiển thị: ${error.message} Hãy tải lại danh sách trước khi thử lại.`, "error");
  } finally {
    setBusy(false);
  }
}

async function openArticle(article = null, recovered = null) {
  if (busy) return;
  setBusy(true);
  unlockDraft();
  const draftId = recovered?.id || crypto.randomUUID();
  const locked = await acquireDraftLock(draftId);
  setBusy(false);
  if (!locked) {
    history.replaceState(null, "", libraryUrl());
    showLibrary();
    message("Bản nháp đang được mở ở tab khác. Hãy đóng tab đó trước khi tiếp tục.", "error");
    return;
  }
  saveNotice.hidden = true;
  form.reset();
  libraryView.hidden = true;
  editorView.hidden = false;
  currentEditorUrl = location.href;
  originalId = recovered ? recovered.originalId : (article ? article.id : null);
  idEdited = recovered ? recovered.idEdited : Boolean(article);
  editSha = recovered ? recovered.baseSha : sha;
  currentDraft = recovered ? { ...recovered } : { id: draftId, version: 0 };
  initialDraft = recovered ? { ...recovered, article: { ...recovered.article } } : null;
  draftSequence = 0;
  draftSyncBlocked = false;
  retryDraft.hidden = true;
  dirty = false;
  draftLabel.textContent = article ? (localStorageMode ? "Đã tải từ máy" : "Đã tải từ GitHub") : "Bài viết mới";
  heading.textContent = article ? "Chỉnh sửa bài viết" : "Bài viết mới";
  field("id").readOnly = Boolean(originalId);
  field("image").value = article?.image || "";
  field("imageAlt").value = article?.imageAlt || "";
  imageDescription.value = article?.imageAlt || "";
  imageChoice.value = article?.image || "";
  if (!imageStatus.classList.contains("error")) imageStatus.textContent = "";
  updateCoverInfo();
  updateImagePreview();
  if (article) {
    for (const name of ["title", "id", "category", "excerpt", "body"]) field(name).value = article[name];
    field("minutes").value = parseInt(article.time, 10);
    restoreLessonFields(article);
  } else {
    field("body").value = "<p>Nội dung bài viết...</p>\n\n<h3>Tiêu đề mục</h3>\n<p>Nội dung tiếp theo...</p>";
  }
  if (recovered) {
    for (const name of ["title", "id", "excerpt", "minutes", "body", "image", "imageAlt"]) field(name).value = recovered.article[name];
    field("category").value = addCategoryOption(recovered.article.category);
    restoreLessonFields({ ...recovered.article, lessonTopic: recovered.article.lessonTopic ?? article?.lessonTopic });
    imageChoice.value = recovered.imageChoice || "";
    imageDescription.value = recovered.imageDescription || "";
    document.getElementById("new-category").value = recovered.pendingCategory || "";
    document.querySelector(".add-topic").open = Boolean(recovered.pendingCategory);
    updateCoverInfo();
    updateImagePreview();
    updateDraftLabel(recovered.unsynced ? "Đã khôi phục nháp trên máy · chưa đồng bộ" : "Đã khôi phục bản nháp");
    if (!localStorageMode && recovered.unsynced) draftTimer = setTimeout(() => { void syncDraft(); }, 1200);
  }
  updateLessonFields();
  document.getElementById("editor-status").textContent = "";
  if (recovered && !sha) message("Không tải được thư viện bài viết. Bạn vẫn có thể sao chép hoặc tiếp tục sửa bản nháp; hãy kết nối lại trước khi lưu bài.", "error");
  else if (recovered && recovered.baseSha !== sha) message("Tệp bài viết đã thay đổi từ khi tạo bản nháp. Hãy sao chép nội dung và kiểm tra phiên bản mới trước khi lưu.", "error");
  if (recovered && originalId && !article && sha) message("Bài gốc không còn trong thư viện. Hãy sao chép nội dung bản nháp trước khi tiếp tục.", "error");
  if (draftRecoveryWarning) {
    const existing = document.getElementById("editor-status").textContent;
    message(existing ? `${existing} ${draftRecoveryWarning}` : draftRecoveryWarning, "error");
    draftRecoveryWarning = "";
  }
  if (!navigator.locks) {
    const warning = "Trình duyệt không hỗ trợ khóa bản nháp giữa các tab. Không mở cùng một bản nháp trong nhiều tab.";
    const existing = document.getElementById("editor-status").textContent;
    message(existing ? `${existing} ${warning}` : warning, "error");
  }
  resizeBody();
  window.scrollTo({ top: 0, behavior: "instant" });
  field("title").focus({ preventScroll: true });
}

function libraryUrl() {
  const url = new URL(location.href);
  url.searchParams.delete("sua");
  url.searchParams.delete("moi");
  url.searchParams.delete("nhap");
  url.hash = "thu-vien";
  return url.href;
}

function showLibrary() {
  unlockDraft();
  dirty = false;
  editorView.hidden = true;
  libraryView.hidden = false;
  const workspaceTop = document.getElementById("thu-vien").getBoundingClientRect().top + window.scrollY;
  const topbarHeight = document.querySelector(".topbar").getBoundingClientRect().height;
  window.scrollTo({ top: workspaceTop - topbarHeight - 8, behavior: "instant" });
}

function navigateToArticle(article = null) {
  const url = new URL(libraryUrl());
  url.hash = "";
  if (article) url.searchParams.set("sua", article.id);
  else url.searchParams.set("moi", "1");
  history.pushState(null, "", url);
  void openArticle(article);
}

function navigateToDraft(draft) {
  const url = new URL(libraryUrl());
  url.hash = "";
  url.searchParams.set("nhap", draft.id);
  history.pushState(null, "", url);
  void openArticle(draft.originalId ? articles.find(item => item.id === draft.originalId) : null, draft);
}

async function returnToLibrary() {
  if (busy || !await mayLeave()) return;
  history.replaceState(null, "", libraryUrl());
  showLibrary();
  renderDrafts();
}

function syncRoute() {
  const url = new URL(location.href);
  const draftId = url.searchParams.get("nhap");
  const id = url.searchParams.get("sua");
  if (draftId) {
    const draft = drafts.get(draftId);
    if (draft) void openArticle(draft.originalId ? articles.find(item => item.id === draft.originalId) : null, draft);
    else {
      history.replaceState(null, "", libraryUrl());
      showLibrary();
      message("Không tìm thấy bản nháp. Hãy kiểm tra kết nối hoặc danh sách bản nháp.", "error");
    }
  } else if (id || url.searchParams.get("moi") === "1") {
    const article = id ? articles.find(item => item.id === id) : null;
    if (id && !article) {
      history.replaceState(null, "", libraryUrl());
      showLibrary();
      message("Không tìm thấy bài viết cần chỉnh sửa.", "error");
    } else void openArticle(article);
  } else showLibrary();
}

window.addEventListener("popstate", async () => {
  if (!editorView.hidden && location.href !== currentEditorUrl) {
    const destination = location.href;
    history.pushState(null, "", currentEditorUrl);
    if (busy || !await mayLeave()) return;
    history.replaceState(null, "", destination);
  }
  if (sha || (draftScope && new URL(location.href).searchParams.has("nhap"))) syncRoute();
  else {
    showLibrary();
    message("Không tải được danh sách bài viết. Hãy bấm Tải lại.", "error");
  }
});
backToLibrary.addEventListener("click", () => { void returnToLibrary(); });
document.getElementById("library-link").addEventListener("click", event => {
  if (!editorView.hidden) {
    event.preventDefault();
    void returnToLibrary();
  }
});

async function loadArticles() {
  setBusy(true);
  try {
    const data = await api();
    if (!data.visibility || !["articles", "categories", "series"].every(key => Array.isArray(data.visibility[key]))) throw new Error("Không tải được trạng thái hiển thị.");
    if (!Array.isArray(data.homepageSelection)) throw new Error("Không tải được lựa chọn trang chủ.");
    if (!Array.isArray(data.courseDescriptions)) throw new Error("Không tải được giới thiệu khóa học.");
    articles = data.articles;
    sha = data.sha;
    visibilityState = data.visibility;
    homepageSelection = data.homepageSelection;
    courseDescriptions = data.courseDescriptions;
    updateLibraryFilters();
    for (const article of articles) addCategoryOption(article.category);
    updateSeriesOptions();
    localStorageMode = data.storage === "local";
    draftScope = localStorageMode ? "local" : (data.draftScope || "");
    imageManager.hidden = !localStorageMode;
    field("image").disabled = !localStorageMode;
    field("imageAlt").disabled = !localStorageMode;
    if (localStorageMode) {
      try {
        await loadImages();
        imageStatus.className = "hint";
        imageStatus.textContent = "";
      } catch (error) {
        imageStatus.className = "hint error";
        imageStatus.textContent = `Không tải được thư viện ảnh: ${error.message}`;
      }
    }
    document.getElementById("storage-heading").textContent = localStorageMode ? "Chế độ local" : "Kết nối với GitHub";
    document.getElementById("storage-description").textContent = localStorageMode ? "Bài viết được lưu trực tiếp vào index.html trên máy." : "Bài viết được lưu trong kho mã nguồn của bạn.";
    document.getElementById("storage-footer").textContent = localStorageMode ? "Bài viết sẽ được lưu vào index.html trên máy; tải lại website để xem." : "Bài viết sẽ được lưu vào GitHub và hiển thị sau khi Cloudflare triển khai xong.";
    renderList();
    renderVisibility();
    renderHomepageSelection();
    message(`Đã tải ${articles.length} bài viết ${localStorageMode ? "từ máy" : "từ GitHub"}.`);
  } catch (error) {
    sha = null;
    try {
      const session = await api({}, "/admin/api/session");
      localStorageMode = session.storage === "local";
      draftScope = localStorageMode ? "local" : (session.draftScope || "");
    } catch (sessionError) {
      console.warn("Không xác định được tài khoản để khôi phục bản nháp:", sessionError);
    }
    renderList();
    message(error.message, "error");
  } finally {
    setBusy(false);
  }
}

function createArticle() { navigateToArticle(); }
create.addEventListener("click", createArticle);
createFromLibrary.addEventListener("click", createArticle);
refresh.addEventListener("click", async () => {
  await loadArticles();
  if (sha) await loadDrafts();
});
search.addEventListener("input", renderList);
[categoryFilter, seriesFilter, visibilityFilter].forEach(select => select.addEventListener("change", renderList));
imageChoice.addEventListener("change", () => { updateImagePreview(); markDirty(); });
imageDescription.addEventListener("input", markDirty);
document.getElementById("upload-image").addEventListener("click", async () => {
  const file = imageUpload.files[0];
  if (!file) {
    imageStatus.className = "hint error";
    imageStatus.textContent = "Hãy chọn một tệp ảnh.";
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    imageStatus.className = "hint error";
    imageStatus.textContent = "Ảnh vượt quá 5 MB.";
    return;
  }
  setBusy(true);
  imageStatus.className = "hint";
  imageStatus.textContent = "Đang tải ảnh lên…";
  try {
    const url = `/admin/api/images?${new URLSearchParams({ name: file.name })}`;
    const result = await imageApi({ url, method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: file });
    imageUpload.value = "";
    try {
      await loadImages(result.image);
      markDirty();
      imageStatus.textContent = "Đã lưu ảnh trên máy. Chọn cách sử dụng và lưu bài viết.";
    } catch (error) {
      imageStatus.className = "hint error";
      imageStatus.textContent = `Đã lưu ${result.image}, nhưng không tải lại được thư viện: ${error.message}`;
    }
  } catch (error) {
    imageStatus.className = "hint error";
    imageStatus.textContent = `Không tải được ảnh: ${error.message}`;
  } finally {
    setBusy(false);
  }
});
document.getElementById("set-cover").addEventListener("click", () => {
  if (!imageChoice.value) {
    imageStatus.className = "hint error";
    imageStatus.textContent = "Hãy chọn ảnh trong thư viện.";
    return;
  }
  field("image").value = imageChoice.value;
  field("imageAlt").value = imageDescription.value.trim();
  updateCoverInfo();
  markDirty();
  imageStatus.className = "hint";
  imageStatus.textContent = "Đã chọn ảnh bìa. Hãy lưu bài viết.";
});
document.getElementById("remove-cover").addEventListener("click", () => {
  field("image").value = "";
  field("imageAlt").value = "";
  updateCoverInfo();
  markDirty();
  imageStatus.className = "hint";
  imageStatus.textContent = "Đã bỏ ảnh bìa. Hãy lưu bài viết.";
});
document.getElementById("insert-image").addEventListener("click", () => {
  if (!imageChoice.value) {
    imageStatus.className = "hint error";
    imageStatus.textContent = "Hãy chọn ảnh trong thư viện.";
    return;
  }
  const alt = imageDescription.value.trim().replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  bodyField.setRangeText(`<img src="${imageChoice.value}" alt="${alt}" />`, bodyField.selectionStart, bodyField.selectionEnd, "end");
  resizeBody();
  markDirty();
  bodyField.focus({ preventScroll: true });
  keepCaretVisible();
  imageStatus.className = "hint";
  imageStatus.textContent = "Đã chèn ảnh vào nội dung. Hãy lưu bài viết.";
});
form.addEventListener("input", event => {
  if (imageManager.contains(event.target)) return;
  if (event.target === bodyField) {
    resizeBody();
    keepCaretVisible();
  }
  if (event.target === field("id")) idEdited = true;
  if (!originalId && !idEdited && event.target === field("title")) {
    field("id").value = field("title").value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/g, "d").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80).replace(/-+$/g, "");
  }
  markDirty();
});
window.addEventListener("beforeunload", event => {
  if (dirty) event.preventDefault();
});

document.querySelectorAll("[data-tag]").forEach(button => button.addEventListener("click", () => {
  const tag = button.dataset.tag;
  const start = bodyField.selectionStart;
  const end = bodyField.selectionEnd;
  const selection = bodyField.value.slice(start, end);
  const inserted = tag === "ul" ? `<ul>\n  <li>${selection || "Nội dung"}</li>\n</ul>` : `<${tag}>${selection || "Nội dung"}</${tag}>`;
  bodyField.setRangeText(inserted, start, end, "end");
  resizeBody();
  markDirty();
  bodyField.focus({ preventScroll: true });
  keepCaretVisible();
}));

function resizeBody() {
  if (editorView.hidden) return;
  const scrollTop = window.scrollY;
  bodyField.style.height = "auto";
  const style = getComputedStyle(bodyField);
  const borderHeight = parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
  bodyField.style.height = `${bodyField.scrollHeight + borderHeight}px`;
  bodyField.scrollTop = 0;
  window.scrollTo({ top: scrollTop, behavior: "instant" });
}

function keepCaretVisible() {
  const style = getComputedStyle(bodyField);
  // Mirror the wrapped text to locate the caret above the sticky action bar.
  const mirror = document.createElement("div");
  Object.assign(mirror.style, {
    position: "absolute", visibility: "hidden", top: "0", left: "-9999px",
    boxSizing: style.boxSizing, width: `${bodyField.getBoundingClientRect().width}px`,
    font: style.font, lineHeight: style.lineHeight, letterSpacing: style.letterSpacing,
    wordSpacing: style.wordSpacing, textIndent: style.textIndent, tabSize: style.tabSize,
    padding: style.padding, border: style.border, whiteSpace: "pre-wrap", overflowWrap: "break-word"
  });
  mirror.textContent = bodyField.value.slice(0, bodyField.selectionEnd);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  mirror.append(marker);
  document.body.append(mirror);
  const caretTop = bodyField.getBoundingClientRect().top + marker.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
  const caretBottom = caretTop + parseFloat(style.lineHeight);
  mirror.remove();
  const top = document.querySelector(".topbar").getBoundingClientRect().bottom + 8;
  const bottom = Math.min(window.innerHeight, document.querySelector(".form-footer").getBoundingClientRect().top) - 8;
  if (caretBottom > bottom) window.scrollBy({ top: caretBottom - bottom, behavior: "instant" });
  else if (caretTop < top) window.scrollBy({ top: caretTop - top, behavior: "instant" });
}

function validateForm() {
  if (form.checkValidity()) return true;
  form.reportValidity();
  return false;
}

window.addEventListener("resize", resizeBody);
bodyField.addEventListener("keyup", event => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) keepCaretVisible();
});

async function openPreview() {
  if (!sha || !validateForm()) return;
  const previewWindow = window.open("", "_blank");
  if (!previewWindow) {
    message("Không thể mở tab xem trước. Hãy cho phép cửa sổ bật lên rồi thử lại.", "error");
    return;
  }
  previewWindow.document.title = "Đang chuẩn bị bản xem trước…";
  previewWindow.document.body.textContent = "Đang chuẩn bị bản xem trước…";
  const article = Object.fromEntries(new FormData(form));
  article.image = field("image").value;
  article.imageAlt = field("imageAlt").value;
  setBusy(true);
  message("Đang chuẩn bị bản xem trước…");
  try {
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ article }) }, "/admin/api/preview");
    if (previewWindow.closed) throw new Error("Tab xem trước đã bị đóng.");
    previewWindow.sessionStorage.setItem("phineas-article-preview", JSON.stringify(result.article));
    previewWindow.sessionStorage.setItem("phineas-preview-sanitized", result.sanitized ? "1" : "0");
    previewWindow.opener = null;
    previewWindow.location.replace(`/?${new URLSearchParams({ "bai-viet": result.article.id, "xem-truoc": "1" })}`);
    message("Đã mở tab xem trước; thay đổi chưa được lưu.");
  } catch (error) {
    if (!previewWindow.closed) previewWindow.close();
    message(`Không thể xem trước: ${error.message}`, "error");
  } finally {
    setBusy(false);
  }
}
previewButton.addEventListener("click", openPreview);

saveDraft.addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  draftSyncBlocked = false;
  retryDraft.hidden = true;
  try {
    persistDraft();
    clearTimeout(draftTimer);
    if (!localStorageMode && !await syncDraft()) return;
    if (localStorageMode && !localBackupOk) return;
    history.replaceState(null, "", libraryUrl());
    showLibrary();
    renderDrafts();
    message(localStorageMode ? "Bản nháp được lưu trên trình duyệt này." : "Bản nháp đã được đồng bộ qua Cloudflare.", "success", "Đã lưu bản nháp");
  } finally {
    setBusy(false);
  }
});

async function saveCurrentArticle() {
  if (!sha || !validateForm()) return false;
  const article = Object.fromEntries(new FormData(form));
  setBusy(true);
  message(localStorageMode ? "Đang lưu bài viết trên máy…" : "Đang tạo commit trên GitHub…");
  try {
    clearTimeout(draftTimer);
    if (!localStorageMode) await syncDraft();
    const result = await api({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sha: editSha, originalId, article }) });
    dirty = false;
    let draftWarning = "";
    try {
      if (!localStorageMode && draftSyncBlocked) throw new Error("Bản nháp chưa đồng bộ; hãy kiểm tra và xóa bản nháp cũ trong thư viện.");
      if (!localStorageMode && currentDraft.version > 0) {
        await api({ method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: currentDraft.id, version: currentDraft.version }) }, "/admin/api/drafts");
      }
      if (!removeLocalDraft(currentDraft.id)) throw new Error("Không xóa được bản nháp trên trình duyệt.");
      drafts.delete(currentDraft.id);
    } catch (error) {
      draftWarning = ` ${error.message}`;
    }
    sha = null;
    await loadArticles();
    if (sha) {
      history.replaceState(null, "", libraryUrl());
      showLibrary();
      renderDrafts();
      message(`${localStorageMode ? "Đã lưu vào index.html trên máy. Tải lại website để xem." : "Đã lưu vào GitHub. Cloudflare cần hoàn tất triển khai trước khi website cập nhật."}${result.sanitized ? " Một số thẻ hoặc thuộc tính không được hỗ trợ đã bị loại bỏ." : ""}${draftWarning}`, "success", article.kind === "lesson" ? "Đã lưu bài học" : "Đã lưu bài viết");
    } else message(`${localStorageMode ? "Đã lưu trên máy" : "Đã lưu vào GitHub"} nhưng không tải lại được danh sách. Hãy quay lại thư viện và bấm Tải lại; không lưu lại bài này.${draftWarning}`, "error");
    return true;
  } catch (error) {
    message(`${error.message} ${localStorageMode ? "Hãy kiểm tra tệp trên máy" : "Hãy kiểm tra GitHub"} hoặc quay lại thư viện và bấm Tải lại trước khi thử lưu lại.`, "error");
    return false;
  } finally {
    setBusy(false);
  }
}
form.addEventListener("submit", event => {
  event.preventDefault();
  void saveCurrentArticle();
});

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeToggle.setAttribute("aria-label", theme === "dark" ? "Chuyển sang giao diện sáng" : "Chuyển sang giao diện tối");
  themeToggle.innerHTML = theme === "dark"
    ? '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42"/></svg>'
    : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 14.1A8.5 8.5 0 0 1 9.9 3.5a8.5 8.5 0 1 0 10.6 10.6Z"/></svg>';
}
let savedTheme;
try { savedTheme = localStorage.getItem("phineas-theme"); } catch (error) { console.warn("Không thể đọc tùy chọn giao diện:", error); }
setTheme(savedTheme === "light" || savedTheme === "dark" ? savedTheme : (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
themeToggle.addEventListener("click", () => {
  const theme = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  setTheme(theme);
  try { localStorage.setItem("phineas-theme", theme); } catch (error) { console.warn("Không thể lưu tùy chọn giao diện:", error); }
});

setBusy(false);
loadArticles().then(async () => {
  if (draftScope) await loadDrafts();
  const url = new URL(location.href);
  if (url.searchParams.has("nhap") || (sha && (url.searchParams.has("sua") || url.searchParams.get("moi") === "1"))) syncRoute();
});
