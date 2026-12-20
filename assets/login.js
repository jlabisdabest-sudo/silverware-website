const next = SW.safeNext(new URLSearchParams(location.search).get("next"));
const $ = (id) => document.getElementById(id);
let mode = new URLSearchParams(location.search).get("mode") === "register" ? "register" : "login";
let turnstileWidget = null;

if (SW.token) {  // already signed in? skip straight to the destination
  SW.call("/api/me", { auth: true }).then(r => { if (r.ok) location.replace(next); else SW.clearToken(); });
}
function renderMode() {
  const reg = mode === "register";
  $("tab-login").classList.toggle("active", !reg); $("tab-register").classList.toggle("active", reg);
  $("tab-login").setAttribute("aria-selected", String(!reg)); $("tab-register").setAttribute("aria-selected", String(reg));
  $("confirm-wrap").hidden = !reg; $("turnstile-box").hidden = !reg; $("username-wrap").hidden = !reg;
  $("email-label").textContent = reg ? "EMAIL" : "USERNAME OR EMAIL";
  $("auth-email").type = reg ? "email" : "text"; $("auth-email").placeholder = reg ? "you@example.com" : "username or you@example.com";
  $("auth-password").autocomplete = reg ? "new-password" : "current-password";
  $("auth-submit").firstChild.textContent = reg ? "Create account " : "Sign in ";
  $("auth-message").textContent = "";
  if (reg && turnstileWidget === null) {
    const tryRender = () => {
      if (window.turnstile) turnstileWidget = window.turnstile.render("#turnstile-box", { sitekey: window.SW_TURNSTILE_SITEKEY, theme: "dark" });
      else setTimeout(tryRender, 300);
    };
    tryRender();
  }
}
$("tab-login").onclick = () => { mode = "login"; renderMode(); };
$("tab-register").onclick = () => { mode = "register"; renderMode(); };

$("auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const email = $("auth-email").value.trim(), password = $("auth-password").value;
  const msg = $("auth-message"), button = $("auth-submit");
  if (mode === "login" && !email) { msg.textContent = "ENTER YOUR USERNAME OR EMAIL."; return; }
  if (mode === "register") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = "ENTER A VALID EMAIL ADDRESS."; return; }
    if (!/^[A-Za-z0-9_]{3,20}$/.test($("auth-username").value.trim())) { msg.textContent = "USERNAME: 3-20 LETTERS, NUMBERS OR UNDERSCORES."; return; }
    if (password.length < 8) { msg.textContent = "PASSWORD MUST BE AT LEAST 8 CHARACTERS."; return; }
    if (password !== $("auth-confirm").value) { msg.textContent = "PASSWORDS DO NOT MATCH."; return; }
  } else if (!password) { msg.textContent = "ENTER YOUR PASSWORD."; return; }
  button.disabled = true; msg.textContent = mode === "register" ? "CREATING ACCOUNT…" : "SIGNING IN…";
  try {
    const body = mode === "register" ? { email, password, username: $("auth-username").value.trim() } : { identifier: email, password };
    if (mode === "register") body.turnstileToken = document.querySelector('#turnstile-box [name="cf-turnstile-response"]')?.value || "";
    const res = await SW.call(mode === "register" ? "/api/register" : "/api/login", { method: "POST", body });
    if (!res.ok || !res.data.token) {
      const reason = res.data.reason;
      msg.textContent = (res.data.error || (reason === "rate_limited" ? "TOO MANY ATTEMPTS. WAIT A FEW MINUTES." : reason === "bad_credentials" ? "INCORRECT EMAIL OR PASSWORD." : "SIGN-IN FAILED. PLEASE TRY AGAIN.")).toUpperCase();
      if (mode === "register" && window.turnstile && turnstileWidget !== null) window.turnstile.reset(turnstileWidget);
      return;
    }
    SW.setToken(res.data.token);
    location.href = next;
  } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { button.disabled = false; }
});
renderMode();

// ---- Google sign-up / sign-in ----
let googleCredential = null;
function finishLogin(data) { SW.setToken(data.token); location.href = next; }
async function sendGoogle(extra) {
  const msg = $("auth-message");
  const res = await SW.call("/api/google", { method: "POST", body: { credential: googleCredential, ...extra } });
  if (res.ok && res.data.token) return finishLogin(res.data);
  if (res.ok && res.data.needsSetup) {            // brand-new Google user: pick username + launcher password
    $("google-email").textContent = res.data.email; $("google-setup").hidden = false; $("auth-form").hidden = true;
    $("google-area").hidden = true; document.querySelector(".auth-tabs").hidden = true;
    msg.textContent = ""; return;
  }
  msg.textContent = String(res.data.error || "GOOGLE SIGN-IN FAILED.").toUpperCase();
}
$("google-setup").addEventListener("submit", async (event) => {
  event.preventDefault();
  const u = $("g-username").value.trim(), p = $("g-password").value, msg = $("auth-message");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(u)) { msg.textContent = "USERNAME: 3-20 LETTERS, NUMBERS OR UNDERSCORES."; return; }
  if (p.length < 8) { msg.textContent = "PASSWORD MUST BE AT LEAST 8 CHARACTERS."; return; }
  $("g-submit").disabled = true;
  try { await sendGoogle({ username: u, password: p }); } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  $("g-submit").disabled = false;
});
function initGoogle() {
  const id = window.SW_GOOGLE_CLIENT_ID;
  if (!id || id.startsWith("REPLACE")) return;       // not configured: keep the button hidden
  if (!window.google || !google.accounts) return setTimeout(initGoogle, 300);
  $("google-area").hidden = false;
  google.accounts.id.initialize({ client_id: id, callback: async (resp) => {
    googleCredential = resp.credential;
    try { await sendGoogle({}); } catch (_) { $("auth-message").textContent = "COULD NOT REACH THE SERVER."; }
  }});
  google.accounts.id.renderButton($("google-btn"), { theme: "filled_black", size: "large", text: "continue_with", shape: "rectangular", width: 300 });
}
initGoogle();
