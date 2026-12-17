import React, { useEffect, useState } from "react";
import { Expense, ExpenseCategory } from "../types";
import { soundFx } from "../services/soundEffects";
import { getLocalDateYMD } from "../services/financialHelper";
import { motion } from "motion/react";

const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  "تشغيل",
  "نقل وتوصيل",
  "فواتير وخدمات",
  "صيانة ومستلزمات",
  "أخرى",
];

interface ExpenseModalProps {
  existingExpense?: Expense | null;
  isClosedDay?: boolean;
  isOwner?: boolean;
  onSave: (data: {
    amount: number;
    category: ExpenseCategory | string;
    note: string;
    date: string;
    overrideReason?: string;
  }) => Promise<void> | void;
  onClose: () => void;
}

export const ExpenseModal: React.FC<ExpenseModalProps> = ({
  existingExpense,
  isClosedDay = false,
  isOwner = false,
  onSave,
  onClose,
}) => {
  const isEdit = Boolean(existingExpense);
  const [amount, setAmount] = useState<string>(
    existingExpense ? String(existingExpense.amount) : ""
  );
  const [category, setCategory] = useState<ExpenseCategory | string>(
    existingExpense?.category || "تشغيل"
  );
  const [note, setNote] = useState<string>(existingExpense?.note || "");
  const [date, setDate] = useState<string>(
    existingExpense?.date || getLocalDateYMD()
  );
  const [overrideReason, setOverrideReason] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [isSaving, setIsSaving] = useState<boolean>(false);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSaving) {
        soundFx.playClick();
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isSaving, onClose]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const numAmount = Number(amount);
    if (!Number.isFinite(numAmount) || numAmount <= 0) {
      soundFx.playWarning();
      setErrorMsg("يرجى إدخال قيمة مصروف صحيحة أكبر من صفر");
      return;
    }

    if (isEdit && isClosedDay && !isOwner) {
      soundFx.playWarning();
      setErrorMsg("اليوم مغلق، تعديل المصروفات بعد إغلاق اليوم مقتصر على المالك فقط");
      return;
    }

    setErrorMsg("");
    setIsSaving(true);
    try {
      await onSave({
        amount: numAmount,
        category,
        note: note.trim(),
        date: date || getLocalDateYMD(),
        ...(overrideReason.trim() ? { overrideReason: overrideReason.trim() } : {}),
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSaving) {
          soundFx.playClick();
          onClose();
        }
      }}
      className="fixed inset-0 z-[80] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4"
      dir="rtl"
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="bg-white dark:bg-[#14181f] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[92vh] flex flex-col overflow-hidden text-right"
      >
        {/* Sticky Header */}
        <div className="shrink-0 px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181d26] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-400 flex items-center justify-center text-base shrink-0">
              <i className={`fa-solid ${isEdit ? "fa-pen-to-square" : "fa-money-bill-wave"}`}></i>
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-slate-900 dark:text-white truncate">
                {isEdit ? "تعديل مصروف مسجل" : "إضافة مصروف يومي جديد"}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isEdit
                  ? "يتم تحديث المصروف في نفس السجل مع حفظ سجل التعديل تلقائياً"
                  : "سيتم ربط المصروف بتاريخ تسجيله واحتسابه مباشرة في التقارير المالية"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                if (isSaving) return;
                soundFx.playClick();
                onClose();
              }}
              className="px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            >
              <i className="fa-solid fa-arrow-right"></i>
              <span>رجوع</span>
            </button>
            <button
              type="button"
              aria-label="إغلاق"
              title="إغلاق النافذة"
              onClick={() => {
                if (isSaving) return;
                soundFx.playClick();
                onClose();
              }}
              className="w-8 h-8 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-rose-500 hover:text-white dark:hover:bg-rose-600 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              <i className="fa-solid fa-xmark text-sm"></i>
            </button>
          </div>
        </div>

        {/* Form with scrollable body and sticky footer */}
        <form onSubmit={handleSubmit} className="flex-1 flex flex-col min-h-0">
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
              <i className="fa-solid fa-triangle-exclamation"></i>
              <span>{errorMsg}</span>
            </div>
          )}

          {isEdit && existingExpense && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 text-xs space-y-1">
              <div className="font-bold text-amber-900 dark:text-amber-200">
                القيمة المسجلة حالياً: <span className="font-mono">{existingExpense.amount.toFixed(2)} د.ل</span> ({existingExpense.category})
              </div>
              {existingExpense.note && (
                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                  الوصف الحالي: {existingExpense.note}
                </div>
              )}
            </div>
          )}

          {/* Amount & Date */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                قيمة المصروف (د.ل) <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                autoFocus
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="مثال: 50.00"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1318] text-slate-900 dark:text-white font-mono font-bold text-base focus:outline-none focus:ring-2 focus:ring-[#c5834e]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                تاريخ المصروف
              </label>
              <input
                type="date"
                value={date}
                disabled={isEdit}
                onChange={(e) => setDate(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#0f1318] text-slate-900 dark:text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-[#c5834e] disabled:opacity-70"
              />
            </div>
          </div>

          {/* Simple Category Picker */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              تصنيف المصروف
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {EXPENSE_CATEGORIES.map((cat) => {
                const active = category === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      setCategory(cat);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer whitespace-nowrap ${
                      active
                        ? "bg-[#c5834e] text-white border-[#c5834e] shadow-sm"
                        : "bg-slate-50 dark:bg-[#1a1f28] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-[#c5834e]/50"
                    }`}
                  >
                    {cat}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Note / Reason */}
          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
              ملاحظة / تفاصيل الصرف (تظهر في التقارير والجرد)
            </label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثال: تم صرف القيمة في نقل بضاعة / فواتير كهرباء / مستلزمات المتجر..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0f1318] text-slate-900 dark:text-white text-xs leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#c5834e]"
            />
          </div>

          {/* Optional/Recorded Override Reason when editing on a closed day */}
          {isEdit && isClosedDay && isOwner && (
            <div>
              <label className="block text-xs font-bold text-amber-700 dark:text-amber-400 mb-1.5">
                سبب التعديل بعد إغلاق اليوم (يُحفظ في سجل التدقيق)
              </label>
              <input
                type="text"
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="مثال: تصحيح خطأ إدخال المبلغ أو توضيح سبب الصرف..."
                className="w-full px-3.5 py-2 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/40 dark:bg-[#0f1318] text-slate-900 dark:text-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
              />
            </div>
          )}

          {/* Existing Edit History (audit log) */}
          {isEdit && existingExpense && existingExpense.editHistory && existingExpense.editHistory.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#0f1318] border border-slate-200 dark:border-slate-800 space-y-2">
              <div className="text-[11px] font-black text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <i className="fa-solid fa-clock-rotate-left text-[#c5834e]"></i>
                <span>سجل التعديلات السابقة ({existingExpense.editHistory.length})</span>
              </div>
              <div className="space-y-1.5 max-h-28 overflow-y-auto">
                {existingExpense.editHistory.map((h, idx) => (
                  <div
                    key={idx}
                    className="text-[11px] p-2 rounded-lg bg-white dark:bg-[#161b23] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300"
                  >
                    <span className="font-bold text-slate-900 dark:text-white">{h.editedByName}</span>
                    {" • "}
                    <span className="font-mono text-[10px] text-slate-400">{h.editedAt}</span>
                    <div>
                      تعديل القيمة من{" "}
                      <span className="font-mono line-through text-rose-500">{h.previousAmount}</span>{" "}
                      إلى{" "}
                      <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                        {h.newAmount} د.ل
                      </span>
                      {h.previousNote !== h.newNote && (
                        <span className="block text-[10px] text-slate-500">
                          الملاحظة: {h.newNote || "بدون ملاحظة"}
                        </span>
                      )}
                      {h.overrideReason && (
                        <span className="block text-[10px] text-amber-600 dark:text-amber-400">
                          السبب: {h.overrideReason}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          </div>

          {/* Sticky Footer Actions */}
          <div className="shrink-0 px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#181d26] flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (isSaving) return;
                soundFx.playClick();
                onClose();
              }}
              className="px-4 py-2.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
            >
              إلغاء وإغلاق
            </button>
            <button
              type="submit"
              disabled={isSaving}
              className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#c5834e] to-[#a6632f] hover:from-[#b5733e] hover:to-[#96531f] text-white text-xs font-black flex items-center gap-2 shadow-md shadow-[#c5834e]/25 cursor-pointer disabled:opacity-60 transition-all whitespace-nowrap"
            >
              <i className={`fa-solid ${isSaving ? "fa-spinner fa-spin" : "fa-floppy-disk"}`}></i>
              <span>{isSaving ? "جاري الحفظ..." : isEdit ? "حفظ التعديل" : "حفظ المصروف"}</span>
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
};
