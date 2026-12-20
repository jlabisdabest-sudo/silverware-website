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
  $("confirm-wrap").hidden = !reg; $("turnstile-box").hidden = !reg;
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
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = "ENTER A VALID EMAIL ADDRESS."; return; }
  if (mode === "register") {
    if (password.length < 8) { msg.textContent = "PASSWORD MUST BE AT LEAST 8 CHARACTERS."; return; }
    if (password !== $("auth-confirm").value) { msg.textContent = "PASSWORDS DO NOT MATCH."; return; }
  } else if (!password) { msg.textContent = "ENTER YOUR PASSWORD."; return; }
  button.disabled = true; msg.textContent = mode === "register" ? "CREATING ACCOUNT…" : "SIGNING IN…";
  try {
    const body = { email, password };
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
