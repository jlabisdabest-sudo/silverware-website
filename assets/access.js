const API = window.SW_API;
const buy = document.getElementById("lifetime-buy");
const message = document.getElementById("lifetime-message");
const registerLink = document.getElementById("lifetime-register");

// Lifetime is login-only: logged-out visitors are sent to the login page; logged-in visitors can buy.
async function setup() {
  if (!SW.token) return;
  try {
    const me = await SW.call("/api/me", { auth: true });
    if (!me.ok) { SW.clearToken(); return; }
    registerLink.hidden = true;
    if (me.data.hasLifetime) {
      buy.textContent = "You have lifetime · View account ↗"; buy.href = "account.html"; return;
    }
    buy.textContent = "Buy lifetime access · £10 ↗"; buy.href = "#";
    buy.addEventListener("click", async (event) => {
      event.preventDefault();
      message.textContent = "OPENING SECURE CHECKOUT…";
      buy.classList.add("disabled");
      try {
        const res = await SW.call("/api/checkout", { method: "POST", auth: true, body: {} });
        if (!res.ok) throw new Error(res.data.error || "Checkout unavailable");
        location.href = res.data.url;
      } catch (error) { message.textContent = String(error.message).toUpperCase(); buy.classList.remove("disabled"); }
    });
  } catch (_) { message.textContent = "COULD NOT REACH THE SERVER."; }
}
setup();
