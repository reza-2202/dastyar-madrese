import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) return json({ error: "Server configuration unavailable" }, 500);

    const admin = createClient(url, serviceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const body = await req.json();
    const username = String(body.username || "").trim();
    const password = String(body.password || "");
    const id = String(body.id || "").trim();
    const action = String(body.action || "");

    if (!username || !password || !id || !["save", "share", "delete-student", "delete-award-file"].includes(action)) {
      return json({ error: "درخواست ناقص است" }, 400);
    }

    const { data: authData, error: authError } = await admin.rpc("sa_achievements_auth", {
      p_username: username,
      p_password: password,
    });
    if (authError || !authData) return json({ error: "اعتبار ورود معتبر نیست" }, 401);
    const account = Array.isArray(authData) ? authData[0] : authData;
    if (!account) return json({ error: "اعتبار ورود معتبر نیست" }, 401);

    if (action === "delete-award-file") {
      if (account.role !== "admin") return json({ error: "پاک‌سازی تصویر لوح فقط در اختیار مدیر است" }, 403);
      const path = "awards/" + id + ".png";
      const { error: storageError } = await admin.storage
        .from("teacher-shared-inbox")
        .remove([path]);
      if (storageError) return json({ error: "پاک‌سازی تصویر لوح انجام نشد: " + storageError.message }, 500);
      return json({ ok: true, deleted: true });
    }

    if (action === "delete-student") {
      const { data: student, error: studentError } = await admin
        .from("sa_students")
        .select("id,class_id")
        .eq("id", id)
        .maybeSingle();
      if (studentError || !student) return json({ error: "دانش‌آموز برای پاک‌سازی سوابق پیدا نشد" }, 404);
      if (account.role !== "admin") {
        if (account.role !== "teacher") return json({ error: "دسترسی مجاز نیست" }, 403);
        const { data: cls, error: classError } = await admin
          .from("sa_classes")
          .select("id,teacher_user,teacher_name")
          .eq("id", student.class_id)
          .maybeSingle();
        const allowed = !classError && cls && (
          (Array.isArray(account.class_ids) && account.class_ids.map(String).includes(String(student.class_id))) ||
          String(cls.teacher_user || "").toLowerCase() === String(account.username || username).toLowerCase() ||
          String(cls.teacher_name || "").toLowerCase() === String(account.full_name || "").toLowerCase()
        );
        if (!allowed) return json({ error: "فقط مدیر یا معلم همین کلاس می‌تواند سوابق این دانش‌آموز را حذف کند" }, 403);
      }
      const { data: awards, error: awardsError } = await admin
        .from("sa_achievements")
        .select("id")
        .eq("student_id", id);
      if (awardsError) return json({ error: "خواندن سوابق افتخارات انجام نشد: " + awardsError.message }, 500);
      const { error: deleteError } = await admin
        .from("sa_achievements")
        .delete()
        .eq("student_id", id);
      if (deleteError) return json({ error: "حذف سوابق افتخارات انجام نشد: " + deleteError.message }, 500);
      const paths = (awards || []).map((row: { id: string }) => "awards/" + row.id + ".png");
      if (paths.length) {
        const { error: storageError } = await admin.storage.from("teacher-shared-inbox").remove(paths);
        if (storageError) return json({ error: "سوابق حذف شد اما پاک‌سازی فایل‌های لوح کامل نشد: " + storageError.message }, 500);
      }
      return json({ ok: true, deleted: (awards || []).length });
    }

    const { data: record, error: recordError } = await admin
      .from("sa_achievements")
      .select("id,class_id,status,certificate_path")
      .eq("id", id)
      .maybeSingle();
    if (recordError || !record) return json({ error: "رکورد تقدیرنامه پیدا نشد" }, 404);
    if (record.status !== "approved") return json({ error: "تقدیرنامه هنوز تأیید نشده است" }, 403);

    if (action === "save") {
      if (account.role !== "admin") return json({ error: "صدور لوح فقط در اختیار مدیر است" }, 403);
      const encoded = String(body.imageBase64 || "");
      if (!encoded || encoded.length > 12_000_000) return json({ error: "تصویر لوح معتبر نیست یا بیش از اندازه بزرگ است" }, 413);
      const raw = encoded.replace(/^data:image\/png;base64,/, "");
      const binary = atob(raw);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      const path = `awards/${id}.png`;
      const { error: uploadError } = await admin.storage
        .from("teacher-shared-inbox")
        .upload(path, bytes, { contentType: "image/png", upsert: true, cacheControl: "3600" });
      if (uploadError) return json({ error: "ذخیره امن تصویر لوح انجام نشد: " + uploadError.message }, 500);
      const { error: updateError } = await admin
        .from("sa_achievements")
        .update({ certificate_path: path, updated_at: new Date().toISOString() })
        .eq("id", id);
      if (updateError) {
        await admin.storage.from("teacher-shared-inbox").remove([path]);
        return json({ error: "ثبت مسیر لوح انجام نشد" }, 500);
      }
      return json({ ok: true, saved: true });
    }

    if (account.role !== "admin") {
      if (account.role !== "teacher") return json({ error: "دسترسی مجاز نیست" }, 403);
      const { data: cls, error: classError } = await admin
        .from("sa_classes")
        .select("id,teacher_user,teacher_name")
        .eq("id", record.class_id)
        .maybeSingle();
      const allowed = !classError && cls && (
        (Array.isArray(account.class_ids) && account.class_ids.includes(record.class_id)) ||
        String(cls.teacher_user || "").toLowerCase() === String(account.username || username).toLowerCase() ||
        String(cls.teacher_name || "").toLowerCase() === String(account.full_name || "").toLowerCase()
      );
      if (!allowed) return json({ error: "دسترسی به این کلاس مجاز نیست" }, 403);
    }

    if (!record.certificate_path) return json({ error: "مدیر هنوز تصویر نهایی لوح را صادر نکرده است" }, 404);
    const { data: certificateFile, error: downloadError } = await admin.storage
      .from("teacher-shared-inbox")
      .download(record.certificate_path);
    if (downloadError || !certificateFile) return json({ error: "دریافت امن لوح ممکن نشد" }, 500);
    return new Response(certificateFile, {
      status: 200,
      headers: {
        ...corsHeaders,
        "Content-Type": "image/png",
        "Content-Disposition": "attachment; filename=\"award.png\"",
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "خطای نامشخص سرور" }, 500);
  }
});
