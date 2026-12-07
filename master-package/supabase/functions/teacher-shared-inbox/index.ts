import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "teacher-shared-inbox";
const MAX_BYTES = 15 * 1024 * 1024;
const ALLOWED = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const ORIGIN = "https://reza-2202.github.io";

const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

function headers(origin: string | null) {
  const allowedOrigin = origin === ORIGIN ? ORIGIN : ORIGIN;
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers(origin), "Content-Type": "application/json; charset=utf-8" },
  });
}
async function sha256(value: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
function newToken() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
}
function safeName(value: string) {
  const cleaned = value.replace(/[\/\\\x00-\x1F\x7F]/g, "_").replace(/[<>:"|?*]/g, "_").trim();
  return (cleaned || "shared-file").slice(-120);
}
async function authenticate(token: string) {
  if (!token || token.length < 32) return null;
  const tokenHash = await sha256(token);
  const { data, error } = await admin.from("sa_shared_inbox_tokens")
    .select("*").eq("token_hash", tokenHash).eq("active", true).maybeSingle();
  if (error || !data) return null;
  await admin.from("sa_shared_inbox_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", data.id);
  return data;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: headers(origin) });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405, origin);
  if (origin && origin !== ORIGIN) return reply({ error: "Origin not allowed" }, 403, origin);

  try {
    const contentType = req.headers.get("content-type") || "";
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const token = String(form.get("token") || "");
      const auth = await authenticate(token);
      if (!auth || auth.role !== "teacher") return reply({ error: "دسترسی ارسال معتبر نیست." }, 401, origin);
      const file = form.get("file");
      if (!(file instanceof File)) return reply({ error: "فایل دریافت نشد." }, 400, origin);
      if (!file.size || file.size > MAX_BYTES) return reply({ error: "حجم فایل باید کمتر از ۱۵ مگابایت باشد." }, 413, origin);
      const fileName = safeName(file.name || "shared-file");
      const ext = (fileName.split(".").pop() || "").toLowerCase();
      const suppliedMime = String(file.type || "").toLowerCase();
      const extensionMime = ext === "pdf" ? "application/pdf" : ext === "doc" ? "application/msword" : ext === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "";
      const mime = ALLOWED.has(suppliedMime) ? suppliedMime : extensionMime;
      if (!ALLOWED.has(mime)) return reply({ error: "فقط PDF، Word و تصویرهای JPG، PNG و WebP مجاز هستند." }, 415, origin);
      const path = String(auth.id) + "/" + crypto.randomUUID() + "." + ext;
      const { error: uploadError } = await admin.storage.from(BUCKET).upload(path, file, {
        contentType: mime, upsert: false, cacheControl: "3600",
      });
      if (uploadError) return reply({ error: "ذخیره امن فایل انجام نشد: " + uploadError.message }, 500, origin);
      const row = {
        token_id: auth.id,
        teacher_username: auth.teacher_username || "",
        teacher_name: auth.teacher_name || auth.teacher_username || "معلم",
        class_ids: auth.class_ids || [],
        class_names: auth.class_names || [],
        file_name: fileName,
        storage_path: path,
        mime_type: mime,
        file_size: file.size,
        title: String(form.get("title") || "").slice(0, 240),
        source: String(form.get("source") || "share").slice(0, 30),
      };
      const { data, error } = await admin.from("sa_shared_inbox_files").insert(row).select("*").single();
      if (error) {
        await admin.storage.from(BUCKET).remove([path]);
        return reply({ error: "ثبت مشخصات فایل انجام نشد." }, 500, origin);
      }
      return reply({ ok: true, file: data }, 201, origin);
    }

    const body = await req.json();
    const action = String(body.action || "");
    if (action === "bootstrap") {
      const bootstrapHash = await sha256(String(body.code || ""));
      const raw = newToken();
      const { data: consumed, error: consumeError } = await admin.rpc("consume_sa_shared_inbox_bootstrap", {
        p_bootstrap_hash: bootstrapHash,
        p_new_token_hash: await sha256(raw),
      });
      if (consumeError || consumed !== true) return reply({ error: "کد راه‌اندازی نامعتبر یا قبلاً استفاده شده است." }, 401, origin);
      return reply({ ok: true, manager_token: raw }, 200, origin);
    }

    const auth = await authenticate(String(body.token || ""));
    if (!auth) return reply({ error: "کد دسترسی معتبر نیست." }, 401, origin);

    if (action === "create_teacher_token") {
      if (auth.role !== "manager") return reply({ error: "فقط مدیر می‌تواند دسترسی معلم بسازد." }, 403, origin);
      const username = String(body.teacher_username || "").trim().slice(0, 120);
      const teacherName = String(body.teacher_name || "").trim().slice(0, 160);
      const classIds = Array.isArray(body.class_ids) ? body.class_ids.map(String).slice(0, 20) : [];
      const classNames = Array.isArray(body.class_names) ? body.class_names.map(x => String(x).slice(0, 80)).slice(0, 20) : [];
      if (!username || !teacherName || !classIds.length) return reply({ error: "نام معلم و حداقل یک کلاس لازم است." }, 400, origin);
      const raw = newToken();
      const { data: newId, error } = await admin.rpc("rotate_sa_shared_inbox_teacher_token", {
        p_token_hash: await sha256(raw),
        p_teacher_username: username,
        p_teacher_name: teacherName,
        p_class_ids: classIds,
        p_class_names: classNames,
      });
      if (error || !newId) return reply({ error: "ساخت کد معلم انجام نشد." }, 500, origin);
      return reply({ ok: true, teacher_token: raw }, 201, origin);
    }

    if (action === "list") {
      let query = admin.from("sa_shared_inbox_files").select("*").neq("status", "deleted").order("created_at", { ascending: false }).limit(150);
      if (auth.role === "teacher") query = query.eq("teacher_username", auth.teacher_username);
      const { data, error } = await query;
      if (error) return reply({ error: "دریافت فهرست فایل‌ها انجام نشد." }, 500, origin);
      const files = await Promise.all((data || []).map(async (item) => {
        const { data: signed } = await admin.storage.from(BUCKET).createSignedUrl(item.storage_path, 300);
        return { ...item, signed_url: signed?.signedUrl || null };
      }));
      return reply({ ok: true, files }, 200, origin);
    }

    if (action === "set_status" || action === "delete") {
      if (auth.role !== "manager") return reply({ error: "این عملیات فقط برای مدیر مجاز است." }, 403, origin);
      const id = String(body.id || "");
      const { data: item, error: findError } = await admin.from("sa_shared_inbox_files").select("*").eq("id", id).maybeSingle();
      if (findError || !item) return reply({ error: "فایل پیدا نشد." }, 404, origin);
      if (action === "delete") {
        const { error: removeError } = await admin.storage.from(BUCKET).remove([item.storage_path]);
        if (removeError) return reply({ error: "حذف فایل از فضای ذخیره‌سازی انجام نشد." }, 500, origin);
        const { error } = await admin.from("sa_shared_inbox_files").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", id);
        if (error) return reply({ error: "حذف مشخصات فایل انجام نشد." }, 500, origin);
        return reply({ ok: true }, 200, origin);
      }
      const status = String(body.status || "");
      if (!["opened", "printed", "received"].includes(status)) return reply({ error: "وضعیت نامعتبر است." }, 400, origin);
      const { error } = await admin.from("sa_shared_inbox_files").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
      if (error) return reply({ error: "به‌روزرسانی وضعیت انجام نشد." }, 500, origin);
      return reply({ ok: true }, 200, origin);
    }

    return reply({ error: "عملیات ناشناخته است." }, 400, origin);
  } catch (error) {
    console.error("teacher-shared-inbox error", error);
    return reply({ error: "خطای داخلی در پردازش فایل اشتراکی." }, 500, origin);
  }
});