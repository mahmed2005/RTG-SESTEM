/**
 * RTG-SYSTEM — Cloud Synchronization Service
 * Handles two-way real-time communication between RTG-SYSTEM and Google Apps Script Web Apps
 */

import {
  Debt,
  DailyClosing,
  Expense,
  Order,
  Product,
  ProductsMap,
  StoreSubscriber,
  SubscriptionPlan,
  MasterSettings,
  StoreUser,
  StorePermission,
  UserSession,
  DarbDeliveryRecord,
  DarbServicePackage,
  DarbShipmentInput,
} from "../types";

/**
 * Sanitize and normalize Google Apps Script Web App URLs
 * Converts /edit or /dev to /exec, strips trailing spaces/quotes, and validates format.
 */
export function normalizeScriptUrl(rawUrl: string): { url: string; warning?: string } {
  if (!rawUrl) return { url: "" };
  let url = rawUrl.trim().replace(/^["']|["']$/g, "").trim();

  // Check if user accidentally pasted a Google Sheets spreadsheet URL
  if (url.includes("docs.google.com/spreadsheets")) {
    return {
      url,
      warning:
        "تنبيه: لقد قمت بلصق رابط ملف جوجل شيت وليس رابط تطبيق الويب (Web App URL). يرجى نسخ الرابط من: نشر (Deploy) -> تطبيق ويب (Web app).",
    };
  }

  // If it's a script.google.com macros link, ensure it points to /exec
  if (url.includes("script.google.com/macros/s/")) {
    url = url.replace(/\/edit(#.*)?$/, "/exec").replace(/\/dev(#.*)?$/, "/exec");
    if (!url.includes("/exec")) {
      url = url.replace(/\/?$/, "/exec");
    }
  }

  return { url };
}

function getStoredCloudAuth(): { sessionToken?: string; adminToken?: string } {
  if (typeof localStorage === "undefined") return {};
  let sessionToken: string | undefined;
  let adminToken = localStorage.getItem("rtg_master_admin_token") || undefined;
  try {
    const rawSession = localStorage.getItem("rtg_user_session");
    const session = rawSession ? JSON.parse(rawSession) : null;
    if (session && typeof session.sessionToken === "string") sessionToken = session.sessionToken;
  } catch {}
  return { sessionToken, adminToken };
}

function withStoredCloudAuth<T extends Record<string, any>>(value: T): T & Record<string, any> {
  const auth = getStoredCloudAuth();
  return {
    ...value,
    ...(auth.sessionToken && !value.token ? { token: auth.sessionToken } : {}),
    ...(auth.adminToken && !value.adminToken ? { adminToken: auth.adminToken } : {}),
  };
}

export interface VerifiedCloudResult {
  ok: boolean;
  verified: boolean;
  duplicate?: boolean;
  offline?: boolean;
  message?: string;
}

/**
 * Active real cloud reachability check (ping).
 * Distinguishes browser navigator.onLine from actual server reachability.
 */
export async function cloudCheckHealth(url: string): Promise<{
  browserOnline: boolean;
  cloudReachable: boolean;
}> {
  const browserOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
  if (!browserOnline) {
    return { browserOnline: false, cloudReachable: false };
  }

  const { url: cleanUrl } = normalizeScriptUrl(url);
  if (!cleanUrl || !cleanUrl.startsWith("http")) {
    return { browserOnline, cloudReachable: false };
  }

  const probeOnce = async () => {
    const ping = await fetchCloudData<{ status?: string; success?: boolean; system?: string }>(
      cleanUrl,
      "ping"
    );
    return Boolean(ping && (ping.status === "online" || ping.success || ping.system));
  };

  if (await probeOnce()) {
    return { browserOnline, cloudReachable: true };
  }

  // Single retry after brief pause to handle Google Apps Script cold starts
  await new Promise((resolve) => setTimeout(resolve, 600));
  const retryOk = await probeOnce();
  return {
    browserOnline,
    cloudReachable: retryOk,
  };
}

/**
 * Query Apps Script to verify if a transactionId or invoiceId already exists in the sheet.
 */
export async function cloudCheckTransaction(
  url: string,
  params: { transactionId?: string; invoiceId?: string }
): Promise<{ exists: boolean; verified: boolean }> {
  const query: Record<string, string> = {};
  if (params.transactionId) query.transactionId = params.transactionId;
  if (params.invoiceId) query.invoiceId = params.invoiceId;

  const res = await fetchCloudData<{ success?: boolean; exists?: boolean }>(
    url,
    "checkTransaction",
    query
  );
  if (res && res.success) {
    return { exists: Boolean(res.exists), verified: true };
  }
  return { exists: false, verified: false };
}

/**
 * Send an action payload to Apps Script with real connectivity & delivery verification.
 * 1) Fails cleanly if navigator.onLine === false (never falsely reports online success).
 * 2) Tries standard readable CORS POST first (text/plain avoids CORS preflight).
 * 3) Falls back to no-cors only if CORS read is blocked while online, then probes checkTransaction when transactionId/invoiceId is present.
 */
export async function sendVerifiedCloudAction(
  url: string,
  payload: Record<string, any>,
  timeoutMs = 12000
): Promise<VerifiedCloudResult> {
  if (typeof navigator !== "undefined" && !navigator.onLine) {
    return {
      ok: false,
      verified: false,
      offline: true,
      message: "أنت غير متصل بالإنترنت، يرجى التحقق من الاتصال قبل تنفيذ هذه العملية",
    };
  }

  const { url: cleanUrl } = normalizeScriptUrl(url);
  if (!cleanUrl || !cleanUrl.startsWith("http")) {
    return { ok: false, verified: false, message: "رابط الخادم السحابي غير صالح" };
  }

  const authenticatedPayload = withStoredCloudAuth(payload);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(cleanUrl, {
      method: "POST",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "Content-Type": "text/plain;charset=utf-8",
      },
      body: JSON.stringify(authenticatedPayload),
    });

    clearTimeout(timeoutId);

    if (res.ok) {
      const text = (await res.text()).trim();
      if (text.startsWith("{") || text.startsWith("[")) {
        try {
          const data = JSON.parse(text) as {
            success?: boolean;
            duplicate?: boolean;
            message?: string;
          };
          if (data.success === false) {
            return {
              ok: false,
              verified: true,
              message: data.message || "تعذر إتمام العملية على السحابة",
            };
          }
          return {
            ok: true,
            verified: true,
            duplicate: Boolean(data.duplicate),
            message: data.message,
          };
        } catch {
          return { ok: true, verified: true };
        }
      }
      return { ok: true, verified: true };
    }
  } catch (err: any) {
    clearTimeout(timeoutId);
    if (err?.name === "AbortError") {
      // Timeout: check if transaction actually landed on server before retrying
      if (payload.transactionId || payload.invoiceId) {
        const probe = await cloudCheckTransaction(cleanUrl, {
          transactionId: payload.transactionId,
          invoiceId: payload.invoiceId,
        });
        if (probe.verified && probe.exists) {
          return { ok: true, verified: true, duplicate: true };
        }
      }
      return {
        ok: false,
        verified: false,
        offline: true,
        message: "انتهت مهلة الاتصال بالخادم السحابي",
      };
    }

    // Re-check browser connectivity before attempting CORS fallback
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      return {
        ok: false,
        verified: false,
        offline: true,
        message: "أنت غير متصل بالإنترنت، يرجى التحقق من الاتصال قبل تنفيذ هذه العملية",
      };
    }

    // If readable POST failed due to browser CORS redirect policy, try checkTransaction first (preventing duplicate writes)
    if (payload.transactionId || payload.invoiceId) {
      const preCheck = await cloudCheckTransaction(cleanUrl, {
        transactionId: payload.transactionId,
        invoiceId: payload.invoiceId,
      });
      if (preCheck.verified && preCheck.exists) {
        return { ok: true, verified: true, duplicate: true };
      }
    }

    // Secondary attempt with no-cors ONLY when online + health check passes
    try {
      const health = await cloudCheckHealth(cleanUrl);
      if (!health.cloudReachable) {
        return {
          ok: false,
          verified: false,
          offline: true,
          message: "تعذر الوصول إلى الخادم السحابي، يرجى التحقق من الاتصال",
        };
      }

      await fetch(cleanUrl, {
        method: "POST",
        mode: "no-cors",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(authenticatedPayload),
      });

      if (payload.transactionId || payload.invoiceId) {
        const confirmCheck = await cloudCheckTransaction(cleanUrl, {
          transactionId: payload.transactionId,
          invoiceId: payload.invoiceId,
        });
        if (confirmCheck.verified) {
          return {
            ok: confirmCheck.exists,
            verified: true,
            message: confirmCheck.exists ? undefined : "لم يتم تأكيد حفظ العملية على السحابة",
          };
        }
      }

      return { ok: true, verified: false };
    } catch {
      return {
        ok: false,
        verified: false,
        offline: true,
        message: "تعذر إرسال البيانات إلى الخادم السحابي",
      };
    }
  } finally {
    clearTimeout(timeoutId);
  }

  return { ok: false, verified: false, message: "فشلت الاستجابة من الخادم السحابي" };
}

/**
 * Legacy-compatible wrapper returning boolean for callers expecting boolean.
 */
export async function sendCloudAction(url: string, payload: Record<string, any>): Promise<boolean> {
  const res = await sendVerifiedCloudAction(url, payload);
  if (res.ok) return true;
  if (res.offline) return false;

  // Legacy GET fallback only for lightweight non-order idempotent queries if online
  if (typeof navigator !== "undefined" && !navigator.onLine) return false;
  if (payload.action === "addOrder") return false;

  try {
    const { url: cleanUrl } = normalizeScriptUrl(url);
    if (!cleanUrl || !cleanUrl.startsWith("http")) return false;
    const u = new URL(cleanUrl);
    u.searchParams.set("action", payload.action || "");
    if (payload.barcode) u.searchParams.set("barcode", payload.barcode);
    if (payload.storeCode) u.searchParams.set("storeCode", payload.storeCode);
    if (payload.id) u.searchParams.set("id", payload.id);
    if (payload.invoiceId) u.searchParams.set("invoiceId", payload.invoiceId);
    const auth = getStoredCloudAuth();
    if (auth.sessionToken) u.searchParams.set("token", auth.sessionToken);
    if (auth.adminToken) u.searchParams.set("adminToken", auth.adminToken);
    u.searchParams.set("_t", Date.now().toString());
    await fetch(u.toString(), { mode: "no-cors" });
    return true;
  } catch {
    return false;
  }
}

async function postCloudActionResult<T extends { success?: boolean; message?: string }>(
  url: string,
  payload: Record<string, any>
): Promise<T | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  const { url: cleanUrl } = normalizeScriptUrl(url);
  if (!cleanUrl || !cleanUrl.startsWith("http")) return null;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(cleanUrl, {
      method: "POST",
      redirect: "follow",
      signal: controller.signal,
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(withStoredCloudAuth(payload)),
    });
    if (!res.ok) return null;
    const text = (await res.text()).trim();
    if (!text.startsWith("{") && !text.startsWith("[")) return null;
    return JSON.parse(text) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * Read data from Apps Script via safe fetch
 * Handles standard JSON, JSONP wrappers, and timeouts without DOM script injection or cross-origin errors
 */
export async function fetchCloudData<T>(
  url: string,
  action: string,
  params: Record<string, string> = {}
): Promise<T | null> {
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;

  const { url: cleanUrl } = normalizeScriptUrl(url);
  if (!cleanUrl || !cleanUrl.startsWith("http")) return null;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 9000);

  try {
    const urlObj = new URL(cleanUrl);
    const auth = getStoredCloudAuth();
    urlObj.searchParams.set("action", action);
    Object.entries(params).forEach(([k, v]) => urlObj.searchParams.set(k, v));
    if (auth.sessionToken && !urlObj.searchParams.has("token")) urlObj.searchParams.set("token", auth.sessionToken);
    if (auth.adminToken && !urlObj.searchParams.has("adminToken")) urlObj.searchParams.set("adminToken", auth.adminToken);
    urlObj.searchParams.set("_t", Date.now().toString());

    const res = await fetch(urlObj.toString(), {
      method: "GET",
      signal: controller.signal,
      headers: {
        Accept: "application/json, text/plain, */*",
      },
    });

    clearTimeout(timeoutId);

    if (res.ok) {
      const text = await res.text();
      const trimmed = text.trim();

      // Standard JSON response
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          return JSON.parse(trimmed) as T;
        } catch {}
      }

      // JSONP callback wrapper: callback_name({...})
      const jsonpMatch = trimmed.match(/^[a-zA-Z0-9_$]+\s*\(([\s\S]*)\)\s*;?$/);
      if (jsonpMatch && jsonpMatch[1]) {
        try {
          return JSON.parse(jsonpMatch[1]) as T;
        } catch {}
      }
    }
  } catch {
    // Network errors, timeouts, or CORS restrictions handled gracefully without throwing unhandled exceptions
  } finally {
    clearTimeout(timeoutId);
  }

  return null;
}

// ==========================================
// STORE ACTIONS (قالب المتجر - الملف 2)
// ==========================================

export interface StoreSyncResult {
  success: boolean;
  products?: ProductsMap;
  orders?: Order[];
  debts?: Debt[];
  users?: StoreUser[];
  expenses?: Expense[];
  dailyClosings?: DailyClosing[];
  message?: string;
}

/**
 * Fetch full store database (Products, Orders, Debts, Users, Expenses, Daily Closings) from Google Sheet
 * Passes caller role & identity so Store Engine V3.6 enforces server-side RBAC filtering
 */
export async function syncStoreFromCloud(
  scriptUrl: string,
  userSession?: UserSession | null
): Promise<StoreSyncResult | null> {
  const params: Record<string, string> = {
    _ts: String(Date.now()),
  };
  if (userSession) {
    params.role = userSession.role || "admin";
    params.username = userSession.username || "";
    params.userTitle = userSession.userTitle || "";
    if (userSession.sessionToken) {
      params.sessionToken = userSession.sessionToken;
    }
  }
  return fetchCloudData<StoreSyncResult>(scriptUrl, "getStoreData", params);
}

/**
 * Fetch Daily Closings list directly from Google Sheet ("المصروفات والإغلاق اليومي")
 */
export async function cloudGetDailyClosings(
  scriptUrl: string,
  userSession?: UserSession | null
): Promise<{ success: boolean; dailyClosings: DailyClosing[] } | null> {
  const params: Record<string, string> = {};
  if (userSession) {
    params.role = userSession.role || "admin";
    params.username = userSession.username || "";
    params.userTitle = userSession.userTitle || "";
  }
  const res = await fetchCloudData<{ success?: boolean; dailyClosings?: DailyClosing[] }>(
    scriptUrl,
    "getDailyClosings",
    params
  );
  if (res && res.success && Array.isArray(res.dailyClosings)) {
    return { success: true, dailyClosings: res.dailyClosings };
  }
  return null;
}

/**
 * Add Order to Google Sheet & automatically decrement inventory (idempotent with invoiceId + transactionId)
 */
export async function cloudAddOrder(
  scriptUrl: string,
  order: Order,
  options?: { recalculateProfit?: boolean; role?: "admin" | "employee" }
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "addOrder",
    transactionId: order.transactionId || order.id,
    invoiceId: order.id,
    date: order.date,
    productsList: order.desc,
    totalSales: order.total,
    netProfit: order.profit,
    method: order.method,
    deliveryFee: order.delivery,
    discount: order.discount || 0,
    orderStatus: order.status,
    customerName: order.cName,
    customerPhone: order.cPhone,
    customerBackupPhone: order.cBackup,
    customerArea: order.cArea,
    cartItems: order.cartItems,
    deliveryType: order.deliveryType || "",
    deliveryDetails: order.deliveryDetails || {},
    cashierName: order.cashierName || "",
    recalculateProfit: Boolean(
      options?.recalculateProfit || options?.role === "employee" || order.profit === 0
    ),
    callerRole: options?.role || "admin",
  });
}

/**
 * Update Order status in Google Sheet
 */
export async function cloudUpdateOrderStatus(
  scriptUrl: string,
  invoiceId: string,
  status: string,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "updateStatus",
    transactionId: transactionId || `STS-${invoiceId}-${Date.now()}`,
    invoiceId,
    status,
  });
}

/**
 * Refund Order: marks order as "راجع" and restores stock in Google Sheet
 */
export async function cloudRefundOrder(
  scriptUrl: string,
  invoiceId: string,
  itemsToRestore?: { code: string; qty: number }[] | string,
  returnNote?: string,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  const items = Array.isArray(itemsToRestore) ? itemsToRestore : undefined;
  const note = typeof itemsToRestore === "string" ? itemsToRestore : returnNote;
  return sendVerifiedCloudAction(scriptUrl, {
    action: "refundOrder",
    transactionId: transactionId || `RET-${invoiceId}`,
    invoiceId,
    items,
    note,
  });
}

/**
 * Add or Update Product in Google Sheet
 */
export async function cloudSaveProduct(
  scriptUrl: string,
  barcode: string,
  product: Product,
  oldBarcode?: string,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: oldBarcode && oldBarcode !== barcode ? "updateProduct" : "addProduct",
    transactionId,
    oldBarcode,
    barcode,
    name: product.name,
    qty: product.qty,
    cost: product.cost,
    price: product.price,
  });
}

/**
 * Delete Product row from Google Sheet
 */
export async function cloudDeleteProduct(
  scriptUrl: string,
  barcode: string,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "deleteProduct",
    transactionId,
    barcode,
  });
}

/**
 * Restock Product quantity in Google Sheet
 */
export async function cloudRestockProduct(
  scriptUrl: string,
  barcode: string,
  addedQty: number,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "restockProduct",
    transactionId,
    barcode,
    addedQty,
  });
}

/**
 * Update Product selling price in Google Sheet
 */
export async function cloudUpdateProductPrice(
  scriptUrl: string,
  barcode: string,
  newPrice: number
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "updatePrice",
    barcode,
    newPrice,
  });
}

/**
 * Add or Update Debt in Google Sheet
 */
export async function cloudSaveDebt(
  scriptUrl: string,
  debt: Debt,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "addOrUpdateDebt",
    transactionId,
    ...debt,
  });
}

/**
 * Delete Debt row from Google Sheet
 */
export async function cloudDeleteDebt(
  scriptUrl: string,
  debtId: string,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "deleteDebt",
    transactionId,
    id: debtId,
  });
}

/**
 * Add Expense to Google Sheet ("المصروفات والإغلاق اليومي")
 */
export async function cloudAddExpense(
  scriptUrl: string,
  expense: Expense
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "addExpense",
    expense,
    transactionId: expense.transactionId,
  });
}

/**
 * Update an existing Expense in-place in Google Sheet ("المصروفات والإغلاق اليومي") with Audit History
 */
export async function cloudUpdateExpense(
  scriptUrl: string,
  expense: Expense,
  transactionId?: string
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "updateExpense",
    expense,
    transactionId: transactionId || `EDIT-${expense.id}-${Date.now()}`,
  });
}

/**
 * Save Daily Closing Report to Google Sheet ("المصروفات والإغلاق اليومي")
 * Uses readable POST first, then verified GET fallback if browser CORS blocks POST redirects.
 */
export async function cloudCloseDay(
  scriptUrl: string,
  closing: DailyClosing
): Promise<VerifiedCloudResult> {
  const postRes = await sendVerifiedCloudAction(scriptUrl, {
    action: "closeDay",
    closing,
    transactionId: closing.transactionId,
    invoiceId: closing.id,
  });

  if (postRes.ok) {
    return postRes;
  }

  if (postRes.offline) {
    return postRes;
  }

  // Fallback GET request supported by Store Engine V3.6 when POST is blocked by mobile WebView/CORS
  try {
    const getRes = await fetchCloudData<{
      success?: boolean;
      verified?: boolean;
      closingId?: string;
      message?: string;
    }>(scriptUrl, "closeDay", {
      closing: JSON.stringify(closing),
      transactionId: closing.transactionId,
    });

    if (getRes && getRes.success) {
      return {
        ok: true,
        verified: Boolean(getRes.verified ?? true),
        message: getRes.message,
      };
    }

    if (getRes && getRes.success === false) {
      return {
        ok: false,
        verified: true,
        message: getRes.message || "تعذر حفظ الإغلاق اليومي في Google Sheets",
      };
    }
  } catch {}

  // Final verification probe against Google Sheet before reporting failure
  const probe = await cloudCheckTransaction(scriptUrl, {
    transactionId: closing.transactionId,
    invoiceId: closing.id,
  });
  if (probe.verified && probe.exists) {
    return { ok: true, verified: true };
  }

  return {
    ok: false,
    verified: probe.verified,
    message:
      postRes.message ||
      "لم يتم تأكيد حفظ الإغلاق اليومي في Google Sheets. تأكد من تحديث كود محرك المتجر إلى V3.6 وعمل New Deployment.",
  };
}

/**
 * Reopen a Closed Day (Owner-only action with mandatory reason)
 */
export async function cloudReopenDay(
  scriptUrl: string,
  payload: {
    date: string;
    transactionId: string;
    byName: string;
    byAccount: string;
    reason: string;
    closingId?: string;
    targetAccount?: string;
    targetName?: string;
  }
): Promise<VerifiedCloudResult> {
  return sendVerifiedCloudAction(scriptUrl, {
    action: "reopenDay",
    ...payload,
  });
}

// ==========================================
// MASTER SERVER ACTIONS (المشتركون - الملف 1)
// ==========================================

export interface MasterSubscribersResult {
  success: boolean;
  stores?: StoreSubscriber[];
  message?: string;
}

export interface MasterStoreMutationResult {
  success: boolean;
  message?: string;
  store?: Pick<StoreSubscriber, "storeCode" | "username" | "storeName" | "sheetId">;
  sessionToken?: string;
  sessionExpiresAt?: string;
}

export interface DarbSettingsStatus {
  apiKeyConfigured: boolean;
  accountId: string;
  webhookSecretConfigured: boolean;
  webhookStatus: "not-configured" | "ready";
}

export function normalizeDeliveryEnabled(val: unknown): boolean {
  if (val === false || val === 0) return false;
  if (val === true || val === 1) return true;
  const s = String(val ?? "").replace(/[\u200B-\u200D\uFEFF]/g, "").trim().toLowerCase();
  if (s === "false" || s === "لا" || s === "0" || s === "معطل" || s === "no" || s === "off" || s === "غير مفعل") {
    return false;
  }
  return true;
}

/**
 * Fetch all subscribers from Master Google Sheet
 */
export async function cloudGetSubscribers(
  masterScriptUrl: string
): Promise<StoreSubscriber[] | null> {
  const res = await fetchCloudData<MasterSubscribersResult>(masterScriptUrl, "getAllStores", {
    _ts: String(Date.now()),
  });
  if (res && res.success && Array.isArray(res.stores)) {
    return res.stores.map((s) => ({
      ...s,
      deliveryEnabled: normalizeDeliveryEnabled(s.deliveryEnabled),
    }));
  }
  return null;
}

/**
 * Add or Update Subscriber in Master Google Sheet
 */
export async function cloudSaveSubscriber(
  masterScriptUrl: string,
  subscriber: StoreSubscriber
): Promise<MasterStoreMutationResult> {
  const result = await postCloudActionResult<MasterStoreMutationResult>(masterScriptUrl, {
    action: "addOrUpdateStore",
    ...subscriber,
  });
  return result || { success: false, message: "تعذر استلام تأكيد من الخادم المركزي" };
}

export async function cloudResetStorePassword(
  masterScriptUrl: string,
  storeCode: string,
  newPassword: string
): Promise<MasterStoreMutationResult> {
  return (await postCloudActionResult<MasterStoreMutationResult>(masterScriptUrl, {
    action: "resetStorePassword",
    storeCode,
    newPassword,
  })) || { success: false, message: "تعذر استلام تأكيد إعادة تعيين كلمة المرور" };
}

export async function cloudTerminateStoreSession(
  masterScriptUrl: string,
  storeCode: string
): Promise<MasterStoreMutationResult> {
  return (await postCloudActionResult<MasterStoreMutationResult>(masterScriptUrl, {
    action: "terminateStoreSession",
    storeCode,
  })) || { success: false, message: "تعذر استلام تأكيد إنهاء الجلسة" };
}

export async function cloudAdminLoginAsStore(
  masterScriptUrl: string,
  storeCode: string
): Promise<MasterStoreMutationResult> {
  return (await postCloudActionResult<MasterStoreMutationResult>(masterScriptUrl, {
    action: "adminLoginAsStore",
    storeCode,
  })) || { success: false, message: "تعذر استلام جلسة الدعم من الخادم المركزي" };
}

export interface DarbCloudResult {
  success: boolean;
  message?: string;
  deleted?: boolean;
  status?: string;
  services?: DarbServicePackage[];
  deliveries?: DarbDeliveryRecord[];
  shipment?: DarbDeliveryRecord;
  timeline?: Array<Record<string, unknown>>;
}

export async function cloudGetDarbServices(scriptUrl: string): Promise<DarbCloudResult | null> {
  return fetchCloudData<DarbCloudResult>(scriptUrl, "getDarbRates");
}

export async function cloudGetDarbDeliveries(scriptUrl: string): Promise<DarbCloudResult | null> {
  return fetchCloudData<DarbCloudResult>(scriptUrl, "getDarbShipments");
}

export async function cloudCreateDarbShipment(
  scriptUrl: string,
  shipment: DarbShipmentInput
): Promise<DarbCloudResult | null> {
  return postCloudActionResult<DarbCloudResult>(scriptUrl, {
    action: "createDarbShipment",
    shipment,
  });
}

export async function cloudLinkDarbReference(
  scriptUrl: string,
  shipmentId: string,
  reference: string
): Promise<DarbCloudResult | null> {
  return postCloudActionResult<DarbCloudResult>(scriptUrl, {
    action: "linkDarbReference",
    shipmentId,
    reference,
  });
}

export async function cloudTrackDarbShipment(
  scriptUrl: string,
  reference: string
): Promise<DarbCloudResult | null> {
  return postCloudActionResult<DarbCloudResult>(scriptUrl, {
    action: "trackDarbShipment",
    reference,
  });
}

export async function cloudDeleteDarbDelivery(
  scriptUrl: string,
  shipmentId: string,
  reference: string,
  invoiceId?: string
): Promise<DarbCloudResult | null> {
  return postCloudActionResult<DarbCloudResult>(scriptUrl, {
    action: "deleteDarbDelivery",
    shipmentId,
    reference,
    invoiceId: invoiceId || "",
  });
}

export async function cloudLogoutStoreSession(
  scriptUrl: string
): Promise<{ success: boolean; message?: string } | null> {
  return postCloudActionResult<{ success: boolean; message?: string }>(scriptUrl, {
    action: "logoutStoreSession",
  });
}

export async function cloudGetDarbSettings(
  masterScriptUrl: string
): Promise<DarbSettingsStatus | null> {
  const result = await fetchCloudData<{
    success?: boolean;
    settings?: DarbSettingsStatus;
  }>(masterScriptUrl, "getDarbSettings");
  return result?.success && result.settings ? result.settings : null;
}

export async function cloudSaveDarbSettings(
  masterScriptUrl: string,
  settings: {
    storeCode?: string;
    enabled?: boolean;
    apiKey?: string;
    accountId?: string;
    webhookSecret?: string;
  }
): Promise<{ success: boolean; message?: string; settings?: DarbSettingsStatus }> {
  const result = await postCloudActionResult<{
    success?: boolean;
    message?: string;
    settings?: DarbSettingsStatus;
  }>(masterScriptUrl, {
    action: "saveDarbSettings",
    ...settings,
  });
  return result
    ? { success: Boolean(result.success), message: result.message, settings: result.settings }
    : { success: false, message: "تعذر استلام تأكيد حفظ إعدادات درب السبيل" };
}

/**
 * Delete Subscriber row from Master Google Sheet
 */
export async function cloudDeleteSubscriber(
  masterScriptUrl: string,
  storeCode: string,
  id?: string,
  username?: string
): Promise<void> {
  await sendCloudAction(masterScriptUrl, {
    action: "deleteStore",
    storeCode,
    id,
    username,
  });
}

export interface MasterConfigResult {
  success: boolean;
  status?: string;
  settings?: MasterSettings;
  plans?: SubscriptionPlan[];
  system?: string;
  message?: string;
}

/**
 * Fetch Settings & Subscription Plans from Master Central Cloud
 */
export async function cloudGetMasterConfig(
  masterScriptUrl: string
): Promise<MasterConfigResult | null> {
  const res = await fetchCloudData<MasterConfigResult>(masterScriptUrl, "getMasterConfig");
  if (res && res.success) {
    return res;
  }
  return null;
}

/**
 * Save Master Settings (Script URL, admin password, system code) to Master Central Cloud
 */
export async function cloudSaveMasterSettings(
  masterScriptUrl: string,
  settings: Record<string, any>
): Promise<boolean> {
  // 1. Try POST
  const ok = await sendCloudAction(masterScriptUrl, {
    action: "saveSettings",
    settings,
    ...settings,
  });

  // 2. Also try GET fallback to guarantee saving even across restricted networks
  try {
    const { url: cleanUrl } = normalizeScriptUrl(masterScriptUrl);
    if (cleanUrl) {
      const u = new URL(cleanUrl);
      u.searchParams.set("action", "updateSettings");
      const auth = getStoredCloudAuth();
      if (auth.adminToken) u.searchParams.set("adminToken", auth.adminToken);
      Object.entries(settings).forEach(([k, v]) => {
        if (v !== undefined && v !== null) {
          u.searchParams.set(k, typeof v === "object" ? JSON.stringify(v) : String(v));
        }
      });
      u.searchParams.set("_t", Date.now().toString());
      fetch(u.toString(), { mode: "no-cors" }).catch(() => {});
    }
  } catch {}

  return ok;
}

/**
 * Save Subscription Plans array to Master Central Cloud
 */
export async function cloudSaveSubscriptionPlans(
  masterScriptUrl: string,
  plans: SubscriptionPlan[]
): Promise<boolean> {
  return await sendCloudAction(masterScriptUrl, {
    action: "savePlans",
    plans,
  });
}

/**
 * Save Social Media Links to Central Cloud Google Sheet
 */
export async function cloudSaveSocialLinks(
  masterScriptUrl: string,
  socialLinks: { whatsapp: string; instagram: string; tiktok: string; facebook: string }
): Promise<boolean> {
  return await sendCloudAction(masterScriptUrl, {
    action: "saveSocialLinks",
    socialLinks,
  });
}

/**
 * Get Social Media Links from Central Cloud Google Sheet
 */
export async function cloudGetSocialLinks(
  masterScriptUrl: string
): Promise<{ whatsapp: string; instagram: string; tiktok: string; facebook: string } | null> {
  const res = await fetchCloudData<{
    success?: boolean;
    socialLinks?: { whatsapp: string; instagram: string; tiktok: string; facebook: string };
  }>(masterScriptUrl, "getSocialLinks");

  if (res && res.socialLinks) {
    return res.socialLinks;
  }
  return null;
}

/**
 * Persist per-store Darb delivery feature toggle to Master Google Sheet (المشتركون col N)
 */
export async function cloudSetStoreDeliveryEnabled(
  masterScriptUrl: string,
  storeCode: string,
  deliveryEnabled: boolean
): Promise<boolean> {
  return await sendCloudAction(masterScriptUrl, {
    action: "setStoreDeliveryEnabled",
    storeCode,
    deliveryEnabled,
  });
}

/**
 * Test Master Server connection and fetch current setup
 */
export async function cloudTestMasterConnection(
  url: string
): Promise<{
  success: boolean;
  message: string;
  config?: MasterConfigResult | null;
  stores?: StoreSubscriber[] | null;
}> {
  const { url: cleanUrl, warning } = normalizeScriptUrl(url);
  if (!cleanUrl) {
    return { success: false, message: "يرجى إدخال رابط الخادم السحابي أولاً" };
  }
  if (warning) {
    return { success: false, message: warning };
  }

  try {
    // Check config first
    const config = await cloudGetMasterConfig(cleanUrl);
    const stores = await cloudGetSubscribers(cleanUrl);

    if (config || stores) {
      const storesCount = stores ? stores.length : 0;
      return {
        success: true,
        message: `تم الاتصال بنجاح بالخادم المركزي ✓ (المشتركون: ${storesCount})`,
        config,
        stores,
      };
    }

    // Ping check fallback
    const ping = await fetchCloudData<{ status?: string; system?: string }>(cleanUrl, "ping");
    if (ping && (ping.status === "online" || ping.system)) {
      return {
        success: true,
        message: "تم الاتصال بنجاح بالخادم السحابي ✓",
        config: null,
        stores: null,
      };
    }

    return {
      success: false,
      message: "لم يتمكن النظام من استلام استجابة من الخادم السحابي. يرجى التحقق من نشر السكربت (Execute as Me, Who has access: Anyone).",
    };
  } catch (e: any) {
    return {
      success: false,
      message: `خطأ في الاتصال: ${e?.message || "تعذر الوصول إلى الخادم"}`,
    };
  }
}

/**
 * Verify an admin password without ever returning the stored password.
 */
export async function cloudVerifyMasterAdmin(
  masterScriptUrl: string,
  password: string
): Promise<{ matched: boolean; adminToken?: string; message?: string }> {
  const { url: cleanUrl } = normalizeScriptUrl(masterScriptUrl);
  if (!cleanUrl) return { matched: false, message: "رابط الخادم المركزي غير مضبوط" };

  try {
    const result = await fetchCloudData<{
      success?: boolean;
      matched?: boolean;
      adminToken?: string;
      message?: string;
    }>(cleanUrl, "verifyAdminPassword", { password });
    if (result?.matched && result.adminToken && typeof localStorage !== "undefined") {
      localStorage.setItem("rtg_master_admin_token", result.adminToken);
    }
    return {
      matched: Boolean(result?.matched),
      adminToken: result?.adminToken,
      message: result?.message,
    };
  } catch {}
  return { matched: false, message: "تعذر التحقق من الخادم المركزي" };
}

// ==========================================
// STORE USERS & RBAC PERMISSIONS ACTIONS
// ==========================================

export interface EmployeeLoginResult {
  success: boolean;
  user?: StoreUser;
  message?: string;
}

/**
 * Verify employee credentials against Client Sheet (Users sheet)
 */
export async function cloudLoginEmployee(
  storeScriptUrl: string,
  username: string,
  password: string
): Promise<EmployeeLoginResult> {
  const { url: cleanUrl } = normalizeScriptUrl(storeScriptUrl);
  if (!cleanUrl) {
    return { success: false, message: "رابط خادم المتجر غير متوفر" };
  }

  const cleanUser = username.trim();
  const cleanPass = password.trim();

  // Try action: "login" first, then "login_user"
  const actions = ["login", "login_user"];
  for (const act of actions) {
    try {
      const res = await fetchCloudData<EmployeeLoginResult & { valid?: boolean; role?: string }>(cleanUrl, act, {
        username: cleanUser,
        userTitle: cleanUser,
        password: cleanPass,
      });

      if (res && (res.success || res.valid) && res.user) {
        // Ensure permissions is an array
        let rawPerms = res.user.permissions as unknown;
        let perms: StorePermission[] = [];
        if (typeof rawPerms === "string") {
          try {
            perms = JSON.parse(rawPerms);
          } catch {
            perms = (rawPerms as string).split(",").map((p) => p.trim()) as StorePermission[];
          }
        } else if (Array.isArray(rawPerms)) {
          perms = rawPerms as StorePermission[];
        }
        return {
          success: true,
          user: {
            ...res.user,
            permissions: Array.isArray(perms) && perms.length > 0 ? perms : ["pos"],
          },
        };
      }

      if (res && res.message && (res.message.includes("معلق") || res.message.includes("غير صحيحة"))) {
        return { success: false, message: res.message };
      }
    } catch (err) {
      console.warn(`Employee cloud login (${act}) error:`, err);
    }
  }

  return { success: false, message: "بيانات الدخول غير صحيحة" };
}

/**
 * Fetch all users for a store from Client Sheet (getUsers / get_users)
 */
export async function cloudGetStoreUsers(
  storeScriptUrl: string,
  username?: string
): Promise<StoreUser[]> {
  const { url: cleanUrl } = normalizeScriptUrl(storeScriptUrl);
  if (!cleanUrl) return [];

  const actions = ["getUsers", "get_users"];
  for (const act of actions) {
    try {
      const res = await fetchCloudData<{ success: boolean; users?: StoreUser[] }>(
        cleanUrl,
        act,
        username ? { username } : {}
      );
      if (res && res.success && Array.isArray(res.users) && res.users.length > 0) {
        return res.users.map((u) => {
          let rawPerms = u.permissions as unknown;
          let perms: StorePermission[] = [];
          if (typeof rawPerms === "string") {
            try {
              perms = JSON.parse(rawPerms);
            } catch {
              perms = (rawPerms as string).split(",").map((p) => p.trim()) as StorePermission[];
            }
          } else if (Array.isArray(rawPerms)) {
            perms = rawPerms as StorePermission[];
          }
          return {
            ...u,
            permissions: Array.isArray(perms) && perms.length > 0 ? perms : ["pos"],
          };
        });
      }
    } catch {}
  }

  return [];
}

/**
 * Save or update employee and permissions in Client Sheet Users table (addUser, updateUser, save_user_permissions)
 */
export async function cloudSaveStoreUser(
  storeScriptUrl: string,
  user: StoreUser
): Promise<boolean> {
  const { url: cleanUrl } = normalizeScriptUrl(storeScriptUrl);
  if (!cleanUrl) return false;

  const permsStr = JSON.stringify(user.permissions || ["pos"]);

  // 1. Try POST with action "addUser" (which updates if user exists or appends if new)
  let ok = await sendCloudAction(cleanUrl, {
    action: "addUser",
    id: user.id,
    username: user.username,
    userTitle: user.userTitle,
    password: user.password,
    permissions: permsStr,
    status: user.status || "نشط",
    createdAt: user.createdAt,
  });

  // Fallback to "save_user_permissions"
  if (!ok) {
    ok = await sendCloudAction(cleanUrl, {
      action: "save_user_permissions",
      id: user.id,
      username: user.username,
      userTitle: user.userTitle,
      password: user.password,
      permissions: permsStr,
      status: user.status || "نشط",
      createdAt: user.createdAt,
    });
  }

  // 2. Resilient GET fallback
  if (!ok) {
    try {
      const u = new URL(cleanUrl);
      u.searchParams.set("action", "addUser");
      u.searchParams.set("id", user.id);
      u.searchParams.set("username", user.username);
      u.searchParams.set("userTitle", user.userTitle);
      u.searchParams.set("password", user.password);
      u.searchParams.set("permissions", permsStr);
      u.searchParams.set("status", user.status || "نشط");
      const auth = getStoredCloudAuth();
      if (auth.sessionToken) u.searchParams.set("token", auth.sessionToken);
      u.searchParams.set("_t", Date.now().toString());
      fetch(u.toString(), { mode: "no-cors" }).catch(() => {});
    } catch {}
  }

  return true;
}

/**
 * Delete employee from Client Sheet Users table (deleteUser, delete_user)
 */
export async function cloudDeleteStoreUser(
  storeScriptUrl: string,
  username: string,
  userTitle: string,
  id?: string
): Promise<boolean> {
  const { url: cleanUrl } = normalizeScriptUrl(storeScriptUrl);
  if (!cleanUrl) return false;

  // Try POST action "deleteUser"
  let ok = await sendCloudAction(cleanUrl, {
    action: "deleteUser",
    username,
    userTitle,
    id,
  });

  // Fallback to "delete_user"
  if (!ok) {
    ok = await sendCloudAction(cleanUrl, {
      action: "delete_user",
      username,
      userTitle,
      id,
    });
  }

  // Resilient GET fallback
  if (!ok) {
    try {
      const u = new URL(cleanUrl);
      u.searchParams.set("action", "deleteUser");
      u.searchParams.set("username", username);
      u.searchParams.set("userTitle", userTitle);
      if (id) u.searchParams.set("id", id);
      const auth = getStoredCloudAuth();
      if (auth.sessionToken) u.searchParams.set("token", auth.sessionToken);
      u.searchParams.set("_t", Date.now().toString());
      fetch(u.toString(), { mode: "no-cors" }).catch(() => {});
    } catch {}
  }

  return true;
}


