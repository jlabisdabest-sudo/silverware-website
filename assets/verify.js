const message = document.getElementById("verify-message");
const continueLink = document.getElementById("continue-link");
(async function verify() {
  const token = new URLSearchParams(location.search).get("token") || "";
  if (!/^[a-f0-9]{64}$/i.test(token)) {
    message.textContent = "This verification link is invalid. Request a new one from the sign-in page.";
    return;
  }
  try {
    const result = await SW.call("/api/verify-email", { method: "POST", body: { token } });
    if (!result.ok || !result.data.token) {
      message.textContent = result.data.error || "This link has expired or has already been used. Request a new verification email.";
      return;
    }
    SW.setToken(result.data.token);
    message.textContent = "Your email is verified. Your Silverware account is ready.";
    continueLink.hidden = false;
  } catch (_) {
    message.textContent = "Could not reach the verification service. Please try again.";
  }
})();
