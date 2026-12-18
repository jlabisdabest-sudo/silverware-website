const KEY_API_URL = "https://REPLACE-WITH-YOUR-WORKER.workers.dev";
const form = document.getElementById("key-form");
form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const key = document.getElementById("license-key").value.trim();
  const message = document.getElementById("key-message");
  message.textContent = "CHECKING KEY…";
  try {
    const response = await fetch(`${KEY_API_URL}/api/validate`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key })
    });
    const result = await response.json();
    message.textContent = result.valid
      ? `KEY VALID — ${result.plan === "lifetime" ? "LIFETIME" : "24-HOUR PASS"}${result.expiresAt ? " · expires " + new Date(result.expiresAt).toLocaleString() : ""}`
      : "KEY INVALID, EXPIRED OR REVOKED";
  } catch (_) { message.textContent = "COULD NOT REACH THE KEY SERVER."; }
});