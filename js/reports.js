/**
 * Church QR Attendance System - Reports & Microsoft Word (.docx/.doc) Exporter
 * Official Branding: كنيسة مارمينا العجايبي بكوم المحرص - إعداد خدام
 * Full 7-Day Attendance Matrix & Multi-Year Calendar Exporter (2024 - 2030)
 */

import { getAllStudents, getStudentById, normalizeArabic } from "./students.js";
import { getStudentAttendanceHistory, getWeekAttendance, getWeeklyAttendanceMatrix, getPartName, getDemoAttendance } from "./attendance.js";
import { formatDateArabic, getWeekDetails, getCurrentWeekId, getActualDayDate, CHURCH_INFO, ALL_DAYS, ATTENDANCE_PARTS, STAGES, STAGE_GROUPS, getIndividualStages, mapLegacyGradeToStage, calculateServiceOccurrencesInPeriod } from "./utils.js";
import { logActivity } from "./activity.js";

export const REPORT_DAY_ORDER = ["saturday", "sunday", "monday", "tuesday", "wednesday", "thursday", "friday"];

export const REPORT_SERVICES = [
  { id: "saturday_vespers", day: "saturday", dayName: "السبت", part: "vespers", name: "صلاة العشية (السبت)", shortName: "عشية السبت", baseName: "صلاة العشية", icon: "fa-church" },
  { id: "sunday_mass", day: "sunday", dayName: "الأحد", part: "mass", name: "قداس الأحد", shortName: "قداس الأحد", baseName: "القداس الإلهي", icon: "fa-cross" },
  { id: "monday_marathon", day: "monday", dayName: "الإثنين", part: "marathon", name: "ماراثون الإثنين", shortName: "ماراثون الإثنين", baseName: "الماراثون", icon: "fa-person-running" },
  { id: "tuesday_marathon", day: "tuesday", dayName: "الثلاثاء", part: "marathon", name: "ماراثون الثلاثاء", shortName: "ماراثون الثلاثاء", baseName: "الماراثون", icon: "fa-person-running" },
  { id: "wednesday_mass", day: "wednesday", dayName: "الأربعاء", part: "mass", name: "قداس الأربعاء", shortName: "قداس الأربعاء", baseName: "القداس الإلهي", icon: "fa-cross" },
  { id: "thursday_tasbeha", day: "thursday", dayName: "الخميس", part: "tasbeha", name: "تسبيحة الخميس", shortName: "تسبيحة الخميس", baseName: "التسبيحة", icon: "fa-music" },
  { id: "thursday_lecture1", day: "thursday", dayName: "الخميس", part: "lecture1", name: "محاضرة الخميس", shortName: "محاضرة الخميس", baseName: "المحاضرة", icon: "fa-book-open" },
  { id: "thursday_spiritualNotebook", day: "thursday", dayName: "الخميس", part: "spiritualNotebook", name: "النوتة الروحية (الخميس)", shortName: "النوتة الروحية", baseName: "النوتة الروحية", icon: "fa-feather" },
  { id: "friday_mass", day: "friday", dayName: "الجمعة", part: "mass", name: "قداس الجمعة", shortName: "قداس الجمعة", baseName: "القداس الإلهي", icon: "fa-cross" },
  { id: "friday_lecture2", day: "friday", dayName: "الجمعة", part: "lecture2", name: "محاضرة الجمعة", shortName: "محاضرة الجمعة", baseName: "المحاضرة", icon: "fa-graduation-cap" },
  { id: "friday_lesson", day: "friday", dayName: "الجمعة", part: "lesson", name: "درس الخدمة (الجمعة)", shortName: "درس الخدمة", baseName: "درس الخدمة", icon: "fa-book-bible" }
];

export function resolveSelectedServices(selectedServiceIds = null) {
  if (!Array.isArray(selectedServiceIds) || selectedServiceIds.length === 0) {
    return [...REPORT_SERVICES];
  }
  const idSet = new Set(selectedServiceIds);
  const filtered = REPORT_SERVICES.filter(s => idSet.has(s.id));
  return filtered.length > 0 ? filtered : [...REPORT_SERVICES];
}

function recordMatchesService(record, svc) {
  if (!record || !svc) return false;
  let recDay = record.day || "";
  if (!recDay && record.dateIso) {
    const DAY_KEYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
    const d = new Date(`${String(record.dateIso).slice(0, 10)}T12:00:00`);
    if (!isNaN(d.getTime())) recDay = DAY_KEYS[d.getDay()];
  }
  if (svc.day && recDay !== svc.day) {
    return false;
  }
  if (record.part === svc.part || record.part === svc.id) return true;
  if (record.part === "lecture" && (svc.part === "lecture1" || svc.part === "lecture2")) return true;
  if (record.partName && (record.partName.includes(svc.name) || (svc.baseName && record.partName.includes(svc.baseName)))) return true;
  return false;
}

export function normalizeSelectedDays(selectedDays = []) {
  const normalized = Array.isArray(selectedDays) ? selectedDays : [];
  const choices = normalized.filter(Boolean);
  if (!choices.length) return [...REPORT_DAY_ORDER];
  return [...new Set(choices.filter(day => REPORT_DAY_ORDER.includes(day)))];
}

export function buildReportFilters(options = {}) {
  const mode = options.mode || "week";
  const selectedServices = Array.isArray(options.selectedServiceIds) && options.selectedServiceIds.length > 0
    ? resolveSelectedServices(options.selectedServiceIds)
    : null;
  const selectedDays = selectedServices
    ? [...new Set(selectedServices.map(s => s.day))]
    : normalizeSelectedDays(options.selectedDays);
  const selectedDaySet = new Set(selectedDays);

  let startDate = options.startDate || null;
  let endDate = options.endDate || null;

  if (mode === "week" && options.weekId) {
    const saturday = getActualDayDate(options.weekId, "saturday");
    const friday = getActualDayDate(options.weekId, "friday");
    startDate = saturday.dateIso;
    endDate = friday.dateIso;
  } else if (mode === "month" && options.month && /^\d{4}-\d{2}$/.test(options.month)) {
    const [y, m] = options.month.split("-").map(Number);
    const lastDayNum = new Date(y, m, 0).getDate();
    startDate = `${y}-${String(m).padStart(2, "0")}-01`;
    endDate = `${y}-${String(m).padStart(2, "0")}-${String(lastDayNum).padStart(2, "0")}`;
  } else if (mode === "custom") {
    startDate = options.startDate || startDate;
    endDate = options.endDate || endDate;
  }

  return {
    mode,
    weekId: options.weekId || null,
    month: options.month || null,
    startDate,
    endDate,
    selectedDays,
    selectedDaySet,
    selectedServices
  };
}

function recordMatchesReportFilters(record, filters) {
  if (!record || !record.day) return true;
  if (filters.selectedServices && filters.selectedServices.length > 0) {
    const matched = filters.selectedServices.some(svc => recordMatchesService(record, svc));
    if (!matched) return false;
  } else if (filters.selectedDaySet && filters.selectedDaySet.size && !filters.selectedDaySet.has(record.day)) {
    return false;
  }
  if (filters.startDate && record.dateIso && record.dateIso < filters.startDate) {
    return false;
  }
  if (filters.endDate && record.dateIso && record.dateIso > filters.endDate) {
    return false;
  }
  return true;
}

/**
 * Calculates comprehensive attendance statistics for a single student across all 7 days and specific weeks
 */
export async function calculateStudentStats(studentId, targetWeekId = null, filters = {}) {
  const student = await getStudentById(studentId);
  if (!student) return null;

  const reportFilters = buildReportFilters({ ...filters, weekId: targetWeekId || filters.weekId || null });
  let history = await getStudentAttendanceHistory(studentId);

  history = history.filter((record) => recordMatchesReportFilters(record, reportFilters));
  if (targetWeekId && !reportFilters.startDate && !reportFilters.endDate) {
    history = history.filter(r => r.weekId === targetWeekId);
  }

  const presentCount = history.filter(r => r.status === "present").length;
  const absentCount = history.filter(r => r.status === "absent").length;
  const totalSlots = presentCount + absentCount;
  const rate = totalSlots > 0 ? Math.round((presentCount / totalSlots) * 100) : 0;

  // Group by week
  const weeksMap = {};
  history.forEach(rec => {
    if (!weeksMap[rec.weekId]) {
      weeksMap[rec.weekId] = {
        weekId: rec.weekId,
        saturday: {},
        sunday: {},
        monday: {},
        tuesday: {},
        wednesday: {},
        thursday: {},
        friday: {}
      };
    }
    if (rec.day && rec.part) {
      if (!weeksMap[rec.weekId][rec.day]) {
        weeksMap[rec.weekId][rec.day] = {};
      }
      weeksMap[rec.weekId][rec.day][rec.part] = {
        status: rec.status,
        partName: rec.partName || getPartName(rec.day, rec.part),
        dateArabic: rec.dateArabic || "",
        timeStr: rec.timeStr || "",
        timestamp: rec.timestamp || ""
      };
    }
  });

  return {
    student,
    presentCount,
    absentCount,
    totalSlots,
    rate,
    weeksCount: Object.keys(weeksMap).length,
    weeksMap,
    rawHistory: history
  };
}

/**
 * Generates and downloads an Official Detailed Microsoft Word (.doc) report for a Single Student
 * Includes exact day, part, date, time, and status for every session
 */
export async function exportStudentWordReport(studentId, selectedWeekId = null, reportOptions = {}) {
  const stats = await calculateStudentStats(studentId, selectedWeekId, reportOptions);
  if (!stats) return;

  const { student, presentCount, absentCount, totalSlots, rate, weeksMap } = stats;
  const currentDate = formatDateArabic(new Date());
  const selectedServices = Array.isArray(reportOptions.selectedServiceIds) && reportOptions.selectedServiceIds.length > 0
    ? resolveSelectedServices(reportOptions.selectedServiceIds)
    : null;
  const selectedDays = selectedServices
    ? [...new Set(selectedServices.map(s => s.day))]
    : normalizeSelectedDays(reportOptions.selectedDays);
  const daysList = selectedDays.length ? selectedDays : ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

  const builtFilters = buildReportFilters({ ...reportOptions, weekId: selectedWeekId || reportOptions.weekId || null });
  let selectedRangeLabel = "كافة السجلات";
  if (builtFilters.mode === "week" && builtFilters.weekId) {
    selectedRangeLabel = `أسبوع ${builtFilters.weekId}`;
  } else if (builtFilters.startDate || builtFilters.endDate) {
    selectedRangeLabel = `من ${builtFilters.startDate || "..."} إلى ${builtFilters.endDate || "..."}`;
  }
  const selectedServicesNote = selectedServices
    ? ` | الخدمات المختارة: ${selectedServices.map(s => s.name).join("، ")}`
    : "";

  // 1. Build Granular Session-by-Session Table Rows
  let detailedRows = "";
  const sortedWeeks = Object.keys(weeksMap).sort().reverse();

  let sessionIndex = 1;
  sortedWeeks.forEach(wId => {
    const wData = weeksMap[wId];
    daysList.forEach(dayKey => {
      const partsMap = wData[dayKey] || {};
      const dayDate = getActualDayDate(wId, dayKey);
      let definedParts = ATTENDANCE_PARTS[dayKey] || [];
      if (selectedServices) {
        definedParts = definedParts.filter(defPart =>
          selectedServices.some(svc => svc.day === dayKey && svc.part === defPart.id)
        );
      }

      definedParts.forEach(defPart => {
        const sessionRecord = partsMap[defPart.id];
        const isPresent = sessionRecord && sessionRecord.status === "present";
        const isAbsent = sessionRecord && sessionRecord.status === "absent";
        const statusHtml = isPresent 
          ? `<span style="color:#059669; font-weight:bold;">✅ حاضر</span>` 
          : (isAbsent ? `<span style="color:#dc2626; font-weight:bold;">❌ غائب</span>` : `<span style="color:#9ca3af;">— لم يُسجل</span>`);

        const timeDisplay = sessionRecord?.timeStr || (sessionRecord?.timestamp ? new Date(sessionRecord.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true }) : "—");

        detailedRows += `
          <tr>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; font-weight:bold;">${sessionIndex++}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; background:#f8fafc;">${wId}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; color:#1e1b4b;">${dayDate.dayName}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; color:#475569;">${dayDate.dateArabic}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; font-weight:bold; color:#4338ca;">${defPart.name}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center;">${statusHtml}</td>
            <td style="padding:6px 8px; border:1px solid #cbd5e1; text-align:center; color:#64748b; font-size:9pt;">${timeDisplay}</td>
          </tr>
        `;
      });
    });
  });

  if (!detailedRows) {
    detailedRows = `<tr><td colspan="7" style="text-align:center; padding:15px; color:#64748b;">لا توجد سجلات حضور مسجلة لهذا الطالب وفق الفلتر المحدد</td></tr>`;
  }

  // 2. Build Weekly Summary Matrix Table (showing only selected days/services)
  const dayHeaderLabels = {
    saturday: "السبت (العشية)",
    sunday: "الأحد (القداس)",
    monday: "الإثنين (الماراثون)",
    tuesday: "الثلاثاء (الماراثون)",
    wednesday: "الأربعاء (القداس)",
    thursday: "الخميس (تسبيحة/محاضرة)",
    friday: "الجمعة (قداس/درس)"
  };

  const summaryCols = selectedServices
    ? selectedServices.map(svc => ({
        key: svc.id,
        label: svc.name,
        getStatus: (wData) => {
          const rec = (wData[svc.day] || {})[svc.part];
          if (rec?.status === "present") return `<span style="color:#059669; font-weight:bold;">✅ حاضر</span>`;
          if (rec?.status === "absent") return `<span style="color:#dc2626; font-weight:bold;">❌ غائب</span>`;
          return `<span style="color:#9ca3af;">—</span>`;
        }
      }))
    : daysList.map(dKey => ({
        key: dKey,
        label: dayHeaderLabels[dKey] || dKey,
        getStatus: (wData) => {
          const parts = wData[dKey] || {};
          const vals = Object.values(parts);
          if (vals.some(v => v.status === "present")) return `<span style="color:#059669; font-weight:bold;">✅ حاضر</span>`;
          if (vals.length > 0 && vals.every(v => v.status === "absent")) return `<span style="color:#dc2626; font-weight:bold;">❌ غائب</span>`;
          return `<span style="color:#9ca3af;">—</span>`;
        }
      }));

  let summaryRows = "";
  sortedWeeks.forEach(wId => {
    const wData = weeksMap[wId];
    summaryRows += `
      <tr>
        <td style="padding:7px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; background:#f8fafc;">${wId}</td>
        ${summaryCols.map(c => `<td style="padding:7px; border:1px solid #cbd5e1; text-align:center;">${c.getStatus(wData)}</td>`).join("")}
      </tr>
    `;
  });

  const wordContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset="utf-8">
      <title>تقرير حضور الطالب - ${student.name}</title>
      <style>
        body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; background-color: #ffffff; color: #1e293b; margin: 20px; }
        .header { text-align: center; border-bottom: 2px solid #4338ca; padding-bottom: 12px; margin-bottom: 18px; }
        .header h1 { color: #1e1b4b; font-size: 20pt; margin: 0 0 4px 0; font-weight: 800; }
        .header h2 { color: #b45309; font-size: 14pt; margin: 0 0 6px 0; font-weight: 700; }
        .header h3 { color: #4338ca; font-size: 12pt; margin: 0; }
        .meta-box { width: 100%; border-collapse: collapse; margin-bottom: 18px; }
        .meta-box td { padding: 7px 10px; border: 1px solid #e2e8f0; background: #f8fafc; font-size: 10.5pt; }
        .meta-label { font-weight: bold; color: #4338ca; width: 22%; }
        .stats-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; text-align: center; }
        .stats-table th { background: #3730a3; color: white; padding: 8px; border: 1px solid #3730a3; font-size: 10.5pt; }
        .stats-table td { padding: 10px; border: 1px solid #cbd5e1; font-size: 12pt; font-weight: bold; background: #f8fafc; }
        .data-table { width: 100%; border-collapse: collapse; margin-top: 10px; margin-bottom: 20px; font-size: 9.5pt; }
        .data-table th { background: #1e1b4b; color: #fbbf24; padding: 8px 6px; border: 1px solid #1e1b4b; text-align: center; }
        .footer { text-align: center; font-size: 9pt; color: #64748b; margin-top: 25px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>كنيسة مارمينا العجايبي بكوم المحرص</h1>
        <h2>إعداد خدام</h2>
        <h3>تقرير المتابعة الفردي التفصيلي لحضور وغياب الطالب</h3>
      </div>

      <table class="meta-box">
        <tr>
          <td class="meta-label">اسم الطالب:</td>
          <td><strong style="font-size:12pt; color:#1e1b4b;">${student.name}</strong></td>
          <td class="meta-label">المرحلة / الصف:</td>
          <td><strong>${student.grade}</strong></td>
        </tr>
        <tr>
          <td class="meta-label">كود الطالب (Code):</td>
          <td><strong style="color:#b45309; font-family:monospace;">${student.studentCode || student.studentId}</strong></td>
          <td class="meta-label">رمز الكارنيه (QR ID):</td>
          <td>${student.qrId}</td>
        </tr>
        <tr>
          <td class="meta-label">تاريخ استخراج التقرير:</td>
          <td colspan="3">${currentDate} (${selectedRangeLabel})${selectedServicesNote}</td>
        </tr>
      </table>

      <h4 style="color:#1e1b4b; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 10px;">📊 ملخص الإحصائيات ونسبة الحضور</h4>
      <table class="stats-table">
        <tr>
          <th>إجمالي الحضور (جلسات)</th>
          <th>إجمالي الغياب (جلسات)</th>
          <th>إجمالي الجلسات المسجلة</th>
          <th>نسبة الالتزام الإجمالية</th>
        </tr>
        <tr>
          <td style="color:#059669;">${presentCount}</td>
          <td style="color:#dc2626;">${absentCount}</td>
          <td>${totalSlots}</td>
          <td style="color:#4338ca; font-size:15pt;">${rate}%</td>
        </tr>
      </table>

      <h4 style="color:#1e1b4b; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 10px;">📋 السجل التفصيلي اليومي لكل قسم وجلسة</h4>
      <table class="data-table">
        <thead>
          <tr>
            <th style="width:4%;">م</th>
            <th style="width:12%;">الأسبوع</th>
            <th style="width:12%;">اليوم</th>
            <th style="width:18%;">التاريخ الفعلي</th>
            <th style="width:24%;">القسم / الخدمة</th>
            <th style="width:15%;">الحالة</th>
            <th style="width:15%;">وقت التسجيل</th>
          </tr>
        </thead>
        <tbody>
          ${detailedRows}
        </tbody>
      </table>

      <h4 style="color:#1e1b4b; border-bottom: 2px solid #e2e8f0; padding-bottom: 4px; margin-bottom: 10px;">📅 ملخص الحضور الأسبوعي (وفق الاختيارات المحددة)</h4>
      <table class="data-table">
        <thead>
          <tr>
            <th>الأسبوع</th>
            ${summaryCols.map(c => `<th>${c.label}</th>`).join("")}
          </tr>
        </thead>
        <tbody>
          ${summaryRows || `<tr><td colspan="${summaryCols.length + 1}" style="text-align:center; padding:12px; color:#64748b;">لا توجد أسابيع مسجلة في النطاق المحدد</td></tr>`}
        </tbody>
      </table>

      <div class="footer">
        <strong>كنيسة مارمينا العجايبي بكوم المحرص — إعداد خدام</strong><br>
        تم استخراج هذا التقرير التفصيلي آلياً عبر نظام إدارة الحضور الذكي
      </div>
    </body>
    </html>
  `;

  const fileName = `تقرير_طالب_${student.name.replace(/\s+/g, '_')}_${selectedWeekId || 'شامل'}_${new Date().toISOString().split('T')[0]}.doc`;
  downloadWordFile(wordContent, fileName);
  await logActivity("تصدير تقرير Word لطالب", { studentName: student.name, studentId, selectedWeekId }, studentId, "report_export");
}

/**
 * Helper: Groups an array of student objects by individual stage (preserving canonical STAGES order)
 */
function groupStudentsByIndividualStage(studentsList) {
  const stageOrder = getIndividualStages(studentsList);
  const buckets = new Map();
  stageOrder.forEach(st => buckets.set(st, []));

  studentsList.forEach(s => {
    const stageName = mapLegacyGradeToStage(s.stage || s.grade || "غير محدد");
    if (!buckets.has(stageName)) {
      buckets.set(stageName, []);
    }
    buckets.get(stageName).push(s);
  });

  const sections = [];
  buckets.forEach((list, stageName) => {
    if (list.length > 0) {
      list.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));
      sections.push({ stageName, students: list });
    }
  });
  return sections;
}

/**
 * Generates and downloads a Dedicated Weekly Attendance Matrix Report for a selected week
 * Separates every stage into its own independent table and respects custom day/service selection
 */
export async function exportWeeklyMatrixWordReport(weekId = getCurrentWeekId(), options = {}) {
  const matrixData = await getWeeklyAttendanceMatrix(weekId);
  const currentDate = formatDateArabic(new Date());

  const allStudents = matrixData.students || [];
  const { stats } = matrixData;

  const selectedServices = Array.isArray(options.selectedServiceIds) && options.selectedServiceIds.length > 0
    ? resolveSelectedServices(options.selectedServiceIds)
    : null;
  const selectedDays = selectedServices
    ? [...new Set(selectedServices.map(s => s.day))]
    : normalizeSelectedDays(options.selectedDays);

  const stageFilter = options.stageFilter || "";
  const statusFilter = options.statusFilter || "";
  const search = normalizeArabic(options.search || "");

  const filteredStudents = allStudents.filter(s => {
    const sStage = mapLegacyGradeToStage(s.stage || s.grade || "");
    const matchStage = !stageFilter || stageFilter === "all" || stageFilter === "all_separated" || sStage === stageFilter;
    const sCode = (s.studentCode || s.studentId || "").toLowerCase();
    const matchSearch = !search ||
      normalizeArabic(s.name || "").includes(search) ||
      sCode.includes(search) ||
      (s.qrId && s.qrId.toLowerCase().includes(search));
    let matchStatus = true;
    if (statusFilter === "present_active") matchStatus = s.presentDaysCount > 0;
    if (statusFilter === "absent_all") matchStatus = s.presentDaysCount === 0;
    return matchStage && matchSearch && matchStatus;
  });

  // Calculate exact calendar date for each day of the week
  const dayDates = {};
  REPORT_DAY_ORDER.forEach(d => {
    dayDates[d] = getActualDayDate(weekId, d);
  });

  const dayColumns = selectedServices
    ? selectedServices.map(svc => ({
        key: svc.id,
        label: svc.shortName || svc.name,
        subLabel: dayDates[svc.day].dateArabic.split(' ').slice(0, 2).join(' '),
        getStatus: (s) => {
          const dayRec = s.days[svc.day] || {};
          return dayRec[svc.part] || "none";
        }
      }))
    : selectedDays.map(dKey => {
        const dayObj = ALL_DAYS.find(d => d.id === dKey);
        return {
          key: dKey,
          label: dayObj ? dayObj.name : dKey,
          subLabel: dayDates[dKey].dateArabic.split(' ').slice(0, 2).join(' '),
          getStatus: (s) => s.days[dKey]?.status || "none"
        };
      });

  const stageSections = groupStudentsByIndividualStage(filteredStudents);

  const buildStageTablesHtml = () => {
    if (stageSections.length === 0) {
      return `<p style="text-align:center; padding:20px; color:#64748b;">لا توجد سجلات مطابقة للفلاتر المحددة</p>`;
    }

    return stageSections.map(sec => {
      let rowsHtml = "";
      let secPresentSlots = 0;
      let secPossibleSlots = sec.students.length * dayColumns.length;

      sec.students.forEach((s, idx) => {
        let pCount = 0;
        let aCount = 0;

        const cellsHtml = dayColumns.map(col => {
          const st = col.getStatus(s);
          if (st === "present") {
            pCount++;
            secPresentSlots++;
            return `<td style="padding:6px; border:1px solid #d1d5db; text-align:center;"><span style="color:#059669; font-weight:bold;">✅ حاضر</span></td>`;
          }
          if (st === "absent") {
            aCount++;
            return `<td style="padding:6px; border:1px solid #d1d5db; text-align:center;"><span style="color:#dc2626; font-weight:bold;">❌ غائب</span></td>`;
          }
          return `<td style="padding:6px; border:1px solid #d1d5db; text-align:center;"><span style="color:#9ca3af;">—</span></td>`;
        }).join("");

        const denom = (pCount + aCount) > 0 ? (pCount + aCount) : dayColumns.length;
        const rate = denom > 0 ? Math.round((pCount / denom) * 100) : 0;
        const rateColor = rate >= 75 ? "#059669" : rate >= 50 ? "#d97706" : "#dc2626";

        rowsHtml += `
          <tr>
            <td style="padding:6px; border:1px solid #d1d5db; text-align:center; font-weight:bold;">${idx + 1}</td>
            <td style="padding:6px; border:1px solid #d1d5db; text-align:center; font-family:monospace; font-weight:bold; color:#b45309;">${s.studentCode}</td>
            <td style="padding:6px; border:1px solid #d1d5db; font-weight:bold; color:#1e1b4b;">${s.name}</td>
            ${cellsHtml}
            <td style="padding:6px; border:1px solid #d1d5db; text-align:center; color:#059669; font-weight:bold;">${pCount}</td>
            <td style="padding:6px; border:1px solid #d1d5db; text-align:center; color:#dc2626; font-weight:bold;">${aCount}</td>
            <td style="padding:6px; border:1px solid #d1d5db; text-align:center; color:${rateColor}; font-weight:bold;">${rate}%</td>
          </tr>
        `;
      });

      const secRate = secPossibleSlots > 0 ? Math.round((secPresentSlots / secPossibleSlots) * 100) : 0;

      return `
        <div style="page-break-inside:avoid; margin-top:20px; margin-bottom:24px;">
          <div style="background:#eef2ff; border-right:5px solid #4338ca; padding:8px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
            <strong style="font-size:12.5pt; color:#1e1b4b;">🎓 مرحلة: ${sec.stageName}</strong>
            <span style="font-size:10pt; color:#4338ca; font-weight:bold;">عدد الطلاب: ${sec.students.length} | إجمالي الحضور: ${secPresentSlots} (${secRate}%)</span>
          </div>
          <table class="master-table">
            <thead>
              <tr>
                <th style="width:4%;">م</th>
                <th style="width:12%;">كود الطالب</th>
                <th style="width:22%;">اسم الطالب</th>
                ${dayColumns.map(c => `<th>${c.label}<br><small style="color:#fef08a;">${c.subLabel}</small></th>`).join("")}
                <th style="width:5%;">حاضر</th>
                <th style="width:5%;">غائب</th>
                <th style="width:6%;">النسبة</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>
      `;
    }).join("");
  };

  const titleDetail = stageFilter && stageFilter !== "all" && stageFilter !== "all_separated"
    ? `تقرير الحضور الأسبوعي — مرحلة ${stageFilter}`
    : `تقرير الحضور والغياب الأسبوعي (مفصل حسب كل مرحلة)`;

  const selectedItemsLabel = selectedServices
    ? `الخدمات المختارة: ${selectedServices.map(s => s.name).join("، ")}`
    : (selectedDays.length < 7 ? `الأيام المختارة: ${selectedDays.map(d => ALL_DAYS.find(x => x.id === d)?.name || d).join("، ")}` : "جميع أيام الأسبوع");

  const wordContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset="utf-8">
      <title>${titleDetail} - ${weekId}</title>
      <style>
        body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; background-color: #ffffff; color: #1e293b; }
        .header { text-align: center; border-bottom: 2px solid #4338ca; padding-bottom: 12px; margin-bottom: 18px; }
        .header h1 { color: #1e1b4b; font-size: 22pt; margin: 0 0 4px 0; font-weight: 800; }
        .header h2 { color: #b45309; font-size: 15pt; margin: 0 0 6px 0; font-weight: 700; }
        .header h3 { color: #4338ca; font-size: 13pt; margin: 0; }
        .kpi-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; text-align: center; }
        .kpi-table th { background: #3730a3; color: white; padding: 7px; border: 1px solid #3730a3; font-size: 9.5pt; }
        .kpi-table td { padding: 8px; border: 1px solid #cbd5e1; font-size: 11pt; font-weight: bold; background: #f8fafc; }
        .master-table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 9pt; }
        .master-table th { background: #1e1b4b; color: #fbbf24; padding: 8px 4px; border: 1px solid #1e1b4b; text-align: center; }
        .footer { text-align: center; font-size: 9.5pt; color: #64748b; margin-top: 25px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>كنيسة مارمينا العجايبي بكوم المحرص</h1>
        <h2>إعداد خدام</h2>
        <h3>${titleDetail}</h3>
        <p style="margin: 4px 0 0 0; color: #64748b; font-size: 10pt;">
          ${weekId} (من ${dayDates.saturday.dateArabic} إلى ${dayDates.friday.dateArabic}) | ${selectedItemsLabel} | تاريخ الاستخراج: ${currentDate}
        </p>
      </div>

      <table class="kpi-table">
        <tr>
          <th>عدد الطلاب بالتقرير</th>
          <th>عدد المراحل</th>
          <th>السبت</th>
          <th>الأحد</th>
          <th>الإثنين</th>
          <th>الثلاثاء</th>
          <th>الأربعاء</th>
          <th>الخميس</th>
          <th>الجمعة</th>
        </tr>
        <tr>
          <td>${filteredStudents.length}</td>
          <td>${stageSections.length}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.saturday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.sunday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.monday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.tuesday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.wednesday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.thursday || 0}</td>
          <td style="color:#059669;">${stats.dayPresentTotals?.friday || 0}</td>
        </tr>
      </table>

      ${buildStageTablesHtml()}

      <div class="footer">
        <strong>كنيسة مارمينا العجايبي بكوم المحرص — إعداد خدام</strong><br>
        تم استخراج هذا التقرير الأسبوعي مفصلاً لكل مرحلة عبر نظام إدارة الحضور الذكي
      </div>
    </body>
    </html>
  `;

  const fileSuffix = stageFilter ? `_${stageFilter.replace(/\s+/g, '_')}` : "_مفصل_بالمراحل";
  downloadWordFile(wordContent, `تقرير_الاسبوع${fileSuffix}_${weekId}_${new Date().toISOString().split('T')[0]}.doc`);
  await logActivity("تصدير تقرير أسبوعي Word", { weekId, stageFilter, totalStudents: filteredStudents.length }, null, "report_export");
}

/**
 * Generates and downloads a Master Microsoft Word report for ALL students across all time
 * Separates every stage into its own dedicated section & table
 */
export async function exportAllStudentsWordReport(options = {}) {
  let students = await getAllStudents();
  const stageFilter = options.stageFilter || "";
  if (stageFilter && stageFilter !== "all" && stageFilter !== "all_separated") {
    students = students.filter(s => mapLegacyGradeToStage(s.stage || s.grade || "") === stageFilter);
  }

  const currentDate = formatDateArabic(new Date());
  const selectedServices = Array.isArray(options.selectedServiceIds) && options.selectedServiceIds.length > 0
    ? resolveSelectedServices(options.selectedServiceIds)
    : null;
  const daysList = selectedServices
    ? [...new Set(selectedServices.map(s => s.day))]
    : ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];

  const stageSections = groupStudentsByIndividualStage(students);

  let stageSummaryHtml = "";
  let studentDetailSectionsHtml = "";
  let totalPresentAll = 0;
  let totalAbsentAll = 0;

  for (const sec of stageSections) {
    let secSummaryRows = "";
    let secPresent = 0;
    let secAbsent = 0;
    let secDetailsHtml = "";

    for (let i = 0; i < sec.students.length; i++) {
      const s = sec.students[i];
      const stats = await calculateStudentStats(s.studentId, null, { selectedServiceIds: options.selectedServiceIds });
      if (!stats) continue;

      totalPresentAll += stats.presentCount;
      totalAbsentAll += stats.absentCount;
      secPresent += stats.presentCount;
      secAbsent += stats.absentCount;

      const rateColor = stats.rate >= 75 ? "#059669" : stats.rate >= 50 ? "#d97706" : "#dc2626";
      const statusText = s.status === "active" ? "<span style='color:#059669; font-weight:bold;'>نشط</span>" : "<span style='color:#dc2626; font-weight:bold;'>معطل</span>";

      secSummaryRows += `
        <tr>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; font-weight:bold;">${i + 1}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; font-family:monospace; font-weight:bold; color:#b45309;">${s.studentCode || s.studentId}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; font-weight:bold; color:#1e1b4b;">${s.name}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; font-family:monospace;">${s.qrId}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; color:#059669; font-weight:bold;">${stats.presentCount}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; color:#dc2626; font-weight:bold;">${stats.absentCount}</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center; color:${rateColor}; font-weight:bold;">${stats.rate}%</td>
          <td style="padding:6px; border:1px solid #cbd5e1; text-align:center;">${statusText}</td>
        </tr>
      `;

      let sDetailedRows = "";
      let sIndex = 1;
      const sortedWeeks = Object.keys(stats.weeksMap).sort().reverse();

      sortedWeeks.forEach(wId => {
        const wData = stats.weeksMap[wId];
        daysList.forEach(dayKey => {
          const partsMap = wData[dayKey] || {};
          const dayDate = getActualDayDate(wId, dayKey);
          let definedParts = ATTENDANCE_PARTS[dayKey] || [];
          if (selectedServices) {
            definedParts = definedParts.filter(defPart =>
              selectedServices.some(svc => svc.day === dayKey && svc.part === defPart.id)
            );
          }

          definedParts.forEach(defPart => {
            const sessionRecord = partsMap[defPart.id];
            const isPresent = sessionRecord && sessionRecord.status === "present";
            const isAbsent = sessionRecord && sessionRecord.status === "absent";
            const statusHtml = isPresent
              ? `<span style="color:#059669; font-weight:bold;">✅ حاضر</span>`
              : (isAbsent ? `<span style="color:#dc2626; font-weight:bold;">❌ غائب</span>` : `<span style="color:#9ca3af;">— لم يُسجل</span>`);

            const timeDisplay = sessionRecord?.timeStr || (sessionRecord?.timestamp ? new Date(sessionRecord.timestamp).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit', hour12: true }) : "—");

            sDetailedRows += `
              <tr>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center;">${sIndex++}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:bold; background:#f8fafc;">${wId}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; font-weight:bold;">${dayDate.dayName}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; color:#475569;">${dayDate.dateArabic}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; font-weight:bold; color:#4338ca;">${defPart.name}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center;">${statusHtml}</td>
                <td style="padding:5px 6px; border:1px solid #e2e8f0; text-align:center; color:#64748b; font-size:8.5pt;">${timeDisplay}</td>
              </tr>
            `;
          });
        });
      });

      if (!sDetailedRows) {
        sDetailedRows = `<tr><td colspan="7" style="text-align:center; padding:10px; color:#94a3b8;">لا توجد جلسات مسجلة</td></tr>`;
      }

      secDetailsHtml += `
        <div style="page-break-inside:avoid; margin-top:15px; border:1.5px solid #cbd5e1; border-radius:6px; padding:12px; background:#ffffff;">
          <div style="display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #4338ca; padding-bottom:6px; margin-bottom:10px;">
            <div>
              <strong style="font-size:12pt; color:#1e1b4b;">${i + 1}. ${s.name}</strong>
              <span style="font-size:9.5pt; color:#b45309; margin-right:10px;">(كود: ${s.studentCode || s.studentId})</span>
              <span style="font-size:9.5pt; color:#475569; margin-right:10px;">[${sec.stageName}]</span>
            </div>
            <div>
              <span style="font-size:10pt; color:#059669; font-weight:bold;">حضور: ${stats.presentCount}</span> |
              <span style="font-size:10pt; color:#dc2626; font-weight:bold;">غياب: ${stats.absentCount}</span> |
              <span style="font-size:10pt; color:#4338ca; font-weight:bold;">النسبة: ${stats.rate}%</span>
            </div>
          </div>
          <table style="width:100%; border-collapse:collapse; font-size:8.5pt;">
            <thead>
              <tr style="background:#f1f5f9; color:#1e293b;">
                <th style="padding:5px; border:1px solid #cbd5e1; width:4%;">م</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:12%;">الأسبوع</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:12%;">اليوم</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:20%;">التاريخ الفعلي</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:24%;">القسم / الخدمة</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:14%;">الحالة</th>
                <th style="padding:5px; border:1px solid #cbd5e1; width:14%;">وقت التسجيل</th>
              </tr>
            </thead>
            <tbody>${sDetailedRows}</tbody>
          </table>
        </div>
      `;
    }

    const secTotal = secPresent + secAbsent;
    const secRate = secTotal > 0 ? Math.round((secPresent / secTotal) * 100) : 0;

    stageSummaryHtml += `
      <div style="page-break-inside:avoid; margin-top:18px; margin-bottom:20px;">
        <div style="background:#eef2ff; border-right:5px solid #4338ca; padding:8px 12px; margin-bottom:8px; display:flex; justify-content:space-between;">
          <strong style="font-size:12pt; color:#1e1b4b;">🎓 مرحلة: ${sec.stageName}</strong>
          <span style="font-size:10pt; color:#4338ca; font-weight:bold;">عدد الطلاب: ${sec.students.length} | نسبة المرحلة: ${secRate}%</span>
        </div>
        <table class="master-table">
          <thead>
            <tr>
              <th style="width:5%;">م</th>
              <th style="width:14%;">كود الطالب</th>
              <th style="width:27%;">اسم الطالب</th>
              <th style="width:14%;">رمز الكارنيه (QR)</th>
              <th style="width:10%;">حضور</th>
              <th style="width:10%;">غياب</th>
              <th style="width:10%;">النسبة</th>
              <th style="width:10%;">الحالة</th>
            </tr>
          </thead>
          <tbody>${secSummaryRows}</tbody>
        </table>
      </div>
    `;

    studentDetailSectionsHtml += `
      <div style="margin-top:25px;">
        <div style="background:#1e1b4b; color:#fbbf24; padding:8px 14px; font-weight:bold; font-size:12pt; border-radius:4px;">
          🎓 التفاصيل اليومية — مرحلة: ${sec.stageName} (${sec.students.length} طالب)
        </div>
        ${secDetailsHtml}
      </div>
    `;
  }

  const overallTotalSlots = totalPresentAll + totalAbsentAll;
  const grandRate = overallTotalSlots > 0 ? Math.round((totalPresentAll / overallTotalSlots) * 100) : 0;
  const filterNote = selectedServices ? ` | الخدمات المختارة: ${selectedServices.map(s => s.name).join("، ")}` : "";

  const wordContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset="utf-8">
      <title>التقرير الشامل التفصيلي لحضور وغياب الطلاب</title>
      <style>
        body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; background-color: #ffffff; color: #1e293b; margin: 20px; }
        .header { text-align: center; border-bottom: 2px solid #4338ca; padding-bottom: 15px; margin-bottom: 20px; }
        .header h1 { color: #1e1b4b; font-size: 22pt; margin: 0 0 4px 0; font-weight: 800; }
        .header h2 { color: #b45309; font-size: 15pt; margin: 0 0 8px 0; font-weight: 700; }
        .header h3 { color: #4338ca; font-size: 13pt; margin: 0; }
        .kpi-table { width: 100%; border-collapse: collapse; margin-bottom: 20px; text-align: center; }
        .kpi-table th { background: #3730a3; color: white; padding: 8px; border: 1px solid #3730a3; font-size: 10.5pt; }
        .kpi-table td { padding: 10px; border: 1px solid #cbd5e1; font-size: 12pt; font-weight: bold; background: #f8fafc; }
        .master-table { width: 100%; border-collapse: collapse; margin-top: 6px; margin-bottom: 18px; font-size: 9.5pt; }
        .master-table th { background: #1e1b4b; color: #fbbf24; padding: 8px 6px; border: 1px solid #1e1b4b; text-align: center; }
        .section-title { color: #1e1b4b; font-size: 14pt; border-bottom: 2px solid #e2e8f0; padding-bottom: 5px; margin-top: 25px; margin-bottom: 12px; font-weight: 800; }
        .footer { text-align: center; font-size: 9.5pt; color: #64748b; margin-top: 35px; border-top: 1px solid #e2e8f0; padding-top: 12px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>كنيسة مارمينا العجايبي بكوم المحرص</h1>
        <h2>إعداد خدام</h2>
        <h3>التقرير الشامل التفصيلي (كل مرحلة منفصلة لوحدها)</h3>
        <p style="margin: 4px 0 0 0; color: #64748b; font-size: 10pt;">
          إجمالي الطلاب: <strong>${students.length}</strong> | المراحل: <strong>${stageSections.length}</strong> | تاريخ استخراج التقرير: <strong>${currentDate}</strong>${filterNote}
        </p>
      </div>

      <table class="kpi-table">
        <tr>
          <th>إجمالي الطلاب</th>
          <th>إجمالي جلسات الحضور</th>
          <th>إجمالي جلسات الغياب</th>
          <th>إجمالي الجلسات المسجلة</th>
          <th>نسبة الالتزام العامة</th>
        </tr>
        <tr>
          <td>${students.length}</td>
          <td style="color:#059669;">${totalPresentAll}</td>
          <td style="color:#dc2626;">${totalAbsentAll}</td>
          <td>${overallTotalSlots}</td>
          <td style="color:#4338ca; font-size:14pt;">${grandRate}%</td>
        </tr>
      </table>

      <div class="section-title">📊 أولاً: ملخص ومصفوفة الطلاب (كل مرحلة في جدول مستقل)</div>
      ${stageSummaryHtml}

      <div class="section-title">📋 ثانياً: السجل التفصيلي اليومي لكل طالب مرتباً حسب المراحل</div>
      ${studentDetailSectionsHtml}

      <div class="footer">
        <strong>كنيسة مارمينا العجايبي بكوم المحرص — إعداد خدام</strong><br>
        تم استخراج هذا التقرير الشامل التفصيلي آلياً عبر نظام إدارة الحضور الذكي
      </div>
    </body>
    </html>
  `;

  downloadWordFile(wordContent, `التقرير_الشامل_مفصل_بالمراحل_${new Date().toISOString().split('T')[0]}.doc`);
  await logActivity("تصدير تقرير Word شامل تفصيلي لجميع الطلاب", { totalStudents: students.length }, null, "report_export");
}

export function downloadWordFile(htmlString, fileName) {
  if (typeof document === 'undefined') return;
  const blob = new Blob(['\ufeff', htmlString], {
    type: 'application/msword;charset=utf-8'
  });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

/* ==========================================================================
   Individual Stage Reports & Custom Service Occurrence Calculations
   ========================================================================== */

function normalizeDateRange(startDateIso, endDateIso) {
  let start = startDateIso;
  let end = endDateIso;
  const today = new Date().toISOString().split("T")[0];

  if (!end) end = today;
  if (!start) {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    start = d.toISOString().split("T")[0];
  }
  if (start > end) {
    const tmp = start;
    start = end;
    end = tmp;
  }
  return { start, end };
}

/**
 * Resolves stageSelection ("all_separated", individual stage name, or legacy groupId)
 */
function resolveTargetStages(stageSelection, allStudents) {
  const availableStages = getIndividualStages(allStudents);
  if (!stageSelection || stageSelection === "all_separated" || stageSelection === "all") {
    return {
      id: "all_separated",
      name: "جميع المراحل الدراسية (كل مرحلة لوحدها)",
      shortName: "جميع المراحل منفصلة",
      isAllSeparated: true,
      stages: availableStages
    };
  }

  if (STAGE_GROUPS[stageSelection]) {
    return {
      ...STAGE_GROUPS[stageSelection],
      isAllSeparated: STAGE_GROUPS[stageSelection].stages.length > 1
    };
  }

  const normalized = mapLegacyGradeToStage(stageSelection);
  return {
    id: normalized,
    name: `مرحلة ${normalized}`,
    shortName: normalized,
    isAllSeparated: false,
    stages: [normalized]
  };
}

/**
 * Calculates attendance statistics per individual stage across a dynamic date period
 * and strictly for the user-selected services (e.g., Wednesday Mass only, or Tasbeha + Sunday Mass)
 */
export async function calculateStageGroupReportData(stageSelection = "all_separated", startDateIso = null, endDateIso = null, options = {}) {
  const { start, end } = normalizeDateRange(startDateIso, endDateIso);
  const allStudents = await getAllStudents();
  const allAttendance = getDemoAttendance();
  const targetMeta = resolveTargetStages(stageSelection, allStudents);

  // Selected services (if empty/null, defaults to all 11 granular services)
  const selectedServices = resolveSelectedServices(options.selectedServiceIds);
  const attendanceFilter = options.attendanceFilter || "all";
  const searchQuery = normalizeArabic(options.searchQuery || "");

  // 1. Scheduled service occurrences in this specific calendar period
  const occurrences = calculateServiceOccurrencesInPeriod(start, end);
  const activeServices = selectedServices.map(svc => ({
    ...svc,
    scheduledCount: occurrences[svc.id] || 0
  }));
  const totalScheduledSelected = activeServices.reduce((sum, svc) => sum + (svc.scheduledCount || 0), 0);

  // 2. Filter students belonging to the target stage(s)
  const matchingStudents = allStudents.filter(s => {
    const stage = mapLegacyGradeToStage(s.stage || s.grade || "");
    if (!targetMeta.stages.includes(stage)) return false;

    if (searchQuery) {
      const sName = normalizeArabic(s.name || "");
      const sCode = String(s.studentCode || s.studentId || "").toLowerCase();
      const sQr = String(s.qrId || "").toLowerCase();
      const rawLower = (options.searchQuery || "").trim().toLowerCase();
      if (!sName.includes(searchQuery) && !sCode.includes(rawLower) && !sQr.includes(rawLower)) {
        return false;
      }
    }
    return true;
  });

  // 3. Calculate per-student stats ONLY over selectedServices
  let studentsReport = matchingStudents.map(student => {
    const studentRecords = allAttendance.filter(r => {
      if (r.studentId !== student.studentId) return false;
      const recDate = r.dateIso || (r.timestamp ? r.timestamp.split("T")[0] : null) || (r.weekId && r.day ? getActualDayDate(r.weekId, r.day).dateIso : null);
      if (!recDate) return false;
      return recDate >= start && recDate <= end && r.status === "present";
    });

    const services = {};
    let studentTotalAttended = 0;

    activeServices.forEach(svc => {
      const scheduledCount = svc.scheduledCount || 0;
      const matchedRecords = studentRecords
        .filter(r => recordMatchesService(r, svc))
        .sort((a, b) => (a.dateIso || "").localeCompare(b.dateIso || ""));

      const attendedCount = matchedRecords.length;
      const attendedDates = matchedRecords.map(r => r.dateArabic || r.dateIso || "").filter(Boolean);
      studentTotalAttended += attendedCount;

      services[svc.id] = {
        id: svc.id,
        serviceId: svc.id,
        name: svc.name,
        serviceName: svc.name,
        shortName: svc.shortName,
        scheduledCount,
        attendedCount,
        attendedDates,
        ratioText: scheduledCount > 0 ? `${attendedCount} / ${scheduledCount}` : `${attendedCount}`,
        rate: scheduledCount > 0 ? Math.round((attendedCount / scheduledCount) * 100) : 0
      };
    });

    const overallRate = totalScheduledSelected > 0 ? Math.round((studentTotalAttended / totalScheduledSelected) * 100) : 0;

    return {
      studentId: student.studentId,
      studentCode: student.studentCode || student.studentId,
      name: student.name,
      stage: mapLegacyGradeToStage(student.stage || student.grade || ""),
      phone: student.phone || "",
      status: student.status || "active",
      services,
      totalAttended: studentTotalAttended,
      totalScheduled: totalScheduledSelected,
      overallRate
    };
  });

  // 4. Apply optional attendance filter on selected services
  if (attendanceFilter === "attended_any") {
    studentsReport = studentsReport.filter(s => s.totalAttended > 0);
  } else if (attendanceFilter === "attended_all") {
    studentsReport = studentsReport.filter(s =>
      activeServices.every(svc => (s.services[svc.id]?.attendedCount || 0) > 0)
    );
  } else if (attendanceFilter === "absent_all") {
    studentsReport = studentsReport.filter(s => s.totalAttended === 0);
  }

  // Sort alphabetically
  studentsReport.sort((a, b) => (a.name || "").localeCompare(b.name || "", "ar"));

  // 5. Build Stage Sections (EACH stage completely separated in its own independent section!)
  const stageSections = [];
  targetMeta.stages.forEach(stageName => {
    const stageStudents = studentsReport.filter(s => s.stage === stageName);
    if (stageStudents.length > 0 || !targetMeta.isAllSeparated) {
      const secPossible = stageStudents.length * totalScheduledSelected;
      const secAttended = stageStudents.reduce((acc, s) => acc + s.totalAttended, 0);
      const secRate = secPossible > 0 ? Math.round((secAttended / secPossible) * 100) : 0;

      stageSections.push({
        stageName,
        students: stageStudents,
        stats: {
          totalStudents: stageStudents.length,
          activeStudents: stageStudents.filter(s => s.status === "active").length,
          totalScheduledPerStudent: totalScheduledSelected,
          totalAttendedAll: secAttended,
          totalPossible: secPossible,
          groupRate: secRate
        }
      });
    }
  });

  const totalPossible = studentsReport.length * totalScheduledSelected;
  const totalAttendedAll = studentsReport.reduce((acc, s) => acc + s.totalAttended, 0);
  const groupRate = totalPossible > 0 ? Math.round((totalAttendedAll / totalPossible) * 100) : 0;

  return {
    group: targetMeta,
    groupId: targetMeta.id,
    stageSelection: targetMeta.id,
    availableStages: getIndividualStages(allStudents),
    attendanceFilter,
    startDateIso: start,
    endDateIso: end,
    startDateArabic: formatDateArabic(new Date(`${start}T12:00:00`)),
    endDateArabic: formatDateArabic(new Date(`${end}T12:00:00`)),
    occurrences,
    services: activeServices,
    students: studentsReport,
    stageSections,
    stats: {
      totalStudents: studentsReport.length,
      activeStudents: studentsReport.filter(s => s.status === "active").length,
      totalScheduledPerStudent: totalScheduledSelected,
      totalAttendedAll,
      totalPossible,
      groupRate
    }
  };
}

/**
 * Exports official Microsoft Word (.doc) report for selected stage(s) and selected services
 * Separates every stage into its own table and only includes user-selected columns
 */
export async function exportStageGroupWordReport(stageSelection = "all_separated", startDateIso = null, endDateIso = null, options = {}) {
  const reportData = await calculateStageGroupReportData(stageSelection, startDateIso, endDateIso, options);
  const { group, startDateArabic, endDateArabic, services, students, stageSections, stats, attendanceFilter } = reportData;
  const currentDate = formatDateArabic(new Date());
  const showDates = Boolean(options.showDates);
  const showTotals = options.showTotals !== false;

  const filterLabels = {
    all: "جميع الطلاب (حاضر وغائب)",
    attended_any: "من حضر خدمة واحدة على الأقل من المختارات",
    attended_all: "من حضر جميع الخدمات المختارة",
    absent_all: "الغائبون عن جميع الخدمات المختارة (افتقاد)"
  };

  const serviceHeadersHtml = services.map(s => `
    <th style="padding:7px 4px; border:1px solid #1e1b4b; background:#1e1b4b; color:#fbbf24; text-align:center; font-size:9pt;">
      ${s.name}<br>
      <small style="color:#ffffff; font-size:7.5pt;">(المجدول: ${s.scheduledCount})</small>
    </th>
  `).join("");

  const renderSectionWordHtml = (section) => {
    let tableRows = "";
    section.students.forEach((s, idx) => {
      const rateColor = s.overallRate >= 75 ? "#059669" : s.overallRate >= 50 ? "#d97706" : "#dc2626";

      const serviceCellsHtml = services.map(svc => {
        const sData = s.services[svc.id];
        const attended = sData?.attendedCount || 0;
        const scheduled = svc.scheduledCount || 0;
        if (scheduled === 0 && attended === 0) {
          return `<td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; color:#94a3b8;">—</td>`;
        }
        const cellColor = attended > 0 ? "#059669" : "#dc2626";
        const cellBg = attended > 0 ? "#f0fdf4" : "#fef2f2";
        const datesNote = (showDates && sData?.attendedDates?.length)
          ? `<div style="font-size:7.5pt; color:#334155; font-weight:normal; margin-top:2px;">${sData.attendedDates.join(" • ")}</div>`
          : "";
        return `
          <td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; color:${cellColor}; background:${cellBg}; font-size:9pt;">
            ${scheduled > 0 ? `${attended} / ${scheduled}` : `${attended}`}
            ${datesNote}
          </td>
        `;
      }).join("");

      const totalsCells = showTotals ? `
        <td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; color:#4338ca;">${s.totalAttended} / ${s.totalScheduled}</td>
        <td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; color:${rateColor};">${s.overallRate}%</td>
      ` : "";

      tableRows += `
        <tr>
          <td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="padding:6px 4px; border:1px solid #cbd5e1; text-align:center; font-family:monospace; font-weight:bold; color:#b45309;">${s.studentCode}</td>
          <td style="padding:6px 6px; border:1px solid #cbd5e1; font-weight:bold; color:#1e1b4b; text-align:right;">${s.name}</td>
          ${serviceCellsHtml}
          ${totalsCells}
        </tr>
      `;
    });

    if (!tableRows) {
      const colSpan = 3 + services.length + (showTotals ? 2 : 0);
      tableRows = `<tr><td colspan="${colSpan}" style="text-align:center; padding:14px; color:#64748b;">لا يوجد طلاب مطابقون في مرحلة ${section.stageName}</td></tr>`;
    }

    const totalsHeader = showTotals ? `
      <th style="width:8%;">الإجمالي</th>
      <th style="width:6%;">النسبة</th>
    ` : "";

    return `
      <div style="page-break-inside:avoid; margin-top:18px; margin-bottom:22px;">
        <div style="background:#eef2ff; border-right:5px solid #4338ca; padding:8px 12px; margin-bottom:8px; display:flex; justify-content:space-between; align-items:center;">
          <strong style="font-size:12pt; color:#1e1b4b;">🎓 مرحلة: ${section.stageName}</strong>
          <span style="font-size:9.5pt; color:#4338ca; font-weight:bold;">عدد الطلاب: ${section.stats.totalStudents} | إجمالي الحضور: ${section.stats.totalAttendedAll} | نسبة الالتزام: ${section.stats.groupRate}%</span>
        </div>
        <table class="master-table">
          <thead>
            <tr>
              <th style="width:4%;">م</th>
              <th style="width:12%;">كود الطالب</th>
              <th style="width:22%;">اسم الطالب</th>
              ${serviceHeadersHtml}
              ${totalsHeader}
            </tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>
      </div>
    `;
  };

  const sectionsHtml = stageSections.length > 0
    ? stageSections.map(renderSectionWordHtml).join("")
    : `<p style="text-align:center; padding:20px; color:#64748b;">لا توجد بيانات مطابقة للاختيارات الحالية</p>`;

  const selectedServicesSummary = services.map(s => s.name).join(" ، ");

  const wordContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset="utf-8">
      <title>تقرير مخصص - ${group.name}</title>
      <style>
        body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; background-color: #ffffff; color: #1e293b; margin: 20px; }
        .header { text-align: center; border-bottom: 2px solid #4338ca; padding-bottom: 12px; margin-bottom: 16px; }
        .header h1 { color: #1e1b4b; font-size: 20pt; margin: 0 0 4px 0; font-weight: 800; }
        .header h2 { color: #b45309; font-size: 14pt; margin: 0 0 6px 0; font-weight: 700; }
        .header h3 { color: #4338ca; font-size: 12.5pt; margin: 0; }
        .meta-summary { background: #f8fafc; border: 1px solid #cbd5e1; padding: 8px 12px; margin-bottom: 14px; font-size: 9.5pt; border-radius: 6px; }
        .kpi-table { width: 100%; border-collapse: collapse; margin-bottom: 16px; text-align: center; }
        .kpi-table th { background: #3730a3; color: white; padding: 7px; border: 1px solid #3730a3; font-size: 9.5pt; }
        .kpi-table td { padding: 9px; border: 1px solid #cbd5e1; font-size: 11pt; font-weight: bold; background: #f8fafc; }
        .master-table { width: 100%; border-collapse: collapse; margin-top: 6px; margin-bottom: 16px; font-size: 8.8pt; }
        .master-table th { background: #1e1b4b; color: #fbbf24; padding: 7px 4px; border: 1px solid #1e1b4b; text-align: center; }
        .footer { text-align: center; font-size: 9pt; color: #64748b; margin-top: 28px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>كنيسة مارمينا العجايبي بكوم المحرص</h1>
        <h2>إعداد خدام</h2>
        <h3>تقرير الحضور المخصص — ${group.name}</h3>
        <p style="margin: 6px 0 0 0; color: #64748b; font-size: 9.5pt;">
          الفترة: من <strong>${startDateArabic}</strong> إلى <strong>${endDateArabic}</strong> | تاريخ الاستخراج: <strong>${currentDate}</strong>
        </p>
      </div>

      <div class="meta-summary">
        <div><strong>الخدمات المحددة في التقرير:</strong> <span style="color:#4338ca;">${selectedServicesSummary}</span></div>
        <div><strong>نطاق عرض الطلاب:</strong> ${filterLabels[attendanceFilter] || filterLabels.all}</div>
      </div>

      <table class="kpi-table">
        <tr>
          <th>إجمالي الطلاب بالتقرير</th>
          <th>عدد المراحل بالتقرير</th>
          <th>الجلسات المجدولة للخدمات المختارة</th>
          <th>إجمالي مرات الحضور</th>
          <th>نسبة الالتزام</th>
        </tr>
        <tr>
          <td>${stats.totalStudents}</td>
          <td>${stageSections.length}</td>
          <td style="color:#b45309;">${stats.totalScheduledPerStudent}</td>
          <td style="color:#059669;">${stats.totalAttendedAll}</td>
          <td style="color:#4338ca; font-size:13pt;">${stats.groupRate}%</td>
        </tr>
      </table>

      ${sectionsHtml}

      <div class="footer">
        <strong>كنيسة مارمينا العجايبي بكوم المحرص — إعداد خدام</strong><br>
        تم استخراج هذا التقرير المخصص آلياً لكل مرحلة والخدمات المختارة فقط
      </div>
    </body>
    </html>
  `;

  const fileName = `تقرير_${group.shortName.replace(/\s+/g, '_')}_${reportData.startDateIso}_إلى_${reportData.endDateIso}.doc`;
  downloadWordFile(wordContent, fileName);
  await logActivity("تصدير تقرير مرحلة مخصص Word", { groupName: group.name, servicesCount: services.length, startDate: reportData.startDateIso, endDate: reportData.endDateIso, studentsCount: students.length }, null, "report_export");
}

/**
 * Calculates a concise brief attendance report for a Single Student across a selected period
 * Respects user-selected services (options.selectedServiceIds / options.selectedDays)
 */
export async function calculateSingleStudentBriefReport(studentId, startDateIso = null, endDateIso = null, options = {}) {
  const { start, end } = normalizeDateRange(startDateIso, endDateIso);
  const student = await getStudentById(studentId);
  if (!student) return null;

  const allAttendance = getDemoAttendance();
  const occurrences = calculateServiceOccurrencesInPeriod(start, end);

  let targetServices = resolveSelectedServices(options.selectedServiceIds);
  if ((!options.selectedServiceIds || options.selectedServiceIds.length === 0) && Array.isArray(options.selectedDays) && options.selectedDays.length > 0) {
    const daySet = new Set(options.selectedDays);
    targetServices = REPORT_SERVICES.filter(s => daySet.has(s.day));
  }

  // Filter student's present records within period
  const studentRecords = allAttendance.filter(r => {
    if (r.studentId !== studentId) return false;
    const recDate = r.dateIso || (r.timestamp ? r.timestamp.split("T")[0] : null) || (r.weekId && r.day ? getActualDayDate(r.weekId, r.day).dateIso : null);
    if (!recDate) return false;
    return recDate >= start && recDate <= end && r.status === "present";
  });

  let totalAttended = 0;
  let totalScheduled = 0;
  const services = targetServices.map(svc => {
    const scheduledCount = occurrences[svc.id] || 0;
    const matched = studentRecords.filter(r => recordMatchesService(r, svc));
    const attendedCount = matched.length;
    totalAttended += attendedCount;
    totalScheduled += scheduledCount;
    const rate = scheduledCount > 0 ? Math.round((attendedCount / scheduledCount) * 100) : 0;

    return {
      id: svc.id,
      serviceId: svc.id,
      name: svc.name,
      serviceName: svc.name,
      shortName: svc.shortName,
      scheduledCount,
      attendedCount,
      attendedDates: matched.map(r => r.dateArabic || r.dateIso || "").filter(Boolean),
      ratioText: scheduledCount > 0 ? `${attendedCount} / ${scheduledCount}` : "—",
      rate
    };
  });

  const overallRate = totalScheduled > 0 ? Math.round((totalAttended / totalScheduled) * 100) : 0;

  return {
    student: {
      ...student,
      stage: mapLegacyGradeToStage(student.stage || student.grade || "")
    },
    startDateIso: start,
    endDateIso: end,
    startDateArabic: formatDateArabic(new Date(`${start}T12:00:00`)),
    endDateArabic: formatDateArabic(new Date(`${end}T12:00:00`)),
    occurrences,
    services,
    totalAttended,
    totalScheduled,
    overallRate
  };
}

/**
 * Generates and downloads a Concise Brief Microsoft Word (.doc) report for a Single Student
 * Shows only student name, stage, selected period, and user-selected services with attended counts
 */
export async function exportSingleStudentBriefWordReport(studentId, startDateIso = null, endDateIso = null, options = {}) {
  const briefData = await calculateSingleStudentBriefReport(studentId, startDateIso, endDateIso, options);
  if (!briefData) return;

  const { student, startDateArabic, endDateArabic, services, totalAttended, totalScheduled, overallRate } = briefData;
  const currentDate = formatDateArabic(new Date());

  const serviceRowsHtml = services.map((s, idx) => {
    const statusColor = s.attendedCount > 0 ? "#059669" : "#dc2626";
    const statusBadge = s.attendedCount > 0 
      ? `<span style="color:#059669; font-weight:bold;">${s.attendedCount} مرة</span>` 
      : `<span style="color:#dc2626; font-weight:bold;">0 مرة</span>`;
    const datesHtml = s.attendedDates?.length
      ? `<div style="font-size:8pt; color:#475569; margin-top:2px;">(${s.attendedDates.join(" • ")})</div>`
      : "";

    return `
      <tr>
        <td style="padding:8px 10px; border:1px solid #cbd5e1; text-align:center; font-weight:bold;">${idx + 1}</td>
        <td style="padding:8px 12px; border:1px solid #cbd5e1; font-weight:bold; color:#1e1b4b; text-align:right;">${s.serviceName}${datesHtml}</td>
        <td style="padding:8px 12px; border:1px solid #cbd5e1; text-align:center;">${statusBadge}</td>
        <td style="padding:8px 12px; border:1px solid #cbd5e1; text-align:center; color:#475569; font-weight:bold;">${s.scheduledCount}</td>
        <td style="padding:8px 12px; border:1px solid #cbd5e1; text-align:center; font-weight:bold; color:${statusColor}; font-size:10pt;">${s.ratioText}</td>
      </tr>
    `;
  }).join("");

  const wordContent = `
    <html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
    <head>
      <meta charset="utf-8">
      <title>تقرير حضور مختصر - ${student.name}</title>
      <style>
        body { font-family: 'Cairo', 'Segoe UI', Tahoma, Arial, sans-serif; direction: rtl; text-align: right; background-color: #ffffff; color: #1e293b; margin: 30px; }
        .header { text-align: center; border-bottom: 2px solid #4338ca; padding-bottom: 12px; margin-bottom: 18px; }
        .header h1 { color: #1e1b4b; font-size: 20pt; margin: 0 0 4px 0; font-weight: 800; }
        .header h2 { color: #b45309; font-size: 14pt; margin: 0 0 6px 0; font-weight: 700; }
        .header h3 { color: #4338ca; font-size: 12pt; margin: 0; }
        .meta-box { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
        .meta-box td { padding: 9px 12px; border: 1.5px solid #cbd5e1; background: #f8fafc; font-size: 11pt; }
        .meta-label { font-weight: bold; color: #4338ca; width: 22%; background: #e0e7ff !important; }
        .services-table { width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 20px; font-size: 10pt; }
        .services-table th { background: #1e1b4b; color: #fbbf24; padding: 9px 12px; border: 1px solid #1e1b4b; text-align: center; font-size: 10.5pt; }
        .total-box { margin-top: 20px; padding: 12px; background: #eef2ff; border: 1.5px solid #4338ca; border-radius: 6px; text-align: center; font-size: 12pt; font-weight: bold; color: #1e1b4b; }
        .footer { text-align: center; font-size: 9pt; color: #64748b; margin-top: 35px; border-top: 1px solid #e2e8f0; padding-top: 10px; }
      </style>
    </head>
    <body>
      <div class="header">
        <h1>كنيسة مارمينا العجايبي بكوم المحرص</h1>
        <h2>إعداد خدام</h2>
        <h3>تقرير الحضور والغياب المختصر للطالب</h3>
      </div>

      <table class="meta-box">
        <tr>
          <td class="meta-label">اسم الطالب:</td>
          <td><strong style="font-size:13pt; color:#1e1b4b;">${student.name}</strong></td>
          <td class="meta-label">المرحلة:</td>
          <td><strong style="color:#059669;">${student.stage}</strong></td>
        </tr>
        <tr>
          <td class="meta-label">كود الطالب:</td>
          <td><strong style="color:#b45309; font-family:monospace;">${student.studentCode || student.studentId}</strong></td>
          <td class="meta-label">الفترة المحددة:</td>
          <td>من <strong>${startDateArabic}</strong> إلى <strong>${endDateArabic}</strong></td>
        </tr>
      </table>

      <div style="font-size:11pt; font-weight:bold; color:#1e1b4b; margin-bottom:8px;">
        📋 عدد مرات حضور الخدمات المختارة خلال الفترة المحددة:
      </div>

      <table class="services-table">
        <thead>
          <tr>
            <th style="width:6%;">م</th>
            <th style="width:36%;">اسم الخدمة</th>
            <th style="width:20%;">مرات الحضور</th>
            <th style="width:20%;">إجمالي عدد مرات الخدمة</th>
            <th style="width:18%;">النسبة (حضور / إجمالي)</th>
          </tr>
        </thead>
        <tbody>
          ${serviceRowsHtml}
        </tbody>
      </table>

      <div class="total-box">
        إجمالي الحضور للخدمات المختارة في هذه الفترة: 
        <span style="color:#059669;">${totalAttended}</span> من أصل <span style="color:#b45309;">${totalScheduled}</span> جلسة 
        (<span style="color:#4338ca;">${overallRate}%</span>)
      </div>

      <div class="footer">
        <strong>كنيسة مارمينا العجايبي بكوم المحرص — إعداد خدام</strong><br>
        تاريخ استخراج التقرير: ${currentDate}
      </div>
    </body>
    </html>
  `;

  const fileName = `تقرير_مختصر_${student.name.replace(/\s+/g, '_')}_${briefData.startDateIso}_إلى_${briefData.endDateIso}.doc`;
  downloadWordFile(wordContent, fileName);
  await logActivity("تصدير تقرير مختصر لطالب Word", { studentName: student.name, studentId, startDate: briefData.startDateIso, endDate: briefData.endDateIso }, studentId, "report_export");
}

