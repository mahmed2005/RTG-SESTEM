export interface Product {
  name: string;
  qty: number;
  cost: number;
  price: number;
}

export type ProductsMap = Record<string, Product>;

export interface CartItem {
  code: string;
  name: string;
  price: number;
  cost: number;
  qty: number;
}

export type DarbPaymentBy = "receiver" | "sender" | "sales";

export interface DarbServicePackage {
  _id: string;
  title: string;
  amount?: number;
  currency?: string;
  attributes?: string[] | string;
  isPrimary?: boolean;
  isDisabled?: boolean;
}

export interface DeliveryDetails {
  recipientName: string;
  phone: string;
  city: string;
  area: string;
  address: string;
  serviceId: string;
  serviceTitle: string;
  paymentBy: DarbPaymentBy;
  notes?: string;
}

export interface DarbShipmentInput extends DeliveryDetails {
  invoiceId?: string;
  products: Array<{ title: string; quantity: number; amount: number }>;
}

export interface DarbDeliveryRecord extends DeliveryDetails {
  id: string;
  invoiceId?: string;
  reference: string;
  shipmentId: string;
  status: string;
  location?: string;
  destinationColor?: string;
  driverPhone?: string;
  createdAt?: string;
  updatedAt?: string;
  products?: Array<{ title: string; quantity: number; amount: number }>;
  totalAmount?: number;
}

export interface Order {
  id: string;
  date: string;
  desc: string;
  total: number;
  profit: number;
  method: string;
  delivery: number;
  discount?: number;
  status: "في الانتظار" | "في الطريق" | "تم التوصيل" | "راجع" | string;
  cName: string;
  cPhone: string;
  cBackup?: string;
  cArea?: string;
  deliveryType?: "فوري" | "توصيل" | "مؤجل";
  returnNote?: string;
  cartItems?: CartItem[];
  deliveryDetails?: DeliveryDetails;
  cashierName?: string;
  transactionId?: string;
  closedDayOverrideReason?: string;
}

export type ExpenseCategory =
  | "تشغيل"
  | "نقل وتوصيل"
  | "فواتير وخدمات"
  | "صيانة ومستلزمات"
  | "أخرى";

export interface ExpenseEditLog {
  editedAt: string;
  editedByName: string;
  editedByRole: "admin" | "employee";
  previousAmount: number;
  newAmount: number;
  previousCategory: ExpenseCategory | string;
  newCategory: ExpenseCategory | string;
  previousNote: string;
  newNote: string;
  overrideReason?: string;
}

export interface Expense {
  id: string;
  transactionId: string;
  date: string; // YYYY-MM-DD
  timestamp: string; // Display date-time
  amount: number;
  category: ExpenseCategory | string;
  note: string; // "فيمَ تم صرف المبلغ؟"
  recordedByName: string;
  recordedByAccount: string;
  recordedByRole: "admin" | "employee";
  recordedDuringClose?: boolean;
  updatedAt?: string;
  editHistory: ExpenseEditLog[];
}

export interface DailyClosingOverrideLog {
  at: string;
  byName: string;
  byAccount: string;
  action: "إعادة فتح اليوم" | "تعديل مصروف بعد الإغلاق" | "تعديل عملية يوم مغلق";
  reason: string;
}

export interface DailyClosingExpenseSnapshot {
  id: string;
  amount: number;
  category: string;
  note: string;
  recordedByName: string;
}

export interface DailyClosing {
  id: string;
  transactionId: string;
  date: string; // YYYY-MM-DD
  closedAt: string;
  closedByName: string;
  closedByAccount: string;
  closedByRole: "admin" | "employee";
  status: "مغلق" | "مفتوح";
  grossSales: number;
  netSales: number;
  salesNetProfit: number;
  invoicesCount: number;
  returnsCount: number;
  returnsTotal: number;
  totalExpenses: number;
  netFinancialResult: number; // salesNetProfit - totalExpenses
  expensesSnapshot: DailyClosingExpenseSnapshot[];
  overrideLogs: DailyClosingOverrideLog[];
}

export type OutboxOperationType =
  | "addOrder"
  | "refundOrder"
  | "updateStatus"
  | "saveProduct"
  | "restockProduct"
  | "deleteProduct"
  | "saveDebt"
  | "deleteDebt"
  | "addExpense"
  | "updateExpense"
  | "closeDay"
  | "reopenDay";

export interface OutboxOperation {
  id: string;
  transactionId: string;
  type: OutboxOperationType;
  label: string;
  payload: Record<string, any>;
  createdAt: string;
  attempts: number;
  lastError?: string;
}

export type CloudHealthStatus = "online" | "offline" | "syncing" | "pending";

export interface CloudHealthState {
  status: CloudHealthStatus;
  browserOnline: boolean;
  cloudReachable: boolean;
  lastVerifiedAt?: string;
  pendingCount: number;
  lastError?: string;
}

export type StorePermission = "pos" | "orders" | "delivery" | "inventory" | "dashboard" | "daily_reports" | "debts";

export interface StoreUser {
  id: string;
  username: string; // Store unified username (e.g. from Master Sheet)
  userTitle: string; // Employee Name or Role (e.g. "كاشير 1", "أمين المخزن أحمد", "المحاسب")
  password: string; // Employee specific password
  permissions: StorePermission[]; // Granted permissions
  status?: "نشط" | "معلق";
  createdAt?: string;
  lastLogin?: string;
}

export interface UserSession {
  role: "admin" | "employee";
  userTitle: string;
  username: string;
  permissions: StorePermission[];
  loginAt?: string;
  sessionToken?: string;
  sessionExpiresAt?: string;
}

export interface Debt {
  id: string;
  date: string;
  type: "لي" | "علي";
  name: string;
  phone: string;
  original: number;
  paid: number;
  remaining: number;
  dueDate: string;
  status: "مفتوح" | "مدفوع جزئياً" | "مغلق";
  note: string;
  updatedAt: string;
}

export interface ToastMessage {
  id: string;
  message: string;
  type: "success" | "error" | "info";
}

export type ActiveTab =
  | "pos"
  | "orders"
  | "delivery"
  | "inventory"
  | "dashboard"
  | "daily_reports"
  | "debts"
  | "users_management";

export interface StoreSubscriber {
  id: string;
  storeCode: string;
  username: string;
  password: string;
  storeName: string;
  phone: string;
  cloudUrl: string;
  sheetId?: string;
  startDate: string;
  endDate: string;
  plan: "تجريبي" | "شهري" | "سنوي" | "دائم VIP" | string;
  status: "نشط" | "منتهي الصلاحية" | "معلق";
  deliveryEnabled?: boolean;
  notes?: string;
  createdAt?: string;
}

export interface SubscriptionPlan {
  id: string;
  name: string;
  months: number;
  price: number;
  originalPrice?: number;
  badge?: string;
  popular?: boolean;
  features: string[];
  description?: string;
  isActive?: boolean;
}

export interface MasterSettings {
  masterCloudUrl: string;
  adminPassword: string;
  systemName: string;
  supportPhone: string;
  updatedAt?: string;
  subscriptionPlans?: SubscriptionPlan[];
  systemCode?: string;
  masterScriptUrl?: string;
}


