const $ = (id) => document.getElementById(id);
const msg = $("acc-message");
if (new URLSearchParams(location.search).get("cancelled")) msg.textContent = "CHECKOUT CANCELLED — YOU HAVE NOT BEEN CHARGED.";

async function load() {
  if (!SW.token) { location.replace("login.html?next=account.html"); return; }
  let res;
  try { res = await SW.call("/api/me", { auth: true }); }
  catch (_) { $("account-loading").textContent = "COULD NOT REACH THE SERVER."; return; }
  if (!res.ok) { SW.clearToken(); location.replace("login.html?next=account.html"); return; }
  $("account-loading").hidden = true; $("account-body").hidden = false;
  $("acc-email").textContent = res.data.email; $("acc-username").textContent = res.data.username || "";
  $("has-lifetime").hidden = !res.data.hasLifetime; $("no-lifetime").hidden = res.data.hasLifetime;
  if (res.data.hasLifetime) $("acc-key").textContent = res.data.key || "Key available by email";
}
$("logout-btn").onclick = async () => { await SW.logout(); location.href = "login.html"; };
$("copy-key").onclick = async () => { await navigator.clipboard.writeText($("acc-key").textContent); msg.textContent = "KEY COPIED."; };
$("buy-btn").onclick = async () => {
  msg.textContent = "OPENING SECURE CHECKOUT…"; $("buy-btn").disabled = true;
  try {
    const res = await SW.call("/api/checkout", { method: "POST", auth: true, body: {} });
    if (!res.ok) throw new Error(res.data.error || "Checkout unavailable");
    location.href = res.data.url;
  } catch (e) { msg.textContent = String(e.message).toUpperCase(); $("buy-btn").disabled = false; }
};
$("redeem-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  msg.textContent = "LINKING KEY…";
  try {
    const res = await SW.call("/api/redeem", { method: "POST", auth: true, body: { key: $("redeem-key").value.trim() } });
    if (!res.ok) throw new Error(res.data.error || "Could not link key");
    await load(); msg.textContent = "KEY LINKED. LIFETIME ACCESS IS NOW ON YOUR ACCOUNT.";
  } catch (e) { msg.textContent = String(e.message).toUpperCase(); }
});
load();
