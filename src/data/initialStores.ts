import { StoreSubscriber, SubscriptionPlan } from "../types";
import { safeStorage } from "../utils/storage";

export const DEFAULT_ADMIN_PASSWORD = "";
export const DEFAULT_MASTER_SCRIPT_URL = String((import.meta as any).env?.VITE_MASTER_SCRIPT_URL || "").trim();
export const MASTER_SCRIPT_STORAGE_KEY = "rtg_master_cloud_script_url";
export const ADMIN_PASSWORD_STORAGE_KEY = "rtg_admin_master_password";
export const SUBSCRIBERS_STORAGE_KEY = "rtg_subscribers_master_list";
export const SUBSCRIPTION_PLANS_STORAGE_KEY = "rtg_subscription_plans_list";

export const DEFAULT_SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "plan-1m",
    name: "باقة 1 شهر (تجربة سريعة)",
    months: 1,
    price: 45,
    badge: "مرونة شهرية",
    features: [
      "نظام كاشير بيع مباشر وفوري",
      "إدارة المخزون والتنبيه عند نفاد الكميات",
      "إصدار وطباعة فواتير حرارية وبلوتوث",
      "مزامنة سحابية مستمرة مع خادمك الخاص",
      "دعم فني وتحديثات مستمرة",
    ],
  },
  {
    id: "plan-3m",
    name: "باقة 3 أشهر (الأكثر طلباً)",
    months: 3,
    price: 115,
    originalPrice: 135,
    badge: "الأكثر طلباً 🚀",
    popular: true,
    features: [
      "كافة مميزات المنظومة المتكاملة",
      "إدارة الديون وسجل المرتجعات",
      "تقارير أرباح ومبيعات ورسوم بيانية",
      "مزامنة سحابية فائقة السرعة 24/7",
      "توفير 20 دينار مقارنة بالشهري",
      "دعم فني ذو أولوية عالية",
    ],
  },
  {
    id: "plan-6m",
    name: "باقة 6 أشهر (توفير عالي)",
    months: 6,
    price: 210,
    originalPrice: 270,
    badge: "توفير 60 د.ل",
    features: [
      "كافة مميزات المنظومة بدون أي قيود",
      "ربط خادم سحابي مستقل مشفر للمتجر",
      "نسخ احتياطي تلقائي للبيانات وحمايتها",
      "إمكانية الدخول من أكثر من جهاز في نفس الوقت",
      "دعم فني مباشر ومساعدة في التهيئة",
    ],
  },
  {
    id: "plan-12m",
    name: "باقة سنوية 12 شهر (الأوفر)",
    months: 12,
    price: 350,
    originalPrice: 540,
    badge: "الأوفر والأفضل قيمة 💎",
    features: [
      "اشتراك سنوي كامل بأقل تكلفة شهرية",
      "تجهيز وربط خادم جوجل شيت مجاناً",
      "تحديثات حصرية متميزة على مدار العام",
      "تقارير سنوية شاملة للمبيعات والأرباح",
      "دعم فني VIP على مدار الساعة 24/7",
    ],
  },
];
export const DEMO_SUBSCRIBERS: StoreSubscriber[] = [
  {
    id: "STORE-001",
    storeCode: "RTG-2025",
    username: "almadina",
    password: "",
    storeName: "متجر المدينة للإلكترونيات",
    phone: "0912345678",
    cloudUrl: "",
    startDate: "2026-08-01",
    endDate: "2026-12-31",
    plan: "سنوي",
    status: "نشط",
    notes: "مشترك سنوي تجريبي",
    createdAt: "2026-08-01",
  }
];

export const INITIAL_SUBSCRIBERS: StoreSubscriber[] = [
  {
    id: "STORE-2",
    storeCode: "RTG-8631",
    username: "MAHMED",
    password: "",
    storeName: "RTG-SYSTEM",
    phone: "934590635",
    cloudUrl: "",
    startDate: "2026-09-03",
    endDate: "2026-10-03",
    plan: "شهري",
    status: "نشط",
    notes: "المتجر الأساسي للمنظومة",
    createdAt: "2026-09-03",
  },
  {
    id: "STORE-1",
    storeCode: "RTG-1001",
    username: "store1",
    password: "",
    storeName: "متجر النخبة للتجارة",
    phone: "912345678",
    cloudUrl: "",
    startDate: "2025-01-01",
    endDate: "2026-10-02",
    plan: "سنوي",
    status: "نشط",
    notes: "متجر رئيسي",
    createdAt: "2025-01-01",
  }
];

// Helper functions for storage
export function getSavedSubscribers(): StoreSubscriber[] {
  try {
    const raw = safeStorage.getItem(SUBSCRIBERS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((subscriber) => ({
          ...subscriber,
          password: "",
          cloudUrl: "",
        }));
      }
    }
  } catch (e) {
    console.error("Error reading subscribers:", e);
  }
  return INITIAL_SUBSCRIBERS;
}

export function saveSubscribers(subscribers: StoreSubscriber[]): void {
  try {
    safeStorage.setItem(
      SUBSCRIBERS_STORAGE_KEY,
      JSON.stringify(subscribers.map((subscriber) => ({ ...subscriber, password: "", cloudUrl: "" })))
    );
  } catch (e) {
    console.error("Error saving subscribers:", e);
  }
}

export function getAdminPassword(): string {
  safeStorage.removeItem(ADMIN_PASSWORD_STORAGE_KEY);
  return "";
}

export function setAdminPassword(_newPass: string): void {
  safeStorage.removeItem(ADMIN_PASSWORD_STORAGE_KEY);
}

export function getMasterScriptUrl(): string {
  const saved = safeStorage.getItem(MASTER_SCRIPT_STORAGE_KEY);
  if (saved && saved.trim()) return saved.trim();
 return DEFAULT_MASTER_SCRIPT_URL;
}

export function setMasterScriptUrl(url: string): void {
  if (url.trim()) safeStorage.setItem(MASTER_SCRIPT_STORAGE_KEY, url.trim());
  else safeStorage.removeItem(MASTER_SCRIPT_STORAGE_KEY);
}

export function getSubscriptionPlans(): SubscriptionPlan[] {
  try {
    const raw = safeStorage.getItem(SUBSCRIPTION_PLANS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error("Error reading subscription plans:", e);
  }
  return DEFAULT_SUBSCRIPTION_PLANS;
}

export function saveSubscriptionPlans(plans: SubscriptionPlan[]): void {
  try {
    safeStorage.setItem(SUBSCRIPTION_PLANS_STORAGE_KEY, JSON.stringify(plans));
  } catch (e) {
    console.error("Error saving subscription plans:", e);
  }
}

export interface SocialLinks {
  whatsapp: string;
  instagram: string;
  tiktok: string;
  facebook: string;
}

export const SOCIAL_LINKS_STORAGE_KEY = "rtg_social_links";
export const DEFAULT_SOCIAL_LINKS: SocialLinks = {
  whatsapp: "https://wa.me/218934590635",
  instagram: "https://instagram.com",
  tiktok: "https://tiktok.com",
  facebook: "https://www.facebook.com/profile.php?id=100063457567880",
};

export function getSocialLinks(): SocialLinks {
  try {
    const raw = safeStorage.getItem(SOCIAL_LINKS_STORAGE_KEY);
    if (raw) {
      return { ...DEFAULT_SOCIAL_LINKS, ...JSON.parse(raw) };
    }
  } catch {}
  return DEFAULT_SOCIAL_LINKS;
}

export function saveSocialLinks(links: SocialLinks): void {
  try {
    safeStorage.setItem(SOCIAL_LINKS_STORAGE_KEY, JSON.stringify(links));
  } catch (e) {
    console.error("Error saving social links:", e);
  }
}

export const SYSTEM_CODE_STORAGE_KEY = "rtg_system_code";
export const DEFAULT_SYSTEM_CODE = "RTG-SYSTEM-2025";
export const MASTER_SETTINGS_STORAGE_KEY = "rtg_master_settings";

export function getSystemCode(): string {
  return safeStorage.getItem(SYSTEM_CODE_STORAGE_KEY) || DEFAULT_SYSTEM_CODE;
}

export function setSystemCode(code: string): void {
  safeStorage.setItem(SYSTEM_CODE_STORAGE_KEY, code.trim());
}

export function loadMasterSettings(): {
  masterScriptUrl: string;
  adminPassword: string;
  systemCode: string;
  systemName: string;
  supportPhone: string;
  updatedAt?: string;
} {
  try {
    const raw = safeStorage.getItem(MASTER_SETTINGS_STORAGE_KEY);
    if (raw) {
      const savedSettings = JSON.parse(raw) as Record<string, unknown>;
      if ("adminPassword" in savedSettings) {
        delete savedSettings.adminPassword;
        safeStorage.setItem(MASTER_SETTINGS_STORAGE_KEY, JSON.stringify(savedSettings));
      }
      return {
        masterScriptUrl: getMasterScriptUrl(),
        systemCode: getSystemCode(),
        systemName: "RTG-SYSTEM",
        supportPhone: "0912345678",
        ...savedSettings,
        adminPassword: "",
      };
    }
  } catch {}
  return {
    masterScriptUrl: getMasterScriptUrl(),
    adminPassword: "",
    systemCode: getSystemCode(),
    systemName: "RTG-SYSTEM",
    supportPhone: "0912345678",
  };
}

export function saveMasterSettings(settings: Record<string, any>): void {
  try {
    if (settings.masterScriptUrl !== undefined) setMasterScriptUrl(settings.masterScriptUrl);
    setAdminPassword("");
    if (settings.systemCode !== undefined) setSystemCode(settings.systemCode);
    const safeSettings = { ...settings };
    delete safeSettings.adminPassword;
    safeStorage.setItem(MASTER_SETTINGS_STORAGE_KEY, JSON.stringify(safeSettings));
  } catch (e) {
    console.error("Error saving master settings:", e);
  }
}

// Aliases for convenience
export const loadSubscribers = getSavedSubscribers;
export const loadAdminPassword = getAdminPassword;
export const saveAdminPassword = setAdminPassword;
export const loadMasterScriptUrl = getMasterScriptUrl;
export const saveMasterScriptUrl = setMasterScriptUrl;
export const loadSubscriptionPlans = getSubscriptionPlans;
export const loadSystemCode = getSystemCode;
export const saveSystemCode = setSystemCode;



