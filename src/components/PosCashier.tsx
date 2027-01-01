import React, { useState, useMemo, useRef, useEffect } from "react";
import { ProductsMap, CartItem, Order, UserSession, DarbPaymentBy, DarbServicePackage } from "../types";
import { soundFx } from "../services/soundEffects";
import { motion, AnimatePresence } from "motion/react";
import { ShareModal } from "./ShareModal";
import { generateOrderShareText, isTodayOrder, isOrderBelongsToUser } from "../services/shareHelper";
import { generateTransactionId } from "../services/syncQueueService";
import { PAYMENT_METHODS } from "../data/paymentMethods";
import { cloudGetDarbServices } from "../services/cloudService";
import { LIBYA_DELIVERY_CITIES, decodeDeliveryOption, encodeDeliveryOption } from "../data/libyaCities";
import { SearchableZonePicker } from "./SearchableZonePicker";

interface PosCashierProps {
  apiUrl: string;
  products: ProductsMap;
  onOrderCreated: (order: Order, updatedProducts: ProductsMap) => Promise<void> | void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
  onOpenPrintModal: (order: Order) => void;
  cashierName?: string;
  currentUser?: UserSession | null;
  orders?: Order[];
  shopName?: string;
  isDayClosed?: boolean;
  todayDateStr?: string;
  deliveryEnabled?: boolean;
  onOwnerReopenDay?: (reason: string) => Promise<void> | void;
}

export const PosCashier: React.FC<PosCashierProps> = ({
  apiUrl,
  products,
  onOrderCreated,
  showToast,
  onOpenPrintModal,
  cashierName,
  currentUser,
  orders = [],
  shopName,
  isDayClosed = false,
  todayDateStr,
  deliveryEnabled = true,
  onOwnerReopenDay,
}) => {
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [enableCustomerData, setEnableCustomerData] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerBackupPhone, setCustomerBackupPhone] = useState("");
  const [customerArea, setCustomerArea] = useState("");
  const [selectedDeliveryOption, setSelectedDeliveryOption] = useState("");
  const [deliveryCity, setDeliveryCity] = useState("");
  const [deliveryArea, setDeliveryArea] = useState("");
  const [deliveryAddress, setDeliveryAddress] = useState("");
  const [deliveryNotes, setDeliveryNotes] = useState("");
  const [deliveryPaymentBy, setDeliveryPaymentBy] = useState<DarbPaymentBy>("receiver");
  const [darbServices, setDarbServices] = useState<DarbServicePackage[]>([]);
  const [selectedDarbServiceId, setSelectedDarbServiceId] = useState("");
  const [isLoadingDarbServices, setIsLoadingDarbServices] = useState(false);
  const [darbServicesMessage, setDarbServicesMessage] = useState("");
  const [payMethod, setPayMethod] = useState("كاش");
  const [deliveryType, setDeliveryType] = useState<"فوري" | "توصيل" | "مؤجل">("فوري");
  const [cityDeliveryFee, setCityDeliveryFee] = useState<number>(0);
  const [deliveryFee, setDeliveryFee] = useState<number>(0);
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [paidAmount, setPaidAmount] = useState<string>("");
  const [isShiftModalOpen, setIsShiftModalOpen] = useState(false);
  const [selectedOrderToShare, setSelectedOrderToShare] = useState<Order | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);
  const [reopenReason, setReopenReason] = useState("");
  const [isReopening, setIsReopening] = useState(false);

  useEffect(() => {
    if (deliveryType !== "توصيل") return;
    if (!apiUrl) {
      const demoServices: DarbServicePackage[] = [
        { _id: "demo-standard", title: "توصيل عادي — داخل المدينة (تجريبي)", amount: 15, isPrimary: true },
        { _id: "demo-express", title: "توصيل سريع — نفس اليوم (تجريبي)", amount: 25 },
        { _id: "demo-intercity", title: "شحن بين المدن — درب السبيل (تجريبي)", amount: 30 },
      ];
      setDarbServices(demoServices);
      setDarbServicesMessage("");
      if (!selectedDarbServiceId) setSelectedDarbServiceId(demoServices[0]._id);
      return;
    }
    let active = true;
    setIsLoadingDarbServices(true);
    cloudGetDarbServices(apiUrl)
      .then((result) => {
        if (!active) return;
        const services = (result?.services || []).filter((service) => !service.isDisabled);
        setDarbServices(services);
        setDarbServicesMessage(result?.success ? "" : result?.message || "تعذر جلب باقات التوصيل");
        if (!selectedDarbServiceId) {
          const preferred = services.find((service) => service.isPrimary) || services[0];
          if (preferred) {
            setSelectedDarbServiceId(preferred._id);
          }
        }
      })
      .catch(() => {
        if (active) setDarbServicesMessage("تعذر الاتصال بخادم شركة التوصيل");
      })
      .finally(() => {
        if (active) setIsLoadingDarbServices(false);
      });
    return () => { active = false; };
  }, [apiUrl, deliveryType, selectedDarbServiceId]);

  const selectedDarbService = useMemo(
    () => darbServices.find((service) => service._id === selectedDarbServiceId) || null,
    [darbServices, selectedDarbServiceId]
  );

  const darbServiceFee =
    selectedDarbService && Number.isFinite(Number(selectedDarbService.amount))
      ? Math.max(0, Number(selectedDarbService.amount))
      : 0;

  // Automatically sum city fee + service package fee whenever in delivery mode
  useEffect(() => {
    if (deliveryType === "توصيل") {
      setDeliveryFee(Math.max(0, cityDeliveryFee + darbServiceFee));
    }
  }, [deliveryType, cityDeliveryFee, darbServiceFee]);

  const isEmployee = currentUser?.role === "employee";
  const isOwner = currentUser?.role === "admin";

  // Determine effective cashier name clearly (e.g. "محمد (المالك)" or employee name)
  const effectiveCashierName = useMemo(() => {
    if (currentUser?.role === "admin") {
      const name = currentUser.username || "محمد";
      return currentUser.userTitle && !currentUser.userTitle.includes("المدير العام")
        ? currentUser.userTitle
        : `${name} (المالك)`;
    }
    if (currentUser?.role === "employee") {
      return currentUser.userTitle || currentUser.username || "كاشير";
    }
    return cashierName || (shopName ? `${shopName} (المالك)` : "محمد (المالك)");
  }, [currentUser, cashierName, shopName]);

  // Filter orders for TODAY ONLY and strictly belongs to this cashier/session
  const todayMyOrders = useMemo(() => {
    if (!orders || orders.length === 0) return [];
    return orders.filter((o) => {
      // 1. MUST strictly be today's calendar date
      if (!isTodayOrder(o.date)) return false;

      // 2. If employee (cashier with password 2222):
      // STRICTLY only include their own orders; EXCLUDE owner/admin orders ("محمد (المالك)") and other cashiers
      if (isEmployee) {
        return isOrderBelongsToUser(o, currentUser?.userTitle, currentUser?.username, "employee");
      }

      // If owner/admin, include all today's orders
      return true;
    });
  }, [orders, isEmployee, currentUser]);

  const todaySalesTotal = useMemo(() => {
    return todayMyOrders.reduce((sum, o) => {
      const isRet = o.status === "مرتجع" || o.status === "راجع";
      return sum + (isRet ? 0 : Number(o.total || 0));
    }, 0);
  }, [todayMyOrders]);

  const [lastAddedBarcode, setLastAddedBarcode] = useState<string | null>(null);
  const lastAddedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (lastAddedTimerRef.current !== null) {
        window.clearTimeout(lastAddedTimerRef.current);
      }
    };
  }, []);

  const addToCart = (barcode: string) => {
    const prod = products[barcode];
    if (!prod || prod.qty <= 0) {
      soundFx.playWarning();
      showToast("عذراً، هذا المنتج نفد من المخزن!", "error");
      return;
    }

    soundFx.playBeep();

    const existing = cart.find((item) => item.code === barcode);
    if (existing && existing.qty >= prod.qty) {
      showToast(`الكمية المتاحة في المخزن فقط ${prod.qty} قطع`, "info");
      return;
    }

    const nextQty = existing ? existing.qty + 1 : 1;
    setCart((prev) => {
      const found = prev.find((item) => item.code === barcode);
      if (found) {
        if (found.qty >= prod.qty) return prev;
        return prev.map((item) =>
          item.code === barcode ? { ...item, qty: item.qty + 1 } : item
        );
      }
      return [
        ...prev,
        {
          code: barcode,
          name: prod.name,
          price: prod.price,
          cost: isEmployee ? 0 : prod.cost,
          qty: 1,
        },
      ];
    });
    setLastAddedBarcode(barcode);
    if (lastAddedTimerRef.current !== null) {
      window.clearTimeout(lastAddedTimerRef.current);
    }
    lastAddedTimerRef.current = window.setTimeout(() => {
      setLastAddedBarcode(null);
    }, 520);
  };

  const updateCartQty = (barcode: string, newQty: number) => {
    soundFx.playClick();
    const prod = products[barcode];
    if (newQty <= 0) {
      setCart((prev) => prev.filter((item) => item.code !== barcode));
      return;
    }

    if (prod && newQty > prod.qty) {
      showToast(`أقصى كمية متوفرة هي ${prod.qty}`, "info");
      setCart((prev) =>
        prev.map((item) => (item.code === barcode ? { ...item, qty: prod.qty } : item))
      );
      return;
    }

    setCart((prev) =>
      prev.map((item) => (item.code === barcode ? { ...item, qty: newQty } : item))
    );
  };

  const clearCart = () => {
    soundFx.playWarning();
    setCart([]);
    setCustomerName("");
    setCustomerPhone("");
    setCustomerBackupPhone("");
    setCustomerArea("");
    setSelectedDeliveryOption("");
    setDeliveryCity("");
    setDeliveryArea("");
    setDeliveryAddress("");
    setDeliveryNotes("");
    setDeliveryPaymentBy("receiver");
    setSelectedDarbServiceId("");
    setDeliveryType("فوري");
    setCityDeliveryFee(0);
    setDeliveryFee(0);
    setDiscountAmount(0);
    setPaidAmount("");
  };

  const cartSubtotal = cart.reduce((acc, item) => acc + item.price * item.qty, 0);
  const cartTotal = Math.max(0, cartSubtotal + Number(deliveryFee || 0) - Number(discountAmount || 0));

  const parsedPaid = parseFloat(paidAmount) || 0;
  const change = parsedPaid > 0 ? parsedPaid - cartTotal : 0;

  const handleSubmitOrder = async () => {
    if (isDayClosed) {
      soundFx.playWarning();
      showToast("اليوم المالي مغلق! لا يمكن تسجيل فواتير جديدة قبل إعادة فتح اليوم من المالك", "error");
      return;
    }

    if (isSubmittingRef.current) {
      return;
    }

    if (cart.length === 0) {
      soundFx.playWarning();
      showToast("السلة فارغة! أضف منتجاً أولاً للمتابعة", "error");
      return;
    }

    if (deliveryType === "توصيل") {
      if (!customerName.trim() || !customerPhone.trim() || !deliveryCity.trim()) {
        showToast("أكمل اسم المستلم ورقم الهاتف واختر المدينة قبل تأكيد الفاتورة", "error");
        return;
      }
      if (!selectedDarbServiceId) {
        showToast("اختر باقة الخدمة من شركة التوصيل قبل تأكيد الفاتورة", "error");
        return;
      }
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);

    try {
      soundFx.playCashRegister();

      let netProfit = 0;
      const parts: string[] = [];

      cart.forEach((item) => {
        netProfit += (item.price - item.cost) * item.qty;
        parts.push(`${item.qty}x [${item.code}] ${item.name}`);
      });

      const txnId = generateTransactionId("ORD");
      const invoiceId = "INV-" + Date.now().toString().slice(-6);
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, "0");
      const d = String(now.getDate()).padStart(2, "0");
      const hh = String(now.getHours()).padStart(2, "0");
      const mm = String(now.getMinutes()).padStart(2, "0");
      const ss = String(now.getSeconds()).padStart(2, "0");
      const dateStr = `${y}/${m}/${d} ${hh}:${mm}:${ss}`;

      // Update inventory stocks immediately
      const updatedProducts: ProductsMap = { ...products };
      cart.forEach((item) => {
        if (updatedProducts[item.code]) {
          updatedProducts[item.code] = {
            ...updatedProducts[item.code],
            qty: Math.max(0, updatedProducts[item.code].qty - item.qty),
          };
        }
      });

      // Determine initial status based on fulfillment mode
      const initialStatus =
        deliveryType === "فوري"
          ? "تم التوصيل"
          : deliveryType === "مؤجل"
          ? "مؤجل"
          : "في الانتظار";

      const defaultCustomerName =
        deliveryType === "فوري"
          ? "زبون مباشر (استلام فوري)"
          : deliveryType === "مؤجل"
          ? "زبون (مؤجل)"
          : "زبون مباشر";

      const defaultArea =
        deliveryType === "فوري"
          ? "استلام فوري من المحل"
          : deliveryType === "مؤجل"
          ? "مؤجل — بانتظار التوصيل أو التسليم"
          : "المتجر / استلام";

      const newOrder: Order = {
        id: invoiceId,
        transactionId: txnId,
        date: dateStr,
        desc: parts.join(" ، "),
        total: cartTotal,
        profit: isEmployee ? 0 : netProfit - Number(discountAmount || 0),
        method: payMethod,
        delivery: Number(deliveryFee || 0),
        discount: Number(discountAmount || 0),
        deliveryType: deliveryType,
        status: initialStatus,
        cName: (deliveryType === "توصيل" || enableCustomerData) && customerName.trim() ? customerName.trim() : defaultCustomerName,
        cPhone: (deliveryType === "توصيل" || enableCustomerData) && customerPhone.trim() ? customerPhone.trim() : "غير محدد",
        cBackup: (deliveryType === "توصيل" || enableCustomerData) ? customerBackupPhone.trim() : "",
        cArea: deliveryType === "توصيل"
          ? [deliveryCity, deliveryArea !== deliveryCity ? deliveryArea : ""].filter(Boolean).join(" — ")
          : enableCustomerData && customerArea.trim() ? customerArea.trim() : defaultArea,
        deliveryDetails: deliveryType === "توصيل" && selectedDarbService ? {
          recipientName: customerName.trim(),
          phone: customerPhone.trim(),
          city: deliveryCity.trim(),
          area: (deliveryArea || deliveryCity).trim(),
          address: (deliveryAddress || deliveryArea || deliveryCity).trim(),
          serviceId: selectedDarbService._id,
          serviceTitle: selectedDarbService.title,
          paymentBy: deliveryPaymentBy,
          notes: deliveryNotes.trim(),
        } : undefined,
        cartItems: [...cart],
        cashierName: effectiveCashierName,
      };

      await onOrderCreated(newOrder, updatedProducts);
      onOpenPrintModal(newOrder);
      setSelectedDeliveryOption("");
      clearCart();
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const productKeys = Object.keys(products).filter((key) => {
    const p = products[key];
    if (!search.trim()) return true;
    const q = search.toLowerCase().trim();
    return p.name.toLowerCase().includes(q) || key.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-4">
      {/* Shift Status Bar (Showing today's cashier orders & stats) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-3 w-full sm:w-auto">
          <div className="w-10 h-10 rounded-xl bg-[#c5834e]/15 border border-[#c5834e]/30 text-[#c5834e] flex items-center justify-center font-bold text-sm shrink-0">
            <i className="fa-solid fa-cash-register"></i>
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black text-slate-800 dark:text-white">
                {effectiveCashierName}
              </span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20 font-bold">
                وردية نشطة (اليوم)
              </span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              فواتيرك المسجلة اليوم فقط • <strong className="text-slate-700 dark:text-slate-200 font-mono">{todayMyOrders.length}</strong> فواتير • إجمالي مبيعاتك اليوم: <strong className="text-[#c5834e] font-mono">{todaySalesTotal.toFixed(2)} د.ل</strong>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => {
              soundFx.playClick();
              setIsShiftModalOpen(true);
            }}
            className="px-3.5 py-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border border-slate-200 dark:border-slate-700 shadow-xs"
          >
            <i className="fa-solid fa-receipt text-[#c5834e]"></i>
            <span>فواتير وردية اليوم ({todayMyOrders.length})</span>
          </motion.button>
        </div>
      </div>

      {/* Closed Day Lock Banner */}
      {isDayClosed && (
        <div className="bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 rounded-2xl p-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs">
            <i className="fa-solid fa-lock text-amber-600 dark:text-amber-400 text-sm mt-0.5"></i>
            <div>
              <span className="font-black text-amber-900 dark:text-amber-200 block">
                اليوم المالي ({todayDateStr || "اليوم"}) مغلق نهائياً
              </span>
              <span className="text-[11px] text-amber-700 dark:text-amber-300/90">
                {isOwner
                  ? "لا يمكن إصدار فواتير جديدة إلا بعد إعادة فتح اليوم من قِبل المالك مع توثيق السبب."
                  : "تم إغلاق هذا اليوم المالي. يرجى مراجعة مالك المتجر في حال الحاجة لإعادة فتح اليوم."}
              </span>
            </div>
          </div>
          {isOwner && onOwnerReopenDay && (
            <button
              type="button"
              onClick={() => setReopenDialogOpen(true)}
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-black cursor-pointer shrink-0"
            >
              إعادة فتح اليوم (للمالك)
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Products Catalog Section */}
        <div className="lg:col-span-7 space-y-3">
        {/* Search Header */}
        <div className="bg-white dark:bg-slate-900 p-3 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm flex items-center gap-2">
          <div className="relative flex-1">
            <i className="fa-solid fa-magnifying-glass text-slate-400 absolute right-3.5 top-3 text-xs"></i>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="ابحث باسم السلعة أو الباركود..."
              className="w-full pr-9 pl-4 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] transition-colors"
            />
          </div>
          {search && (
            <button
              onClick={() => setSearch("")}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white px-3 py-2 bg-slate-100 dark:bg-slate-800 rounded-xl cursor-pointer transition-colors"
            >
              مسح
            </button>
          )}
        </div>

        {/* Products: Horizontal Swipeable Reel on Mobile, Full Grid on PC */}
        <div className="flex md:grid md:grid-cols-3 gap-2 md:gap-2.5 overflow-x-auto md:overflow-x-visible md:overflow-y-auto md:max-h-[72vh] pb-2 md:pb-0.5 p-0.5 snap-x snap-mandatory [-webkit-overflow-scrolling:touch]">
          {productKeys.length === 0 ? (
            <div className="w-full md:col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center py-8 md:py-14 text-slate-400 text-xs">
              <i className="fa-solid fa-box-open text-3xl md:text-4xl mb-2 block opacity-30"></i>
              لا توجد منتجات مطابقة لعملية البحث
            </div>
          ) : (
            productKeys.map((barcode) => {
              const prod = products[barcode];
              const isLow = prod.qty <= 3 && prod.qty > 0;
              const outOfStock = prod.qty <= 0;
              const isJustAdded = lastAddedBarcode === barcode;
              const inCartQty = cart.find((item) => item.code === barcode)?.qty || 0;

              return (
                <motion.div
                  key={barcode}
                  whileHover={!outOfStock ? { scale: 1.02, y: -2 } : {}}
                  whileTap={!outOfStock ? { scale: 0.96 } : {}}
                  onClick={() => !outOfStock && addToCart(barcode)}
                  className={`w-[27vw] min-w-[104px] max-w-[132px] md:w-auto md:min-w-0 md:max-w-none shrink-0 md:shrink snap-start p-2.5 md:p-3 rounded-2xl border transition-all duration-200 text-right relative flex flex-col justify-between gap-1.5 min-h-[6.5rem] md:min-h-[7.75rem] h-auto overflow-hidden select-none shadow-xs ${
                    outOfStock
                      ? "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                      : isJustAdded
                      ? "bg-emerald-50/90 dark:bg-emerald-500/20 border-emerald-500 ring-2 ring-emerald-400/80 shadow-lg shadow-emerald-500/30 cursor-pointer scale-[1.02]"
                      : inCartQty > 0
                      ? "bg-amber-50/40 dark:bg-[#c5834e]/10 border-[#c5834e]/70 hover:border-[#c5834e] cursor-pointer"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#c5834e] dark:hover:border-[#c5834e] cursor-pointer"
                  }`}
                >
                  {isJustAdded ? (
                    <span className="absolute top-1.5 left-1.5 z-10 rounded-full bg-emerald-500 px-1.5 md:px-2 py-0.5 text-[9px] md:text-[10px] font-black text-white shadow-md shadow-emerald-500/40">
                      +1 ✓
                    </span>
                  ) : inCartQty > 0 ? (
                    <span className="absolute top-1.5 left-1.5 z-10 rounded-full bg-[#c5834e] px-1.5 md:px-2 py-0.5 text-[9px] md:text-[10px] font-black text-white shadow-sm">
                      {inCartQty} بالسلة
                    </span>
                  ) : null}
                  <div className="min-w-0">
                    <h4 className="text-[11px] md:text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 leading-tight md:leading-snug">
                      {prod.name}
                    </h4>
                    <p className="hidden md:block text-[10px] text-slate-400 font-mono mt-0.5 truncate">{barcode}</p>
                  </div>

                  <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-1 mt-auto pt-1.5 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-[10px] md:text-xs font-bold text-[#c5834e] dark:text-[#e0a36e] font-mono whitespace-nowrap">
                      {prod.price.toFixed(0)}<span className="hidden md:inline">.{(prod.price % 1).toFixed(2).slice(2)}</span> د.ل
                    </span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border whitespace-nowrap w-fit ${
                        outOfStock
                          ? "bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/20"
                          : isLow
                          ? "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {outOfStock ? "نفد" : <><span className="md:hidden">كمية: </span>{prod.qty}<span className="hidden md:inline"> بالمخزن</span></>}
                    </span>
                  </div>
                </motion.div>
              );
            })
          )}
        </div>
      </div>

      {/* Cart & Customer Section */}
      <div className="lg:col-span-5 bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 shadow-sm p-4 flex flex-col justify-between space-y-4">
        <div>
          {/* Cart Header */}
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3 mb-3">
            <span className="text-xs font-bold text-slate-800 dark:text-white flex items-center gap-2">
              <i className="fa-solid fa-basket-shopping text-[#c5834e]"></i> سلة التجهيز الحالية ({cart.length})
            </span>
            {cart.length > 0 && (
              <button
                data-no-global-click="true"
                onClick={() => {
                  soundFx.playClearCart();
                  clearCart();
                }}
                className="text-[11px] text-red-600 dark:text-red-400 font-bold hover:underline cursor-pointer"
              >
                مسح السلة
              </button>
            )}
          </div>

          {/* Cart items list with AnimatePresence */}
          <div className="space-y-2 overflow-y-auto max-h-[22vh] lg:max-h-[26vh] pr-0.5">
            {cart.length === 0 ? (
              <div className="text-center text-slate-400 text-xs py-8">
                <i className="fa-solid fa-cart-arrow-down text-2xl mb-1.5 block opacity-30"></i>
                السلة فارغة، اضغط على أي سلعة لإضافتها
              </div>
            ) : (
              <AnimatePresence>
                {cart.map((item) => (
                  <motion.div
                    key={item.code}
                    initial={{ opacity: 0, x: 10 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -10 }}
                    className="flex items-center justify-between p-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div className="flex-1 text-right pl-2">
                      <p className="font-bold text-slate-800 dark:text-slate-200 truncate">{item.name}</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                        {item.price.toFixed(2)} د.ل × {item.qty} ={" "}
                        <strong className="text-[#c5834e] dark:text-[#e0a36e]">
                          {(item.price * item.qty).toFixed(2)} د.ل
                        </strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <motion.button
                        whileTap={{ scale: 0.85 }}
                        onClick={() => updateCartQty(item.code, item.qty - 1)}
                        className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-500/20 text-slate-700 dark:text-slate-300 font-bold flex items-center justify-center cursor-pointer"
                      >
                        -
                      </motion.button>
                      <span className="font-bold font-mono text-xs w-5 text-center text-slate-900 dark:text-white">
                        {item.qty}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.85 }}
                        onClick={() => updateCartQty(item.code, item.qty + 1)}
                        className="w-6 h-6 rounded-lg bg-slate-200 dark:bg-slate-800 hover:bg-[#c5834e]/20 hover:text-[#c5834e] text-slate-700 dark:text-slate-300 font-bold flex items-center justify-center cursor-pointer"
                      >
                        +
                      </motion.button>
                    </div>
                  </motion.div>
                ))}
              </AnimatePresence>
            )}
          </div>

          {/* Customer & Order Metadata Form */}
          <div className="mt-4 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            {/* Delivery / Fulfillment Mode Switcher (Default: بيع فوري) */}
            <div>
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1.5 flex items-center justify-between">
                <span>نوع المعاملة والتسليم:</span>
                <span className="text-[10px] text-[#c5834e] font-bold">
                  {deliveryType === "فوري"
                    ? "⚡ استلام مباشر"
                    : deliveryType === "مؤجل"
                    ? "🕒 مؤجل (قابل للربط بالتوصيل)"
                    : "🚚 شحن وتوصيل"}
                </span>
              </label>
              <div className={`grid ${deliveryEnabled ? "grid-cols-3" : "grid-cols-2"} gap-1.5 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800`}>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setDeliveryType("فوري");
                    setDeliveryFee(0);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                    deliveryType === "فوري"
                      ? "bg-[#c5834e] text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <i className="fa-solid fa-bolt text-[10px]"></i>
                  <span>بيع فوري</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setDeliveryType("مؤجل");
                    setEnableCustomerData(true);
                    setDeliveryFee(0);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                    deliveryType === "مؤجل"
                      ? "bg-amber-500 text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <i className="fa-solid fa-clock text-[10px]"></i>
                  <span>مؤجل</span>
                </button>
                {deliveryEnabled && (
                  <button
                    type="button"
                    onClick={() => {
                      soundFx.playClick();
                      setDeliveryType("توصيل");
                      setEnableCustomerData(true);
                      setDeliveryFee(Math.max(0, cityDeliveryFee + darbServiceFee));
                    }}
                    className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1 cursor-pointer ${
                      deliveryType === "توصيل"
                        ? "bg-[#c5834e] text-white shadow-sm"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    <i className="fa-solid fa-truck text-[10px]"></i>
                    <span>توصيل</span>
                  </button>
                )}
              </div>
            </div>

            {/* Customer Data Entry Toggle Switch */}
            <div className="flex items-center justify-between px-3 py-2 bg-slate-50 dark:bg-slate-950/60 rounded-xl border border-slate-200 dark:border-slate-800/80 transition-all">
              <div className="flex items-center gap-2">
                <i className={`fa-solid fa-user-tag text-xs ${enableCustomerData ? "text-[#c5834e]" : "text-slate-400"}`}></i>
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  إدخال بيانات الزبون:
                </span>
                <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold transition-all ${
                  enableCustomerData
                    ? "bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/20"
                    : "bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-300 dark:border-slate-700"
                }`}>
                  {enableCustomerData ? "مفعلة (مخصص)" : "مقفلة (زبون مباشر)"}
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  setEnableCustomerData(!enableCustomerData);
                  soundFx.playBeep();
                }}
                className={`relative inline-flex h-5 w-10 items-center rounded-full transition-colors cursor-pointer focus:outline-none ${
                  enableCustomerData ? "bg-[#c5834e]" : "bg-slate-300 dark:bg-slate-700"
                }`}
                title={enableCustomerData ? "تعطيل إدخال بيانات الزبون (العودة إلى زبون مباشر)" : "تفعيل إدخال بيانات الزبون"}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                    enableCustomerData ? "translate-x-5" : "translate-x-1"
                  }`}
                />
              </button>
            </div>

            {/* Conditionally rendered Customer Input Fields */}
            {(enableCustomerData || deliveryType === "توصيل") && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.16 }}
                  className="space-y-2 pb-0.5"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) =>
                        setCustomerName(e.target.value.replace(/[^\u0600-\u06FFa-zA-Z\s]/g, ""))
                      }
                      placeholder={deliveryType === "توصيل" ? "اسم المستلم (حروف فقط)..." : "اسم الزبون (حروف فقط)..."}
                      className="w-full min-h-9 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value.replace(/\D/g, ""))}
                      placeholder={deliveryType === "توصيل" ? "هاتف المستلم (أرقام فقط)..." : "رقم الهاتف (أرقام فقط)..."}
                      className="w-full min-h-9 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] font-mono text-right"
                    />
                  </div>

                  {deliveryType === "توصيل" ? (
                    <>
                      <SearchableZonePicker
                        value={selectedDeliveryOption}
                        onChange={(raw) => {
                          setSelectedDeliveryOption(raw);
                          const parsed = decodeDeliveryOption(raw);
                          if (parsed) {
                            setDeliveryCity(parsed.city);
                            setDeliveryArea(parsed.area);
                            setDeliveryAddress(parsed.area);
                            setCityDeliveryFee(Math.max(0, Number(parsed.price) || 0));
                          } else {
                            setDeliveryCity("");
                            setDeliveryArea("");
                            setDeliveryAddress("");
                            setCityDeliveryFee(0);
                          }
                        }}
                        placeholder="ابحث أو اختر المدينة / المنطقة (مع سعر التوصيل)..."
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <select value={selectedDarbServiceId} onChange={(e) => { const id = e.target.value; setSelectedDarbServiceId(id); }} className="w-full min-h-9 px-2 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]">
                          <option value="">{isLoadingDarbServices ? "جاري جلب باقات التوصيل..." : "اختر باقة الخدمة..."}</option>
                          {darbServices.map((service) => <option key={service._id} value={service._id}>{service.title}{service.amount !== undefined ? ` — ${Number(service.amount).toFixed(2)} د.ل` : ""}</option>)}
                        </select>
                        <select value={deliveryPaymentBy} onChange={(e) => setDeliveryPaymentBy(e.target.value as DarbPaymentBy)} className="w-full min-h-9 px-2 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]">
                          <option value="receiver">المستلم يدفع التوصيل</option>
                          <option value="sender">المرسل يدفع التوصيل</option>
                          <option value="sales">المبيعات تدفع التوصيل</option>
                        </select>
                      </div>
                      {(cityDeliveryFee > 0 || darbServiceFee > 0) && (
                        <div className="flex flex-wrap items-center justify-between gap-1 rounded-xl border border-[#c5834e]/30 bg-[#c5834e]/10 px-2.5 py-1.5 text-[10px] font-bold text-slate-800 dark:text-slate-100">
                          <span>
                            المدينة: <span className="font-mono">{cityDeliveryFee.toFixed(2)}</span> + الباقة:{" "}
                            <span className="font-mono">{darbServiceFee.toFixed(2)}</span>
                          </span>
                          <span className="text-[#c5834e] dark:text-[#e0a36e] font-black font-mono">
                            إجمالي التوصيل: {deliveryFee.toFixed(2)} د.ل
                          </span>
                        </div>
                      )}
                      <textarea value={deliveryNotes} onChange={(e) => setDeliveryNotes(e.target.value)} rows={2} placeholder="ملاحظات لشركة التوصيل (العنوان الدقيق أو وقت الاستلام)..." className="w-full px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] resize-y" />
                      {darbServicesMessage && <p className="text-[10px] text-amber-600 dark:text-amber-400">{darbServicesMessage}</p>}
                    </>
                  ) : (
                    <input type="text" value={customerArea} onChange={(e) => setCustomerArea(e.target.value)} placeholder="المنطقة أو العنوان..." className="w-full min-h-9 px-3 py-2 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]" />
                  )}
                </motion.div>
            )}

            <div>
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1">طريقة الدفع</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
              >
                {PAYMENT_METHODS.map((method) => (
                  <option key={method.value} value={method.value}>
                    {method.label}
                  </option>
                ))}
              </select>
            </div>

            <div className={`grid ${payMethod === "كاش" ? "grid-cols-3" : "grid-cols-2"} gap-2`}>
              <div>
                <label className="block text-[10px] text-slate-500 font-bold mb-1">رسوم التوصيل</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={deliveryFee || ""}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
                    setDeliveryFee(clean ? parseFloat(clean) || 0 : 0);
                  }}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] text-center font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 font-bold mb-1">الخصم (د.ل)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={discountAmount || ""}
                  onChange={(e) => {
                    const clean = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
                    setDiscountAmount(clean ? parseFloat(clean) || 0 : 0);
                  }}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-amber-600 dark:text-amber-400 rounded-xl outline-none focus:border-amber-500 text-center font-bold"
                />
              </div>
              {payMethod === "كاش" && (
                <div>
                  <label className="block text-[10px] text-slate-500 font-bold mb-1">المستلم (كاش)</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={paidAmount}
                    onChange={(e) => {
                      const clean = e.target.value.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
                      setPaidAmount(clean);
                    }}
                    placeholder="0"
                    className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] text-center font-bold"
                  />
                </div>
              )}
            </div>

            {payMethod === "كاش" && parsedPaid > 0 && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                className="bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 rounded-xl px-3 py-2 flex justify-between items-center"
              >
                <span className="text-xs text-emerald-800 dark:text-emerald-300 font-bold">الباقي للزبون:</span>
                <span
                  className={`text-sm font-black font-mono ${
                    change >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-red-600"
                  }`}
                >
                  {change.toFixed(2)} د.ل
                </span>
              </motion.div>
            )}
          </div>
        </div>

        {/* Totals & Submit */}
        <div className="bg-slate-50 dark:bg-slate-950 p-3.5 rounded-2xl space-y-2 border border-slate-200 dark:border-slate-800 text-right">
          <div className="flex justify-between text-xs font-medium text-slate-500">
            <span>إجمالي السلع:</span>
            <span className="text-slate-800 dark:text-white font-mono">{cartSubtotal.toFixed(2)} د.ل</span>
          </div>
          {Number(deliveryFee || 0) > 0 && (
            <div className="flex justify-between text-xs font-medium text-slate-500">
              <span>شحن / توصيل:</span>
              <span className="text-slate-800 dark:text-white font-mono">+{Number(deliveryFee || 0).toFixed(2)} د.ل</span>
            </div>
          )}
          {Number(discountAmount || 0) > 0 && (
            <div className="flex justify-between text-xs font-medium text-amber-600 dark:text-amber-400">
              <span>الخصم:</span>
              <span className="font-mono">-{Number(discountAmount || 0).toFixed(2)} د.ل</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-bold text-slate-900 dark:text-white border-t border-slate-200 dark:border-slate-800 pt-2">
            <span>صافي المطلوب:</span>
            <span className="text-[#c5834e] dark:text-[#e0a36e] text-base font-black font-mono">{cartTotal.toFixed(2)} د.ل</span>
          </div>
          <motion.button
            whileHover={!(isSubmitting || isDayClosed) ? { scale: 1.02 } : {}}
            whileTap={!(isSubmitting || isDayClosed) ? { scale: 0.97 } : {}}
            onClick={handleSubmitOrder}
            disabled={isSubmitting || isDayClosed}
            className="w-full btn-brand-bronze disabled:opacity-50 disabled:cursor-not-allowed font-bold py-3 rounded-xl shadow-lg shadow-[#c5834e]/20 text-xs transition-all flex items-center justify-center gap-2 cursor-pointer mt-1"
          >
            {isSubmitting ? (
              <>
                <i className="fa-solid fa-spinner fa-spin"></i> جاري تأكيد وحفظ الفاتورة...
              </>
            ) : isDayClosed ? (
              <>
                <i className="fa-solid fa-lock"></i> اليوم مغلق — البيع متوقف
              </>
            ) : (
              <>
                <i className="fa-solid fa-circle-check"></i> تأكيد وحفظ الفاتورة
              </>
            )}
          </motion.button>
        </div>
      </div>
    </div>

      {/* Single Sleek Bottom-Anchored Waiting Sheet while Saving Invoice */}
      <AnimatePresence>
        {isSubmitting && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[120] bg-slate-950/40 backdrop-blur-[2px] flex items-end justify-center p-4 sm:p-6"
          >
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ type: "spring", stiffness: 320, damping: 28 }}
              className="w-full max-w-md bg-white/95 dark:bg-[#121418]/95 border border-[#c5834e]/35 rounded-3xl px-5 py-4 shadow-2xl shadow-slate-950/40 flex items-center gap-4 backdrop-blur-xl"
              dir="rtl"
            >
              <div className="relative w-12 h-12 rounded-2xl bg-[#c5834e]/15 text-[#c5834e] flex items-center justify-center shrink-0">
                <div className="absolute inset-0 rounded-2xl border-2 border-[#c5834e]/30 border-t-[#c5834e] animate-spin"></div>
                <i className={`fa-solid ${deliveryType === "توصيل" ? "fa-truck-fast" : "fa-receipt"} text-base`}></i>
              </div>
              <div className="min-w-0 flex-1 text-right">
                <p className="text-sm font-black text-slate-900 dark:text-white">
                  {deliveryType === "توصيل"
                    ? "جاري تأكيد الفاتورة وإنشاء طلب التوصيل..."
                    : deliveryType === "مؤجل"
                    ? "جاري حفظ الفاتورة المؤجلة..."
                    : "جاري إصدار وحفظ الفاتورة..."}
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                  {deliveryType === "توصيل"
                    ? "ثوانٍ بسيطة وتفتح لك كاميرا مسح الكود تلقائياً."
                    : "ثوانٍ بسيطة وتظهر لك الفاتورة مباشرة."}
                </p>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Today's Shift Invoices Modal (Isolated to this cashier & today only) */}
      <AnimatePresence>
        {isShiftModalOpen && (
          <div className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[85] flex items-center justify-center p-3 sm:p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 15 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 15 }}
              className="bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#2c323f] rounded-3xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
              dir="rtl"
            >
              {/* Modal Header */}
              <div className="p-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-[#181c22]">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-[#c5834e]/15 border border-[#c5834e]/30 text-[#c5834e] flex items-center justify-center">
                    <i className="fa-solid fa-receipt text-sm"></i>
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      فواتير وردية اليوم ({todayMyOrders.length})
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">
                      الكاشير: <span className="font-bold text-[#c5834e]">{cashierName}</span> • تاريخ اليوم: {new Date().toLocaleDateString("ar-LY")}
                    </p>
                  </div>
                </div>

                <button
                  onClick={() => setIsShiftModalOpen(false)}
                  className="w-8 h-8 rounded-xl bg-slate-200 dark:bg-slate-800 hover:bg-slate-300 dark:hover:bg-slate-700 text-slate-500 flex items-center justify-center cursor-pointer transition-colors"
                >
                  <i className="fa-solid fa-xmark text-sm"></i>
                </button>
              </div>

              {/* Stats Ribbon */}
              <div className="grid grid-cols-2 gap-2 p-3 bg-[#c5834e]/5 border-b border-slate-100 dark:border-slate-800 text-center">
                <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 block font-bold">عدد الفواتير المنفذة</span>
                  <span className="text-base font-black text-slate-800 dark:text-white font-mono">
                    {todayMyOrders.length}
                  </span>
                </div>
                <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] text-slate-500 block font-bold">إجمالي مبيعاتك</span>
                  <span className="text-base font-black text-[#c5834e] dark:text-[#e0a36e] font-mono">
                    {todaySalesTotal.toFixed(2)} د.ل
                  </span>
                </div>
              </div>

              {/* Orders List */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2 divide-y divide-slate-100 dark:divide-slate-800/60">
                {todayMyOrders.length === 0 ? (
                  <div className="text-center py-12 text-slate-400 text-xs">
                    <i className="fa-solid fa-receipt text-3xl mb-2 block opacity-30"></i>
                    لم تقم بصرف أي فواتير في وردية اليوم حتى الآن.
                  </div>
                ) : (
                  todayMyOrders.map((o) => (
                    <div
                      key={o.id}
                      className="pt-2.5 first:pt-0 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="flex-1 text-right">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-[#c5834e]">#{o.id}</span>
                          <span className="text-slate-700 dark:text-slate-300 font-bold">
                            {o.cName || "زبون نقدي"}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">{o.date}</span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-sm mt-0.5">
                          {o.desc}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="font-mono font-black text-slate-900 dark:text-white text-xs">
                          {o.total.toFixed(2)} د.ل
                        </span>

                        {/* Print Button */}
                        <motion.button
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => {
                            soundFx.playClick();
                            onOpenPrintModal(o);
                          }}
                          className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer transition-colors"
                          title="طباعة إيصال الفاتورة"
                        >
                          <i className="fa-solid fa-print text-xs"></i>
                        </motion.button>

                        {/* Share Button (Explicit User Request) */}
                        <motion.button
                          whileHover={{ scale: 1.05 }}
                          whileTap={{ scale: 0.95 }}
                          onClick={() => {
                            soundFx.playClick();
                            setSelectedOrderToShare(o);
                          }}
                          className="w-7 h-7 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 hover:bg-emerald-100 dark:hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center cursor-pointer transition-colors border border-emerald-200 dark:border-emerald-500/30"
                          title="مشاركة الفاتورة عبر واتساب والتطبيقات"
                        >
                          <i className="fa-solid fa-share-nodes text-xs"></i>
                        </motion.button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Share Dialog for individual order */}
      {selectedOrderToShare && (
        <ShareModal
          isOpen={Boolean(selectedOrderToShare)}
          onClose={() => setSelectedOrderToShare(null)}
          title={`فاتورة #${selectedOrderToShare.id}`}
          subtitle={`المبلغ: ${selectedOrderToShare.total.toFixed(2)} د.ل • الزبون: ${selectedOrderToShare.cName || "زبون نقدي"}`}
          order={selectedOrderToShare}
          fileName={`فاتورة-${selectedOrderToShare.id}`}
          shopName={shopName}
          shareText={generateOrderShareText(selectedOrderToShare, shopName)}
          recipientPhone={
            selectedOrderToShare.cPhone && selectedOrderToShare.cPhone !== "غير محدد"
              ? selectedOrderToShare.cPhone
              : undefined
          }
        />
      )}

      {/* Owner-only Reopen Closed Day Dialog */}
      {reopenDialogOpen && (
        <div
          className="fixed inset-0 bg-slate-950/80 backdrop-blur-sm z-[90] flex items-center justify-center p-4"
          dir="rtl"
        >
          <div className="bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#2c323f] rounded-2xl p-5 w-full max-w-md space-y-4 shadow-2xl">
            <h4 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <i className="fa-solid fa-lock-open text-amber-500"></i>
              إعادة فتح اليوم المالي ({todayDateStr})
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              سيتم توثيق اسم المالك وسبب إعادة الفتح في سجل المراجعة.
            </p>
            <textarea
              rows={3}
              value={reopenReason}
              onChange={(e) => setReopenReason(e.target.value)}
              placeholder="اكتب سبب إعادة فتح اليوم..."
              className="w-full px-3 py-2 text-xs rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-amber-500"
            />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={isReopening || !reopenReason.trim()}
                onClick={async () => {
                  if (!onOwnerReopenDay || !reopenReason.trim()) return;
                  setIsReopening(true);
                  try {
                    await onOwnerReopenDay(reopenReason.trim());
                    setReopenDialogOpen(false);
                    setReopenReason("");
                  } finally {
                    setIsReopening(false);
                  }
                }}
                className="py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-black cursor-pointer"
              >
                {isReopening ? "جاري التنفيذ..." : "تأكيد إعادة الفتح"}
              </button>
              <button
                type="button"
                onClick={() => setReopenDialogOpen(false)}
                className="py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer"
              >
                إلغاء
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
