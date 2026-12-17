import React, { useState, useMemo, useRef } from "react";
import { ProductsMap, CartItem, Order, UserSession } from "../types";
import { soundFx } from "../services/soundEffects";
import { motion, AnimatePresence } from "motion/react";
import { ShareModal } from "./ShareModal";
import { generateOrderShareText, isTodayOrder, isOrderBelongsToUser } from "../services/shareHelper";
import { generateTransactionId } from "../services/syncQueueService";

interface PosCashierProps {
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
  onOwnerReopenDay?: (reason: string) => Promise<void> | void;
}

export const PosCashier: React.FC<PosCashierProps> = ({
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
  onOwnerReopenDay,
}) => {
  const [search, setSearch] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [enableCustomerData, setEnableCustomerData] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [customerBackupPhone, setCustomerBackupPhone] = useState("");
  const [customerArea, setCustomerArea] = useState("");
  const [payMethod, setPayMethod] = useState("كاش");
  const [deliveryType, setDeliveryType] = useState<"فوري" | "توصيل" | "مؤجل">("فوري");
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

  const addToCart = (barcode: string) => {
    const prod = products[barcode];
    if (!prod || prod.qty <= 0) {
      soundFx.playWarning();
      showToast("عذراً، هذا المنتج نفد من المخزن!", "error");
      return;
    }

    soundFx.playBeep();

    setCart((prev) => {
      const existing = prev.find((item) => item.code === barcode);
      if (existing) {
        if (existing.qty >= prod.qty) {
          showToast(`الكمية المتاحة في المخزن فقط ${prod.qty} قطع`, "info");
          return prev;
        }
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
    setDeliveryType("فوري");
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
          : "في الانتظار";

      const defaultCustomerName =
        deliveryType === "فوري" ? "زبون مباشر (استلام فوري)" : "زبون مباشر";

      const defaultArea =
        deliveryType === "فوري" ? "استلام فوري من المحل" : "المتجر / استلام";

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
        cName: enableCustomerData && customerName.trim() ? customerName.trim() : defaultCustomerName,
        cPhone: enableCustomerData && customerPhone.trim() ? customerPhone.trim() : "غير محدد",
        cBackup: enableCustomerData ? customerBackupPhone.trim() : "",
        cArea: enableCustomerData && customerArea.trim() ? customerArea.trim() : defaultArea,
        cartItems: [...cart],
        cashierName: effectiveCashierName,
      };

      await onOrderCreated(newOrder, updatedProducts);
      onOpenPrintModal(newOrder);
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

        {/* Products Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 overflow-y-auto max-h-[58vh] lg:max-h-[72vh] p-0.5">
          {productKeys.length === 0 ? (
            <div className="col-span-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl text-center py-14 text-slate-400 text-xs">
              <i className="fa-solid fa-box-open text-4xl mb-2 block opacity-30"></i>
              لا توجد منتجات مطابقة لعملية البحث
            </div>
          ) : (
            productKeys.map((barcode) => {
              const prod = products[barcode];
              const isLow = prod.qty <= 3 && prod.qty > 0;
              const outOfStock = prod.qty <= 0;

              return (
                <motion.div
                  key={barcode}
                  whileHover={!outOfStock ? { scale: 1.02, y: -2 } : {}}
                  whileTap={!outOfStock ? { scale: 0.98 } : {}}
                  onClick={() => !outOfStock && addToCart(barcode)}
                  className={`p-3 rounded-2xl border transition-all text-right relative flex flex-col justify-between h-28 select-none shadow-xs ${
                    outOfStock
                      ? "bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 opacity-40 cursor-not-allowed"
                      : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-[#c5834e] dark:hover:border-[#c5834e] cursor-pointer"
                  }`}
                >
                  <div>
                    <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100 line-clamp-2 leading-snug">
                      {prod.name}
                    </h4>
                    <p className="text-[10px] text-slate-400 font-mono mt-0.5">{barcode}</p>
                  </div>

                  <div className="flex items-center justify-between mt-2 pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-bold text-[#c5834e] dark:text-[#e0a36e] font-mono">
                      {prod.price.toFixed(2)} د.ل
                    </span>
                    <span
                      className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full border ${
                        outOfStock
                          ? "bg-red-50 dark:bg-red-500/10 text-red-600 dark:text-red-400 border-red-200 dark:border-red-500/20"
                          : isLow
                          ? "bg-amber-50 dark:bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-200 dark:border-amber-500/20"
                          : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700"
                      }`}
                    >
                      {outOfStock ? "نفد" : `${prod.qty} بالمخزن`}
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
                onClick={clearCart}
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
                    ? "⚡ بيع وتقابض فوري (استلام مباشر)"
                    : deliveryType === "توصيل"
                    ? "🚚 طلبية شحن وتوصيل للزبون"
                    : "⏳ حجز بضاعة / استلام مؤجل"}
                </span>
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-slate-100 dark:bg-slate-950 rounded-xl border border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setDeliveryType("فوري");
                    setDeliveryFee(0);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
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
                    setDeliveryType("توصيل");
                    setEnableCustomerData(true);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    deliveryType === "توصيل"
                      ? "bg-[#c5834e] text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <i className="fa-solid fa-truck text-[10px]"></i>
                  <span>توصيل</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    soundFx.playClick();
                    setDeliveryType("مؤجل");
                    setEnableCustomerData(true);
                  }}
                  className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
                    deliveryType === "مؤجل"
                      ? "bg-[#c5834e] text-white shadow-sm"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  <i className="fa-solid fa-clock text-[10px]"></i>
                  <span>مؤجل</span>
                </button>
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
            <AnimatePresence>
              {enableCustomerData && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-2 overflow-hidden"
                >
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="اسم الزبون..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
                    />
                    <input
                      type="text"
                      value={customerPhone}
                      onChange={(e) => setCustomerPhone(e.target.value)}
                      placeholder="رقم الهاتف..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] font-mono text-right"
                    />
                  </div>

                  <div>
                    <input
                      type="text"
                      value={customerArea}
                      onChange={(e) => setCustomerArea(e.target.value)}
                      placeholder="المنطقة أو العنوان..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            <div>
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 font-bold mb-1">طريقة الدفع</label>
              <select
                value={payMethod}
                onChange={(e) => setPayMethod(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e]"
              >
                <option value="كاش">كاش</option>
                <option value="خدمات سداد">خدمات سداد</option>
                <option value="خدمات تداول">خدمات تداول</option>
                <option value="بطاقة مصرفية">بطاقة مصرفية</option>
                <option value="حوالة مصرفية">حوالة مصرفية</option>
              </select>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-[10px] text-slate-500 font-bold mb-1">رسوم التوصيل</label>
                <input
                  type="number"
                  min="0"
                  value={deliveryFee || ""}
                  onChange={(e) => setDeliveryFee(parseFloat(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] text-center font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 font-bold mb-1">الخصم (د.ل)</label>
                <input
                  type="number"
                  min="0"
                  value={discountAmount || ""}
                  onChange={(e) => setDiscountAmount(parseFloat(e.target.value) || 0)}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-amber-600 dark:text-amber-400 rounded-xl outline-none focus:border-amber-500 text-center font-bold"
                />
              </div>
              <div>
                <label className="block text-[10px] text-slate-500 font-bold mb-1">المستلم (كاش)</label>
                <input
                  type="number"
                  min="0"
                  value={paidAmount}
                  onChange={(e) => setPaidAmount(e.target.value)}
                  placeholder="0"
                  className="w-full px-2 py-1 text-xs bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white rounded-xl outline-none focus:border-[#c5834e] text-center font-bold"
                />
              </div>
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
