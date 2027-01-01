import React, { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Order, ProductsMap, DarbDeliveryRecord, DarbPaymentBy, DarbServicePackage, DarbShipmentInput } from "../types";
import {
  cloudCreateDarbShipment,
  cloudDeleteDarbDelivery,
  cloudGetDarbDeliveries,
  cloudGetDarbServices,
  cloudLinkDarbReference,
  cloudTrackDarbShipment,
} from "../services/cloudService";
import { LIBYA_DELIVERY_CITIES, decodeDeliveryOption, encodeDeliveryOption } from "../data/libyaCities";
import { SearchableZonePicker } from "./SearchableZonePicker";
import jsQR from "jsqr";

interface DeliveryPageProps {
  apiUrl: string;
  orders: Order[];
  products: ProductsMap;
  onOrderCreated?: (newOrder: Order, updatedProducts: ProductsMap, options?: { skipAutoDarb?: boolean }) => Promise<void> | void;
  cashierName?: string;
  onRefreshOrders: () => Promise<void> | void;
  showToast: (message: string, type?: "success" | "error" | "info") => void;
}

interface DirectDeliveryItem {
  code: string;
  title: string;
  quantity: string;
  amount: string;
  search: string;
  open: boolean;
}

const emptyDirectItem = (): DirectDeliveryItem => ({
  code: "",
  title: "",
  quantity: "1",
  amount: "",
  search: "",
  open: false,
});

const inputClass = "w-full min-h-10 px-3 py-2 text-sm bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]";
const paymentLabels: Record<DarbPaymentBy, string> = {
  receiver: "المستلم",
  sender: "المرسل",
  sales: "المبيعات",
};

const DELIVERY_STATUS_LIST = [
  "قيد الانتظار",
  "تم القبول",
  "تحت المعالجة",
  "مؤجل",
  "قيد التعديل",
  "تم التوصيل",
  "مكتمل",
  "إعادة إرسال",
  "راجع في الطريق",
  "راجع",
  "ملغية",
] as const;

const normalizeDeliveryStatus = (raw?: string): string => {
  const s = String(raw || "").trim();
  if (!s || s === "في الانتظار") return "قيد الانتظار";
  if (s === "في الطريق") return "تحت المعالجة";
  return s;
};

const DARB_CACHE_KEY = "rtg_darb_deliveries_cache";
const DARB_SERVICES_CACHE_KEY = "rtg_darb_services_cache";

function loadCachedDeliveries(): DarbDeliveryRecord[] {
  try {
    const raw = localStorage.getItem(DARB_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedDeliveries(list: DarbDeliveryRecord[]) {
  try {
    localStorage.setItem(DARB_CACHE_KEY, JSON.stringify(list));
    window.dispatchEvent(new CustomEvent("rtg:deliveries-updated", { detail: list.length }));
  } catch {
    // ignore storage quota errors
  }
}

function loadCachedServices(): DarbServicePackage[] {
  try {
    const raw = localStorage.getItem(DARB_SERVICES_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCachedServices(list: DarbServicePackage[]) {
  try {
    localStorage.setItem(DARB_SERVICES_CACHE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

function mergeDeliveries(prev: DarbDeliveryRecord[], incoming: DarbDeliveryRecord[]): DarbDeliveryRecord[] {
  if (!prev.length) return incoming;
  const prevMap = new Map(prev.map((d) => [d.shipmentId || d.reference, d]));
  const merged = incoming.map((item) => {
    const key = item.shipmentId || item.reference;
    const old = prevMap.get(key);
    if (!old) return item;
    // Preserve exact object reference if unchanged so React skips unnecessary re-renders
    if (
      old.status === item.status &&
      old.reference === item.reference &&
      old.location === item.location &&
      old.updatedAt === item.updatedAt &&
      old.driverPhone === item.driverPhone &&
      old.totalAmount === item.totalAmount
    ) {
      return old;
    }
    return { ...old, ...item };
  });
  return merged;
}

export const DeliveryPage: React.FC<DeliveryPageProps> = ({ apiUrl, orders, products, onOrderCreated, cashierName, onRefreshOrders, showToast }) => {
  const [activeSubTab, setActiveSubTab] = useState<"orders" | "stats">("orders");
  const [deliveries, setDeliveries] = useState<DarbDeliveryRecord[]>(() => loadCachedDeliveries());
  const [services, setServices] = useState<DarbServicePackage[]>(() => loadCachedServices());
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [trackingIds, setTrackingIds] = useState<Record<string, boolean>>({});
  const [deletingIds, setDeletingIds] = useState<Record<string, boolean>>({});
  const [linkingIds, setLinkingIds] = useState<Record<string, boolean>>({});
  const [qrModalDelivery, setQrModalDelivery] = useState<DarbDeliveryRecord | null>(null);
  const [qrModalInput, setQrModalInput] = useState("");
  const [serviceError, setServiceError] = useState("");
  const [invoiceId, setInvoiceId] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [phone, setPhone] = useState("");
  const [selectedZone, setSelectedZone] = useState("");
  const [cityFee, setCityFee] = useState(0);
  const [city, setCity] = useState("");
  const [area, setArea] = useState("");
  const [address, setAddress] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [paymentBy, setPaymentBy] = useState<DarbPaymentBy>("receiver");
  const [notes, setNotes] = useState("");
  const [directItems, setDirectItems] = useState<DirectDeliveryItem[]>([emptyDirectItem()]);
  const [referenceInputs, setReferenceInputs] = useState<Record<string, string>>({});
  const [timelineById, setTimelineById] = useState<Record<string, Array<Record<string, unknown>>>>({});

  const refreshInFlightRef = useRef(false);

  const deliveryStats = useMemo(() => {
    const counts: Record<string, number> = {};
    DELIVERY_STATUS_LIST.forEach((st) => { counts[st] = 0; });
    const sourceList: Array<{ status: string }> = deliveries.length > 0
      ? deliveries.map((d) => ({ status: d.status }))
      : orders.filter((o) => o.deliveryType === "توصيل").map((o) => ({ status: o.status }));
    sourceList.forEach((item) => {
      const norm = normalizeDeliveryStatus(item.status);
      counts[norm] = (counts[norm] || 0) + 1;
    });
    const total = sourceList.length;
    const acceptedCount = (counts["تم القبول"] || 0) + (counts["تحت المعالجة"] || 0) + (counts["تم التوصيل"] || 0) + (counts["مكتمل"] || 0);
    const deliveredCount = (counts["تم التوصيل"] || 0) + (counts["مكتمل"] || 0);
    const returnedCount = (counts["راجع"] || 0) + (counts["راجع في الطريق"] || 0);
    const cancelledCount = counts["ملغية"] || 0;
    const pct = (n: number) => (total > 0 ? ((n / total) * 100).toFixed(1) : "0.0");
    return {
      total,
      counts,
      acceptedRate: pct(acceptedCount),
      deliveredRate: pct(deliveredCount),
      returnRate: pct(returnedCount),
      cancelRate: pct(cancelledCount),
    };
  }, [deliveries, orders]);

  const inventoryList = useMemo(
    () =>
      Object.entries(products || {})
        .map(([code, p]) => ({
          code,
          name: p.name,
          price: Number(p.price) || 0,
          qty: Number(p.qty) || 0,
        }))
        .sort((a, b) => a.name.localeCompare(b.name, "ar")),
    [products]
  );

  const selectedService = services.find((item) => item._id === serviceId) || null;
  const serviceFee = selectedService && Number.isFinite(Number(selectedService.amount)) ? Math.max(0, Number(selectedService.amount)) : 0;
  const totalDeliveryFee = Math.max(0, cityFee + serviceFee);

  const directProductsSubtotal = useMemo(
    () =>
      directItems.reduce((sum, item) => {
        if (!item.code || !item.title.trim()) return sum;
        return sum + Math.max(0, Number(item.amount) || 0) * Math.max(1, Number(item.quantity) || 1);
      }, 0),
    [directItems]
  );

  const addDirectItem = () => {
    setDirectItems((prev) => [...prev, emptyDirectItem()]);
  };

  const updateDirectItem = (index: number, patch: Partial<DirectDeliveryItem>) => {
    setDirectItems((prev) => prev.map((item, idx) => (idx === index ? { ...item, ...patch } : item)));
  };

  const selectInventoryProduct = (index: number, prod: { code: string; name: string; price: number; qty: number }) => {
    if (prod.qty <= 0) {
      showToast("عذراً، هذا المنتج نفد من المخزن!", "error");
      return;
    }
    setDirectItems((prev) =>
      prev.map((item, idx) => {
        if (idx !== index) return item;
        const currentQty = Math.max(1, Number(item.quantity) || 1);
        const safeQty = Math.min(currentQty, prod.qty);
        return {
          ...item,
          code: prod.code,
          title: prod.name,
          search: prod.name,
          amount: String(prod.price),
          quantity: String(safeQty),
          open: false,
        };
      })
    );
  };

  const removeDirectItem = (index: number) => {
    setDirectItems((prev) => (prev.length > 1 ? prev.filter((_, idx) => idx !== index) : prev));
  };

  const refresh = async (silent = false) => {
    if (!apiUrl || refreshInFlightRef.current) return;
    refreshInFlightRef.current = true;
    if (!silent) setIsLoading(true);
    try {
      const result = await cloudGetDarbDeliveries(apiUrl);
      if (result?.success) {
        const incoming = result.deliveries || [];
        setDeliveries((prev) => {
          const merged = mergeDeliveries(prev, incoming);
          saveCachedDeliveries(merged);
          return merged;
        });
      } else if (!silent) {
        showToast(result?.message || "تعذر تحميل طلبيات التوصيل", "error");
      }
    } catch {
      if (!silent) showToast("تعذر تحميل طلبيات التوصيل حالياً", "error");
    } finally {
      refreshInFlightRef.current = false;
      if (!silent) setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    if (!apiUrl) {
      const demoServices: DarbServicePackage[] = [
        { _id: "demo-standard", title: "توصيل عادي — داخل المدينة (تجريبي)", amount: 15, isPrimary: true },
        { _id: "demo-express", title: "توصيل سريع — نفس اليوم (تجريبي)", amount: 25 },
        { _id: "demo-intercity", title: "شحن بين المدن — درب السبيل (تجريبي)", amount: 30 },
      ];
      setServices(demoServices);
      setServiceError("");
      if (!serviceId) setServiceId(demoServices[0]._id);
      return;
    }
    const loadServices = async (attempt = 0) => {
      try {
        const result = await cloudGetDarbServices(apiUrl);
        if (!active) return;
        const available = (result?.services || []).filter((service) => !service.isDisabled);
        if (result?.success && available.length > 0) {
          setServices(available);
          saveCachedServices(available);
          setServiceError("");
          if (!serviceId) {
            setServiceId((available.find((service) => service.isPrimary) || available[0])?._id || "");
          }
          return;
        }
        if (attempt < 1) {
          window.setTimeout(() => {
            if (active) void loadServices(attempt + 1);
          }, 900);
          return;
        }
        // Keep cached services if available; only show error when nothing is cached
        if (loadCachedServices().length === 0) {
          setServiceError(result?.message || "تعذر جلب باقات شركة التوصيل حالياً");
        }
      } catch {
        if (!active) return;
        if (attempt < 1) {
          window.setTimeout(() => {
            if (active) void loadServices(attempt + 1);
          }, 900);
          return;
        }
        if (loadCachedServices().length === 0) {
          setServiceError("تعذر الاتصال بخادم شركة التوصيل");
        }
      }
    };
    void loadServices(0);
    // Always refresh orders immediately whenever Delivery page is opened
    void refresh(false);
    const timer = window.setInterval(() => {
      void refresh(true);
    }, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [apiUrl]);

  useEffect(() => {
    const order = orders.find((item) => item.id === invoiceId);
    if (!order) return;
    setRecipientName(order.deliveryDetails?.recipientName || order.cName || "");
    setPhone(order.deliveryDetails?.phone || (order.cPhone === "غير محدد" ? "" : order.cPhone) || "");
    setCity(order.deliveryDetails?.city || "");
    setArea(order.deliveryDetails?.area || "");
    setAddress(order.deliveryDetails?.address || order.cArea || "");
    setServiceId(order.deliveryDetails?.serviceId || serviceId);
    setPaymentBy(order.deliveryDetails?.paymentBy || "receiver");
    setNotes(order.deliveryDetails?.notes || "");
  }, [invoiceId, orders, serviceId]);

  const submitShipment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!recipientName.trim() || !phone.trim() || !city.trim() || !serviceId) {
      showToast("أكمل اسم المستلم والهاتف واختر المدينة وباقة الخدمة", "error");
      return;
    }
    const order = orders.find((item) => item.id === invoiceId);
    const chosenItems = order?.cartItems?.length
      ? order.cartItems
      : directItems
          .filter((item) => item.code && item.title.trim())
          .map((item) => {
            const p = products[item.code];
            return {
              code: item.code,
              name: item.title.trim(),
              qty: Math.max(1, Number(item.quantity) || 1),
              price: Math.max(0, Number(item.amount) || 0),
              cost: p ? Number(p.cost) || 0 : 0,
            };
          });
    const shipmentProducts = chosenItems.map((item) => ({
      title: item.name,
      quantity: item.qty,
      amount: item.price,
    }));
    if (!shipmentProducts.length) {
      showToast("اختر فاتورة موجودة أو اختر منتجاً واحداً على الأقل من المخزون", "error");
      return;
    }
    const chosen = services.find((item) => item._id === serviceId);
    const newInvoiceId = order?.id || ("INV-" + Date.now().toString().slice(-6));
    const deliveryDetails = {
      recipientName: recipientName.trim(),
      phone: phone.trim(),
      city: city.trim(),
      area: (area || city).trim(),
      address: (address || area || city).trim(),
      serviceId,
      serviceTitle: chosen?.title || "",
      paymentBy,
      notes: notes.trim(),
    };
    if (!apiUrl) {
      const demoRef = `DEMO-${Date.now().toString().slice(-5)}`;
      const computedProductsTotal = shipmentProducts.reduce((sum, p) => sum + p.amount * p.quantity, 0);
      const computedOrderTotal = order?.total || (computedProductsTotal + totalDeliveryFee);
      const demoRecord: DarbDeliveryRecord = {
        id: demoRef,
        shipmentId: demoRef,
        reference: demoRef,
        invoiceId: newInvoiceId,
        ...deliveryDetails,
        status: "قيد الانتظار",
        products: shipmentProducts,
        totalAmount: computedOrderTotal,
        createdAt: new Date().toLocaleString("ar-LY"),
      };
      setDeliveries((current) => {
        const next = [demoRecord, ...current];
        saveCachedDeliveries(next);
        return next;
      });
      setInvoiceId("");
      setSelectedZone("");
      setCityFee(0);
      setRecipientName(""); setPhone(""); setCity(""); setArea(""); setAddress(""); setNotes("");
      setDirectItems([emptyDirectItem()]);
      showToast(`✓ تم إنشاء طلبية تجريبية (${demoRef}) بنجاح`, "success");
      return;
    }
    const input: DarbShipmentInput = {
      invoiceId: newInvoiceId,
      ...deliveryDetails,
      products: shipmentProducts,
    };
    setIsSaving(true);
    try {
      const result = await cloudCreateDarbShipment(apiUrl, input);
      if (!result?.success || !result.shipment) {
        showToast(result?.message || "تعذر إنشاء طلبية التوصيل", "error");
        return;
      }
      const computedProductsTotal = shipmentProducts.reduce((sum, p) => sum + p.amount * p.quantity, 0);
      const computedCostTotal = chosenItems.reduce((sum, p) => sum + p.cost * p.qty, 0);
      const computedOrderTotal = order?.total || (computedProductsTotal + totalDeliveryFee);

      // Register as a normal invoice in سجل الفواتير + deduct inventory when created directly
      if (!order && onOrderCreated) {
        const updatedProducts: ProductsMap = { ...products };
        chosenItems.forEach((item) => {
          if (updatedProducts[item.code]) {
            updatedProducts[item.code] = {
              ...updatedProducts[item.code],
              qty: Math.max(0, (Number(updatedProducts[item.code].qty) || 0) - item.qty),
            };
          }
        });
        const newOrder: Order = {
          id: newInvoiceId,
          date: new Date().toLocaleString("en-CA", {
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).replace(",", ""),
          desc: chosenItems.map((i) => `${i.qty}× [${i.code}] ${i.name}`).join("، "),
          total: computedOrderTotal,
          profit: Math.max(0, computedProductsTotal - computedCostTotal),
          method: "دفع عند الاستلام (توصيل)",
          delivery: totalDeliveryFee,
          discount: 0,
          status: "قيد الانتظار",
          cName: recipientName.trim(),
          cPhone: phone.trim(),
          cArea: deliveryDetails.area,
          deliveryType: "توصيل",
          cartItems: chosenItems,
          deliveryDetails,
          cashierName: cashierName || "شركة التوصيل",
          transactionId: `ORD-DRV-${Date.now().toString(36)}`,
        };
        await onOrderCreated(newOrder, updatedProducts, { skipAutoDarb: true });
      }

      const createdRecord: DarbDeliveryRecord = {
        ...result.shipment!,
        invoiceId: newInvoiceId,
        products: shipmentProducts,
        totalAmount: computedOrderTotal,
      };
      setDeliveries((current) => {
        const next = [
          createdRecord,
          ...current.filter((item) => item.shipmentId !== createdRecord.shipmentId),
        ];
        saveCachedDeliveries(next);
        return next;
      });
      setInvoiceId("");
      setSelectedZone("");
      setCityFee(0);
      setRecipientName(""); setPhone(""); setCity(""); setArea(""); setAddress(""); setNotes("");
      setDirectItems([emptyDirectItem()]);
      showToast(`تم إنشاء طلبية التوصيل ${createdRecord.reference} وحفظ الفاتورة ${newInvoiceId} بنجاح`, "success");
      if (createdRecord.reference?.startsWith("SH")) {
        setQrModalDelivery(createdRecord);
        setQrModalInput("");
      }
      if (order) await onRefreshOrders();
    } finally {
      setIsSaving(false);
    }
  };

  const linkReference = async (delivery: DarbDeliveryRecord, explicitRef?: string) => {
    const reference = (explicitRef !== undefined ? explicitRef : referenceInputs[delivery.shipmentId] || "").trim();
    if (!reference) {
      showToast("امسح رقم الملصق أو اكتبه أولاً", "error");
      return;
    }
    setLinkingIds((prev) => ({ ...prev, [delivery.shipmentId]: true }));
    try {
      const result = await cloudLinkDarbReference(apiUrl, delivery.shipmentId, reference);
      if (!result?.success) {
        showToast(result?.message || "تعذر ربط ملصق QR", "error");
        return;
      }
      setDeliveries((current) => {
        const next = current.map((item) => item.shipmentId === delivery.shipmentId ? (result.shipment || { ...item, reference }) : item);
        saveCachedDeliveries(next);
        return next;
      });
      setReferenceInputs((current) => ({ ...current, [delivery.shipmentId]: "" }));
      setQrModalDelivery(null);
      setQrModalInput("");
      showToast("تم ربط رقم الملصق بالطلبية", "success");
    } finally {
      setLinkingIds((prev) => ({ ...prev, [delivery.shipmentId]: false }));
    }
  };

  const trackShipment = async (delivery: DarbDeliveryRecord) => {
    setTrackingIds((prev) => ({ ...prev, [delivery.shipmentId]: true }));
    try {
      const result = await cloudTrackDarbShipment(apiUrl, delivery.reference);
      if (!result?.success) {
        showToast(result?.message || "تعذر تحديث التتبع", "error");
        return;
      }
      const nextStatus = result.status || result.shipment?.status || "";
      if (result.deleted || nextStatus === "ملغية" || nextStatus === "راجع") {
        setDeliveries((current) => {
          const next = current.filter((item) => item.shipmentId !== delivery.shipmentId);
          saveCachedDeliveries(next);
          return next;
        });
        showToast(`تمت إزالة الطلبية ${delivery.reference} من قائمة التوصيل وتحديث الفاتورة إلى «${nextStatus || "ملغية"}»`, "info");
        await onRefreshOrders();
        return;
      }
      if (result.shipment) {
        setDeliveries((current) => {
          const next = current.map((item) => item.shipmentId === delivery.shipmentId ? result.shipment! : item);
          saveCachedDeliveries(next);
          return next;
        });
      }
      setTimelineById((current) => ({ ...current, [delivery.shipmentId]: result.timeline || [] }));
      showToast(`تم تحديث تتبع الطلبية ${delivery.reference}`, "success");
    } finally {
      setTrackingIds((prev) => ({ ...prev, [delivery.shipmentId]: false }));
    }
  };

  const deleteDelivery = async (delivery: DarbDeliveryRecord) => {
    setDeletingIds((prev) => ({ ...prev, [delivery.shipmentId]: true }));
    try {
      const result = await cloudDeleteDarbDelivery(apiUrl, delivery.shipmentId, delivery.reference, delivery.invoiceId);
      if (!result?.success) {
        showToast(result?.message || "تعذر حذف طلبية التوصيل", "error");
        return;
      }
      setDeliveries((current) => {
        const next = current.filter((item) => item.shipmentId !== delivery.shipmentId);
        saveCachedDeliveries(next);
        return next;
      });
      showToast(`تم حذف الطلبية ${delivery.reference} وتحديث الفاتورة إلى «راجع»`, "info");
      await onRefreshOrders();
    } finally {
      setDeletingIds((prev) => ({ ...prev, [delivery.shipmentId]: false }));
    }
  };

  const pendingInvoices = orders.filter(
    (order) =>
      order.deliveryType !== "فوري" &&
      order.status !== "تم التوصيل" &&
      order.status !== "راجع" &&
      order.status !== "ملغية" &&
      !deliveries.some((delivery) => delivery.invoiceId === order.id)
  );

  return (
    <div className="space-y-5" dir="rtl">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-black text-slate-900 dark:text-white">شركة التوصيل</h2>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">إنشاء الشحنات، ربط ملصق QR، ومتابعة تحديثات وإحصائيات التوصيل مباشرة.</p>
        </div>
        <button type="button" disabled={isLoading} onClick={() => void refresh(false)} className="rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-sm font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 transition-all disabled:opacity-60 cursor-pointer inline-flex items-center gap-2">
          <i className={`fa-solid fa-rotate-left ${isLoading ? "animate-spin text-[#c5834e]" : ""}`}></i>
          <span>{isLoading ? "جاري التحديث..." : "تحديث الطلبيات"}</span>
        </button>
      </header>

      <div className="inline-flex rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-1 shadow-sm">
        <button
          type="button"
          onClick={() => setActiveSubTab("orders")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeSubTab === "orders"
              ? "bg-[#c5834e] text-white shadow-sm"
              : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          }`}
        >
          <i className="fa-solid fa-boxes-packing ml-1.5"></i>الطلبيات والإنشاء
        </button>
        <button
          type="button"
          onClick={() => setActiveSubTab("stats")}
          className={`px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
            activeSubTab === "stats"
              ? "bg-[#c5834e] text-white shadow-sm"
              : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
          }`}
        >
          <i className="fa-solid fa-chart-column ml-1.5"></i>إحصائيات التوصيل
        </button>
      </div>

      {!apiUrl && <div className="rounded-xl border border-amber-300/50 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
        أنت في الوضع التجريبي — تم تفعيل باقات توصيل تجريبية لتجربة الخدمة بسهولة بدون ربط خارجي.
      </div>}

      <AnimatePresence mode="wait">
      {activeSubTab === "stats" && (() => {
        const activeCount =
          (deliveryStats.counts["تم القبول"] || 0) +
          (deliveryStats.counts["تحت المعالجة"] || 0) +
          (deliveryStats.counts["قيد التعديل"] || 0) +
          (deliveryStats.counts["إعادة إرسال"] || 0);
        const pendingCount =
          (deliveryStats.counts["قيد الانتظار"] || 0) +
          (deliveryStats.counts["مؤجل"] || 0);
        const deliveredCount =
          (deliveryStats.counts["تم التوصيل"] || 0) +
          (deliveryStats.counts["مكتمل"] || 0);
        const issueCount =
          (deliveryStats.counts["راجع في الطريق"] || 0) +
          (deliveryStats.counts["راجع"] || 0) +
          (deliveryStats.counts["ملغية"] || 0);
        const totalSafe = Math.max(1, deliveryStats.total);

        const statusMeta: Record<string, { icon: string; cardCls: string; badgeCls: string; iconCls: string }> = {
          "قيد الانتظار": { icon: "fa-clock", cardCls: "border-amber-200/80 dark:border-amber-500/25 bg-amber-50/70 dark:bg-amber-500/10", badgeCls: "bg-amber-500 text-white", iconCls: "text-amber-600 dark:text-amber-400" },
          "مؤجل": { icon: "fa-calendar-day", cardCls: "border-amber-200/80 dark:border-amber-500/25 bg-amber-50/60 dark:bg-amber-500/10", badgeCls: "bg-amber-600 text-white", iconCls: "text-amber-600 dark:text-amber-400" },
          "تم القبول": { icon: "fa-thumbs-up", cardCls: "border-sky-200/80 dark:border-sky-500/25 bg-sky-50/70 dark:bg-sky-500/10", badgeCls: "bg-sky-500 text-white", iconCls: "text-sky-600 dark:text-sky-400" },
          "تحت المعالجة": { icon: "fa-truck-fast", cardCls: "border-sky-200/80 dark:border-sky-500/25 bg-sky-50/70 dark:bg-sky-500/10", badgeCls: "bg-sky-600 text-white", iconCls: "text-sky-600 dark:text-sky-400" },
          "قيد التعديل": { icon: "fa-pen-to-square", cardCls: "border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10", badgeCls: "bg-indigo-500 text-white", iconCls: "text-indigo-600 dark:text-indigo-400" },
          "إعادة إرسال": { icon: "fa-rotate-right", cardCls: "border-indigo-200/80 dark:border-indigo-500/25 bg-indigo-50/70 dark:bg-indigo-500/10", badgeCls: "bg-indigo-600 text-white", iconCls: "text-indigo-600 dark:text-indigo-400" },
          "تم التوصيل": { icon: "fa-circle-check", cardCls: "border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10", badgeCls: "bg-emerald-600 text-white", iconCls: "text-emerald-600 dark:text-emerald-400" },
          "مكتمل": { icon: "fa-badge-check", cardCls: "border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/80 dark:bg-emerald-500/10", badgeCls: "bg-emerald-700 text-white", iconCls: "text-emerald-700 dark:text-emerald-400" },
          "راجع في الطريق": { icon: "fa-arrow-rotate-left", cardCls: "border-orange-200/80 dark:border-orange-500/25 bg-orange-50/70 dark:bg-orange-500/10", badgeCls: "bg-orange-500 text-white", iconCls: "text-orange-600 dark:text-orange-400" },
          "راجع": { icon: "fa-rotate-left", cardCls: "border-rose-200/80 dark:border-rose-500/25 bg-rose-50/70 dark:bg-rose-500/10", badgeCls: "bg-rose-600 text-white", iconCls: "text-rose-600 dark:text-rose-400" },
          "ملغية": { icon: "fa-ban", cardCls: "border-rose-200/80 dark:border-rose-500/25 bg-rose-50/80 dark:bg-rose-500/10", badgeCls: "bg-rose-700 text-white", iconCls: "text-rose-700 dark:text-rose-400" },
        };

        return (
          <motion.section
            key="delivery-stats-tab"
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-[#c5834e]/15 text-[#c5834e] flex items-center justify-center text-xl shrink-0">
                  <i className="fa-solid fa-boxes-stacked"></i>
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">إجمالي الشحنات</p>
                  <p className="text-2xl font-black font-mono text-slate-900 dark:text-white">{deliveryStats.total}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-sky-200 dark:border-sky-500/30 bg-sky-50 dark:bg-sky-500/10 p-4 shadow-sm flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-sky-500/20 text-sky-600 dark:text-sky-400 flex items-center justify-center text-xl shrink-0">
                  <i className="fa-solid fa-truck-fast"></i>
                </div>
                <div>
                  <p className="text-xs font-bold text-sky-700 dark:text-sky-300">قيد التنفيذ والمتابعة</p>
                  <p className="text-2xl font-black font-mono text-sky-800 dark:text-sky-200">{activeCount}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 p-4 shadow-sm flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center text-xl shrink-0">
                  <i className="fa-solid fa-circle-check"></i>
                </div>
                <div>
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">تم التوصيل / مكتمل</p>
                  <p className="text-2xl font-black font-mono text-emerald-800 dark:text-emerald-200">{deliveredCount}</p>
                </div>
              </div>
              <div className="rounded-2xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 p-4 shadow-sm flex items-center gap-3">
                <div className="h-12 w-12 rounded-2xl bg-rose-500/20 text-rose-600 dark:text-rose-400 flex items-center justify-center text-xl shrink-0">
                  <i className="fa-solid fa-rotate-left"></i>
                </div>
                <div>
                  <p className="text-xs font-bold text-rose-700 dark:text-rose-300">راجع / ملغي</p>
                  <p className="text-2xl font-black font-mono text-rose-800 dark:text-rose-200">{issueCount}</p>
                </div>
              </div>
            </div>

            {deliveryStats.total > 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <span>نظرة بصرية لتوزيع الطلبيات</span>
                  <div className="flex flex-wrap items-center gap-3 text-[11px]">
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-amber-400"></span>انتظار ومؤجل ({pendingCount})</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-sky-500"></span>قيد التنفيذ ({activeCount})</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-emerald-500"></span>تم التوصيل ({deliveredCount})</span>
                    <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full bg-rose-500"></span>راجع وملغي ({issueCount})</span>
                  </div>
                </div>
                <div className="h-3.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                  {pendingCount > 0 && <div className="h-full bg-amber-400 transition-all duration-500" style={{ width: `${(pendingCount / totalSafe) * 100}%` }} />}
                  {activeCount > 0 && <div className="h-full bg-sky-500 transition-all duration-500" style={{ width: `${(activeCount / totalSafe) * 100}%` }} />}
                  {deliveredCount > 0 && <div className="h-full bg-emerald-500 transition-all duration-500" style={{ width: `${(deliveredCount / totalSafe) * 100}%` }} />}
                  {issueCount > 0 && <div className="h-full bg-rose-500 transition-all duration-500" style={{ width: `${(issueCount / totalSafe) * 100}%` }} />}
                </div>
              </div>
            )}

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2 mb-3.5">
                <h3 className="font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <i className="fa-solid fa-layer-group text-[#c5834e]"></i>
                  <span>تفصيل حالات الشحن</span>
                </h3>
                <span className="text-[11px] font-bold text-slate-400">العدد الفعلي لكل حالة</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {DELIVERY_STATUS_LIST.map((st) => {
                  const count = deliveryStats.counts[st] || 0;
                  const meta = statusMeta[st] || {
                    icon: "fa-box",
                    cardCls: "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950",
                    badgeCls: "bg-slate-700 text-white",
                    iconCls: "text-slate-500",
                  };
                  return (
                    <div
                      key={st}
                      className={`flex items-center justify-between rounded-2xl border px-3.5 py-3 transition-transform hover:-translate-y-0.5 ${meta.cardCls}`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <i className={`fa-solid ${meta.icon} text-sm ${meta.iconCls}`}></i>
                        <span className="text-xs font-black text-slate-800 dark:text-slate-100 truncate">{st}</span>
                      </div>
                      <span className={`min-w-8 h-7 px-2 rounded-xl inline-flex items-center justify-center font-mono text-sm font-black shadow-sm ${count > 0 ? meta.badgeCls : "bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400"}`}>
                        {count}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </motion.section>
        );
      })()}

      {activeSubTab === "orders" && <motion.div
        key="delivery-orders-tab"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -6 }}
        transition={{ duration: 0.2 }}
        className="space-y-5"
      >
      <form onSubmit={submitShipment} className="space-y-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 shadow-sm">
        <div className="flex items-center gap-2 text-[#c5834e]"><i className="fa-solid fa-truck-fast"></i><h3 className="font-black">طلب توصيل جديد</h3></div>
        <label className="block text-xs font-bold text-slate-600 dark:text-slate-300">ربط بفاتورة موجودة (اختياري)
          <select value={invoiceId} onChange={(e) => setInvoiceId(e.target.value)} className={`${inputClass} mt-1`}>
            <option value="">طلبية توصيل مباشرة</option>
            {pendingInvoices.map((order) => (
              <option key={order.id} value={order.id}>
                {order.id} — {order.cName} ({order.deliveryType === "مؤجل" || order.status === "مؤجل" ? "مؤجل" : order.status || "توصيل"})
              </option>
            ))}
          </select>
        </label>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <input
            className={inputClass}
            value={recipientName}
            onChange={(e) => setRecipientName(e.target.value.replace(/[^\u0600-\u06FFa-zA-Z\s]/g, ""))}
            placeholder="اسم المستلم (حروف فقط)"
          />
          <input
            className={inputClass}
            value={phone}
            onChange={(e) => setPhone(e.target.value.replace(/\D/g, ""))}
            placeholder="الهاتف الليبي (أرقام فقط)"
            inputMode="numeric"
          />
          <SearchableZonePicker
            className="sm:col-span-2"
            value={selectedZone}
            onChange={(raw) => {
              setSelectedZone(raw);
              const parsed = decodeDeliveryOption(raw);
              if (parsed) {
                setCity(parsed.city);
                setArea(parsed.area);
                setAddress(parsed.area);
                setCityFee(Math.max(0, Number(parsed.price) || 0));
              } else {
                setCity("");
                setArea("");
                setAddress("");
                setCityFee(0);
              }
            }}
            placeholder="ابحث أو اختر المدينة / المنطقة (مع السعر)..."
          />
          <select className={inputClass} value={serviceId} onChange={(e) => setServiceId(e.target.value)}>
            <option value="">اختر باقة الخدمة</option>
            {services.map((service) => <option key={service._id} value={service._id}>{service.title}{service.amount !== undefined ? ` — ${Number(service.amount).toFixed(2)} د.ل` : ""}</option>)}
          </select>
          <select className={inputClass} value={paymentBy} onChange={(e) => setPaymentBy(e.target.value as DarbPaymentBy)}>
            <option value="receiver">المستلم يدفع</option><option value="sender">المرسل يدفع</option><option value="sales">المبيعات تدفع</option>
          </select>
        </div>
        {(cityFee > 0 || serviceFee > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#c5834e]/30 bg-[#c5834e]/10 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100">
            <span>
              سعر المدينة: <span className="font-mono">{cityFee.toFixed(2)}</span> د.ل + باقة الخدمة:{" "}
              <span className="font-mono">{serviceFee.toFixed(2)}</span> د.ل
            </span>
            <span className="text-[#c5834e] dark:text-[#e0a36e] font-black font-mono">
              إجمالي التوصيل: {totalDeliveryFee.toFixed(2)} د.ل
            </span>
          </div>
        )}
        {!invoiceId && (
          <div className="space-y-2.5">
            {directItems.map((item, idx) => {
              const q = item.search.trim().toLowerCase();
              const filtered = inventoryList.filter((p) => {
                if (!q) return true;
                return p.name.toLowerCase().includes(q) || p.code.toLowerCase().includes(q);
              });
              const selectedProd = item.code ? inventoryList.find((p) => p.code === item.code) : undefined;
              return (
                <div
                  key={idx}
                  className="rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/80 dark:bg-slate-950/60 p-3 space-y-2.5 shadow-xs"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 dark:border-slate-800 pb-2">
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded-md bg-[#c5834e]/15 text-[#c5834e] text-[10px] font-mono">
                        {idx + 1}
                      </span>
                      <span>بيانات المنتج</span>
                    </span>
                    {directItems.length > 1 && (
                      <button
                        type="button"
                        onClick={() => removeDirectItem(idx)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold hover:bg-rose-100 cursor-pointer"
                        title="حذف المنتج"
                      >
                        <i className="fa-solid fa-trash-can text-[10px]"></i>
                        <span>حذف</span>
                      </button>
                    )}
                  </div>

                  <div className="relative">
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      اسم المنتج أو الباركود
                    </label>
                    <div className="relative">
                      <i className="fa-solid fa-magnifying-glass text-slate-400 absolute right-3 top-3 text-xs pointer-events-none"></i>
                      <input
                        className={`${inputClass} pr-8 ${item.code ? "border-emerald-400/60 dark:border-emerald-500/40" : ""}`}
                        value={item.search}
                        onFocus={() => updateDirectItem(idx, { open: true })}
                        onBlur={() => window.setTimeout(() => updateDirectItem(idx, { open: false }), 160)}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateDirectItem(idx, {
                            search: val,
                            open: true,
                            ...(item.title && val !== item.title ? { code: "", title: "", amount: "" } : {}),
                          });
                        }}
                        placeholder="ابحث باسم المنتج أو الباركود من المخزون..."
                        autoComplete="off"
                      />
                      {selectedProd && (
                        <span className="absolute left-2.5 top-2 text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30">
                          متوفر: {selectedProd.qty}
                        </span>
                      )}
                    </div>
                    {item.open && (
                      <div className="absolute z-30 mt-1 w-full max-h-56 overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl divide-y divide-slate-100 dark:divide-slate-800">
                        {filtered.length === 0 ? (
                          <div className="px-3 py-3 text-xs text-slate-500 text-center">لا توجد منتجات مطابقة في المخزون</div>
                        ) : (
                          filtered.slice(0, 40).map((prod) => (
                            <button
                              key={prod.code}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                selectInventoryProduct(idx, prod);
                              }}
                              disabled={prod.qty <= 0}
                              className={`w-full px-3 py-2.5 text-right flex items-center justify-between gap-2 text-xs transition-colors ${
                                prod.qty <= 0
                                  ? "opacity-50 cursor-not-allowed bg-slate-50 dark:bg-slate-950/50"
                                  : "hover:bg-[#c5834e]/10 cursor-pointer"
                              }`}
                            >
                              <div className="min-w-0">
                                <p className="font-bold text-slate-800 dark:text-slate-100 truncate">{prod.name}</p>
                                <p className="text-[10px] font-mono text-slate-400">#{prod.code}</p>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <span
                                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                    prod.qty <= 0
                                      ? "bg-rose-50 dark:bg-rose-500/15 text-rose-600 dark:text-rose-400"
                                      : "bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                  }`}
                                >
                                  {prod.qty <= 0 ? "نفد" : `متوفر: ${prod.qty}`}
                                </span>
                                <span className="font-mono font-black text-[#c5834e]">{prod.price.toFixed(2)} د.ل</span>
                              </div>
                            </button>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        الكمية
                      </label>
                      <input
                        className={`${inputClass} text-center font-bold`}
                        type="text"
                        inputMode="numeric"
                        value={item.quantity}
                        onChange={(e) => {
                          let nextQty = e.target.value.replace(/\D/g, "");
                          if (selectedProd && nextQty !== "" && Number(nextQty) > selectedProd.qty) {
                            showToast(`أقصى كمية متوفرة من «${selectedProd.name}» هي ${selectedProd.qty}`, "info");
                            nextQty = String(selectedProd.qty);
                          }
                          updateDirectItem(idx, { quantity: nextQty });
                        }}
                        aria-label="الكمية"
                        placeholder="1"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                        السعر / القيمة (د.ل)
                      </label>
                      <input
                        className={`${inputClass} text-center font-bold font-mono`}
                        type="number"
                        min="0"
                        step="0.01"
                        value={item.amount}
                        onChange={(e) => updateDirectItem(idx, { amount: e.target.value })}
                        aria-label="سعر المنتج"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                </div>
              );
            })}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={addDirectItem}
                className="inline-flex items-center gap-1.5 rounded-xl border border-dashed border-[#c5834e]/50 bg-[#c5834e]/5 hover:bg-[#c5834e]/15 px-3 py-1.5 text-xs font-bold text-[#c5834e] dark:text-[#e0a36e] cursor-pointer transition-colors"
              >
                <i className="fa-solid fa-plus text-[10px]"></i>
                <span>إضافة منتج آخر</span>
              </button>
              {directProductsSubtotal > 0 && (
                <span className="text-xs font-black text-slate-700 dark:text-slate-200 font-mono">
                  المنتجات: {directProductsSubtotal.toFixed(2)} د.ل
                  {totalDeliveryFee > 0 ? ` + التوصيل: ${totalDeliveryFee.toFixed(2)} د.ل = الإجمالي: ${(directProductsSubtotal + totalDeliveryFee).toFixed(2)} د.ل` : ""}
                </span>
              )}
            </div>
          </div>
        )}
        <textarea className={inputClass} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="ملاحظات لشركة التوصيل" />
        {serviceError && <p className="text-xs text-amber-600 dark:text-amber-400">{serviceError}</p>}
        <button type="submit" disabled={isSaving} className="rounded-xl bg-[#c5834e] px-5 py-2.5 text-sm font-black text-white disabled:opacity-50">
          {isSaving ? "جاري إرسال الطلبية..." : "إنشاء طلبية التوصيل"}
        </button>
      </form>

      <section className="space-y-3">
        <h3 className="font-black text-slate-900 dark:text-white">الطلبيات المسجلة ({deliveries.length})</h3>
        {!deliveries.length && <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 p-8 text-center text-sm text-slate-500">ما فيش طلبيات توصيل مسجلة حتى الآن.</div>}
        {deliveries.map((delivery) => {
          const linkedOrder = orders.find((item) => item.id === delivery.invoiceId);
          const items = delivery.products?.length
            ? delivery.products
            : linkedOrder?.cartItems?.map((item) => ({ title: item.name, quantity: item.qty, amount: item.price })) || [];
          const totalValue = delivery.totalAmount ?? linkedOrder?.total ?? items.reduce((sum, p) => sum + p.amount * p.quantity, 0);
          return (
          <article key={delivery.shipmentId} className="space-y-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 shadow-sm">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2 font-black text-slate-900 dark:text-white">
                  <span>{delivery.reference || delivery.id}</span>
                  {delivery.invoiceId && <span className="text-xs font-semibold text-slate-500">فاتورة {delivery.invoiceId}</span>}
                  <span className="rounded-full bg-[#c5834e]/15 text-[#c5834e] px-2.5 py-1 text-xs font-bold">{delivery.status || "قيد الانتظار"}</span>
                </div>
                <p className="mt-1 text-sm text-slate-600 dark:text-slate-300 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{delivery.recipientName}</span>
                  <span>•</span>
                  <a href={`tel:${delivery.phone}`} className="inline-flex items-center gap-1 font-mono font-bold text-emerald-600 dark:text-emerald-400 hover:underline" dir="ltr">
                    <i className="fa-solid fa-phone text-[10px]"></i>{delivery.phone}
                  </a>
                  <span>•</span>
                  <span>{delivery.city}{delivery.area && delivery.area !== delivery.city ? ` / ${delivery.area}` : ""}</span>
                </p>
                {delivery.driverPhone && (
                  <p className="mt-1 text-xs font-bold text-sky-700 dark:text-sky-300 flex items-center gap-1.5">
                    <i className="fa-solid fa-motorcycle"></i>
                    <span>هاتف المندوب:</span>
                    <a href={`tel:${delivery.driverPhone}`} className="font-mono underline" dir="ltr">{delivery.driverPhone}</a>
                  </p>
                )}
                <p className="text-xs text-slate-500">{paymentLabels[delivery.paymentBy]} يدفع{delivery.notes ? ` • ملاحظة: ${delivery.notes}` : ""}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {totalValue > 0 && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-500/30 bg-emerald-50 dark:bg-emerald-500/10 px-3 py-1.5 text-xs font-black text-emerald-700 dark:text-emerald-300 font-mono">
                    الإجمالي: {Number(totalValue).toFixed(2)} د.ل
                  </div>
                )}
                <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold">
                  <span className="h-5 w-5 rounded-full border border-slate-300" style={{ backgroundColor: delivery.destinationColor || "#94a3b8" }} />
                  <span>لون فرع الوجهة</span>
                </div>
              </div>
            </div>
            {(items.length > 0 || linkedOrder?.desc) && (
              <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 px-3 py-2.5 text-xs space-y-1">
                <p className="font-bold text-slate-500 dark:text-slate-400">تفاصيل المنتجات:</p>
                {items.length > 0 ? (
                  <ul className="space-y-1 text-slate-800 dark:text-slate-200 font-semibold">
                    {items.map((prod, idx) => (
                      <li key={idx} className="flex items-center justify-between gap-2">
                        <span>{prod.quantity}× {prod.title}</span>
                        <span className="font-mono text-slate-600 dark:text-slate-300">{(prod.amount * prod.quantity).toFixed(2)} د.ل</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-slate-700 dark:text-slate-200">{linkedOrder?.desc}</p>
                )}
              </div>
            )}
            {delivery.reference?.startsWith("SH") && (delivery.status === "في الانتظار" || delivery.status === "قيد الانتظار") && <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-slate-800 pt-3">
              <input className={`${inputClass} min-w-[180px] flex-1`} value={referenceInputs[delivery.shipmentId] || ""} onChange={(e) => setReferenceInputs((current) => ({ ...current, [delivery.shipmentId]: e.target.value }))} placeholder="امسح أو اكتب رقم ملصق QR المطابق للون" />
              <QrScanButton onDetected={(value) => setReferenceInputs((current) => ({ ...current, [delivery.shipmentId]: value }))} />
              <button
                type="button"
                disabled={Boolean(linkingIds[delivery.shipmentId])}
                onClick={() => void linkReference(delivery)}
                className="rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition-all px-4 py-2.5 text-xs font-black text-white disabled:opacity-60 cursor-pointer inline-flex items-center gap-1.5"
              >
                {linkingIds[delivery.shipmentId] ? (
                  <><i className="fa-solid fa-spinner animate-spin"></i><span>جاري الربط...</span></>
                ) : (
                  <><i className="fa-solid fa-link"></i><span>ربط الملصق</span></>
                )}
              </button>
            </div>}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={Boolean(trackingIds[delivery.shipmentId])}
                onClick={() => void trackShipment(delivery)}
                className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 active:scale-95 transition-all disabled:opacity-60 cursor-pointer inline-flex items-center gap-1.5"
              >
                <i className={`fa-solid fa-rotate ${trackingIds[delivery.shipmentId] ? "animate-spin text-[#c5834e]" : ""}`}></i>
                <span>{trackingIds[delivery.shipmentId] ? "جاري التحديث..." : "تحديث التتبع"}</span>
              </button>
              <button
                type="button"
                disabled={Boolean(deletingIds[delivery.shipmentId])}
                onClick={() => void deleteDelivery(delivery)}
                className="rounded-xl border border-rose-200 dark:border-rose-500/30 bg-rose-50 dark:bg-rose-500/10 px-3 py-2 text-xs font-bold text-rose-600 dark:text-rose-400 hover:bg-rose-100 active:scale-95 transition-all disabled:opacity-60 cursor-pointer inline-flex items-center gap-1.5"
              >
                <i className={`fa-solid ${deletingIds[delivery.shipmentId] ? "fa-spinner animate-spin" : "fa-trash-can"}`}></i>
                <span>حذف</span>
              </button>
              {delivery.location && <span className="text-xs text-slate-500">الموقع: {delivery.location}</span>}
              {delivery.updatedAt && <span className="mr-auto text-[10px] text-slate-400">آخر تحديث: {delivery.updatedAt}</span>}
            </div>
            {!!timelineById[delivery.shipmentId]?.length && <ol className="space-y-1 border-r-2 border-[#c5834e]/40 pr-3 text-xs text-slate-500">
              {timelineById[delivery.shipmentId].map((item, index) => <li key={index}>{String(item.status || item.title || item.message || "تحديث")}{item.location ? ` — ${String(item.location)}` : ""}{item.createdAt || item.date ? ` — ${String(item.createdAt || item.date)}` : ""}</li>)}
            </ol>}
          </article>
          );
        })}
      </section>
      </motion.div>}
      </AnimatePresence>

      {qrModalDelivery && (
        <div className="fixed inset-0 z-[90] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4" dir="rtl">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3">
              <div className="h-10 w-10 rounded-xl bg-[#c5834e]/15 text-[#c5834e] flex items-center justify-center text-lg">
                <i className="fa-solid fa-qrcode"></i>
              </div>
              <div>
                <h3 className="font-black text-slate-900 dark:text-white text-sm">ربط ملصق QR بالطلبية الجديدة</h3>
                <p className="text-xs text-slate-500">مرجع مؤقت: <span className="font-mono font-bold">{qrModalDelivery.reference}</span></p>
              </div>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs font-bold">
              <span className="h-5 w-5 rounded-full border border-slate-300" style={{ backgroundColor: qrModalDelivery.destinationColor || "#94a3b8" }} />
              <span>استخدم الملصق المطابق للون فرع الوجهة</span>
            </div>
            <input
              className={inputClass}
              value={qrModalInput}
              onChange={(e) => setQrModalInput(e.target.value)}
              placeholder="امسح أو اكتب رقم ملصق QR"
              autoFocus
            />
            <div className="flex flex-wrap items-center gap-2">
              <QrScanButton onDetected={(val) => setQrModalInput(val)} />
              <button
                type="button"
                disabled={Boolean(linkingIds[qrModalDelivery.shipmentId])}
                onClick={() => void linkReference(qrModalDelivery, qrModalInput)}
                className="flex-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 transition-all px-4 py-2.5 text-xs font-black text-white disabled:opacity-60 cursor-pointer inline-flex items-center justify-center gap-1.5"
              >
                {linkingIds[qrModalDelivery.shipmentId] ? (
                  <><i className="fa-solid fa-spinner animate-spin"></i><span>جاري الربط...</span></>
                ) : (
                  <><i className="fa-solid fa-link"></i><span>ربط الملصق الآن</span></>
                )}
              </button>
            </div>
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => { setQrModalDelivery(null); setQrModalInput(""); }}
                className="text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 underline cursor-pointer"
              >
                تخطي الربط الآن (حفظ بدون كود)
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface QrScanButtonProps { onDetected: (value: string) => void; }

const QrScanButton: React.FC<QrScanButtonProps> = ({ onDetected }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);
  const [scanning, setScanning] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => () => {
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const stop = () => {
    if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
    intervalRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setScanning(false);
  };

  const getDetector = () => {
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (options?: { formats: string[] }) => {
          detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
        };
      }
    ).BarcodeDetector;
    return Detector
      ? new Detector({ formats: ["qr_code", "code_128", "ean_13", "ean_8", "code_39"] })
      : null;
  };

  const scanWithJsQr = (video: HTMLVideoElement): string | null => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    if (!canvasRef.current) {
      canvasRef.current = document.createElement("canvas");
    }
    const canvas = canvasRef.current;
    const scale = Math.min(1, 640 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const decoded = jsQR(imgData.data, imgData.width, imgData.height, { inversionAttempts: "dontInvert" });
    return decoded?.data?.trim() || null;
  };

  const start = async () => {
    const isSecure = window.isSecureContext || window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage(
        isSecure
          ? "المسح بالكاميرا غير متاح في هذا المتصفح؛ اكتب رقم الملصق في الخانة."
          : "المتصفح يحجب الكاميرا المباشرة على رابط HTTP. بعد النشر على HTTPS ستعمل تلقائياً."
      );
      return;
    }

    const detector = getDetector();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      streamRef.current = stream;
      setScanning(true);
      setMessage("وجّه الكاميرا نحو رمز QR أو الباركود...");

      window.setTimeout(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {}

        const scan = async () => {
          if (!streamRef.current || !videoRef.current || videoRef.current.readyState < 2) return;
          try {
            let value = "";
            if (detector) {
              const found = await detector.detect(videoRef.current);
              value = found[0]?.rawValue?.trim() || "";
            }
            if (!value) {
              value = scanWithJsQr(videoRef.current) || "";
            }
            if (value) {
              onDetected(value);
              setMessage("✓ تمت قراءة الكود بنجاح!");
              stop();
            }
          } catch {
            // Keep scanning silently
          }
        };
        intervalRef.current = window.setInterval(() => void scan(), 280);
      }, 60);

      stream.getTracks().forEach((track) =>
        track.addEventListener(
          "ended",
          () => {
            if (intervalRef.current !== null) window.clearInterval(intervalRef.current);
            stream.getTracks().forEach((t) => t.stop());
            setScanning(false);
          },
          { once: true }
        )
      );
    } catch {
      setMessage("لم يتم السماح بالكاميرا؛ فعّل إذن الكاميرا من إعدادات المتصفح أو اكتب الرقم يدوياً.");
      stop();
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={() => (scanning ? stop() : void start())}
        className="rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 active:scale-95 transition-transform cursor-pointer"
      >
        {scanning ? "إيقاف المسح" : "مسح QR بالكاميرا"}
      </button>
      {scanning && (
        <video
          ref={videoRef}
          className="h-32 w-44 rounded-xl border-2 border-orange-400 dark:border-orange-500/70 object-cover shadow-md"
          muted
          playsInline
          autoPlay
        />
      )}
      {message && <span className="w-full text-[11px] font-medium text-amber-600 dark:text-amber-400">{message}</span>}
    </div>
  );
};
