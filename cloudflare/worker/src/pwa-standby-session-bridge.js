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
    class_scope: Array.isArray(user.class_scope) ? [...user.class_scope] : [],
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
      const session = await authClient.login(username, password);
      const adapted = adapt(session);
      const expectedRole = loginRole === "admin" ? "admin" :
        loginRole === "teacher" ? "teacher" : null;
      if (!expectedRole || adapted.user.role !== expectedRole) {
        await authClient.logout();
        throw new Error("standby_role_mismatch");
      }
      return adapted;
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
