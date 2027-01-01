import {
  DailyClosing,
  Expense,
  ExpenseCategory,
  ExpenseEditLog,
  Order,
  ProductsMap,
  UserSession,
} from "../types";

/**
 * Normalize Arabic/Eastern digits to standard ASCII digits (0-9) and strip invisible Unicode marks.
 */
export function normalizeDigits(raw: string): string {
  if (!raw) return "";
  return String(raw)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[\u200E\u200F\u061C\uFEFF\u200B-\u200D]/g, "")
    .trim();
}

/**
 * Escape HTML special characters safely before inserting user-controlled text into print/PDF HTML templates.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Return local calendar date in YYYY-MM-DD format.
 */
export function getLocalDateYMD(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Extract YYYY-MM-DD from any order/expense date string if possible.
 */
export function extractDateYMD(rawDate: string): string | null {
  if (!rawDate) return null;
  const clean = normalizeDigits(rawDate);

  const mYMD = clean.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (mYMD) {
    return `${mYMD[1]}-${mYMD[2].padStart(2, "0")}-${mYMD[3].padStart(2, "0")}`;
  }

  const mDMY = clean.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (mDMY) {
    return `${mDMY[3]}-${mDMY[2].padStart(2, "0")}-${mDMY[1].padStart(2, "0")}`;
  }

  const parsed = new Date(clean.replace(/[،,]/g, " "));
  if (!isNaN(parsed.getTime())) {
    return getLocalDateYMD(parsed);
  }

  return null;
}

export function isReturnOrderStatus(status?: string): boolean {
  const st = (status || "").trim();
  return st === "راجع" || st === "مرتجع" || st.includes("رجع");
}

export interface FinancialSummary {
  grossSales: number;
  netSales: number;
  salesNetProfit: number;
  invoicesCount: number;
  validInvoicesCount: number;
  returnsCount: number;
  returnsTotal: number;
  totalExpenses: number;
  netFinancialResult: number; // Explicitly salesNetProfit - totalExpenses (NO double deduction)
}

/**
 * Compute consistent financial summary across Dashboard Reports, Daily Closing, and Monthly Reports.
 * Strictly avoids deducting expenses twice: order.profit is sales net profit before store expenses.
 */
export function calculateFinancialSummary(
  orders: Order[],
  expenses: Expense[]
): FinancialSummary {
  let grossSales = 0;
  let netSales = 0;
  let salesNetProfit = 0;
  let validInvoicesCount = 0;
  let returnsCount = 0;
  let returnsTotal = 0;

  for (const ord of orders) {
    const total = Number(ord.total || 0);
    const profit = Number(ord.profit || 0);
    grossSales += total;

    if (isReturnOrderStatus(ord.status)) {
      returnsCount += 1;
      returnsTotal += total;
    } else {
      validInvoicesCount += 1;
      netSales += total;
      salesNetProfit += profit;
    }
  }

  let totalExpenses = 0;
  for (const exp of expenses) {
    const amt = Number(exp.amount || 0);
    if (Number.isFinite(amt) && amt > 0) {
      totalExpenses += amt;
    }
  }

  return {
    grossSales,
    netSales,
    salesNetProfit,
    invoicesCount: orders.length,
    validInvoicesCount,
    returnsCount,
    returnsTotal,
    totalExpenses,
    netFinancialResult: salesNetProfit - totalExpenses,
  };
}

/**
 * Update an existing expense in-place while appending an immutable audit log entry.
 * Never duplicates the expense record.
 */
export function applyExpenseUpdate(
  existing: Expense,
  updates: {
    amount: number;
    category: ExpenseCategory | string;
    note: string;
    editedByName: string;
    editedByRole: "admin" | "employee";
    overrideReason?: string;
    editedAt?: string;
  }
): Expense {
  const editedAt = updates.editedAt || new Date().toLocaleString("ar-LY");
  const cleanAmount = Number(updates.amount);
  const cleanCategory = (updates.category || existing.category || "أخرى").trim();
  const cleanNote = (updates.note || "").trim();

  const logEntry: ExpenseEditLog = {
    editedAt,
    editedByName: updates.editedByName,
    editedByRole: updates.editedByRole,
    previousAmount: Number(existing.amount),
    newAmount: cleanAmount,
    previousCategory: existing.category,
    newCategory: cleanCategory,
    previousNote: existing.note || "",
    newNote: cleanNote,
    ...(updates.overrideReason ? { overrideReason: updates.overrideReason.trim() } : {}),
  };

  return {
    ...existing,
    amount: cleanAmount,
    category: cleanCategory,
    note: cleanNote,
    updatedAt: editedAt,
    editHistory: [...(existing.editHistory || []), logEntry],
  };
}

export interface InventoryCapitalSummary {
  totalCapital: number;
  totalUnits: number;
  pricedProductsCount: number;
  missingCostCount: number;
  missingCostNames: string[];
}

/**
 * Dynamically calculate inventory capital:
 * sum of (available qty * unit purchase cost) across all products.
 * Products missing a valid cost (> 0) are tracked without inventing values.
 */
export function calculateInventoryCapital(products: ProductsMap): InventoryCapitalSummary {
  let totalCapital = 0;
  let totalUnits = 0;
  let pricedProductsCount = 0;
  const missingCostNames: string[] = [];

  for (const [, prod] of Object.entries(products || {})) {
    const qty = Math.max(0, Number(prod?.qty) || 0);
    const cost = Number(prod?.cost);
    totalUnits += qty;

    if (Number.isFinite(cost) && cost > 0) {
      pricedProductsCount += 1;
      totalCapital += qty * cost;
    } else {
      missingCostNames.push(prod?.name || "منتج");
    }
  }

  return {
    totalCapital,
    totalUnits,
    pricedProductsCount,
    missingCostCount: missingCostNames.length,
    missingCostNames,
  };
}

function slugifyUserKey(raw: string): string {
  const clean = (raw || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return clean || "user";
}

/**
 * Build a deterministic per-account daily closing ID so Owner and Employees close independently.
 */
export function buildUserClosingId(dateYMD: string, session?: UserSession | null): string {
  if (!session) return `CLOSE-${dateYMD}`;
  const role = session.role === "employee" ? "employee" : "admin";
  const slug = slugifyUserKey(session.username || session.userTitle || role);
  return `CLOSE-${dateYMD}__${role}__${slug}`;
}

export function isClosingForUser(closing: DailyClosing, session?: UserSession | null): boolean {
  if (!closing) return false;
  if (!session) return closing.closedByRole === "admin";

  const sRole = session.role === "employee" ? "employee" : "admin";
  if ((closing.closedByRole || "admin") !== sRole) return false;

  const expectedId = buildUserClosingId(closing.date, session);
  if (closing.id === expectedId) return true;

  // Legacy admin closing ID compatibility (CLOSE-YYYY-MM-DD)
  if (sRole === "admin" && closing.id === `CLOSE-${closing.date}`) return true;

  const sAcc = (session.username || "").trim().toLowerCase();
  const sTitle = (session.userTitle || "").trim().toLowerCase();
  const cAcc = (closing.closedByAccount || "").trim().toLowerCase();
  const cName = (closing.closedByName || "").trim().toLowerCase();

  if (sRole === "admin") {
    if (cName.includes("المالك") || cName.includes("المدير")) return true;
    return Boolean((sAcc && cAcc === sAcc) || (sTitle && cName === sTitle));
  }

  return Boolean((sTitle && cName === sTitle) || (sAcc && cAcc === sAcc));
}

export function isExpenseForUser(expense: Expense, session?: UserSession | null): boolean {
  if (!expense) return false;
  if (!session) return true;

  const sRole = session.role === "employee" ? "employee" : "admin";
  if ((expense.recordedByRole || "admin") !== sRole) return false;

  const sAcc = (session.username || "").trim().toLowerCase();
  const sTitle = (session.userTitle || "").trim().toLowerCase();
  const eAcc = (expense.recordedByAccount || "").trim().toLowerCase();
  const eName = (expense.recordedByName || "").trim().toLowerCase();

  if (sRole === "admin") {
    if (eName.includes("المالك") || eName.includes("المدير")) return true;
    if (!eAcc && !eName) return true;
    return Boolean((sAcc && eAcc === sAcc) || (sTitle && eName === sTitle));
  }

  return Boolean(
    (sTitle && (eName === sTitle || eName.includes(sTitle) || sTitle.includes(eName))) ||
      (sAcc && eAcc === sAcc)
  );
}

/**
 * Each account closes strictly with invoices recorded under that account/name.
 */
export function isOrderForUserClosing(order: Order, session?: UserSession | null): boolean {
  if (!order) return false;
  if (!session) return true;

  const cashier = (order.cashierName || "").trim();
  const cLower = cashier.toLowerCase();
  const sAcc = (session.username || "").trim().toLowerCase();
  const sTitle = (session.userTitle || "").trim().toLowerCase();

  const isOwnerOrder =
    !cashier ||
    cLower.includes("المالك") ||
    cLower.includes("المدير العام") ||
    cLower.includes("مدير المتجر");

  if (session.role === "admin") {
    if (isOwnerOrder) return true;
    return Boolean((sTitle && cLower === sTitle) || (sAcc && cLower === sAcc));
  }

  if (isOwnerOrder) return false;
  if (sTitle && (cLower === sTitle || cLower.includes(sTitle) || sTitle.includes(cLower))) {
    return true;
  }
  if (sAcc && cLower === sAcc) {
    return true;
  }
  return false;
}

/**
 * Check if a given YYYY-MM-DD business date currently has a closed DailyClosing record
 * for the specified user (independent per account), or globally if no session is supplied.
 */
export function getDayClosingRecord(
  dailyClosings: DailyClosing[],
  dateYMD: string,
  session?: UserSession | null
): DailyClosing | undefined {
  if (session) {
    return dailyClosings.find((c) => c.date === dateYMD && isClosingForUser(c, session));
  }
  return dailyClosings.find((c) => c.date === dateYMD);
}

export function getUserDayClosingRecord(
  dailyClosings: DailyClosing[],
  dateYMD: string,
  session?: UserSession | null
): DailyClosing | undefined {
  return getDayClosingRecord(dailyClosings, dateYMD, session);
}

export function isBusinessDayClosed(
  dailyClosings: DailyClosing[],
  dateYMD: string = getLocalDateYMD(),
  session?: UserSession | null
): boolean {
  const rec = getDayClosingRecord(dailyClosings, dateYMD, session);
  return Boolean(rec && rec.status === "مغلق");
}

export function isUserBusinessDayClosed(
  dailyClosings: DailyClosing[],
  dateYMD: string = getLocalDateYMD(),
  session?: UserSession | null
): boolean {
  return isBusinessDayClosed(dailyClosings, dateYMD, session);
}
