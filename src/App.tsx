import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Product,
  ProductsMap,
  Order,
  Debt,
  Expense,
  ExpenseCategory,
  DailyClosing,
  OutboxOperation,
  OutboxOperationType,
  CloudHealthState,
  ToastMessage,
  ActiveTab,
  StoreSubscriber,
  SubscriptionPlan,
  StoreUser,
  UserSession,
} from "./types";
import { INITIAL_PRODUCTS, INITIAL_ORDERS, INITIAL_DEBTS } from "./data/initialData";
import {
  loadSubscribers,
  saveSubscribers,
  loadAdminPassword,
  saveAdminPassword,
  loadMasterScriptUrl,
  saveMasterScriptUrl,
  loadSubscriptionPlans,
  saveSubscriptionPlans,
  getSystemCode,
  setSystemCode,
} from "./data/initialStores";
import {
  syncStoreFromCloud,
  cloudCheckHealth,
  cloudGetDailyClosings,
  cloudAddOrder,
  cloudUpdateOrderStatus,
  cloudRefundOrder,
  cloudSaveProduct,
  cloudDeleteProduct,
  cloudRestockProduct,
  cloudUpdateProductPrice,
  cloudSaveDebt,
  cloudDeleteDebt,
  cloudAddExpense,
  cloudUpdateExpense,
  cloudCloseDay,
  cloudReopenDay,
  cloudSaveSubscriber,
  cloudAdminLoginAsStore,
  cloudDeleteSubscriber,
  normalizeScriptUrl,
  cloudGetSubscribers,
  cloudGetMasterConfig,
  cloudCreateDarbShipment,
  cloudDeleteDarbDelivery,
  cloudGetDarbDeliveries,
  cloudGetDarbServices,
  cloudLogoutStoreSession,
  VerifiedCloudResult,
} from "./services/cloudService";
import { QuickDarbQrModal } from "./components/QuickDarbQrModal";
import { DarbDeliveryRecord } from "./types";
import {
  applyExpenseUpdate,
  extractDateYMD,
  getLocalDateYMD,
  isUserBusinessDayClosed,
} from "./services/financialHelper";
import {
  generateTransactionId,
  loadOutboxQueue,
  saveOutboxQueue,
  enqueueOutboxOperation,
  removeOutboxOperation,
} from "./services/syncQueueService";
import { soundFx } from "./services/soundEffects";
import { motion, AnimatePresence } from "motion/react";
import { RtgLogo } from "./components/RtgLogo";
import { ToastContainer } from "./components/ToastContainer";
import { SplashScreen } from "./components/SplashScreen";
import { LandingScreen } from "./components/LandingScreen";
import { LoginModal } from "./components/LoginModal";
import { RegisterModal } from "./components/RegisterModal";
import { PosCashier } from "./components/PosCashier";
const DeliveryPage = React.lazy(() => import("./components/DeliveryPage").then((m) => ({ default: m.DeliveryPage })));
const OrdersList = React.lazy(() => import("./components/OrdersList").then((m) => ({ default: m.OrdersList })));
const InventoryManager = React.lazy(() => import("./components/InventoryManager").then((m) => ({ default: m.InventoryManager })));
const DashboardReports = React.lazy(() => import("./components/DashboardReports").then((m) => ({ default: m.DashboardReports })));
const DailyClosingReports = React.lazy(() => import("./components/DailyClosingReports").then((m) => ({ default: m.DailyClosingReports })));
const DebtsTracker = React.lazy(() => import("./components/DebtsTracker").then((m) => ({ default: m.DebtsTracker })));
const UsersManagement = React.lazy(() => import("./components/UsersManagement").then((m) => ({ default: m.UsersManagement })));
import { PrintModal } from "./components/PrintModal";
import { ReturnModal } from "./components/ReturnModal";
import { LogoutModal } from "./components/LogoutModal";
const AdminDashboard = React.lazy(() => import("./components/AdminDashboard").then((m) => ({ default: m.AdminDashboard })));
import { AdminLoginModal } from "./components/AdminLoginModal";
import { DocumentViewerModal } from "./components/DocumentViewerModal";

const STORAGE_KEYS = {
  PRODUCTS: "rtg_offline_products_v2",
  ORDERS: "rtg_offline_orders_v2",
  DEBTS: "rtg_offline_debts_v2",
  EXPENSES: "rtg_offline_expenses_v1",
  CLOSINGS: "rtg_daily_closings_v1",
  STORE_CACHE_PREFIX: "rtg_store_cache_",
  LICENSE_KEY: "rtg_license_key",
  SCRIPT_URL: "rtg_script_url",
  SHOP_NAME: "rtg_shop_name",
  THEME: "rtg_theme_mode",
  USERS: "rtg_store_users",
  SESSION: "rtg_user_session",
};

function getClosingMergeKey(c: DailyClosing): string {
  if (c.id && c.id.trim()) return c.id.trim();
  const role = c.closedByRole || "admin";
  const acc = (c.closedByAccount || c.closedByName || role).trim().toLowerCase();
  return `CLOSE-${c.date}__${role}__${acc}`;
}

export default function App() {
  // App view state
  const [screen, setScreen] = useState<"splash" | "landing" | "app" | "admin">("splash");
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [isRegisterOpen, setIsRegisterOpen] = useState(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState(false);
  const [isInitialLoginLoading, setIsInitialLoginLoading] = useState(false);
  const [isCreatingDeliveryOrder, setIsCreatingDeliveryOrder] = useState(false);
  const [postOrderQrDelivery, setPostOrderQrDelivery] = useState<DarbDeliveryRecord | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>("pos");

  // Subscribers and Admin State
  const [subscribers, setSubscribers] = useState<StoreSubscriber[]>(() => loadSubscribers());
  const [adminPassword, setAdminPassword] = useState<string>(() => loadAdminPassword());
  const [masterScriptUrl, setMasterScriptUrl] = useState<string>(() => loadMasterScriptUrl());
  const [subscriptionPlans, setSubscriptionPlans] = useState<SubscriptionPlan[]>(() => loadSubscriptionPlans());
  const [systemCode, setSystemCodeState] = useState<string>(() => getSystemCode());

  useEffect(() => {
    saveSubscribers(subscribers);
  }, [subscribers]);

  // Synchronize with Master Central Cloud on startup for all devices & new phones
  useEffect(() => {
    const url = masterScriptUrl ? masterScriptUrl.trim() : "";
    if (url) {
      cloudGetSubscribers(url)
        .then((cloudStores) => {
          if (cloudStores && Array.isArray(cloudStores) && cloudStores.length > 0) {
            setSubscribers(cloudStores);
            saveSubscribers(cloudStores);
          }
        })
        .catch(() => {});

      cloudGetMasterConfig(url)
        .then((config) => {
          if (config?.plans && Array.isArray(config.plans) && config.plans.length > 0) {
            setSubscriptionPlans(config.plans);
            saveSubscriptionPlans(config.plans);
          }
          if (config?.settings?.systemCode) {
            setSystemCodeState(config.settings.systemCode);
            setSystemCode(config.settings.systemCode);
          }
        })
        .catch(() => {});
    }
  }, [masterScriptUrl]);

  const handleAddSubscriber = async (
    sub: StoreSubscriber
  ): Promise<{ success: boolean; message?: string; sheetId?: string }> => {
    const url = masterScriptUrl.trim();
    if (!url) return { success: false, message: "احفظ رابط الخادم المركزي أولاً حتى ينشئ ملف المتجر تلقائياً" };
    const result = await cloudSaveSubscriber(url, sub);
    if (!result.success) return result;

    const savedStore: StoreSubscriber = {
      ...sub,
      password: "",
      cloudUrl: "",
      sheetId: result.store?.sheetId || sub.sheetId,
    };
    setSubscribers((prev) => [savedStore, ...prev]);
    return { success: true, message: result.message, sheetId: savedStore.sheetId };
  };

  const handleUpdateSubscriber = (id: string, updated: StoreSubscriber) => {
    setSubscribers((prev) => prev.map((s) => (s.id === id ? updated : s)));
    if (masterScriptUrl) {
      cloudSaveSubscriber(masterScriptUrl, updated).catch(() => {});
    }
  };

  const handleDeleteSubscriber = (id: string, storeCode?: string, username?: string) => {
    const subToDelete = subscribers.find(
      (s) => s.id === id || (storeCode && s.storeCode === storeCode)
    );
    const finalCode = storeCode || subToDelete?.storeCode || id;
    const finalUser = username || subToDelete?.username || "";

    setSubscribers((prev) =>
      prev.filter((s) => s.id !== id && (!finalCode || s.storeCode !== finalCode))
    );

    if (masterScriptUrl) {
      cloudDeleteSubscriber(masterScriptUrl, finalCode, id, finalUser).catch(() => {});
    }

    // If currently logged into this store, logout cleanly
    const currentStoreCode = localStorage.getItem(STORAGE_KEYS.LICENSE_KEY);
    if (currentStoreCode && (currentStoreCode === finalCode || currentStoreCode === id)) {
      handleConfirmLogout();
    }
  };

  const handleChangeAdminPassword = (newPass: string) => {
    setAdminPassword(newPass);
    saveAdminPassword(newPass);
  };

  const handleSaveMasterScriptUrl = (url: string) => {
    setMasterScriptUrl(url);
    saveMasterScriptUrl(url);
  };

  // Login as store from Admin Panel
  const handleLoginAsStore = async (sub: StoreSubscriber) => {
    const rawUrl = masterScriptUrl;
    const finalUrl = rawUrl ? normalizeScriptUrl(rawUrl).url : "";
    if (!finalUrl) {
      showToast("احفظ رابط الخادم المركزي أولاً لتسجيل دخول الدعم", "error");
      return;
    }
    const supportSession = await cloudAdminLoginAsStore(finalUrl, sub.storeCode);
    if (!supportSession.success || !supportSession.sessionToken) {
      showToast(supportSession.message || "تعذر فتح جلسة دعم لهذا المتجر", "error");
      return;
    }
    localStorage.setItem(STORAGE_KEYS.LICENSE_KEY, sub.storeCode);
    localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, finalUrl);
    localStorage.setItem(STORAGE_KEYS.SHOP_NAME, sub.storeName);

    const adminSession: UserSession = {
      role: "admin",
      userTitle: "المالك / المدير العام",
      username: sub.username,
      permissions: ["pos", "orders", "inventory", "dashboard", "debts"],
      loginAt: new Date().toISOString(),
      sessionToken: supportSession.sessionToken,
      sessionExpiresAt: supportSession.sessionExpiresAt,
    };
    localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(adminSession));
    setCurrentUser(adminSession);
    setActiveTab("pos");

    setStoreKey(sub.storeCode);
    setOutboxQueue(loadOutboxQueue(sub.storeCode));
    try {
      const cachedRaw = localStorage.getItem(STORAGE_KEYS.STORE_CACHE_PREFIX + sub.storeCode);
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Array.isArray(cached.expenses)) setExpenses(cached.expenses);
        if (Array.isArray(cached.dailyClosings)) setDailyClosings(cached.dailyClosings);
      }
    } catch {}

    setApiUrl(finalUrl);
    setShopName(sub.storeName);
    setIsDemoMode(false);
    setScreen("app");
    showToast(`✓ تم الانتقال المباشر لمتجر "${sub.storeName}"`, "success");

    // Auto sync store data if cloud URL available
    if (finalUrl) {
      setIsSyncing(true);
      try {
        const cloudData = await syncStoreFromCloud(finalUrl, adminSession);
        if (cloudData && cloudData.success) {
          if (cloudData.products) setProducts(cloudData.products);
          if (cloudData.orders) setOrders(cloudData.orders);
          if (cloudData.debts) setDebts(cloudData.debts);
          if (cloudData.expenses) setExpenses(cloudData.expenses);
          if (cloudData.dailyClosings) setDailyClosings(cloudData.dailyClosings);
          if (cloudData.users && Array.isArray(cloudData.users)) {
            setUsers(cloudData.users);
          }
          const pCount = cloudData.products ? Object.keys(cloudData.products).length : 0;
          showToast(`✓ تم جلب بيانات المتجر بنجاح (${pCount} منتج)`, "success");
        }
      } catch {
        // handled
      } finally {
        setIsSyncing(false);
      }
    }
  };

  // Shop & API credentials
  const [apiUrl, setApiUrl] = useState<string>("");
  const [shopName, setShopName] = useState<string>("RTG-SYSTEM");
  const [isDemoMode, setIsDemoMode] = useState<boolean>(false);
  const [isSyncing, setIsSyncing] = useState<boolean>(false);
  const [notifOpen, setNotifOpen] = useState<boolean>(false);
  const [notifDismissedAt, setNotifDismissedAt] = useState<number>(() => {
    try {
      return Number(localStorage.getItem("rtg_notif_seen_at") || "0") || 0;
    } catch {
      return 0;
    }
  });
  const [deliveryCount, setDeliveryCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem("rtg_darb_deliveries_cache");
      const parsed = raw ? JSON.parse(raw) : [];
      if (Array.isArray(parsed) && parsed.length > 0) return parsed.length;
    } catch {}
    return 0;
  });

  // Theme - loaded properly from storage (6 modes cycle)
  type AppTheme = "light" | "warm" | "dark" | "navy" | "contrast" | "brand";
  const [theme, setTheme] = useState<AppTheme>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.THEME) as AppTheme | null;
    if (saved && ["light", "warm", "dark", "navy", "contrast", "brand"].includes(saved)) return saved;
    return "dark";
  });

  // Main Entities - Clean initial state: no fake data loaded unless explicit demo mode!
  const [products, setProducts] = useState<ProductsMap>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.PRODUCTS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      } catch {
        // fallback
      }
    }
    return {};
  });

  const [orders, setOrders] = useState<Order[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.ORDERS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed.map((user) => ({ ...user, password: "" }));
      } catch {
        // fallback
      }
    }
    return [];
  });

  const [debts, setDebts] = useState<Debt[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.DEBTS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {
        // fallback
      }
    }
    return [];
  });

  const [expenses, setExpenses] = useState<Expense[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.EXPENSES);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return [];
  });

  const [dailyClosings, setDailyClosings] = useState<DailyClosing[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.CLOSINGS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return [];
  });

  const [storeKey, setStoreKey] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEYS.LICENSE_KEY) || "default";
  });

  const [outboxQueue, setOutboxQueue] = useState<OutboxOperation[]>(() =>
    loadOutboxQueue(localStorage.getItem(STORAGE_KEYS.LICENSE_KEY) || "default")
  );
  const outboxQueueRef = useRef<OutboxOperation[]>(outboxQueue);
  useEffect(() => {
    outboxQueueRef.current = outboxQueue;
    saveOutboxQueue(storeKey, outboxQueue);
  }, [outboxQueue, storeKey]);

  const [cloudHealth, setCloudHealth] = useState<CloudHealthState>(() => ({
    status:
      typeof navigator !== "undefined" && !navigator.onLine
        ? "offline"
        : loadOutboxQueue(localStorage.getItem(STORAGE_KEYS.LICENSE_KEY) || "default").length > 0
        ? "pending"
        : "online",
    browserOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
    cloudReachable: typeof navigator !== "undefined" ? navigator.onLine : true,
    pendingCount: loadOutboxQueue(localStorage.getItem(STORAGE_KEYS.LICENSE_KEY) || "default").length,
  }));

  // Store Users & Session State for RBAC
  const [users, setUsers] = useState<StoreUser[]>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.USERS);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) return parsed;
      } catch {}
    }
    return [];
  });

  const [currentUser, setCurrentUser] = useState<UserSession | null>(() => {
    const saved = localStorage.getItem(STORAGE_KEYS.SESSION);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") return parsed;
      } catch {}
    }
    return null;
  });
  const currentUserRef = useRef<UserSession | null>(currentUser);
  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);
  const [isRefreshingClosings, setIsRefreshingClosings] = useState<boolean>(false);

  // Toasts
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Modals
  const [printOrder, setPrintOrder] = useState<Order | null>(null);
  const [returnInvoiceId, setReturnInvoiceId] = useState<string | null>(null);
  const [isLogoutOpen, setIsLogoutOpen] = useState(false);

  // Toast Helper
  const showToast = useCallback(
    (message: string, type: "success" | "error" | "info" = "success", duration = 3500) => {
      const id = Date.now().toString() + Math.random().toString(36).slice(2, 6);
      setToasts((prev) => [...prev, { id, message, type }]);

      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    },
    []
  );

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  };

  // Sync state to local storage
  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.PRODUCTS, JSON.stringify(products));
  }, [products]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.ORDERS, JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.DEBTS, JSON.stringify(debts));
  }, [debts]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.EXPENSES, JSON.stringify(expenses));
  }, [expenses]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.CLOSINGS, JSON.stringify(dailyClosings));
  }, [dailyClosings]);

  useEffect(() => {
    localStorage.setItem(
      STORAGE_KEYS.USERS,
      JSON.stringify(users.map((user) => ({ ...user, password: "" })))
    );
  }, [users]);

  useEffect(() => {
    if (currentUser) {
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(currentUser));
    } else {
      localStorage.removeItem(STORAGE_KEYS.SESSION);
    }
  }, [currentUser]);

  // Load Saved Theme and License on mount
  useEffect(() => {
    const savedTheme = (localStorage.getItem(STORAGE_KEYS.THEME) as AppTheme) || "dark";
    const validTheme: AppTheme = ["light", "warm", "dark", "navy", "contrast", "brand"].includes(savedTheme) ? savedTheme : "dark";
    setTheme(validTheme);

    const savedKey = localStorage.getItem(STORAGE_KEYS.LICENSE_KEY);
    const savedUrl = localStorage.getItem(STORAGE_KEYS.SCRIPT_URL);
    const savedShop = localStorage.getItem(STORAGE_KEYS.SHOP_NAME);

    if (savedKey && savedUrl) {
      setApiUrl(savedUrl);
      if (savedShop) setShopName(savedShop);
    }
  }, []);

  // Global crisp click sound for every button across the app (debounced in soundFx)
  useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const btn = target.closest('button, [role="button"]') as HTMLElement | null;
      if (!btn) return;
      if (btn.getAttribute("data-no-global-click") === "true") return;
      if ((btn as HTMLButtonElement).disabled || btn.getAttribute("aria-disabled") === "true") return;
      soundFx.playClick();
    };
    document.addEventListener("click", handleGlobalClick, true);
    return () => document.removeEventListener("click", handleGlobalClick, true);
  }, []);

  // Keep unified deliveryCount synced across tabs and updates
  useEffect(() => {
    const syncCount = (ev?: Event) => {
      const custom = ev as CustomEvent<number> | undefined;
      if (typeof custom?.detail === "number") {
        setDeliveryCount(custom.detail);
        return;
      }
      try {
        const raw = localStorage.getItem("rtg_darb_deliveries_cache");
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
          setDeliveryCount(parsed.length);
          return;
        }
      } catch {}
      setDeliveryCount(orders.filter((o) => o.deliveryType === "توصيل").length);
    };
    window.addEventListener("rtg:deliveries-updated", syncCount);
    window.addEventListener("storage", syncCount);
    return () => {
      window.removeEventListener("rtg:deliveries-updated", syncCount);
      window.removeEventListener("storage", syncCount);
    };
  }, [orders]);

  // Apply theme dynamically to root document element and localStorage
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute("data-theme", theme);
    const isLightBase = theme === "light" || theme === "warm";
    if (isLightBase) {
      root.classList.remove("dark");
      root.classList.add("light");
      document.body.classList.remove("dark");
      document.body.classList.add("light-mode");
    } else {
      root.classList.remove("light");
      root.classList.add("dark");
      document.body.classList.remove("light-mode");
      document.body.classList.add("dark");
    }
    localStorage.setItem(STORAGE_KEYS.THEME, theme);
  }, [theme]);

  const THEME_ORDER: AppTheme[] = ["light", "warm", "dark", "navy", "contrast", "brand"];
  const THEME_META: Record<AppTheme, { label: string; icon: string; color: string }> = {
    light: { label: "صباحي", icon: "fa-sun", color: "text-amber-500" },
    warm: { label: "دافئ", icon: "fa-mug-hot", color: "text-orange-600" },
    dark: { label: "مظلم", icon: "fa-moon", color: "text-indigo-400" },
    navy: { label: "كحلي ليلي", icon: "fa-star", color: "text-sky-400" },
    contrast: { label: "تباين عالي", icon: "fa-circle-half-stroke", color: "text-white" },
    brand: { label: "ألوان الشعار", icon: "fa-gem", color: "text-[#e0a36e]" },
  };

  const toggleTheme = () => {
    setTheme((prev) => {
      const idx = THEME_ORDER.indexOf(prev);
      return THEME_ORDER[(idx + 1) % THEME_ORDER.length];
    });
  };

  // Splash complete callback
  const handleSplashComplete = () => {
    const savedKey = localStorage.getItem(STORAGE_KEYS.LICENSE_KEY);
    if (savedKey) {
      const savedSessionRaw = localStorage.getItem(STORAGE_KEYS.SESSION);
      if (savedSessionRaw) {
        try {
          const parsed = JSON.parse(savedSessionRaw);
          if (parsed && parsed.role) {
            setCurrentUser(parsed);
          }
        } catch {}
      } else if (!currentUser) {
        const savedShop = localStorage.getItem(STORAGE_KEYS.SHOP_NAME) || "RTG-SYSTEM";
        setCurrentUser({
          role: "admin",
          userTitle: "المالك / المدير العام",
          username: savedKey,
          permissions: ["pos", "orders", "inventory", "dashboard", "debts"],
          loginAt: new Date().toISOString(),
        });
      }
      setScreen("app");
    } else {
      setScreen("landing");
    }
  };

  // Demo Mode entry
  const handleEnterDemo = () => {
    setIsDemoMode(true);
    setShopName("متجر تجريبي — RTG-SYSTEM");
    setProducts(INITIAL_PRODUCTS);
    setOrders(INITIAL_ORDERS);
    setDebts(INITIAL_DEBTS);
    setCurrentUser({
      role: "admin",
      userTitle: "المالك (تجريبي)",
      username: "demo_store",
      permissions: ["pos", "orders", "inventory", "dashboard", "debts"],
      loginAt: new Date().toISOString(),
    });
    setActiveTab("pos");
    setScreen("app");
    showToast("🎮 مرحباً بك في الوضع التجريبي — كافة الصلاحيات مفتوحة للتجربة", "info", 4500);
  };

  // Login Success
  const handleLoginSuccess = async (
    licenseKey: string,
    scriptUrl: string,
    verifiedShopName: string,
    storeUsernameOrEmail: string,
    subscriber?: StoreSubscriber,
    userSession?: UserSession
  ) => {
    const rawUrl = subscriber?.cloudUrl || scriptUrl;
    const finalApiUrl = rawUrl ? normalizeScriptUrl(rawUrl).url : "";
    const finalShopName = subscriber?.storeName || verifiedShopName;

    localStorage.setItem(STORAGE_KEYS.LICENSE_KEY, licenseKey);
    localStorage.setItem(STORAGE_KEYS.SCRIPT_URL, finalApiUrl);
    localStorage.setItem(STORAGE_KEYS.SHOP_NAME, finalShopName);
    if (typeof subscriber?.deliveryEnabled === "boolean") {
      try {
        localStorage.setItem("rtg_delivery_enabled", subscriber.deliveryEnabled ? "true" : "false");
      } catch {}
    }

    // Set User Session
    const activeSession: UserSession = userSession
      ? {
          ...userSession,
          userTitle:
            userSession.role === "admin" && !userSession.userTitle?.includes("المالك")
              ? `${userSession.username || "محمد"} (المالك)`
              : userSession.userTitle,
        }
      : {
          role: "admin",
          userTitle: subscriber?.username
            ? `${subscriber.username} (المالك)`
            : storeUsernameOrEmail
            ? `${storeUsernameOrEmail} (المالك)`
            : "محمد (المالك)",
          username: subscriber?.username || storeUsernameOrEmail || licenseKey,
          permissions: ["pos", "orders", "inventory", "dashboard", "debts"],
          loginAt: new Date().toISOString(),
        };
    setCurrentUser(activeSession);
    currentUserRef.current = activeSession;
    try {
      localStorage.setItem(STORAGE_KEYS.SESSION, JSON.stringify(activeSession));
    } catch {}

    // Determine initial active tab based on user's permissions
    if (activeSession.role === "employee") {
      setUsers([]);
      const perms = activeSession.permissions;
      if (perms.includes("pos")) {
        setActiveTab("pos");
      } else if (perms.includes("orders")) {
        setActiveTab("orders");
      } else if (perms.includes("inventory")) {
        setActiveTab("inventory");
      } else if (perms.includes("dashboard")) {
        setActiveTab("dashboard");
      } else if (perms.includes("debts")) {
        setActiveTab("debts");
      }
    } else {
      setActiveTab("pos");
    }

    setStoreKey(licenseKey);
    const loadedOutbox = loadOutboxQueue(licenseKey);
    setOutboxQueue(loadedOutbox);
    if (activeSession.role === "admin") {
      try {
        const cachedRaw = localStorage.getItem(STORAGE_KEYS.STORE_CACHE_PREFIX + licenseKey);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (Array.isArray(cached.expenses)) setExpenses(cached.expenses);
          if (Array.isArray(cached.dailyClosings)) setDailyClosings(cached.dailyClosings);
          if (Array.isArray(cached.orders)) setOrders(cached.orders);
        }
      } catch {}
    } else {
      setExpenses([]);
      setDailyClosings([]);
      setOrders([]);
    }

    setApiUrl(finalApiUrl);
    setShopName(finalShopName);
    setIsDemoMode(false);
    setIsLoginOpen(false);
    setScreen("app");
    showToast(
      activeSession.role === "admin"
        ? `✓ مرحباً بك مجدداً كمدير لمتجر "${finalShopName}"`
        : `✓ مرحباً بك يا ${activeSession.userTitle} في متجر "${finalShopName}"`,
      "success"
    );

    // Automatically sync live data from the store's Google Sheet (keep overlay until loaded)
    if (finalApiUrl) {
      setIsInitialLoginLoading(true);
      setIsSyncing(true);
      try {
        let cloudData = await syncStoreFromCloud(finalApiUrl, activeSession);
        for (let attempt = 1; (!cloudData || !cloudData.success) && attempt <= 2; attempt++) {
          await new Promise((resolve) => setTimeout(resolve, 600));
          cloudData = await syncStoreFromCloud(finalApiUrl, activeSession);
        }
        if (cloudData && cloudData.success) {
          if (cloudData.products) setProducts(cloudData.products);
          if (cloudData.orders) {
            setOrders((prev) => {
              const pendingOrderIds = new Set(
                loadedOutbox
                  .filter((o) => o.type === "addOrder")
                  .map((o) => o.payload?.id)
              );
              const unsyncedLocals = prev.filter((o) => pendingOrderIds.has(o.id));
              const cloudIds = new Set(cloudData.orders!.map((o) => o.id));
              const missing = unsyncedLocals.filter((o) => !cloudIds.has(o.id));
              return [...missing, ...cloudData.orders!];
            });
          }
          if (cloudData.debts) setDebts(cloudData.debts);
          if (cloudData.expenses) {
            setExpenses((prev) => {
              const pendingExpIds = new Set(
                loadedOutbox
                  .filter((o) => o.type === "addExpense" || o.type === "updateExpense")
                  .map((o) => o.payload?.id)
              );
              const cloudIds = new Set(cloudData.expenses!.map((e) => e.id));
              const merged = cloudData.expenses!.map((ce) => {
                const localPending = pendingExpIds.has(ce.id) ? prev.find((p) => p.id === ce.id) : null;
                return localPending || ce;
              });
              const missingLocals = prev.filter((p) => pendingExpIds.has(p.id) && !cloudIds.has(p.id));
              return [...missingLocals, ...merged];
            });
          }
          if (cloudData.dailyClosings) {
            setDailyClosings((prev) => {
              const pendingKeys = new Set(
                loadedOutbox
                  .filter((o) => o.type === "closeDay" || o.type === "reopenDay")
                  .map((o) => o.payload?.closingId || o.payload?.id || o.payload?.date)
                  .filter(Boolean)
              );
              const cloudKeys = new Set(cloudData.dailyClosings!.map((c) => getClosingMergeKey(c)));
              const merged = cloudData.dailyClosings!.map((cc) => {
                const cKey = getClosingMergeKey(cc);
                const localPending =
                  pendingKeys.has(cKey) || pendingKeys.has(cc.date)
                    ? prev.find((p) => getClosingMergeKey(p) === cKey)
                    : null;
                return localPending || cc;
              });
              const missingLocals = prev.filter((p) => {
                const pKey = getClosingMergeKey(p);
                return (pendingKeys.has(pKey) || pendingKeys.has(p.date)) && !cloudKeys.has(pKey);
              });
              return [...missingLocals, ...merged];
            });
          }
          if (cloudData.users && Array.isArray(cloudData.users)) {
            setUsers(cloudData.users);
          }
          const pCount = cloudData.products ? Object.keys(cloudData.products).length : 0;
          const oCount = cloudData.orders ? cloudData.orders.length : 0;
          showToast(`✓ تم تسجيل الدخول 100% ونزلت البيانات بالكامل (${pCount} منتج، ${oCount} فاتورة)`, "success", 4500);
        } else {
          showToast("تم تسجيل الدخول. لم يتم العثور على منتجات سابقة في الشيت أو جاري تجهيزه", "info", 4000);
        }
      } catch (err) {
        console.error("Auto sync on login error:", err);
      } finally {
        setIsInitialLoginLoading(false);
        setIsSyncing(false);
      }

      // Silently preload Darb Assabil deliveries & service packages in the background
      if (subscriber?.deliveryEnabled !== false) {
        Promise.allSettled([
          cloudGetDarbDeliveries(finalApiUrl).then((res) => {
            if (res?.success && Array.isArray(res.deliveries)) {
              try {
                localStorage.setItem("rtg_darb_deliveries_cache", JSON.stringify(res.deliveries));
              } catch {}
            }
          }),
          cloudGetDarbServices(finalApiUrl).then((res) => {
            if (res?.success && Array.isArray(res.services)) {
              try {
                localStorage.setItem("rtg_darb_services_cache", JSON.stringify(res.services));
              } catch {}
            }
          }),
        ]).catch(() => {});
      }
    }
  };

  // Remote Sync
  const handleSyncData = async () => {
    if (isDemoMode) {
      showToast("أنت في الوضع التجريبي — البيانات محفوظة محلياً للتجربة", "info");
      return;
    }

    if (!apiUrl) {
      showToast("يرجى ربط رابط خادم المتجر لتفعيل المزامنة السحابية", "info");
      return;
    }

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setCloudHealth((prev) => ({
        ...prev,
        status: "offline",
        browserOnline: false,
        cloudReachable: false,
      }));
      showToast("أنت غير متصل بالإنترنت، يرجى التحقق من الاتصال قبل تنفيذ هذه العملية", "error", 4500);
      return;
    }

    setIsSyncing(true);
    setCloudHealth((prev) => ({ ...prev, status: "syncing" }));
    showToast("جاري المزامنة والتحقق مع الخادم السحابي...", "info", 4000);

    try {
      await flushOutboxQueue();
      const cloudData = await syncStoreFromCloud(apiUrl, currentUserRef.current);
      if (cloudData && cloudData.success) {
        const pCount = cloudData.products ? Object.keys(cloudData.products).length : 0;
        const oCount = cloudData.orders ? cloudData.orders.length : 0;
        const dCount = cloudData.debts ? cloudData.debts.length : 0;

        if (cloudData.products) setProducts(cloudData.products);
        if (cloudData.orders) setOrders(cloudData.orders);
        if (cloudData.debts) setDebts(cloudData.debts);
        if (cloudData.expenses) setExpenses(cloudData.expenses);
        if (cloudData.dailyClosings) setDailyClosings(cloudData.dailyClosings);
        if (cloudData.users && Array.isArray(cloudData.users)) {
          setUsers(cloudData.users);
        }

        setCloudHealth({
          status: outboxQueueRef.current.length > 0 ? "pending" : "online",
          browserOnline: true,
          cloudReachable: true,
          lastVerifiedAt: new Date().toLocaleTimeString("ar-LY"),
          pendingCount: outboxQueueRef.current.length,
        });

        showToast(
          `✓ اكتملت المزامنة بنجاح! (${pCount} منتج، ${oCount} فاتورة، ${dCount} دين)`,
          "success",
          4000
        );
      } else {
        setCloudHealth((prev) => ({
          ...prev,
          status: outboxQueueRef.current.length > 0 ? "pending" : "offline",
          cloudReachable: false,
        }));
        showToast("تعذر جلب البيانات، يرجى التحقق من الاتصال ورابط المتجر", "error", 5000);
      }
    } catch (e) {
      console.error("Manual sync error:", e);
      setCloudHealth((prev) => ({
        ...prev,
        status: outboxQueueRef.current.length > 0 ? "pending" : "offline",
        cloudReachable: false,
      }));
      showToast("فشل الاتصال بالخادم السحابي", "error");
    } finally {
      setIsSyncing(false);
    }
  };

  // Normal Logout (keeps day open and preserves local ongoing day state for returning later)
  const handleConfirmLogout = () => {
    if (apiUrl && !isDemoMode) {
      void cloudLogoutStoreSession(apiUrl).catch(() => {});
    }
    const activeLicense = localStorage.getItem(STORAGE_KEYS.LICENSE_KEY);
    if (activeLicense && !isDemoMode) {
      try {
        localStorage.setItem(
          STORAGE_KEYS.STORE_CACHE_PREFIX + activeLicense,
          JSON.stringify({
            orders,
            expenses,
            dailyClosings,
          })
        );
      } catch {}
    }

    localStorage.removeItem(STORAGE_KEYS.LICENSE_KEY);
    localStorage.removeItem(STORAGE_KEYS.SCRIPT_URL);
    localStorage.removeItem(STORAGE_KEYS.SHOP_NAME);
    localStorage.removeItem(STORAGE_KEYS.SESSION);
    setCurrentUser(null);
    setUsers([]);
    setIsLogoutOpen(false);
    setIsDemoMode(false);
    setApiUrl("");
    setShopName("RTG-SYSTEM");
    setProducts({});
    setOrders([]);
    setDebts([]);
    setExpenses([]);
    setDailyClosings([]);
    setScreen("landing");
    showToast("تم تسجيل الخروج العادي بنجاح — ما زال اليوم مفتوحاً لاستكمال العمل لاحقاً", "info");
  };

  // Helper to extract items to restore from an order
  const extractOrderItems = (
    order: Order,
    currentProducts: ProductsMap
  ): { code: string; qty: number; name: string }[] => {
    if (order.cartItems && order.cartItems.length > 0) {
      return order.cartItems.map((item) => ({
        code: item.code,
        qty: Number(item.qty) || 1,
        name: item.name,
      }));
    }

    const items: { code: string; qty: number; name: string }[] = [];
    const parts = (order.desc || "").split(/[،,\n]/);

    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed) continue;

      const match = trimmed.match(
        /^(\d+(?:\.\d+)?)\s*[xX×*]\s*(?:\[([^\]]+)\])?\s*(.*)$/
      );
      if (match) {
        const qty = parseFloat(match[1]) || 1;
        let code = match[2] ? match[2].trim() : "";
        const rawName = match[3] ? match[3].trim() : trimmed;

        if (!code) {
          const foundKey = Object.keys(currentProducts).find(
            (k) =>
              currentProducts[k].name.trim().toLowerCase() ===
              rawName.toLowerCase()
          );
          code = foundKey || rawName;
        }

        items.push({ code, qty, name: rawName });
      } else {
        const codeMatch = trimmed.match(/\[([^\]]+)\]/);
        let code = codeMatch ? codeMatch[1].trim() : "";
        const cleanName = trimmed.replace(/\[[^\]]+\]/, "").trim();

        if (!code) {
          const foundKey = Object.keys(currentProducts).find(
            (k) =>
              currentProducts[k].name.trim().toLowerCase() ===
              cleanName.toLowerCase()
          );
          code = foundKey || cleanName;
        }

        items.push({ code, qty: 1, name: cleanName });
      }
    }

    return items;
  };

  // High-frequency Real-time Synchronization Loop
  const isSyncingRef = useRef(false);
  const syncTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isFlushingOutboxRef = useRef(false);

  const executeOutboxOperation = useCallback(
    async (url: string, op: OutboxOperation): Promise<VerifiedCloudResult> => {
      switch (op.type) {
        case "addOrder":
          return cloudAddOrder(url, op.payload as Order, {
            recalculateProfit: currentUserRef.current?.role === "employee",
            role: currentUserRef.current?.role,
          });
        case "updateStatus":
          return cloudUpdateOrderStatus(url, op.payload.invoiceId, op.payload.status, op.transactionId);
        case "refundOrder":
          return cloudRefundOrder(
            url,
            op.payload.invoiceId,
            op.payload.items,
            op.payload.note,
            op.transactionId
          );
        case "saveProduct":
          return cloudSaveProduct(
            url,
            op.payload.barcode,
            op.payload.product,
            op.payload.oldBarcode,
            op.transactionId
          );
        case "restockProduct":
          return cloudRestockProduct(url, op.payload.barcode, op.payload.addedQty, op.transactionId);
        case "deleteProduct":
          return cloudDeleteProduct(url, op.payload.barcode, op.transactionId);
        case "saveDebt":
          return cloudSaveDebt(url, op.payload as Debt, op.transactionId);
        case "deleteDebt":
          return cloudDeleteDebt(url, op.payload.id, op.transactionId);
        case "addExpense":
          return cloudAddExpense(url, op.payload as Expense);
        case "updateExpense":
          return cloudUpdateExpense(url, op.payload as Expense, op.transactionId);
        case "closeDay":
          return cloudCloseDay(url, op.payload as DailyClosing);
        case "reopenDay":
          return cloudReopenDay(url, op.payload as any);
        default:
          return { ok: false, verified: false, message: "نوع عملية غير معروف" };
      }
    },
    []
  );

  const flushOutboxQueue = useCallback(async () => {
    if (!apiUrl || isDemoMode || isFlushingOutboxRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const currentQueue = outboxQueueRef.current;
    if (!currentQueue || currentQueue.length === 0) return;

    isFlushingOutboxRef.current = true;
    setCloudHealth((prev) => ({
      ...prev,
      status: "syncing",
      pendingCount: currentQueue.length,
    }));

    let syncedAny = false;
    let remaining = [...currentQueue];

    try {
      for (const op of currentQueue) {
        if (typeof navigator !== "undefined" && !navigator.onLine) break;
        const res = await executeOutboxOperation(apiUrl, op);
        if (res.ok) {
          syncedAny = true;
          remaining = removeOutboxOperation(remaining, op.transactionId);
          setOutboxQueue(remaining);
        } else {
          remaining = remaining.map((item) =>
            item.transactionId === op.transactionId
              ? { ...item, attempts: item.attempts + 1, lastError: res.message || "فشل الإرسال" }
              : item
          );
          setOutboxQueue(remaining);
          if (res.offline) break;
        }
      }

      if (syncedAny && remaining.length === 0) {
        showToast("✓ تمت مزامنة جميع العمليات المؤقتة مع السحابة بنجاح", "success", 3500);
      }

      setCloudHealth({
        status:
          typeof navigator !== "undefined" && !navigator.onLine
            ? "offline"
            : remaining.length > 0
            ? "pending"
            : "online",
        browserOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        cloudReachable: remaining.length === 0,
        lastVerifiedAt: syncedAny ? new Date().toLocaleTimeString("ar-LY") : undefined,
        pendingCount: remaining.length,
      });
    } finally {
      isFlushingOutboxRef.current = false;
    }
  }, [apiUrl, isDemoMode, executeOutboxOperation, showToast]);

  const performInstantSync = useCallback(
    async (isSilent = true) => {
      if (!apiUrl || isDemoMode || screen !== "app" || isSyncingRef.current) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;

      isSyncingRef.current = true;
      if (!isSilent) setIsSyncing(true);

      try {
        if (outboxQueueRef.current.length > 0) {
          await flushOutboxQueue();
        }
        const cloudData = await syncStoreFromCloud(apiUrl, currentUserRef.current);
        if (cloudData && cloudData.success) {
          setCloudHealth((prev) => ({
            ...prev,
            status: outboxQueueRef.current.length > 0 ? "pending" : "online",
            browserOnline: true,
            cloudReachable: true,
            lastVerifiedAt: new Date().toLocaleTimeString("ar-LY"),
            pendingCount: outboxQueueRef.current.length,
          }));

          if (cloudData.products && Object.keys(cloudData.products).length > 0) {
            setProducts((prev) => {
              const prevStr = JSON.stringify(prev);
              const nextStr = JSON.stringify(cloudData.products);
              return prevStr !== nextStr ? cloudData.products! : prev;
            });
          }
          if (cloudData.orders && cloudData.orders.length > 0) {
            setOrders((prev) => {
              const prevMap = new Map<string, Order>(prev.map((o: Order) => [o.id, o]));
              const merged = (cloudData.orders as Order[]).map((cloudOrder: Order) => {
                const existing = prevMap.get(cloudOrder.id);
                if (existing) {
                  return {
                    ...existing,
                    ...cloudOrder,
                    cashierName:
                      cloudOrder.cashierName && cloudOrder.cashierName.trim()
                        ? cloudOrder.cashierName.trim()
                        : existing.cashierName || "",
                  };
                }
                return cloudOrder;
              });

              const cloudIds = new Set((cloudData.orders as Order[]).map((o: Order) => o.id));
              const missingLocals = prev.filter((o) => !cloudIds.has(o.id));
              const combined = [...missingLocals, ...merged];
              return JSON.stringify(prev) !== JSON.stringify(combined) ? combined : prev;
            });
          }
          if (cloudData.debts) {
            setDebts((prev) =>
              JSON.stringify(prev) !== JSON.stringify(cloudData.debts) ? cloudData.debts! : prev
            );
          }
          if (cloudData.expenses) {
            setExpenses((prev) => {
              const pendingExpIds = new Set(
                outboxQueueRef.current
                  .filter((o) => o.type === "addExpense" || o.type === "updateExpense")
                  .map((o) => o.payload?.id)
              );
              const cloudIds = new Set(cloudData.expenses!.map((e) => e.id));
              const merged = cloudData.expenses!.map((ce) => {
                const localPending = pendingExpIds.has(ce.id) ? prev.find((p) => p.id === ce.id) : null;
                return localPending || ce;
              });
              const missingLocals = prev.filter((p) => pendingExpIds.has(p.id) && !cloudIds.has(p.id));
              const combined = [...missingLocals, ...merged];
              return JSON.stringify(prev) !== JSON.stringify(combined) ? combined : prev;
            });
          }
          if (cloudData.dailyClosings) {
            setDailyClosings((prev) => {
              const pendingKeys = new Set(
                outboxQueueRef.current
                  .filter((o) => o.type === "closeDay" || o.type === "reopenDay")
                  .map((o) => o.payload?.closingId || o.payload?.id || o.payload?.date)
                  .filter(Boolean)
              );
              const cloudKeys = new Set(cloudData.dailyClosings!.map((c) => getClosingMergeKey(c)));
              const merged = cloudData.dailyClosings!.map((cc) => {
                const cKey = getClosingMergeKey(cc);
                const localPending =
                  pendingKeys.has(cKey) || pendingKeys.has(cc.date)
                    ? prev.find((p) => getClosingMergeKey(p) === cKey)
                    : null;
                return localPending || cc;
              });
              const missingLocals = prev.filter((p) => {
                const pKey = getClosingMergeKey(p);
                return (pendingKeys.has(pKey) || pendingKeys.has(p.date)) && !cloudKeys.has(pKey);
              });
              const combined = [...missingLocals, ...merged];
              return JSON.stringify(prev) !== JSON.stringify(combined) ? combined : prev;
            });
          }
        }
      } catch {
        // Silent catch for continuous synchronization
      } finally {
        isSyncingRef.current = false;
        if (!isSilent) setIsSyncing(false);
      }
    },
    [apiUrl, isDemoMode, screen, flushOutboxQueue]
  );

  const triggerInstantCloudSync = useCallback(
    (delayMs = 300) => {
      if (syncTimerRef.current) clearTimeout(syncTimerRef.current);
      syncTimerRef.current = setTimeout(() => {
        performInstantSync(true);
      }, delayMs);
    },
    [performInstantSync]
  );

  // Real browser + active ping connectivity monitor & auto-sync
  useEffect(() => {
    const handleOffline = () => {
      setCloudHealth((prev) => ({
        ...prev,
        status: "offline",
        browserOnline: false,
        cloudReachable: false,
        pendingCount: outboxQueueRef.current.length,
      }));
    };

    const handleOnline = async () => {
      setCloudHealth((prev) => ({
        ...prev,
        browserOnline: true,
        status: outboxQueueRef.current.length > 0 ? "syncing" : "online",
      }));
      if (apiUrl && !isDemoMode && screen === "app") {
        await flushOutboxQueue();
        performInstantSync(true);
      }
    };

    window.addEventListener("offline", handleOffline);
    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("offline", handleOffline);
      window.removeEventListener("online", handleOnline);
    };
  }, [apiUrl, isDemoMode, screen, flushOutboxQueue, performInstantSync]);

  // Periodic health ping every 20s + auto poll every 3s
  useEffect(() => {
    if (!apiUrl || isDemoMode || screen !== "app") return;

    const healthInterval = setInterval(async () => {
      const probe = await cloudCheckHealth(apiUrl);
      setCloudHealth((prev) => ({
        ...prev,
        browserOnline: probe.browserOnline,
        cloudReachable: probe.cloudReachable,
        pendingCount: outboxQueueRef.current.length,
        status: !probe.browserOnline
          ? "offline"
          : !probe.cloudReachable
          ? outboxQueueRef.current.length > 0
            ? "pending"
            : "offline"
          : outboxQueueRef.current.length > 0
          ? "syncing"
          : "online",
      }));
      if (probe.cloudReachable && outboxQueueRef.current.length > 0) {
        flushOutboxQueue();
      }
    }, 20000);

    const interval = setInterval(() => {
      performInstantSync(true);
    }, 3000);

    const handleFocus = () => {
      performInstantSync(true);
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleFocus);

    return () => {
      clearInterval(healthInterval);
      clearInterval(interval);
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleFocus);
    };
  }, [apiUrl, isDemoMode, screen, performInstantSync, flushOutboxQueue]);

  // Fast sync on tab change
  useEffect(() => {
    triggerInstantCloudSync(100);
  }, [activeTab, triggerInstantCloudSync]);

  /**
   * Reliable mutation dispatcher:
   * - Checks online & verified delivery before claiming cloud save.
   * - Enqueues in local Outbox Queue with unique transactionId on offline/network drop & alerts clearly.
   */
  const dispatchCloudMutation = useCallback(
    async (
      type: OutboxOperationType,
      label: string,
      transactionId: string,
      payload: Record<string, any>,
      sender: () => Promise<VerifiedCloudResult>
    ): Promise<{ synced: boolean; queued: boolean }> => {
      if (!apiUrl || isDemoMode) {
        return { synced: true, queued: false };
      }

      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const nextQueue = enqueueOutboxOperation(outboxQueueRef.current, {
          transactionId,
          type,
          label,
          payload,
        });
        setOutboxQueue(nextQueue);
        setCloudHealth({
          status: "offline",
          browserOnline: false,
          cloudReachable: false,
          pendingCount: nextQueue.length,
        });
        showToast(
          "أنت غير متصل بالإنترنت، يرجى التحقق من الاتصال قبل تنفيذ هذه العملية — تم الحفظ مؤقتاً بأمان",
          "error",
          5500
        );
        return { synced: false, queued: true };
      }

      const res = await sender();
      if (res.ok) {
        const nextQueue = removeOutboxOperation(outboxQueueRef.current, transactionId);
        if (nextQueue.length !== outboxQueueRef.current.length) {
          setOutboxQueue(nextQueue);
        }
        setCloudHealth({
          status: nextQueue.length > 0 ? "pending" : "online",
          browserOnline: true,
          cloudReachable: true,
          lastVerifiedAt: new Date().toLocaleTimeString("ar-LY"),
          pendingCount: nextQueue.length,
        });
        triggerInstantCloudSync(500);
        return { synced: true, queued: false };
      }

      const nextQueue = enqueueOutboxOperation(outboxQueueRef.current, {
        transactionId,
        type,
        label,
        payload,
      });
      setOutboxQueue(nextQueue);
      setCloudHealth({
        status: res.offline ? "offline" : "pending",
        browserOnline: typeof navigator !== "undefined" ? navigator.onLine : true,
        cloudReachable: false,
        pendingCount: nextQueue.length,
        lastError: res.message,
      });
      showToast(
        res.offline
          ? "أنت غير متصل بالإنترنت، يرجى التحقق من الاتصال قبل تنفيذ هذه العملية — تم الحفظ مؤقتاً بأمان"
          : `تعذر التأكد من الحفظ السحابي (${res.message || "خطأ اتصال"}) — تم الحفظ مؤقتاً للمزامنة التلقائية`,
        "error",
        5500
      );
      return { synced: false, queued: true };
    },
    [apiUrl, isDemoMode, showToast, triggerInstantCloudSync]
  );

  // Order Handlers
  const handleOrderCreated = async (newOrder: Order, updatedProducts: ProductsMap, options?: { skipAutoDarb?: boolean }) => {
    const todayYMD = getLocalDateYMD();
    if (isUserBusinessDayClosed(dailyClosings, todayYMD, currentUser)) {
      showToast("تم إغلاق يوم العمل لحسابك بالفعل! لا يمكن إصدار فواتير جديدة قبل فتح اليوم من المالك", "error");
      return;
    }

    setProducts(updatedProducts);
    setOrders((prev) => [newOrder, ...prev]);

    const isPosDelivery =
      !options?.skipAutoDarb &&
      newOrder.deliveryType === "توصيل" &&
      Boolean(newOrder.deliveryDetails) &&
      Boolean(apiUrl) &&
      !isDemoMode;

    if (isPosDelivery) {
      setIsCreatingDeliveryOrder(true);
    }

    const txnId = newOrder.transactionId || generateTransactionId("ORD");
    try {
      const result = await dispatchCloudMutation(
        "addOrder",
        `فاتورة #${newOrder.id}`,
        txnId,
        { ...newOrder, transactionId: txnId },
        () =>
          cloudAddOrder(
            apiUrl,
            { ...newOrder, transactionId: txnId },
            {
              recalculateProfit: currentUser?.role === "employee",
              role: currentUser?.role,
            }
          )
      );

      if (result.synced) {
        showToast(`✓ تم تأكيد وحفظ الفاتورة #${newOrder.id} بنجاح`, "success");
        if (isPosDelivery && newOrder.deliveryDetails) {
          const deliveryResult = await cloudCreateDarbShipment(apiUrl, {
            ...newOrder.deliveryDetails,
            invoiceId: newOrder.id,
            products: (newOrder.cartItems || []).map((item) => ({
              title: item.name,
              quantity: item.qty,
              amount: item.price,
            })),
          });
          if (deliveryResult?.success && deliveryResult.shipment) {
            // Keep local Darb deliveries cache in sync
            try {
              const raw = localStorage.getItem("rtg_darb_deliveries_cache");
              const cached: DarbDeliveryRecord[] = raw ? JSON.parse(raw) : [];
              const next = [
                deliveryResult.shipment,
                ...cached.filter((d) => d.shipmentId !== deliveryResult.shipment!.shipmentId),
              ];
              localStorage.setItem("rtg_darb_deliveries_cache", JSON.stringify(next));
            } catch {}
            showToast(`✓ تم إنشاء طلبية التوصيل: ${deliveryResult.shipment.reference}`, "success");
            setPostOrderQrDelivery(deliveryResult.shipment);
          } else {
            showToast(
              `الفاتورة حُفظت؛ تعذر إرسالها لشركة التوصيل: ${deliveryResult?.message || "تحقق من إعداد الربط"}`,
              "error",
              6500
            );
          }
        }
      }
    } finally {
      if (isPosDelivery) {
        setIsCreatingDeliveryOrder(false);
      }
    }
  };

  const handleUpdateOrderStatus = async (orderId: string, nextStatus: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    const orderYMD = targetOrder ? extractDateYMD(targetOrder.date) : null;
    if (orderYMD && isUserBusinessDayClosed(dailyClosings, orderYMD, currentUser) && currentUser?.role !== "admin") {
      showToast("يوم عملك مغلق! تعديل الفواتير بعد الإغلاق يتطلب صلاحية مالك المتجر فقط", "error");
      return;
    }

    setOrders((prev) =>
      prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
    );

    const txnId = generateTransactionId("STS");
    const result = await dispatchCloudMutation(
      "updateStatus",
      `تحديث فاتورة #${orderId}`,
      txnId,
      { invoiceId: orderId, status: nextStatus },
      () => cloudUpdateOrderStatus(apiUrl, orderId, nextStatus, txnId)
    );
    if (result.synced) {
      showToast(`✓ تم تحديث حالة الفاتورة #${orderId} إلى (${nextStatus})`, "success");
    }
  };

  const handleConfirmReturn = async (invoiceId: string, returnNote: string) => {
    const targetOrder = orders.find((o) => o.id === invoiceId);
    if (!targetOrder) return;

    const orderYMD = extractDateYMD(targetOrder.date);
    if (orderYMD && isUserBusinessDayClosed(dailyClosings, orderYMD, currentUser) && currentUser?.role !== "admin") {
      showToast("يوم عملك مغلق! تنفيذ مرتجع بعد الإغلاق يتطلب صلاحية مالك المتجر فقط", "error");
      setReturnInvoiceId(null);
      return;
    }

    if (targetOrder.status === "مرتجع" || targetOrder.status === "راجع") {
      showToast("هذه الفاتورة تم إرجاعها بالفعل سابقاً", "info");
      setReturnInvoiceId(null);
      return;
    }

    const rawItems = extractOrderItems(targetOrder, products);
    const aggregatedMap: Record<string, { code: string; qty: number; name: string }> = {};
    rawItems.forEach((item) => {
      if (aggregatedMap[item.code]) {
        aggregatedMap[item.code].qty += item.qty;
      } else {
        aggregatedMap[item.code] = { ...item };
      }
    });
    const itemsToRestore = Object.values(aggregatedMap);

    setProducts((prev) => {
      const next: ProductsMap = { ...prev };
      itemsToRestore.forEach((item) => {
        if (next[item.code]) {
          next[item.code] = {
            ...next[item.code],
            qty: Math.max(0, next[item.code].qty + item.qty),
          };
        } else {
          const keyByName = Object.keys(next).find(
            (k) => next[k].name.trim().toLowerCase() === item.name.trim().toLowerCase()
          );
          if (keyByName) {
            next[keyByName] = {
              ...next[keyByName],
              qty: Math.max(0, next[keyByName].qty + item.qty),
            };
          }
        }
      });
      return next;
    });

    setOrders((prev) =>
      prev.map((o) =>
        o.id === invoiceId
          ? {
              ...o,
              status: "مرتجع",
              profit: 0,
              returnNote: returnNote,
            }
          : o
      )
    );

    setReturnInvoiceId(null);
    soundFx.playReturn();

    const txnId = generateTransactionId("RET");
    const result = await dispatchCloudMutation(
      "refundOrder",
      `مرتجع #${invoiceId}`,
      txnId,
      { invoiceId, items: itemsToRestore, note: returnNote },
      () => cloudRefundOrder(apiUrl, invoiceId, itemsToRestore, returnNote, txnId)
    );

    if (result.synced) {
      // Automatically delete any linked Darb Assabil delivery & QR code on refund
      if (apiUrl && !isDemoMode) {
        try {
          const deliveriesRes = await cloudGetDarbDeliveries(apiUrl);
          const list = deliveriesRes?.deliveries || [];
          const linked = list.find((d) => String(d.invoiceId || "") === String(invoiceId));
          if (linked) {
            await cloudDeleteDarbDelivery(apiUrl, linked.shipmentId, linked.reference, invoiceId);
            try {
              const raw = localStorage.getItem("rtg_darb_deliveries_cache");
              const cached: DarbDeliveryRecord[] = raw ? JSON.parse(raw) : [];
              const next = cached.filter(
                (d) => d.shipmentId !== linked.shipmentId && String(d.invoiceId || "") !== String(invoiceId)
              );
              localStorage.setItem("rtg_darb_deliveries_cache", JSON.stringify(next));
            } catch {}
            showToast(`✓ تم إرجاع الفاتورة #${invoiceId} وحذف طلبية التوصيل والكود تلقائياً`, "success", 5000);
            return;
          }
        } catch (err) {
          console.warn("Auto delete linked Darb delivery on refund failed:", err);
        }
      }
      showToast(`✓ تم إرجاع الفاتورة #${invoiceId} واستعادة السلع للمخزن بنجاح`, "success");
    }
  };

  // Inventory Handlers
  const handleAddProduct = (
    codeOrBarcode: string,
    productOrName: Product | string,
    qty?: number,
    cost?: number,
    price?: number
  ) => {
    let finalProduct: Product;
    if (typeof productOrName === "object") {
      finalProduct = productOrName;
    } else {
      finalProduct = {
        name: productOrName,
        qty: qty ?? 1,
        cost: cost ?? 0,
        price: price ?? 0,
      };
    }

    setProducts((prev) => ({
      ...prev,
      [codeOrBarcode]: finalProduct,
    }));

    const txnId = generateTransactionId("PRD");
    dispatchCloudMutation(
      "saveProduct",
      `حفظ منتج ${finalProduct.name}`,
      txnId,
      { barcode: codeOrBarcode, product: finalProduct },
      () => cloudSaveProduct(apiUrl, codeOrBarcode, finalProduct, undefined, txnId)
    );
  };

  const handleUpdateProduct = (oldCode: string, newCode: string, product: Product) => {
    setProducts((prev) => {
      const next = { ...prev };
      if (oldCode !== newCode) {
        delete next[oldCode];
      }
      next[newCode] = product;
      return next;
    });

    const txnId = generateTransactionId("PRD");
    dispatchCloudMutation(
      "saveProduct",
      `تحديث منتج ${product.name}`,
      txnId,
      { barcode: newCode, oldBarcode: oldCode, product },
      () => cloudSaveProduct(apiUrl, newCode, product, oldCode, txnId)
    );
    if (oldCode && oldCode !== newCode && apiUrl && !isDemoMode && navigator.onLine) {
      cloudDeleteProduct(apiUrl, oldCode).catch(() => {});
    }
  };

  const handleDeleteProduct = (code: string) => {
    setProducts((prev) => {
      const next = { ...prev };
      delete next[code];
      return next;
    });

    const txnId = generateTransactionId("DELP");
    dispatchCloudMutation(
      "deleteProduct",
      `حذف منتج ${code}`,
      txnId,
      { barcode: code },
      () => cloudDeleteProduct(apiUrl, code, txnId)
    );
  };

  const handleRestockProduct = (barcode: string, addedQty: number) => {
    setProducts((prev) => {
      if (!prev[barcode]) return prev;
      return {
        ...prev,
        [barcode]: {
          ...prev[barcode],
          qty: prev[barcode].qty + addedQty,
        },
      };
    });

    const txnId = generateTransactionId("RST");
    dispatchCloudMutation(
      "restockProduct",
      `تزويد مخزون ${barcode}`,
      txnId,
      { barcode, addedQty },
      () => cloudRestockProduct(apiUrl, barcode, addedQty, txnId)
    );
  };

  const handleUpdatePrice = (barcode: string, newPrice: number) => {
    const existing = products[barcode];
    if (!existing) return;
    const updatedProd: Product = { ...existing, price: newPrice };
    setProducts((prev) => ({
      ...prev,
      [barcode]: updatedProd,
    }));

    const txnId = generateTransactionId("PRC");
    dispatchCloudMutation(
      "saveProduct",
      `تحديث سعر ${barcode}`,
      txnId,
      { barcode, product: updatedProd },
      () => cloudUpdateProductPrice(apiUrl, barcode, newPrice)
    );
  };

  // Debts Handlers
  const handleAddOrUpdateDebt = (
    type: "لي" | "علي",
    name: string,
    phone: string,
    amount: number,
    dueDate: string,
    note: string
  ) => {
    const debtId = "DEBT-" + Date.now().toString().slice(-5);
    const newDebt: Debt = {
      id: debtId,
      date: new Date().toLocaleDateString("ar-LY"),
      type,
      name,
      phone,
      original: amount,
      paid: 0,
      remaining: amount,
      dueDate,
      status: "مفتوح",
      note,
      updatedAt: new Date().toLocaleString("ar-LY", { hour12: false }),
    };

    setDebts((prev) => [newDebt, ...prev]);

    const txnId = generateTransactionId("DBT");
    dispatchCloudMutation("saveDebt", `تسجيل دين ${name}`, txnId, newDebt, () =>
      cloudSaveDebt(apiUrl, newDebt, txnId)
    );
  };

  const handleRecordDebtPayment = (debtId: string, amount: number) => {
    let updatedDebt: Debt | null = null;
    setDebts((prev) =>
      prev.map((d) => {
        if (d.id !== debtId) return d;
        const newPaid = Number(d.paid) + amount;
        const newRemaining = Math.max(0, Number(d.original) - newPaid);
        const newStatus =
          newRemaining === 0 ? "مغلق" : newPaid > 0 ? "مدفوع جزئياً" : "مفتوح";

        const updated: Debt = {
          ...d,
          paid: newPaid,
          remaining: newRemaining,
          status: newStatus,
          updatedAt: new Date().toLocaleString("ar-LY", { hour12: false }),
        };
        updatedDebt = updated;
        return updated;
      })
    );

    if (updatedDebt) {
      const txnId = generateTransactionId("DBTP");
      const debtSnapshot = updatedDebt;
      dispatchCloudMutation("saveDebt", `دفعة دين #${debtId}`, txnId, debtSnapshot, () =>
        cloudSaveDebt(apiUrl, debtSnapshot, txnId)
      );
    }
  };

  const handleCloseDebt = (debtId: string) => {
    let updatedDebt: Debt | null = null;
    setDebts((prev) =>
      prev.map((d) => {
        if (d.id !== debtId) return d;
        const updated: Debt = {
          ...d,
          paid: d.original,
          remaining: 0,
          status: "مغلق",
          updatedAt: new Date().toLocaleString("ar-LY", { hour12: false }),
        };
        updatedDebt = updated;
        return updated;
      })
    );

    if (updatedDebt) {
      const txnId = generateTransactionId("DBTC");
      const debtSnapshot = updatedDebt;
      dispatchCloudMutation("saveDebt", `إغلاق دين #${debtId}`, txnId, debtSnapshot, () =>
        cloudSaveDebt(apiUrl, debtSnapshot, txnId)
      );
    }
  };

  // Expenses & Daily Closing Handlers
  const handleAddExpense = async (data: {
    amount: number;
    category: ExpenseCategory | string;
    note: string;
    date: string;
    recordedDuringClose?: boolean;
  }): Promise<Expense | null> => {
    if (isUserBusinessDayClosed(dailyClosings, data.date, currentUser) && currentUser?.role !== "admin") {
      showToast("حسابك مغلق لهذا اليوم! إضافة مصروف ليوم مغلق يتطلب صلاحية المالك", "error");
      return null;
    }

    const txnId = generateTransactionId("EXP");
    const newExpense: Expense = {
      id: "EXP-" + Date.now().toString().slice(-6) + Math.random().toString(36).slice(2, 4).toUpperCase(),
      transactionId: txnId,
      date: data.date || getLocalDateYMD(),
      timestamp: new Date().toLocaleString("ar-LY", { hour12: false }),
      amount: Number(data.amount),
      category: data.category || "أخرى",
      note: (data.note || "").trim(),
      recordedByName: currentUser?.userTitle || currentUser?.username || "المستخدم",
      recordedByAccount: currentUser?.username || "store",
      recordedByRole: currentUser?.role || "admin",
      recordedDuringClose: Boolean(data.recordedDuringClose),
      editHistory: [],
    };

    setExpenses((prev) => [newExpense, ...prev]);

    const res = await dispatchCloudMutation(
      "addExpense",
      `مصروف ${newExpense.amount.toFixed(2)} د.ل`,
      txnId,
      newExpense,
      () => cloudAddExpense(apiUrl, newExpense)
    );

    if (res.synced) {
      showToast(`✓ تم حفظ المصروف (${newExpense.amount.toFixed(2)} د.ل) وتحديث التقارير`, "success");
    }
    return newExpense;
  };

  const handleUpdateExpense = async (
    expenseId: string,
    updates: {
      amount: number;
      category: ExpenseCategory | string;
      note: string;
      overrideReason?: string;
    }
  ) => {
    const existing = expenses.find((e) => e.id === expenseId);
    if (!existing) return;

    const closed = isUserBusinessDayClosed(dailyClosings, existing.date, currentUser);
    if (closed && currentUser?.role !== "admin") {
      showToast("يوم عملك مغلق! المالك فقط يملك صلاحية تعديل مصروف يوم مغلق مع توثيق السبب", "error");
      return;
    }
    if (closed && (!updates.overrideReason || !updates.overrideReason.trim())) {
      showToast("يرجى إدخال سبب التعديل لأن اليوم مغلق", "error");
      return;
    }

    const updatedExpense = applyExpenseUpdate(existing, {
      amount: updates.amount,
      category: updates.category,
      note: updates.note,
      editedByName: currentUser?.userTitle || currentUser?.username || "المستخدم",
      editedByRole: currentUser?.role || "admin",
      overrideReason: updates.overrideReason,
    });

    setExpenses((prev) => prev.map((e) => (e.id === expenseId ? updatedExpense : e)));

    const txnId = generateTransactionId("EXPU");
    const res = await dispatchCloudMutation(
      "updateExpense",
      `تعديل مصروف ${expenseId}`,
      txnId,
      updatedExpense,
      () => cloudUpdateExpense(apiUrl, updatedExpense, txnId)
    );
    if (res.synced) {
      showToast("✓ تم تحديث المصروف وحفظ سجل التعديل في التقارير", "success");
    }
  };

  const handleCompleteDayClose = async (
    closing: DailyClosing
  ): Promise<{ synced: boolean; queued: boolean; offline?: boolean; message?: string }> => {
    const closingKey = getClosingMergeKey(closing);

    if (apiUrl && !isDemoMode) {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        const msg =
          "لا يوجد اتصال بالإنترنت — تعذر حفظ الإغلاق اليومي في السحابة. تحقق من الاتصال ثم أعد المحاولة.";
        setCloudHealth((prev) => ({
          ...prev,
          status: "offline",
          browserOnline: false,
          cloudReachable: false,
        }));
        showToast(msg, "error", 5500);
        return { synced: false, queued: false, offline: true, message: msg };
      }

      const res = await cloudCloseDay(apiUrl, closing);
      if (!res.ok) {
        const msg =
          res.message ||
          "فشل حفظ الإغلاق اليومي في السحابة. يرجى المحاولة مجدداً.";
        setCloudHealth((prev) => ({
          ...prev,
          status: res.offline ? "offline" : "online",
          cloudReachable: !res.offline,
          lastError: msg,
        }));
        showToast(msg, "error", 6000);
        return {
          synced: false,
          queued: false,
          offline: Boolean(res.offline),
          message: msg,
        };
      }

      const nextQueue = removeOutboxOperation(outboxQueueRef.current, closing.transactionId);
      if (nextQueue.length !== outboxQueueRef.current.length) {
        setOutboxQueue(nextQueue);
      }
      setCloudHealth({
        status: nextQueue.length > 0 ? "pending" : "online",
        browserOnline: true,
        cloudReachable: true,
        lastVerifiedAt: new Date().toLocaleTimeString("ar-LY"),
        pendingCount: nextQueue.length,
      });
    }

    setDailyClosings((prev) => {
      const rest = prev.filter((c) => getClosingMergeKey(c) !== closingKey);
      return [closing, ...rest];
    });

    if (apiUrl && !isDemoMode) {
      triggerInstantCloudSync(500);
    }

    showToast(
      `✓ تم إغلاق اليوم (${closing.date}) لحساب "${closing.closedByName}" وحفظه في السحابة بنجاح`,
      "success",
      4500
    );
    return { synced: true, queued: false };
  };

  const handleRefreshDailyClosings = async () => {
    if (!apiUrl || isDemoMode) {
      showToast("التقارير محفوظة محلياً في الوضع الحالي", "info");
      return;
    }
    setIsRefreshingClosings(true);
    try {
      const freshClosings = await cloudGetDailyClosings(apiUrl, currentUser);
      if (freshClosings && Array.isArray(freshClosings)) {
        setDailyClosings(freshClosings);
        showToast(`✓ تم تحديث التقارير اليومية من السحابة (${freshClosings.length} تقرير)`, "success");
      } else {
        showToast("تعذر جلب التقارير اليومية من السحابة حالياً", "error");
      }
    } catch {
      showToast("حدث خطأ أثناء تحديث التقارير اليومية", "error");
    } finally {
      setIsRefreshingClosings(false);
    }
  };

  const handleReopenClosedDay = async (
    date: string,
    reason: string,
    closingId?: string,
    targetAccount?: string,
    targetName?: string
  ) => {
    if (currentUser?.role !== "admin") {
      showToast("عذراً، إعادة فتح اليوم المغلق متاحة لمالك المتجر فقط", "error");
      return;
    }
    const cleanReason = reason.trim();
    if (!cleanReason) {
      showToast("يرجى كتابة سبب إعادة فتح اليوم في السجل", "error");
      return;
    }

    const byName = currentUser?.userTitle || currentUser?.username || "المالك";
    const byAccount = currentUser?.username || "owner";
    const at = new Date().toLocaleString("ar-LY", { hour12: false });

    const matchesClosing = (c: DailyClosing) => {
      if (closingId && c.id === closingId) return true;
      if (c.date !== date) return false;
      if (targetAccount && (c.closedByAccount || "").toLowerCase() === targetAccount.toLowerCase()) {
        return true;
      }
      if (targetName && (c.closedByName || "").toLowerCase() === targetName.toLowerCase()) {
        return true;
      }
      return !closingId && !targetAccount && !targetName;
    };

    setDailyClosings((prev) =>
      prev.map((c) =>
        matchesClosing(c)
          ? {
              ...c,
              status: "مفتوح",
              overrideLogs: [
                ...(c.overrideLogs || []),
                {
                  at,
                  byName,
                  byAccount,
                  action: "إعادة فتح اليوم",
                  reason: cleanReason,
                },
              ],
            }
          : c
      )
    );

    const txnId = generateTransactionId("REOP");
    const reopenPayload = {
      date,
      closingId,
      targetAccount,
      targetName,
      transactionId: txnId,
      byName,
      byAccount,
      reason: cleanReason,
    };

    const res = await dispatchCloudMutation(
      "reopenDay",
      `إعادة فتح يوم ${date}`,
      txnId,
      reopenPayload,
      () => cloudReopenDay(apiUrl, reopenPayload)
    );
    if (res.synced) {
      showToast(`✓ تم إعادة فتح يوم (${date}) وتوثيق السبب في السجل`, "success");
    }
  };

  // Current time state
  const [currentTime, setCurrentTime] = useState<string>("");

  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      const dateStr = now.toLocaleDateString("ar-LY", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      const timeStr = now.toLocaleTimeString("ar-LY", {
        hour: "2-digit",
        minute: "2-digit",
      });
      setCurrentTime(`${dateStr} • ${timeStr}`);
    };
    updateTime();
    const interval = setInterval(updateTime, 30000);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#121418] text-slate-900 dark:text-slate-100 font-['Tajawal',sans-serif] selection:bg-[#c5834e] selection:text-white" dir="rtl">
      <ToastContainer toasts={toasts} removeToast={removeToast} />

      {/* Screen 1: Splash Screen */}
      {screen === "splash" && <SplashScreen onComplete={handleSplashComplete} />}

      {/* Screen 2: Landing Screen */}
      {screen === "landing" && (
        <LandingScreen
          onOpenLogin={() => setIsLoginOpen(true)}
          onEnterDemo={handleEnterDemo}
          onOpenRegister={() => setIsRegisterOpen(true)}
          onOpenAdmin={() => setIsAdminLoginOpen(true)}
          subscriptionPlans={subscriptionPlans}
          theme={theme}
          onToggleTheme={toggleTheme}
        />
      )}

      {/* Screen: Admin Dashboard */}
      {screen === "admin" && (
        <React.Suspense
          fallback={
            <div className="fixed inset-0 flex items-center justify-center bg-slate-950/80 text-white" dir="rtl">
              <div className="flex items-center gap-3 rounded-2xl border border-slate-700 bg-slate-900 px-5 py-4 text-xs font-bold">
                <i className="fa-solid fa-spinner fa-spin text-[#c5834e]"></i>
                <span>جاري فتح لوحة الإدارة...</span>
              </div>
            </div>
          }
        >
          <AdminDashboard
            subscribers={subscribers}
            onAddSubscriber={handleAddSubscriber}
            onUpdateSubscriber={handleUpdateSubscriber}
            onDeleteSubscriber={handleDeleteSubscriber}
            onSyncSubscribers={(newSubs) => setSubscribers(newSubs)}
            onLoginAsStore={handleLoginAsStore}
            onClose={() => setScreen("landing")}
            adminPassword={adminPassword}
            onChangeAdminPassword={handleChangeAdminPassword}
            masterScriptUrl={masterScriptUrl}
            onSaveMasterScriptUrl={handleSaveMasterScriptUrl}
            subscriptionPlans={subscriptionPlans}
            onSaveSubscriptionPlans={(newPlans) => {
              setSubscriptionPlans(newPlans);
              saveSubscriptionPlans(newPlans);
            }}
            systemCode={systemCode}
            onChangeSystemCode={(code) => {
              setSystemCodeState(code);
              setSystemCode(code);
            }}
            showToast={showToast}
          />
        </React.Suspense>
      )}

      {/* Screen 3: Main Application */}
      {screen === "app" && (() => {
        const isOwnerAdmin = currentUser?.role === "admin";
        const currentStoreCode = typeof window !== "undefined" ? localStorage.getItem(STORAGE_KEYS.LICENSE_KEY) || "" : "";
        const storedDeliveryFlag = typeof window !== "undefined" ? localStorage.getItem("rtg_delivery_enabled") : null;
        const activeSubscriber = subscribers.find(
          (s) => (currentStoreCode && s.storeCode === currentStoreCode) || (currentUser?.username && s.username === currentUser.username)
        );
        const storeDeliveryEnabled =
          activeSubscriber !== undefined && typeof activeSubscriber.deliveryEnabled === "boolean"
            ? activeSubscriber.deliveryEnabled
            : storedDeliveryFlag !== "false";
        const userPerms = currentUser?.permissions || ["pos", "orders", "delivery", "inventory", "dashboard", "daily_reports", "debts"];
        const canAccessPos = isOwnerAdmin || userPerms.includes("pos");
        const canAccessOrders = isOwnerAdmin || userPerms.includes("orders");
        const canAccessDelivery = storeDeliveryEnabled && (isOwnerAdmin || userPerms.includes("delivery"));
        const canAccessInventory = isOwnerAdmin || userPerms.includes("inventory");
        const canAccessDashboard = isOwnerAdmin || userPerms.includes("dashboard");
        const canAccessDailyReports = isOwnerAdmin || userPerms.includes("daily_reports");
        const canAccessDebts = isOwnerAdmin || userPerms.includes("debts");
        const canAccessUsers = isOwnerAdmin;

        return (
        <div className="min-h-screen flex flex-col lg:flex-row w-full overflow-x-hidden">
          {/* Post-login Initial Data Sync Overlay */}
          {isInitialLoginLoading && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
              <div className="w-full max-w-sm rounded-3xl border border-slate-200/80 dark:border-slate-700/80 bg-white dark:bg-slate-900 p-7 text-center shadow-2xl">
                <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200/70 dark:border-amber-500/30">
                  <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#c5834e]/30 border-t-[#c5834e]"></div>
                </div>
                <h2 className="text-base font-black text-slate-900 dark:text-white">
                  جاري تجهيز المتجر وتنزيل البيانات...
                </h2>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  يتم الآن جلب المنتجات والفواتير والديون مباشرة من السحابة. ستختفي النافذة تلقائياً فور اكتمال التحميل.
                </p>
              </div>
            </div>
          )}

          {/* Single unified waiting sheet is rendered at the bottom of PosCashier to prevent duplicate overlays */}

          {/* Large Post-Order QR Camera Modal */}
          <QuickDarbQrModal
            apiUrl={apiUrl}
            delivery={postOrderQrDelivery}
            onClose={() => setPostOrderQrDelivery(null)}
            onLinked={(refCode) => {
              try {
                const raw = localStorage.getItem("rtg_darb_deliveries_cache");
                const cached: DarbDeliveryRecord[] = raw ? JSON.parse(raw) : [];
                const next = cached.map((d) =>
                  postOrderQrDelivery && d.shipmentId === postOrderQrDelivery.shipmentId
                    ? { ...d, reference: refCode }
                    : d
                );
                localStorage.setItem("rtg_darb_deliveries_cache", JSON.stringify(next));
              } catch {}
              setPostOrderQrDelivery(null);
              if (canAccessDelivery) setActiveTab("delivery");
            }}
            showToast={showToast}
          />

          {/* Desktop Professional Sidebar */}
          <aside className="hidden lg:flex w-64 bg-white dark:bg-[#0d121f] text-slate-700 dark:text-slate-300 flex-col shrink-0 border-l border-slate-200 dark:border-slate-800 z-40 sticky top-0 h-screen transition-colors duration-200">
            <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <RtgLogo size="header" />
                <div className="text-right">
                  <h1 className="text-sm font-black tracking-tight text-slate-900 dark:text-white">RTG-SYSTEM</h1>
                  <p className="text-[10px] text-slate-400 font-medium truncate max-w-[120px]" title={shopName}>
                    {shopName}
                  </p>
                </div>
              </div>
            </div>

            <nav className="flex-1 py-4 px-3 space-y-1 overflow-y-auto">
              <div className="px-3 py-2 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                القائمة الرئيسية
              </div>

              {canAccessPos && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("pos");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "pos"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-cash-register text-sm w-4 text-center"></i>
                    <span>كاشير البيع المباشر</span>
                  </div>
                  <span className="text-[10px] bg-slate-100 dark:bg-slate-800 px-1.5 py-0.5 rounded text-slate-500 dark:text-slate-400">POS</span>
                </motion.button>
              )}

              {canAccessOrders && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("orders");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "orders"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-receipt text-sm w-4 text-center"></i>
                    <span>سجل الفواتير</span>
                  </div>
                  <span className="text-[10px] bg-[#c5834e]/20 text-[#c5834e] px-2 py-0.5 rounded-full font-mono font-bold">
                    {orders.length}
                  </span>
                </motion.button>
              )}

              {canAccessDelivery && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => { soundFx.playClick(); setActiveTab("delivery"); }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "delivery"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3"><i className="fa-solid fa-truck-fast text-sm w-4 text-center"></i><span>شركة التوصيل</span></div>
                  <span className="text-[10px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full text-slate-500 dark:text-slate-400 font-mono">
                    {deliveryCount || orders.filter((o) => o.deliveryType === "توصيل").length}
                  </span>
                </motion.button>
              )}

              {canAccessInventory && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("inventory");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "inventory"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-boxes-stacked text-sm w-4 text-center"></i>
                    <span>إدارة المخزن والجرد</span>
                  </div>
                  <span className="text-[10px] bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-full text-slate-500 dark:text-slate-400 font-mono">
                    {Object.keys(products).length}
                  </span>
                </motion.button>
              )}

              {(canAccessDashboard || canAccessDebts) && (
                <div className="pt-4 pb-2 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  التقارير والديون
                </div>
              )}

              {canAccessDashboard && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("dashboard");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "dashboard"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-chart-pie text-sm w-4 text-center"></i>
                    <span>لوحة التقارير المالية</span>
                  </div>
                </motion.button>
              )}

              {canAccessDailyReports && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("daily_reports");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "daily_reports"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-calendar-check text-sm w-4 text-center"></i>
                    <span>التقارير اليومية</span>
                  </div>
                  <span className="text-[10px] bg-[#c5834e]/20 text-[#c5834e] px-2 py-0.5 rounded-full font-mono font-bold">
                    {dailyClosings.length}
                  </span>
                </motion.button>
              )}

              {canAccessDebts && (
                <motion.button
                  whileTap={{ scale: 0.98 }}
                  onClick={() => {
                    soundFx.playClick();
                    setActiveTab("debts");
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                    activeTab === "debts"
                      ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <i className="fa-solid fa-hand-holding-dollar text-sm w-4 text-center"></i>
                    <span>سجل الديون والمعاملات</span>
                  </div>
                  <span className="text-[10px] bg-amber-500/20 text-amber-500 px-2 py-0.5 rounded-full font-mono font-bold">
                    {debts.length}
                  </span>
                </motion.button>
              )}

              {/* Dynamic RBAC: Employee & Permissions Management (Store Owner Admin Only) */}
              {canAccessUsers && (
                <>
                  <div className="pt-4 pb-2 px-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    إدارة النظام والموظفين
                  </div>
                  <motion.button
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("users_management");
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-bold transition-all text-right cursor-pointer ${
                      activeTab === "users_management"
                        ? "bg-[#c5834e]/15 text-[#c5834e] border-r-4 border-[#c5834e] shadow-sm font-extrabold"
                        : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/80 hover:text-slate-900 dark:hover:text-slate-200"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <i className="fa-solid fa-users-gear text-sm w-4 text-center text-[#c5834e]"></i>
                      <span>إدارة الموظفين والصلاحيات</span>
                    </div>
                    <span className="text-[10px] bg-[#c5834e]/20 text-[#c5834e] px-2 py-0.5 rounded-full font-mono font-bold">
                      {users.length}
                    </span>
                  </motion.button>
                </>
              )}
            </nav>

            {/* Sidebar User Footer */}
            <div className="p-4 bg-slate-50 dark:bg-slate-950/70 border-t border-slate-200 dark:border-slate-800/80 mt-auto flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs text-white font-bold shadow-sm ${
                    isOwnerAdmin
                      ? "bg-gradient-to-tr from-[#c5834e] to-[#e6a570]"
                      : "bg-gradient-to-tr from-blue-600 to-indigo-500"
                  }`}
                >
                  {isOwnerAdmin ? (
                    <i className="fa-solid fa-crown text-[11px]"></i>
                  ) : (
                    <i className="fa-solid fa-user-tie text-[11px]"></i>
                  )}
                </div>
                <div className="flex flex-col text-right">
                  <span
                    className="text-xs text-slate-900 dark:text-white font-bold truncate max-w-[110px]"
                    title={currentUser?.userTitle || (isOwnerAdmin ? "المالك / المدير" : "موظف")}
                  >
                    {currentUser?.userTitle || (isOwnerAdmin ? "المالك / المدير" : "موظف")}
                  </span>
                  <span className="text-[10px] text-slate-400 flex items-center gap-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        isOwnerAdmin ? "bg-[#c5834e]" : "bg-blue-400"
                      }`}
                    ></span>
                    {isOwnerAdmin ? "مالك المتجر (100%)" : "موظف بصلاحيات"}
                  </span>
                </div>
              </div>
              <button
                onClick={() => setIsLogoutOpen(true)}
                className="w-7 h-7 rounded-lg text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 flex items-center justify-center transition-colors cursor-pointer"
                title="تسجيل الخروج"
              >
                <i className="fa-solid fa-power-off text-xs"></i>
              </button>
            </div>
          </aside>

          {/* Main Area */}
          <div className="flex-1 flex flex-col min-w-0">
            {/* Top Professional Header */}
            <header
              id="mainHeader"
              className="h-16 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between shrink-0 shadow-sm sticky top-0 z-30 transition-colors duration-200"
            >
              <div className="flex items-center gap-3">
                <div className="lg:hidden flex items-center gap-2">
                  <RtgLogo size="header" />
                  <span className="text-xs font-black text-slate-900 dark:text-white">RTG-SYSTEM</span>
                </div>
                <h1 className="hidden sm:block text-sm sm:text-base font-bold text-slate-800 dark:text-white">
                  منظومة RTG-SYSTEM المتكاملة
                </h1>
                {isDemoMode ? (
                  <span className="px-2.5 py-1 bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 text-[10px] font-bold rounded-full border border-amber-200 dark:border-amber-500/20 flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse"></span>
                    وضع تجريبي
                  </span>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleSyncData()}
                      className={`px-2.5 py-1 text-[10px] font-bold rounded-full border flex items-center gap-1.5 cursor-pointer transition-colors ${
                        cloudHealth.status === "offline"
                          ? "bg-red-50 dark:bg-red-500/10 text-red-700 dark:text-red-400 border-red-200 dark:border-red-500/20"
                          : outboxQueue.length > 0 || cloudHealth.status === "pending"
                          ? "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20"
                          : "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-200 dark:border-emerald-500/20"
                      }`}
                      title="انقر للتحقق من الاتصال والمزامنة الفورية"
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          cloudHealth.status === "offline"
                            ? "bg-red-500"
                            : outboxQueue.length > 0 || cloudHealth.status === "pending"
                            ? "bg-amber-500 animate-pulse"
                            : "bg-emerald-500 animate-pulse"
                        }`}
                      ></span>
                      <span>
                        {cloudHealth.status === "offline"
                          ? outboxQueue.length > 0
                            ? `غير متصل (${outboxQueue.length} بانتظار المزامنة)`
                            : "غير متصل بالإنترنت"
                          : cloudHealth.status === "syncing"
                          ? "جاري المزامنة..."
                          : outboxQueue.length > 0
                          ? `محفوظ مؤقتاً (${outboxQueue.length} بانتظار الإرسال)`
                          : "متصل ومزامن"}
                      </span>
                    </button>
                  </div>
                )}

                {/* User Role Badge in Header */}
                <div className="hidden md:flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700/60 rounded-full text-[11px] font-bold">
                  <i
                    className={`fa-solid ${
                      isOwnerAdmin ? "fa-crown text-amber-500" : "fa-id-badge text-[#c5834e]"
                    } text-xs`}
                  ></i>
                  <span className="text-slate-700 dark:text-slate-200">
                    {currentUser?.userTitle || (isOwnerAdmin ? "المالك" : "موظف")}
                  </span>
                  <span className="text-[10px] px-1.5 py-0.2 rounded bg-amber-500/15 text-[#c5834e] font-mono">
                    {currentUser?.username}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-2 sm:gap-4">
                <div className="hidden md:flex items-center gap-2 text-slate-500 dark:text-slate-400 text-xs font-medium">
                  <i className="fa-regular fa-calendar text-slate-400"></i>
                  <span>{currentTime || "المنظومة جاهزة"}</span>
                </div>

                <div className="flex items-center gap-1.5 border-r border-slate-200 dark:border-slate-800 pr-2 sm:pr-4">
                  {/* Live Notification Bell */}
                  {(() => {
                    const outOfStock = Object.entries(products || {}).filter(([, p]) => (Number(p.qty) || 0) <= 0);
                    const lowStock = Object.entries(products || {}).filter(([, p]) => {
                      const q = Number(p.qty) || 0;
                      return q > 0 && q <= 3;
                    });
                    const deferredOrders = orders.filter((o) => o.deliveryType === "مؤجل" || o.status === "مؤجل");
                    const alerts: Array<{ id: string; icon: string; tone: string; title: string; detail: string; targetTab: "inventory" | "delivery" | "orders" }> = [];
                    if (outOfStock.length > 0) {
                      alerts.push({
                        id: "out_of_stock",
                        icon: "fa-circle-exclamation",
                        tone: "text-rose-500",
                        title: `نفاد ${outOfStock.length} منتج من المخزن`,
                        detail: outOfStock.slice(0, 2).map(([, p]) => p.name).join("، "),
                        targetTab: "inventory",
                      });
                    }
                    if (lowStock.length > 0) {
                      alerts.push({
                        id: "low_stock",
                        icon: "fa-triangle-exclamation",
                        tone: "text-amber-500",
                        title: `مخزون منخفض (${lowStock.length} منتج)`,
                        detail: lowStock.slice(0, 2).map(([, p]) => `${p.name} (${p.qty})`).join("، "),
                        targetTab: "inventory",
                      });
                    }
                    if (deferredOrders.length > 0 && canAccessDelivery) {
                      alerts.push({
                        id: "deferred_orders",
                        icon: "fa-clock",
                        tone: "text-sky-500",
                        title: `${deferredOrders.length} فاتورة مؤجلة جاهزة للربط`,
                        detail: "يمكنك ربطها بطلبية توصيل من صفحة التوصيل.",
                        targetTab: "delivery",
                      });
                    }
                    const unreadCount = alerts.length > 0 && notifDismissedAt < Date.now() - 1000 * 60 * 60 * 6 ? alerts.length : (notifDismissedAt === 0 ? alerts.length : 0);
                    return (
                      <div className="relative">
                        <motion.button
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => {
                            setNotifOpen((prev) => !prev);
                          }}
                          className="relative w-9 h-9 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer"
                          title="الإشعارات الفورية"
                        >
                          <i className="fa-solid fa-bell text-xs"></i>
                          {unreadCount > 0 && (
                            <span className="absolute -top-1 -left-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-black flex items-center justify-center shadow-sm">
                              {unreadCount}
                            </span>
                          )}
                        </motion.button>
                        <AnimatePresence>
                          {notifOpen && (
                            <motion.div
                              initial={{ opacity: 0, y: 8, scale: 0.97 }}
                              animate={{ opacity: 1, y: 0, scale: 1 }}
                              exit={{ opacity: 0, y: 6, scale: 0.97 }}
                              className="absolute left-0 top-11 z-50 w-72 sm:w-80 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#141923] shadow-2xl overflow-hidden"
                              dir="rtl"
                            >
                              <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
                                <span className="text-xs font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                                  <i className="fa-solid fa-bell text-[#c5834e]"></i>
                                  <span>التنبيهات الفورية</span>
                                </span>
                                {alerts.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const now = Date.now();
                                      setNotifDismissedAt(now);
                                      try { localStorage.setItem("rtg_notif_seen_at", String(now)); } catch {}
                                      setNotifOpen(false);
                                    }}
                                    className="text-[10px] font-bold text-[#c5834e] hover:underline cursor-pointer"
                                  >
                                    قراءة الكل
                                  </button>
                                )}
                              </div>
                              <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                                {alerts.length === 0 ? (
                                  <div className="px-4 py-6 text-center text-xs text-slate-400">
                                    <i className="fa-regular fa-circle-check text-2xl mb-1.5 block text-emerald-500/70"></i>
                                    لا توجد تنبيهات جديدة — كل شيء ممتاز!
                                  </div>
                                ) : (
                                  alerts.map((alert) => (
                                    <button
                                      key={alert.id}
                                      type="button"
                                      onClick={() => {
                                        setActiveTab(alert.targetTab);
                                        setNotifOpen(false);
                                      }}
                                      className="w-full px-3.5 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/70 transition-colors flex items-start gap-2.5 cursor-pointer"
                                    >
                                      <i className={`fa-solid ${alert.icon} ${alert.tone} mt-0.5 text-sm shrink-0`}></i>
                                      <div className="min-w-0">
                                        <p className="text-xs font-bold text-slate-800 dark:text-slate-100">{alert.title}</p>
                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{alert.detail}</p>
                                      </div>
                                    </button>
                                  ))
                                )}
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    );
                  })()}

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      toggleTheme();
                    }}
                    className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer text-[11px] font-bold"
                    title={`المظهر الحالي: ${THEME_META[theme].label} — اضغط للتبديل للوضع التالي`}
                  >
                    <i className={`fa-solid ${THEME_META[theme].icon} ${THEME_META[theme].color} text-xs`}></i>
                    <span className="hidden sm:inline">{THEME_META[theme].label}</span>
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.05 }}
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      handleSyncData();
                    }}
                    disabled={isSyncing}
                    className="h-9 px-2.5 sm:px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors cursor-pointer text-xs font-bold"
                    title="تحديث ومزامنة فورية مع السحابة"
                  >
                    <i className={`fa-solid fa-rotate ${isSyncing ? "fa-spin text-[#c5834e]" : "text-slate-400"} text-xs`}></i>
                    <span className="hidden md:inline">{isSyncing ? "جاري التحديث..." : "تحديث فوري"}</span>
                  </motion.button>

                  <motion.button
                    whileHover={{ scale: 1.06 }}
                    whileTap={{ scale: 0.94 }}
                    onClick={() => {
                      soundFx.playClick();
                      setIsLogoutOpen(true);
                    }}
                    className="w-9 h-9 rounded-lg border border-red-200 dark:border-red-500/20 bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 flex items-center justify-center hover:bg-red-100 dark:hover:bg-red-500/20 transition-colors cursor-pointer"
                    title="تسجيل الخروج"
                  >
                    <i className="fa-solid fa-power-off text-xs"></i>
                  </motion.button>
                </div>
              </div>
            </header>

            {/* Mobile / Tablet Horizontal Navigation Bar */}
            <nav
              id="mainNav"
              className="lg:hidden bg-white/95 dark:bg-[#0d121f]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 py-2 sticky top-16 z-20 transition-colors duration-200 shadow-xs"
            >
              <div className="flex items-center gap-2 overflow-x-auto no-scrollbar scroll-smooth touch-pan-x py-0.5">
                {canAccessPos && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("pos");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "pos"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-cash-register text-xs"></i>
                    <span>كاشير البيع</span>
                  </motion.button>
                )}

                {canAccessOrders && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("orders");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "orders"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-receipt text-xs"></i>
                    <span>الفواتير</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        activeTab === "orders"
                          ? "bg-white/20 text-white"
                          : "bg-[#c5834e]/15 text-[#c5834e]"
                      }`}
                    >
                      {orders.length}
                    </span>
                  </motion.button>
                )}

                {canAccessDelivery && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => { soundFx.playClick(); setActiveTab("delivery"); }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "delivery"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-truck-fast text-xs"></i>
                    <span>التوصيل</span>
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-mono ${activeTab === "delivery" ? "bg-white/25 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300"}`}>
                      {deliveryCount || orders.filter((o) => o.deliveryType === "توصيل").length}
                    </span>
                  </motion.button>
                )}

                {canAccessInventory && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("inventory");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "inventory"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-boxes-stacked text-xs"></i>
                    <span>المخزن</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        activeTab === "inventory"
                          ? "bg-white/20 text-white"
                          : "bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-400"
                      }`}
                    >
                      {Object.keys(products).length}
                    </span>
                  </motion.button>
                )}

                {canAccessDashboard && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("dashboard");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "dashboard"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-chart-pie text-xs"></i>
                    <span>التقارير</span>
                  </motion.button>
                )}

                {canAccessDailyReports && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("daily_reports");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "daily_reports"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-calendar-check text-xs"></i>
                    <span>التقارير اليومية</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        activeTab === "daily_reports"
                          ? "bg-white/20 text-white"
                          : "bg-[#c5834e]/15 text-[#c5834e]"
                      }`}
                    >
                      {dailyClosings.length}
                    </span>
                  </motion.button>
                )}

                {canAccessDebts && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("debts");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "debts"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-hand-holding-dollar text-xs"></i>
                    <span>الديون</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        activeTab === "debts"
                          ? "bg-white/20 text-white"
                          : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {debts.length}
                    </span>
                  </motion.button>
                )}

                {canAccessUsers && (
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    onClick={() => {
                      soundFx.playClick();
                      setActiveTab("users_management");
                    }}
                    className={`shrink-0 whitespace-nowrap px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
                      activeTab === "users_management"
                        ? "bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white shadow-md shadow-[#c5834e]/25 scale-[1.02]"
                        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"
                    }`}
                  >
                    <i className="fa-solid fa-users-gear text-xs"></i>
                    <span>الموظفين</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold ${
                        activeTab === "users_management"
                          ? "bg-white/20 text-white"
                          : "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                      }`}
                    >
                      {users.length}
                    </span>
                  </motion.button>
                )}
              </div>
            </nav>

            {/* Main Content Area */}
            <main className="flex-1 p-3 sm:p-5 lg:p-6 w-full max-w-7xl mx-auto overflow-y-auto">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15, ease: "easeOut" }}
                >
                  {activeTab === "pos" && canAccessPos && (
                    <PosCashier
                      apiUrl={apiUrl}
                      products={products}
                      onOrderCreated={handleOrderCreated}
                      showToast={showToast}
                      onOpenPrintModal={(order) => setPrintOrder(order)}
                      cashierName={
                        currentUser?.role === "admin"
                          ? (currentUser.userTitle?.includes("المالك")
                              ? currentUser.userTitle
                              : `${currentUser?.username || "محمد"} (المالك)`)
                          : (currentUser?.userTitle || currentUser?.username || "كاشير")
                      }
                      currentUser={currentUser}
                      orders={orders}
                      shopName={shopName}
                      isDayClosed={isUserBusinessDayClosed(dailyClosings, getLocalDateYMD(), currentUser)}
                      todayDateStr={getLocalDateYMD()}
                      deliveryEnabled={canAccessDelivery}
                      onOwnerReopenDay={(reason) => {
                        const todayClosing = dailyClosings.find(
                          (c) =>
                            c.date === getLocalDateYMD() &&
                            (c.closedByRole || "admin") === "admin"
                        );
                        return handleReopenClosedDay(
                          getLocalDateYMD(),
                          reason,
                          todayClosing?.id,
                          todayClosing?.closedByAccount,
                          todayClosing?.closedByName
                        );
                      }}
                    />
                  )}

                  <React.Suspense
                    fallback={
                      <div className="flex items-center justify-center py-16">
                        <div className="flex items-center gap-2.5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3 text-xs font-bold text-slate-600 dark:text-slate-300 shadow-sm">
                          <i className="fa-solid fa-spinner fa-spin text-[#c5834e]"></i>
                          <span>جاري تحميل الصفحة...</span>
                        </div>
                      </div>
                    }
                  >
                  {activeTab === "orders" && canAccessOrders && (
                    <OrdersList
                      orders={orders}
                      onUpdateStatus={handleUpdateOrderStatus}
                      onTriggerReturn={(invoiceId) => setReturnInvoiceId(invoiceId)}
                      onOpenPrintModal={(order) => setPrintOrder(order)}
                      currentUser={currentUser}
                      shopName={shopName}
                    />
                  )}

                  {activeTab === "delivery" && canAccessDelivery && (
                    <DeliveryPage
                      apiUrl={apiUrl}
                      orders={orders}
                      products={products}
                      onOrderCreated={handleOrderCreated}
                      cashierName={
                        currentUser?.role === "admin"
                          ? (currentUser.userTitle?.includes("المالك")
                              ? currentUser.userTitle
                              : `${currentUser?.username || "محمد"} (المالك)`)
                          : (currentUser?.userTitle || currentUser?.username || "كاشير")
                      }
                      onRefreshOrders={() => handleSyncData()}
                      showToast={showToast}
                    />
                  )}

                  {activeTab === "inventory" && canAccessInventory && (
                    <InventoryManager
                      products={products}
                      onAddProduct={handleAddProduct}
                      onUpdateProduct={handleUpdateProduct}
                      onRestockProduct={handleRestockProduct}
                      onDeleteProduct={handleDeleteProduct}
                      onUpdatePrice={handleUpdatePrice}
                      showToast={showToast}
                      shopName={shopName}
                      currentUser={currentUser}
                    />
                  )}

                  {activeTab === "dashboard" && canAccessDashboard && (
                    <DashboardReports
                      orders={orders}
                      products={products}
                      expenses={expenses}
                      dailyClosings={dailyClosings}
                      currentUser={currentUser}
                      shopName={shopName || "RTG-SYSTEM"}
                      onRefreshOrders={() => handleSyncData()}
                      onAddExpense={handleAddExpense}
                      onUpdateExpense={handleUpdateExpense}
                      onReopenClosedDay={handleReopenClosedDay}
                    />
                  )}

                  {activeTab === "daily_reports" && canAccessDailyReports && (
                    <DailyClosingReports
                      dailyClosings={dailyClosings}
                      expenses={expenses}
                      currentUser={currentUser}
                      shopName={shopName || "RTG-SYSTEM"}
                      isRefreshing={isRefreshingClosings}
                      onRefreshClosings={handleRefreshDailyClosings}
                      onReopenClosedDay={handleReopenClosedDay}
                      showToast={showToast}
                    />
                  )}

                  {activeTab === "debts" && canAccessDebts && (
                    <DebtsTracker
                      debts={debts}
                      onAddOrUpdateDebt={handleAddOrUpdateDebt}
                      onRecordPayment={handleRecordDebtPayment}
                      onCloseDebt={handleCloseDebt}
                      showToast={showToast}
                      shopName={shopName || "RTG-SYSTEM"}
                    />
                  )}

                  {activeTab === "users_management" && canAccessUsers && (
                    <UsersManagement
                      users={users}
                      apiUrl={apiUrl}
                      cloudUrl={apiUrl}
                      shopName={shopName || "متجر RTG"}
                      storeUsername={currentUser?.username || "RTG-USER"}
                      storeUnifiedUsername={currentUser?.username || "RTG-USER"}
                      deliveryEnabled={storeDeliveryEnabled}
                      onUpdateUsers={(updatedUsers) => {
                        setUsers(updatedUsers);
                        try {
                          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(updatedUsers));
                        } catch {}
                      }}
                      onUsersUpdated={(updatedUsers) => {
                        setUsers(updatedUsers);
                        try {
                          localStorage.setItem(STORAGE_KEYS.USERS, JSON.stringify(updatedUsers));
                        } catch {}
                      }}
                      showToast={showToast}
                    />
                  )}
                  </React.Suspense>
                </motion.div>
              </AnimatePresence>
            </main>
          </div>
        </div>
        );
      })()}

      {/* Modals */}
      <LoginModal
        isOpen={isLoginOpen}
        onClose={() => setIsLoginOpen(false)}
        onSuccess={handleLoginSuccess}
        showToast={showToast}
        subscribers={subscribers}
        masterScriptUrl={masterScriptUrl}
        onSubscribersRefreshed={(newSubs) => setSubscribers(newSubs)}
      />

      <AdminLoginModal
        isOpen={isAdminLoginOpen}
        onClose={() => setIsAdminLoginOpen(false)}
        onSuccess={() => {
          setIsAdminLoginOpen(false);
          setScreen("admin");
        }}
        masterScriptUrl={masterScriptUrl}
        onUpdateMasterScriptUrl={handleSaveMasterScriptUrl}
        showToast={showToast}
      />

      <RegisterModal
        isOpen={isRegisterOpen}
        onClose={() => setIsRegisterOpen(false)}
        showToast={showToast}
        subscriptionPlans={subscriptionPlans}
      />

      <PrintModal
        order={printOrder}
        shopName={shopName}
        onClose={() => setPrintOrder(null)}
      />

      <ReturnModal
        invoiceId={returnInvoiceId}
        onConfirm={handleConfirmReturn}
        onClose={() => setReturnInvoiceId(null)}
      />

      <LogoutModal
        isOpen={isLogoutOpen}
        orders={orders}
        expenses={expenses}
        dailyClosings={dailyClosings}
        shopName={shopName}
        currentUser={currentUser}
        onNormalLogout={handleConfirmLogout}
        onAddExpenseDuringClose={(data) => handleAddExpense(data)}
        onCompleteDayClose={handleCompleteDayClose}
        onClose={() => setIsLogoutOpen(false)}
      />

      {/* Global Mobile-Ready PDF / Document Viewer Modal */}
      <DocumentViewerModal />
    </div>
  );
}
