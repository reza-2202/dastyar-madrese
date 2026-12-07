/**
 * Safe, read-only teacher spreadsheet preview.
 *
 * Input: rows already decoded by the caller's spreadsheet reader (for example,
 * XLSX.utils.sheet_to_json). This module never creates accounts or writes data.
 * Passwords, tokens and other credentials are deliberately rejected.
 */
(function (root) {
  'use strict';

  const ALIASES = {
    firstName: ['نام', 'نام کوچک', 'firstname', 'first name', 'given name'],
    lastName: ['نام خانوادگی', 'نام فامیل', 'lastname', 'last name', 'family name', 'surname'],
    employeeId: ['کد پرسنلی', 'شناسه پرسنلی', 'شماره پرسنلی', 'employee id', 'staff id', 'personnel code'],
    phone: ['تلفن', 'شماره تماس', 'موبایل', 'تلفن همراه', 'phone', 'mobile', 'phone number'],
    role: ['نقش', 'سمت', 'نوع کاربر', 'role', 'position'],
    subjects: ['درس', 'دروس', 'تخصص', 'رشته', 'subjects', 'subject', 'specialty'],
    classes: ['کلاس', 'کلاس ها', 'کلاس‌های مجاز', 'پایه و کلاس', 'classes', 'class', 'grade/class'],
    active: ['وضعیت', 'وضعیت فعالیت', 'فعال', 'active', 'status']
  };

  const FORBIDDEN_HEADER = /password|passwd|secret|token|رمز|گذرواژه|کلمه\s*عبور|کلید\s*خصوصی/i;

  function normalize(value) {
    return String(value == null ? '' : value)
      .normalize('NFKC')
      .replace(/[يى]/g, 'ی').replace(/ك/g, 'ک')
      .replace(/[\u200c\u200f\u202a-\u202e]/g, '')
      .toLowerCase().replace(/[\s_\-ـ]+/g, '').trim();
  }

  const HEADER_LOOKUP = Object.fromEntries(
    Object.entries(ALIASES).flatMap(([field, names]) =>
      names.map(name => [normalize(name), field])
    )
  );

  function splitList(value) {
    return String(value == null ? '' : value)
      .split(/[،,;؛\n|]+/)
      .map(item => item.trim()).filter(Boolean);
  }

  function buildClassLookup(classes) {
    const lookup = new Map();
    for (const item of Array.isArray(classes) ? classes : []) {
      if (!item || item.id == null) continue;
      for (const key of [item.id, item.name, item.code, item.title]) {
        const normalized = normalize(key);
        if (normalized) lookup.set(normalized, String(item.id));
      }
    }
    return lookup;
  }

  function previewTeacherImport(rows, options) {
    const opts = options || {};
    const existing = Array.isArray(opts.existingTeachers) ? opts.existingTeachers : [];
    const classLookup = buildClassLookup(opts.classes);
    const result = {
      acceptedForReview: [],
      rows: [],
      summary: { total: Array.isArray(rows) ? rows.length : 0, ready: 0, duplicate: 0, invalid: 0, needsReview: 0 },
      canCreateAccounts: false,
      writesPerformed: 0
    };

    if (!Array.isArray(rows)) {
      result.summary.invalid = 1;
      result.rows.push({ rowNumber: 0, status: 'invalid', errors: ['ورودی باید فهرست ردیف‌های فایل باشد.'] });
      return result;
    }

    const seen = new Set();
    rows.forEach((source, index) => {
      const rowNumber = index + 2;
      const errors = [];
      const warnings = [];
      const mapped = {};
      if (!source || typeof source !== 'object' || Array.isArray(source)) {
        errors.push('ساختار ردیف معتبر نیست.');
      } else {
        for (const [header, value] of Object.entries(source)) {
          if (FORBIDDEN_HEADER.test(header) && String(value == null ? '' : value).trim()) {
            errors.push('ستون حاوی رمز یا اطلاعات محرمانه مجاز نیست؛ فایل را بدون این ستون دوباره آماده کنید.');
          }
          const field = HEADER_LOOKUP[normalize(header)];
          if (field && mapped[field] == null) mapped[field] = value;
        }
      }

      const firstName = String(mapped.firstName || '').trim();
      const lastName = String(mapped.lastName || '').trim();
      const employeeId = String(mapped.employeeId || '').trim();
      const phone = String(mapped.phone || '').trim();
      const roleRaw = normalize(mapped.role || 'معلم');
      const roleMap = new Map([
        ['معلم', 'teacher'], ['دبیر', 'teacher'], ['teacher', 'teacher'],
        ['مدیر', 'principal'], ['principal', 'principal'],
        ['معاون', 'deputy'], ['deputy', 'deputy'],
        ['کارمند', 'staff'], ['staff', 'staff']
      ]);
      const role = roleMap.get(roleRaw);
      const subjectList = splitList(mapped.subjects);
      const classNames = splitList(mapped.classes);
      const classIds = [];

      if (!firstName) errors.push('نام الزامی است.');
      if (!lastName) errors.push('نام خانوادگی الزامی است.');
      if (mapped.role != null && String(mapped.role).trim() && !role) errors.push('نقش/سمت شناخته‌شده نیست.');
      if (phone && !/^[+\d\s()\-]{7,20}$/.test(phone)) errors.push('قالب شماره تماس معتبر نیست.');

      for (const className of classNames) {
        const classId = classLookup.get(normalize(className));
        if (!classId) errors.push('کلاس «' + className + '» در فهرست کلاس‌های مدرسه پیدا نشد.');
        else if (!classIds.includes(classId)) classIds.push(classId);
      }
      if (!classNames.length) warnings.push('کلاسی تعیین نشده است؛ تخصیص باید بعداً توسط مدیر انجام شود.');

      const identity = employeeId
        ? 'employee:' + normalize(employeeId)
        : (phone ? 'phone:' + normalize(phone) : 'name:' + normalize(firstName) + ':' + normalize(lastName));
      const duplicateInFile = seen.has(identity);
      seen.add(identity);
      const duplicateExisting = existing.some(item => {
        if (!item) return false;
        if (employeeId && item.employeeId && normalize(employeeId) === normalize(item.employeeId)) return true;
        if (phone && item.phone && normalize(phone) === normalize(item.phone)) return true;
        return false;
      });
      const duplicate = duplicateInFile || duplicateExisting;
      if (duplicate) warnings.push('احتمال تکراری بودن این معلم وجود دارد؛ پیش از هر اقدامی بررسی شود.');

      const status = errors.length ? 'invalid' : duplicate ? 'duplicate' : warnings.length ? 'needs_review' : 'ready';
      const row = {
        rowNumber, status, firstName, lastName, employeeId, phone,
        role: role || 'teacher', subjects: subjectList, classIds,
        active: !['غیرفعال', 'inactive', '0', 'false'].includes(normalize(mapped.active)),
        errors, warnings
      };
      result.rows.push(row);
      if (status === 'ready') result.summary.ready++;
      else if (status === 'duplicate') result.summary.duplicate++;
      else if (status === 'invalid') result.summary.invalid++;
      else result.summary.needsReview++;
      if (status === 'ready' || status === 'needs_review') result.acceptedForReview.push(row);
    });

    return result;
  }

  const api = Object.freeze({ previewTeacherImport });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DASTYAR_TEACHER_IMPORT_PREVIEW = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
