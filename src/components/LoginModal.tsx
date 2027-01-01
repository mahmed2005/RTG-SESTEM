import React, { useState } from "react";
import { RtgLogo } from "./RtgLogo";
import { StoreSubscriber, UserSession, StoreUser, StorePermission } from "../types";
import {
  normalizeScriptUrl,
  fetchCloudData,
} from "../services/cloudService";
import { DEFAULT_MASTER_SCRIPT_URL } from "../data/initialStores";

interface LoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (
    licenseKey: string,
    scriptUrl: string,
    shopName: string,
    email: string,
    subscriber?: StoreSubscriber,
    userSession?: UserSession
  ) => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  subscribers?: StoreSubscriber[];
  masterScriptUrl?: string;
  onSubscribersRefreshed?: (subs: StoreSubscriber[]) => void;
}

export const LoginModal: React.FC<LoginModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  showToast,
  subscribers = [],
  masterScriptUrl = "",
  onSubscribersRefreshed,
}) => {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  if (!isOpen) return null;

  const effectiveMasterUrl = (masterScriptUrl && masterScriptUrl.trim()) || DEFAULT_MASTER_SCRIPT_URL;

  const handleLogin = async () => {
    const cleanId = identifier.trim();
    const cleanPass = password.trim();

    if (!cleanId) {
      showToast("يرجى إدخال كود المتجر أو اسم المستخدم", "error");
      setErrorMessage("يرجى كتابة كود المتجر أو اسم المستخدم للمتابعة");
      return;
    }

    if (!cleanPass) {
      showToast("يرجى إدخال كلمة المرور", "error");
      setErrorMessage("يرجى كتابة كلمة المرور للمتابعة");
      return;
    }

    setLoading(true);
    setErrorMessage("");

    // Credentials are checked only by the central server.
    if (!effectiveMasterUrl) {
      setLoading(false);
      setErrorMessage("رابط الخادم المركزي غير مضبوط. افتح لوحة الإدارة وأضف رابط Web App.");
      return;
    }
    try {
        const response = await fetchCloudData<{
          valid?: boolean;
          role?: "admin" | "employee";
          isOwner?: boolean;
          userTitle?: string;
          permissions?: StorePermission[] | string;
          user?: StoreUser;
          storeFound?: boolean;
          cloudUrl?: string;
          scriptUrl?: string;
          storeName?: string;
          shopName?: string;
          storeCode?: string;
          username?: string;
          startDate?: string;
          endDate?: string;
          plan?: string;
          deliveryEnabled?: boolean;
          message?: string;
          sessionToken?: string;
          sessionExpiresAt?: string;
        }>(effectiveMasterUrl, "checkLicense", { key: cleanId, username: cleanId, password: cleanPass });

        if (response && response.valid) {
          setLoading(false);
          const rawUrl = response.cloudUrl || response.scriptUrl || "";
          const targetUrl = rawUrl ? normalizeScriptUrl(rawUrl).url : effectiveMasterUrl;
          const storeName = response.storeName || response.shopName || `متجر ${cleanId}`;
          const storeCode = response.storeCode || cleanId;
          const username = response.username || cleanId;
          const isDeliveryEnabled = response.deliveryEnabled !== false;
          try {
            localStorage.setItem("rtg_delivery_enabled", isDeliveryEnabled ? "true" : "false");
          } catch {}

          const remoteSub: StoreSubscriber = {
            id: "REMOTE-" + Date.now(),
            storeCode,
            storeName,
            username,
            password: "",
            phone: "",
            cloudUrl: targetUrl,
            startDate: response.startDate || "",
            endDate: response.endDate || "",
            plan: response.plan || "شهري",
            status: "نشط",
            deliveryEnabled: isDeliveryEnabled,
          };

          // Employee login verified by Master Cloud Server
          if (response.role === "employee") {
            let rawPerms = response.permissions || (response.user && response.user.permissions);
            let perms: StorePermission[] = ["pos"];
            if (Array.isArray(rawPerms)) {
              perms = rawPerms as StorePermission[];
            } else if (typeof rawPerms === "string") {
              try { perms = JSON.parse(rawPerms); } catch { perms = ["pos"]; }
            }

            const employeeSession: UserSession = {
              role: "employee",
              userTitle: response.userTitle || (response.user && response.user.userTitle) || "موظف مبيعات",
              username: response.userTitle || (response.user && response.user.userTitle) || cleanId,
              permissions: perms.length > 0 ? perms : ["pos"],
              sessionToken: response.sessionToken,
              sessionExpiresAt: response.sessionExpiresAt,
              loginAt: new Date().toISOString(),
            };

            onSuccess(
              storeCode,
              targetUrl,
              storeName,
              username,
              remoteSub,
              employeeSession
            );
            showToast(`✓ مرحباً بك يا ${employeeSession.userTitle} في متجر ${storeName}`, "success");
            return;
          }

          // Admin / Owner login
          const adminSession: UserSession = {
            role: "admin",
            userTitle: "المالك / المدير العام",
            username,
            permissions: ["pos", "orders", "inventory", "dashboard", "debts"],
            sessionToken: response.sessionToken,
            sessionExpiresAt: response.sessionExpiresAt,
            loginAt: new Date().toISOString(),
          };

          onSuccess(
            storeCode,
            targetUrl,
            storeName,
            username,
            remoteSub,
            adminSession
          );
          showToast(`مرحباً بك! تم التحقق من اشتراك ${storeName} بنجاح ✓`, "success");
          return;
        }

        if (response && response.message) {
          setLoading(false);
          setErrorMessage(response.message);
          showToast(response.message, "error");
          return;
        }
    } catch {
      setLoading(false);
      setErrorMessage("تعذر الاتصال بالخادم السحابي");
      showToast("تعذر الاتصال بالخادم السحابي", "error");
      return;
    }

    setLoading(false);
    setErrorMessage(
      "بيانات الدخول غير مسجلة في قاعدة بيانات المشتركين. يرجى التأكد من اسم المستخدم وكلمة المرور."
    );
    showToast("الحساب غير مسجل في المنظومة", "error");
  };

  return (
    <div className="fixed inset-0 bg-[#121418]/90 backdrop-blur-md z-[56] flex items-center justify-center p-4 animate-fadeInUp" dir="rtl">
      <div className="bg-[#121418] rounded-3xl p-6 w-full max-w-md shadow-2xl border border-[#2c323f] text-center space-y-4">
        <RtgLogo size="large" />
        <div>
          <h2 className="text-xl font-black text-white tracking-wide">RTG-SYSTEM</h2>
          <p className="text-xs text-[#c5834e] mt-1 font-bold">بوابة تسجيل الدخول للمنظومة الذكية</p>
        </div>

        {/* Store Code or Username */}
        <div className="space-y-1 text-right">
          <label className="text-xs font-bold text-slate-300">
            اسم المستخدم أو كود المتجر
          </label>
          <div className="relative">
            <i className="fa-solid fa-user text-slate-500 absolute right-3.5 top-3.5 text-sm"></i>
            <input
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="أدخل اسم المستخدم أو كود المتجر"
              className="w-full pr-10 pl-4 py-3 bg-[#181c22] border border-[#2c323f] rounded-xl text-right font-medium text-white focus:border-[#c5834e] outline-none text-xs transition-all"
            />
          </div>
        </div>

        {/* Password */}
        <div className="space-y-1 text-right">
          <label className="text-xs font-bold text-slate-300">
            كلمة المرور
          </label>
          <div className="relative">
            <i className="fa-solid fa-lock text-slate-500 absolute right-3.5 top-3.5 text-sm"></i>
            <input
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleLogin()}
              placeholder="أدخل كلمة المرور"
              className="w-full pr-10 pl-10 py-3 bg-[#181c22] border border-[#2c323f] rounded-xl text-right font-medium text-white focus:border-[#c5834e] outline-none text-xs transition-all"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute left-3 top-3 text-slate-500 hover:text-slate-300 text-xs cursor-pointer"
            >
              <i className={`fa-solid ${showPassword ? "fa-eye-slash" : "fa-eye"}`}></i>
            </button>
          </div>
        </div>

        <button
          onClick={handleLogin}
          disabled={loading}
          className="w-full btn-brand-bronze font-bold py-3.5 rounded-xl transition-all text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shadow-lg shadow-[#c5834e]/20"
        >
          {loading ? (
            <>
              <i className="fa-solid fa-spinner fa-spin"></i> جاري التحقق من الحساب...
            </>
          ) : (
            <>
              <i className="fa-solid fa-arrow-right-to-bracket"></i> تسجيل الدخول للمتجر
            </>
          )}
        </button>

        {errorMessage && (
          <p className="text-xs text-rose-400 font-bold bg-rose-950/40 border border-rose-800/60 p-2.5 rounded-xl text-right leading-relaxed">
            <i className="fa-solid fa-triangle-exclamation ml-1"></i> {errorMessage}
          </p>
        )}

        <div className="border-t border-[#2c323f] pt-3 space-y-1.5">
          <p className="text-[10px] text-slate-400">الشهر الأول تجريبي ومجاني لجميع المشتركين الجدد ⚡</p>
          <a
            href="https://wa.me/218934590635"
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-400 hover:text-emerald-300 transition-colors"
          >
            <i className="fa-brands fa-whatsapp text-base"></i> تواصل مع الإدارة للتفعيل والتسجيل: 0934590635
          </a>
        </div>

        <button
          onClick={onClose}
          className="text-[11px] text-slate-400 hover:text-slate-200 transition-colors pt-1 cursor-pointer block mx-auto"
        >
          <i className="fa-solid fa-arrow-right ml-1"></i> رجوع للصفحة الرئيسية
        </button>
      </div>
    </div>
  );
};
