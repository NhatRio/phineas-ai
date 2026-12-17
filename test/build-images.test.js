import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rmdir, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

test("build sao chép ảnh được hỗ trợ và bỏ ảnh cũ không còn trong nguồn", async () => {
  const dir = await mkdtemp(join(tmpdir(), "phineas-build-test-"));
  const sourceFiles = ["index.html", "admin/index.html", "admin/app.js", "admin/login.html", "admin/login.js", "admin/style.css", "images/one.png", "images/two.webp", "images/ai_technology_banner.svg", "images/tech2do-logo.svg", "images/tech2do-logo-dark.svg", "images/favicon.svg"];
  const builtFiles = ["dist/index.html", "dist/admin/index.html", "dist/admin/app.js", "dist/admin/login.html", "dist/admin/login.js", "dist/admin/style.css", "dist/images/one.png", "dist/images/two.webp", "dist/images/ai_technology_banner.svg", "dist/images/tech2do-logo.svg", "dist/images/tech2do-logo-dark.svg", "dist/images/favicon.svg"];
  try {
    await mkdir(join(dir, "admin"));
    await mkdir(join(dir, "images"));
    await mkdir(join(dir, "dist", "images"), { recursive: true });
    for (const name of sourceFiles) await writeFile(join(dir, name), name);
    await writeFile(join(dir, "dist", "images", "old.jpg"), "old");
    await promisify(execFile)(process.execPath, [fileURLToPath(new URL("../scripts/build.mjs", import.meta.url))], { cwd: dir });
    assert.equal(await readFile(join(dir, "dist", "images", "one.png"), "utf8"), "images/one.png");
    assert.equal(await readFile(join(dir, "dist", "images", "two.webp"), "utf8"), "images/two.webp");
    assert.equal(await readFile(join(dir, "dist", "images", "ai_technology_banner.svg"), "utf8"), "images/ai_technology_banner.svg");
    assert.equal(await readFile(join(dir, "dist", "images", "tech2do-logo.svg"), "utf8"), "images/tech2do-logo.svg");
    assert.equal(await readFile(join(dir, "dist", "images", "tech2do-logo-dark.svg"), "utf8"), "images/tech2do-logo-dark.svg");
    assert.equal(await readFile(join(dir, "dist", "images", "favicon.svg"), "utf8"), "images/favicon.svg");
    await assert.rejects(readFile(join(dir, "dist", "images", "old.jpg")), { code: "ENOENT" });
  } finally {
    for (const name of [...sourceFiles, ...builtFiles, "dist/images/old.jpg"]) {
      await unlink(join(dir, name)).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    for (const name of ["dist/admin", "dist/images", "dist", "admin", "images"]) {
      await rmdir(join(dir, name)).catch(error => {
        if (error.code !== "ENOENT") throw error;
      });
    }
    await rmdir(dir);
  }
});
