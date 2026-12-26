// Narrow adapter between the standby Worker's opaque session and the legacy school PWA user shape.
// This module is intentionally not wired into index.html yet. It is safe to integrate only
// after the full REST/RPC/realtime compatibility gate is satisfied.
const ROLE_TO_PWA = Object.freeze({ manager: "admin", teacher: "teacher" });

function toPwaUser(user) {
  if (!user || !Object.prototype.hasOwnProperty.call(ROLE_TO_PWA, user.role)) {
    throw new Error("unsupported_standby_role");
  }
  return Object.freeze({
    id: String(user.id),
    username: String(user.username),
    full_name: String(user.full_name || ""),
    role: ROLE_TO_PWA[user.role],
    // The existing PWA authorizes its own class views through user.class_ids.
    // Keep class_scope too for Worker-facing diagnostics and future adapters.
    class_scope: Array.isArray(user.class_scope) ? [...user.class_scope] : [],
    class_ids: Array.isArray(user.class_scope) ? [...user.class_scope] : [],
    must_reset_password: user.must_reset_password === true
  });
}

export function createPwaStandbySessionBridge(authClient) {
  if (!authClient || typeof authClient.login !== "function" ||
      typeof authClient.getSession !== "function" ||
      typeof authClient.restore !== "function" ||
      typeof authClient.logout !== "function") {
    throw new TypeError("invalid_standby_auth_client");
  }

  function adapt(session) {
    if (!session) return null;
    return Object.freeze({
      user: toPwaUser(session.user),
      expires_at: session.expires_at
    });
  }

  return Object.freeze({
    async login(loginRole, username, password) {
      const expectedRole = loginRole === "admin" ? "admin" :
        loginRole === "teacher" ? "teacher" : null;
      if (!expectedRole) throw new TypeError("invalid_pwa_login_role");

      const session = await authClient.login(username, password);
      try {
        const adapted = adapt(session);
        if (!adapted || adapted.user.role !== expectedRole) {
          throw new Error("standby_role_mismatch");
        }
        if (adapted.user.must_reset_password) {
          throw new Error("standby_password_reset_required");
        }
        return adapted;
      } catch (error) {
        // Never leave an unaccepted or unsupported session active in memory.
        await authClient.logout();
        throw error;
      }
    },

    getSession() {
      return adapt(authClient.getSession());
    },

    async restore() {
      return adapt(await authClient.restore());
    },

    logout() {
      return authClient.logout();
    },

    clear() {
      if (typeof authClient.clear === "function") authClient.clear();
    }
  });
}
