/**
 * Narrow Supabase-shaped browser adapter for the isolated school standby Worker.
 * This module is deliberately opt-in: it is not wired into the live PWA yet.
 * Session tokens stay in memory only; never persist bearer tokens in localStorage.
 */
const IDENTIFIER = /^[a-z][a-z0-9_]*$/i;

function encodeFilter(value) {
  return encodeURIComponent(String(value));
}

export function createStandbyClient({ baseUrl, fetchImpl = globalThis.fetch } = {}) {
  const base = String(baseUrl || "").replace(/\/+$/, "");
  if (!/^https:\/\//i.test(base)) throw new Error("standby_base_url_must_be_https");
  if (typeof fetchImpl !== "function") throw new Error("fetch_unavailable");

  let token = "";
  let currentUser = null;

  async function request(path, { method = "GET", body, headers = {} } = {}) {
    const response = await fetchImpl(base + path, {
      method,
      headers: {
        Accept: "application/json",
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...headers
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      cache: "no-store"
    });
    const raw = await response.text();
    let data = null;
    try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
    if (!response.ok) {
      const error = new Error(String(data?.message || data?.error || raw || ("HTTP " + response.status)));
      error.status = response.status;
      error.code = data?.code || data?.error || null;
      throw error;
    }
    return data;
  }

  function normalizePwaUser(user) {
    if (!user || typeof user !== "object") throw new Error("standby_user_invalid");
    return {
      ...user,
      role: user.role === "manager" ? "admin" : user.role,
      full_name: user.full_name || user.display_name || "",
      class_ids: Array.isArray(user.class_scope) ? user.class_scope.slice() : []
    };
  }

  async function login(username, password) {
    const result = await request("/auth/login", { method: "POST", body: { username, password } });
    if (!result?.ok || typeof result.token !== "string" || !result.user) {
      throw new Error("standby_login_response_invalid");
    }
    token = result.token;
    currentUser = normalizePwaUser(result.user);
    return { data: currentUser, error: null, expires_at: result.expires_at };
  }

  async function restore() {
    if (!token) return { data: null, error: new Error("standby_session_not_in_memory") };
    try {
      const result = await request("/auth/me");
      if (!result?.ok || !result.user) throw new Error("standby_session_invalid");
      currentUser = normalizePwaUser(result.user);
      return { data: currentUser, error: null };
    } catch (error) {
      if (error.status === 401) { token = ""; currentUser = null; }
      return { data: null, error };
    }
  }

  async function logout() {
    try { return await request("/auth/logout", { method: "POST", body: {} }); }
    finally { token = ""; currentUser = null; }
  }

  function from(table) {
    if (!IDENTIFIER.test(String(table || ""))) throw new Error("invalid_table_name");
    let method = "GET";
    let payload;
    let columns = "*";
    const filters = [];
    let maxRows = null;
    let offsetRows = null;
    let ordering = null;
    let singleMode = "";
    let prefer = "return=representation";

    const builder = {
      select(value = "*") { columns = String(value); return builder; },
      eq(column, value) {
        if (!IDENTIFIER.test(String(column || ""))) throw new Error("invalid_column_name");
        filters.push([column, "eq", value]); return builder;
      },
      neq(column, value) { addScalarFilter(column, "neq", value); return builder; },
      gt(column, value) { addScalarFilter(column, "gt", value); return builder; },
      gte(column, value) { addScalarFilter(column, "gte", value); return builder; },
      lt(column, value) { addScalarFilter(column, "lt", value); return builder; },
      lte(column, value) { addScalarFilter(column, "lte", value); return builder; },
      like(column, value) { addScalarFilter(column, "like", value); return builder; },
      ilike(column, value) { addScalarFilter(column, "ilike", value); return builder; },
      is(column, value) {
        if (!IDENTIFIER.test(String(column || "")) || !["null", "true", "false"].includes(String(value).toLowerCase())) {
          throw new Error("invalid_is_filter");
        }
        filters.push([column, "is", String(value).toLowerCase()]); return builder;
      },
      in(column, values) {
        if (!IDENTIFIER.test(String(column || "")) || !Array.isArray(values) || values.length === 0 ||
            values.some(value => /[,()\u0000-\u001f]/.test(String(value)))) {
          throw new Error("invalid_in_filter");
        }
        filters.push([column, "in", values]); return builder;
      },
      limit(value) { maxRows = Math.max(0, Math.min(1000, Number(value) || 0)); return builder; },
      range(from, to) {
        const start = Math.max(0, Number(from) || 0);
        const end = Math.max(start, Number(to) || start);
        offsetRows = start;
        maxRows = Math.min(1000, end - start + 1);
        return builder;
      },
      order(column, options = {}) {
        if (!IDENTIFIER.test(String(column || ""))) throw new Error("invalid_order_column");
        ordering = String(column) + "." + (options.ascending === false ? "desc" : "asc"); return builder;
      },
      maybeSingle() { singleMode = "maybe"; return builder; },
      single() { singleMode = "single"; return builder; },
      insert(value) { method = "POST"; payload = value; return builder; },
      upsert(value, options = {}) {
        method = "POST"; payload = value;
        if (options.onConflict) {
          const cols = String(options.onConflict).split(",");
          if (cols.some(col => !IDENTIFIER.test(col))) throw new Error("invalid_conflict_column");
          filters.push(["on_conflict", "raw", cols.join(",")]);
        }
        prefer = "resolution=merge-duplicates,return=representation";
        return builder;
      },
      update(value) { method = "PATCH"; payload = value; return builder; },
      delete() { method = "DELETE"; return builder; },
      then(resolve, reject) { return execute().then(resolve, reject); },
      catch(reject) { return execute().catch(reject); },
      finally(callback) { return execute().finally(callback); }
    };

    function addScalarFilter(column, operator, value) {
      if (!IDENTIFIER.test(String(column || ""))) throw new Error("invalid_column_name");
      if (value === undefined || value === null || /[\\u0000-\\u001f]/.test(String(value))) {
        throw new Error("invalid_filter_value");
      }
      filters.push([column, operator, value]);
    }

    async function execute() {
      if (!token) return { data: null, error: new Error("standby_login_required"), status: 401 };
      const query = new URLSearchParams();
      query.set("select", columns);
      for (const [column, operator, value] of filters) {
        if (operator === "raw") query.set(column, value);
        else if (operator === "in") query.set(column, "in.(" + value.map(v => String(v)).join(",") + ")");
        else query.set(column, operator + "." + String(value));
      }
      if (maxRows !== null) query.set("limit", String(maxRows));
      if (offsetRows !== null) query.set("offset", String(offsetRows));
      if (ordering) query.set("order", ordering);
      try {
        let data = await request("/rest/v1/" + table + (query.size ? "?" + query.toString() : ""), {
          method,
          body: payload,
          headers: { Prefer: prefer }
        });
        if (singleMode && Array.isArray(data)) {
          if (data.length > 1 || (singleMode === "single" && data.length !== 1)) {
            const error = new Error("JSON object requested, multiple (or no) rows returned");
            error.code = "PGRST116";
            return { data: null, error, status: 406 };
          }
          data = data[0] || null;
        }
        return { data, error: null, status: 200 };
      } catch (error) {
        return { data: null, error, status: error.status || 0 };
      }
    }
    return builder;
  }

  return {
    from,
    auth: { signInWithPassword: ({ email, password, username } = {}) => login(username || email, password), signOut: logout, getUser: restore },
    login,
    restore,
    logout,
    getUser: () => currentUser,
    hasSession: () => Boolean(token)
  };
}
