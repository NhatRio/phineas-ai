import { copyFile, mkdir, readdir, unlink } from "node:fs/promises";
import { darkLogoImagePath, faviconImagePath, heroImagePath, imagePathPattern, logoImagePath } from "../src/articles.js";

await mkdir("dist/admin", { recursive: true });
await mkdir("dist/images", { recursive: true });
const images = (await readdir("images", { withFileTypes: true }))
  .filter(entry => entry.isFile() && imagePathPattern.test(`images/${entry.name}`))
  .map(entry => entry.name);
const builtImages = await readdir("dist/images", { withFileTypes: true });
await Promise.all([
  copyFile("index.html", "dist/index.html"),
  copyFile(heroImagePath, `dist/${heroImagePath}`),
  copyFile(logoImagePath, `dist/${logoImagePath}`),
  copyFile(darkLogoImagePath, `dist/${darkLogoImagePath}`),
  copyFile(faviconImagePath, `dist/${faviconImagePath}`),
  ...images.map(name => copyFile(`images/${name}`, `dist/images/${name}`)),
  ...builtImages.filter(entry => entry.isFile() && imagePathPattern.test(`images/${entry.name}`) && !images.includes(entry.name)).map(entry => unlink(`dist/images/${entry.name}`)),
  copyFile("admin/index.html", "dist/admin/index.html"),
  copyFile("admin/app.js", "dist/admin/app.js"),
  copyFile("admin/login.html", "dist/admin/login.html"),
  copyFile("admin/login.js", "dist/admin/login.js"),
  copyFile("admin/style.css", "dist/admin/style.css")
]);
