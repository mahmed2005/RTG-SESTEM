import React, { useState, useEffect, useRef } from "react";
import { motion, AnimatePresence } from "motion/react";
import { soundFx } from "../services/soundEffects";
import { Order } from "../types";
import {
  generateInvoiceImage,
  generateInvoicePdf,
  htmlStringToImageBlob,
  htmlStringToPdfBlob,
  htmlElementToImageBlob,
  htmlElementToPdfBlob,
  shareFileOrDownload,
  generateOrderShareText,
  downloadBlob,
} from "../services/shareHelper";

interface ShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  shareText?: string;
  recipientPhone?: string;
  subtitle?: string;
  htmlContent?: string;
  targetElementId?: string;
  order?: Order | null;
  fileName?: string;
  shopName?: string;
  initialTab?: "image" | "pdf" | "whatsapp";
}

export const ShareModal: React.FC<ShareModalProps> = ({
  isOpen,
  onClose,
  title,
  shareText,
  subtitle,
  htmlContent,
  targetElementId,
  order,
  fileName,
  shopName = "RTG-SYSTEM",
}) => {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isPreparingPreview, setIsPreparingPreview] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusType, setStatusType] = useState<"success" | "info" | "error">("success");
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [cachedImageBlob, setCachedImageBlob] = useState<Blob | null>(null);
  const [cachedPdfBlob, setCachedPdfBlob] = useState<Blob | null>(null);

  const imagePromiseRef = useRef<Promise<Blob> | null>(null);
  const pdfPromiseRef = useRef<Promise<Blob> | null>(null);
  const previewBlobUrlRef = useRef<string | null>(null);

  const updatePreviewUrl = (nextUrl: string | null) => {
    if (previewBlobUrlRef.current && previewBlobUrlRef.current !== nextUrl) {
      URL.revokeObjectURL(previewBlobUrlRef.current);
      previewBlobUrlRef.current = null;
    }
    if (nextUrl && nextUrl.startsWith("blob:")) {
      previewBlobUrlRef.current = nextUrl;
    }
    setPreviewDataUrl(nextUrl);
  };

  useEffect(() => {
    if (!isOpen) {
      updatePreviewUrl(null);
      setCachedImageBlob(null);
      setCachedPdfBlob(null);
      setStatusMessage(null);
      setStatusType("success");
      setIsPreparingPreview(false);
      imagePromiseRef.current = null;
      pdfPromiseRef.current = null;
      return;
    }

    let isMounted = true;

    const createImagePromise = async (): Promise<Blob> => {
      if (order) {
        const { blob, dataUrl } = await generateInvoiceImage(order, shopName);
        if (isMounted) {
          setCachedImageBlob(blob);
          updatePreviewUrl(dataUrl);
        }
        return blob;
      }

      if (htmlContent) {
        const { blob, dataUrl } = await htmlStringToImageBlob(htmlContent);
        if (isMounted) {
          setCachedImageBlob(blob);
          updatePreviewUrl(dataUrl);
        }
        return blob;
      }

      if (targetElementId) {
        const el = document.getElementById(targetElementId);
        if (el) {
          const blob = await htmlElementToImageBlob(el);
          const dataUrl = URL.createObjectURL(blob);
          if (isMounted) {
            setCachedImageBlob(blob);
            updatePreviewUrl(dataUrl);
          }
          return blob;
        }
      }

      throw new Error("لا يوجد محتوى متاح لإنشاء الصورة");
    };

    const createPdfPromise = async (): Promise<Blob> => {
      if (order) {
        const { blob } = await generateInvoicePdf(order, shopName);
        if (isMounted) setCachedPdfBlob(blob);
        return blob;
      }

      if (htmlContent) {
        const { blob } = await htmlStringToPdfBlob(htmlContent, title);
        if (isMounted) setCachedPdfBlob(blob);
        return blob;
      }

      if (targetElementId) {
        const el = document.getElementById(targetElementId);
        if (el) {
          const blob = await htmlElementToPdfBlob(el, title);
          if (isMounted) setCachedPdfBlob(blob);
          return blob;
        }
      }

      throw new Error("لا يوجد محتوى متاح لإنشاء ملف PDF");
    };

    const preparePreview = async () => {
      setIsPreparingPreview(true);
      try {
        const imgTask = createImagePromise();
        imagePromiseRef.current = imgTask;
        await imgTask;

        const pdfTask = createPdfPromise();
        pdfPromiseRef.current = pdfTask;
        await pdfTask.catch((pdfErr) => {
          console.warn("Background PDF prep error:", pdfErr);
        });
      } catch (err) {
        console.warn("Preview prep error:", err);
        if (isMounted) {
          setStatusType("error");
          setStatusMessage("تعذر تجهيز المعاينة تلقائياً؛ اضغط أحد أزرار التحميل أو المشاركة بالأسفل.");
        }
      } finally {
        if (isMounted) {
          setIsPreparingPreview(false);
        }
      }
    };

    preparePreview();

    return () => {
      isMounted = false;
      if (previewBlobUrlRef.current) {
        URL.revokeObjectURL(previewBlobUrlRef.current);
        previewBlobUrlRef.current = null;
      }
    };
  }, [isOpen, order, targetElementId, htmlContent, shopName, title]);

  if (!isOpen) return null;

  const baseFileName = (
    fileName || (order ? `فاتورة-${order.id}` : "تقرير-مبيعات-RTG")
  ).replace(/[\\/:*?"<>|]/g, "-");

  const effectiveShareText =
    shareText ||
    (order ? generateOrderShareText(order, shopName) : `📊 ${title} - ${shopName}`);

  const getImageBlob = async (): Promise<Blob> => {
    if (cachedImageBlob) return cachedImageBlob;
    if (imagePromiseRef.current) {
      try {
        const ready = await imagePromiseRef.current;
        if (ready) return ready;
      } catch {}
    }

    if (order) {
      const { blob, dataUrl } = await generateInvoiceImage(order, shopName);
      setCachedImageBlob(blob);
      updatePreviewUrl(dataUrl);
      return blob;
    }

    if (htmlContent) {
      const { blob, dataUrl } = await htmlStringToImageBlob(htmlContent);
      setCachedImageBlob(blob);
      updatePreviewUrl(dataUrl);
      return blob;
    }

    if (targetElementId) {
      const el = document.getElementById(targetElementId);
      if (el) {
        const blob = await htmlElementToImageBlob(el);
        const dataUrl = URL.createObjectURL(blob);
        setCachedImageBlob(blob);
        updatePreviewUrl(dataUrl);
        return blob;
      }
    }

    throw new Error("لا يوجد محتوى متاح لإنشاء الصورة");
  };

  const getPdfBlob = async (): Promise<Blob> => {
    if (cachedPdfBlob) return cachedPdfBlob;
    if (pdfPromiseRef.current) {
      try {
        const ready = await pdfPromiseRef.current;
        if (ready) return ready;
      } catch {}
    }

    if (order) {
      const { blob } = await generateInvoicePdf(order, shopName);
      setCachedPdfBlob(blob);
      return blob;
    }

    if (htmlContent) {
      const { blob } = await htmlStringToPdfBlob(htmlContent, title);
      setCachedPdfBlob(blob);
      return blob;
    }

    if (targetElementId) {
      const el = document.getElementById(targetElementId);
      if (el) {
        const blob = await htmlElementToPdfBlob(el, title);
        setCachedPdfBlob(blob);
        return blob;
      }
    }

    throw new Error("لا يوجد محتوى متاح لإنشاء ملف PDF");
  };

  // 1. مشاركة كملف PDF / 2. مشاركة كصورة
  const handleShare = async (type: "pdf" | "image") => {
    try {
      soundFx.playClick();
      setIsProcessing(true);
      setStatusType("info");
      setStatusMessage(
        type === "pdf" ? "جاري تجهيز ملف PDF للمشاركة..." : "جاري تجهيز الصورة للمشاركة..."
      );

      const blob = type === "pdf" ? await getPdfBlob() : await getImageBlob();
      const filename = type === "pdf" ? `${baseFileName}.pdf` : `${baseFileName}.png`;
      const mimeType = type === "pdf" ? "application/pdf" : "image/png";

      const res = await shareFileOrDownload(blob, filename, mimeType, title, effectiveShareText);
      if (res.cancelled) {
        setStatusMessage(null);
        return;
      }

      soundFx.playSuccess();
      setStatusType("success");
      setStatusMessage(
        res.sharedViaNative
          ? type === "image"
            ? "✓ يمكنك اختيار التطبيق أو الضغط على «حفظ الصورة» في المعرض"
            : "✓ تم فتح قائمة المشاركة بملف PDF بنجاح"
          : type === "image"
            ? "✓ تم تحميل الصورة؛ افتحها من المعرض أو التنزيلات للمشاركة"
            : "✓ تم تحميل ملف PDF بنجاح"
      );
    } catch (err) {
      console.error("Share error:", err);
      setStatusType("error");
      setStatusMessage("تعذر تجهيز الملف؛ جرّب زر التحميل.");
    } finally {
      setIsProcessing(false);
    }
  };

  // 3. تحميل كـ PDF
  const handleDownloadPdf = async () => {
    try {
      soundFx.playSuccess();
      setIsProcessing(true);
      setStatusType("info");
      setStatusMessage("جاري تجهيز ملف PDF للتحميل...");
      const blob = await getPdfBlob();
      downloadBlob(blob, `${baseFileName}.pdf`);
      setStatusType("success");
      setStatusMessage("✓ تم تحميل ملف PDF بنجاح");
    } catch (err) {
      console.error("Download PDF error:", err);
      setStatusType("error");
      setStatusMessage("فشل تحميل ملف PDF");
    } finally {
      setIsProcessing(false);
    }
  };

  // 4. تحميل كصورة (على الهاتف يحاول فتح قائمة الحفظ للمعرض مباشرةً عند الدعم)
  const handleDownloadImage = async () => {
    try {
      soundFx.playSuccess();
      setIsProcessing(true);
      setStatusType("info");
      setStatusMessage("جاري تجهيز الصورة للحفظ...");
      const blob = await getImageBlob();

      const isMobile =
        typeof navigator !== "undefined" &&
        /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

      if (isMobile && typeof File !== "undefined" && typeof navigator.canShare === "function") {
        const imgFile = new File([blob], `${baseFileName}.png`, { type: "image/png" });
        if (navigator.canShare({ files: [imgFile] })) {
          const res = await shareFileOrDownload(
            blob,
            `${baseFileName}.png`,
            "image/png",
            title,
            effectiveShareText
          );
          if (res.cancelled) {
            setStatusMessage(null);
            return;
          }
          if (res.sharedViaNative) {
            setStatusType("success");
            setStatusMessage("✓ اضغط «حفظ الصورة / Save Image» لإضافتها إلى معرض الصور");
            return;
          }
        }
      }

      downloadBlob(blob, `${baseFileName}.png`);
      setStatusType("success");
      setStatusMessage("✓ تم تحميل الصورة بنجاح (يمكنك أيضاً الضغط مطولاً على المعاينة لحفظها بالمعرض)");
    } catch (err) {
      console.error("Download image error:", err);
      setStatusType("error");
      setStatusMessage("فشل حفظ الصورة — حاول مجدداً");
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <AnimatePresence>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget) {
            soundFx.playClick();
            onClose();
          }
        }}
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[95] flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-y-auto"
      >
        <motion.div
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 28 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#2c323f] rounded-t-3xl sm:rounded-3xl p-4 sm:p-6 w-full max-w-xl shadow-2xl text-right space-y-4 max-h-[92vh] flex flex-col"
          dir="rtl"
        >
          {/* Mobile Drag Handle */}
          <div className="sm:hidden flex justify-center -mt-1 mb-0.5 shrink-0">
            <div className="w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700" />
          </div>

          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#c5834e] to-[#a6632f] text-white flex items-center justify-center text-base shadow-md shadow-[#c5834e]/20 shrink-0">
                <i className="fa-solid fa-share-nodes"></i>
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {title}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {subtitle || "اختر مشاركة أو تحميل كملف PDF أو صورة"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => {
                soundFx.playClick();
                onClose();
              }}
              className="w-9 h-9 shrink-0 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500 hover:text-white text-slate-500 flex items-center justify-center cursor-pointer transition-colors"
              aria-label="إغلاق"
            >
              <i className="fa-solid fa-xmark text-sm"></i>
            </button>
          </div>

          {/* Status Message */}
          {statusMessage && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 shrink-0 ${
                statusType === "error"
                  ? "bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400"
                  : statusType === "info"
                    ? "bg-amber-500/10 border-amber-500/25 text-amber-700 dark:text-amber-300"
                    : "bg-emerald-500/10 border-emerald-500/25 text-emerald-700 dark:text-emerald-300"
              }`}
            >
              <i
                className={`fa-solid ${
                  statusType === "error"
                    ? "fa-triangle-exclamation text-rose-500"
                    : statusType === "info"
                      ? "fa-spinner fa-spin text-amber-500"
                      : "fa-circle-check text-emerald-500"
                }`}
              ></i>
              <span>{statusMessage}</span>
            </motion.div>
          )}

          {/* 4 Clean Actions ONLY */}
          <div className="grid grid-cols-2 gap-2.5 shrink-0">
            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => handleShare("pdf")}
              disabled={isProcessing}
              className="py-3.5 px-3 rounded-2xl bg-gradient-to-r from-[#c5834e] to-[#a6632f] text-white font-black text-xs sm:text-sm flex flex-col items-center justify-center gap-1.5 shadow-md shadow-[#c5834e]/25 cursor-pointer disabled:opacity-50"
            >
              <i className="fa-solid fa-file-pdf text-lg"></i>
              <span>مشاركة كملف PDF</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={() => handleShare("image")}
              disabled={isProcessing}
              className="py-3.5 px-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs sm:text-sm flex flex-col items-center justify-center gap-1.5 shadow-md shadow-emerald-600/25 cursor-pointer disabled:opacity-50"
            >
              <i className="fa-solid fa-image text-lg"></i>
              <span>مشاركة كصورة</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleDownloadPdf}
              disabled={isProcessing}
              className="py-3 px-3 rounded-2xl bg-slate-100 dark:bg-[#1e242c] hover:bg-slate-200 dark:hover:bg-[#252c36] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <i className="fa-solid fa-download text-rose-500"></i>
              <span>تحميل كـ PDF</span>
            </motion.button>

            <motion.button
              type="button"
              whileTap={{ scale: 0.97 }}
              onClick={handleDownloadImage}
              disabled={isProcessing}
              className="py-3 px-3 rounded-2xl bg-slate-100 dark:bg-[#1e242c] hover:bg-slate-200 dark:hover:bg-[#252c36] text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <i className="fa-solid fa-download text-emerald-500"></i>
              <span>تحميل كصورة</span>
            </motion.button>
          </div>

          {/* Scrollable Preview Area */}
          <div className="flex-1 overflow-y-auto pr-0.5">
            {isPreparingPreview && !previewDataUrl && (
              <div className="bg-slate-50 dark:bg-[#181c22] border border-slate-200 dark:border-[#2c323f] rounded-2xl p-6 flex items-center justify-center gap-2 text-xs font-bold text-slate-600 dark:text-slate-300">
                <i className="fa-solid fa-spinner fa-spin text-[#c5834e]"></i>
                <span>جاري تجهيز معاينة التقرير...</span>
              </div>
            )}

            {previewDataUrl && (
              <div className="bg-slate-50 dark:bg-[#181c22] border border-slate-200 dark:border-[#2c323f] rounded-2xl p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300 font-bold">
                  <span className="flex items-center gap-1">
                    <i className="fa-solid fa-eye text-[#c5834e]"></i>
                    <span>معاينة التقرير</span>
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
                    اضغط مطولاً على الصورة للحفظ بالمعرض
                  </span>
                </div>

                <div className="flex justify-center bg-white dark:bg-black/40 rounded-xl p-2 border border-slate-200 dark:border-slate-800 max-h-72 overflow-y-auto">
                  <img
                    src={previewDataUrl}
                    alt="معاينة التقرير"
                    className="w-full max-w-md rounded-lg shadow-sm object-contain select-all"
                    loading="eager"
                  />
                </div>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
