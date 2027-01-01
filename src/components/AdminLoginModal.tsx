import React, { useEffect, useState } from "react";
import { cloudVerifyMasterAdmin } from "../services/cloudService";

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  masterScriptUrl?: string;
  onUpdateMasterScriptUrl: (url: string) => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const AdminLoginModal: React.FC<AdminLoginModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  masterScriptUrl,
  onUpdateMasterScriptUrl,
  showToast,
}) => {
  const [password, setPassword] = useState("");
  const [scriptUrlDraft, setScriptUrlDraft] = useState(masterScriptUrl || "");
  const [showPasswordText, setShowPasswordText] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  useEffect(() => {
    setScriptUrlDraft(masterScriptUrl || "");
  }, [masterScriptUrl]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const entered = password.trim();
    const url = (masterScriptUrl || scriptUrlDraft).trim();
    if (!url) {
      setErrorMessage("أدخل رابط الخادم المركزي أولاً");
      return;
    }
    if (!entered) return;

    setIsVerifying(true);
    setErrorMessage("");
    const result = await cloudVerifyMasterAdmin(url, entered);
    setIsVerifying(false);
    if (result.matched) {
      if (!masterScriptUrl && url) onUpdateMasterScriptUrl(url);
      setPassword("");
      onSuccess();
      showToast("✓ تم التحقق من دخول الإدارة مركزياً", "success");
      return;
    }

    setErrorMessage(result.message || "كلمة المرور غير صحيحة أو لم يتم تهيئة الخادم");
    showToast(result.message || "تعذر التحقق من دخول الإدارة", "error");
  };

  return (
    <div
      className="fixed inset-0 bg-[#121418]/90 backdrop-blur-md z-[65] flex items-center justify-center p-4 animate-fadeInUp"
      dir="rtl"
    >
      <div className="bg-[#121418] rounded-3xl p-6 w-full max-w-sm shadow-2xl border border-[#2c323f] text-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-[#c5834e]/20 border border-[#c5834e]/40 text-[#c5834e] flex items-center justify-center mx-auto text-xl shadow-inner">
          <i className="fa-solid fa-lock"></i>
        </div>

        <div>
          <h2 className="text-base font-black text-white">لوحة تحكم الإدارة</h2>
          <p className="text-xs text-slate-400 mt-1">يتم التحقق من كلمة المرور داخل الخادم المركزي</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {!masterScriptUrl?.trim() && (
            <div className="space-y-2 text-right">
              <p className="text-[10px] leading-relaxed text-slate-400">
                هذا رابط تطبيق Apps Script المركزي المنشور، وينتهي غالباً بـ <span dir="ltr">/exec</span>. هو الذي يتحقق من كلمة المرور ويربط قاعدة المشتركين؛ رابط الموقع وملف Google Sheets لا يعملان هنا.
              </p>
              <input
                type="url"
                value={scriptUrlDraft}
                onChange={(e) => setScriptUrlDraft(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full px-3 py-2.5 bg-[#181c22] border border-[#2c323f] rounded-xl text-center text-[11px] text-white placeholder-slate-500 outline-none focus:border-[#c5834e] transition-colors"
                dir="ltr"
                required
              />
            </div>
          )}
          <div className="relative">
            <input
              type={showPasswordText ? "text" : "password"}
              autoFocus
              required
              disabled={isVerifying}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (errorMessage) setErrorMessage("");
              }}
              placeholder="كلمة مرور المشرف..."
              className="w-full px-10 py-2.5 bg-[#181c22] border border-[#2c323f] rounded-xl text-center text-xs text-white placeholder-slate-500 outline-none focus:border-[#c5834e] transition-colors font-mono"
            />
            <button
              type="button"
              onClick={() => setShowPasswordText(!showPasswordText)}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs cursor-pointer p-1"
              title={showPasswordText ? "إخفاء" : "إظهار"}
            >
              <i className={`fa-solid ${showPasswordText ? "fa-eye-slash" : "fa-eye"}`}></i>
            </button>
          </div>

          {isVerifying && (
            <div className="text-[11px] text-[#c5834e] bg-[#c5834e]/10 border border-[#c5834e]/20 p-2 rounded-lg flex items-center justify-center gap-2 animate-pulse">
              <i className="fa-solid fa-arrows-rotate animate-spin"></i>
              <span>جاري التحقق من الخادم المركزي...</span>
            </div>
          )}

          {errorMessage && (
            <p className="text-xs text-rose-400 font-bold bg-rose-950/40 border border-rose-800/60 p-2 rounded-lg">
              <i className="fa-solid fa-triangle-exclamation ml-1"></i>
              {errorMessage}
            </p>
          )}

          <div className="grid grid-cols-2 gap-2 pt-1">
            <button
              type="submit"
              disabled={isVerifying}
              className="bg-[#c5834e] hover:bg-[#a6632f] disabled:opacity-50 text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95"
            >
              {isVerifying ? <i className="fa-solid fa-circle-notch animate-spin"></i> : <i className="fa-solid fa-arrow-right-to-bracket"></i>}
              <span>دخول</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPassword("");
                setErrorMessage("");
                onClose();
              }}
              className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl text-xs border border-slate-700 cursor-pointer"
            >
              إلغاء
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
