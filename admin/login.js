const form = document.getElementById("login-form");
const feedback = document.getElementById("login-status");

form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  feedback.textContent = "";
  try {
    const data = Object.fromEntries(new FormData(form));
    const response = await fetch("/admin/api/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data), cache: "no-store" });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Không thể đăng nhập.");
    location.assign("/admin/");
  } catch (error) {
    feedback.textContent = `Không thể đăng nhập: ${error.message}`;
  } finally {
    button.disabled = false;
  }
});
