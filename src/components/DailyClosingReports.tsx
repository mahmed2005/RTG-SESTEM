import React, { useMemo, useState } from "react";
import { DailyClosing, Expense, UserSession } from "../types";
import { escapeHtml } from "../services/financialHelper";
import { printService } from "../services/printHelper";
import { soundFx } from "../services/soundEffects";
import { motion } from "motion/react";

interface DailyClosingReportsProps {
  dailyClosings: DailyClosing[];
  expenses?: Expense[];
  currentUser?: UserSession | null;
  shopName?: string;
  isRefreshing?: boolean;
  onRefreshClosings?: () => Promise<void> | void;
  onReopenClosedDay?: (
    date: string,
    reason: string,
    closingId?: string,
    targetAccount?: string,
    targetName?: string
  ) => Promise<void> | void;
  showToast?: (msg: string, type?: "success" | "error" | "info") => void;
}

export const DailyClosingReports: React.FC<DailyClosingReportsProps> = ({
  dailyClosings = [],
  expenses = [],
  currentUser,
  shopName = "RTG-SYSTEM",
  isRefreshing = false,
  onRefreshClosings,
  onReopenClosedDay,
  showToast,
}) => {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedUserFilter, setSelectedUserFilter] = useState("all");
  const [selectedDateFilter, setSelectedDateFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "مغلق" | "مفتوح">("all");
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const [reopenTarget, setReopenTarget] = useState<DailyClosing | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [isReopening, setIsReopening] = useState(false);

  const isOwner = !currentUser || currentUser.role === "admin";

  // Hard RBAC guard — Owner Only
  if (!isOwner) {
    return (
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-rose-200 dark:border-rose-900/40 p-8 text-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-rose-500/10 text-rose-500 flex items-center justify-center text-xl mx-auto">
          <i className="fa-solid fa-shield-halved"></i>
        </div>
        <h3 className="text-base font-black text-slate-900 dark:text-white">
          هذه الصفحة مخصصة لمالك المتجر فقط
        </h3>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          التقارير اليومية الشاملة لجميع الحسابات وأرباح المبيعات محجوبة عن حسابات الموظفين.
        </p>
      </div>
    );
  }

  const userOptions = useMemo(() => {
    const map = new Map<string, string>();
    dailyClosings.forEach((c) => {
      const label = (c.closedByName || c.closedByAccount || "مستخدم").trim();
      if (label && !map.has(label)) {
        map.set(label, c.closedByRole === "admin" ? `${label} (المالك)` : label);
      }
    });
    return Array.from(map.entries());
  }, [dailyClosings]);

  const sortedClosings = useMemo(() => {
    return [...dailyClosings].sort((a, b) => {
      const dateCmp = (b.date || "").localeCompare(a.date || "");
      if (dateCmp !== 0) return dateCmp;
      return (b.closedAt || "").localeCompare(a.closedAt || "");
    });
  }, [dailyClosings]);

  const filteredClosings = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return sortedClosings.filter((c) => {
      if (statusFilter !== "all" && c.status !== statusFilter) return false;
      if (selectedDateFilter && c.date !== selectedDateFilter) return false;
      if (selectedUserFilter !== "all") {
        const label = (c.closedByName || c.closedByAccount || "مستخدم").trim();
        if (label !== selectedUserFilter) return false;
      }
      if (!q) return true;
      return (
        (c.closedByName || "").toLowerCase().includes(q) ||
        (c.closedByAccount || "").toLowerCase().includes(q) ||
        (c.date || "").toLowerCase().includes(q) ||
        (c.id || "").toLowerCase().includes(q)
      );
    });
  }, [sortedClosings, statusFilter, selectedDateFilter, selectedUserFilter, searchTerm]);

  const kpiTotals = useMemo(() => {
    let totalSales = 0;
    let totalProfit = 0;
    let totalExpenses = 0;
    let netResult = 0;
    let closedCount = 0;
    let openCount = 0;

    filteredClosings.forEach((c) => {
      totalSales += Number(c.netSales || 0);
      totalProfit += Number(c.salesNetProfit || 0);
      totalExpenses += Number(c.totalExpenses || 0);
      netResult += Number(c.netFinancialResult || 0);
      if (c.status === "مغلق") closedCount += 1;
      else openCount += 1;
    });

    return { totalSales, totalProfit, totalExpenses, netResult, closedCount, openCount };
  }, [filteredClosings]);

  const resolveExpensesSnapshot = (closing: DailyClosing) => {
    if (Array.isArray(closing.expensesSnapshot) && closing.expensesSnapshot.length > 0) {
      return closing.expensesSnapshot;
    }
    const cAcc = (closing.closedByAccount || "").trim().toLowerCase();
    const cName = (closing.closedByName || "").trim().toLowerCase();
    const cRole = closing.closedByRole || "admin";
    return expenses
      .filter((e) => {
        if (e.date !== closing.date) return false;
        if ((e.recordedByRole || "admin") !== cRole) return false;
        const eAcc = (e.recordedByAccount || "").trim().toLowerCase();
        const eName = (e.recordedByName || "").trim().toLowerCase();
        return (cAcc && eAcc === cAcc) || (cName && eName === cName);
      })
      .map((e) => ({
        id: e.id,
        amount: Number(e.amount || 0),
        category: e.category || "أخرى",
        note: e.note || "",
        recordedByName: e.recordedByName || closing.closedByName,
      }));
  };

  const handlePrintSingleClosing = (closing: DailyClosing) => {
    soundFx.playSuccess();
    const expRows = resolveExpensesSnapshot(closing);
    const expensesHtml =
      expRows.length === 0
        ? '<tr><td colspan="4" style="text-align:center;padding:10px;color:#64748b;">لا توجد مصروفات مسجلة في هذا الإغلاق</td></tr>'
        : expRows
            .map(
              (ex, i) => `
          <tr>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;text-align:center;">${i + 1}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(ex.category)}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;">${escapeHtml(ex.note || "بدون ملاحظة إضافية")}</td>
            <td style="padding:7px 8px;border:1px solid #cbd5e1;font-family:monospace;font-weight:bold;color:#be123c;text-align:left;direction:ltr;">${Number(ex.amount || 0).toFixed(2)} د.ل</td>
          </tr>`
            )
            .join("");

    const overridesHtml =
      closing.overrideLogs && closing.overrideLogs.length > 0
        ? `<div style="margin-top:14px;border:1px solid #fde68a;background:#fefce8;border-radius:8px;padding:10px;">
            <div style="font-weight:bold;color:#854d0e;margin-bottom:6px;font-size:12px;">سجل التعديلات وإعادة الفتح:</div>
            ${closing.overrideLogs
              .map(
                (log) =>
                  `<div style="font-size:11px;margin-bottom:3px;color:#713f12;">• [${escapeHtml(log.at)}] <strong>${escapeHtml(log.byName)}</strong> — ${escapeHtml(log.action)}: ${escapeHtml(log.reason)}</div>`
              )
              .join("")}
          </div>`
        : "";

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <title>تقرير الإغلاق اليومي - ${escapeHtml(closing.closedByName)} - ${escapeHtml(closing.date)}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Cairo', 'Tajawal', sans-serif; }
          body { background: #fff; color: #0f172a; padding: 22px; font-size: 12px; }
          @page { size: A4 portrait; margin: 10mm; }
          .header { text-align: center; border-bottom: 2px solid #8c491e; padding-bottom: 12px; margin-bottom: 16px; }
          .title { font-size: 18px; font-weight: 900; }
          .sub { font-size: 12px; color: #8c491e; font-weight: bold; margin-top: 4px; }
          .meta { margin-top: 6px; font-size: 11px; color: #475569; }
          .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 10px; margin-bottom: 16px; }
          .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; background: #f8fafc; }
          .label { font-size: 10px; color: #64748b; font-weight: bold; }
          .val { font-size: 15px; font-weight: 900; font-family: monospace; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 11px; }
          th { background: #f1f5f9; padding: 8px; border: 1px solid #cbd5e1; text-align: right; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${escapeHtml(shopName)} — التقرير اليومي الموثق (${escapeHtml(closing.date)})</div>
          <div class="sub">المسؤول: ${escapeHtml(closing.closedByName)} (${closing.closedByRole === "admin" ? "المالك" : "موظف"}) • الحساب: ${escapeHtml(closing.closedByAccount)}</div>
          <div class="meta">رقم الإغلاق: ${escapeHtml(closing.id)} • وقت الإغلاق: ${escapeHtml(closing.closedAt)} • الحالة: ${escapeHtml(closing.status)}</div>
        </div>
        <div class="grid">
          <div class="card">
            <div class="label">صافي المبيعات</div>
            <div class="val">${Number(closing.netSales || 0).toFixed(2)} د.ل</div>
          </div>
          <div class="card" style="background:#ecfdf5;border-color:#a7f3d0;">
            <div class="label" style="color:#065f46;">أرباح المبيعات</div>
            <div class="val" style="color:#047857;">${Number(closing.salesNetProfit || 0).toFixed(2)} د.ل</div>
          </div>
          <div class="card" style="background:#fff1f2;border-color:#fecdd3;">
            <div class="label" style="color:#9f1239;">إجمالي المصروفات</div>
            <div class="val" style="color:#be123c;">${Number(closing.totalExpenses || 0).toFixed(2)} د.ل</div>
          </div>
          <div class="card" style="background:#fefce8;border-color:#fde68a;">
            <div class="label" style="color:#854d0e;">صافي النتائج النهائية</div>
            <div class="val" style="color:#a16207;">${Number(closing.netFinancialResult || 0).toFixed(2)} د.ل</div>
          </div>
        </div>
        <p style="font-size:11px;color:#475569;margin-bottom:12px;">
          عدد الفواتير: <strong>${closing.invoicesCount}</strong> • المرتجعات: <strong>${closing.returnsCount}</strong> (بقيمة ${Number(closing.returnsTotal || 0).toFixed(2)} د.ل)
        </p>
        <h4 style="font-size:13px;margin-bottom:4px;">تفصيل المصروفات في هذا الإغلاق (${expRows.length})</h4>
        <table>
          <thead>
            <tr>
              <th style="width:36px;text-align:center;">#</th>
              <th style="width:120px;">التصنيف</th>
              <th>السبب / الملاحظة</th>
              <th style="width:110px;text-align:left;">القيمة</th>
            </tr>
          </thead>
          <tbody>${expensesHtml}</tbody>
        </table>
        ${overridesHtml}
      </body>
      </html>
    `;

    printService.showDocument({
      title: `تقرير الإغلاق اليومي - ${closing.closedByName} (${closing.date})`,
      html,
    });
  };

  const handlePrintFilteredSummary = () => {
    soundFx.playSuccess();
    const rowsHtml =
      filteredClosings.length === 0
        ? '<tr><td colspan="8" style="text-align:center;padding:14px;color:#64748b;">لا توجد تقارير إغلاق مطابقة للتصفية الحالية</td></tr>'
        : filteredClosings
            .map(
              (c, idx) => `
          <tr>
            <td style="padding:7px;border:1px solid #cbd5e1;text-align:center;">${idx + 1}</td>
            <td style="padding:7px;border:1px solid #cbd5e1;font-family:monospace;">${escapeHtml(c.date)}</td>
            <td style="padding:7px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(c.closedByName)} (${c.closedByRole === "admin" ? "المالك" : "موظف"})</td>
            <td style="padding:7px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(c.status)}</td>
            <td style="padding:7px;border:1px solid #cbd5e1;text-align:center;">${c.invoicesCount} / ${c.returnsCount}</td>
            <td style="padding:7px;border:1px solid #cbd5e1;font-family:monospace;text-align:left;direction:ltr;">${Number(c.netSales || 0).toFixed(2)} د.ل</td>
            <td style="padding:7px;border:1px solid #cbd5e1;font-family:monospace;color:#be123c;text-align:left;direction:ltr;">${Number(c.totalExpenses || 0).toFixed(2)} د.ل</td>
            <td style="padding:7px;border:1px solid #cbd5e1;font-family:monospace;font-weight:bold;color:#047857;text-align:left;direction:ltr;">${Number(c.netFinancialResult || 0).toFixed(2)} د.ل</td>
          </tr>`
            )
            .join("");

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <title>سجل التقارير اليومية - ${escapeHtml(shopName)}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Cairo', 'Tajawal', sans-serif; }
          body { background: #fff; color: #0f172a; padding: 20px; font-size: 11px; }
          @page { size: A4 portrait; margin: 10mm; }
          .header { text-align: center; border-bottom: 2px solid #8c491e; padding-bottom: 10px; margin-bottom: 14px; }
          .title { font-size: 18px; font-weight: 900; }
          .sub { font-size: 12px; color: #8c491e; font-weight: bold; margin-top: 4px; }
          .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
          .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
          .label { font-size: 10px; color: #64748b; font-weight: bold; }
          .val { font-size: 14px; font-weight: 900; font-family: monospace; margin-top: 2px; }
          table { width: 100%; border-collapse: collapse; margin-top: 6px; font-size: 10.5px; }
          th { background: #f1f5f9; padding: 7px; border: 1px solid #cbd5e1; text-align: right; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${escapeHtml(shopName)} — سجل التقارير اليومية الشامل</div>
          <div class="sub">إجمالي الإغلاقات: ${filteredClosings.length} (${kpiTotals.closedCount} مغلق • ${kpiTotals.openCount} مفتوح)</div>
        </div>
        <div class="grid">
          <div class="card"><div class="label">صافي المبيعات المجمعة</div><div class="val">${kpiTotals.totalSales.toFixed(2)} د.ل</div></div>
          <div class="card"><div class="label">صافي أرباح المبيعات</div><div class="val" style="color:#047857;">${kpiTotals.totalProfit.toFixed(2)} د.ل</div></div>
          <div class="card"><div class="label">إجمالي المصروفات</div><div class="val" style="color:#be123c;">${kpiTotals.totalExpenses.toFixed(2)} د.ل</div></div>
          <div class="card"><div class="label">صافي النتائج النهائية</div><div class="val" style="color:#a16207;">${kpiTotals.netResult.toFixed(2)} د.ل</div></div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width:30px;text-align:center;">#</th>
              <th style="width:80px;">التاريخ</th>
              <th>المستخدم / الصفة</th>
              <th style="width:65px;text-align:center;">الحالة</th>
              <th style="width:75px;text-align:center;">فواتير/رجع</th>
              <th style="width:95px;text-align:left;">صافي المبيعات</th>
              <th style="width:90px;text-align:left;">المصروفات</th>
              <th style="width:95px;text-align:left;">صافي النتيجة</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
      </body>
      </html>
    `;

    printService.showDocument({
      title: `سجل التقارير اليومية - ${shopName}`,
      html,
    });
  };

  return (
    <div className="space-y-5 animate-fadeInUp text-right">
      {/* Header Bar */}
      <div className="bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-black text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-calendar-check text-[#c5834e]"></i>
            <span>التقارير اليومية — سجل الإغلاقات السحابي</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-[#c5834e]/15 text-[#c5834e]">
              {dailyClosings.length}
            </span>
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            متابعة إغلاقات المالك والموظفين المستقلة مع تفاصيل المبيعات والمصروفات الموثقة في Google Sheets
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {onRefreshClosings && (
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={isRefreshing}
              onClick={() => {
                soundFx.playClick();
                onRefreshClosings();
              }}
              className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <i className={`fa-solid fa-arrows-rotate ${isRefreshing ? "fa-spin text-[#c5834e]" : "text-[#c5834e]"}`}></i>
              <span>{isRefreshing ? "جاري التحديث..." : "تحديث من السحابة"}</span>
            </motion.button>
          )}

          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={handlePrintFilteredSummary}
            className="flex-1 sm:flex-initial px-4 py-2 rounded-xl bg-gradient-to-r from-[#c5834e] to-[#a6632f] hover:from-[#b5733e] hover:to-[#96531f] text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-[#c5834e]/20 whitespace-nowrap"
          >
            <i className="fa-solid fa-file-pdf"></i>
            <span>تصدير التقرير المصفّى (PDF)</span>
          </motion.button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold block mb-1">
            عدد التقارير المطابقة
          </span>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tabular-nums">
            {filteredClosings.length}
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            مغلق: <strong className="text-emerald-600 dark:text-emerald-400">{kpiTotals.closedCount}</strong> • مفتوح:{" "}
            <strong className="text-amber-600 dark:text-amber-400">{kpiTotals.openCount}</strong>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm">
          <span className="text-xs text-slate-500 dark:text-slate-400 font-semibold block mb-1">
            صافي المبيعات المجمعة
          </span>
          <div className="text-2xl font-black text-slate-900 dark:text-white font-mono tabular-nums">
            {kpiTotals.totalSales.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 font-medium">
            أرباح المبيعات: <span className="font-mono font-bold">{kpiTotals.totalProfit.toFixed(2)} د.ل</span>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-rose-200 dark:border-rose-900/40 shadow-sm">
          <span className="text-xs text-rose-600 dark:text-rose-400 font-semibold block mb-1">
            إجمالي المصروفات الموثقة
          </span>
          <div className="text-2xl font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums">
            {kpiTotals.totalExpenses.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            مرتبطة بإغلاقات الحسابات
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 p-4 rounded-xl border border-amber-200 dark:border-amber-800/40 shadow-sm">
          <span className="text-xs text-amber-700 dark:text-amber-300 font-semibold block mb-1">
            صافي النتائج النهائية
          </span>
          <div
            className={`text-2xl font-black font-mono tabular-nums ${
              kpiTotals.netResult >= 0
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {kpiTotals.netResult.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
          </div>
          <div className="text-[11px] text-amber-700 dark:text-amber-400 mt-1">
            أرباح المبيعات − المصروفات
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-slate-900 p-3.5 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
        <div className="relative">
          <i className="fa-solid fa-magnifying-glass absolute right-3.5 top-3 text-slate-400 text-xs"></i>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="ابحث بالاسم، الحساب، أو رقم الإغلاق..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#c5834e]"
          />
        </div>

        <select
          value={selectedUserFilter}
          onChange={(e) => setSelectedUserFilter(e.target.value)}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#c5834e] cursor-pointer"
        >
          <option value="all">كل الحسابات ({userOptions.length})</option>
          {userOptions.map(([val, label]) => (
            <option key={val} value={val}>
              {label}
            </option>
          ))}
        </select>

        <div className="flex items-center gap-1.5">
          <input
            type="date"
            value={selectedDateFilter}
            onChange={(e) => setSelectedDateFilter(e.target.value)}
            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#c5834e]"
          />
          {selectedDateFilter && (
            <button
              type="button"
              onClick={() => setSelectedDateFilter("")}
              title="مسح فلتر التاريخ"
              className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs cursor-pointer"
            >
              <i className="fa-solid fa-xmark"></i>
            </button>
          )}
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as "all" | "مغلق" | "مفتوح")}
          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#c5834e] cursor-pointer"
        >
          <option value="all">كل الحالات (مغلق ومفتوح)</option>
          <option value="مغلق">الأيام المغلقة فقط</option>
          <option value="مفتوح">الأيام المعاد فتحها فقط</option>
        </select>
      </div>

      {/* Closings List */}
      {filteredClosings.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 p-10 rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
          <i className="fa-solid fa-calendar-xmark text-3xl text-slate-400 opacity-60 block"></i>
          <h4 className="text-sm font-bold text-slate-700 dark:text-slate-200">
            لا توجد تقارير إغلاق يومي مسجلة حتى الآن
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            عند تنفيذ «حفظ وإغلاق اليوم نهائياً» من المالك أو أي موظف، سيظهر التقرير المفصل هنا مباشرة.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredClosings.map((closing) => {
            const isExpanded = expandedId === closing.id;
            const expRows = resolveExpensesSnapshot(closing);
            const isAdminRow = closing.closedByRole === "admin";
            const isClosed = closing.status === "مغلق";

            return (
              <div
                key={closing.id}
                className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden transition-colors"
              >
                <div className="p-4 sm:p-5 space-y-3.5">
                  {/* Top Row: Identity & Status + Actions */}
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2.5 py-0.5 rounded-lg text-[11px] font-black flex items-center gap-1 ${
                            isAdminRow
                              ? "bg-[#c5834e]/15 text-[#c5834e] border border-[#c5834e]/30"
                              : "bg-blue-500/10 text-blue-600 dark:text-blue-400 border border-blue-500/20"
                          }`}
                        >
                          <i className={`fa-solid ${isAdminRow ? "fa-crown" : "fa-user-tie"} text-[10px]`}></i>
                          {isAdminRow ? "المالك" : "موظف"}
                        </span>

                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                          {closing.closedByName}
                        </h3>

                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md">
                          {closing.closedByAccount}
                        </span>

                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold flex items-center gap-1 ${
                            isClosed
                              ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20"
                              : "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-500/20"
                          }`}
                        >
                          <i className={`fa-solid ${isClosed ? "fa-lock" : "fa-lock-open"} text-[10px]`}></i>
                          {closing.status}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          <i className="fa-regular fa-calendar ml-1 text-[#c5834e]"></i>
                          التاريخ:{" "}
                          <strong className="font-mono text-slate-700 dark:text-slate-200">{closing.date}</strong>
                        </span>
                        <span>•</span>
                        <span>وقت الإغلاق: {closing.closedAt}</span>
                        <span>•</span>
                        <span className="font-mono text-[10px] text-slate-400">{closing.id}</span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handlePrintSingleClosing(closing)}
                        className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <i className="fa-solid fa-print text-[#c5834e]"></i>
                        <span>طباعة PDF</span>
                      </button>

                      {isClosed && onReopenClosedDay && (
                        <button
                          type="button"
                          onClick={() => {
                            soundFx.playClick();
                            setReopenTarget(closing);
                            setReopenReason("");
                          }}
                          className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                        >
                          <i className="fa-solid fa-lock-open"></i>
                          <span>إعادة فتح اليوم</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Figures Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs">
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">صافي المبيعات</span>
                      <span className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                        {Number(closing.netSales || 0).toFixed(2)} د.ل
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200/70 dark:border-emerald-500/20">
                      <span className="text-[10px] text-emerald-700 dark:text-emerald-300 block">أرباح المبيعات</span>
                      <span className="text-sm font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        {Number(closing.salesNetProfit || 0).toFixed(2)} د.ل
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-rose-50/70 dark:bg-rose-500/10 border border-rose-200/70 dark:border-rose-500/20">
                      <span className="text-[10px] text-rose-700 dark:text-rose-300 block">المصروفات</span>
                      <span className="text-sm font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                        {Number(closing.totalExpenses || 0).toFixed(2)} د.ل
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/20">
                      <span className="text-[10px] text-amber-700 dark:text-amber-300 block">صافي النتيجة</span>
                      <span className="text-sm font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
                        {Number(closing.netFinancialResult || 0).toFixed(2)} د.ل
                      </span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 col-span-2 sm:col-span-1">
                      <span className="text-[10px] text-slate-500 dark:text-slate-400 block">الفواتير والمرتجع</span>
                      <span className="text-sm font-black font-mono tabular-nums text-slate-900 dark:text-white">
                        {closing.invoicesCount} /{" "}
                        <span className="text-rose-500">{closing.returnsCount}</span>
                      </span>
                    </div>
                  </div>

                  {/* Expand Details Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : closing.id)}
                      className="text-xs font-bold text-[#c5834e] hover:underline flex items-center gap-1.5 cursor-pointer"
                    >
                      <i className={`fa-solid ${isExpanded ? "fa-chevron-up" : "fa-chevron-down"} text-[10px]`}></i>
                      <span>
                        {isExpanded
                          ? "إخفاء تفاصيل المصروفات وسجل التدقيق"
                          : `عرض تفاصيل المصروفات (${expRows.length}) وسجل التدقيق`}
                      </span>
                    </button>

                    {closing.overrideLogs && closing.overrideLogs.length > 0 && (
                      <span className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                        <i className="fa-solid fa-clock-rotate-left ml-1"></i>
                        سجل تعديلات/فتح: {closing.overrideLogs.length}
                      </span>
                    )}
                  </div>

                  {/* Expanded Expenses & Override Logs */}
                  {isExpanded && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                      <div>
                        <h4 className="text-xs font-black text-slate-800 dark:text-slate-200 mb-2">
                          تفاصيل المصروفات الموثقة في هذا الإغلاق ({expRows.length}):
                        </h4>
                        {expRows.length === 0 ? (
                          <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl">
                            لا توجد مصروفات مسجلة لهذا الحساب في هذا اليوم.
                          </p>
                        ) : (
                          <div className="space-y-1.5">
                            {expRows.map((ex, i) => (
                              <div
                                key={ex.id || i}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60 text-xs"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-[10px] font-bold">
                                    {ex.category}
                                  </span>
                                  <span className="text-slate-700 dark:text-slate-200 font-medium">
                                    {ex.note || "بدون ملاحظة إضافية"}
                                  </span>
                                </div>
                                <span className="font-mono font-black text-rose-600 dark:text-rose-400 tabular-nums shrink-0">
                                  {Number(ex.amount || 0).toFixed(2)} د.ل
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {closing.overrideLogs && closing.overrideLogs.length > 0 && (
                        <div>
                          <h4 className="text-xs font-black text-amber-700 dark:text-amber-300 mb-2">
                            سجل إعادة الفتح والتعديلات الإدارية:
                          </h4>
                          <div className="space-y-1.5">
                            {closing.overrideLogs.map((log, i) => (
                              <div
                                key={i}
                                className="p-2.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/50 text-xs text-amber-900 dark:text-amber-200"
                              >
                                <span className="font-bold">{log.byName}</span> •{" "}
                                <span className="font-mono text-[10px]">{log.at}</span> —{" "}
                                <strong>{log.action}</strong>: {log.reason}
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Owner Reopen Dialog */}
      {reopenTarget && onReopenClosedDay && (
        <div
          className="fixed inset-0 z-[85] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isReopening && setReopenTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white dark:bg-[#14181f] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 w-full max-w-md space-y-4 shadow-2xl text-right"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <i className="fa-solid fa-lock-open text-amber-500"></i>
                <span>
                  إعادة فتح يوم ({reopenTarget.date}) — {reopenTarget.closedByName}
                </span>
              </h4>
              <button
                type="button"
                disabled={isReopening}
                onClick={() => setReopenTarget(null)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center cursor-pointer"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              يرجى إدخال سبب إعادة فتح هذا الإغلاق لتوثيقه في سجل المراجعة وGoogle Sheets:
            </p>
            <input
              type="text"
              autoFocus
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="مثال: تصحيح مصروف / استكمال وردية..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1318] text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={isReopening}
                onClick={() => setReopenTarget(null)}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={isReopening || !reopenReason.trim()}
                onClick={async () => {
                  if (!reopenReason.trim() || isReopening) return;
                  setIsReopening(true);
                  try {
                    await onReopenClosedDay(
                      reopenTarget.date,
                      reopenReason.trim(),
                      reopenTarget.id,
                      reopenTarget.closedByAccount,
                      reopenTarget.closedByName
                    );
                    setReopenTarget(null);
                  } catch {
                    showToast?.("تعذر إعادة فتح اليوم، حاول مرة أخرى", "error");
                  } finally {
                    setIsReopening(false);
                  }
                }}
                className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"
              >
                {isReopening ? "جاري التنفيذ..." : "تأكيد إعادة الفتح"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
