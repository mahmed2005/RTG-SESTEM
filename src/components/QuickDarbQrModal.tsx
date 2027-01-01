import React, { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { DarbDeliveryRecord } from "../types";
import { cloudLinkDarbReference } from "../services/cloudService";
import { soundFx } from "../services/soundEffects";

interface QuickDarbQrModalProps {
  apiUrl: string;
  delivery: DarbDeliveryRecord | null;
  onClose: () => void;
  onLinked: (reference: string) => void;
  showToast: (msg: string, type?: "success" | "error" | "info") => void;
}

export const QuickDarbQrModal: React.FC<QuickDarbQrModalProps> = ({
  apiUrl,
  delivery,
  onClose,
  onLinked,
  showToast,
}) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const intervalRef = useRef<number | null>(null);

  const [codeInput, setCodeInput] = useState("");
  const [scanning, setScanning] = useState(false);
  const [isLinking, setIsLinking] = useState(false);
  const [linkedDone, setLinkedDone] = useState(false);
  const [statusText, setStatusText] = useState("");

  const stopCamera = () => {
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setScanning(false);
  };

  useEffect(() => {
    if (!delivery) {
      stopCamera();
      setCodeInput("");
      setLinkedDone(false);
      setStatusText("");
      return;
    }
    void startCamera();
    return () => stopCamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [delivery?.shipmentId]);

  const scanWithJsQr = (video: HTMLVideoElement): string | null => {
    const w = video.videoWidth;
    const h = video.videoHeight;
    if (!w || !h) return null;
    if (!canvasRef.current) canvasRef.current = document.createElement("canvas");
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

  const startCamera = async () => {
    const isSecure =
      window.isSecureContext ||
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";
    if (!navigator.mediaDevices?.getUserMedia) {
      setStatusText(
        isSecure
          ? "الكاميرا غير مدعومة في هذا المتصفح؛ اكتب رقم الملصق يدوياً."
          : "افتح الموقع عبر HTTPS لتشغيل الكاميرا المباشرة، أو اكتب رقم الملصق يدوياً."
      );
      return;
    }

    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (options?: { formats: string[] }) => {
          detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue: string }>>;
        };
      }
    ).BarcodeDetector;
    const detector = Detector
      ? new Detector({ formats: ["qr_code", "code_128", "ean_13", "ean_8", "code_39"] })
      : null;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
        audio: false,
      });
      try { localStorage.setItem("rtg_cam_permission_granted", "1"); } catch {}
      streamRef.current = stream;
      setScanning(true);
      setStatusText("وجّه الكاميرا نحو ملصق درب السبيل...");

      window.setTimeout(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = stream;
        try {
          await video.play();
        } catch {}

        const tick = async () => {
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
              stopCamera();
              setCodeInput(value);
              soundFx.playBeep();
              await submitLink(value);
            }
          } catch {}
        };
        intervalRef.current = window.setInterval(() => void tick(), 260);
      }, 60);
    } catch {
      setStatusText("لم يتم السماح بالكاميرا؛ فعّل الإذن أو اكتب رقم الملصق يدوياً.");
      stopCamera();
    }
  };

  const submitLink = async (rawCode?: string) => {
    if (!delivery) return;
    const code = (rawCode ?? codeInput).trim();
    if (!code) {
      setStatusText("يرجى مسح الكود أو كتابة رقم الملصق أولاً.");
      return;
    }
    setIsLinking(true);
    setStatusText("جاري ربط الملصق بالشحنة...");
    try {
      const res = await cloudLinkDarbReference(apiUrl, delivery.shipmentId, code);
      if (res?.success) {
        soundFx.playCashRegister();
        setLinkedDone(true);
        setStatusText("✓ تم ربط الكود 100% بنجاح!");
        showToast(`✓ تم ربط الكود ${code} بالشحنة 100%`, "success");
        window.setTimeout(() => {
          onLinked(code);
        }, 900);
      } else {
        soundFx.playReturn();
        setStatusText(res?.message || "تعذر ربط الملصق؛ تأكد من الكود وحاول مجدداً.");
      }
    } catch {
      setStatusText("حدث خطأ أثناء الاتصال بالخادم.");
    } finally {
      setIsLinking(false);
    }
  };

  if (!delivery) return null;

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/85 backdrop-blur-md p-3 sm:p-4" dir="rtl">
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-slate-700/80 bg-white dark:bg-[#121620] shadow-2xl">
        {/* Top-left Close button (consistent across app) */}
        <button
          type="button"
          onClick={() => {
            stopCamera();
            onClose();
          }}
          className="absolute top-3 left-3 z-20 flex h-9 w-9 items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:bg-rose-500 hover:text-white transition-colors cursor-pointer"
          aria-label="إغلاق"
        >
          <i className="fa-solid fa-xmark text-base"></i>
        </button>

        <div className="p-5 sm:p-6 space-y-4">
          <div className="text-right pl-10">
            <h3 className="text-base font-black text-slate-900 dark:text-white">
              {linkedDone ? "تم ربط الملصق بنجاح 100%" : "مسح وربط ملصق التوصيل"}
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              {delivery.recipientName} — رقم الشحنة: <span className="font-mono font-bold text-[#c5834e]">{delivery.reference || delivery.shipmentId}</span>
            </p>
          </div>

          {linkedDone ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 py-10 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500 text-white shadow-lg shadow-emerald-500/40">
                <i className="fa-solid fa-check text-3xl"></i>
              </div>
              <p className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                ✓ تم ربط الكود 100% — جاري تحويلك...
              </p>
              <span className="rounded-full bg-white dark:bg-slate-900 px-3 py-1 font-mono text-xs font-bold text-slate-800 dark:text-slate-100 border border-emerald-200 dark:border-emerald-700">
                {codeInput}
              </span>
            </div>
          ) : (
            <>
              {/* Large, clear camera viewport */}
              <div className="relative aspect-[4/3] w-full overflow-hidden rounded-2xl border-2 border-[#c5834e]/70 bg-slate-950 shadow-inner">
                {scanning ? (
                  <>
                    <video ref={videoRef} className="h-full w-full object-cover" muted playsInline autoPlay />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-44 w-44 rounded-2xl border-2 border-emerald-400/90 shadow-[0_0_0_9999px_rgba(0,0,0,0.38)]" />
                    </div>
                  </>
                ) : (
                  <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-slate-400">
                    <i className="fa-solid fa-qrcode text-4xl text-[#c5834e]/70"></i>
                    <p className="text-xs font-bold">
                      {statusText || "اضغط لتشغيل الكاميرا أو اكتب رقم الملصق بالأسفل"}
                    </p>
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="mt-1 rounded-xl bg-[#c5834e] px-4 py-2 text-xs font-black text-white cursor-pointer hover:bg-[#b2713d]"
                    >
                      تشغيل الكاميرا
                    </button>
                  </div>
                )}
              </div>

              {statusText && (
                <p className="text-center text-xs font-bold text-amber-600 dark:text-amber-400">
                  {statusText}
                </p>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value)}
                  placeholder="أو اكتب رقم الملصق هنا..."
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none focus:border-[#c5834e]"
                />
                <button
                  type="button"
                  disabled={isLinking}
                  onClick={() => void submitLink()}
                  className="shrink-0 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2.5 text-xs font-black text-white cursor-pointer disabled:opacity-60"
                >
                  {isLinking ? "جاري الربط..." : "ربط الملصق"}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                }}
                className="w-full text-center text-xs font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                تخطي الربط الآن
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
