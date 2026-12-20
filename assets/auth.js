// Shared helpers for login-gated pages.
const SW = {
  api: window.SW_API,
  get token() { try { return localStorage.getItem("sw_token"); } catch (_) { return null; } },
  setToken(t) { try { localStorage.setItem("sw_token", t); } catch (_) {} },
  clearToken() { try { localStorage.removeItem("sw_token"); } catch (_) {} },
  async call(path, { method = "GET", body, auth = false } = {}) {
    const headers = { "Content-Type": "application/json" };
    if (auth && this.token) headers.Authorization = `Bearer ${this.token}`;
    const res = await fetch(`${this.api}${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    let data = {};
    try { data = await res.json(); } catch (_) {}
    return { status: res.status, ok: res.ok, data };
  },
  // Only allow redirects to our own pages (no open redirect).
  safeNext(value, fallback = "account.html") { return /^[a-z]+\.html$/.test(value || "") ? value : fallback; },
  async logout() {
    try { await this.call("/api/logout", { method: "POST", auth: true }); } catch (_) {}
    this.clearToken();
  }
};
