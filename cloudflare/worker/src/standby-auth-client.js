// Standby authentication adapter prototype for the school PWA.
// Tokens remain in memory only: this module never writes credentials or bearer tokens
// to localStorage, sessionStorage, cookies, URLs, or logs.
const TOKEN_RE = /^[A-Za-z0-9_-]{40,100}$/;
const USER_ROLES = new Set(["manager", "teacher"]);

function normalizeBaseUrl(value) {
  const url = new URL(value);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new TypeError("standby_worker_url_must_be_https_origin");
  }
  return url.href.replace(/\/$/, "");
}

export function createStandbyAuthClient({ baseUrl, fetchImpl = globalThis.fetch } = {}) {
  const base = normalizeBaseUrl(baseUrl);
  if (typeof fetchImpl !== "function") throw new TypeError("fetch_unavailable");
  let token = null;
  let user = null;
  let expiresAt = null;

  async function call(path, { method = "GET", body, authenticated = false } = {}) {
    const headers = { Accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (authenticated) {
      if (!token) throw new Error("standby_session_missing");
      headers.Authorization = "Bearer " + token;
    }
    const response = await fetchImpl(base + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      credentials: "omit",
      redirect: "error",
    });
    let payload;
    try { payload = await response.json(); } catch { payload = null; }
    if (!response.ok || !payload || payload.ok !== true) {
      if (authenticated && response.status === 401) clear();
      const error = new Error(payload?.error || "standby_auth_request_failed");
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function clear() {
    token = null;
    user = null;
    expiresAt = null;
  }

  return Object.freeze({
    async login(username, password) {
      clear();
      if (typeof username !== "string" || typeof password !== "string" ||
          !username.trim() || !password || password.length > 256) {
        throw new TypeError("invalid_credentials");
      }
      const result = await call("/auth/login", {
        method: "POST",
        body: { username, password },
      });
      if (typeof result.token !== "string" || !TOKEN_RE.test(result.token) ||
          !result.user || !USER_ROLES.has(result.user.role) ||
          typeof result.expires_at !== "string" || !Number.isFinite(Date.parse(result.expires_at)) ||
          Date.parse(result.expires_at) <= Date.now()) {
        clear();
        throw new Error("invalid_standby_session_response");
      }
      token = result.token;
      user = Object.freeze({
        id: String(result.user.id),
        username: String(result.user.username),
        full_name: String(result.user.full_name || ""),
        role: result.user.role,
        class_scope: Array.isArray(result.user.class_scope) ? [...result.user.class_scope] : [],
        must_reset_password: result.user.must_reset_password === true,
      });
      expiresAt = result.expires_at;
      return Object.freeze({ user, expires_at: expiresAt });
    },

    async restore() {
      if (!token) return null;
      try {
        const result = await call("/auth/me", { authenticated: true });
        if (!result.user || !USER_ROLES.has(result.user.role)) {
          clear();
          return null;
        }
        user = Object.freeze({
          id: String(result.user.id),
          username: String(result.user.username),
          full_name: String(result.user.full_name || ""),
          role: result.user.role,
          class_scope: Array.isArray(result.user.class_scope) ? [...result.user.class_scope] : [],
          must_reset_password: result.user.must_reset_password === true,
        });
        return Object.freeze({ user, expires_at: expiresAt });
      } catch {
        clear();
        return null;
      }
    },

    async logout() {
      if (!token) return;
      try {
        await call("/auth/logout", { method: "POST", authenticated: true });
      } finally {
        clear();
      }
    },

    getSession() {
      if (!token || !expiresAt || Date.parse(expiresAt) <= Date.now()) {
        clear();
        return null;
      }
      return Object.freeze({ user, expires_at: expiresAt });
    },

    clear,
  });
}
