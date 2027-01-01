import React, { useMemo, useState } from "react";
import { DailyClosing, Expense, ExpenseCategory, Order, ProductsMap, UserSession } from "../types";
import { soundFx } from "../services/soundEffects";
import { printService } from "../services/printHelper";
import { MonthlyFinancialReportModal } from "./MonthlyFinancialReportModal";
import { ExpenseModal } from "./ExpenseModal";
import {
  calculateFinancialSummary,
  calculateInventoryCapital,
  escapeHtml,
  getLocalDateYMD,
  getUserDayClosingRecord,
  isExpenseForUser,
  isOrderForUserClosing,
  isUserBusinessDayClosed,
} from "../services/financialHelper";
import { motion } from "motion/react";

interface DashboardReportsProps {
  orders: Order[];
  products?: ProductsMap;
  expenses?: Expense[];
  dailyClosings?: DailyClosing[];
  currentUser?: UserSession | null;
  shopName?: string;
  onRefreshOrders?: () => void;
  onAddExpense?: (data: {
    amount: number;
    category: ExpenseCategory | string;
    note: string;
    date: string;
  }) => Promise<void> | void;
  onUpdateExpense?: (
    expenseId: string,
    updates: {
      amount: number;
      category: ExpenseCategory | string;
      note: string;
      overrideReason?: string;
    }
  ) => Promise<void> | void;
  onReopenClosedDay?: (
    date: string,
    reason: string,
    closingId?: string,
    targetAccount?: string,
    targetName?: string
  ) => Promise<void> | void;
}

export const DashboardReports: React.FC<DashboardReportsProps> = ({
  orders,
  products = {},
  expenses = [],
  dailyClosings = [],
  currentUser,
  shopName,
  onRefreshOrders,
  onAddExpense,
  onUpdateExpense,
  onReopenClosedDay,
}) => {
  const [showMonthlyReport, setShowMonthlyReport] = useState(false);
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [expenseFilter, setExpenseFilter] = useState<"today" | "month" | "all">("today");
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const [reopenTargetDate, setReopenTargetDate] = useState<string | null>(null);
  const [reopenReason, setReopenReason] = useState("");
  const [isReopening, setIsReopening] = useState(false);

  const todayYMD = getLocalDateYMD();
  const currentMonthPrefix = todayYMD.slice(0, 7);
  const isOwner = !currentUser || currentUser.role === "admin";
  const isEmployee = !isOwner;

  const todayClosingRecord = useMemo(
    () => getUserDayClosingRecord(dailyClosings, todayYMD, currentUser),
    [dailyClosings, todayYMD, currentUser]
  );
  const todayIsClosed = isUserBusinessDayClosed(dailyClosings, todayYMD, currentUser);

  const scopedOrders = useMemo(
    () => (isEmployee ? orders.filter((o) => isOrderForUserClosing(o, currentUser)) : orders),
    [orders, isEmployee, currentUser]
  );

  const scopedExpenses = useMemo(
    () => (isEmployee ? expenses.filter((e) => isExpenseForUser(e, currentUser)) : expenses),
    [expenses, isEmployee, currentUser]
  );

  const summary = useMemo(
    () => calculateFinancialSummary(scopedOrders, scopedExpenses),
    [scopedOrders, scopedExpenses]
  );

  const capitalSummary = useMemo(
    () => calculateInventoryCapital(products),
    [products]
  );

  const totalNetSales = summary.netSales;
  const totalProfit = summary.salesNetProfit;
  const totalExpenses = summary.totalExpenses;
  const netFinancialResult = summary.netFinancialResult;
  const ordersCount = summary.invoicesCount;
  const returnedCount = summary.returnsCount;
  const totalReturnedAmount = summary.returnsTotal;

  const methodCounts: Record<string, number> = {};
  const statusCounts: Record<string, number> = {
    "قيد الانتظار": 0,
    "تم القبول": 0,
    "تحت المعالجة": 0,
    "مؤجل": 0,
    "قيد التعديل": 0,
    "تم التوصيل": 0,
    "مكتمل": 0,
    "إعادة إرسال": 0,
    "راجع في الطريق": 0,
    "راجع": 0,
    "ملغية": 0,
    "مرتجع": 0,
  };

  const normalizeStatusKey = (raw: string): string => {
    const s = (raw || "").trim();
    if (!s || s === "في الانتظار") return "قيد الانتظار";
    if (s === "في الطريق") return "تحت المعالجة";
    return s;
  };

  const isOrderReturned = (o: Order) => {
    if (!o) return false;
    const s = (o.status || "").trim();
    return (
      s === "مرتجع" ||
      s === "راجع" ||
      s === "مرتجع للمخزن" ||
      s.includes("رجع") ||
      s.includes("رتجع") ||
      (Number(o.profit) === 0 && Boolean(o.returnNote))
    );
  };

  scopedOrders.forEach((o) => {
    const orderTotal = Number(o.total) || 0;
    const normalized = normalizeStatusKey(o.status || "تم التوصيل");
    if (normalized === "راجع") {
      statusCounts["راجع"] = (statusCounts["راجع"] || 0) + 1;
    } else if (isOrderReturned(o)) {
      statusCounts["مرتجع"] = (statusCounts["مرتجع"] || 0) + 1;
    } else if (normalized === "ملغية") {
      statusCounts["ملغية"] = (statusCounts["ملغية"] || 0) + 1;
    } else {
      const m = o.method || "كاش";
      methodCounts[m] = (methodCounts[m] || 0) + orderTotal;
      if (statusCounts[normalized] !== undefined) {
        statusCounts[normalized]++;
      } else {
        statusCounts[normalized] = 1;
      }
    }
  });

  const filteredExpenses = useMemo(() => {
    const sorted = [...scopedExpenses].sort((a, b) =>
      (b.date || "").localeCompare(a.date || "") || (b.id || "").localeCompare(a.id || "")
    );
    if (expenseFilter === "today") {
      return sorted.filter((e) => e.date === todayYMD);
    }
    if (expenseFilter === "month") {
      return sorted.filter((e) => (e.date || "").startsWith(currentMonthPrefix));
    }
    return sorted;
  }, [scopedExpenses, expenseFilter, todayYMD, currentMonthPrefix]);

  const filteredExpensesTotal = useMemo(
    () => filteredExpenses.reduce((sum, e) => sum + (Number(e.amount) || 0), 0),
    [filteredExpenses]
  );

  const activeCount = ordersCount - returnedCount || 1;
  const avgOrder = totalNetSales / activeCount;
  const returnRate = ordersCount > 0 ? (returnedCount / ordersCount) * 100 : 0;

  const statusConfig: Record<string, { color: string; icon: string; label: string }> = {
    "قيد الانتظار": {
      color: "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700",
      icon: "fa-clock",
      label: "قيد الانتظار",
    },
    "تم القبول": {
      color: "bg-sky-50 dark:bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-200 dark:border-sky-500/20",
      icon: "fa-thumbs-up",
      label: "تم القبول",
    },
    "تحت المعالجة": {
      color: "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-500/20",
      icon: "fa-truck-fast",
      label: "تحت المعالجة / في الطريق",
    },
    "مؤجل": {
      color: "bg-purple-50 dark:bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-200 dark:border-purple-500/20",
      icon: "fa-calendar-day",
      label: "مؤجل",
    },
    "قيد التعديل": {
      color: "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/20",
      icon: "fa-pen-to-square",
      label: "قيد التعديل",
    },
    "تم التوصيل": {
      color: "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/20",
      icon: "fa-circle-check",
      label: "تم التوصيل",
    },
    "مكتمل": {
      color: "bg-teal-50 dark:bg-teal-500/10 text-teal-700 dark:text-teal-300 border-teal-200 dark:border-teal-500/20",
      icon: "fa-check-double",
      label: "مكتمل",
    },
    "إعادة إرسال": {
      color: "bg-orange-50 dark:bg-orange-500/10 text-orange-700 dark:text-orange-300 border-orange-200 dark:border-orange-500/20",
      icon: "fa-repeat",
      label: "إعادة إرسال",
    },
    "راجع في الطريق": {
      color: "bg-rose-50 dark:bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-500/20",
      icon: "fa-truck-arrow-right",
      label: "راجع في الطريق",
    },
    "راجع": {
      color: "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/20",
      icon: "fa-rotate-left",
      label: "راجع",
    },
    "ملغية": {
      color: "bg-slate-200 dark:bg-slate-700/60 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600",
      icon: "fa-ban",
      label: "ملغية",
    },
    "مرتجع": {
      color: "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/20",
      icon: "fa-rotate-left",
      label: "مرتجع للمخزن",
    },
  };

  const buildExpensesTableHtml = (list: Expense[]) => {
    if (!list.length) {
      return '<tr><td colspan="6" style="text-align: center; padding: 12px; color: #64748b;">لا توجد مصروفات مسجلة</td></tr>';
    }
    return list
      .map(
        (exp, i) => `
        <tr>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1; text-align: center;">${i + 1}</td>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1; font-family: monospace;">${escapeHtml(exp.date)}</td>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1; font-weight: bold;">${escapeHtml(exp.category)}</td>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1;">${escapeHtml(exp.note || "لم تُضف ملاحظة")}${
          exp.editHistory && exp.editHistory.length > 0
            ? ` <span style="font-size:10px;color:#b45309;">(معدّل ${exp.editHistory.length} مرة)</span>`
            : ""
        }</td>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1;">${escapeHtml(exp.recordedByName)}</td>
          <td style="padding: 7px 10px; border: 1px solid #cbd5e1; direction: ltr; text-align: left; font-family: monospace; font-weight: bold; color: #be123c;">${Number(exp.amount).toFixed(2)} د.ل</td>
        </tr>`
      )
      .join("");
  };

  const handleExportFinancialPDF = () => {
    soundFx.playSuccess();

    const todayDate = new Date().toLocaleDateString("ar-LY", {
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const paymentRowsHtml = Object.keys(methodCounts)
      .map((m) => {
        const amt = methodCounts[m];
        const pct = totalNetSales > 0 ? ((amt / totalNetSales) * 100).toFixed(1) : "0";
        return `
        <tr>
          <td style="padding: 8px 12px; border: 1px solid #cbd5e1; font-weight: bold;">${escapeHtml(m)}</td>
          <td style="padding: 8px 12px; border: 1px solid #cbd5e1; direction: ltr; text-align: left; font-family: monospace;">${amt.toFixed(2)} د.ل</td>
          <td style="padding: 8px 12px; border: 1px solid #cbd5e1; text-align: center;">${pct}%</td>
        </tr>
      `;
      })
      .join("");

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <title>التقرير المالي والمصروفات - RTG-SYSTEM</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Tahoma', 'Segoe UI', 'Arial', sans-serif; }
          body { background: #fff; color: #0f172a; padding: 22px; line-height: 1.5; font-size: 12px; }
          @page { size: A4 portrait; margin: 10mm; }
          .header { text-align: center; border-bottom: 2px solid #0f172a; padding-bottom: 12px; margin-bottom: 16px; }
          .title { font-size: 19px; font-weight: 900; color: #0f172a; }
          .subtitle { font-size: 12px; color: #a6632f; font-weight: bold; margin-top: 4px; }
          .date { font-size: 11px; color: #64748b; margin-top: 4px; }
          .grid { display: grid; grid-template-columns: repeat(5, 1fr); gap: 10px; margin-bottom: 16px; }
          .card { border: 1px solid #cbd5e1; border-radius: 8px; padding: 10px; text-align: right; background: #f8fafc; }
          .card-title { font-size: 10px; color: #64748b; font-weight: bold; margin-bottom: 3px; }
          .card-value { font-size: 15px; font-weight: 900; font-family: monospace; color: #0f172a; }
          .card-sub { font-size: 9.5px; color: #10b981; margin-top: 3px; font-weight: bold; }
          .notice-box { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; padding: 8px 12px; border-radius: 6px; margin-bottom: 16px; font-size: 11px; font-weight: 600; }
          table { width: 100%; border-collapse: collapse; margin-top: 8px; margin-bottom: 16px; font-size: 11px; }
          th { background: #f1f5f9; color: #0f172a; padding: 7px 10px; border: 1px solid #cbd5e1; text-align: right; }
          .footer { margin-top: 20px; text-align: center; border-top: 1px dashed #cbd5e1; padding-top: 10px; font-size: 11px; color: #64748b; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${escapeHtml(shopName || "RTG-SYSTEM")} — التقرير المالي الشامل والمصروفات</div>
          <div class="subtitle">منظومة إدارة المبيعات والمخازن السحابية</div>
          <div class="date">تاريخ ووقت إصدار التقرير: ${todayDate}</div>
        </div>

        <div class="grid">
          <div class="card">
            <div class="card-title">صافي المبيعات الفعلية</div>
            <div class="card-value">${totalNetSales.toFixed(2)} د.ل</div>
            <div class="card-sub">بعد استبعاد المرتجعات</div>
          </div>
          <div class="card" style="background: #ecfdf5; border-color: #a7f3d0;">
            <div class="card-title" style="color: #065f46;">صافي أرباح المبيعات</div>
            <div class="card-value" style="color: #047857;">${totalProfit.toFixed(2)} د.ل</div>
            <div class="card-sub" style="color: #047857;">قبل خصم المصروفات</div>
          </div>
          <div class="card" style="background: #fff1f2; border-color: #fecdd3;">
            <div class="card-title" style="color: #9f1239;">إجمالي المصروفات</div>
            <div class="card-value" style="color: #be123c;">${totalExpenses.toFixed(2)} د.ل</div>
            <div class="card-sub" style="color: #be123c;">${expenses.length} قيد مصروف</div>
          </div>
          <div class="card" style="background: #fefce8; border-color: #fde68a;">
            <div class="card-title" style="color: #854d0e;">صافي النتائج بعد المصروفات</div>
            <div class="card-value" style="color: #a16207;">${netFinancialResult.toFixed(2)} د.ل</div>
            <div class="card-sub" style="color: #a16207;">أرباح المبيعات - المصروفات</div>
          </div>
          <div class="card">
            <div class="card-title">الفواتير والمرتجعات</div>
            <div class="card-value">${ordersCount} فاتورة</div>
            <div class="card-sub" style="color: #be123c;">مرتجع: ${returnedCount}</div>
          </div>
        </div>

        <div class="notice-box">
          ✓ سياسة الدقة المالية: أرباح المرتجعات مصفّرة (0.00 د.ل)، ولا يتم خصم المصروفات إلا مرة واحدة فقط من صافي أرباح المبيعات للوصول إلى النتيجة المالية النهائية.
        </div>

        <h3 style="font-size: 13px; margin-bottom: 4px;">تفصيل المصروفات المسجلة وتوضيحات الصرف (${expenses.length})</h3>
        <table>
          <thead>
            <tr>
              <th style="width: 36px; text-align: center;">#</th>
              <th style="width: 85px;">التاريخ</th>
              <th style="width: 110px;">التصنيف</th>
              <th>تفاصيل الصرف / الملاحظة</th>
              <th style="width: 110px;">سجّل بواسطة</th>
              <th style="width: 95px; text-align: left;">القيمة</th>
            </tr>
          </thead>
          <tbody>
            ${buildExpensesTableHtml(expenses)}
          </tbody>
        </table>

        <h3 style="font-size: 13px; margin-bottom: 4px;">تفصيل وتوزيع طرق الدفع</h3>
        <table>
          <thead>
            <tr>
              <th>طريقة الدفع</th>
              <th style="text-align: left;">المبلغ الإجمالي المحصل</th>
              <th style="text-align: center;">النسبة المئوية</th>
            </tr>
          </thead>
          <tbody>
            ${paymentRowsHtml || '<tr><td colspan="3" style="text-align: center; padding: 10px;">لا توجد معاملات مسجلة</td></tr>'}
          </tbody>
        </table>

        <div class="footer">
          تم إنشاء هذا التقرير تلقائياً بواسطة RTG-SYSTEM السحابية
        </div>
      </body>
      </html>
    `;

    printService.showDocument({
      title: "التقرير المالي والمصروفات - RTG-SYSTEM",
      html,
    });
  };

  const handleExportExpensesOnlyPDF = () => {
    soundFx.playSuccess();
    const filterTitle =
      expenseFilter === "today"
        ? `مصروفات اليوم (${todayYMD})`
        : expenseFilter === "month"
          ? `مصروفات الشهر (${currentMonthPrefix})`
          : "جميع المصروفات المسجلة";

    const html = `
      <!DOCTYPE html>
      <html dir="rtl" lang="ar">
      <head>
        <meta charset="UTF-8">
        <title>تقرير تفاصيل المصروفات - ${escapeHtml(shopName || "RTG-SYSTEM")}</title>
        <style>
          * { box-sizing: border-box; margin: 0; padding: 0; font-family: 'Tahoma', 'Segoe UI', 'Arial', sans-serif; }
          body { background: #fff; color: #0f172a; padding: 22px; font-size: 12px; }
          @page { size: A4 portrait; margin: 10mm; }
          .header { text-align: center; border-bottom: 2px solid #8c491e; padding-bottom: 12px; margin-bottom: 16px; }
          .title { font-size: 18px; font-weight: 900; }
          .sub { font-size: 12px; color: #8c491e; font-weight: bold; margin-top: 4px; }
          table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 11px; }
          th { background: #f1f5f9; padding: 8px; border: 1px solid #cbd5e1; text-align: right; }
          .total-bar { margin-top: 14px; background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 10px 14px; display: flex; justify-content: space-between; font-weight: 900; color: #be123c; }
        </style>
      </head>
      <body>
        <div class="header">
          <div class="title">${escapeHtml(shopName || "RTG-SYSTEM")} — كشف تفاصيل المصروفات</div>
          <div class="sub">${escapeHtml(filterTitle)} • عدد السجلات: ${filteredExpenses.length}</div>
        </div>
        <table>
          <thead>
            <tr>
              <th style="width: 36px; text-align: center;">#</th>
              <th style="width: 85px;">التاريخ</th>
              <th style="width: 110px;">التصنيف</th>
              <th>فيمَ تم الصرف (الملاحظة التفصيلية)</th>
              <th style="width: 110px;">المستخدم</th>
              <th style="width: 95px; text-align: left;">القيمة</th>
            </tr>
          </thead>
          <tbody>
            ${buildExpensesTableHtml(filteredExpenses)}
          </tbody>
        </table>
        <div class="total-bar">
          <span>إجمالي المصروفات في الكشف:</span>
          <span style="font-family: monospace;">${filteredExpensesTotal.toFixed(2)} د.ل</span>
        </div>
      </body>
      </html>
    `;
    printService.showDocument({
      title: `تقرير المصروفات - ${shopName || "RTG-SYSTEM"}`,
      html,
    });
  };

  return (
    <div className="space-y-5 animate-fadeInUp">
      {/* Action Bar with Add Expense, PDF Export & Monthly Financial Sheet Modal */}
      <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="text-right">
          <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
            <i className="fa-solid fa-chart-pie text-[#c5834e]"></i>
            التقارير المالية والمصروفات اليومية
          </h3>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            إدارة المصروفات اليومية وسجل التعديلات مع احتساب صافي النتائج المالية بدقة
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto">
          {onAddExpense && (
            <motion.button
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
              onClick={() => {
                soundFx.playClick();
                setEditingExpense(null);
                setExpenseModalOpen(true);
              }}
              className="w-full sm:w-auto px-4 py-2 text-xs font-black text-white bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-700 hover:to-rose-800 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-rose-500/20 shrink-0 whitespace-nowrap"
            >
              <i className="fa-solid fa-circle-plus"></i>
              <span>إضافة مصروف</span>
            </motion.button>
          )}
          {isOwner && (
            <>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  soundFx.playClick();
                  setShowMonthlyReport(true);
                }}
                className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-slate-900 dark:text-white bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm shrink-0 whitespace-nowrap"
              >
                <i className="fa-solid fa-table-list text-amber-600 dark:text-amber-400"></i>
                <span>كشف الحساب الشهري الشامل</span>
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  const prodList = Object.entries(products || {});
                  const prodRows = prodList.length
                    ? prodList.map(([code, p], i) => `
                      <tr>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;">${i + 1}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;font-family:monospace;">${escapeHtml(code)}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;font-weight:bold;">${escapeHtml(p.name)}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;">${Number(p.qty) || 0}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;">${(Number(p.price) || 0).toFixed(2)}</td>
                      </tr>`).join("")
                    : '<tr><td colspan="5" style="text-align:center;padding:10px;color:#64748b;">لا توجد منتجات</td></tr>';
                  const ordRows = orders.length
                    ? orders.map((o, i) => `
                      <tr>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;">${i + 1}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;font-family:monospace;">${escapeHtml(o.id)}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;">${escapeHtml(o.cName || "-")}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;">${escapeHtml(o.status || "-")}</td>
                        <td style="padding:6px 8px;border:1px solid #cbd5e1;text-align:center;font-family:monospace;">${(Number(o.total) || 0).toFixed(2)}</td>
                      </tr>`).join("")
                    : '<tr><td colspan="5" style="text-align:center;padding:10px;color:#64748b;">لا توجد فواتير</td></tr>';
                  const html = `
                    <div dir="rtl" style="font-family:'Tajawal',Arial,sans-serif;color:#0f172a;padding:16px;">
                      <h1 style="margin:0 0 6px;font-size:20px;color:#9c5928;">نسخة احتياطية كاملة — ${escapeHtml(shopName || "RTG-SYSTEM")}</h1>
                      <p style="margin:0 0 14px;font-size:12px;color:#475569;">تاريخ التصدير: ${escapeHtml(todayYMD)} | المنتجات: ${prodList.length} | الفواتير: ${orders.length} | المصروفات: ${expenses.length}</p>
                      <h3 style="margin:14px 0 6px;font-size:14px;">أولاً: المخزون والمنتجات</h3>
                      <table style="width:100%;border-collapse:collapse;font-size:11px;">
                        <thead><tr style="background:#f1f5f9;">
                          <th style="padding:6px;border:1px solid #cbd5e1;">#</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">الباركود</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">المنتج</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">الكمية</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">السعر (د.ل)</th>
                        </tr></thead>
                        <tbody>${prodRows}</tbody>
                      </table>
                      <h3 style="margin:16px 0 6px;font-size:14px;">ثانياً: سجل الفواتير</h3>
                      <table style="width:100%;border-collapse:collapse;font-size:11px;">
                        <thead><tr style="background:#f1f5f9;">
                          <th style="padding:6px;border:1px solid #cbd5e1;">#</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">رقم الفاتورة</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">الزبون</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">الحالة</th>
                          <th style="padding:6px;border:1px solid #cbd5e1;">الإجمالي (د.ل)</th>
                        </tr></thead>
                        <tbody>${ordRows}</tbody>
                      </table>
                    </div>`;
                  soundFx.playSuccess();
                  printService.openDocument({
                    title: `نسخة احتياطية - ${shopName || "RTG-SYSTEM"} (${todayYMD})`,
                    htmlContent: html,
                  });
                }}
                className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm shrink-0 whitespace-nowrap"
                title="تصدير نسخة احتياطية كاملة بصيغة PDF أو صورة"
              >
                <i className="fa-solid fa-file-arrow-down"></i>
                <span>نسخة احتياطية (PDF / صورة)</span>
              </motion.button>
              <motion.button
                whileHover={{ scale: 1.02 }}
                whileTap={{ scale: 0.98 }}
                onClick={handleExportFinancialPDF}
                className="w-full sm:w-auto px-4 py-2 text-xs font-bold text-white bg-gradient-to-r from-[#c5834e] to-[#a6632f] hover:from-[#b5733e] hover:to-[#96531f] rounded-xl flex items-center justify-center gap-2 transition-all cursor-pointer shadow-md shadow-[#c5834e]/20 shrink-0 whitespace-nowrap"
              >
                <i className="fa-solid fa-file-pdf"></i>
                <span>تصدير التقرير المالي (PDF)</span>
              </motion.button>
            </>
          )}
        </div>
      </div>

      {/* Add/Edit Expense Modal */}
      {expenseModalOpen && (onAddExpense || onUpdateExpense) && (
        <ExpenseModal
          existingExpense={editingExpense}
          isClosedDay={
            editingExpense
              ? isUserBusinessDayClosed(dailyClosings, editingExpense.date, currentUser)
              : todayIsClosed
          }
          isOwner={isOwner}
          onSave={async (data) => {
            if (editingExpense && onUpdateExpense) {
              await onUpdateExpense(editingExpense.id, {
                amount: data.amount,
                category: data.category,
                note: data.note,
                overrideReason: data.overrideReason,
              });
            } else if (onAddExpense) {
              await onAddExpense({
                amount: data.amount,
                category: data.category,
                note: data.note,
                date: data.date,
              });
            }
            setExpenseModalOpen(false);
            setEditingExpense(null);
          }}
          onClose={() => {
            setExpenseModalOpen(false);
            setEditingExpense(null);
          }}
        />
      )}

      {/* Monthly Report Modal Render (Owner Only) */}
      {isOwner && showMonthlyReport && (
        <MonthlyFinancialReportModal
          orders={orders}
          products={products}
          expenses={expenses}
          dailyClosings={dailyClosings}
          shopName={shopName}
          onRefreshOrders={onRefreshOrders}
          onClose={() => setShowMonthlyReport(false)}
        />
      )}

      {/* Closed Day Banner (if today is closed) */}
      {todayIsClosed && (
        <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 rounded-xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-right">
          <div className="flex items-start gap-3">
            <div className="w-8 h-8 rounded-lg bg-amber-500/20 text-amber-700 dark:text-amber-300 flex items-center justify-center text-sm shrink-0">
              <i className="fa-solid fa-lock"></i>
            </div>
            <div className="text-xs space-y-0.5">
              <p className="font-black text-amber-900 dark:text-amber-200">
                يوم العمل الحالي ({todayYMD}) مغلق وموثّق في التقرير اليومي
              </p>
              <p className="text-[11px] text-amber-800 dark:text-amber-300">
                {isOwner
                  ? "بصفتك المالك، يمكنك تعديل المصروفات مباشرة أو إعادة فتح اليوم مع توثيق السبب."
                  : "لا يمكن تسجيل فواتير جديدة بعد إغلاق اليوم إلا بواسطة المالك."}
              </p>
            </div>
          </div>
          {isOwner && onReopenClosedDay && (
            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                setReopenTargetDate(todayYMD);
                setReopenReason("");
              }}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
            >
              <i className="fa-solid fa-lock-open"></i>
              <span>إعادة فتح اليوم (للمالك)</span>
            </button>
          )}
        </div>
      )}

      {/* Owner Reopen Day Confirmation Dialog */}
      {reopenTargetDate && onReopenClosedDay && (
        <div className="fixed inset-0 z-[85] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <div className="bg-white dark:bg-[#14181f] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 w-full max-w-md space-y-4 shadow-2xl text-right">
            <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <i className="fa-solid fa-lock-open text-amber-500"></i>
              <span>تأكيد إعادة فتح اليوم ({reopenTargetDate})</span>
            </h4>
            <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
              يرجى كتابة سبب إعادة فتح اليوم ليتم تسجيله وتوثيقه في سجل التدقيق والورقة السحابية:
            </p>
            <input
              type="text"
              autoFocus
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="مثال: استكمال مبيعات مسائية / مراجعة فاتورة..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1318] text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReopenTargetDate(null)}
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
                    reopenTargetDate,
                    reopenReason.trim(),
                    todayClosingRecord?.id,
                    todayClosingRecord?.closedByAccount,
                    todayClosingRecord?.closedByName
                  );
                  setReopenTargetDate(null);
                } finally {
                  setIsReopening(false);
                }
              }}
              className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black disabled:opacity-50 cursor-pointer"
            >
              {isReopening ? "جاري الفتح..." : "تأكيد فتح اليوم"}
            </button>
          </div>
        </div>
      </div>
      )}

      {/* Financial Return Guarantee Banner (Owner Only — shows profit policy) */}
      {isOwner && (
        <div className="bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 rounded-xl p-3.5 text-right flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-sm shrink-0 mt-0.5">
            <i className="fa-solid fa-shield-halved"></i>
          </div>
          <div className="text-xs space-y-1">
            <p className="font-bold text-emerald-900 dark:text-emerald-200">
              تأكيد حساب الأرباح: أرباح الفواتير المرتجعة مصفّرة تماماً (0.00 د.ل) والمصروفات تُخصم مرة واحدة بدقة
            </p>
            <p className="text-[11px] text-emerald-700 dark:text-emerald-400 leading-relaxed">
              صافي النتائج النهائية = صافي أرباح المبيعات المؤكدة مطروحاً منه إجمالي المصروفات اليومية المسجلة (مع فصل رأس المال المستثمر في المخزون).
            </p>
          </div>
        </div>
      )}

      {/* Professional Stat Cards — Owner sees 6 (including Profits & Live Capital); Employee sees 3 scoped cards only */}
      <div className={`grid grid-cols-1 sm:grid-cols-2 ${isOwner ? "lg:grid-cols-3" : "lg:grid-cols-3"} gap-4`}>
        {/* Net Sales */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between text-right card-hover">
          <div className="flex items-center justify-between mb-2">
            <span className="text-slate-500 dark:text-slate-400 text-xs font-semibold">
              {isEmployee ? "صافي مبيعاتك المحققة" : "صافي المبيعات المحققة"}
            </span>
            <div className="w-8 h-8 rounded-lg bg-[#c5834e]/10 text-[#c5834e] dark:text-[#e0a36e] flex items-center justify-center text-xs">
              <i className="fa-solid fa-wallet"></i>
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {totalNetSales.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
          </div>
          <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-2 flex items-center gap-1">
            <i className="fa-solid fa-circle-check text-[10px]"></i> بعد استبعاد المرتجعات
          </div>
        </div>

        {/* Pure Net Profit (Owner Only) */}
        {isOwner && (
          <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between text-right card-hover">
            <div className="flex items-center justify-between mb-2">
              <span className="text-slate-500 dark:text-slate-400 text-xs font-semibold">صافي أرباح المبيعات</span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xs">
                <i className="fa-solid fa-chart-line"></i>
              </div>
            </div>
            <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400 font-mono tabular-nums">
              {totalProfit.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
            </div>
            <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mt-2 flex items-center gap-1">
              <i className="fa-solid fa-calculator text-[10px]"></i> قبل خصم المصروفات
            </div>
          </div>
        )}

        {/* Total Expenses Card */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-rose-200 dark:border-rose-900/40 shadow-sm flex flex-col justify-between text-right card-hover">
          <div className="flex items-center justify-between mb-2">
            <span className="text-rose-600 dark:text-rose-400 text-xs font-semibold">
              {isEmployee ? "إجمالي مصروفاتك المسجلة" : "إجمالي المصروفات"}
            </span>
            <div className="w-8 h-8 rounded-lg bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-money-bill-transfer"></i>
            </div>
          </div>
          <div className="text-2xl font-bold text-rose-600 dark:text-rose-400 font-mono tabular-nums">
            {totalExpenses.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-2">
            عدد القيود: <strong className="font-mono">{scopedExpenses.length}</strong> مصروف
          </div>
        </div>

        {/* Net Financial Result After Expenses (Owner Only) */}
        {isOwner && (
          <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-amber-200 dark:border-amber-800/40 shadow-sm flex flex-col justify-between text-right card-hover">
            <div className="flex items-center justify-between mb-2">
              <span className="text-amber-700 dark:text-amber-300 text-xs font-semibold">صافي النتائج بعد المصروفات</span>
              <div className="w-8 h-8 rounded-lg bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center text-xs">
                <i className="fa-solid fa-scale-balanced"></i>
              </div>
            </div>
            <div
              className={`text-2xl font-bold font-mono tabular-nums ${
                netFinancialResult >= 0
                  ? "text-amber-700 dark:text-amber-400"
                  : "text-rose-600 dark:text-rose-400"
              }`}
            >
              {netFinancialResult.toFixed(2)} <span className="text-xs font-normal text-slate-500">د.ل</span>
            </div>
            <div className="text-[11px] text-amber-700 dark:text-amber-400 font-medium mt-2">
              الأرباح مطروحاً منها المصروفات
            </div>
          </div>
        )}

        {/* Dynamic Live Inventory Capital Card (Owner Only) */}
        {isOwner && (
          <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between text-right card-hover">
            <div className="flex items-center justify-between mb-2">
              <span className="text-slate-600 dark:text-slate-300 text-xs font-semibold">
                رأس المال الفعلي (تكلفة المخزون)
              </span>
              <div className="w-8 h-8 rounded-lg bg-sky-50 dark:bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center text-xs">
                <i className="fa-solid fa-vault"></i>
              </div>
            </div>
            <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {capitalSummary.totalCapital.toFixed(2)}{" "}
              <span className="text-xs font-normal text-slate-500">د.ل</span>
            </div>
            <div className="mt-2 space-y-1">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">
                {capitalSummary.pricedProductsCount} منتج مسعّر • {capitalSummary.totalUnits} قطعة متوفرة
              </div>
              {capitalSummary.missingCostCount > 0 && (
                <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  <i className="fa-solid fa-triangle-exclamation"></i>
                  <span>تنبيه: {capitalSummary.missingCostCount} منتج دون تكلفة شراء</span>
                </div>
              )}
            </div>
          </div>
        )}

        {/* Order Count & Returns */}
        <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col justify-between text-right card-hover">
          <div className="flex items-center justify-between mb-2">
            <span className="text-slate-500 dark:text-slate-400 text-xs font-semibold">
              {isEmployee ? "فواتيرك ومرتجعاتك" : "الفواتير والمرتجعات"}
            </span>
            <div className="w-8 h-8 rounded-lg bg-indigo-50 dark:bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-receipt"></i>
            </div>
          </div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {ordersCount} <span className="text-xs font-normal text-slate-500">فاتورة</span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-2">
            مؤكدة: <strong>{ordersCount - returnedCount}</strong> • مرتجعة:{" "}
            <strong className="text-red-500">{returnedCount}</strong>
          </div>
        </div>
      </div>

      {/* Daily Expenses Register & Audit Section */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm text-right space-y-4">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div>
            <h3 className="font-black text-slate-900 dark:text-white text-xs sm:text-sm flex items-center gap-2">
              <i className="fa-solid fa-receipt text-rose-500"></i>
              <span>سجل المصروفات اليومية وتوضيحات الصرف</span>
              <span className="px-2 py-0.5 rounded-md bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 font-mono text-[11px]">
                {filteredExpensesTotal.toFixed(2)} د.ل
              </span>
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              يمكنك تعديل قيمة أو تفاصيل أي مصروف مع حفظ سجل التعديل الكامل وتحديث التقارير فوراً
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center bg-slate-100 dark:bg-slate-800 rounded-xl p-1 text-xs">
              {(
                [
                  { id: "today", label: "اليوم" },
                  { id: "month", label: "هذا الشهر" },
                  { id: "all", label: "الكل" },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setExpenseFilter(tab.id);
                  }}
                  className={`px-3 py-1 rounded-lg font-bold transition-all cursor-pointer whitespace-nowrap ${
                    expenseFilter === tab.id
                      ? "bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm"
                      : "text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleExportExpensesOnlyPDF}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <i className="fa-solid fa-print text-[#c5834e]"></i>
              <span>طباعة المصروفات</span>
            </button>
          </div>
        </div>

        {filteredExpenses.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/40 rounded-xl border border-dashed border-slate-200 dark:border-slate-700">
            <i className="fa-solid fa-folder-open text-2xl mb-2 opacity-40 block"></i>
            لا توجد مصروفات مسجلة في هذه الفترة حتى الآن.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
            {filteredExpenses.map((exp) => {
              const editCount = exp.editHistory?.length || 0;
              const isExpanded = expandedHistoryId === exp.id;
              const closedForThisDate = isUserBusinessDayClosed(dailyClosings, exp.date, currentUser);
              return (
                <div
                  key={exp.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 space-y-2"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-base font-black text-rose-600 dark:text-rose-400 font-mono tabular-nums">
                          {Number(exp.amount).toFixed(2)} د.ل
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-bold">
                          {exp.category}
                        </span>
                        <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {exp.date}
                        </span>
                        {exp.recordedDuringClose && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                            مسجل عند إغلاق اليوم
                          </span>
                        )}
                        {editCount > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedHistoryId(isExpanded ? null : exp.id)
                            }
                            className="px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-300 text-[10px] font-bold cursor-pointer hover:bg-blue-500/25"
                          >
                            <i className="fa-solid fa-clock-rotate-left ml-1"></i>
                            معدّل ({editCount}) {isExpanded ? "▲" : "▼"}
                          </button>
                        )}
                      </div>
                      <p className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                        {exp.note ? (
                          <>
                            <span className="text-slate-500 dark:text-slate-400">سبب الصرف: </span>
                            {exp.note}
                          </>
                        ) : (
                          <span className="text-slate-400 italic">لم تتم إضافة ملاحظة</span>
                        )}
                      </p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        سُجّل بواسطة: <strong className="text-slate-700 dark:text-slate-300">{exp.recordedByName}</strong> • {exp.timestamp}
                      </p>
                    </div>

                    {onUpdateExpense && (!closedForThisDate || isOwner) && (
                      <button
                        type="button"
                        onClick={() => {
                          soundFx.playClick();
                          setEditingExpense(exp);
                          setExpenseModalOpen(true);
                        }}
                        className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#c5834e] text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-center whitespace-nowrap transition-colors"
                      >
                        <i className="fa-solid fa-pen-to-square text-[#c5834e]"></i>
                        <span>تعديل المصروف</span>
                      </button>
                    )}
                  </div>

                  {isExpanded && exp.editHistory && exp.editHistory.length > 0 && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-700/60 space-y-1">
                      <div className="text-[10px] font-bold text-slate-500">سجل التعديلات:</div>
                      {exp.editHistory.map((h, i) => (
                        <div
                          key={i}
                          className="text-[11px] bg-white dark:bg-slate-900/80 p-2 rounded-lg border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                        >
                          <span className="font-bold text-slate-800 dark:text-white">{h.editedByName}</span>
                          {" • "}
                          <span className="font-mono text-[10px]">{h.editedAt}</span>
                          {" — "}
                          من <span className="font-mono text-rose-500">{h.previousAmount}</span> إلى{" "}
                          <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {h.newAmount} د.ل
                          </span>
                          {h.newNote && ` (${h.newNote})`}
                          {h.overrideReason && ` | سبب: ${h.overrideReason}`}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Orders status distribution */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm text-right">
        <div className="flex items-center justify-between mb-4 border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="font-bold text-slate-800 dark:text-white uppercase text-xs sm:text-sm tracking-wide flex items-center gap-2">
            <i className="fa-solid fa-layer-group text-[#c5834e]"></i> توزيع الفواتير حسب الحالة
          </h3>
          <span className="text-xs text-slate-400 font-mono">إجمالي: {ordersCount} طلب</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {Object.keys(statusConfig).map((statusKey) => {
            const cfg = statusConfig[statusKey];
            const count = statusCounts[statusKey] || 0;
            return (
              <div key={statusKey} className={`${cfg.color} border rounded-xl p-4 text-center space-y-1`}>
                <i className={`fa-solid ${cfg.icon} text-lg block mb-1 opacity-80`}></i>
                <p className="text-xl font-bold font-mono">{count}</p>
                <p className="text-xs font-bold">{cfg.label}</p>
              </div>
            );
          })}
        </div>
      </div>

      {/* Payment methods distribution */}
      <div className="bg-white dark:bg-slate-900 p-5 rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm text-right">
        <div className="flex items-center justify-between mb-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <h3 className="font-bold text-slate-800 dark:text-white uppercase text-xs sm:text-sm tracking-wide flex items-center gap-2">
            <i className="fa-solid fa-chart-bar text-[#c5834e]"></i> توزيع المبيعات حسب طرق الدفع
          </h3>
          <span className="text-xs text-slate-400 font-medium">النسب المئوية المحققة</span>
        </div>
        <div className="space-y-3.5 pt-1">
          {Object.keys(methodCounts).length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center italic">لا توجد حركات بيع مؤكدة حالياً</p>
          ) : (
            Object.keys(methodCounts).map((m) => {
              const amt = methodCounts[m];
              const pct = totalNetSales > 0 ? ((amt / totalNetSales) * 100).toFixed(0) : "0";

              return (
                <div key={m} className="space-y-1.5">
                  <div className="flex justify-between text-xs font-medium">
                    <span className="text-slate-700 dark:text-slate-300 font-bold">{m}</span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-xs">
                      {amt.toFixed(2)} د.ل ({pct}%)
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 dark:bg-slate-800 h-2.5 rounded-full overflow-hidden border border-slate-200 dark:border-slate-700">
                    <div
                      className="bg-[#c5834e] h-full rounded-full transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Financial Performance Summary Banner */}
      <div className="bg-slate-900 text-white p-5 rounded-xl border border-slate-800 shadow-sm relative overflow-hidden text-right">
        <div className="flex items-center justify-between border-b border-slate-800 pb-3">
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-[#e0a36e] flex items-center gap-2">
              <i className="fa-solid fa-calculator"></i> ملخص الأداء المالي والمخزني الصافي
            </h4>
            <p className="text-xs text-slate-400 mt-0.5">
              مؤشرات الأداء الفعلية بعد استبعاد المرتجعات ورسوم التوصيل والسلع التالفة
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div>
            <span className="text-xs text-slate-400 font-medium block">متوسط قيمة الفاتورة</span>
            <span className="text-lg font-bold tracking-wide text-white font-mono mt-0.5 block">
              {avgOrder.toFixed(2)} د.ل
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-400 font-medium block">معدل الإرجاع</span>
            <span className="text-lg font-bold tracking-wide text-red-400 font-mono mt-0.5 block">
              {returnRate.toFixed(1)}%
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-400 font-medium block">إجمالي المعاملات</span>
            <span className="text-lg font-bold tracking-wide text-emerald-400 font-mono mt-0.5 block">
              {ordersCount} فاتورة
            </span>
          </div>
          <div>
            <span className="text-xs text-slate-400 font-medium block">قيمة المرتجعات</span>
            <span className="text-lg font-bold tracking-wide text-amber-400 font-mono mt-0.5 block">
              {totalReturnedAmount.toFixed(2)} د.ل
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
