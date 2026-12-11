import sanitizeHtml from "sanitize-html";

const START = "    // ARTICLE_DATA_START";
const END = "    // ARTICLE_DATA_END";
export const imagePathPattern = /^images\/[a-z0-9][a-z0-9._-]{0,150}\.(?:png|jpe?g|gif|webp)$/i;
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
    article: { id, category, ...(previous ? { color: previous.color, symbol: previous.symbol } : (Object.hasOwn(styles, category) ? styles[category] : styles["Ứng dụng"])), ...(image ? { image, imageAlt: imageAlt || "" } : {}), time: `${minutes} phút đọc`, title, excerpt, body },
    sanitized: body !== source
  };
}
