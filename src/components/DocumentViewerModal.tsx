import React, { useEffect, useState, useRef } from "react";
import { printService, PrintableDocument } from "../services/printHelper";
import { soundFx } from "../services/soundEffects";
import { motion, AnimatePresence } from "motion/react";
import { ShareModal } from "./ShareModal";

export const DocumentViewerModal: React.FC = () => {
  const [doc, setDoc] = useState<PrintableDocument | null>(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [shareModalTab, setShareModalTab] = useState<"image" | "pdf">("pdf");
  const [isMoreOpen, setIsMoreOpen] = useState(false);

  const documentContentRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return printService.subscribe((currentDoc) => {
      setDoc(currentDoc);
      if (!currentDoc) {
        setIsShareModalOpen(false);
        setIsMoreOpen(false);
        setIsPrinting(false);
      }
    });
  }, []);

  useEffect(() => {
    if (!doc) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (isShareModalOpen) {
          setIsShareModalOpen(false);
        } else if (isMoreOpen) {
          setIsMoreOpen(false);
        } else {
          printService.closeDocument();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [doc, isShareModalOpen, isMoreOpen]);

  if (!doc) return null;

  const handlePrint = () => {
    soundFx.playSuccess();
    setIsPrinting(true);
    setIsMoreOpen(false);
    printService.triggerNativePrint();
    setTimeout(() => setIsPrinting(false), 800);
  };

  const handleOpenNewTab = () => {
    soundFx.playClick();
    setIsMoreOpen(false);
    printService.openInNewTab();
  };

  const handleDownloadHtml = () => {
    soundFx.playClick();
    setIsMoreOpen(false);
    printService.downloadHtmlFile();
  };

  const handleClose = () => {
    soundFx.playClick();
    setIsShareModalOpen(false);
    setIsMoreOpen(false);
    printService.closeDocument();
  };

  const openShareTab = (tab: "image" | "pdf") => {
    soundFx.playClick();
    setIsMoreOpen(false);
    setShareModalTab(tab);
    setIsShareModalOpen(true);
  };

  return (
    <AnimatePresence>
      <div
        onClick={(e) => {
          if (e.target === e.currentTarget && !isShareModalOpen) {
            handleClose();
          }
        }}
        className="fixed inset-0 bg-slate-950/85 backdrop-blur-md z-[80] flex flex-col items-center justify-end sm:justify-center p-0 sm:p-4"
      >
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="bg-white dark:bg-[#121418] border border-slate-200 dark:border-[#2c323f] rounded-t-3xl sm:rounded-3xl w-full max-w-5xl h-[96vh] sm:h-[92vh] flex flex-col shadow-2xl overflow-hidden"
          dir="rtl"
        >
          {/* Clean Top Header — Title + Close only */}
          <div className="px-4 py-3 border-b border-slate-200 dark:border-[#2c323f] flex items-center justify-between gap-3 bg-slate-50 dark:bg-[#181c22] shrink-0">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#c5834e]/15 border border-[#c5834e]/30 text-[#c5834e] flex items-center justify-center shrink-0">
                <i className="fa-solid fa-file-pdf text-base"></i>
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-slate-900 dark:text-white truncate">
                  {doc.title}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  معاينة التقرير — جاهز للطباعة أو الحفظ والمشاركة
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClose}
              className="w-9 h-9 shrink-0 bg-slate-200/80 dark:bg-[#222731] hover:bg-rose-500 hover:text-white text-slate-600 dark:text-slate-300 rounded-xl flex items-center justify-center transition-colors cursor-pointer"
              title="إغلاق"
              aria-label="إغلاق"
            >
              <i className="fa-solid fa-xmark text-base"></i>
            </button>
          </div>

          {/* Document Preview Area */}
          <div
            onClick={() => isMoreOpen && setIsMoreOpen(false)}
            className="flex-1 overflow-auto bg-slate-100 dark:bg-[#0d1015] p-2.5 sm:p-6 flex justify-center items-start"
          >
            <div
              ref={documentContentRef}
              id="active-document-content"
              className="w-full max-w-4xl bg-white text-slate-900 rounded-2xl shadow-lg border border-slate-200 p-4 sm:p-8 overflow-x-auto"
            >
              <div
                className="printable-document"
                dangerouslySetInnerHTML={{ __html: doc.html }}
              />
            </div>
          </div>

          {/* Expandable More Options Sheet (Mobile-friendly) */}
          <AnimatePresence>
            {isMoreOpen && (
              <motion.div
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 10 }}
                className="border-t border-slate-200 dark:border-[#2c323f] bg-slate-50 dark:bg-[#1a1f28] px-3 py-3 grid grid-cols-1 sm:grid-cols-2 gap-2 shrink-0"
              >
                <button
                  type="button"
                  onClick={handleOpenNewTab}
                  className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#222731] hover:bg-slate-100 dark:hover:bg-[#2b323f] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <i className="fa-solid fa-up-right-from-square text-xs"></i>
                  <span>فتح في صفحة مستقلة</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadHtml}
                  className="w-full py-2.5 px-3 rounded-xl bg-white dark:bg-[#222731] hover:bg-slate-100 dark:hover:bg-[#2b323f] border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <i className="fa-solid fa-file-code text-xs"></i>
                  <span>تنزيل نسخة HTML</span>
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* Sticky Mobile-First Bottom Action Bar */}
          <div className="border-t border-slate-200 dark:border-[#2c323f] bg-white dark:bg-[#181c22] px-3 py-2.5 sm:px-5 sm:py-3 shrink-0">
            <div className="grid grid-cols-4 gap-2 max-w-2xl mx-auto">
              <button
                type="button"
                onClick={handlePrint}
                disabled={isPrinting}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2.5 px-2 rounded-2xl bg-gradient-to-r from-[#c5834e] to-[#a6632f] hover:from-[#b5733e] hover:to-[#96531f] text-white text-[11px] sm:text-xs font-black shadow-md shadow-[#c5834e]/25 cursor-pointer disabled:opacity-60 transition-all"
              >
                <i className={`fa-solid ${isPrinting ? "fa-spinner fa-spin" : "fa-print"} text-sm`}></i>
                <span>طباعة</span>
              </button>

              <button
                type="button"
                onClick={() => openShareTab("pdf")}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2.5 px-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-[11px] sm:text-xs font-black shadow-md shadow-rose-600/20 cursor-pointer transition-all"
              >
                <i className="fa-solid fa-file-pdf text-sm"></i>
                <span>ملف PDF</span>
              </button>

              <button
                type="button"
                onClick={() => openShareTab("image")}
                className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2.5 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] sm:text-xs font-black shadow-md shadow-emerald-600/20 cursor-pointer transition-all"
              >
                <i className="fa-solid fa-image text-sm"></i>
                <span>صورة</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  soundFx.playClick();
                  setIsMoreOpen((v) => !v);
                }}
                className={`flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 py-2.5 px-2 rounded-2xl text-[11px] sm:text-xs font-black cursor-pointer transition-all border ${
                  isMoreOpen
                    ? "bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 border-transparent"
                    : "bg-slate-100 dark:bg-[#222731] text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-200 dark:hover:bg-[#2b323f]"
                }`}
              >
                <i className={`fa-solid ${isMoreOpen ? "fa-chevron-down" : "fa-ellipsis"} text-sm`}></i>
                <span>المزيد</span>
              </button>
            </div>
          </div>
        </motion.div>
      </div>

      {/* Share Modal Dialog with Full PDF/Image capability */}
      <ShareModal
        isOpen={isShareModalOpen}
        onClose={() => setIsShareModalOpen(false)}
        title={`مشاركة: ${doc.title}`}
        htmlContent={doc.html}
        fileName={doc.title}
        initialTab={shareModalTab}
        subtitle="مشاركة وحفظ التقرير كملف PDF أو صورة عالية الوضوح"
      />
    </AnimatePresence>
  );
};
