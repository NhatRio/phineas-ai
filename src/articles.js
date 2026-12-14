import sanitizeHtml from "sanitize-html";

const START = "    // ARTICLE_DATA_START";
const END = "    // ARTICLE_DATA_END";
const VISIBILITY_START = "    // VISIBILITY_DATA_START";
const VISIBILITY_END = "    // VISIBILITY_DATA_END";
const HOMEPAGE_START = "    // HOMEPAGE_DATA_START";
const HOMEPAGE_END = "    // HOMEPAGE_DATA_END";
export const defaultCategories = ["AI căn bản", "Dữ liệu", "Doanh nghiệp", "Ứng dụng"];
export const imagePathPattern = /^images\/[a-z0-9][a-z0-9._-]{0,150}\.(?:png|jpe?g|gif|webp)$/i;
export const heroImagePath = "images/ai_technology_banner.svg";
export const logoImagePath = "images/tech2do-logo.svg";
export const faviconImagePath = "images/favicon.svg";
const styles = {
  "AI căn bản": { color: "sage", symbol: "✳" },
  "Dữ liệu": { color: "yellow", symbol: "◒" },
  "Doanh nghiệp": { color: "peach", symbol: "↗" },
  "Ứng dụng": { color: "blue", symbol: "✦" }
};

function findBlock(html) {
  const starts = [...html.matchAll(/^    \/\/ ARTICLE_DATA_START\r?$/gm)];
  const ends = [...html.matchAll(/^    \/\/ ARTICLE_DATA_END\r?$/gm)];
  if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) {
    throw new Error("Không tìm thấy khối dữ liệu bài viết hợp lệ trong index.html.");
  }
  return { start: starts[0].index, end: ends[0].index };
}

export function readArticles(html) {
  const { start, end } = findBlock(html);
  const block = html.slice(start + START.length, end).trim();
  const match = /^const articles = ([\s\S]*);$/.exec(block);
  if (!match) throw new Error("Khối dữ liệu bài viết không đúng định dạng.");
  const articles = JSON.parse(match[1]);
  if (!Array.isArray(articles)) throw new Error("Dữ liệu bài viết không phải danh sách.");
  return articles;
}

export function writeArticles(html, articles) {
  const { start, end } = findBlock(html);
  const newline = html.includes("\r\n") ? "\r\n" : "\n";
  const json = JSON.stringify(articles, null, 2).replace(/</g, "\\u003c").replace(/\n/g, newline);
  return html.slice(0, start) + START + newline + "    const articles = " + json + ";" + newline + html.slice(end);
}

function findVisibilityBlock(html) {
  const starts = [...html.matchAll(/^    \/\/ VISIBILITY_DATA_START\r?$/gm)];
  const ends = [...html.matchAll(/^    \/\/ VISIBILITY_DATA_END\r?$/gm)];
  if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) {
    throw new Error("Không tìm thấy khối trạng thái hiển thị hợp lệ trong index.html.");
  }
  return { start: starts[0].index, end: ends[0].index };
}

export function readVisibility(html) {
  const { start, end } = findVisibilityBlock(html);
  const block = html.slice(start + VISIBILITY_START.length, end).trim();
  const match = /^const visibility = ([\s\S]*);$/.exec(block);
  if (!match) throw new Error("Khối trạng thái hiển thị không đúng định dạng.");
  const visibility = JSON.parse(match[1]);
  if (!visibility || typeof visibility !== "object" || Array.isArray(visibility) ||
      Object.keys(visibility).length !== 3 ||
      !["articles", "categories", "series"].every(key => Array.isArray(visibility[key]) &&
        visibility[key].every(value => typeof value === "string" && value.length > 0 && value.length <= 80) &&
        new Set(visibility[key]).size === visibility[key].length)) {
    throw new Error("Dữ liệu trạng thái hiển thị không hợp lệ.");
  }
  return visibility;
}

export function updateVisibility(html, input) {
  if (!input || typeof input !== "object" || Array.isArray(input) ||
      !["articles", "categories", "series"].includes(input.type) ||
      typeof input.value !== "string" || typeof input.hidden !== "boolean") {
    throw new Error("Yêu cầu thay đổi hiển thị không hợp lệ.");
  }
  const visibility = readVisibility(html);
  const articles = readArticles(html);
  const exists = input.type === "articles" ? articles.some(article => article.id === input.value)
    : input.type === "categories" ? defaultCategories.includes(input.value) || articles.some(article => article.category === input.value)
      : articles.some(article => article.kind === "lesson" && article.series === input.value);
  if (!exists && !visibility[input.type].includes(input.value)) throw new Error("Không tìm thấy nội dung cần thay đổi hiển thị.");
  const selected = visibility[input.type];
  if (selected.includes(input.value) === input.hidden) return html;
  visibility[input.type] = input.hidden ? [...selected, input.value] : selected.filter(value => value !== input.value);
  const { start, end } = findVisibilityBlock(html);
  const newline = html.includes("\r\n") ? "\r\n" : "\n";
  const json = JSON.stringify(visibility).replace(/</g, "\\u003c");
  return html.slice(0, start) + VISIBILITY_START + newline + "    const visibility = " + json + ";" + newline + html.slice(end);
}

function findHomepageBlock(html) {
  const starts = [...html.matchAll(/^    \/\/ HOMEPAGE_DATA_START\r?$/gm)];
  const ends = [...html.matchAll(/^    \/\/ HOMEPAGE_DATA_END\r?$/gm)];
  if (starts.length !== 1 || ends.length !== 1 || starts[0].index >= ends[0].index) {
    throw new Error("Không tìm thấy khối lựa chọn trang chủ hợp lệ trong index.html.");
  }
  return { start: starts[0].index, end: ends[0].index };
}

export function readHomepageSelection(html) {
  const { start, end } = findHomepageBlock(html);
  const block = html.slice(start + HOMEPAGE_START.length, end).trim();
  const match = /^const homepageSelection = ([\s\S]*);$/.exec(block);
  if (!match) throw new Error("Khối lựa chọn trang chủ không đúng định dạng.");
  const selected = JSON.parse(match[1]);
  if (!Array.isArray(selected) || selected.length > 5 ||
      selected.some(id => typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 80) ||
      new Set(selected).size !== selected.length) {
    throw new Error("Dữ liệu lựa chọn trang chủ không hợp lệ.");
  }
  return selected;
}

export function updateHomepageSelection(html, selected) {
  if (!Array.isArray(selected) || selected.length > 5 ||
      selected.some(id => typeof id !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length > 80) ||
      new Set(selected).size !== selected.length) {
    throw new Error("Hãy chọn tối đa 5 bài viết khác nhau.");
  }
  const articles = readArticles(html);
  if (selected.some(id => !articles.some(article => article.id === id && article.kind !== "lesson"))) {
    throw new Error("Chỉ có thể chọn bài viết kiến thức hiện có.");
  }
  if (JSON.stringify(readHomepageSelection(html)) === JSON.stringify(selected)) return html;
  const { start, end } = findHomepageBlock(html);
  const newline = html.includes("\r\n") ? "\r\n" : "\n";
  return html.slice(0, start) + HOMEPAGE_START + newline + "    const homepageSelection = " +
    JSON.stringify(selected).replace(/</g, "\\u003c") + ";" + newline + html.slice(end);
}

function requiredText(value, label, max) {
  if (typeof value !== "string" || !value.trim() || value.length > max) {
    throw new Error(`${label} phải có nội dung và không quá ${max} ký tự.`);
  }
  return value.trim();
}

export function prepareArticle(input, previous) {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Dữ liệu bài viết không hợp lệ.");
  const id = requiredText(input.id, "Đường dẫn", 80);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)) throw new Error("Đường dẫn chỉ được gồm chữ thường không dấu, số và dấu gạch ngang.");
  if (previous && previous.id !== id) throw new Error("Không thể thay đổi đường dẫn của bài viết đã tạo.");
  const category = requiredText(input.category, "Chủ đề", 50);
  if (/[\u0000-\u001f\u007f]/.test(category) || category.toLocaleLowerCase("vi") === "tất cả") throw new Error("Chủ đề không hợp lệ.");
  const kind = input.kind ?? previous?.kind ?? "article";
  if (kind !== "article" && kind !== "lesson") throw new Error("Loại nội dung không hợp lệ.");
  let lessonFields = {};
  if (kind === "lesson") {
    const series = requiredText(input.series ?? previous?.series, "Series", 80);
    if (/[\u0000-\u001f\u007f]/.test(series) || series.toLocaleLowerCase("vi") === "tất cả") throw new Error("Series không hợp lệ.");
    const lessonOrder = Number(input.lessonOrder ?? previous?.lessonOrder);
    if (!Number.isSafeInteger(lessonOrder) || lessonOrder < 1 || lessonOrder > 9999) throw new Error("Thứ tự bài học phải từ 1 đến 9999.");
    lessonFields = { kind, series, lessonOrder };
  }
  const title = requiredText(input.title, "Tiêu đề", 180);
  const excerpt = requiredText(input.excerpt, "Mô tả", 500);
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes < 1 || minutes > 180) throw new Error("Thời gian đọc phải từ 1 đến 180 phút.");
  const source = requiredText(input.body, "Nội dung", 50000);
  const body = sanitizeHtml(source, {
    allowedTags: ["p", "h2", "h3", "h4", "strong", "em", "ul", "ol", "li", "blockquote", "pre", "code", "a", "br", "img"],
    allowedAttributes: { a: ["href", "title"], img: ["src", "alt"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowProtocolRelative: false,
    exclusiveFilter: frame => frame.tag === "img" && !imagePathPattern.test(frame.attribs.src || "")
  });
  if (!sanitizeHtml(body, { allowedTags: [], allowedAttributes: {} }).trim()) throw new Error("Nội dung không có văn bản hợp lệ.");
  let image = previous?.image;
  let imageAlt = previous?.imageAlt;
  if (Object.hasOwn(input, "image")) {
    if (typeof input.image !== "string" || (input.image && !imagePathPattern.test(input.image))) throw new Error("Đường dẫn ảnh bìa không hợp lệ.");
    if (typeof input.imageAlt !== "string" || input.imageAlt.length > 500) throw new Error("Mô tả ảnh bìa không hợp lệ.");
    image = input.image;
    imageAlt = input.imageAlt.trim();
  }
  return {
    article: { id, category, ...lessonFields, ...(previous?.publishedAt ? { publishedAt: previous.publishedAt } : {}), ...(previous ? { color: previous.color, symbol: previous.symbol } : (Object.hasOwn(styles, category) ? styles[category] : styles["Ứng dụng"])), ...(image ? { image, imageAlt: imageAlt || "" } : {}), time: `${minutes} phút đọc`, title, excerpt, body },
    sanitized: body !== source
  };
}
