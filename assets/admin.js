// Admin panel. The secret lives only in this page's memory: it is never saved to storage.
const API = window.SW_API;
let secret = "";
let accCursor = 0, keyCursor = 0;
const $ = (id) => document.getElementById(id);
const msg = (id, text) => { $(id).textContent = String(text || "").toUpperCase(); };
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (iso) => (iso ? String(iso).replace("T", " ").slice(0, 16) : "—");

async function call(path, { method = "GET", body } = {}) {
  const res = await fetch(`${API}${path}`, {
    method, headers: { "Content-Type": "application/json", "X-Admin-Secret": secret },
    body: body ? JSON.stringify(body) : undefined
  });
  let data = {}; try { data = await res.json(); } catch (_) {}
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

function lock() { secret = ""; $("panel").hidden = true; $("gate").hidden = false; $("secret").value = ""; }

$("gate-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  secret = $("secret").value;
  msg("gate-msg", "CHECKING…");
  try { await call("/admin/accounts?limit=1"); }
  catch (err) { secret = ""; return msg("gate-msg", err.message.includes("401") || /Unauthorized/.test(err.message) ? "WRONG SECRET." : err.message); }
  $("gate").hidden = true; $("panel").hidden = false; msg("gate-msg", "");
  loadAccounts(); loadKeys();
});
$("lock-btn").onclick = () => { lock(); };

document.querySelectorAll(".auth-tab").forEach((tab) => tab.addEventListener("click", () => {
  document.querySelectorAll(".auth-tab").forEach((t) => t.classList.toggle("active", t === tab));
  ["accounts", "keys", "actions"].forEach((name) => { $(`tab-${name}`).hidden = tab.dataset.tab !== name; });
}));

async function loadAccounts() {
  try {
    const d = await call(`/admin/accounts?limit=50&cursor=${accCursor}`);
    $("acc-body").innerHTML = d.accounts.length ? d.accounts.map((a) =>
      `<tr><td>${esc(a.username)}</td><td>${esc(a.email)}</td><td>${a.has_lifetime ? "YES" : "no"}</td><td>${fmt(a.created_at)}</td></tr>`).join("")
      : `<tr><td colspan="4">No accounts on this page.</td></tr>`;
    $("acc-page").textContent = `   page ${accCursor / 50 + 1}`;
    $("acc-prev").disabled = accCursor === 0; $("acc-next").disabled = d.nextCursor === null;
  } catch (err) { msg("admin-msg", err.message); }
}
async function loadKeys() {
  try {
    const d = await call(`/admin/licenses?limit=50&cursor=${keyCursor}`);
    $("key-body").innerHTML = d.licenses.length ? d.licenses.map((k) =>
      `<tr><td>${k.plan === "lifetime" ? "LIFETIME" : "24H"}</td><td>${esc(k.status)}</td><td>${esc(k.username || k.email)}</td><td>${k.device_locked ? "locked" : "free"}</td><td>${fmt(k.expires_at)}</td><td>${fmt(k.created_at)}</td></tr>`).join("")
      : `<tr><td colspan="6">No keys on this page.</td></tr>`;
    $("key-page").textContent = `   page ${keyCursor / 50 + 1}`;
    $("key-prev").disabled = keyCursor === 0; $("key-next").disabled = d.nextCursor === null;
  } catch (err) { msg("admin-msg", err.message); }
}
$("acc-prev").onclick = () => { accCursor = Math.max(0, accCursor - 50); loadAccounts(); };
$("acc-next").onclick = () => { accCursor += 50; loadAccounts(); };
$("key-prev").onclick = () => { keyCursor = Math.max(0, keyCursor - 50); loadKeys(); };
$("key-next").onclick = () => { keyCursor += 50; loadKeys(); };

$("issue-24").onclick = async () => {
  try {
    const d = await call("/admin/create", { method: "POST", body: { type: "24h" } });
    $("issued-key").textContent = d.key; msg("admin-msg", "24-HOUR KEY CREATED. COPY IT NOW.");
    loadKeys();
  } catch (err) { msg("admin-msg", err.message); }
};
$("life-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("life-user").value.trim();
  if (!username) return msg("admin-msg", "ENTER A USERNAME.");
  try { await call("/admin/create", { method: "POST", body: { type: "lifetime", username } });
        msg("admin-msg", `LIFETIME GRANTED TO ${username}.`); $("life-user").value = ""; loadKeys(); loadAccounts(); }
  catch (err) { msg("admin-msg", err.message); }
});
$("revoke-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const key = $("revoke-key").value.trim();
  if (!key) return msg("admin-msg", "PASTE A KEY.");
  if (!confirm("Revoke this key? The user loses access immediately.")) return;
  try { await call("/admin/revoke", { method: "POST", body: { key } }); msg("admin-msg", "KEY REVOKED."); $("revoke-key").value = ""; loadKeys(); }
  catch (err) { msg("admin-msg", err.message); }
});
$("unbind-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const what = $("unbind-what").value.trim();
  if (!what) return msg("admin-msg", "ENTER A KEY OR USERNAME.");
  const body = /^(SW|SILVERWARE)-/i.test(what) ? { key: what } : { username: what };
  try { await call("/admin/unbind", { method: "POST", body }); msg("admin-msg", "PC LOCK RESET."); $("unbind-what").value = ""; loadKeys(); }
  catch (err) { msg("admin-msg", err.message); }
});
