const MAX_RESPONSE_BYTES = 16 * 1024;

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

async function dispatch(env) {
  if (!env.SUPABASE_DISPATCH_URL ||
      !env.REPLICATION_DISPATCH_SECRET ||
      env.REPLICATION_DISPATCH_SECRET.length < 32) {
    throw new Error("replication dispatcher is not configured");
  }

  const response = await fetch(env.SUPABASE_DISPATCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Replication-Dispatch-Secret": env.REPLICATION_DISPATCH_SECRET,
    },
    body: "{}",
    signal: AbortSignal.timeout(25000),
  });

  const text = await response.text();
  if (new TextEncoder().encode(text).byteLength > MAX_RESPONSE_BYTES) {
    throw new Error("dispatcher response exceeded size limit");
  }

  let result;
  try { result = JSON.parse(text); } catch { throw new Error("dispatcher returned invalid JSON"); }
  if (!response.ok || result?.ok !== true) {
    throw new Error("replication dispatch failed with HTTP " + response.status);
  }
  return {
    ok: true,
    claimed: Number(result.claimed || 0),
    delivered: Number(result.delivered || 0),
    deferred: Number(result.deferred || 0),
  };
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return json({ ok: true, service: "dastyar-replication-dispatcher", scheduler: "cron" });
    }
    return json({ ok: false, error: "not_found" }, 404);
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil((async () => {
      try {
        const result = await dispatch(env);
        console.log("replication-dispatch", JSON.stringify(result));
      } catch (error) {
        console.error("replication-dispatch", error instanceof Error ? error.message : "unknown");
      }
    })());
  },
};

export { dispatch };
