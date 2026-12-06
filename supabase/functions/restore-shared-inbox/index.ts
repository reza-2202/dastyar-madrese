import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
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

function cors() {
  return {
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
async function sha256(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
}
async function authenticateManager(token) {
  if (!token || token.length < 32) return null;
  const tokenHash = await sha256(token);
  const { data, error } = await admin.from("sa_shared_inbox_tokens")
    .select("id,role,active")
    .eq("token_hash", tokenHash)
    .eq("active", true)
    .maybeSingle();
  if (error || !data || data.role !== "manager") return null;
  await admin.from("sa_shared_inbox_tokens")
    .update({ last_used_at: new Date().toISOString() })
    .eq("id", data.id);
  return data;
}
function safeName(value) {
  const cleaned = String(value || "").replace(/[\\/\\\\\\x00-\\x1F\\x7F]/g, "_").replace(/[<>:\"|?*]/g, "_").trim();
  return (cleaned || "shared-file").slice(-120);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  const origin = req.headers.get("origin");
  if (origin && origin !== ORIGIN) return reply({ error: "Origin not allowed" }, 403);

  let uploadedPath = "";
  try {
    if (!(req.headers.get("content-type") || "").includes("multipart/form-data"))
      return reply({ error: "Multipart file upload is required" }, 415);

    const form = await req.formData();
    if (String(form.get("action") || "") !== "restore")
      return reply({ error: "Unknown operation" }, 400);

    const manager = await authenticateManager(String(form.get("token") || ""));
    if (!manager) return reply({ error: "دسترسی مدیر معتبر نیست." }, 401);

    const file = form.get("file");
    if (!(file instanceof File) || !file.size || file.size > MAX_BYTES)
      return reply({ error: "حجم یا فایل ارسالی معتبر نیست." }, 413);

    let metadata = {};
    try { metadata = JSON.parse(String(form.get("metadata") || "{}")); } catch (_) {
      return reply({ error: "مشخصات فایل پشتیبان معتبر نیست." }, 400);
    }

    const fileName = safeName(metadata.file_name || file.name || "shared-file");
    const extension = (fileName.split(".").pop() || "").toLowerCase();
    const extensionMime = extension === "pdf" ? "application/pdf"
      : extension === "doc" ? "application/msword"
      : extension === "docx" ? "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : extension === "jpg" || extension === "jpeg" ? "image/jpeg"
      : extension === "png" ? "image/png"
      : extension === "webp" ? "image/webp" : "";
    const mime = ALLOWED.has(String(metadata.mime_type || "").toLowerCase())
      ? String(metadata.mime_type).toLowerCase()
      : (ALLOWED.has(file.type) ? file.type : extensionMime);
    if (!ALLOWED.has(mime)) return reply({ error: "نوع فایل در فهرست مجاز نیست." }, 415);

    const classIds = Array.isArray(metadata.class_ids) ? metadata.class_ids.map(String).slice(0, 20) : [];
    const classNames = Array.isArray(metadata.class_names) ? metadata.class_names.map(x => String(x).slice(0, 80)).slice(0, 20) : [];
    const path = String(manager.id) + "/" + crypto.randomUUID() + "." + (extension || "bin");
    const upload = await admin.storage.from(BUCKET).upload(path, file, {
      contentType: mime, upsert: false, cacheControl: "3600",
    });
    if (upload.error) return reply({ error: "ذخیره فایل بازیابی‌شده انجام نشد: " + upload.error.message }, 500);
    uploadedPath = path;

    const row = {
      token_id: manager.id,
      teacher_username: String(metadata.teacher_username || "").slice(0, 120),
      teacher_name: String(metadata.teacher_name || metadata.teacher_username || "معلم").slice(0, 160),
      class_ids: classIds,
      class_names: classNames,
      file_name: fileName,
      storage_path: path,
      mime_type: mime,
      file_size: file.size,
      title: String(metadata.title || "").slice(0, 240),
      source: "restore",
      status: "received",
      created_at: Number.isFinite(Date.parse(metadata.created_at)) ? new Date(metadata.created_at).toISOString() : new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const inserted = await admin.from("sa_shared_inbox_files").insert(row).select("id,file_name,storage_path,teacher_username,teacher_name,class_ids,class_names,mime_type,file_size,title,source,status,created_at").single();
    if (inserted.error) {
      await admin.storage.from(BUCKET).remove([uploadedPath]);
      uploadedPath = "";
      return reply({ error: "ثبت مشخصات فایل بازیابی‌شده انجام نشد: " + inserted.error.message }, 500);
    }
    return reply({ ok: true, file: inserted.data }, 201);
  } catch (error) {
    if (uploadedPath) {
      try { await admin.storage.from(BUCKET).remove([uploadedPath]); } catch (_) {}
    }
    console.error("restore-shared-inbox", error);
    return reply({ error: "خطای داخلی در بازیابی فایل صندوق معلمان." }, 500);
  }
});
