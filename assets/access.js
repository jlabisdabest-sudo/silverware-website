const API = "https://REPLACE-WITH-YOUR-WORKER.workers.dev";
const form = document.getElementById("lifetime-form");
form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = document.getElementById("lifetime-email").value.trim();
  const message = document.getElementById("lifetime-message");
  const button = document.getElementById("lifetime-buy");
  message.textContent = "OPENING SECURE CHECKOUT…";
  button.disabled = true;
  try {
    const res = await fetch(`${API}/api/checkout`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Checkout unavailable");
    location.href = data.url;
  } catch (error) {
    message.textContent = error.message;
    button.disabled = false;
  }
});