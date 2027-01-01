import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  DailyClosing,
  Expense,
  ExpenseCategory,
  Order,
  UserSession,
} from "../types";
import {
  buildUserClosingId,
  calculateFinancialSummary,
  escapeHtml,
  extractDateYMD,
  getLocalDateYMD,
  getUserDayClosingRecord,
  isExpenseForUser,
  isOrderForUserClosing,
} from "../services/financialHelper";
import { generateTransactionId } from "../services/syncQueueService";
import { printService } from "../services/printHelper";
import { soundFx } from "../services/soundEffects";

interface LogoutModalProps {
  isOpen: boolean;
  orders: Order[];
  expenses: Expense[];
  dailyClosings: DailyClosing[];
  shopName: string;
  currentUser?: UserSession | null;
  onNormalLogout: () => void;
  onAddExpenseDuringClose: (data: {
    amount: number;
    category: ExpenseCategory | string;
    note: string;
    date: string;
    recordedDuringClose: boolean;
  }) => Promise<Expense | null | void> | Expense | null | void;
  onCompleteDayClose: (
    closing: DailyClosing
  ) => Promise<{ synced: boolean; queued: boolean; offline?: boolean; message?: string }> | void;
  onClose: () => void;
}

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "تشغيل",
  "نقل وتوصيل",
  "فواتير وخدمات",
  "صيانة ومستلزمات",
  "أخرى",
];

function buildDailyClosingHtml(
  closing: DailyClosing,
  shopName: string,
  hideProfitMetrics = false
): string {
  const expensesRows =
    closing.expensesSnapshot.length === 0
      ? `<tr><td colspan="4" style="text-align:center;color:#64748b;padding:12px;">لا توجد مصروفات مسجلة لهذا اليوم</td></tr>`
      : closing.expensesSnapshot
          .map(
            (e, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${escapeHtml(e.category)}</td>
        <td>${escapeHtml(e.note || "—")}</td>
        <td style="font-weight:700;color:#b91c1c;">${Number(e.amount || 0).toFixed(2)} د.ل</td>
      </tr>`
          )
          .join("");

  return `
    <div style="font-family:'Tajawal',sans-serif;direction:rtl;color:#0f172a;padding:18px;max-width:850px;margin:0 auto;">
      <div style="display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #c5834e;padding-bottom:12px;margin-bottom:16px;">
        <div>
          <h2 style="margin:0;font-size:20px;color:#0f172a;">تقرير الإغلاق اليومي</h2>
          <p style="margin:4px 0 0;font-size:12px;color:#475569;">المتجر: ${escapeHtml(shopName || "RTG-SYSTEM")}</p>
        </div>
        <div style="text-align:left;font-size:11px;color:#475569;">
          <div>تاريخ اليوم المالي: <strong>${escapeHtml(closing.date)}</strong></div>
          <div>بواسطة: <strong>${escapeHtml(closing.closedByName)}</strong> (${closing.closedByRole === "admin" ? "المالك" : "موظف"})</div>
          <div>وقت الإغلاق: <strong>${escapeHtml(closing.closedAt)}</strong></div>
        </div>
      </div>

      <div style="display:grid;grid-template-columns:repeat(${hideProfitMetrics ? 2 : 3},1fr);gap:10px;margin-bottom:16px;">
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#64748b;">إجمالي المبيعات</div>
          <div style="font-size:16px;font-weight:800;">${closing.grossSales.toFixed(2)} د.ل</div>
        </div>
        <div style="background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#15803d;">صافي المبيعات</div>
          <div style="font-size:16px;font-weight:800;color:#166534;">${closing.netSales.toFixed(2)} د.ل</div>
        </div>
        ${
          !hideProfitMetrics
            ? `<div style="background:#ecfeff;border:1px solid #a5f3fc;border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#0e7490;">صافي ربح المبيعات</div>
          <div style="font-size:16px;font-weight:800;color:#155e75;">${closing.salesNetProfit.toFixed(2)} د.ل</div>
        </div>`
            : ""
        }
        <div style="background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#9a3412;">الفواتير / المرتجعات</div>
          <div style="font-size:14px;font-weight:800;">${closing.invoicesCount} فاتورة (${closing.returnsCount} مرتجع بقيمة ${closing.returnsTotal.toFixed(2)})</div>
        </div>
        <div style="background:#fef2f2;border:1px solid #fecaca;border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#b91c1c;">إجمالي المصروفات اليومية</div>
          <div style="font-size:16px;font-weight:800;color:#991b1b;">-${closing.totalExpenses.toFixed(2)} د.ل</div>
        </div>
        ${
          !hideProfitMetrics
            ? `<div style="background:${closing.netFinancialResult >= 0 ? "#ecfdf5" : "#fef2f2"};border:1px solid ${closing.netFinancialResult >= 0 ? "#6ee7b7" : "#fca5a5"};border-radius:10px;padding:10px;text-align:center;">
          <div style="font-size:11px;color:#334155;">صافي النتائج بعد المصروفات</div>
          <div style="font-size:17px;font-weight:900;color:${closing.netFinancialResult >= 0 ? "#065f46" : "#991b1b"};">${closing.netFinancialResult.toFixed(2)} د.ل</div>
        </div>`
            : ""
        }
      </div>

      <h3 style="font-size:14px;margin:14px 0 8px;color:#1e293b;">تفاصيل مصروفات اليوم:</h3>
      <table style="width:100%;border-collapse:collapse;font-size:12px;">
        <thead>
          <tr style="background:#f1f5f9;">
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">#</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">التصنيف</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">الملاحظة / فيمَ تم الصرف</th>
            <th style="padding:8px;border:1px solid #cbd5e1;text-align:right;">القيمة</th>
          </tr>
        </thead>
        <tbody>
          ${expensesRows}
        </tbody>
      </table>
      <p style="margin-top:14px;font-size:10px;color:#64748b;text-align:center;">
        تم إنشاء التقرير عبر منظومة RTG-SYSTEM • حالة الحساب: مغلق
      </p>
    </div>
  `;
}

export const LogoutModal: React.FC<LogoutModalProps> = ({
  isOpen,
  orders,
  expenses,
  dailyClosings,
  shopName,
  currentUser,
  onNormalLogout,
  onAddExpenseDuringClose,
  onCompleteDayClose,
  onClose,
}) => {
  const [mode, setMode] = useState<"choice" | "close_step1" | "close_step2" | "close_step3" | "close_step4" | "closed_done">("choice");

  // Quick-add expense state inside Step 2
  const [quickAmount, setQuickAmount] = useState("");
  const [quickCategory, setQuickCategory] = useState<ExpenseCategory>("تشغيل");
  const [quickNote, setQuickNote] = useState("");
  const [quickError, setQuickError] = useState("");
  const [isAddingQuickExpense, setIsAddingQuickExpense] = useState(false);

  // Step 4 single-flight lock
  const [isFinalizing, setIsFinalizing] = useState(false);
  const finalizingRef = useRef(false);
  const [closeError, setCloseError] = useState("");
  const [savedClosing, setSavedClosing] = useState<DailyClosing | null>(null);

  const todayYMD = getLocalDateYMD();
  const actorName = currentUser?.userTitle || currentUser?.username || "المستخدم";
  const actorAccount = currentUser?.username || "store";
  const actorRole: "admin" | "employee" = currentUser?.role || "admin";
  const isEmployee = actorRole === "employee";

  const existingClosedRecord = useMemo(() => {
    const rec = getUserDayClosingRecord(dailyClosings, todayYMD, currentUser);
    return rec && rec.status === "مغلق" ? rec : undefined;
  }, [dailyClosings, todayYMD, currentUser]);

  const todayOrders = useMemo(() => {
    return orders.filter(
      (o) => extractDateYMD(o.date) === todayYMD && isOrderForUserClosing(o, currentUser)
    );
  }, [orders, todayYMD, currentUser]);

  const todayExpenses = useMemo(() => {
    return expenses.filter(
      (e) => e.date === todayYMD && isExpenseForUser(e, currentUser)
    );
  }, [expenses, todayYMD, currentUser]);

  const summary = useMemo(() => {
    return calculateFinancialSummary(todayOrders, todayExpenses);
  }, [todayOrders, todayExpenses]);

  const resetAndClose = () => {
    setMode("choice");
    setQuickAmount("");
    setQuickCategory("تشغيل");
    setQuickNote("");
    setQuickError("");
    setCloseError("");
    setSavedClosing(null);
    onClose();
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !finalizingRef.current) {
        resetAndClose();
      }
    };
    window.addEventListener("keydown", handleEsc);
    return () => window.removeEventListener("keydown", handleEsc);
  }, [isOpen]);

  if (!isOpen) return null;

  const handleAddQuickExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickError("");
    const val = parseFloat(quickAmount);
    if (!Number.isFinite(val) || val <= 0) {
      setQuickError("يرجى إدخال قيمة مصروف صحيحة أكبر من صفر");
      return;
    }

    setIsAddingQuickExpense(true);
    try {
      await onAddExpenseDuringClose({
        amount: val,
        category: quickCategory,
        note: quickNote.trim(),
        date: todayYMD,
        recordedDuringClose: true,
      });
      setQuickAmount("");
      setQuickNote("");
      soundFx.playClick();
    } finally {
      setIsAddingQuickExpense(false);
    }
  };

  const buildDraftClosing = (): DailyClosing => {
    return {
      id: buildUserClosingId(todayYMD, currentUser),
      transactionId: generateTransactionId("CLS"),
      date: todayYMD,
      closedAt: new Date().toLocaleString("ar-LY", { hour12: false }),
      closedByName: actorName,
      closedByAccount: actorAccount,
      closedByRole: actorRole,
      status: "مغلق",
      grossSales: summary.grossSales,
      netSales: summary.netSales,
      salesNetProfit: isEmployee ? 0 : summary.salesNetProfit,
      invoicesCount: summary.invoicesCount,
      returnsCount: summary.returnsCount,
      returnsTotal: summary.returnsTotal,
      totalExpenses: summary.totalExpenses,
      netFinancialResult: isEmployee ? 0 : summary.netFinancialResult,
      expensesSnapshot: todayExpenses.map((e) => ({
        id: e.id,
        amount: Number(e.amount || 0),
        category: e.category,
        note: e.note || "",
        recordedByName: e.recordedByName,
      })),
      overrideLogs: [],
    };
  };

  const handlePrintPreviewReport = () => {
    soundFx.playClick();
    const draft = savedClosing || existingClosedRecord || buildDraftClosing();
    printService.showDocument({
      title: `تقرير الإغلاق اليومي (${actorName}) — ${todayYMD}`,
      html: buildDailyClosingHtml(draft, shopName, isEmployee),
    });
  };

  const handleFinalizeCloseDay = async () => {
    if (finalizingRef.current) return;
    finalizingRef.current = true;
    setIsFinalizing(true);
    setCloseError("");
    try {
      const closingRecord = buildDraftClosing();
      const result = await onCompleteDayClose(closingRecord);
      if (result && typeof result === "object" && "synced" in result && !result.synced) {
        setCloseError(
          result.message ||
            "تعذر تأكيد حفظ الإغلاق اليومي في Google Sheets. يرجى التحقق من الإنترنت أو تحديث نشر محرك المتجر ثم إعادة المحاولة."
        );
        return;
      }
      setSavedClosing(closingRecord);
      setMode("closed_done");
    } catch (err: any) {
      setCloseError(err?.message || "حدث خطأ غير متوقع أثناء إرسال بيانات الإغلاق للسحابة.");
    } finally {
      finalizingRef.current = false;
      setIsFinalizing(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isFinalizing) {
          resetAndClose();
        }
      }}
      className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-50 flex items-center justify-center p-3 sm:p-4 animate-fadeInUp"
      dir="rtl"
    >
      <div className="bg-white dark:bg-[#121418] rounded-3xl border border-slate-200 dark:border-[#2c323f] p-5 sm:p-6 w-full max-w-xl shadow-2xl max-h-[92vh] overflow-y-auto">
        {/* Choice Screen: Normal Logout vs Close Day */}
        {mode === "choice" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-[#c5834e]/15 text-[#c5834e] border border-[#c5834e]/30 flex items-center justify-center text-lg">
                  <i className="fa-solid fa-door-open"></i>
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    خيارات الخروج والإغلاق
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    اختر بين الخروج المؤقت مع بقاء اليوم مفتوحاً، أو إغلاق اليوم المالي بالكامل
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetAndClose}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center cursor-pointer"
                title="إغلاق"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            {existingClosedRecord && (
              <div className="p-3 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 flex items-center justify-between gap-2 text-xs">
                <div className="text-amber-800 dark:text-amber-300 font-bold">
                  <i className="fa-solid fa-lock ml-1.5"></i>
                  اليوم ({todayYMD}) مغلق مسبقاً بواسطة {existingClosedRecord.closedByName}
                </div>
                <button
                  type="button"
                  onClick={handlePrintPreviewReport}
                  className="px-2.5 py-1.5 rounded-xl bg-amber-600 text-white font-bold text-[11px] cursor-pointer shrink-0"
                >
                  عرض التقرير
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  onNormalLogout();
                }}
                className="p-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 hover:border-[#c5834e] text-right transition-all cursor-pointer group space-y-2"
              >
                <div className="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-500 flex items-center justify-center text-base">
                  <i className="fa-solid fa-right-from-bracket"></i>
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  تسجيل خروج عادي
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                  الخروج من الجلسة الحالية دون إغلاق اليوم أو إصدار تقرير، مع بقاء العمل مستمراً عند الرجوع.
                </p>
              </button>

              <button
                type="button"
                disabled={Boolean(existingClosedRecord)}
                onClick={() => {
                  soundFx.playClick();
                  setMode("close_step1");
                }}
                className={`p-4 rounded-2xl border text-right transition-all space-y-2 ${
                  existingClosedRecord
                    ? "border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/40 opacity-50 cursor-not-allowed"
                    : "border-amber-300 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10 hover:bg-amber-100/70 dark:hover:bg-amber-500/20 cursor-pointer"
                }`}
              >
                <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center text-base">
                  <i className="fa-solid fa-calendar-check"></i>
                </div>
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  إغلاق اليوم
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  مراجعة مصروفات اليوم، عرض التقرير الشامل، وحفظ إغلاق اليوم المالي بشكل رسمي.
                </p>
              </button>
            </div>

            <button
              type="button"
              onClick={resetAndClose}
              className="w-full py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer hover:bg-slate-200 dark:hover:bg-slate-700"
            >
              رجوع إلى المنظومة
            </button>
          </div>
        )}

        {/* Stepper Header for 4-Step Close Flow */}
        {(mode === "close_step1" ||
          mode === "close_step2" ||
          mode === "close_step3" ||
          mode === "close_step4") && (
          <div className="mb-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-black text-[#c5834e]">
                إغلاق اليوم المالي ({todayYMD})
              </span>
              <button
                type="button"
                onClick={resetAndClose}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white font-bold cursor-pointer"
              >
                إلغاء والعودة ✕
              </button>
            </div>
            <div className="grid grid-cols-4 gap-1.5 text-[10px] font-bold">
              {[
                { key: "close_step1", label: "1. التأكيد" },
                { key: "close_step2", label: "2. المصروفات" },
                { key: "close_step3", label: "3. التقرير" },
                { key: "close_step4", label: "4. الحفظ والقفل" },
              ].map((st, idx) => {
                const currentIdx = ["close_step1", "close_step2", "close_step3", "close_step4"].indexOf(mode);
                const isDone = idx < currentIdx;
                const isActive = idx === currentIdx;
                return (
                  <div
                    key={st.key}
                    className={`py-1.5 px-2 rounded-xl text-center border ${
                      isActive
                        ? "bg-[#c5834e] text-white border-[#c5834e]"
                        : isDone
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                        : "bg-slate-100 dark:bg-slate-900 text-slate-400 border-slate-200 dark:border-slate-800"
                    }`}
                  >
                    {st.label}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Step 1: Confirmation */}
        {mode === "close_step1" && (
          <div className="space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-500/15 text-amber-500 border border-amber-500/30 flex items-center justify-center text-2xl">
              <i className="fa-solid fa-lock"></i>
            </div>
            <div>
              <h4 className="text-base font-black text-slate-900 dark:text-white">
                هل أنت متأكد من إغلاق اليوم؟
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                عند إتمام إغلاق اليوم لحسابك ({actorName}) بتاريخ {todayYMD} سيتم حفظ تقريرك اليومي وإقفال عملياتك لهذا اليوم، بشكل مستقل تماماً عن باقي حسابات المتجر.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setMode("close_step2");
                }}
                className="py-3 rounded-xl bg-[#c5834e] hover:bg-[#b5733e] text-white text-xs font-black cursor-pointer"
              >
                تأكيد إغلاق اليوم
              </button>
              <button
                type="button"
                onClick={resetAndClose}
                className="py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                إلغاء والعودة إلى المنظومة
              </button>
            </div>
          </div>
        )}

        {/* Step 2: Review Today's Expenses & Quick Add */}
        {mode === "close_step2" && (
          <div className="space-y-4">
            <div>
              <h4 className="text-sm font-black text-slate-900 dark:text-white">
                الخطوة 2: مراجعة مصروفات اليوم ({todayExpenses.length})
              </h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                المصروفات المسجلة مسبقاً اليوم تظهر هنا لتجنب تكرار خصمها. يمكنك إضافة أي مصروف لم يُسجل بعد أو التخطي مباشرة للتقرير.
              </p>
            </div>

            {/* Already Recorded Today Expenses */}
            <div className="bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 space-y-2 max-h-44 overflow-y-auto">
              <div className="flex items-center justify-between text-xs font-bold border-b border-slate-200 dark:border-slate-800 pb-2">
                <span className="text-slate-600 dark:text-slate-300">المصروفات المسجلة اليوم:</span>
                <span className="font-mono text-red-600 dark:text-red-400">
                  {summary.totalExpenses.toFixed(2)} د.ل
                </span>
              </div>
              {todayExpenses.length === 0 ? (
                <p className="text-[11px] text-slate-400 text-center py-2">
                  لا توجد مصروفات مسجلة اليوم حتى الآن.
                </p>
              ) : (
                todayExpenses.map((exp) => (
                  <div
                    key={exp.id}
                    className="flex items-center justify-between gap-2 text-xs bg-white dark:bg-slate-950 p-2 rounded-xl border border-slate-200/80 dark:border-slate-800"
                  >
                    <div className="min-w-0">
                      <span className="font-bold text-slate-800 dark:text-slate-200">
                        {exp.category}
                      </span>
                      {exp.note && (
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 block truncate">
                          تم صرفها في: {exp.note}
                        </span>
                      )}
                    </div>
                    <span className="font-mono font-black text-red-600 dark:text-red-400 shrink-0">
                      {Number(exp.amount || 0).toFixed(2)} د.ل
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Optional Add Missing Expense Form */}
            <form
              onSubmit={handleAddQuickExpense}
              className="p-3.5 rounded-2xl border border-dashed border-[#c5834e]/40 bg-[#c5834e]/5 space-y-2.5"
            >
              <div className="text-xs font-black text-[#c5834e]">
                + إضافة مصروف إضافي قبل الإغلاق (اختياري)
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={quickAmount}
                  onChange={(e) => setQuickAmount(e.target.value)}
                  placeholder="القيمة (د.ل)..."
                  className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#c5834e] font-mono"
                />
                <select
                  value={quickCategory}
                  onChange={(e) => setQuickCategory(e.target.value as ExpenseCategory)}
                  className="px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#c5834e]"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={quickNote}
                  onChange={(e) => setQuickNote(e.target.value)}
                  placeholder="ملاحظة: تم صرفها في كذا كذا..."
                  className="flex-1 px-3 py-2 text-xs rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#c5834e]"
                />
                <button
                  type="submit"
                  disabled={isAddingQuickExpense}
                  className="px-4 py-2 rounded-xl bg-[#c5834e] hover:bg-[#b5733e] disabled:opacity-50 text-white text-xs font-bold cursor-pointer shrink-0"
                >
                  {isAddingQuickExpense ? "جاري الحفظ..." : "إضافة"}
                </button>
              </div>
              {quickError && (
                <p className="text-[11px] text-red-500 font-bold">{quickError}</p>
              )}
            </form>

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => setMode("close_step1")}
                className="py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                السابق
              </button>
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setMode("close_step3");
                }}
                className="py-2.5 rounded-xl bg-[#c5834e] hover:bg-[#b5733e] text-white text-xs font-black cursor-pointer"
              >
                التالي / عرض التقرير
              </button>
            </div>
          </div>
        )}

        {/* Step 3: Comprehensive Daily Closing Report */}
        {mode === "close_step3" && (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  الخطوة 3: التقرير الشامل لإغلاق اليوم
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  التاريخ: {todayYMD} • بواسطة: {actorName}
                </p>
              </div>
              <button
                type="button"
                onClick={handlePrintPreviewReport}
                className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <i className="fa-solid fa-print text-[#c5834e]"></i>
                <span>طباعة / PDF</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center">
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block">إجمالي المبيعات</span>
                <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                  {summary.grossSales.toFixed(2)} د.ل
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20">
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 block">صافي المبيعات</span>
                <span className="text-sm font-black font-mono text-emerald-700 dark:text-emerald-300">
                  {summary.netSales.toFixed(2)} د.ل
                </span>
              </div>
              {!isEmployee && (
                <div className="p-2.5 rounded-xl bg-cyan-50 dark:bg-cyan-500/10 border border-cyan-200 dark:border-cyan-500/20">
                  <span className="text-[10px] text-cyan-700 dark:text-cyan-400 block">ربح المبيعات</span>
                  <span className="text-sm font-black font-mono text-cyan-700 dark:text-cyan-300">
                    {summary.salesNetProfit.toFixed(2)} د.ل
                  </span>
                </div>
              )}
              <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <span className="text-[10px] text-slate-500 block">عدد الفواتير</span>
                <span className="text-sm font-black font-mono text-slate-900 dark:text-white">
                  {summary.invoicesCount}
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20">
                <span className="text-[10px] text-amber-700 dark:text-amber-400 block">المرتجعات</span>
                <span className="text-xs font-black font-mono text-amber-700 dark:text-amber-300">
                  {summary.returnsCount} ({summary.returnsTotal.toFixed(2)})
                </span>
              </div>
              <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20">
                <span className="text-[10px] text-red-700 dark:text-red-400 block">المصروفات اليومية</span>
                <span className="text-sm font-black font-mono text-red-600 dark:text-red-400">
                  -{summary.totalExpenses.toFixed(2)} د.ل
                </span>
              </div>
            </div>

            {!isEmployee && (
              <div className="p-3.5 rounded-2xl bg-gradient-to-l from-[#c5834e]/15 to-emerald-500/10 border border-[#c5834e]/30 flex items-center justify-between">
                <span className="text-xs font-black text-slate-800 dark:text-white">
                  صافي النتائج المالية بعد خصم المصروفات:
                </span>
                <span
                  className={`text-lg font-black font-mono ${
                    summary.netFinancialResult >= 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400"
                  }`}
                >
                  {summary.netFinancialResult.toFixed(2)} د.ل
                </span>
              </div>
            )}

            {todayExpenses.length > 0 && (
              <div className="bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 max-h-36 overflow-y-auto space-y-1.5">
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                  تفاصيل المصروفات المشمولة في الإغلاق:
                </div>
                {todayExpenses.map((e) => (
                  <div key={e.id} className="flex justify-between text-[11px] border-b border-slate-200/60 dark:border-slate-800/60 pb-1 last:border-0">
                    <span className="text-slate-700 dark:text-slate-300">
                      {e.category} {e.note ? `— ${e.note}` : ""}
                    </span>
                    <span className="font-mono font-bold text-red-500">
                      {Number(e.amount || 0).toFixed(2)} د.ل
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setMode("close_step2")}
                className="py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                رجوع للمصروفات
              </button>
              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setCloseError("");
                  setMode("close_step4");
                }}
                className="py-2.5 rounded-xl bg-[#c5834e] hover:bg-[#b5733e] text-white text-xs font-black cursor-pointer"
              >
                متابعة للحفظ والإغلاق
              </button>
            </div>
          </div>
        )}

        {/* Step 4: Save Report & Lock Day */}
        {mode === "close_step4" && (
          <div className="space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 flex items-center justify-center text-2xl">
              <i className="fa-solid fa-file-shield"></i>
            </div>
            <div>
              <h4 className="text-base font-black text-slate-900 dark:text-white">
                الخطوة 4: حفظ التقرير وإغلاق اليوم نهائياً
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                سيتم حفظ تقرير الإغلاق اليومي ({todayYMD}) لحساب{" "}
                <strong className="text-slate-700 dark:text-slate-200">{actorName}</strong>{" "}
                {isEmployee ? (
                  <>
                    بصافي مبيعات{" "}
                    <strong className="font-mono text-[#c5834e]">
                      {summary.netSales.toFixed(2)} د.ل
                    </strong>{" "}
                    ومصروفات{" "}
                    <strong className="font-mono text-red-500">
                      {summary.totalExpenses.toFixed(2)} د.ل
                    </strong>
                  </>
                ) : (
                  <>
                    وصافي النتائج (
                    <strong className="font-mono text-[#c5834e]">
                      {summary.netFinancialResult.toFixed(2)} د.ل
                    </strong>
                    )
                  </>
                )}{" "}
                في Google Sheets وإغلاق اليوم لهذا الحساب.
              </p>
            </div>

            {closeError && (
              <div className="p-3 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-300 dark:border-rose-500/30 text-right text-xs text-rose-700 dark:text-rose-300 space-y-1">
                <div className="font-black flex items-center gap-1.5">
                  <i className="fa-solid fa-triangle-exclamation text-rose-500"></i>
                  <span>فشل تأكيد الحفظ في Google Sheets</span>
                </div>
                <p className="text-[11px] leading-relaxed">{closeError}</p>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setMode("close_step3")}
                disabled={isFinalizing}
                className="py-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                مراجعة التقرير
              </button>
              <button
                type="button"
                onClick={handleFinalizeCloseDay}
                disabled={isFinalizing}
                className="py-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-black cursor-pointer flex items-center justify-center gap-1.5"
              >
                {isFinalizing ? (
                  <>
                    <i className="fa-solid fa-spinner fa-spin"></i>
                    <span>جاري التحقق والحفظ...</span>
                  </>
                ) : closeError ? (
                  <>
                    <i className="fa-solid fa-rotate-right"></i>
                    <span>إعادة محاولة الحفظ</span>
                  </>
                ) : (
                  <>
                    <i className="fa-solid fa-check-double"></i>
                    <span>حفظ وإغلاق اليوم نهائياً</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* Closed Done Confirmation */}
        {mode === "closed_done" && (
          <div className="space-y-4 text-center">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/20 text-emerald-500 flex items-center justify-center text-2xl">
              <i className="fa-solid fa-circle-check"></i>
            </div>
            <div>
              <h4 className="text-base font-black text-slate-900 dark:text-white">
                تم إغلاق اليوم ({todayYMD}) بنجاح
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                تم حفظ التقرير المالي وترحيله للوحة التقارير. يمكنك طباعة نسخة الآن أو تسجيل الخروج.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <button
                type="button"
                onClick={handlePrintPreviewReport}
                className="py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-white text-xs font-bold cursor-pointer"
              >
                <i className="fa-solid fa-print ml-1 text-[#c5834e]"></i>
                طباعة / PDF
              </button>
              <button
                type="button"
                onClick={resetAndClose}
                className="py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                البقاء في المنظومة
              </button>
              <button
                type="button"
                onClick={onNormalLogout}
                className="py-2.5 rounded-xl bg-[#c5834e] hover:bg-[#b5733e] text-white text-xs font-black cursor-pointer"
              >
                خروج لشاشة البداية
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
