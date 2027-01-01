import React, { useState, useMemo, useEffect } from "react";
import { StoreSubscriber, SubscriptionPlan } from "../types";
import { RtgLogo } from "./RtgLogo";
import { MASTER_SERVER_V5_SCRIPT_CODE } from "../data/appsScriptTemplates";
import {
  cloudGetSubscribers,
  cloudGetMasterConfig,
  cloudGetDarbSettings,
  cloudSaveMasterSettings,
  cloudSaveDarbSettings,
  cloudResetStorePassword,
  cloudTerminateStoreSession,
  cloudSaveSubscriptionPlans,
  cloudTestMasterConnection,
  cloudVerifyMasterAdmin,
  normalizeScriptUrl,
  DarbSettingsStatus,
} from "../services/cloudService";
import {
  DEFAULT_SUBSCRIPTION_PLANS,
  DEFAULT_MASTER_SCRIPT_URL,
  loadSubscriptionPlans,
  saveSubscriptionPlans,
  getSystemCode,
  setSystemCode,
  getSocialLinks,
  saveSocialLinks,
  SocialLinks,
  DEFAULT_SOCIAL_LINKS,
} from "../data/initialStores";
import {
  cloudSaveSocialLinks,
  cloudSetStoreDeliveryEnabled,
  cloudGetSocialLinks,
} from "../services/cloudService";

interface AdminDashboardProps {
  subscribers: StoreSubscriber[];
  onAddSubscriber: (sub: StoreSubscriber) => Promise<{ success: boolean; message?: string; sheetId?: string }>;
  onUpdateSubscriber: (id: string, sub: StoreSubscriber) => void;
  onDeleteSubscriber: (id: string, storeCode?: string, username?: string) => void;
  onSyncSubscribers?: (subs: StoreSubscriber[]) => void;
  onLoginAsStore: (sub: StoreSubscriber) => void | Promise<void>;
  onClose: () => void;
  adminPassword: string;
  onChangeAdminPassword: (newPass: string) => void;
  masterScriptUrl: string;
  onSaveMasterScriptUrl: (url: string) => void;
  subscriptionPlans?: SubscriptionPlan[];
  onSaveSubscriptionPlans?: (plans: SubscriptionPlan[]) => void;
  systemCode?: string;
  onChangeSystemCode?: (code: string) => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  subscribers,
  onAddSubscriber,
  onUpdateSubscriber,
  onDeleteSubscriber,
  onSyncSubscribers,
  onLoginAsStore,
  onClose,
  adminPassword,
  onChangeAdminPassword,
  masterScriptUrl,
  onSaveMasterScriptUrl,
  subscriptionPlans,
  onSaveSubscriptionPlans,
  systemCode,
  onChangeSystemCode,
  showToast,
}) => {
  // Navigation tabs inside Admin Panel: Stores, Plans, Social Links, Settings, Cloud Scripts
  const [activeAdminTab, setActiveAdminTab] = useState<"stores" | "plans" | "social" | "settings" | "cloud">("stores");

  // Social Media Links state
  const [socialLinks, setSocialLinks] = useState<SocialLinks>(() => getSocialLinks());
  const [isSavingSocial, setIsSavingSocial] = useState(false);
  const [isLoadingSocial, setIsLoadingSocial] = useState(false);

  // Search and filter
  const [searchTerm, setSearchTerm] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  // Modals state
  const [isAddOpen, setIsAddOpen] = useState(false);
  const [editingStore, setEditingStore] = useState<StoreSubscriber | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [resetPasswordStore, setResetPasswordStore] = useState<StoreSubscriber | null>(null);
  const [resetPasswordInput, setResetPasswordInput] = useState("");
  const [resetPasswordSaved, setResetPasswordSaved] = useState(false);
  const [isResettingStorePassword, setIsResettingStorePassword] = useState(false);
  const [busyStoreAction, setBusyStoreAction] = useState<string | null>(null);
  const [isAddingStore, setIsAddingStore] = useState(false);

  // Add Form State
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreCode, setNewStoreCode] = useState("");
  const [newUsername, setNewUsername] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [newPhone, setNewPhone] = useState("");
  const [newPlan, setNewPlan] = useState<"تجريبي" | "شهري" | "سنوي" | "دائم VIP">("شهري");
  const [newStartDate, setNewStartDate] = useState(new Date().toISOString().split("T")[0]);
  const [newEndDate, setNewEndDate] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().split("T")[0];
  });
  const [newNotes, setNewNotes] = useState("");

  // Master Script URL input state
  const [masterUrlInput, setMasterUrlInput] = useState(
    () => masterScriptUrl || DEFAULT_MASTER_SCRIPT_URL
  );
  const [testingMaster, setTestingMaster] = useState(false);
  const [masterStatus, setMasterStatus] = useState<string | null>(null);

  // Admin Password Edit state
  const [currPassInput, setCurrPassInput] = useState("");
  const [newPassInput, setNewPassInput] = useState("");
  const [confirmPassInput, setConfirmPassInput] = useState("");

  // Subscription plans state
  const [plans, setPlans] = useState<SubscriptionPlan[]>(() => {
    if (subscriptionPlans && subscriptionPlans.length > 0) return subscriptionPlans;
    return loadSubscriptionPlans();
  });
  const [isPlanModalOpen, setIsPlanModalOpen] = useState(false);
  const [editingPlan, setEditingPlan] = useState<SubscriptionPlan | null>(null);
  const [planToDelete, setPlanToDelete] = useState<SubscriptionPlan | null>(null);
  const [planNameInput, setPlanNameInput] = useState("");
  const [planMonthsInput, setPlanMonthsInput] = useState<number>(1);
  const [planPriceInput, setPlanPriceInput] = useState<number>(45);
  const [planOriginalPriceInput, setPlanOriginalPriceInput] = useState<string>("");
  const [planBadgeInput, setPlanBadgeInput] = useState("");
  const [planFeaturesInput, setPlanFeaturesInput] = useState("");
  const [isSavingPlansCloud, setIsSavingPlansCloud] = useState(false);

  // System License Code State
  const [sysCodeInput, setSysCodeInput] = useState(() => systemCode || getSystemCode());
  const [isSavingSettings, setIsSavingSettings] = useState(false);
  const [darbStoreCodeInput, setDarbStoreCodeInput] = useState("");
  const [darbEnabledInput, setDarbEnabledInput] = useState(true);
  const [darbApiKeyInput, setDarbApiKeyInput] = useState("");
  const [darbAccountIdInput, setDarbAccountIdInput] = useState("");
  const [darbWebhookSecretInput, setDarbWebhookSecretInput] = useState("");
  const [darbSettings, setDarbSettings] = useState<DarbSettingsStatus | null>(null);
  const [isLoadingDarbSettings, setIsLoadingDarbSettings] = useState(false);
  const [isSavingDarbSettings, setIsSavingDarbSettings] = useState(false);
  const darbWebhookEndpoint = useMemo(() => {
    const url = normalizeScriptUrl(masterUrlInput.trim() || masterScriptUrl.trim()).url;
    if (!url) return "";
    return `${url}${url.includes("?") ? "&" : "?"}action=darbWebhook`;
  }, [masterUrlInput, masterScriptUrl]);

  // Sync plans if prop updates
  useEffect(() => {
    if (subscriptionPlans && subscriptionPlans.length > 0) {
      setPlans(subscriptionPlans);
    }
  }, [subscriptionPlans]);

  // Sync systemCode if prop updates
  useEffect(() => {
    if (systemCode) {
      setSysCodeInput(systemCode);
    }
  }, [systemCode]);

  // Auto-fetch social media links from Google Sheet in the background when Admin Panel opens
  useEffect(() => {
    const url = masterScriptUrl.trim();
    if (!url) return;
    let cancelled = false;
    cloudGetSocialLinks(url)
      .then((fetched) => {
        if (!cancelled && fetched) {
          setSocialLinks(fetched);
          saveSocialLinks(fetched);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [masterScriptUrl]);

  useEffect(() => {
    if (activeAdminTab !== "settings") return;
    const url = masterScriptUrl.trim();
    if (!url) {
      setDarbSettings(null);
      return;
    }
    setIsLoadingDarbSettings(true);
    cloudGetDarbSettings(url)
      .then((settings) => {
        setDarbSettings(settings);
        if (settings?.accountId) setDarbAccountIdInput(settings.accountId);
      })
      .catch(() => setDarbSettings(null))
      .finally(() => setIsLoadingDarbSettings(false));
  }, [activeAdminTab, masterScriptUrl]);

  // Code Viewer state in Cloud Tab
  const [activeScriptView, setActiveScriptView] = useState<"master" | "store">("master");

  // Helper to calculate days remaining
  const calculateDaysRemaining = (endDateStr: string): number => {
    if (!endDateStr) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const end = new Date(endDateStr);
    end.setHours(23, 59, 59, 999);
    const diff = end.getTime() - today.getTime();
    return Math.ceil(diff / (1000 * 60 * 60 * 24));
  };

  // Filtered Subscribers
  const filteredSubscribers = useMemo(() => {
    return subscribers.filter((sub) => {
      const days = calculateDaysRemaining(sub.endDate);
      const isExpiringSoon = days >= 0 && days <= 7;
      const isExpired = days < 0;

      // Filter by status dropdown
      if (statusFilter === "active" && (sub.status !== "نشط" || isExpired)) return false;
      if (statusFilter === "expiring" && (!isExpiringSoon || sub.status !== "نشط")) return false;
      if (statusFilter === "expired" && (!isExpired && sub.status !== "منتهي الصلاحية")) return false;
      if (statusFilter === "suspended" && sub.status !== "معلق") return false;

      // Search match
      if (!searchTerm.trim()) return true;
      const q = searchTerm.toLowerCase();
      return (
        sub.storeName.toLowerCase().includes(q) ||
        sub.storeCode.toLowerCase().includes(q) ||
        sub.username.toLowerCase().includes(q) ||
        sub.phone.includes(q)
      );
    });
  }, [subscribers, searchTerm, statusFilter]);

  // Key stats
  const stats = useMemo(() => {
    let activeCount = 0;
    let expiringCount = 0;
    let expiredCount = 0;

    subscribers.forEach((s) => {
      const days = calculateDaysRemaining(s.endDate);
      if (days < 0 || s.status === "منتهي الصلاحية") {
        expiredCount++;
      } else if (days <= 7 && s.status === "نشط") {
        expiringCount++;
        activeCount++;
      } else if (s.status === "نشط") {
        activeCount++;
      }
    });

    return {
      total: subscribers.length,
      active: activeCount,
      expiring: expiringCount,
      expired: expiredCount,
    };
  }, [subscribers]);

  // Generate random store credentials
  const generateRandomCode = () => {
    const randomNum = Math.floor(1000 + Math.random() * 9000);
    return `RTG-${randomNum}`;
  };

  const generateRandomPassword = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
    const randomValues = new Uint32Array(12);
    crypto.getRandomValues(randomValues);
    let res = "";
    for (let i = 0; i < randomValues.length; i++) {
      res += chars.charAt(randomValues[i] % chars.length);
    }
    return res;
  };

  // Open Add Modal with fresh defaults
  const handleOpenAdd = () => {
    const generatedCode = generateRandomCode();
    setNewStoreName("");
    setNewStoreCode(generatedCode);
    setNewUsername(`store_${generatedCode.toLowerCase().replace("-", "")}`);
    setNewPassword(generateRandomPassword());
    setNewPhone("");
    setNewPlan("شهري");
    const today = new Date().toISOString().split("T")[0];
    setNewStartDate(today);

    const nextMonth = new Date();
    nextMonth.setMonth(nextMonth.getMonth() + 1);
    setNewEndDate(nextMonth.toISOString().split("T")[0]);

    setNewNotes("");
    setIsAddOpen(true);
  };

  // Handle plan change to auto-calculate end date
  const handlePlanChange = (plan: "تجريبي" | "شهري" | "سنوي" | "دائم VIP") => {
    setNewPlan(plan);
    const d = new Date(newStartDate || new Date());
    if (plan === "تجريبي") {
      d.setDate(d.getDate() + 30);
    } else if (plan === "شهري") {
      d.setMonth(d.getMonth() + 1);
    } else if (plan === "سنوي") {
      d.setFullYear(d.getFullYear() + 1);
    } else if (plan === "دائم VIP") {
      d.setFullYear(d.getFullYear() + 10);
    }
    setNewEndDate(d.toISOString().split("T")[0]);
  };

  // Submit Add Form
  const handleSubmitAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim()) {
      showToast("يرجى إدخال اسم المتجر", "error");
      return;
    }
    if (!newStoreCode.trim()) {
      showToast("يرجى إدخال كود المتجر / مفتاح الترخيص", "error");
      return;
    }
    if (newPassword.trim().length < 5) {
      showToast("كلمة مرور المالك يجب أن تكون 5 خانات على الأقل", "error");
      return;
    }

    const cleanCode = newStoreCode.trim().toUpperCase();
    if (subscribers.some((s) => s.storeCode.toUpperCase() === cleanCode)) {
      showToast(`كود المتجر (${cleanCode}) مسجل مسبقاً!`, "error");
      return;
    }

    const newSub: StoreSubscriber = {
      id: `STORE-${Date.now().toString().slice(-5)}`,
      storeCode: cleanCode,
      username: newUsername.trim() || `store_${cleanCode.toLowerCase()}`,
      password: newPassword.trim(),
      storeName: newStoreName.trim(),
      phone: newPhone.trim(),
      cloudUrl: "",
      startDate: newStartDate,
      endDate: newEndDate,
      plan: newPlan,
      status: "نشط",
      notes: newNotes.trim(),
      createdAt: new Date().toISOString().split("T")[0],
    };

    setIsAddingStore(true);
    try {
      const result = await onAddSubscriber(newSub);
      if (!result.success) {
        showToast(result.message || "تعذر إنشاء متجر جديد من الخادم المركزي", "error", 7000);
        return;
      }
      handleCopyCredentials(newSub);
      setIsAddOpen(false);
      setNewPassword("");
      setNewStoreName("");
      setNewStoreCode("");
      setNewUsername("");
      setNewPhone("");
      setNewNotes("");
      showToast("✓ تم إنشاء ملف المتجر الخاص وربطه بالخادم المركزي", "success");
    } catch (error) {
      console.error("Central store creation failed:", error);
      showToast("تعذر الاتصال بالخادم المركزي لإنشاء ملف المتجر", "error");
    } finally {
      setIsAddingStore(false);
    }
  };

  const handleResetStorePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPasswordStore) return;
    const password = resetPasswordInput.trim();
    if (password.length < 5) {
      showToast("كلمة مرور المتجر يجب أن تكون 5 خانات على الأقل", "error");
      return;
    }
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("رابط الخادم المركزي غير مضبوط", "error");
      return;
    }
    setIsResettingStorePassword(true);
    try {
      const result = await cloudResetStorePassword(url, resetPasswordStore.storeCode, password);
      if (!result.success) {
        showToast(result.message || "تعذر إعادة تعيين كلمة المرور", "error");
        return;
      }
      setResetPasswordSaved(true);
      showToast("تم تغيير كلمة المرور وإنهاء الجلسة القديمة. أرسل كلمة المرور الجديدة للمتجر.", "success", 7000);
    } finally {
      setIsResettingStorePassword(false);
    }
  };

  const handleTerminateStoreSession = async (sub: StoreSubscriber) => {
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("رابط الخادم المركزي غير مضبوط", "error");
      return;
    }
    setBusyStoreAction(`${sub.storeCode}:session`);
    try {
      const result = await cloudTerminateStoreSession(url, sub.storeCode);
      if (!result.success) {
        showToast(result.message || "تعذر إنهاء جلسة المتجر", "error");
        return;
      }
      showToast(`تم إنهاء الجلسة الحالية لمتجر "${sub.storeName}"`, "success");
    } finally {
      setBusyStoreAction(null);
    }
  };

  const handleSupportLogin = async (sub: StoreSubscriber) => {
    setBusyStoreAction(`${sub.storeCode}:support`);
    try {
      await onLoginAsStore(sub);
    } finally {
      setBusyStoreAction(null);
    }
  };

  // Edit Store Submit
  const handleSubmitEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStore) return;

    const updatedSub: StoreSubscriber = {
      ...editingStore,
      storeCode: editingStore.storeCode.trim().toUpperCase(),
      cloudUrl: "",
    };

    onUpdateSubscriber(editingStore.id, updatedSub);
    setEditingStore(null);
    showToast(`✓ تم تحديث بيانات "${editingStore.storeName}" بنجاح`, "success");
  };

  // Quick Renewal (+1 month or +1 year)
  const handleQuickRenew = (sub: StoreSubscriber, monthsToAdd: number) => {
    const currentEnd = new Date(sub.endDate);
    const baseDate = isNaN(currentEnd.getTime()) || currentEnd < new Date() ? new Date() : currentEnd;
    baseDate.setMonth(baseDate.getMonth() + monthsToAdd);
    const newEndStr = baseDate.toISOString().split("T")[0];

    const updated: StoreSubscriber = {
      ...sub,
      endDate: newEndStr,
      status: "نشط",
    };

    onUpdateSubscriber(sub.id, updated);
    showToast(`✓ تم تمديد اشتراك "${sub.storeName}" حتى ${newEndStr}`, "success");
  };

  // Toggle Suspend / Activate
  const handleToggleStatus = (sub: StoreSubscriber) => {
    const nextStatus = sub.status === "نشط" ? "معلق" : "نشط";
    onUpdateSubscriber(sub.id, { ...sub, status: nextStatus });
    showToast(`تم تغيير حالة متجر "${sub.storeName}" إلى: (${nextStatus})`, "info");
  };

  // Toggle Delivery Add-on per store (Darb Assabil) — persists to Master Google Sheet
  const handleToggleDelivery = async (sub: StoreSubscriber) => {
    const nextEnabled = sub.deliveryEnabled === false ? true : false;
    onUpdateSubscriber(sub.id, { ...sub, deliveryEnabled: nextEnabled });
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (url) {
      const ok = await cloudSetStoreDeliveryEnabled(url, sub.storeCode, nextEnabled);
      if (ok) {
        showToast(
          nextEnabled
            ? `✓ تم تفعيل ميزة شركة التوصيل وحفظها في جوجل شيت لمتجر "${sub.storeName}"`
            : `✓ تم إيقاف ميزة شركة التوصيل وحفظها في جوجل شيت لمتجر "${sub.storeName}"`,
          "success"
        );
        return;
      }
      showToast("تم التحديث محلياً فقط — أعد نشر V5.6-FINAL.gs لحفظ الحالة في جوجل شيت", "error");
      return;
    }
    showToast(
      nextEnabled
        ? `✓ تم تفعيل ميزة شركة التوصيل لمتجر "${sub.storeName}"`
        : `تم إيقاف ميزة شركة التوصيل لمتجر "${sub.storeName}"`,
      "info"
    );
  };

  const handleCopyCredentials = (sub: StoreSubscriber) => {
    const text =
      `بيانات تفعيل منظومة RTG-SYSTEM\n` +
      `المتجر: ${sub.storeName}\n` +
      `كود الترخيص: ${sub.storeCode}\n` +
      `اسم المستخدم: ${sub.username}\n` +
      `كلمة المرور: ${sub.password}\n` +
      `انتهاء الاشتراك: ${sub.endDate} (${sub.plan})\n` +
      `رابط الدخول: ${window.location.origin}`;
    navigator.clipboard.writeText(text).then(
      () => showToast("تم نسخ بيانات الدخول الجديدة؛ أرسلها لصاحب المتجر", "success"),
      () => showToast("تعذر النسخ التلقائي؛ انسخ كلمة المرور من النافذة", "info")
    );
  };

  // Cloud Sync state
  const [isSyncingCloud, setIsSyncingCloud] = useState(false);

  // Sync Subscribers from Master Google Sheet
  const handleSyncSubscribersFromCloud = async () => {
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("يرجى إدخال وحفظ رابط الخادم المركزي أولاً من تبويب (الربط السحابي والأكواد)", "info");
      return;
    }

    setIsSyncingCloud(true);
    showToast("جاري جلب المشتركين من جدول جوجل شيت الرئيسي...", "info");

    try {
      const liveStores = await cloudGetSubscribers(url);
      if (liveStores && Array.isArray(liveStores)) {
        if (onSyncSubscribers) {
          onSyncSubscribers(liveStores);
        }
        showToast(`✓ تم استلام وتحديث (${liveStores.length}) مشترك من جوجل شيت بنجاح!`, "success", 4000);
      } else {
        showToast("تعذر استلام البيانات، تأكد من صحة الرابط ونشره كـ Web App مع صلاحية Anyone", "error", 5000);
      }
    } catch (e) {
      console.error("Cloud subscribers sync error:", e);
      showToast("حدث خطأ أثناء الاتصال بالخادم المركزي", "error");
    } finally {
      setIsSyncingCloud(false);
    }
  };

  // Test Master Script Connection & Load Config
  const handleTestMasterScript = async () => {
    const url = masterUrlInput.trim();
    if (!url) {
      showToast("يرجى إدخال رابط الخادم المركزي أولاً", "error");
      return;
    }

    setTestingMaster(true);
    setMasterStatus(null);
    showToast("جاري فحص الاتصال وقراءة بيانات المنظومة من جوجل شيت...", "info");

    try {
      const testRes = await cloudTestMasterConnection(url);
      if (testRes.success) {
        setMasterStatus("success");
        onSaveMasterScriptUrl(url);

        // Fetch Master Config (settings & plans)
        const config = await cloudGetMasterConfig(url);
        if (config) {
          if (config.plans && config.plans.length > 0) {
            setPlans(config.plans);
            if (onSaveSubscriptionPlans) onSaveSubscriptionPlans(config.plans);
          }
          if (config.settings) {
            if (config.settings.systemCode) {
              setSysCodeInput(config.settings.systemCode);
              if (onChangeSystemCode) onChangeSystemCode(config.settings.systemCode);
            }
          }
        }

        // Auto fetch subscribers if returned or fetch directly
        const liveStores = await cloudGetSubscribers(url);
        if (liveStores && liveStores.length > 0 && onSyncSubscribers) {
          onSyncSubscribers(liveStores);
        }

        // Push current settings to the sheet
        cloudSaveMasterSettings(url, {
          masterScriptUrl: url,
          adminPassword,
          systemCode: sysCodeInput.trim(),
        }).catch(console.error);

        showToast("✓ الاتصال نشط 100%! تم مزامنة المشتركين، الباقات، وإعدادات المنظومة مع جوجل شيت", "success");
      } else {
        setMasterStatus("failed");
        showToast(testRes.message || "تعذر الاتصال بالخادم المركزي، تأكد من صحة الرابط والصلاحيات (Anyone)", "error");
      }
    } catch (err: any) {
      setMasterStatus("failed");
      showToast("حدث خطأ أثناء فحص الاتصال بالخادم المركزي", "error");
    } finally {
      setTestingMaster(false);
    }
  };

  // Handle Save Master Script URL
  const handleSaveMasterUrl = () => {
    const url = masterUrlInput.trim();
    onSaveMasterScriptUrl(url);
    if (url) {
      cloudSaveMasterSettings(url, { masterScriptUrl: url }).catch(console.error);
    }
    showToast("✓ تم حفظ رابط الخادم المركزي بنجاح", "success");
  };

  // Handle Admin Password Change
  const handleChangePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassInput.trim() || newPassInput.length < 5) {
      showToast("كلمة المرور الجديدة يجب أن تكون 5 خانات على الأقل", "error");
      return;
    }
    if (newPassInput !== confirmPassInput) {
      showToast("كلمتا المرور غير متطابقتين", "error");
      return;
    }

    const updatedPass = newPassInput.trim();
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("أدخل رابط الخادم المركزي أولاً", "error");
      return;
    }
    const currentCheck = await cloudVerifyMasterAdmin(url, currPassInput.trim());
    if (!currentCheck.matched) {
      showToast(currentCheck.message || "كلمة المرور الحالية غير صحيحة", "error");
      return;
    }
    const saved = await cloudSaveMasterSettings(url, { adminPassword: updatedPass });
    if (!saved) {
      showToast("تعذر حفظ كلمة المرور الجديدة في الخادم المركزي", "error");
      return;
    }
    onChangeAdminPassword("");
    setCurrPassInput("");
    setNewPassInput("");
    setConfirmPassInput("");
    showToast("✓ تم تحديث كلمة مرور الأدمن بنجاح!", "success");
  };

  // Handle System License Code Change
  const handleSaveSystemCode = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = sysCodeInput.trim();
    if (!code) {
      showToast("يرجى إدخال كود المنظومة", "error");
      return;
    }
    setSystemCode(code);
    if (onChangeSystemCode) onChangeSystemCode(code);
    showToast("✓ تم حفظ كود المنظومة بنجاح", "success");

    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (url) {
      try {
        await cloudSaveMasterSettings(url, { systemCode: code });
        showToast("✓ تم مزامنة كود المنظومة في جوجل شيت", "info");
      } catch {}
    }
  };

  // Subscription Plans Management Handlers
  const handleOpenAddPlan = () => {
    setEditingPlan(null);
    setPlanNameInput("");
    setPlanMonthsInput(1);
    setPlanPriceInput(45);
    setPlanOriginalPriceInput("");
    setPlanBadgeInput("");
    setPlanFeaturesInput("كاشير بيع سريع ومباشر\nإدارة المخزون والتنبيه بالنواقص\nمزامنة سحابية لحظية 24/7\nطباعة إيصالات احترافية");
    setIsPlanModalOpen(true);
  };

  const handleOpenEditPlan = (p: SubscriptionPlan) => {
    setEditingPlan(p);
    setPlanNameInput(p.name);
    setPlanMonthsInput(p.months);
    setPlanPriceInput(p.price);
    setPlanOriginalPriceInput(p.originalPrice ? String(p.originalPrice) : "");
    setPlanBadgeInput(p.badge || "");
    setPlanFeaturesInput(p.features.join("\n"));
    setIsPlanModalOpen(true);
  };

  const handleSavePlanSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!planNameInput.trim()) {
      showToast("يرجى إدخال اسم باقة الاشتراك", "error");
      return;
    }

    const featuresList = planFeaturesInput
      .split("\n")
      .map((s) => s.trim())
      .filter(Boolean);

    const updatedPlan: SubscriptionPlan = {
      id: editingPlan ? editingPlan.id : "plan_" + Date.now(),
      name: planNameInput.trim(),
      months: Number(planMonthsInput) || 1,
      price: Number(planPriceInput) || 0,
      originalPrice: planOriginalPriceInput ? Number(planOriginalPriceInput) : undefined,
      badge: planBadgeInput.trim() || undefined,
      features: featuresList.length > 0 ? featuresList : ["كافة مميزات المنظومة"],
      isActive: true,
    };

    let newPlans: SubscriptionPlan[];
    if (editingPlan) {
      newPlans = plans.map((p) => (p.id === editingPlan.id ? updatedPlan : p));
      showToast("✓ تم تحديث بيانات الباقة بنجاح", "success");
    } else {
      newPlans = [...plans, updatedPlan];
      showToast("✓ تم إضافة باقة الاشتراك بنجاح", "success");
    }

    setPlans(newPlans);
    saveSubscriptionPlans(newPlans);
    if (onSaveSubscriptionPlans) {
      onSaveSubscriptionPlans(newPlans);
    }
    setIsPlanModalOpen(false);

    // Auto sync to cloud sheet
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (url) {
      setIsSavingPlansCloud(true);
      try {
        await cloudSaveSubscriptionPlans(url, newPlans);
        showToast("✓ تم حفظ ومزامنة الباقات في جوجل شيت تلقائياً", "success");
      } catch (err) {
        console.error("Error saving plans to cloud:", err);
      } finally {
        setIsSavingPlansCloud(false);
      }
    }
  };

  const handleDeletePlan = (plan: SubscriptionPlan) => {
    setPlanToDelete(plan);
  };

  const executeDeletePlan = async (plan: SubscriptionPlan) => {
    const id = plan.id;
    const newPlans = plans.filter((p) => p.id !== id);
    setPlans(newPlans);
    saveSubscriptionPlans(newPlans);
    if (onSaveSubscriptionPlans) {
      onSaveSubscriptionPlans(newPlans);
    }
    showToast(`✓ تم حذف باقة "${plan.name}" بنجاح`, "info");
    setPlanToDelete(null);

    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (url) {
      try {
        await cloudSaveSubscriptionPlans(url, newPlans);
      } catch {}
    }
  };

  const handleSyncPlansToCloud = async () => {
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("يرجى التأكد من إدخال رابط الخادم المركزي في تبويب الإعدادات", "error");
      return;
    }
    setIsSavingPlansCloud(true);
    showToast("جاري حفظ ومزامنة باقات الاشتراكات في جوجل شيت...", "info");
    try {
      const res = await cloudSaveSubscriptionPlans(url, plans);
      if (res) {
        showToast("✓ تم حفظ ومزامنة باقات الاشتراكات في جوجل شيت بنجاح!", "success");
      } else {
        showToast("تم إرسال التحديث، يرجى فحص ورقة (باقات وأسعار الاشتراكات)", "info");
      }
    } catch (err) {
      console.error("Error syncing plans:", err);
      showToast("حدث خطأ أثناء مزامنة الباقات في جوجل شيت", "error");
    } finally {
      setIsSavingPlansCloud(false);
    }
  };

  // Social Media Links Handlers
  const handleSaveSocialLinks = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setIsSavingSocial(true);
    saveSocialLinks(socialLinks);
    showToast("✓ تم حفظ روابط التواصل الاجتماعي محلياً بنجاح", "success");

    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (url) {
      try {
        const ok = await cloudSaveSocialLinks(url, socialLinks);
        if (ok) {
          showToast("✓ تم مزامنة وحفظ الروابط في جدول جوجل شيت الرئيسي بنجاح!", "success");
        } else {
          showToast("تم إرسال التحديث، يرجى فحص ورقة (التواصل_الاجتماعي) بجوجل شيت", "info");
        }
      } catch (err) {
        console.error("Error saving social links to cloud:", err);
        showToast("فشل الاتصال بجوجل شيت لحفظ روابط التواصل", "error");
      }
    }
    setIsSavingSocial(false);
  };

  const handleFetchSocialLinks = async () => {
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("يرجى إدخال رابط الخادم المركزي في تبويب الإعدادات أولاً", "error");
      return;
    }
    setIsLoadingSocial(true);
    showToast("جاري جلب روابط التواصل من جوجل شيت...", "info");
    try {
      const fetched = await cloudGetSocialLinks(url);
      if (fetched) {
        setSocialLinks(fetched);
        saveSocialLinks(fetched);
        showToast("✓ تم جلب روابط التواصل وتحديثها بنجاح!", "success");
      } else {
        showToast("لم يتم العثور على روابط مسبقة في ورقة (التواصل_الاجتماعي)", "info");
      }
    } catch {
      showToast("تعذر جلب الروابط من جوجل شيت", "error");
    } finally {
      setIsLoadingSocial(false);
    }
  };

  const handleResetSocialDefault = () => {
    setSocialLinks(DEFAULT_SOCIAL_LINKS);
    saveSocialLinks(DEFAULT_SOCIAL_LINKS);
    showToast("تمت استعادة الروابط الافتراضية", "info");
  };

  const handleRefreshDarbSettings = async () => {
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("احفظ رابط الخادم المركزي أولاً", "error");
      return;
    }
    setIsLoadingDarbSettings(true);
    try {
      const status = await cloudGetDarbSettings(url);
      setDarbSettings(status);
      if (status?.accountId) setDarbAccountIdInput(status.accountId);
      if (status) showToast("تم تحديث حالة إعدادات درب السبيل", "success");
      else showToast("لم يستجب الخادم. انشر نسخة الخادم المركزي المحدّثة أولاً.", "error", 7000);
    } finally {
      setIsLoadingDarbSettings(false);
    }
  };

  const handleSaveDarbSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = masterUrlInput.trim() || masterScriptUrl.trim();
    if (!url) {
      showToast("احفظ رابط الخادم المركزي أولاً", "error");
      return;
    }
    const targetStoreCode = darbStoreCodeInput.trim().toUpperCase();
    if (!targetStoreCode && !darbAccountIdInput.trim() && !darbApiKeyInput.trim() && !darbWebhookSecretInput.trim()) {
      showToast("أدخل معرّف الحساب أو مفتاح API أو سر Webhook لتحديث الإعدادات", "error");
      return;
    }
    setIsSavingDarbSettings(true);
    try {
      const result = await cloudSaveDarbSettings(url, {
        ...(targetStoreCode ? { storeCode: targetStoreCode, enabled: darbEnabledInput } : {}),
        apiKey: darbApiKeyInput.trim(),
        accountId: darbAccountIdInput.trim(),
        webhookSecret: darbWebhookSecretInput.trim(),
      });
      if (!result.success) {
        showToast(result.message || "تعذر حفظ إعدادات درب السبيل", "error");
        return;
      }
      if (result.settings) setDarbSettings(result.settings);
      setDarbApiKeyInput("");
      setDarbAccountIdInput("");
      setDarbWebhookSecretInput("");
      showToast(
        result.message || (targetStoreCode ? `تم حفظ حساب درب السبيل للمتجر (${targetStoreCode}) في ورقة ربط_درب_السبيل` : "تم حفظ إعدادات درب السبيل العامة"),
        "success"
      );
    } finally {
      setIsSavingDarbSettings(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#090d16] text-slate-100 flex flex-col font-['Tajawal',sans-serif] overflow-hidden" dir="rtl">
      {/* ======================= TOP ADMIN BAR ======================= */}
      <header className="bg-[#0e1422] border-b border-slate-800/90 px-4 sm:px-6 py-3 flex items-center justify-between shadow-md shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#c5834e]/30 to-[#121829] border border-[#c5834e]/40 flex items-center justify-center shadow-inner">
            <i className="fa-solid fa-shield-halved text-[#c5834e] text-lg"></i>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base sm:text-lg font-black text-white tracking-wide">
                لوحة الإدارة المركزية
              </h1>
              <span className="text-[10px] font-bold bg-[#c5834e]/20 text-[#c5834e] px-2 py-0.5 rounded-full border border-[#c5834e]/40">
                RTG-SYSTEM MASTER
              </span>
            </div>
            <p className="text-[11px] text-slate-400">
              إدارة المشتركين والمتاجر والتراخيص ومحرك المزامنة السحابية
            </p>
          </div>
        </div>

        {/* Action Controls in Header */}
        <div className="flex items-center gap-2 sm:gap-3">
          <button
            type="button"
            onClick={handleSyncSubscribersFromCloud}
            disabled={isSyncingCloud}
            className="px-3.5 py-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl border border-slate-700 flex items-center gap-1.5 shadow-sm cursor-pointer transition-all active:scale-95 disabled:opacity-50"
            title="جلب وتحديث بيانات المشتركين مباشرة من جدول جوجل شيت الرئيسي"
          >
            <i className={`fa-solid fa-cloud-arrow-down ${isSyncingCloud ? "fa-spin text-[#c5834e]" : "text-blue-400"}`}></i>
            <span className="hidden sm:inline">مزامنة سحابية</span>
          </button>

          <button
            onClick={handleOpenAdd}
            className="px-3.5 py-2 text-xs font-bold bg-[#c5834e] hover:bg-[#a6632f] text-white rounded-xl flex items-center gap-1.5 shadow-md shadow-[#c5834e]/20 cursor-pointer transition-all active:scale-95"
          >
            <i className="fa-solid fa-plus"></i>
            <span className="hidden sm:inline">إضافة متجر جديد</span>
          </button>

          <button
            onClick={onClose}
            className="px-3 py-2 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl border border-slate-700 flex items-center gap-1.5 cursor-pointer transition-colors"
            title="الخروج من لوحة الإدارة والعودة للصفحة الرئيسية"
          >
            <i className="fa-solid fa-arrow-right-from-bracket"></i>
            <span className="hidden sm:inline">خروج</span>
          </button>
        </div>
      </header>

      {/* ======================= STATS BANNER ======================= */}
      <div className="bg-[#121829] border-b border-slate-800/80 px-4 sm:px-6 py-2.5 shrink-0">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-right">
          {/* Total */}
          <div className="bg-[#090d16]/80 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] text-slate-400 font-medium block">إجمالي المتاجر</span>
              <span className="text-base font-black font-mono text-white">{stats.total}</span>
            </div>
            <div className="w-8 h-8 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-store"></i>
            </div>
          </div>

          {/* Active */}
          <div className="bg-[#090d16]/80 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] text-slate-400 font-medium block">المتاجر النشطة</span>
              <span className="text-base font-black font-mono text-emerald-400">{stats.active}</span>
            </div>
            <div className="w-8 h-8 rounded-lg bg-emerald-500/10 text-emerald-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-circle-check"></i>
            </div>
          </div>

          {/* Expiring Soon */}
          <div className="bg-[#090d16]/80 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] text-slate-400 font-medium block">تنتهي خلال 7 أيام</span>
              <span className="text-base font-black font-mono text-amber-400">{stats.expiring}</span>
            </div>
            <div className="w-8 h-8 rounded-lg bg-amber-500/10 text-amber-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-clock"></i>
            </div>
          </div>

          {/* Expired */}
          <div className="bg-[#090d16]/80 p-2.5 rounded-xl border border-slate-800 flex items-center justify-between">
            <div>
              <span className="text-[11px] text-slate-400 font-medium block">اشتراكات منتهية</span>
              <span className="text-base font-black font-mono text-rose-400">{stats.expired}</span>
            </div>
            <div className="w-8 h-8 rounded-lg bg-rose-500/10 text-rose-400 flex items-center justify-center text-xs">
              <i className="fa-solid fa-triangle-exclamation"></i>
            </div>
          </div>
        </div>
      </div>

      {/* ======================= NAVIGATION TABS ======================= */}
      <div className="bg-[#0e1422] border-b border-slate-800 px-4 sm:px-6 flex gap-2 shrink-0 overflow-x-auto">
        <button
          onClick={() => setActiveAdminTab("stores")}
          className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeAdminTab === "stores"
              ? "border-[#c5834e] text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <i className="fa-solid fa-users-gear text-[#c5834e]"></i>
          <span>المشتركون والمتاجر ({subscribers.length})</span>
        </button>

        <button
          onClick={() => setActiveAdminTab("plans")}
          className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeAdminTab === "plans"
              ? "border-[#c5834e] text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <i className="fa-solid fa-gem text-[#c5834e]"></i>
          <span>باقات وأسعار الاشتراكات ({plans.length})</span>
        </button>

        <button
          onClick={() => setActiveAdminTab("social")}
          className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeAdminTab === "social"
              ? "border-[#c5834e] text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <i className="fa-solid fa-share-nodes text-[#c5834e]"></i>
          <span>روابط التواصل الاجتماعي</span>
        </button>

        <button
          onClick={() => setActiveAdminTab("settings")}
          className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeAdminTab === "settings"
              ? "border-[#c5834e] text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <i className="fa-solid fa-sliders text-[#c5834e]"></i>
          <span>إعدادات النظام وقاعدة البيانات</span>
        </button>

        <button
          onClick={() => setActiveAdminTab("cloud")}
          className={`px-4 py-3 text-xs font-bold flex items-center gap-2 border-b-2 transition-all cursor-pointer whitespace-nowrap ${
            activeAdminTab === "cloud"
              ? "border-[#c5834e] text-white"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          <i className="fa-solid fa-cloud-arrow-up text-[#c5834e]"></i>
          <span>الربط السحابي ومحرك الأكواد</span>
        </button>
      </div>

      {/* ======================= MAIN BODY CONTENT ======================= */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
        {/* TAB 1: STORES & SUBSCRIBERS */}
        {activeAdminTab === "stores" && (
          <div className="space-y-4">
            {/* Filter and Search Bar */}
            <div className="bg-[#121829] p-3 rounded-2xl border border-slate-800 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <i className="fa-solid fa-magnifying-glass absolute right-3.5 top-3 text-slate-500 text-xs"></i>
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="ابحث باسم المتجر، كود الترخيص، اسم المستخدم، أو رقم الهاتف..."
                  className="w-full pr-9 pl-4 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="flex items-center gap-2">
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-slate-200 outline-none focus:border-[#c5834e] cursor-pointer"
                >
                  <option value="all">كل الحالات ({subscribers.length})</option>
                  <option value="active">المتاجر النشطة</option>
                  <option value="expiring">تنتهي قريباً (خلال 7 أيام)</option>
                  <option value="expired">منتهية الصلاحية</option>
                  <option value="suspended">معلقة / موقوفة</option>
                </select>

                <button
                  onClick={handleOpenAdd}
                  className="px-3.5 py-2 text-xs font-bold bg-[#c5834e] hover:bg-[#a6632f] text-white rounded-xl flex items-center gap-1.5 shadow-sm cursor-pointer whitespace-nowrap"
                >
                  <i className="fa-solid fa-plus"></i> إضافة متجر
                </button>
              </div>
            </div>

            {/* Stores Table */}
            <div className="bg-[#121829] rounded-2xl border border-slate-800 overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-xs">
                  <thead>
                    <tr className="bg-[#0e1422] text-slate-400 font-bold border-b border-slate-800">
                      <th className="py-3.5 px-4">كود المتجر / الترخيص</th>
                      <th className="py-3.5 px-4">اسم المتجر وبيانات الاتصال</th>
                      <th className="py-3.5 px-4">بيانات الدخول</th>
                      <th className="py-3.5 px-4 text-center">فترة الاشتراك والانتهاء</th>
                      <th className="py-3.5 px-4 text-center">الخادم السحابي</th>
                      <th className="py-3.5 px-4 text-center">الحالة</th>
                      <th className="py-3.5 px-4 text-center">إجراءات الإدارة</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {filteredSubscribers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-12 text-center text-slate-500">
                          <i className="fa-solid fa-store-slash text-3xl mb-2 block opacity-40"></i>
                          لا توجد متاجر تطابق البحث أو الفلتر المحدد.
                        </td>
                      </tr>
                    ) : (
                      filteredSubscribers.map((sub) => {
                        const daysLeft = calculateDaysRemaining(sub.endDate);
                        const isExpired = daysLeft < 0 || sub.status === "منتهي الصلاحية";
                        const isExpiringSoon = daysLeft >= 0 && daysLeft <= 7;
                        return (
                          <tr
                            key={sub.id}
                            className="hover:bg-slate-800/40 transition-colors group"
                          >
                            {/* Store Code */}
                            <td className="py-3 px-4">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-black text-white bg-[#090d16] px-2.5 py-1 rounded-lg border border-[#c5834e]/30 text-xs">
                                  {sub.storeCode}
                                </span>
                                <button
                                  onClick={() => {
                                    navigator.clipboard.writeText(sub.storeCode);
                                    showToast("تم نسخ كود الترخيص!", "success");
                                  }}
                                  title="نسخ كود الترخيص"
                                  className="text-slate-500 hover:text-[#c5834e] cursor-pointer"
                                >
                                  <i className="fa-solid fa-copy"></i>
                                </button>
                              </div>
                            </td>

                            {/* Store Name & Phone */}
                            <td className="py-3 px-4">
                              <div className="font-bold text-white text-xs">{sub.storeName}</div>
                              {sub.phone && (
                                <div className="text-[11px] text-slate-400 flex items-center gap-1.5 mt-0.5">
                                  <i className="fa-solid fa-phone text-[10px] text-emerald-400"></i>
                                  <span className="font-mono">{sub.phone}</span>
                                </div>
                              )}
                              {sub.notes && (
                                <div className="text-[10px] text-slate-500 truncate max-w-[180px] mt-0.5">
                                  {sub.notes}
                                </div>
                              )}
                            </td>

                            {/* Credentials */}
                            <td className="py-3 px-4 font-mono text-[11px]">
                              <div className="text-slate-300">
                                <span className="text-slate-500 ml-1">يوزر:</span>
                                <span className="font-bold">{sub.username}</span>
                              </div>
                              <div className="flex items-center gap-1.5 mt-1 text-slate-500">
                                <span className="text-slate-500">باسورد:</span>
                                <span className="font-bold text-[#c5834e]">مشفّرة</span>
                              </div>
                            </td>

                            {/* Subscription Duration */}
                            <td className="py-3 px-4 text-center">
                              <div className="font-mono text-xs font-bold text-slate-200">
                                {sub.endDate}
                              </div>
                              <div className="text-[10px] mt-1">
                                {isExpired ? (
                                  <span className="text-rose-400 font-bold bg-rose-500/10 px-2 py-0.5 rounded border border-rose-500/20">
                                    انتهى منذ {Math.abs(daysLeft)} يوم
                                  </span>
                                ) : isExpiringSoon ? (
                                  <span className="text-amber-400 font-bold bg-amber-500/10 px-2 py-0.5 rounded border border-amber-500/20">
                                    متبقي {daysLeft} أيام فقط
                                  </span>
                                ) : (
                                  <span className="text-emerald-400 font-mono">
                                    متبقي {daysLeft} يوم ({sub.plan})
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Cloud Sync URL */}
                            <td className="py-3 px-4 text-center">
                              {sub.sheetId ? (
                                <span
                                  title={`Sheet ID: ${sub.sheetId}`}
                                  className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/30"
                                >
                                  <i className="fa-solid fa-cloud-check"></i> ملف خاص
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-400 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                                  <i className="fa-solid fa-link-slash"></i> غير مربوط
                                </span>
                              )}
                            </td>

                            {/* Status */}
                            <td className="py-3 px-4 text-center">
                              <span
                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  sub.status === "نشط" && !isExpired
                                    ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                                    : isExpired
                                    ? "bg-rose-500/15 text-rose-400 border-rose-500/30"
                                    : "bg-slate-700/40 text-slate-400 border-slate-700"
                                }`}
                              >
                                {isExpired ? "منتهي الصلاحية" : sub.status}
                              </span>
                            </td>

                            {/* Action Controls */}
                            <td className="py-3 px-4">
                              <div className="flex items-center justify-center gap-1.5 flex-wrap">
                                {/* Admin support login, reset password, and terminate the active session */}
                                <button
                                  onClick={() => handleSupportLogin(sub)}
                                  disabled={busyStoreAction === `${sub.storeCode}:support`}
                                  title="دخول كأدمن للدعم، مع تجاوز قفل الجلسة النشطة"
                                  className="px-2 py-1 text-[11px] font-bold bg-[#c5834e] hover:bg-[#a6632f] text-white rounded-lg cursor-pointer transition-all active:scale-95 shadow-sm disabled:opacity-50"
                                >
                                  <i className={`fa-solid ${busyStoreAction === `${sub.storeCode}:support` ? "fa-spinner fa-spin" : "fa-user-shield"} ml-1`}></i> دخول كأدمن
                                </button>
                                <button
                                  onClick={() => {
                                    setResetPasswordStore(sub);
                                    setResetPasswordInput("");
                                    setResetPasswordSaved(false);
                                  }}
                                  title="تعيين كلمة مرور جديدة للمتجر"
                                  className="px-2 py-1 text-[11px] font-bold bg-blue-500/10 hover:bg-blue-500/20 text-blue-300 rounded-lg border border-blue-500/30 cursor-pointer transition-all"
                                >
                                  <i className="fa-solid fa-key ml-1"></i> إعادة كلمة المرور
                                </button>
                                <button
                                  onClick={() => handleTerminateStoreSession(sub)}
                                  disabled={busyStoreAction === `${sub.storeCode}:session`}
                                  title="إنهاء جلسة المتجر الحالية وتسجيل خروج الجهاز"
                                  className="px-2 py-1 text-[11px] font-bold bg-rose-500/10 hover:bg-rose-500/20 text-rose-300 rounded-lg border border-rose-500/30 cursor-pointer transition-all disabled:opacity-50"
                                >
                                  <i className={`fa-solid ${busyStoreAction === `${sub.storeCode}:session` ? "fa-spinner fa-spin" : "fa-right-from-bracket"} ml-1`}></i> إنهاء الجلسة
                                </button>

                                {/* Quick Renew +1 Month */}
                                <button
                                  onClick={() => handleQuickRenew(sub, 1)}
                                  title="تجديد الاشتراك + شهر واحد"
                                  className="px-2 py-1 text-[11px] font-bold bg-blue-500/10 hover:bg-blue-500/20 text-blue-400 rounded-lg border border-blue-500/30 cursor-pointer"
                                >
                                  + شهر
                                </button>

                                {/* Edit Store */}
                                <button
                                  onClick={() => setEditingStore({ ...sub })}
                                  title="تعديل تفاصيل المتجر"
                                  className="p-1.5 text-slate-400 hover:text-white bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 cursor-pointer"
                                >
                                  <i className="fa-solid fa-pen-to-square"></i>
                                </button>

                                {/* Toggle Delivery Feature (Darb Assabil Add-on) */}
                                <button
                                  onClick={() => handleToggleDelivery(sub)}
                                  title={
                                    sub.deliveryEnabled === false
                                      ? "تفعيل ميزة شركة التوصيل (درب السبيل)"
                                      : "إيقاف ميزة شركة التوصيل لهذا المتجر"
                                  }
                                  className={`p-1.5 rounded-lg border cursor-pointer transition-colors ${
                                    sub.deliveryEnabled === false
                                      ? "text-slate-500 bg-slate-800/80 border-slate-700 hover:text-orange-400"
                                      : "text-orange-400 bg-orange-500/10 border-orange-500/30 hover:bg-orange-500/20"
                                  }`}
                                >
                                  <i className="fa-solid fa-truck-fast"></i>
                                </button>

                                {/* Suspend / Activate */}
                                <button
                                  onClick={() => handleToggleStatus(sub)}
                                  title={sub.status === "نشط" ? "إيقاف مؤقت" : "تفعيل الحساب"}
                                  className={`p-1.5 rounded-lg border cursor-pointer ${
                                    sub.status === "نشط"
                                      ? "text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20"
                                      : "text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/20"
                                  }`}
                                >
                                  <i className={`fa-solid ${sub.status === "نشط" ? "fa-pause" : "fa-play"}`}></i>
                                </button>

                                {/* Delete Store */}
                                <button
                                  onClick={() => setDeleteConfirmId(sub.id)}
                                  title="حذف المتجر من المنظومة"
                                  className="p-1.5 text-rose-400 hover:text-white bg-rose-500/10 hover:bg-rose-600 rounded-lg border border-rose-500/30 cursor-pointer transition-colors"
                                >
                                  <i className="fa-solid fa-trash-can"></i>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: CLOUD ENGINE & APPS SCRIPTS */}
        {activeAdminTab === "cloud" && (
          <div className="space-y-6">
            {/* Master Server URL Config */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center">
                    <i className="fa-solid fa-server text-base"></i>
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-white">رابط الخادم السحابي المركزي للمشتركين</h2>
                    <p className="text-[11px] text-slate-400">
                      هذا الرابط يربط تسجيل الدخول المركزي والتحقق من صلاحية التراخيص فورياً
                    </p>
                  </div>
                </div>

                {masterStatus === "success" && (
                  <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 px-2.5 py-1 rounded-full border border-emerald-500/30 flex items-center gap-1.5">
                    <i className="fa-solid fa-circle-check"></i> متصل بنجاح
                  </span>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={masterUrlInput}
                  onChange={(e) => setMasterUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="flex-1 px-4 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl font-mono text-xs text-white placeholder-slate-500 outline-none focus:border-[#c5834e]"
                />
                <button
                  type="button"
                  onClick={handleTestMasterScript}
                  disabled={testingMaster}
                  className="px-4 py-2.5 text-xs font-bold bg-[#c5834e] hover:bg-[#a6632f] text-white rounded-xl flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {testingMaster ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i> جاري الفحص...
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-bolt"></i> فحص الاتصال وحفظ
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleSaveMasterUrl}
                  className="px-4 py-2.5 text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl border border-slate-700 cursor-pointer"
                >
                  حفظ فقط
                </button>
              </div>
            </div>

            {/* Architecture Explanation Card */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <i className="fa-solid fa-circle-info text-[#c5834e]"></i>
                كيف يعمل النظام السحابي لمنظومة RTG-SYSTEM؟
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                يعمل النظام الآن عبر <strong>سكربت مركزي واحد</strong> يدير المشتركين وملفات المتاجر:
              </p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {/* File 1 */}
                <div className="bg-[#090d16] p-4 rounded-xl border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#c5834e]">
                      <span className="w-5 h-5 rounded-full bg-[#c5834e]/20 flex items-center justify-center text-[10px]">1</span>
                      Master Server V5.1 — الخادم المركزي الواحد
                    </div>
                    <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 border border-emerald-500/40 rounded-full text-[10px] font-bold">
                      Two-Tier Auth + ألوان RTG
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    سكربت واحد يدير دخول المالك والموظفين، الجلسات، إنشاء ملفات المتاجر من القالب، ومزامنة بيانات المتاجر عبر Sheet ID.
                  </p>
                  <div className="text-[10px] text-[#c5834e] font-bold bg-[#c5834e]/10 p-2 rounded-lg border border-[#c5834e]/30 flex flex-wrap gap-1.5 items-center">
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[المشتركون]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[الإعدادات وبيانات المنظومة]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[باقات وأسعار الاشتراكات]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[التواصل_الاجتماعي]</span>
                  </div>
                </div>

                {/* File 2 */}
                <div className="bg-[#090d16] p-4 rounded-xl border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#c5834e]">
                      <span className="w-5 h-5 rounded-full bg-[#c5834e]/20 flex items-center justify-center text-[10px]">2</span>
                      محرك المتجر مدمج داخل السكربت المركزي
                    </div>
                    <span className="px-2 py-0.5 bg-[#c5834e]/20 text-[#c5834e] border border-[#c5834e]/40 rounded-full text-[10px] font-bold">
                      زر تهيئة فوري + إغلاق يومي مستقل
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    ملف بيانات خاص لكل متجر، من دون سكربت مستقل. ينسخ الخادم القالب ويهيئ ست أوراق عمل بالألوان الرسمية (<span className="text-[#c5834e] font-mono font-bold">#c5834e</span>):
                  </p>
                  <div className="text-[10px] text-[#c5834e] font-bold bg-[#c5834e]/10 p-2 rounded-lg border border-[#c5834e]/30 flex flex-wrap gap-1.5 items-center">
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[المنتجات]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[الفواتير]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[الديون]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[Users - الموظفين والصلاحيات]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[المصروفات والإغلاق اليومي]</span>
                    <span className="px-1.5 py-0.5 bg-[#121829] rounded text-white">[التوصيل]</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100 leading-relaxed">
              معرّف قالب المتجر V5.1 مضبوط تلقائياً على القالب المحدد. من قائمة <span className="font-mono font-bold">⚙️ منظومة RTG</span> اختر تحديث صفحات النظام والقالب لتجهيز الصفحات والألوان. عند نقل القالب يمكن تجاوز المعرّف الافتراضي عبر <span className="font-mono font-bold">TEMPLATE_ID</span> في Script Properties. لتهيئة كلمة مرور الإدارة، ضعها مؤقتاً في <span className="font-mono font-bold">INITIAL_ADMIN_PASSWORD</span> ثم شغّل <span className="font-mono font-bold">initializeSecurityProperties</span>؛ سيحذف السكربت القيمة المؤقتة ويحفظ التجزئة مع <span className="font-mono font-bold">PASSWORD_SALT</span>.
            </div>

            {/* Script Code Viewer & Copy Buttons */}
            <div className="bg-[#121829] rounded-2xl border border-slate-800 overflow-hidden shadow-2xl">
              {/* Code Tab Switcher */}
              <div className="bg-[#0e1422] p-3 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-2">
                  <button
                    onClick={() => setActiveScriptView("master")}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                      activeScriptView === "master"
                        ? "bg-[#c5834e] text-white shadow-sm"
                        : "bg-slate-800 text-slate-300 hover:text-white"
                    }`}
                  >
                    1. كود الخادم المركزي (Master Script)
                  </button>
                  <span className="px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-800 text-slate-300">
                    المحرك مدمج ولا يحتاج سكربتاً لكل متجر
                  </span>
                </div>

                <button
                  onClick={() => {
                    navigator.clipboard.writeText(MASTER_SERVER_V5_SCRIPT_CODE);
                    showToast("✓ تم نسخ كود السكريبت بالكامل بنجاح!", "success");
                  }}
                  className="px-3.5 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-colors shadow-sm"
                >
                  <i className="fa-solid fa-copy"></i>
                  <span>نسخ الكود البرمجي بالكامل</span>
                </button>
              </div>

              {/* Feature Highlights Banner */}
              {activeScriptView === "master" && (
                <div className="bg-[#161f30] px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
                    <span className="font-bold text-[#c5834e]">التحقق الثنائي الذكي المزدوج (Two-Tier Auth):</span>
                    <span className="text-[11px] text-slate-300">
                      إذا كتب الموظف كلمة مروره الخاصة، يتصل الخادم المركزي تلقائياً برابط المتجر ويفحص ورقة <strong className="text-white bg-slate-800 px-1 py-0.5 rounded font-mono">Users</strong> ليدخله مباشرة بصلاحياته. كما يظهر زر وقائمة <strong className="text-white bg-slate-800 px-1 py-0.5 rounded">[⚙️ منظومة RTG]</strong> لتهيئة الشيت بألوان المنظومة الرسمية!
                    </span>
                  </div>
                  <span className="hidden sm:inline-block text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded font-mono font-bold">
                    V5.1 Sessions + SHA-256 + One Script
                  </span>
                </div>
              )}

              {activeScriptView === "store" && (
                <div className="bg-[#161f30] px-4 py-2.5 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-[#c5834e] animate-pulse"></span>
                    <span className="font-bold text-[#c5834e]">التهيئة التلقائية، عزل الصلاحيات، والإغلاق المستقل:</span>
                    <span className="text-[11px] text-slate-300">
                      تدار ملفات المتاجر من السكربت المركزي، ويهيئ لكل قالب ست أوراق ([المنتجات]، [الفواتير]، [الديون]، [Users]، [المصروفات والإغلاق اليومي]، [التوصيل]).
                    </span>
                  </div>
                  <span className="hidden sm:inline-block text-[10px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/30 px-2 py-0.5 rounded font-mono font-bold">
                    V5.1 Store Engine Included
                  </span>
                </div>
              )}

              {/* Code Box */}
              <div className="p-4 bg-[#090d16] font-mono text-xs text-slate-300 overflow-x-auto max-h-[420px] select-all leading-relaxed whitespace-pre" dir="ltr">
                {MASTER_SERVER_V5_SCRIPT_CODE}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: SUBSCRIPTION PLANS (باقات وأسعار الاشتراكات) */}
        {activeAdminTab === "plans" && (
          <div className="max-w-5xl mx-auto space-y-6">
            {/* Header / Intro banner */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-xl">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <span className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center text-sm">
                    <i className="fa-solid fa-gem"></i>
                  </span>
                  <h3 className="text-base font-bold text-white">إدارة باقات وأسعار الاشتراكات (Subscription Plans)</h3>
                </div>
                <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                  قم بتهيئة باقات المنظومة، تحديد الأسعار بالدينار الليبي، وإضافة المميزات لكل باقة. تظهر هذه الباقات للزبائن في الشاشة الرئيسية ويتم حفظها ومزامنتها في جدول جوجل شيت في ورقة <span className="font-bold text-[#c5834e]">"باقات وأسعار الاشتراكات"</span>.
                </p>
              </div>

              <div className="flex items-center gap-2 self-stretch sm:self-auto shrink-0">
                <button
                  type="button"
                  onClick={handleSyncPlansToCloud}
                  disabled={isSavingPlansCloud}
                  className="flex-1 sm:flex-initial px-4 py-2.5 bg-blue-600/20 hover:bg-blue-600/30 text-blue-300 border border-blue-500/40 font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                  title="مزامنة وحفظ الباقات في جوجل شيت"
                >
                  <i className={`fa-solid fa-cloud-arrow-up ${isSavingPlansCloud ? "fa-spin text-[#c5834e]" : ""}`}></i>
                  <span>مزامنة مع جوجل شيت</span>
                </button>

                <button
                  type="button"
                  onClick={handleOpenAddPlan}
                  className="flex-1 sm:flex-initial px-4 py-2.5 bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md shadow-[#c5834e]/20 transition-all active:scale-95"
                >
                  <i className="fa-solid fa-plus"></i>
                  <span>إضافة باقة جديدة</span>
                </button>
              </div>
            </div>

            {/* Plans Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {plans.map((p) => {
                const isPopular = p.badge?.includes("شعبية") || p.badge?.includes("الأكثر") || p.badge?.includes("توفير");
                return (
                  <div
                    key={p.id}
                    className={`bg-[#121829] rounded-2xl p-5 border transition-all relative flex flex-col justify-between hover:border-[#c5834e]/60 ${
                      isPopular ? "border-[#c5834e] shadow-xl shadow-[#c5834e]/10" : "border-slate-800"
                    }`}
                  >
                    {p.badge && (
                      <div className="absolute -top-3 left-4 bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white text-[10px] font-black px-3 py-1 rounded-full shadow-md">
                        {p.badge}
                      </div>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <h4 className="text-base font-bold text-white">{p.name}</h4>
                        <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono">
                          {p.months === 1 ? "شهر واحد" : p.months === 12 ? "سنة كاملة" : `${p.months} أشهر`}
                        </span>
                      </div>

                      <div className="flex items-baseline gap-2 mb-4 pb-3 border-b border-slate-800">
                        <span className="text-2xl font-black text-[#c5834e] font-mono">{p.price}</span>
                        <span className="text-xs text-slate-400 font-bold">د.ل</span>
                        {p.originalPrice && p.originalPrice > p.price && (
                          <span className="text-xs text-slate-500 line-through mr-1 font-mono">
                            {p.originalPrice} د.ل
                          </span>
                        )}
                      </div>

                      <ul className="space-y-2 mb-6">
                        {p.features.map((feat, idx) => (
                          <li key={idx} className="text-xs text-slate-300 flex items-start gap-2">
                            <i className="fa-solid fa-circle-check text-emerald-400 text-[11px] mt-0.5 shrink-0"></i>
                            <span className="leading-snug">{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-3 border-t border-slate-800">
                      <button
                        type="button"
                        onClick={() => handleOpenEditPlan(p)}
                        className="py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-200 hover:text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <i className="fa-solid fa-pen-to-square text-[#c5834e]"></i>
                        <span>تعديل</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeletePlan(p)}
                        className="py-2 px-3 bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors border border-rose-500/20"
                      >
                        <i className="fa-solid fa-trash-can"></i>
                        <span>حذف</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TAB 3: SOCIAL MEDIA LINKS */}
        {activeAdminTab === "social" && (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* Header Description Card */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 shadow-xl space-y-3">
              <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#c5834e]/20 to-[#a6632f]/30 border border-[#c5834e]/40 text-[#c5834e] flex items-center justify-center text-lg shadow-sm">
                    <i className="fa-solid fa-share-nodes"></i>
                  </div>
                  <div>
                    <h3 className="text-sm sm:text-base font-bold text-white">
                      إدارة روابط التواصل الاجتماعي الرسمية
                    </h3>
                    <p className="text-xs text-slate-400">
                      تظهر هذه الروابط في الواجهة الرئيسية للمنظومة لخدمة المشتركين وزوار الموقع
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 self-end sm:self-auto">
                  <button
                    type="button"
                    onClick={handleFetchSocialLinks}
                    disabled={isLoadingSocial}
                    className="px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <i className={`fa-solid fa-arrows-rotate ${isLoadingSocial ? "fa-spin text-[#c5834e]" : ""}`}></i>
                    <span>جلب من جوجل شيت</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetSocialDefault}
                    className="px-3 py-1.5 bg-slate-800/80 hover:bg-slate-700 text-slate-400 hover:text-slate-200 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    title="استعادة الروابط الافتراضية"
                  >
                    استعادة الافتراضي
                  </button>
                </div>
              </div>

              <div className="text-xs text-slate-400 leading-relaxed bg-[#090d16] p-3 rounded-xl border border-slate-800/80">
                <span className="text-[#c5834e] font-bold">ملاحظة:</span> عند تعديل أي رابط والضغط على (حفظ ومزامنة)، سيتم حفظ الروابط وتحديثها فوراً على الشاشة الرئيسية للزوار، كما يتم حفظها في ورقة العمل السحابية <span className="font-mono text-white">(التواصل_الاجتماعي)</span> في جدول شيت الرئيسي.
              </div>
            </div>

            {/* Social Links Form */}
            <form onSubmit={handleSaveSocialLinks} className="space-y-4">
              {/* WhatsApp */}
              <div className="bg-[#121829] p-4 sm:p-5 rounded-2xl border border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#25D366]/20 text-[#25D366] flex items-center justify-center text-base">
                      <i className="fa-brands fa-whatsapp"></i>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">واتساب (WhatsApp)</h4>
                      <p className="text-[10px] text-slate-400">للتواصل المباشر مع الدعم الفني وخدمة العملاء</p>
                    </div>
                  </div>
                  {socialLinks.whatsapp && (
                    <a
                      href={socialLinks.whatsapp}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-[#25D366] hover:underline flex items-center gap-1 font-bold"
                    >
                      تجربة الرابط <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                    </a>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      رقم هاتف الواتساب
                    </label>
                    <input
                      type="text"
                      value={socialLinks.whatsappPhone || ""}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, whatsappPhone: e.target.value }))
                      }
                      placeholder="مثال: 0934590635"
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-[#25D366] font-mono text-left"
                      dir="ltr"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      رابط المحادثة المباشرة (wa.me)
                    </label>
                    <input
                      type="url"
                      value={socialLinks.whatsapp || ""}
                      onChange={(e) =>
                        setSocialLinks((prev) => ({ ...prev, whatsapp: e.target.value }))
                      }
                      placeholder="https://wa.me/218934590635"
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-[#25D366] font-mono text-left"
                      dir="ltr"
                    />
                  </div>
                </div>
              </div>

              {/* Instagram */}
              <div className="bg-[#121829] p-4 sm:p-5 rounded-2xl border border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-[#fd5949]/20 to-[#d6249f]/20 text-[#fd5949] flex items-center justify-center text-base">
                      <i className="fa-brands fa-instagram"></i>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">إنستغرام (Instagram)</h4>
                      <p className="text-[10px] text-slate-400">حساب المنظومة الرسمي لعرض التحديثات والعروض</p>
                    </div>
                  </div>
                  {socialLinks.instagram && (
                    <a
                      href={socialLinks.instagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-[#fd5949] hover:underline flex items-center gap-1 font-bold"
                    >
                      تجربة الرابط <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                    </a>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    رابط الحساب على إنستغرام
                  </label>
                  <input
                    type="url"
                    value={socialLinks.instagram || ""}
                    onChange={(e) =>
                      setSocialLinks((prev) => ({ ...prev, instagram: e.target.value }))
                    }
                    placeholder="https://www.instagram.com/rtg_gearx"
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-[#fd5949] font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* TikTok */}
              <div className="bg-[#121829] p-4 sm:p-5 rounded-2xl border border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-cyan-500/20 text-cyan-400 flex items-center justify-center text-base">
                      <i className="fa-brands fa-tiktok"></i>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">تيك توك (TikTok)</h4>
                      <p className="text-[10px] text-slate-400">شروحات مرئية ودليل استخدام المنظومة بالفيديو</p>
                    </div>
                  </div>
                  {socialLinks.tiktok && (
                    <a
                      href={socialLinks.tiktok}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-cyan-400 hover:underline flex items-center gap-1 font-bold"
                    >
                      تجربة الرابط <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                    </a>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    رابط الحساب على تيك توك
                  </label>
                  <input
                    type="url"
                    value={socialLinks.tiktok || ""}
                    onChange={(e) =>
                      setSocialLinks((prev) => ({ ...prev, tiktok: e.target.value }))
                    }
                    placeholder="https://www.tiktok.com/@rtg_gearx"
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-cyan-400 font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Facebook */}
              <div className="bg-[#121829] p-4 sm:p-5 rounded-2xl border border-slate-800 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-[#1877F2]/20 text-[#1877F2] flex items-center justify-center text-base">
                      <i className="fa-brands fa-facebook"></i>
                    </div>
                    <div>
                      <h4 className="text-xs font-bold text-white">فيسبوك (Facebook)</h4>
                      <p className="text-[10px] text-slate-400">الصفحة الرسمية للتواصل والإعلانات والأخبار</p>
                    </div>
                  </div>
                  {socialLinks.facebook && (
                    <a
                      href={socialLinks.facebook}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[10px] text-[#1877F2] hover:underline flex items-center gap-1 font-bold"
                    >
                      تجربة الرابط <i className="fa-solid fa-arrow-up-right-from-square text-[9px]"></i>
                    </a>
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    رابط الصفحة أو الحساب على فيسبوك
                  </label>
                  <input
                    type="url"
                    value={socialLinks.facebook || ""}
                    onChange={(e) =>
                      setSocialLinks((prev) => ({ ...prev, facebook: e.target.value }))
                    }
                    placeholder="https://www.facebook.com/profile.php?id=..."
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700/80 rounded-xl text-xs text-white placeholder-slate-500 outline-none focus:border-[#1877F2] font-mono text-left"
                    dir="ltr"
                  />
                </div>
              </div>

              {/* Live Preview on Landing Page */}
              <div className="bg-[#0e1422] p-4 rounded-2xl border border-slate-800/90 space-y-2.5">
                <span className="text-xs font-bold text-slate-400 flex items-center gap-2">
                  <i className="fa-solid fa-eye text-[#c5834e]"></i>
                  معاينة مظهر الأزرار كما تظهر للزوار في أسفل صفحة الدخول:
                </span>
                <div className="flex items-center justify-center gap-3 py-3 bg-[#090d16] rounded-xl border border-slate-800">
                  <a
                    href={socialLinks.whatsapp}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-[#25D366] hover:bg-[#25D366]/20 transition-all text-lg shadow-sm"
                    title="واتساب"
                  >
                    <i className="fa-brands fa-whatsapp"></i>
                  </a>
                  <a
                    href={socialLinks.instagram}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-[#fd5949] hover:bg-[#fd5949]/20 transition-all text-lg shadow-sm"
                    title="إنستغرام"
                  >
                    <i className="fa-brands fa-instagram"></i>
                  </a>
                  <a
                    href={socialLinks.tiktok}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-cyan-400 hover:bg-cyan-500/20 transition-all text-lg shadow-sm"
                    title="تيك توك"
                  >
                    <i className="fa-brands fa-tiktok"></i>
                  </a>
                  <a
                    href={socialLinks.facebook}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-10 h-10 rounded-xl bg-slate-800/80 border border-slate-700/60 flex items-center justify-center text-[#1877F2] hover:bg-[#1877F2]/20 transition-all text-lg shadow-sm"
                    title="فيسبوك"
                  >
                    <i className="fa-brands fa-facebook"></i>
                  </a>
                </div>
              </div>

              {/* Save Button */}
              <div className="pt-2">
                <button
                  type="submit"
                  disabled={isSavingSocial}
                  className="w-full py-3 bg-gradient-to-r from-[#c5834e] to-[#a6632f] hover:from-[#b5733e] hover:to-[#96531f] text-white font-black text-sm rounded-xl flex items-center justify-center gap-2 cursor-pointer shadow-lg shadow-[#c5834e]/20 transition-all disabled:opacity-50"
                >
                  {isSavingSocial ? (
                    <>
                      <i className="fa-solid fa-spinner fa-spin"></i>
                      <span>جاري حفظ ومزامنة الروابط السحابية...</span>
                    </>
                  ) : (
                    <>
                      <i className="fa-solid fa-cloud-arrow-up"></i>
                      <span>حفظ ومزامنة روابط التواصل الاجتماعي</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* TAB 4: SETTINGS & MASTER CONFIG */}
        {activeAdminTab === "settings" && (
          <div className="max-w-3xl mx-auto space-y-6">
            {/* 1. MASTER CLOUD SCRIPT & CONNECTION */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-4 shadow-xl">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center text-sm">
                    <i className="fa-solid fa-cloud"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">رابط الخادم السحابي المركزي (Master Cloud Web App URL)</h3>
                    <p className="text-[11px] text-slate-400">
                      رابط Apps Script المنشور الذي يخدم الموقع، وغالباً ينتهي بـ /exec. ليس رابط الموقع المحلي ولا رابط ملف Google Sheets.
                    </p>
                  </div>
                </div>

                {masterStatus === "success" && (
                  <span className="px-2.5 py-1 bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 rounded-full text-[11px] font-bold flex items-center gap-1">
                    <i className="fa-solid fa-circle-check"></i> متصل بنجاح
                  </span>
                )}
                {masterStatus === "failed" && (
                  <span className="px-2.5 py-1 bg-rose-500/20 text-rose-400 border border-rose-500/30 rounded-full text-[11px] font-bold flex items-center gap-1">
                    <i className="fa-solid fa-circle-xmark"></i> خطأ في الاتصال
                  </span>
                )}
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    رابط Google Apps Script المركزي
                  </label>
                  <input
                    type="url"
                    value={masterUrlInput}
                    onChange={(e) => {
                      setMasterUrlInput(e.target.value);
                      setMasterStatus(null);
                    }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    className="w-full px-3.5 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl text-xs font-mono text-emerald-400 outline-none focus:border-[#c5834e] transition-colors select-all"
                    dir="ltr"
                  />
                  <p className="text-[11px] text-slate-500 mt-1.5 leading-relaxed">
                    عند فحص الاتصال بنجاح، يتم حفظ هذا الرابط محلياً وسحابياً في ورقة العمل <span className="text-[#c5834e] font-bold">"الإعدادات وبيانات المنظومة"</span> وتثبيته في النظام.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleTestMasterScript}
                    disabled={testingMaster}
                    className="flex-1 sm:flex-initial px-5 py-2.5 bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all active:scale-95 disabled:opacity-50"
                  >
                    <i className={`fa-solid fa-network-wired ${testingMaster ? "fa-spin" : ""}`}></i>
                    <span>{testingMaster ? "جاري الفحص والمزامنة..." : "فحص الاتصال ومزامنة البيانات"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleSaveMasterUrl}
                    className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-bold border border-slate-700 cursor-pointer transition-colors"
                  >
                    حفظ الرابط محلياً
                  </button>
                </div>
              </div>
            </div>

            {/* 2. DARB AL-SABIL API & WEBHOOK SETTINGS */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-4 shadow-xl">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-lg bg-cyan-500/10 text-cyan-300 flex items-center justify-center text-sm">
                    <i className="fa-solid fa-truck-fast"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-white">إعدادات درب السبيل (API و Webhook)</h3>
                    <p className="text-[11px] text-slate-400">تُحفظ المفاتيح في Script Properties ولا تظهر في Google Sheets.</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshDarbSettings}
                  disabled={isLoadingDarbSettings}
                  className="px-3 py-2 bg-slate-800 hover:bg-slate-700 rounded-lg border border-slate-700 text-[11px] font-bold text-slate-200 disabled:opacity-50 cursor-pointer"
                >
                  <i className={`fa-solid ${isLoadingDarbSettings ? "fa-spinner fa-spin" : "fa-rotate"} ml-1.5`}></i>
                  تحديث الحالة
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                <div className="bg-[#090d16] rounded-xl border border-slate-800 p-3 flex items-center justify-between gap-3">
                  <span className="text-slate-300">إعداد API</span>
                  <span className={`font-bold ${darbSettings?.apiKeyConfigured && darbSettings.accountId ? "text-emerald-400" : "text-amber-300"}`}>
                    {isLoadingDarbSettings ? "جاري القراءة..." : darbSettings?.apiKeyConfigured && darbSettings.accountId ? "المفتاح والحساب محفوظان" : "لم تكتمل الإعدادات"}
                  </span>
                </div>
                <div className="bg-[#090d16] rounded-xl border border-slate-800 p-3 flex items-center justify-between gap-3">
                  <span className="text-slate-300">Webhook</span>
                  <span className={`font-bold ${darbSettings?.webhookSecretConfigured ? "text-cyan-300" : "text-slate-400"}`}>
                    {darbSettings?.webhookSecretConfigured ? "سر التحقق محفوظ" : "أضف سر التحقق عند توفره"}
                  </span>
                </div>
              </div>

              {darbWebhookEndpoint && <label className="block text-[10px] font-bold text-slate-400">
                رابط استقبال Webhook بعد نشر الخادم المركزي
                <input readOnly value={darbWebhookEndpoint} dir="ltr" className="mt-1.5 w-full rounded-xl border border-slate-800 bg-[#090d16] px-3 py-2 text-[10px] text-slate-300" />
              </label>}

              <form onSubmit={handleSaveDarbSettings} className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-[#090d16] p-3 rounded-xl border border-slate-800">
                  <label className="block text-[11px] font-bold text-slate-300">
                    المتجر المستهدف (ربط متعدد الحسابات)
                    <select
                      value={darbStoreCodeInput}
                      onChange={(event) => setDarbStoreCodeInput(event.target.value)}
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#121829] border border-slate-700 rounded-xl text-xs text-white outline-none focus:border-cyan-400"
                    >
                      <option value="">الحساب الافتراضي العام (Script Properties)</option>
                      {subscribers.map((sub) => (
                        <option key={sub.storeCode} value={sub.storeCode}>
                          {sub.storeName} ({sub.storeCode})
                        </option>
                      ))}
                    </select>
                  </label>
                  {darbStoreCodeInput && (
                    <label className="flex items-center gap-2.5 text-xs font-bold text-slate-200 self-end pb-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={darbEnabledInput}
                        onChange={(event) => setDarbEnabledInput(event.target.checked)}
                        className="w-4 h-4 accent-cyan-500 rounded cursor-pointer"
                      />
                      <span>تفعيل درب السبيل للمتجر ({darbStoreCodeInput})</span>
                    </label>
                  )}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <label className="block text-[11px] font-bold text-slate-300">
                    مفتاح API
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={darbApiKeyInput}
                      onChange={(event) => setDarbApiKeyInput(event.target.value)}
                      placeholder={darbSettings?.apiKeyConfigured ? "مفتاح محفوظ (اتركه كما هو)" : "أدخل المفتاح عند توفره"}
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl text-xs text-white outline-none focus:border-cyan-400"
                      dir="ltr"
                    />
                  </label>
                  <label className="block text-[11px] font-bold text-slate-300">
                    معرّف الحساب
                    <input
                      type="text"
                      autoComplete="off"
                      value={darbAccountIdInput}
                      onChange={(event) => setDarbAccountIdInput(event.target.value)}
                      placeholder="X-ACCOUNT-ID"
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl text-xs font-mono text-white outline-none focus:border-cyan-400"
                      dir="ltr"
                    />
                  </label>
                  <label className="block text-[11px] font-bold text-slate-300">
                    سر Webhook (اختياري)
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={darbWebhookSecretInput}
                      onChange={(event) => setDarbWebhookSecretInput(event.target.value)}
                      placeholder={darbSettings?.webhookSecretConfigured ? "سر محفوظ (اتركه كما هو)" : "يُستخدم عند تفعيل Webhook"}
                      className="mt-1.5 w-full px-3 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl text-xs text-white outline-none focus:border-cyan-400"
                      dir="ltr"
                    />
                  </label>
                </div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-[10px] text-slate-500 leading-relaxed">
                    تُرسل طلبات درب السبيل من Apps Script فقط؛ أدخل بيانات API هنا بعد نشر الخادم المركزي.
                  </p>
                  <button
                    type="submit"
                    disabled={isSavingDarbSettings}
                    className="shrink-0 px-4 py-2.5 bg-cyan-700 hover:bg-cyan-600 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <i className={`fa-solid ${isSavingDarbSettings ? "fa-spinner fa-spin" : "fa-floppy-disk"}`}></i>
                    {isSavingDarbSettings ? "جاري الحفظ..." : "حفظ إعدادات درب"}
                  </button>
                </div>
              </form>
            </div>

            {/* 3. SYSTEM LICENSE CODE */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-4 shadow-xl">
              <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
                <div className="w-8 h-8 rounded-lg bg-purple-500/20 text-purple-400 flex items-center justify-center text-sm">
                  <i className="fa-solid fa-fingerprint"></i>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">كود ترخيص المنظومة الرئيسي (System License Code)</h3>
                  <p className="text-[11px] text-slate-400">
                    كود التحقق والترخيص الموحد المخزن في شيت "الإعدادات وبيانات المنظومة"
                  </p>
                </div>
              </div>

              <form onSubmit={handleSaveSystemCode} className="space-y-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    كود المنظومة (System Code)
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={sysCodeInput}
                      onChange={(e) => setSysCodeInput(e.target.value)}
                      placeholder="RTG-2025-MASTER"
                      className="flex-1 px-3.5 py-2 bg-[#090d16] border border-slate-700 rounded-xl text-xs font-mono font-bold text-purple-300 outline-none focus:border-purple-400"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 bg-purple-600 hover:bg-purple-700 text-white font-bold rounded-xl text-xs flex items-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95"
                    >
                      <i className="fa-solid fa-floppy-disk"></i>
                      <span>حفظ ومزامنة الكود</span>
                    </button>
                  </div>
                </div>
              </form>
            </div>

            {/* 3. CHANGE ADMIN PASSWORD */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-4 shadow-xl">
              <div className="flex items-center gap-2.5 border-b border-slate-800 pb-3">
                <div className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center text-sm">
                  <i className="fa-solid fa-key"></i>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">تغيير كلمة مرور الإدارة (Master Admin Password)</h3>
                  <p className="text-[11px] text-slate-400">
                    تحفظ تجزئة كلمة المرور في خصائص الخادم المركزي، ولا تُكتب كلمة المرور في Google Sheets.
                  </p>
                </div>
              </div>

              <form onSubmit={handleChangePasswordSubmit} className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      كلمة المرور الحالية *
                    </label>
                    <input
                      type="password"
                      required
                      value={currPassInput}
                      onChange={(e) => setCurrPassInput(e.target.value)}
                      placeholder="كلمة المرور الحالية"
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      كلمة المرور الجديدة *
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassInput}
                      onChange={(e) => setNewPassInput(e.target.value)}
                      placeholder="كلمة مرور جديدة قوية"
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-300 mb-1">
                      تأكيد كلمة المرور *
                    </label>
                    <input
                      type="password"
                      required
                      value={confirmPassInput}
                      onChange={(e) => setConfirmPassInput(e.target.value)}
                      placeholder="تأكيد الجديدة"
                      className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full sm:w-auto px-5 bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-2 cursor-pointer shadow-md transition-all active:scale-95"
                >
                  <i className="fa-solid fa-lock"></i>
                  <span>حفظ كلمة المرور المشفّرة في الخادم المركزي</span>
                </button>
              </form>
            </div>

            {/* 4. GOOGLE SHEETS 3-SHEETS ARCHITECTURE VISUALIZER */}
            <div className="bg-[#121829] p-5 rounded-2xl border border-slate-800 space-y-3 text-xs text-slate-300 shadow-xl">
              <div className="font-bold text-white flex items-center gap-2 border-b border-slate-800 pb-2">
                <i className="fa-solid fa-table-cells text-emerald-400"></i>
                <span>هيكلية قاعدة البيانات السحابية في جدول Google Sheets (3 ورقات عمل رئيسية)</span>
              </div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                يقوم سكريبت الخادم المركزي بإنشاء وإدارة 3 ورقات عمل مستقلة في ملف جوجل شيت الخاص بك تلقائياً:
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div className="bg-[#090d16] p-3 rounded-xl border border-slate-800 space-y-1">
                  <div className="font-bold text-blue-400 flex items-center gap-1.5">
                    <i className="fa-solid fa-users text-xs"></i>
                    <span>1. ورقة "المشتركون"</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    تحتوي على بيانات المتاجر، المعرف ID، الكود، اسم المستخدم، كلمة المرور، الهاتف، الباقة، وتواريخ الصلاحية.
                  </p>
                </div>

                <div className="bg-[#090d16] p-3 rounded-xl border border-slate-800 space-y-1">
                  <div className="font-bold text-purple-400 flex items-center gap-1.5">
                    <i className="fa-solid fa-sliders text-xs"></i>
                    <span>2. ورقة "الإعدادات وبيانات المنظومة"</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    تحفظ كود المنظومة ورابط الخادم المركزي. تجزئة كلمة مرور الإدارة تحفظ في Script Properties.
                  </p>
                </div>

                <div className="bg-[#090d16] p-3 rounded-xl border border-slate-800 space-y-1">
                  <div className="font-bold text-[#c5834e] flex items-center gap-1.5">
                    <i className="fa-solid fa-gem text-xs"></i>
                    <span>3. ورقة "باقات وأسعار الاشتراكات"</span>
                  </div>
                  <p className="text-[10px] text-slate-400 leading-relaxed">
                    تحفظ باقات وأسعار المنظومة بالدينار الليبي، عدد الأشهر، الشارات المميزة، والمميزات التابعة لكل باقة.
                  </p>
                </div>
              </div>
            </div>

            {/* 5. GITHUB PAGES WHITE SCREEN RESOLUTION GUIDE */}
            <div className="bg-gradient-to-br from-emerald-950/40 to-slate-900 p-5 rounded-2xl border border-emerald-500/40 space-y-3.5 shadow-xl text-xs text-slate-200">
              <div className="flex items-center gap-2 border-b border-emerald-500/30 pb-2">
                <span className="w-7 h-7 rounded-lg bg-emerald-500/20 text-emerald-400 flex items-center justify-center text-sm font-bold">
                  <i className="fa-brands fa-github"></i>
                </span>
                <div>
                  <h4 className="font-bold text-white text-sm">حل مشكلة الشاشة البيضاء في GitHub Pages (تم الإصلاح 100%)</h4>
                  <span className="text-[11px] text-emerald-300">تم تضمين ملف 404.html وتجهيز GitHub Actions Workflow للنشر التلقائي</span>
                </div>
              </div>

              <div className="space-y-2 text-[11px] leading-relaxed text-slate-300">
                <p>
                  لضمان تشغيل الموقع وظهوره مباشرة بدون شاشة بيضاء على استضافة GitHub Pages، اتبع هذه الخطوة البسيطة لمرة واحدة:
                </p>
                <div className="bg-[#090d16]/90 p-3 rounded-xl border border-slate-800 space-y-1.5 font-sans">
                  <div className="flex items-start gap-2">
                    <span className="font-bold text-emerald-400">1.</span>
                    <span>افتح مستودعك على GitHub ثم اضغط على تبويب <strong>Settings (الإعدادات)</strong> في الأعلى.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="font-bold text-emerald-400">2.</span>
                    <span>من القائمة الجانبية اليسرى، اضغط على <strong>Pages</strong>.</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="font-bold text-emerald-400">3.</span>
                    <span>تحت عنوان <strong>Build and deployment</strong>، غيّر خيار <strong>Source</strong> من <em>"Deploy from a branch"</em> إلى:</span>
                  </div>
                  <div className="mr-5 p-2 bg-emerald-900/30 border border-emerald-500/40 rounded-lg text-emerald-300 font-bold flex items-center gap-2">
                    <i className="fa-solid fa-bolt"></i>
                    <span>اختر: GitHub Actions</span>
                  </div>
                  <div className="flex items-start gap-2">
                    <span className="font-bold text-emerald-400">4.</span>
                    <span>بمجرد اختيار GitHub Actions، سيعمل ملف النشر الآلي <code className="text-[#c5834e] font-mono">.github/workflows/deploy.yml</code> ويصبح موقعك يعمل مباشرة وفوراً!</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ======================= MODAL: ADD STORE ======================= */}
      {isAddOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-fadeInUp">
          <div className="bg-[#121829] rounded-2xl border border-slate-800 p-5 w-full max-w-lg shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center">
                  <i className="fa-solid fa-store"></i>
                </div>
                <h3 className="text-sm font-bold text-white">تسجيل متجر جديد في المنظومة</h3>
              </div>
              <button
                onClick={() => setIsAddOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitAdd} className="space-y-3.5">
              {/* Store Name */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  اسم المتجر *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={newStoreName}
                  onChange={(e) => setNewStoreName(e.target.value)}
                  placeholder="مثال: متجر النور للإلكترونيات"
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              {/* Store Code / License Key */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  كود الترخيص / كود المتجر *
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={newStoreCode}
                    onChange={(e) => setNewStoreCode(e.target.value.toUpperCase())}
                    placeholder="مثال: RTG-8821"
                    className="flex-1 px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-[#c5834e]"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const code = generateRandomCode();
                      setNewStoreCode(code);
                      setNewUsername(`store_${code.toLowerCase().replace("-", "")}`);
                    }}
                    className="px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-lg text-xs font-bold border border-slate-700 cursor-pointer"
                  >
                    توليد كود
                  </button>
                </div>
              </div>

              {/* Username & Password */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    اسم المستخدم للدخول *
                  </label>
                  <input
                    type="text"
                    required
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="username"
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    كلمة المرور *
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      placeholder="password"
                      className="w-full pr-3 pl-8 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-[#c5834e]"
                    />
                    <button
                      type="button"
                      onClick={() => setNewPassword(generateRandomPassword())}
                      title="توليد كلمة سر جديدة"
                      className="absolute left-2 top-2 text-slate-400 hover:text-[#c5834e] text-xs cursor-pointer"
                    >
                      <i className="fa-solid fa-wand-magic-sparkles"></i>
                    </button>
                  </div>
                </div>
              </div>

              {/* Phone */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  رقم هاتف المتجر / واتساب
                </label>
                <input
                  type="text"
                  value={newPhone}
                  onChange={(e) => setNewPhone(e.target.value)}
                  placeholder="091XXXXXXX"
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              {/* Plan & Dates */}
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    نوع الباقة *
                  </label>
                  <select
                    value={newPlan}
                    onChange={(e) =>
                      handlePlanChange(e.target.value as "تجريبي" | "شهري" | "سنوي" | "دائم VIP")
                    }
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e] cursor-pointer"
                  >
                    <option value="تجريبي">شهر تجريبي</option>
                    <option value="شهري">اشتراك شهري</option>
                    <option value="سنوي">اشتراك سنوي</option>
                    <option value="دائم VIP">دائم VIP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    تاريخ البدء *
                  </label>
                  <input
                    type="date"
                    required
                    value={newStartDate}
                    onChange={(e) => setNewStartDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    تاريخ الانتهاء *
                  </label>
                  <input
                    type="date"
                    required
                    value={newEndDate}
                    onChange={(e) => setNewEndDate(e.target.value)}
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  ملاحظات
                </label>
                <input
                  type="text"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="أي تفاصيل عن الدفع أو المتجر..."
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="submit"
                  disabled={isAddingStore}
                  className="bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95 disabled:opacity-50"
                >
                  <i className={`fa-solid ${isAddingStore ? "fa-spinner fa-spin" : "fa-check"}`}></i>
                  {isAddingStore ? "جاري إنشاء ملف المتجر..." : "إنشاء المتجر وربطه"}
                </button>
                <button
                  type="button"
                  onClick={() => setIsAddOpen(false)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl text-xs border border-slate-700 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: EDIT STORE ======================= */}
      {editingStore && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[60] flex items-center justify-center p-4 animate-fadeInUp">
          <div className="bg-[#121829] rounded-2xl border border-slate-800 p-5 w-full max-w-lg shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center">
                  <i className="fa-solid fa-pen-to-square"></i>
                </div>
                <h3 className="text-sm font-bold text-white">تعديل بيانات المتجر: {editingStore.storeName}</h3>
              </div>
              <button
                onClick={() => setEditingStore(null)}
                className="text-slate-400 hover:text-white cursor-pointer p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSubmitEdit} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  اسم المتجر *
                </label>
                <input
                  type="text"
                  required
                  value={editingStore.storeName}
                  onChange={(e) => setEditingStore({ ...editingStore, storeName: e.target.value })}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  كود الترخيص *
                </label>
                <input
                  type="text"
                  required
                  value={editingStore.storeCode}
                  onChange={(e) => setEditingStore({ ...editingStore, storeCode: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    اسم المستخدم *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingStore.username}
                    onChange={(e) => setEditingStore({ ...editingStore, username: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    كلمة المرور *
                  </label>
                  <input
                    type="text"
                    required
                    value={editingStore.password}
                    onChange={(e) => setEditingStore({ ...editingStore, password: e.target.value })}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono font-bold text-white outline-none focus:border-[#c5834e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  رقم الهاتف
                </label>
                <input
                  type="text"
                  value={editingStore.phone}
                  onChange={(e) => setEditingStore({ ...editingStore, phone: e.target.value })}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    نوع الباقة
                  </label>
                  <select
                    value={editingStore.plan}
                    onChange={(e) =>
                      setEditingStore({
                        ...editingStore,
                        plan: e.target.value as "تجريبي" | "شهري" | "سنوي" | "دائم VIP",
                      })
                    }
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e] cursor-pointer"
                  >
                    <option value="تجريبي">شهر تجريبي</option>
                    <option value="شهري">اشتراك شهري</option>
                    <option value="سنوي">اشتراك سنوي</option>
                    <option value="دائم VIP">دائم VIP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    تاريخ البدء
                  </label>
                  <input
                    type="date"
                    value={editingStore.startDate}
                    onChange={(e) => setEditingStore({ ...editingStore, startDate: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    تاريخ الانتهاء
                  </label>
                  <input
                    type="date"
                    value={editingStore.endDate}
                    onChange={(e) => setEditingStore({ ...editingStore, endDate: e.target.value })}
                    className="w-full px-2.5 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  حالة الاشتراك
                </label>
                <select
                  value={editingStore.status}
                  onChange={(e) =>
                    setEditingStore({
                      ...editingStore,
                      status: e.target.value as "نشط" | "منتهي الصلاحية" | "معلق",
                    })
                  }
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e] cursor-pointer"
                >
                  <option value="نشط">نشط</option>
                  <option value="منتهي الصلاحية">منتهي الصلاحية</option>
                  <option value="معلق">معلق / موقوف</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  ملاحظات
                </label>
                <input
                  type="text"
                  value={editingStore.notes || ""}
                  onChange={(e) => setEditingStore({ ...editingStore, notes: e.target.value })}
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="submit"
                  className="bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95"
                >
                  <i className="fa-solid fa-floppy-disk"></i> حفظ التعديلات
                </button>
                <button
                  type="button"
                  onClick={() => setEditingStore(null)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl text-xs border border-slate-700 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {resetPasswordStore && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[80] flex items-center justify-center p-4 animate-fadeInUp">
          <form
            onSubmit={handleResetStorePassword}
            className="bg-[#121829] rounded-2xl border border-slate-800 p-5 w-full max-w-md shadow-2xl space-y-4"
          >
            <div className="flex items-center gap-3 border-b border-slate-800 pb-3">
              <div className="w-9 h-9 rounded-xl bg-blue-500/10 text-blue-300 flex items-center justify-center">
                <i className="fa-solid fa-key"></i>
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">إعادة تعيين كلمة المرور</h3>
                <p className="text-[11px] text-slate-400">{resetPasswordStore.storeName} · {resetPasswordStore.storeCode}</p>
              </div>
            </div>
            <label className="block text-[11px] font-bold text-slate-300">
              كلمة المرور الجديدة
              <div className="flex gap-2 mt-1.5">
                <input
                  type="text"
                  required
                  minLength={5}
                  autoFocus
                  readOnly={resetPasswordSaved}
                  value={resetPasswordInput}
                  onChange={(event) => setResetPasswordInput(event.target.value)}
                  placeholder="اكتب كلمة مرور جديدة"
                  className="flex-1 px-3 py-2.5 bg-[#090d16] border border-slate-700 rounded-xl text-sm font-mono text-white outline-none focus:border-[#c5834e]"
                />
                <button
                  type="button"
                  disabled={resetPasswordSaved}
                  onClick={() => setResetPasswordInput(generateRandomPassword())}
                  className="px-3 bg-slate-800 hover:bg-slate-700 rounded-xl text-[#c5834e] cursor-pointer disabled:opacity-40"
                  title="توليد كلمة مرور"
                >
                  <i className="fa-solid fa-wand-magic-sparkles"></i>
                </button>
              </div>
            </label>
            <p className="text-[11px] text-amber-200/80 leading-relaxed">
              {resetPasswordSaved
                ? "تم الحفظ. انسخ كلمة المرور الجديدة الآن؛ لا يمكن استرجاعها من الجدول."
                : "بعد الحفظ تُنهى الجلسة المفتوحة. احتفظ بكلمة المرور الجديدة وأرسلها لصاحب المتجر؛ لا يمكن استرجاعها من الجدول."}
            </p>
            <div className="flex gap-2">
              {resetPasswordSaved ? (
                <button
                  type="button"
                  onClick={() => {
                    handleCopyCredentials({ ...resetPasswordStore, password: resetPasswordInput });
                    setResetPasswordStore(null);
                    setResetPasswordInput("");
                    setResetPasswordSaved(false);
                  }}
                  className="flex-1 py-2.5 bg-emerald-700 hover:bg-emerald-600 rounded-xl text-xs font-bold text-white cursor-pointer"
                >
                  <i className="fa-solid fa-copy ml-1.5"></i> نسخ كلمة المرور وإغلاق
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={isResettingStorePassword}
                  className="flex-1 py-2.5 bg-[#c5834e] hover:bg-[#a6632f] rounded-xl text-xs font-bold text-white disabled:opacity-50 cursor-pointer"
                >
                  {isResettingStorePassword ? "جاري الحفظ..." : "حفظ كلمة المرور الجديدة"}
                </button>
              )}
              <button
                type="button"
                onClick={() => { setResetPasswordStore(null); setResetPasswordInput(""); setResetPasswordSaved(false); }}
                className="px-4 py-2.5 bg-slate-800 hover:bg-slate-700 rounded-xl text-xs font-bold text-slate-300 cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ======================= MODAL: ADD / EDIT SUBSCRIPTION PLAN ======================= */}
      {isPlanModalOpen && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-fadeInUp">
          <div className="bg-[#121829] rounded-2xl border border-slate-800 p-5 w-full max-w-md shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-[#c5834e]/20 text-[#c5834e] flex items-center justify-center">
                  <i className="fa-solid fa-gem"></i>
                </div>
                <h3 className="text-sm font-bold text-white">
                  {editingPlan ? "تعديل باقة اشتراك" : "إضافة باقة اشتراك جديدة"}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsPlanModalOpen(false)}
                className="text-slate-400 hover:text-white cursor-pointer p-1"
              >
                <i className="fa-solid fa-xmark"></i>
              </button>
            </div>

            <form onSubmit={handleSavePlanSubmit} className="space-y-3.5">
              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  اسم الباقة *
                </label>
                <input
                  type="text"
                  required
                  value={planNameInput}
                  onChange={(e) => setPlanNameInput(e.target.value)}
                  placeholder="مثال: الباقة الشهرية، الباقة السنوية، باقة VIP"
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    مدة الباقة (بالأشهر) *
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="60"
                    required
                    value={planMonthsInput}
                    onChange={(e) => setPlanMonthsInput(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-white outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    السعر الحالي (د.ل) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    required
                    value={planPriceInput}
                    onChange={(e) => setPlanPriceInput(Number(e.target.value))}
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-emerald-400 font-bold outline-none focus:border-[#c5834e]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    السعر قبل الخصم (اختياري)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.5"
                    value={planOriginalPriceInput}
                    onChange={(e) => setPlanOriginalPriceInput(e.target.value)}
                    placeholder="مثال: 60"
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs font-mono text-slate-400 outline-none focus:border-[#c5834e]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    شارة مميزة (Badge)
                  </label>
                  <input
                    type="text"
                    value={planBadgeInput}
                    onChange={(e) => setPlanBadgeInput(e.target.value)}
                    placeholder="مثال: الأكثر طلباً، خصم 20%"
                    className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-300 mb-1">
                  مميزات الباقة (اكتب كل ميزة في سطر منفصل)
                </label>
                <textarea
                  rows={4}
                  value={planFeaturesInput}
                  onChange={(e) => setPlanFeaturesInput(e.target.value)}
                  placeholder="كاشير بيع سريع ومباشر&#10;إدارة المخزون والتنبيه بالنواقص&#10;مزامنة سحابية لحظية 24/7"
                  className="w-full px-3 py-2 bg-[#090d16] border border-slate-700 rounded-lg text-xs text-white outline-none focus:border-[#c5834e] leading-relaxed resize-none"
                ></textarea>
                <p className="text-[10px] text-slate-500 mt-1">
                  كل سطر سيمثل نقطة ميزة بعلامة صح أمام المشترك في الشاشة الرئيسية.
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="submit"
                  className="bg-[#c5834e] hover:bg-[#a6632f] text-white font-bold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer shadow-md transition-all active:scale-95"
                >
                  <i className="fa-solid fa-floppy-disk"></i>
                  <span>حفظ الباقة والمزامنة</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlanModalOpen(false)}
                  className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl text-xs border border-slate-700 cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ======================= MODAL: DELETE CONFIRM SUBSCRIBER ======================= */}
      {deleteConfirmId && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-fadeInUp">
          <div className="bg-[#121829] rounded-2xl border border-rose-500/30 p-5 w-full max-w-sm text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto text-xl">
              <i className="fa-solid fa-triangle-exclamation"></i>
            </div>
            <h3 className="text-sm font-bold text-white">تأكيد حذف المتجر؟</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              هل أنت متأكد من رغبتك في إزالة هذا المتجر نهائياً من سجل المشتركين؟ لن يتمكن من تسجيل الدخول بعد الآن وسيتم حذفه من ملف جوجل شيت الرئيسي.
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                onClick={() => {
                  const targetSub = subscribers.find((s) => s.id === deleteConfirmId);
                  onDeleteSubscriber(deleteConfirmId, targetSub?.storeCode, targetSub?.username);
                  setDeleteConfirmId(null);
                  showToast("تم حذف المتجر بنجاح من المنظومة وقاعدة البيانات", "info");
                }}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold py-2 rounded-xl text-xs cursor-pointer shadow-md"
              >
                نعم، احذف نهائياً
              </button>
              <button
                onClick={() => setDeleteConfirmId(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2 rounded-xl text-xs border border-slate-700 cursor-pointer"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================= MODAL: DELETE CONFIRM PLAN ======================= */}
      {planToDelete && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[70] flex items-center justify-center p-4 animate-fadeInUp">
          <div className="bg-[#181c22] rounded-2xl border border-rose-500/40 p-5 w-full max-w-sm text-center space-y-4 shadow-2xl">
            <div className="w-12 h-12 rounded-full bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto text-xl">
              <i className="fa-solid fa-trash-can"></i>
            </div>
            <h3 className="text-sm font-bold text-white">تأكيد حذف باقة الاشتراك؟</h3>
            <p className="text-xs text-slate-300 leading-relaxed">
              هل أنت متأكد من رغبتك في حذف باقة <span className="font-bold text-[#c57b42]">"{planToDelete.name}"</span>؟
              <br />
              <span className="text-[11px] text-slate-400 mt-1 inline-block">سيتم حذفها فوراً من الباقات والشاشة الرئيسية وتحديث السحابة.</span>
            </p>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => executeDeletePlan(planToDelete)}
                className="bg-rose-600 hover:bg-rose-700 text-white font-bold py-2.5 rounded-xl text-xs cursor-pointer shadow-md transition-all active:scale-95"
              >
                نعم، احذف الباقة
              </button>
              <button
                type="button"
                onClick={() => setPlanToDelete(null)}
                className="bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold py-2.5 rounded-xl text-xs border border-slate-700 cursor-pointer transition-colors"
              >
                تراجع
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
