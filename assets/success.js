const API = window.SW_API;
const params = new URLSearchParams(location.search);
const sessionId = params.get("session_id");
const keyOutput = document.getElementById("paid-key");
const message = document.getElementById("paid-message");
const copyButton = document.getElementById("copy-paid-key");

async function checkPurchase() {
  if (!sessionId) {
    message.textContent = "NO CHECKOUT SESSION FOUND.";
    return;
  }

  if (!SW.token) {
    message.textContent = "SIGN IN TO THE ACCOUNT USED FOR THIS PURCHASE TO VIEW YOUR KEY.";
    return;
  }

  message.textContent = "CONFIRMING PAYMENT AND PREPARING YOUR KEY…";

  for (let i = 0; i < 24; i++) {
    try {
      const res = await fetch(
        `${API}/api/purchase-result?session_id=${encodeURIComponent(sessionId)}`,
        {
          method: "GET",
          headers: {
            "Authorization": "Bearer " + SW.token,
            "Accept": "application/json"
          },
          cache: "no-store"
        }
      );

      const data = await res.json().catch(() => ({}));

      if (res.status === 401 || res.status === 403) {
        message.textContent = "YOUR SESSION EXPIRED. SIGN IN TO THE ACCOUNT USED FOR THIS PURCHASE.";
        return;
      }

      if (data.status === "ready" && typeof data.key === "string") {
        keyOutput.textContent = data.key;
        message.textContent = "PAYMENT CONFIRMED. YOUR KEY HAS ALSO BEEN SENT TO YOUR EMAIL.";
        copyButton.hidden = false;
        return;
      }

      if (data.status === "invalid") {
        message.textContent = "THIS CHECKOUT SESSION IS INVALID.";
        return;
      }
    } catch (_) {}

    await new Promise(resolve => setTimeout(resolve, 2500));
  }

  message.textContent = "PAYMENT IS STILL PROCESSING. CHECK YOUR EMAIL OR YOUR ACCOUNT DASHBOARD SHORTLY.";
}

copyButton?.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(keyOutput.textContent);
    message.textContent = "KEY COPIED.";
  } catch (_) {
    message.textContent = "COPY BLOCKED — SELECT AND COPY THE KEY MANUALLY.";
  }
});

checkPurchase();
