const $ = (id) => document.getElementById(id);
const msg = $("acc-message");

function showMessage(value) {
  if (msg) msg.textContent = String(value || "");
}

function responseError(data, status) {
  if (data && typeof data === "object") {
    const candidates = [
      data.error,
      data.message,
      data.detail,
      data.description,
      data.error_description,
      data.stripe_error && data.stripe_error.message
    ];
    for (const value of candidates) {
      if (typeof value === "string" && value.trim()) return value.trim();
      if (value && typeof value === "object" && typeof value.message === "string") {
        return value.message.trim();
      }
    }
  }
  return status ? `Checkout request failed (HTTP ${status}).` : "The checkout server returned an unreadable response.";
}

if (new URLSearchParams(location.search).get("cancelled")) {
  showMessage("CHECKOUT CANCELLED — YOU HAVE NOT BEEN CHARGED.");
}

async function load() {
  if (!SW.token) {
    location.replace("/login/?next=account/");
    return;
  }

  let res;
  try {
    res = await SW.call("/api/me", { auth: true });
  } catch (_) {
    $("account-loading").textContent = "COULD NOT REACH THE SERVER.";
    return;
  }

  if (!res.ok) {
    SW.clearToken();
    location.replace("/login/?next=account/");
    return;
  }

  $("account-loading").hidden = true;
  $("account-body").hidden = false;
  $("acc-email").textContent = res.data.email || "";
  $("acc-username").textContent = res.data.username || "";
  $("has-lifetime").hidden = !res.data.hasLifetime;
  $("no-lifetime").hidden = !!res.data.hasLifetime;

  if (res.data.hasLifetime) {
    $("acc-key").textContent = res.data.key || "Key available by email";
  }
}

$("logout-btn").onclick = async () => {
  await SW.logout();
  location.href = "/login/";
};

$("copy-key").onclick = async () => {
  try {
    await navigator.clipboard.writeText($("acc-key").textContent);
    showMessage("KEY COPIED.");
  } catch (_) {
    showMessage("COULD NOT COPY THE KEY — COPY IT MANUALLY.");
  }
};

$("buy-btn").onclick = async () => {
  const button = $("buy-btn");
  showMessage("OPENING SECURE CHECKOUT…");
  button.disabled = true;

  try {
    if (!SW.token) {
      location.href = "/login/?next=account/";
      return;
    }

    if (!SW.api || typeof SW.api !== "string") {
      throw new Error("The website API address is not configured. Check assets/config.js.");
    }

    const res = await SW.call("/api/checkout", {
      method: "POST",
      auth: true,
      body: {}
    });

    if (!res || !res.ok) {
      throw new Error(responseError(res && res.data, res && res.status));
    }

    const checkoutUrl = res.data && (
      res.data.url ||
      res.data.checkout_url ||
      res.data.checkoutUrl
    );

    if (typeof checkoutUrl !== "string" ||
        !/^https:\/\/checkout\.stripe\.com\//i.test(checkoutUrl)) {
      throw new Error(
        "The server responded but did not return a valid Stripe Checkout URL. " +
        "Check the Cloudflare Worker /api/checkout response."
      );
    }

    // Navigate the browser to Stripe's hosted Checkout page.
    window.location.assign(checkoutUrl);
  } catch (error) {
    showMessage("CHECKOUT ERROR: " + (error && error.message ? error.message : "Unknown error"));
    button.disabled = false;
  }
};

$("redeem-form").addEventListener("submit", async event => {
  event.preventDefault();
  showMessage("LINKING KEY…");

  try {
    const res = await SW.call("/api/redeem", {
      method: "POST",
      auth: true,
      body: { key: $("redeem-key").value.trim() }
    });

    if (!res.ok) throw new Error(responseError(res.data, res.status));

    await load();
    showMessage("KEY LINKED. LIFETIME ACCESS IS NOW ON YOUR ACCOUNT.");
  } catch (error) {
    showMessage(error && error.message ? error.message : "COULD NOT LINK KEY.");
  }
});

load();
