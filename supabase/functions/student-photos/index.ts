import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const BUCKET = "student-photos";
const MAX_BYTES = 256 * 1024;
const MAX_TARGETED_STUDENTS = 500;
const ORIGIN = "https://reza-2202.github.io";
const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

function cors() {
  return {
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...cors(), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
async function authenticate(token: string) {
  if (!token || token.length < 48) return null;
  const result = await admin.from("sa_student_photo_tokens")
    .select("id,user_id,username,role,class_ids,expires_at")
    .eq("token", token).gt("expires_at", new Date().toISOString()).maybeSingle();
  if (result.error || !result.data) return null;
  await admin.from("sa_student_photo_tokens").update({ last_used_at: new Date().toISOString() }).eq("id", result.data.id);
  return { ...result.data, class_ids: Array.isArray(result.data.class_ids) ? result.data.class_ids.map(String) : [] };
}
function canAccessClass(u: any, classId: string) {
  return u.role === "admin" || u.role === "manager" || u.class_ids.includes(String(classId));
}
async function studentFor(id: string) {
  return await admin.from("sa_students").select("id,class_id,photo_path").eq("id", id).maybeSingle();
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors() });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (req.headers.get("origin") && req.headers.get("origin") !== ORIGIN) return reply({ error: "Origin not allowed" }, 403);
  try {
    const ct = req.headers.get("content-type") || "";
    if (ct.includes("multipart/form-data")) {
      const form = await req.formData();
      const u = await authenticate(String(form.get("token") || ""));
      if (!u) return reply({ error: "نشست معتبر نیست؛ دوباره وارد برنامه شوید." }, 401);
      const studentId = String(form.get("student_id") || "");
      const found = await studentFor(studentId);
      if (found.error || !found.data) return reply({ error: "دانش‌آموز پیدا نشد." }, 404);
      if (!canAccessClass(u, String(found.data.class_id || ""))) return reply({ error: "به این کلاس دسترسی ندارید." }, 403);
      const file = form.get("file");
      if (!(file instanceof File) || file.type !== "image/jpeg" || !file.size || file.size > MAX_BYTES)
        return reply({ error: "عکس باید JPEG و حداکثر ۲۵۶ کیلوبایت باشد." }, 413);
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff)
        return reply({ error: "محتوای فایل JPEG معتبر نیست." }, 415);
      const old = String(found.data.photo_path || "");
      const hasUploadMode = form.has("only_if_empty");
      // Older cached clients could automatically migrate legacy Class 4-A photos.
      // Refuse their unmarked requests until the v141 client with explicit upload intent is active.
      if (String(found.data.class_id || "") === "c4الف" && !hasUploadMode)
        return reply({ error: "برای بارگذاری عکس کلاس چهارم الف، برنامه را به نسخهٔ جدید به‌روزرسانی کنید." }, 409);
      const onlyIfEmpty = String(form.get("only_if_empty") || "") === "true";
      let path: string;
      if (onlyIfEmpty) {
        const digest = await crypto.subtle.digest("SHA-256", bytes);
        const hash = Array.from(new Uint8Array(digest)).map((value) => value.toString(16).padStart(2, "0")).join("");
        path = "students/" + studentId + "/" + hash + ".jpg";
        if (old && old !== path)
          return reply({ error: "برای این دانش‌آموز اکنون عکس دیگری روی سرور ثبت شده؛ برای جلوگیری از جایگزینی، بازیابی متوقف شد." }, 409);
      } else {
        // Preserve the established behavior for ordinary user-initiated photo changes.
        path = "students/" + studentId + "/" + crypto.randomUUID() + ".jpg";
      }
      const uploaded = await admin.storage.from(BUCKET).upload(path, bytes, { contentType: "image/jpeg", upsert: onlyIfEmpty, cacheControl: "3600" });
      if (uploaded.error) return reply({ error: "بارگذاری عکس انجام نشد: " + uploaded.error.message }, 500);
      if (onlyIfEmpty) {
        if (old !== path) {
          const updated = await admin.from("sa_students").update({ photo_path: path }).eq("id", studentId).is("photo_path", null).select("id").maybeSingle();
          if (updated.error) return reply({ error: "ثبت مسیر عکس انجام نشد؛ نسخهٔ پشتیبان محلی حفظ شده است." }, 500);
          if (!updated.data) {
            const latest = await studentFor(studentId);
            if (latest.error || !latest.data || String(latest.data.photo_path || "") !== path)
              return reply({ error: "عکس دیگری هم‌زمان برای این دانش‌آموز ثبت شده؛ برای جلوگیری از جایگزینی، بازیابی متوقف شد." }, 409);
          }
        }
      } else {
        const updated = await admin.from("sa_students").update({ photo_path: path }).eq("id", studentId);
        if (updated.error) {
          await admin.storage.from(BUCKET).remove([path]);
          return reply({ error: "ثبت مسیر عکس انجام نشد." }, 500);
        }
        if (old && old !== path) await admin.storage.from(BUCKET).remove([old]);
      }
      const signed = await admin.storage.from(BUCKET).createSignedUrl(path, 86400);
      return reply({ ok: true, photo_path: path, signed_url: signed.data?.signedUrl || null }, 200);
    }

    const body = await req.json();
    const u = await authenticate(String(body.token || ""));
    if (!u) return reply({ error: "نشست معتبر نیست؛ دوباره وارد برنامه شوید." }, 401);
    const action = String(body.action || "");
    if (action === "list") {
      let requestedIds: string[] | null = null;
      if (Object.prototype.hasOwnProperty.call(body, "student_ids")) {
        if (!Array.isArray(body.student_ids) || body.student_ids.length > MAX_TARGETED_STUDENTS)
          return reply({ error: "فهرست شناسه‌های عکس معتبر نیست." }, 400);
        requestedIds = Array.from(new Set(body.student_ids.map((id: unknown) => String(id || "").trim()).filter(Boolean)));
        if (!requestedIds.length) return reply({ ok: true, photos: [] });
      }
      let query = admin.from("sa_students").select("id,class_id,photo_path")
        .not("photo_path", "is", null).limit(requestedIds ? MAX_TARGETED_STUDENTS : 1500);
      if (u.role === "teacher") {
        if (!u.class_ids.length) return reply({ ok: true, photos: [] });
        query = query.in("class_id", u.class_ids);
      }
      // A delta refresh asks only for the changed student IDs; the legacy no-filter
      // list remains available for the one-time initial hydration and explicit recovery.
      if (requestedIds) query = query.in("id", requestedIds);
      const rows = await query;
      if (rows.error) return reply({ error: "دریافت عکس‌ها انجام نشد." }, 500);
      const photos = await Promise.all((rows.data || []).map(async (s: any) => {
        const signed = await admin.storage.from(BUCKET).createSignedUrl(String(s.photo_path), 86400);
        return signed.data?.signedUrl ? { student_id: String(s.id), class_id: String(s.class_id || ""), photo_path: String(s.photo_path), signed_url: signed.data.signedUrl } : null;
      }));
      return reply({ ok: true, photos: photos.filter(Boolean) });
    }
    if (action === "delete") {
      const studentId = String(body.student_id || "");
      const found = await studentFor(studentId);
      if (found.error || !found.data) return reply({ error: "دانش‌آموز پیدا نشد." }, 404);
      if (!canAccessClass(u, String(found.data.class_id || ""))) return reply({ error: "به این کلاس دسترسی ندارید." }, 403);
      const path = String(found.data.photo_path || "");
      if (path) {
        const removed = await admin.storage.from(BUCKET).remove([path]);
        if (removed.error) return reply({ error: "حذف فایل عکس از سرور انجام نشد." }, 500);
      }
      const updated = await admin.from("sa_students").update({ photo_path: null }).eq("id", studentId);
      if (updated.error) return reply({ error: "پاک‌کردن نشانی عکس انجام نشد." }, 500);
      return reply({ ok: true });
    }
    return reply({ error: "عملیات ناشناخته است." }, 400);
  } catch (e) {
    console.error("student-photos", e);
    return reply({ error: "خطای داخلی در مدیریت عکس‌ها." }, 500);
  }
});
