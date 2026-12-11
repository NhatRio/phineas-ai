import { writeFile } from "node:fs/promises";
import { emitKeypressEvents } from "node:readline";
import { makePasswordHash } from "../src/auth.js";

if (!process.stdin.isTTY || !process.stdout.isTTY) {
  console.error("Hãy chạy lệnh này trong terminal tương tác để nhập mật khẩu kín.");
  process.exit(1);
}

function readPassword(prompt) {
  return new Promise((resolve, reject) => {
    let value = "";
    process.stdout.write(prompt);
    emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    const cleanup = () => {
      process.stdin.removeListener("keypress", onKey);
      process.stdin.setRawMode(false);
      process.stdin.pause();
      process.stdout.write("\n");
    };
    const onKey = (text, key) => {
      if (key.ctrl && key.name === "c") {
        cleanup();
        reject(new Error("Đã hủy thiết lập."));
      } else if (key.name === "return") {
        cleanup();
        resolve(value);
      } else if (key.name === "backspace") {
        value = value.slice(0, -1);
      } else if (text && !key.ctrl && !key.meta) {
        value += text;
      }
    };
    process.stdin.on("keypress", onKey);
  });
}

try {
  const password = await readPassword("Nhập mật khẩu cho admin (tối thiểu 20 ký tự): ");
  const confirmation = await readPassword("Nhập lại mật khẩu: ");
  if (password !== confirmation) throw new Error("Hai mật khẩu không khớp.");
  const hash = await makePasswordHash(password);
  await writeFile(".env", `ADMIN_USERNAME=admin\nADMIN_PASSWORD_HASH=${hash}\n`, { flag: "wx", mode: 0o600 });
  console.log("Đã tạo tài khoản admin local. Xem README để cấu hình cùng tài khoản trên Cloudflare.");
} catch (error) {
  console.error(error.code === "EEXIST" ? "Tệp .env đã tồn tại; không ghi đè. Hãy sao lưu và xử lý tệp trước khi thiết lập lại." : error.message);
  process.exitCode = 1;
}
