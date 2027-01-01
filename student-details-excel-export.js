/* Dastyar student-details Excel export — isolated, read-only output module.
 * This module does not write to app storage, call Supabase, or alter student records.
 */
(function (global) {
  'use strict';

  var excelJsLoader = null;
  var CUSTOM_COLUMN_COUNT = 20;
  var EXCLUDED_KEYS = /^(id|.*_id|created_at|updated_at|school_id|teacher_id|user_id|photo.*|image.*|avatar.*|password.*|token.*|secret.*|auth.*|session.*|api_key.*)$/i;
  var LABELS = {
    first_name: 'نام',
    last_name: 'نام خانوادگی',
    code: 'کد دانش‌آموزی / کد ملی',
    father_name: 'نام پدر',
    mother_name: 'نام مادر',
    father_job: 'شغل پدر',
    mother_job: 'شغل مادر',
    father_education: 'تحصیلات پدر',
    mother_education: 'تحصیلات مادر',
    birth_order: 'ترتیب تولد',
    religion: 'مذهب',
    nationality: 'ملیت',
    low_income: 'وضعیت کم‌برخوردار',
    father_phone: 'تلفن پدر',
    mother_phone: 'تلفن مادر',
    guardian_phone: 'تلفن سرپرست',
    shad_phone: 'تلفن شاد',
    emergency_phone_1: 'شماره اضطراری ۱',
    emergency_phone_2: 'شماره اضطراری ۲',
    emergency_phone_3: 'شماره اضطراری ۳',
    gender: 'جنسیت',
    birth_date: 'تاریخ تولد',
    address: 'نشانی',
    guardian_name: 'نام سرپرست دانش‌آموز',
    guardian_relationship: 'نسبت سرپرست',
    financial_status: 'وضعیت مالی'
  };
  var FIELD_ORDER = [
    'first_name', 'last_name', 'code', 'father_name', 'mother_name',
    'father_job', 'mother_job', 'father_education', 'mother_education',
    'birth_order', 'religion', 'nationality', 'low_income',
    'father_phone', 'mother_phone', 'guardian_phone', 'shad_phone',
    'emergency_phone_1', 'emergency_phone_2', 'emergency_phone_3',
    'gender', 'birth_date', 'address', 'guardian_name',
    'guardian_relationship', 'financial_status'
  ];
  var DROPDOWNS = {
    'مذهب': ['شیعه', 'اهل سنت'],
    'تحصیلات پدر': ['بی‌سواد', 'ابتدایی', 'متوسطه اول', 'متوسطه دوم', 'دیپلم', 'فوق دیپلم', 'کارشناسی', 'کارشناسی ارشد', 'دکتری', 'حوزوی', 'سایر'],
    'تحصیلات مادر': ['بی‌سواد', 'ابتدایی', 'متوسطه اول', 'متوسطه دوم', 'دیپلم', 'فوق دیپلم', 'کارشناسی', 'کارشناسی ارشد', 'دکتری', 'حوزوی', 'سایر'],
    'شغل پدر': ['کارمند', 'کارگر', 'معلم', 'کشاورز', 'دامدار', 'راننده', 'بازنشسته', 'آزاد', 'فروشنده', 'پزشک', 'پرستار', 'مهندس', 'دانشجو', 'بیکار', 'سایر'],
    'شغل مادر': ['خانه‌دار', 'کارمند', 'معلم', 'کارگر', 'کشاورز', 'فروشنده', 'پزشک', 'پرستار', 'مهندس', 'بازنشسته', 'آزاد', 'سایر'],
    'وضعیت مالی': ['مناسب', 'متوسط', 'نیازمند حمایت', 'بسیار نیازمند حمایت', 'نامشخص'],
    'وضعیت کم‌برخوردار': ['بله', 'خیر', 'نامشخص'],
    'نسبت سرپرست': ['پدر', 'مادر', 'پدربزرگ', 'مادربزرگ', 'عمو', 'عمه', 'دایی', 'خاله', 'برادر', 'خواهر', 'قیم قانونی', 'سایر'],
    'جنسیت': ['پسر', 'دختر']
  };

  function notify(message) {
    if (typeof global.toast === 'function') global.toast(message);
    else if (global.console && console.warn) console.warn(message);
  }

  function loadExcelJS() {
    if (global.ExcelJS) return Promise.resolve(global.ExcelJS);
    if (excelJsLoader) return excelJsLoader;
    excelJsLoader = new Promise(function (resolve, reject) {
      var script = document.createElement('script');
      script.src = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
      script.async = true;
      script.onload = function () {
        if (global.ExcelJS) resolve(global.ExcelJS);
        else reject(new Error('کتابخانه ساخت اکسل بارگذاری نشد'));
      };
      script.onerror = function () {
        excelJsLoader = null;
        reject(new Error('دریافت کتابخانه اکسل ناموفق بود؛ اتصال اینترنت را بررسی کنید'));
      };
      document.head.appendChild(script);
    });
    return excelJsLoader;
  }

  function safeValue(value) {
    if (value == null) return '';
    if (typeof value === 'object') {
      if (Array.isArray(value)) return value.filter(function (item) {
        return ['string', 'number', 'boolean'].indexOf(typeof item) >= 0;
      }).join('، ');
      return '';
    }
    if (typeof value === 'string' && (value.indexOf('data:image') === 0 || value.length > 5000)) return '';
    return value;
  }

  function classLabel(student, classes) {
    var item = (classes || []).find(function (entry) {
      return entry && String(entry.id) === String(student.class_id);
    });
    return item ? (item.label || item.name || [item.grade, item.section].filter(Boolean).join(' ')) : '';
  }

  function visibleStudents(source) {
    if (typeof cache === 'undefined' || !cache || !Array.isArray(cache.students)) {
      throw new Error('فهرست دانش‌آموزان در حافظه برنامه در دسترس نیست');
    }
    var list;
    if (source === 'admin') {
      if (typeof global.studentDataAdmin !== 'function' || !global.studentDataAdmin()) return [];
      list = cache.students.slice();
    } else {
      if (!window.user || ['admin', 'manager', 'teacher'].indexOf(window.user.role) < 0) {
        throw new Error('دسترسی به خروجی مشخصات دانش‌آموزان مجاز نیست');
      }
      if (window.user.role === 'teacher') {
        if (typeof global.myStudents !== 'function') throw new Error('فهرست کلاس‌های مجاز معلم در دسترس نیست');
        list = global.myStudents();
      } else {
        list = cache.students.slice();
      }
      var classSelect = document.getElementById('sf-class');
      if (classSelect && classSelect.value) {
        list = list.filter(function (student) {
          return String(student.class_id) === String(classSelect.value);
        });
      }
    }
    if (typeof global.sortStudentsByLastName === 'function') list = global.sortStudentsByLastName(list);
    return list;
  }

  function styleHeader(row) {
    row.height = 32;
    row.eachCell(function (cell) {
      cell.font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF174A7E' } };
      cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        bottom: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        left: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        right: { style: 'thin', color: { argb: 'FFD6E3F0' } }
      };
    });
  }

  function styleDataRow(row, rowNumber) {
    row.height = 24;
    row.eachCell({ includeEmpty: true }, function (cell) {
      cell.font = { name: 'Tahoma', size: 10, color: { argb: 'FF243447' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: rowNumber % 2 === 0 ? 'FFEAF3FF' : 'FFFFFFFF' } };
      cell.alignment = { horizontal: 'right', vertical: 'middle', wrapText: true };
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        bottom: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        left: { style: 'thin', color: { argb: 'FFD6E3F0' } },
        right: { style: 'thin', color: { argb: 'FFD6E3F0' } }
      };
    });
  }

  function addListValidation(sheet, column, lastRow, options) {
    var firstRow = 2;
    var endRow = Math.max(lastRow, 101);
    var formula = '"' + options.join(',') + '"';
    sheet.dataValidations.add(
      sheet.getColumn(column).letter + firstRow + ':' + sheet.getColumn(column).letter + endRow,
      {
        type: 'list',
        allowBlank: true,
        formulae: [formula],
        showInputMessage: true,
        promptTitle: 'انتخاب یا ورود مقدار',
        prompt: 'از فهرست انتخاب کنید؛ در صورت نیاز مقدار دلخواه را وارد کنید.',
        showErrorMessage: true,
        errorStyle: 'warning',
        errorTitle: 'مقدار خارج از فهرست',
        error: 'می‌توانید مقدار دلخواه را نیز ثبت کنید.'
      }
    );
  }

  function addManagementSheet(workbook) {
    var sheet = workbook.addWorksheet('مدیریت ستون‌ها', { properties: { defaultRowHeight: 23 } });
    sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1, showGridLines: false }];
    sheet.columns = [{ width: 10 }, { width: 34 }, { width: 72 }];
    sheet.addRow(['ردیف', 'عنوان ستون سفارشی', 'راهنما']);
    styleHeader(sheet.getRow(1));
    for (var i = 1; i <= CUSTOM_COLUMN_COUNT; i++) {
      var row = sheet.addRow([i, 'ستون سفارشی ' + i, 'برای ساخت ستون جدید، این عنوان را با نام دلخواه فارسی جایگزین کنید.']);
      styleDataRow(row, row.number);
      row.getCell(2).font = { name: 'Tahoma', size: 10, bold: true, color: { argb: 'FF174A7E' } };
    }
    sheet.getCell('A23').value = 'توجه';
    sheet.getCell('B23').value = 'عنوان‌های این شیت به‌صورت خودکار در ستون‌های سفارشی شیت اطلاعات دانش‌آموزان نمایش داده می‌شوند. اطلاعات این ستون‌ها فقط در همین فایل اکسل ذخیره می‌شوند و به برنامه برگردانده نمی‌شوند.';
    sheet.mergeCells('B23:C24');
    sheet.getCell('A23').font = { name: 'Tahoma', bold: true, color: { argb: 'FF174A7E' } };
    sheet.getCell('B23').alignment = { horizontal: 'right', vertical: 'top', wrapText: true };
    sheet.getCell('B23').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF7E6' } };
    return sheet;
  }

  function buildWorkbook(ExcelJS, students) {
    var workbook = new ExcelJS.Workbook();
    workbook.creator = 'دستیار مدرسه و معلم';
    workbook.subject = 'گزارش مشخصات دانش‌آموزان';
    workbook.title = 'فهرست مشخصات دانش‌آموزان';
    workbook.created = new Date();
    workbook.calcProperties = { calcMode: 'auto', fullCalcOnLoad: true, forceFullCalc: true };

    var sheet = workbook.addWorksheet('اطلاعات دانش‌آموزان', { properties: { defaultRowHeight: 24 } });
    addManagementSheet(workbook);
    sheet.views = [{ rightToLeft: true, state: 'frozen', ySplit: 1, xSplit: 2, showGridLines: false }];

    var keys = FIELD_ORDER.slice();
    var extraKeys = [];
    students.forEach(function (student) {
      Object.keys(student || {}).forEach(function (key) {
        if (keys.indexOf(key) < 0 && !EXCLUDED_KEYS.test(key) && key !== 'class_id' && key !== 'class_label') extraKeys.push(key);
      });
    });
    extraKeys = Array.from(new Set(extraKeys));
    keys = keys.concat(extraKeys);

    var headers = ['نام کلاس'].concat(keys.map(function (key) {
      return LABELS[key] || (typeof STUDENT_FIELD_LABELS !== 'undefined' && STUDENT_FIELD_LABELS[key]) || key.replace(/_/g, ' ');
    }));
    headers = headers.concat(Array.from({ length: CUSTOM_COLUMN_COUNT }, function (_, index) {
      return 'ستون سفارشی ' + (index + 1);
    }));

    var headerRow = sheet.addRow(headers);
    styleHeader(headerRow);
    for (var customIndex = 0; customIndex < CUSTOM_COLUMN_COUNT; customIndex++) {
      var customColumn = headers.length - CUSTOM_COLUMN_COUNT + customIndex + 1;
      headerRow.getCell(customColumn).value = {
        formula: "'مدیریت ستون‌ها'!B" + (customIndex + 2),
        result: 'ستون سفارشی ' + (customIndex + 1)
      };
    }

    students.forEach(function (student) {
      var values = [classLabel(student, cache.classes)];
      keys.forEach(function (key) {
        var value = safeValue(student[key]);
        if (key === 'low_income' && typeof value === 'boolean') value = value ? 'بله' : 'خیر';
        values.push(value);
      });
      for (var j = 0; j < CUSTOM_COLUMN_COUNT; j++) values.push('');
      var row = sheet.addRow(values);
      styleDataRow(row, row.number);
    });

    sheet.columns = headers.map(function (header, index) {
      var width = index === 0 ? 20 : Math.min(30, Math.max(16, String(header).length + 5));
      return { width: width };
    });
    var lastRow = Math.max(1, students.length + 1);
    sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: lastRow, column: headers.length } };

    var columnByLabel = {};
    headers.forEach(function (header, index) { columnByLabel[header] = index + 1; });
    Object.keys(DROPDOWNS).forEach(function (label) {
      if (columnByLabel[label]) addListValidation(sheet, columnByLabel[label], lastRow, DROPDOWNS[label]);
    });

    var guide = workbook.addWorksheet('راهنمای فایل');
    guide.views = [{ rightToLeft: true, showGridLines: false }];
    guide.columns = [{ width: 28 }, { width: 100 }];
    guide.addRow(['موضوع', 'توضیحات']);
    styleHeader(guide.getRow(1));
    [
      ['تعداد دانش‌آموزان', students.length],
      ['تاریخ تهیه فایل', new Date().toLocaleDateString('fa-IR')],
      ['مدرسه', 'دبستان شهید فتح‌الله فلاح‌پور'],
      ['فیلتر', 'در شیت اطلاعات دانش‌آموزان، از فلش کنار عنوان هر ستون برای فیلتر و مرتب‌سازی استفاده کنید.'],
      ['فهرست‌های کشویی', 'برای مذهب، تحصیلات، شغل، وضعیت مالی، وضعیت کم‌برخورداری، جنسیت و نسبت سرپرست فهرست کشویی فعال است. در صورت نیاز می‌توانید مقدار دلخواه وارد کنید.'],
      ['ستون‌های جدید', 'به شیت مدیریت ستون‌ها بروید و عنوان ستون سفارشی را در ستون دوم تغییر دهید؛ عنوان در شیت اطلاعات دانش‌آموزان به‌صورت خودکار به‌روزرسانی می‌شود.'],
      ['ذخیره اطلاعات تکمیلی', 'اطلاعاتی که در این فایل وارد می‌کنید فقط در فایل اکسل باقی می‌مانند و هیچ تغییری در اطلاعات برنامه یا پایگاه داده ایجاد نمی‌کنند.'],
      ['توجه', 'برای حفظ اطلاعات، فایل را پس از ویرایش با قالب Excel Workbook (*.xlsx) ذخیره کنید.']
    ].forEach(function (values, index) {
      var row = guide.addRow(values);
      styleDataRow(row, row.number);
      if (index === 0) row.getCell(2).font = { name: 'Tahoma', size: 10, bold: true };
    });
    return workbook;
  }

  global.exportStudentDetailsExcel = async function (source) {
    try {
      var students = visibleStudents(source || 'students');
      if (!students.length) {
        notify('دانش‌آموزی برای تهیه خروجی در محدوده انتخاب‌شده وجود ندارد');
        return;
      }
      notify('در حال آماده‌سازی فایل اکسل مشخصات دانش‌آموزان…');
      var ExcelJS = await loadExcelJS();
      var workbook = buildWorkbook(ExcelJS, students);
      var buffer = await workbook.xlsx.writeBuffer();
      var blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      var filename = 'مشخصات_دانش‌آموزان_' + new Date().toISOString().slice(0, 10) + '.xlsx';
      if (typeof global.downloadExcelBlob === 'function') global.downloadExcelBlob(blob, filename);
      else {
        var url = URL.createObjectURL(blob);
        var anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
      }
      notify('فایل اکسل مشخصات دانش‌آموزان آماده شد');
    } catch (error) {
      if (global.console && console.error) console.error('[Student Excel Export]', error);
      notify('تهیه فایل اکسل انجام نشد: ' + (error && error.message ? error.message : String(error)));
    }
  };
})(window);
