const $ = id => document.getElementById(id);
const msg = $("acc-message");
const LAUNCHER_REPO = "jlabisdabest-sudo/silverware-launcher";

function showMessage(value) {
  if (msg) msg.textContent = String(value || "");
}
function responseError(data, status) {
  if (data && typeof data === "object") {
    for (const value of [data.error,data.message,data.detail,data.description,data.error_description,data.stripe_error?.message]) {
      if (typeof value === "string" && value.trim()) return value.trim();
      if (value && typeof value === "object" && typeof value.message === "string") return value.message.trim();
    }
  }
  return status ? `Request failed (HTTP ${status}).` : "The server returned an unreadable response.";
}

async function loadAccount() {
  if (!SW.token) {
    location.replace("/login/?next=account/");
    return;
  }
  $("account-loading").textContent = "CONNECTING TO YOUR SILVERWARE ACCOUNT…";
  $("account-loading").hidden = false;
  $("account-dashboard").hidden = true;
  try {
    const res = await SW.call("/api/me", {auth:true});
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) {
        SW.clearToken();
        location.replace("/login/?next=account/");
        return;
      }
      throw new Error(responseError(res.data,res.status));
    }
    const user = res.data || {};
    $("acc-username").textContent = user.username || "Not set";
    const ownerAdminLink = $("owner-admin-link");
    if (ownerAdminLink) ownerAdminLink.hidden = String(user.username || "").trim().toLowerCase() !== "evan112";
    $("acc-email").textContent = user.email || "Not provided";
    const emailVerified = $("acc-email-verified");
    if (emailVerified) {
      emailVerified.textContent = user.emailVerified === true ? "VERIFIED" : "NOT VERIFIED";
      emailVerified.style.color = user.emailVerified === true ? "#cbb5f5" : "#ffb3a7";
    }
    const lifetime = user.hasLifetime === true;
    const deviceState = $("acc-device-state");
    const deviceLastSeen = $("acc-device-lastseen");
    const deviceNote = $("acc-device-note");
    if (deviceState) {
      const bound = user.deviceBound === true || user.hwidBound === true;
      deviceState.textContent = bound ? "LINKED TO THIS LICENCE" : (lifetime ? "NOT YET LINKED" : "NOT APPLICABLE");
      deviceState.style.color = bound ? "#cbb5f5" : "#b9b2c4";
    }
    if (deviceLastSeen) {
      const lastSeen = user.lastLauncherCheckIn || user.lastSeenAt || "";
      const parsed = lastSeen ? new Date(lastSeen) : null;
      deviceLastSeen.textContent = parsed && !Number.isNaN(parsed.getTime()) ? parsed.toLocaleString() : "Not tracked yet";
    }
    if (deviceNote && user.deviceBound === true) {
      const label = typeof user.deviceLabel === "string" && user.deviceLabel.trim() ? user.deviceLabel.trim() : "";
      deviceNote.textContent = label
        ? "This licence is linked to " + label + ". Contact support if you believe the device binding is incorrect."
        : "This licence has a device binding recorded by the licensing service. Contact support if you believe it is incorrect.";
    }
    $("acc-plan").textContent = lifetime ? "Lifetime" : "No lifetime licence";
    $("acc-status").textContent = lifetime ? "ACTIVE" : "NO LICENCE";
    $("acc-status").style.borderColor = lifetime ? "#7357a0" : "#514a5b";
    $("has-lifetime").hidden = !lifetime;
    $("no-lifetime").hidden = lifetime;

    const key = typeof user.key === "string" ? user.key.trim() : "";
    $("acc-key").hidden = !lifetime || !key;
    $("copy-key").hidden = !lifetime || !key;
    $("acc-key").textContent = key;
    $("account-loading").hidden = true;
    $("account-dashboard").hidden = false;
    showMessage("");
  } catch (error) {
    $("account-loading").textContent = "COULD NOT LOAD ACCOUNT: " + (error.message || "UNKNOWN ERROR");
  }
}

async function loadLatestLauncher() {
  const info = $("release-info");
  const button = $("launcher-download");
  try {
    const response = await fetch(`https://api.github.com/repos/${LAUNCHER_REPO}/releases/latest`, {
      headers: {"Accept":"application/vnd.github+json"}
    });
    if (!response.ok) throw new Error(response.status === 404 ? "No launcher release has been published yet." : "Release feed unavailable.");
    const release = await response.json();
    const installer = (Array.isArray(release.assets) ? release.assets : []).find(asset =>
      typeof asset.name === "string" && asset.name.toLowerCase().endsWith(".exe") &&
      typeof asset.browser_download_url === "string" && asset.browser_download_url.startsWith("https://github.com/")
    );
    const version = release.tag_name || release.name || "Latest release";
    const date = release.published_at ? new Date(release.published_at).toLocaleDateString() : "date unavailable";
    info.textContent = installer
      ? `${version} · Published ${date} · ${installer.name}`
      : `${version} · Published ${date} · No Windows installer attached yet.`;
    if (installer) {
      button.href = installer.browser_download_url;
      button.textContent = "DOWNLOAD LAUNCHER ↗";
    } else {
      button.href = `https://github.com/${LAUNCHER_REPO}/releases`;
      button.textContent = "VIEW RELEASES ↗";
    }
  } catch (error) {
    info.textContent = error.message || "Could not check the latest launcher.";
    button.href = `https://github.com/${LAUNCHER_REPO}/releases`;
    button.textContent = "VIEW RELEASES ↗";
  }
}

$("refresh-account").addEventListener("click", async () => {
  const button = $("refresh-account");
  button.disabled = true;
  button.textContent = "REFRESHING…";
  await loadAccount();
  await loadLatestLauncher();
  button.disabled = false;
  button.textContent = "↻ REFRESH";
  showMessage("ACCOUNT INFORMATION REFRESHED.");
});

$("logout-btn").addEventListener("click", async () => {
  const button = $("logout-btn");
  button.disabled = true;
  button.textContent = "SIGNING OUT…";
  await SW.logout();
  location.href = "/login/";
});

$("copy-key").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText($("acc-key").textContent);
    showMessage("BACKUP KEY COPIED.");
  } catch (_) {
    showMessage("COPY BLOCKED — SELECT AND COPY THE KEY MANUALLY.");
  }
});

$("buy-btn").addEventListener("click", async () => {
  const button = $("buy-btn");
  button.disabled = true;
  showMessage("OPENING SECURE STRIPE CHECKOUT…");
  try {
    if (!SW.token) { location.href = "/login/?next=account/"; return; }
    const res = await SW.call("/api/checkout", {method:"POST",auth:true,body:{}});
    if (!res.ok) throw new Error(responseError(res.data,res.status));
    const url = res.data && (res.data.url || res.data.checkout_url || res.data.checkoutUrl);
    if (typeof url !== "string" || !/^https:\/\/checkout\.stripe\.com\//i.test(url)) {
      throw new Error("The server did not return a valid Stripe Checkout URL.");
    }
    location.assign(url);
  } catch (error) {
    showMessage("CHECKOUT ERROR: " + (error.message || "UNKNOWN ERROR"));
    button.disabled = false;
  }
});

$("redeem-form").addEventListener("submit", async event => {
  event.preventDefault();
  const button = event.submitter;
  const key = $("redeem-key").value.trim();
  if (!key) { showMessage("ENTER YOUR LIFETIME KEY FIRST."); return; }
  if (button) button.disabled = true;
  showMessage("LINKING LIFETIME KEY TO YOUR ACCOUNT…");
  try {
    const res = await SW.call("/api/redeem", {method:"POST",auth:true,body:{key}});
    if (!res.ok) throw new Error(responseError(res.data,res.status));
    $("redeem-key").value = "";
    await loadAccount();
    showMessage("KEY LINKED. LIFETIME ACCESS IS NOW ON YOUR ACCOUNT.");
  } catch (error) {
    showMessage("COULD NOT LINK KEY: " + (error.message || "UNKNOWN ERROR"));
  } finally {
    if (button) button.disabled = false;
  }
});

if (new URLSearchParams(location.search).get("cancelled")) {
  showMessage("CHECKOUT CANCELLED — YOU HAVE NOT BEEN CHARGED.");
}
loadAccount();
loadLatestLauncher();
