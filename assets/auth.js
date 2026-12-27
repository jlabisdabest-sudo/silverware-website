// Shared helpers for Silverware account pages.
const SW = {
  api: window.SW_API,
  get token() { try { return localStorage.getItem("sw_token"); } catch (_) { return null; } },
  setToken(token) { try { localStorage.setItem("sw_token", token); } catch (_) {} },
  clearToken() { try { localStorage.removeItem("sw_token"); } catch (_) {} },
  async call(path, options = {}) {
    const method = options.method || "GET";
    const body = options.body;
    const headers = { "Content-Type": "application/json" };
    if (options.auth && this.token) headers.Authorization = "Bearer " + this.token;
    const response = await fetch(this.api + path, {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body)
    });
    let data = {};
    try { data = await response.json(); } catch (_) {}
    return { status: response.status, ok: response.ok, data };
  },
  safeNext(value, fallback = "/account/") {
    const clean = String(value || "").replace(/^\/+/, "");
    const allowed = new Set(["account/", "access/", "index.html", ""]);
    if (allowed.has(clean)) return clean ? "/" + clean : "/";
    if (/^(account|access|login|privacy|success|sponsor|keys)\.html$/.test(clean)) {
      const slug = clean.replace(/\.html$/, "");
      return slug === "login" ? "/login/" : "/" + slug + "/";
    }
    return fallback;
  },
  async logout() {
    try { await this.call("/api/logout", { method: "POST", auth: true }); } catch (_) {}
    this.clearToken();
  }
};
