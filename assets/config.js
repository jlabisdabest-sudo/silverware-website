// The ONE place to set your Worker URL. It must match the host the launcher talks to
// (kAuthHost in the launcher's main.cpp) once you've deployed the Worker.
window.SW_API = "https://silverware-auth.jlabisdabest.workers.dev";
// Public Turnstile site key (safe to publish). Needed for account sign-up and free keys.
window.SW_TURNSTILE_SITEKEY = "0x4AAAAAAG49SAU01ZuR_LlP";
// Google sign-in: your OAuth "Web application" Client ID from console.cloud.google.com
// (add this site's address under "Authorized JavaScript origins"). Leave as-is to hide the Google button.
window.SW_GOOGLE_CLIENT_ID = "222364416954-cfeq87ckmj6aa9tana55hijoku9aa2dk.apps.googleusercontent.com";
