const API = window.SW_API;
const form = document.getElementById("free-form");
const message = document.getElementById("sponsor-message");
const startButton = document.getElementById("start-offerwall");
const resultBox = document.getElementById("free-result");
let claimId = sessionStorage.getItem("silverware_claim_id");
let polling = false;

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  message.textContent = "CREATING SECURE OFFERWALL SESSION…";
  startButton.disabled = true;
  const popup = window.open("about:blank", "_blank");
  try {
    const email = document.getElementById("free-email").value.trim();
    const token = document.querySelector('[name="cf-turnstile-response"]')?.value || "";
    const res = await fetch(`${API}/api/free/start`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: email || null, turnstileToken: token })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Free access is not available");
    claimId = data.claimId;
    sessionStorage.setItem("silverware_claim_id", claimId);
    message.textContent = "OFFERWALL OPENED. COMPLETE AN ELIGIBLE OFFER; THIS PAGE WILL CHECK FOR YOUR KEY.";
    if (popup) {
      popup.opener = null;
      popup.location = data.offerwallUrl;
    } else {
      location.href = data.offerwallUrl;
    }
    resultBox.hidden = false;
    pollForKey();
  } catch (error) {
    if (popup) popup.close();
    message.textContent = error.message;
  } finally { startButton.disabled = false; }
});
async function pollForKey() {
  if (!claimId || polling) return;
  polling = true;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${API}/api/free/result?claim_id=${encodeURIComponent(claimId)}`);
      const data = await res.json();
      if (data.status === "ready") {
        document.getElementById("issued-key").textContent = data.key;
        document.getElementById("issued-expiry").textContent = "Expires: " + new Date(data.expiresAt).toLocaleString();
        resultBox.hidden = false;
        message.textContent = data.emailSent ? "KEY ISSUED — EMAIL SENT." : "KEY ISSUED — COPY YOUR KEY BELOW. NO EMAIL WAS REQUESTED.";
        polling = false;
        return;
      }
      if (data.status === "expired") {
        message.textContent = "THIS KEY HAS EXPIRED OR BEEN REVOKED.";
        polling = false; return;
      }
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 5000));
  }
  message.textContent = "STILL WAITING. IF YOUR OFFER WAS APPROVED, REFRESH THIS PAGE IN A MOMENT.";
  polling = false;
}
if (claimId) { resultBox.hidden = false; pollForKey(); }
document.getElementById("copy-issued-key")?.addEventListener("click", async () => {
  const key = document.getElementById("issued-key").textContent;
  if (key && key !== "—") {
    await navigator.clipboard.writeText(key);
    message.textContent = "KEY COPIED.";
  }
});
// The Turnstile site key now lives only in assets/config.js.
(function renderTurnstile() {
  if (window.turnstile) window.turnstile.render("#ts-box", { sitekey: window.SW_TURNSTILE_SITEKEY, theme: "dark" });
  else setTimeout(renderTurnstile, 300);
})();
