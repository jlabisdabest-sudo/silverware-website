const buy = document.getElementById("lifetime-buy");
const message = document.getElementById("lifetime-message");
const registerLink = document.getElementById("lifetime-register");

function checkoutError(data, status) {
  if (data && typeof data === "object") {
    const values = [
      data.error,
      data.message,
      data.detail,
      data.description,
      data.error_description,
      data.stripe_error && data.stripe_error.message
    ];
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
      if (value && typeof value === "object" && typeof value.message === "string") {
        return value.message.trim();
      }
    }
  }
  return status
    ? `Checkout request failed (HTTP ${status}).`
    : "The server returned an unreadable checkout response.";
}

function setMessage(value) {
  if (message) message.textContent = String(value || "");
}

// Lifetime is login-only: logged-out visitors are sent to the login route.
async function setup() {
  if (!buy || !message || !registerLink) return;

  if (!SW.token) return;

  try {
    const me = await SW.call("/api/me", { auth: true });

    if (!me.ok) {
      SW.clearToken();
      return;
    }

    registerLink.hidden = true;

    if (me.data && me.data.hasLifetime) {
      buy.textContent = "You have lifetime · View account ↗";
      buy.href = "/account/";
      return;
    }

    buy.textContent = "Buy lifetime access · £10 ↗";
    buy.href = "#";

    buy.addEventListener("click", async (event) => {
      event.preventDefault();

      if (buy.dataset.busy === "true") return;

      buy.dataset.busy = "true";
      buy.classList.add("disabled");
      buy.setAttribute("aria-disabled", "true");
      setMessage("OPENING SECURE CHECKOUT…");

      try {
        const result = await SW.call("/api/checkout", {
          method: "POST",
          auth: true,
          body: {}
        });

        if (!result || !result.ok) {
          throw new Error(checkoutError(result && result.data, result && result.status));
        }

        const checkoutUrl = result.data && (
          result.data.url ||
          result.data.checkout_url ||
          result.data.checkoutUrl
        );

        if (
          typeof checkoutUrl !== "string" ||
          !/^https:\/\/checkout\.stripe\.com\//i.test(checkoutUrl)
        ) {
          throw new Error(
            "The Worker did not return a valid Stripe Checkout URL. " +
            "Check the Cloudflare Worker /api/checkout response."
          );
        }

        // Stripe-hosted Checkout must be opened as a browser navigation.
        window.location.assign(checkoutUrl);
      } catch (error) {
        setMessage(
          "CHECKOUT ERROR: " +
          (error && error.message ? error.message : "Unknown error")
        );
        buy.dataset.busy = "false";
        buy.classList.remove("disabled");
        buy.removeAttribute("aria-disabled");
      }
    });
  } catch (error) {
    setMessage(
      "COULD NOT CHECK YOUR ACCOUNT: " +
      (error && error.message ? error.message : "Server unavailable")
    );
  }
}

setup();
