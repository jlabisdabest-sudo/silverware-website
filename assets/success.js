const API = "https://REPLACE-WITH-YOUR-WORKER.workers.dev";
const params = new URLSearchParams(location.search);
const sessionId = params.get("session_id");
const keyOutput = document.getElementById("paid-key");
const message = document.getElementById("paid-message");
const copyButton = document.getElementById("copy-paid-key");
async function checkPurchase() {
  if (!sessionId) { message.textContent = "NO CHECKOUT SESSION FOUND."; return; }
  message.textContent = "CONFIRMING PAYMENT AND PREPARING YOUR KEY…";
  for (let i = 0; i < 24; i++) {
    try {
      const res = await fetch(`${API}/api/purchase-result?session_id=${encodeURIComponent(sessionId)}`);
      const data = await res.json();
      if (data.status === "ready") {
        keyOutput.textContent = data.key;
        message.textContent = "PAYMENT CONFIRMED. YOUR KEY HAS ALSO BEEN SENT TO YOUR EMAIL.";
        copyButton.hidden = false;
        return;
      }
    } catch (_) {}
    await new Promise(resolve => setTimeout(resolve, 2500));
  }
  message.textContent = "PAYMENT IS STILL PROCESSING. CHECK YOUR EMAIL OR RELOAD THIS PAGE SHORTLY.";
}
copyButton?.addEventListener("click", async () => {
  await navigator.clipboard.writeText(keyOutput.textContent);
  message.textContent = "KEY COPIED.";
});
checkPurchase();