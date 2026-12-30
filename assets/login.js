const next = SW.safeNext(new URLSearchParams(location.search).get("next"));
const $ = (id) => document.getElementById(id);
let mode = new URLSearchParams(location.search).get("mode") === "register" ? "register" : "login";
let turnstileWidget = null;
let turnstileResponse = "";
let pendingVerificationEmail = "";

if (SW.token) {
  SW.call("/api/me", { auth: true }).then(r => {
    if (r.ok) location.replace(next);
    else SW.clearToken();
  }).catch(() => {});
}
function renderMode() {
  const reg = mode === "register";
  $("tab-login").classList.toggle("active", !reg);
  $("tab-register").classList.toggle("active", reg);
  $("tab-login").setAttribute("aria-selected", String(!reg));
  $("tab-register").setAttribute("aria-selected", String(reg));
  $("confirm-wrap").hidden = !reg;
  $("turnstile-box").hidden = !reg;
  $("username-wrap").hidden = !reg;
  $("email-label").textContent = reg ? "EMAIL" : "USERNAME OR EMAIL";
  $("auth-email").type = reg ? "email" : "text";
  $("auth-email").placeholder = reg ? "you@example.com" : "username or you@example.com";
  $("auth-password").autocomplete = reg ? "new-password" : "current-password";
  $("auth-submit").firstChild.textContent = reg ? "Create account " : "Sign in ";
  $("auth-message").textContent = "";
  $("resend-wrap").hidden = true;
  if (reg && turnstileWidget === null) {
    const tryRender = () => {
      if (window.turnstile && window.SW_TURNSTILE_SITEKEY) {
        turnstileWidget = window.turnstile.render("#turnstile-box", {
          sitekey: window.SW_TURNSTILE_SITEKEY,
          theme: "dark",
          callback: token => { turnstileResponse = token || ""; },
          "expired-callback": () => { turnstileResponse = ""; },
          "error-callback": () => { turnstileResponse = ""; }
        });
      } else if (!window.turnstile) setTimeout(tryRender, 300);
    };
    tryRender();
  }
}
$("tab-login").onclick = () => { mode = "login"; renderMode(); };
$("tab-register").onclick = () => { mode = "register"; renderMode(); };

$("auth-form").addEventListener("submit", async event => {
  event.preventDefault();
  const identifier = $("auth-email").value.trim();
  const password = $("auth-password").value;
  const msg = $("auth-message"), button = $("auth-submit");
  if (mode === "login" && !identifier) { msg.textContent = "ENTER YOUR USERNAME OR EMAIL."; return; }
  if (mode === "register") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(identifier)) { msg.textContent = "ENTER A VALID EMAIL ADDRESS."; return; }
    if (!/^[A-Za-z0-9_]{3,20}$/.test($("auth-username").value.trim())) { msg.textContent = "USERNAME: 3-20 LETTERS, NUMBERS OR UNDERSCORES."; return; }
    if (password.length < 8) { msg.textContent = "PASSWORD MUST BE AT LEAST 8 CHARACTERS."; return; }
    if (password !== $("auth-confirm").value) { msg.textContent = "PASSWORDS DO NOT MATCH."; return; }
  } else if (!password) { msg.textContent = "ENTER YOUR PASSWORD."; return; }

  button.disabled = true;
  msg.textContent = mode === "register" ? "CREATING ACCOUNT…" : "SIGNING IN…";
  try {
    const body = mode === "register"
      ? { email: identifier, password, username: $("auth-username").value.trim() }
      : { identifier, password };
    if (mode === "register") {
      body.turnstileToken = turnstileResponse ||
        (window.turnstile && turnstileWidget !== null
          ? (window.turnstile.getResponse(turnstileWidget) || "")
          : "") ||
        (window.turnstile ? (window.turnstile.getResponse() || "") : "") ||
        (document.querySelector('input[name="cf-turnstile-response"]')?.value || "");

      if (!body.turnstileToken) {
        msg.textContent = "TURNSTILE TOKEN WAS NOT RECEIVED. REFRESH THE PAGE AND COMPLETE THE CHECK AGAIN.";
        button.disabled = false;
        if (window.turnstile && turnstileWidget !== null) {
          window.turnstile.reset(turnstileWidget);
        }
        return;
      }
    }
    const result = await SW.call(mode === "register" ? "/api/register" : "/api/login", { method: "POST", body });
    if (mode === "register" && result.ok && result.data.verificationRequired) {
      pendingVerificationEmail = identifier;
      $("verification-email").textContent = identifier;
      $("verification-notice").hidden = false;
      $("auth-form").hidden = true;
      $("google-area").hidden = true;
      document.querySelector(".auth-tabs").hidden = true;
      $("verification-code").focus();
      msg.textContent = "ENTER THE 6-DIGIT CODE WE SENT TO YOUR EMAIL.";
      return;
    }
    if (!result.ok || !result.data.token) {
      const reason = result.data.reason;
      msg.textContent = (result.data.error ||
        (reason === "email_unverified" ? "VERIFY YOUR EMAIL BEFORE SIGNING IN." :
         reason === "rate_limited" ? "TOO MANY ATTEMPTS. WAIT A FEW MINUTES." :
         reason === "bad_credentials" ? "INCORRECT EMAIL OR PASSWORD." : "SIGN-IN FAILED. PLEASE TRY AGAIN.")).toUpperCase();
      if (reason === "email_unverified") $("resend-wrap").hidden = false;
      if (mode === "register" && window.turnstile && turnstileWidget !== null) window.turnstile.reset(turnstileWidget);
      return;
    }
    SW.setToken(result.data.token);
    location.href = next;
  } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { button.disabled = false; }
});

async function resendVerificationCode(email) {
  const msg = $("auth-message");
  $("resend-code").disabled = true;
  try {
    const r = await SW.call("/api/resend-verification", { method: "POST", body: { email } });
    msg.textContent = (r.data.message || "IF THE ACCOUNT NEEDS VERIFICATION, A NEW CODE WILL BE SENT.").toUpperCase();
  } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { setTimeout(() => { $("resend-code").disabled = false; }, 30000); }
}
$("resend-code").addEventListener("click", () => {
  if (pendingVerificationEmail) resendVerificationCode(pendingVerificationEmail);
});
$("resend-verification").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  const msg = $("auth-message");
  if (!email || !email.includes("@")) { msg.textContent = "ENTER YOUR EMAIL ADDRESS ABOVE FIRST."; return; }
  $("resend-verification").disabled = true;
  try {
    const r = await SW.call("/api/resend-verification", { method: "POST", body: { email } });
    msg.textContent = (r.data.message || "IF THE ACCOUNT NEEDS VERIFICATION, A NEW CODE WILL BE SENT.").toUpperCase();
  } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { setTimeout(() => { $("resend-verification").disabled = false; }, 30000); }
});
$("verification-form").addEventListener("submit", async event => {
  event.preventDefault();
  const code = $("verification-code").value.trim();
  const msg = $("auth-message"), button = $("verify-code-submit");
  if (!/^\d{6}$/.test(code)) { msg.textContent = "ENTER THE 6-DIGIT CODE FROM YOUR EMAIL."; return; }
  button.disabled = true;
  msg.textContent = "VERIFYING EMAIL…";
  try {
    const result = await SW.call("/api/verify-email", { method: "POST", body: { email: pendingVerificationEmail, code } });
    if (!result.ok || !result.data.token) {
      msg.textContent = String(result.data.error || "VERIFICATION FAILED. REQUEST A NEW CODE.").toUpperCase();
      return;
    }
    SW.setToken(result.data.token);
    msg.textContent = "EMAIL VERIFIED. REDIRECTING…";
    location.href = next;
  } catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { button.disabled = false; }
});
renderMode();

// Google sign-in can require a second, six-digit email verification step.
// The Worker must return { verificationRequired: true, email } without a session token
// and send the code through the existing Resend-backed verification flow.
let googleCredential = null;
function finishLogin(data) { SW.setToken(data.token); location.href = next; }
function showGoogleEmailCode(email) {
  pendingVerificationEmail = String(email || "").trim();
  if (!pendingVerificationEmail) {
    $("auth-message").textContent = "THE SERVER DID NOT RETURN THE GOOGLE ACCOUNT EMAIL.";
    return;
  }
  $("verification-email").textContent = pendingVerificationEmail;
  $("verification-notice").hidden = false;
  $("auth-form").hidden = true;
  $("google-area").hidden = true;
  $("google-setup").hidden = true;
  document.querySelector(".auth-tabs").hidden = true;
  $("auth-message").textContent = "ENTER THE 6-DIGIT CODE WE SENT TO YOUR EMAIL.";
  $("verification-code").focus();
}
async function sendGoogle(extra) {
  const msg = $("auth-message");
  const result = await SW.call("/api/google", { method: "POST", body: { credential: googleCredential, ...extra } });
  if (result.ok && result.data.verificationRequired) {
    showGoogleEmailCode(result.data.email || (extra && extra.email));
    return;
  }
  if (result.ok && result.data.token) return finishLogin(result.data);
  if (result.ok && result.data.needsSetup) {
    $("google-email").textContent = result.data.email;
    $("google-setup").hidden = false;
    $("auth-form").hidden = true;
    $("google-area").hidden = true;
    document.querySelector(".auth-tabs").hidden = true;
    msg.textContent = "";
    return;
  }
  msg.textContent = String(result.data.error || "GOOGLE SIGN-IN FAILED.").toUpperCase();
}
$("google-setup").addEventListener("submit", async event => {
  event.preventDefault();
  const username = $("g-username").value.trim(), password = $("g-password").value, msg = $("auth-message");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(username)) { msg.textContent = "USERNAME: 3-20 LETTERS, NUMBERS OR UNDERSCORES."; return; }
  if (password.length < 8) { msg.textContent = "PASSWORD MUST BE AT LEAST 8 CHARACTERS."; return; }
  $("g-submit").disabled = true;
  try { await sendGoogle({ username, password }); }
  catch (_) { msg.textContent = "COULD NOT REACH THE SERVER."; }
  finally { $("g-submit").disabled = false; }
});
function initGoogle() {
  const id = window.SW_GOOGLE_CLIENT_ID;
  if (!id || id.startsWith("REPLACE")) return;
  if (!window.google || !google.accounts) return setTimeout(initGoogle, 300);
  $("google-area").hidden = false;
  google.accounts.id.initialize({
    client_id: id,
    callback: async response => {
      googleCredential = response.credential;
      try { await sendGoogle({}); }
      catch (_) { $("auth-message").textContent = "COULD NOT REACH THE SERVER."; }
    }
  });
  google.accounts.id.renderButton($("google-btn"), {
    theme: "filled_black", size: "large", text: "continue_with", shape: "rectangular", width: 300
  });
}
initGoogle();
