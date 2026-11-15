import { Order } from "../types";
import html2canvas from "html2canvas";
import jsPDF from "jspdf";

/**
 * Clean plain text from any HTML tags
 */
export function stripHtml(html: string): string {
  if (!html) return "";
  const tmp = document.createElement("DIV");
  tmp.innerHTML = html;
  return tmp.textContent || tmp.innerText || "";
}

/**
 * Standardize Arabic digits (٠-٩) and Eastern digits to standard ASCII (0-9)
 * and strip all invisible Unicode directional and zero-width marks (\u200e, \u200f, \u061c, \ufeff, etc.)
 */
export function toStandardDigits(str: string): string {
  if (!str) return "";
  return String(str)
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[\u200E\u200F\u061C\uFEFF\u200B-\u200D]/g, "")
    .trim();
}

/**
 * Normalizes any date string from Google Sheets or browser locales
 */
export function normalizeDateStr(raw: string): string {
  return toStandardDigits(raw);
}

/**
 * Copy Image Blob directly to clipboard (supported on iOS Safari 13.4+, Android Chrome, Desktop)
 */
export async function copyImageBlobToClipboard(blob: Blob): Promise<boolean> {
  try {
    if (
      typeof window !== "undefined" &&
      navigator.clipboard &&
      typeof ClipboardItem !== "undefined"
    ) {
      const item = new ClipboardItem({ "image/png": blob });
      await navigator.clipboard.write([item]);
      return true;
    }
  } catch (err) {
    console.warn("ClipboardItem write failed:", err);
  }
  return false;
}

/**
 * Download any Blob as a file safely across desktop & mobile browsers
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    if (a.parentNode) {
      a.parentNode.removeChild(a);
    }
    URL.revokeObjectURL(url);
  }, 4000);
}

/**
 * Ultra-fast pure HTML5 Canvas Invoice Generator (Runs in <5ms)
 * 100% reliable across all mobile operating systems (iOS / Android) and desktop.
 * Keeps user activation tokens active for immediate navigator.share invocation!
 */
export function drawInvoiceToCanvas(order: Order, shopName?: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Could not get 2D canvas context");

  const width = 720;
  const items =
    order.cartItems && order.cartItems.length > 0
      ? order.cartItems
      : (order.desc || "").split(" ، ").map((part, i) => {
          const match = part.match(/(\d+)\s*[xX×]\s*(?:\[([^\]]+)\])?\s*(.*)/);
          if (match) {
            return {
              code: match[2] || `ITEM-${i + 1}`,
              name: match[3] || part,
              price: order.total / (parseInt(match[1]) || 1),
              qty: parseInt(match[1]) || 1,
              cost: 0,
            };
          }
          return {
            code: `ITEM-${i + 1}`,
            name: part,
            price: order.total,
            qty: 1,
            cost: 0,
          };
        });

  const baseHeight = 540;
  const itemRowHeight = 44;
  const totalHeight = baseHeight + Math.max(1, items.length) * itemRowHeight;

  canvas.width = width;
  canvas.height = totalHeight;

  // 1. Background
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, totalHeight);

  // 2. Outer Card Border
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 2;
  ctx.strokeRect(8, 8, width - 16, totalHeight - 16);

  // 3. RTG Bronze Header Accent
  const grad = ctx.createLinearGradient(8, 8, width - 8, 8);
  grad.addColorStop(0, "#c5834e");
  grad.addColorStop(1, "#a6632f");
  ctx.fillStyle = grad;
  ctx.fillRect(8, 8, width - 16, 12);

  // 4. Shop Name & Subtitle
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 28px 'Cairo', 'Segoe UI', Tahoma, sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(shopName || "RTG-SYSTEM", width - 35, 62);

  ctx.fillStyle = "#c5834e";
  ctx.font = "bold 15px 'Cairo', 'Segoe UI', Tahoma, sans-serif";
  ctx.fillText("فاتورة مبيعات رسمية معتمدة", width - 35, 90);

  // 5. Invoice Badge (Left side)
  ctx.fillStyle = "#fef3c7";
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(35, 40, 180, 40, 8);
  } else {
    ctx.rect(35, 40, 180, 40);
  }
  ctx.fill();

  ctx.fillStyle = "#92400e";
  ctx.font = "bold 18px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`#${order.id}`, 125, 66);

  ctx.fillStyle = "#64748b";
  ctx.font = "12px 'Cairo', sans-serif";
  ctx.fillText(order.date || "", 125, 100);

  // 6. Gold Separator Line
  ctx.strokeStyle = "#c5834e";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(35, 120);
  ctx.lineTo(width - 35, 120);
  ctx.stroke();

  // 7. Customer & Cashier Info Card
  ctx.fillStyle = "#f8fafc";
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(35, 135, width - 70, 95, 10);
  } else {
    ctx.rect(35, 135, width - 70, 95);
  }
  ctx.fill();
  ctx.strokeStyle = "#e2e8f0";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = "#1e293b";
  ctx.font = "13px 'Cairo', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText(`العميل: ${order.cName || "زبون نقدي"}`, width - 55, 165);
  ctx.fillText(`طريقة الدفع: ${order.method || "كاش"}`, width - 55, 202);

  ctx.textAlign = "left";
  ctx.fillText(`الهاتف: ${order.cPhone || "-"}`, 55, 165);
  ctx.fillText(`البائع / الكاشير: ${order.cashierName || "محمد (المالك)"}`, 55, 202);

  // 8. Items Table Header
  const tableTop = 250;
  ctx.fillStyle = "#1e293b";
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(35, tableTop, width - 70, 36, 6);
  } else {
    ctx.rect(35, tableTop, width - 70, 36);
  }
  ctx.fill();

  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 13px 'Cairo', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("المنتج / السلعة", width - 55, tableTop + 23);
  ctx.textAlign = "center";
  ctx.fillText("الكمية", 320, tableTop + 23);
  ctx.fillText("السعر", 200, tableTop + 23);
  ctx.textAlign = "left";
  ctx.fillText("الإجمالي", 55, tableTop + 23);

  // 9. Items Rows
  let curY = tableTop + 36;
  items.forEach((item, idx) => {
    ctx.fillStyle = idx % 2 === 0 ? "#ffffff" : "#f8fafc";
    ctx.fillRect(35, curY, width - 70, itemRowHeight);

    ctx.strokeStyle = "#e2e8f0";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(35, curY + itemRowHeight);
    ctx.lineTo(width - 35, curY + itemRowHeight);
    ctx.stroke();

    ctx.fillStyle = "#0f172a";
    ctx.font = "bold 13px 'Cairo', sans-serif";
    ctx.textAlign = "right";
    const displayName = `${idx + 1}. ${item.name}`.slice(0, 34);
    ctx.fillText(displayName, width - 55, curY + 27);

    ctx.font = "bold 13px monospace";
    ctx.textAlign = "center";
    ctx.fillText(String(item.qty), 320, curY + 27);
    ctx.fillText(`${Number(item.price).toFixed(2)}`, 200, curY + 27);

    ctx.textAlign = "left";
    ctx.fillStyle = "#c5834e";
    ctx.fillText(`${(item.qty * item.price).toFixed(2)} د.ل`, 55, curY + 27);

    curY += itemRowHeight;
  });

  // 10. Summary Totals Card
  curY += 15;
  ctx.fillStyle = "#fafaf9";
  ctx.beginPath();
  if (ctx.roundRect) {
    ctx.roundRect(35, curY, width - 70, 115, 10);
  } else {
    ctx.rect(35, curY, width - 70, 115);
  }
  ctx.fill();
  ctx.strokeStyle = "#e7e5e4";
  ctx.lineWidth = 1;
  ctx.stroke();

  const subtotal = order.total - (order.delivery || 0) + (order.discount || 0);
  ctx.font = "13px 'Cairo', sans-serif";
  ctx.fillStyle = "#57534e";
  ctx.textAlign = "right";
  ctx.fillText("المجموع الفرعي:", width - 55, curY + 28);
  ctx.textAlign = "left";
  ctx.font = "bold 13px monospace";
  ctx.fillText(`${subtotal.toFixed(2)} د.ل`, 55, curY + 28);

  if (Number(order.discount || 0) > 0) {
    ctx.fillStyle = "#dc2626";
    ctx.textAlign = "right";
    ctx.font = "13px 'Cairo', sans-serif";
    ctx.fillText("قيمة الخصم:", width - 55, curY + 52);
    ctx.textAlign = "left";
    ctx.font = "bold 13px monospace";
    ctx.fillText(`-${Number(order.discount).toFixed(2)} د.ل`, 55, curY + 52);
  }

  // Divider
  ctx.strokeStyle = "#d6d3d1";
  ctx.beginPath();
  ctx.moveTo(45, curY + 68);
  ctx.lineTo(width - 45, curY + 68);
  ctx.stroke();

  // Grand Total Highlight
  ctx.fillStyle = "#0f172a";
  ctx.font = "bold 17px 'Cairo', sans-serif";
  ctx.textAlign = "right";
  ctx.fillText("المبلغ الإجمالي المستحق:", width - 55, curY + 98);

  ctx.fillStyle = "#c5834e";
  ctx.font = "900 22px monospace";
  ctx.textAlign = "left";
  ctx.fillText(`${order.total.toFixed(2)} د.ل`, 55, curY + 98);

  // 11. Barcode Graphic
  curY += 135;
  ctx.fillStyle = "#0f172a";
  let barX = (width - 240) / 2;
  const chars = (order.id || "INV-00000").split("");
  chars.forEach((c) => {
    const val = c.charCodeAt(0);
    const w1 = (val % 3) + 1.5;
    ctx.fillRect(barX, curY, w1, 26);
    barX += w1 + 3;
    const w2 = ((val >> 1) % 3) + 1.5;
    ctx.fillRect(barX, curY, w2, 26);
    barX += w2 + 2.5;
  });

  ctx.font = "bold 11px monospace";
  ctx.textAlign = "center";
  ctx.fillText(`* ${order.id} *`, width / 2, curY + 44);

  // 12. Footer note
  ctx.fillStyle = "#94a3b8";
  ctx.font = "11px 'Cairo', sans-serif";
  ctx.fillText("منظومة RTG-SYSTEM لإدارة المبيعات والمخازن • شكراً لتعاملكم معنا", width / 2, curY + 64);

  return canvas;
}

/**
 * Generate invoice Image Blob and Data URL synchronously and fast
 */
export async function generateInvoiceImage(
  order: Order,
  shopName?: string
): Promise<{ blob: Blob; dataUrl: string }> {
  const canvas = drawInvoiceToCanvas(order, shopName);
  const dataUrl = canvas.toDataURL("image/png");

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve({ blob, dataUrl });
        else reject(new Error("Failed to export invoice canvas"));
      },
      "image/png",
      1.0
    );
  });
}

/**
 * Generate invoice PDF Blob and Data URL fast
 */
export async function generateInvoicePdf(
  order: Order,
  shopName?: string
): Promise<{ blob: Blob; dataUrl: string }> {
  const canvas = drawInvoiceToCanvas(order, shopName);
  const imgData = canvas.toDataURL("image/png");

  const pdf = new jsPDF("portrait", "mm", "a4");
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();

  const ratio = canvas.height / canvas.width;
  let imgWidth = pdfWidth - 20;
  let imgHeight = imgWidth * ratio;

  if (imgHeight > pdfHeight - 20) {
    imgHeight = pdfHeight - 20;
    imgWidth = imgHeight / ratio;
  }

  const x = (pdfWidth - imgWidth) / 2;
  const y = 10;

  pdf.addImage(imgData, "PNG", x, y, imgWidth, imgHeight);
  pdf.setProperties({ title: `فاتورة #${order.id} - ${shopName || "RTG"}` });

  const blob = pdf.output("blob");
  const dataUrl = pdf.output("dataurlstring");

  return { blob, dataUrl };
}

let cachedColorCtx: CanvasRenderingContext2D | null = null;

/**
 * Resolves modern CSS color functions (oklch, oklab, lab, lch, color-mix)
 * into browser-computed #rrggbb / rgba(...) supported by html2canvas.
 */
function resolveModernCssColor(colorExpr: string): string {
  try {
    if (!cachedColorCtx && typeof document !== "undefined") {
      const c = document.createElement("canvas");
      c.width = 1;
      c.height = 1;
      cachedColorCtx = c.getContext("2d");
    }
    if (!cachedColorCtx) return "#64748b";
    cachedColorCtx.fillStyle = "#64748b";
    cachedColorCtx.fillStyle = colorExpr;
    const resolved = cachedColorCtx.fillStyle;
    if (
      typeof resolved === "string" &&
      (resolved.startsWith("#") || resolved.startsWith("rgb"))
    ) {
      return resolved;
    }
  } catch {
    // Fallback below
  }
  return "#64748b";
}

const UNSUPPORTED_COLOR_FN_RE = /(?:oklch|oklab|color-mix|lch|lab|color)\s*\(/gi;

/**
 * Replaces oklch/oklab/color-mix/... expressions (including nested parens) with safe RGB/Hex values.
 */
function sanitizeCssTextForHtml2Canvas(cssText: string): string {
  if (!cssText || !UNSUPPORTED_COLOR_FN_RE.test(cssText)) return cssText;
  UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;

  let out = "";
  let i = 0;
  while (i < cssText.length) {
    UNSUPPORTED_COLOR_FN_RE.lastIndex = i;
    const match = UNSUPPORTED_COLOR_FN_RE.exec(cssText);
    if (!match) {
      out += cssText.slice(i);
      break;
    }

    const start = match.index;
    out += cssText.slice(i, start);

    // Walk balanced parentheses starting at the opening '('
    const openParenIdx = cssText.indexOf("(", start);
    let depth = 0;
    let end = openParenIdx;
    while (end < cssText.length) {
      const ch = cssText[end];
      if (ch === "(") depth++;
      else if (ch === ")") {
        depth--;
        if (depth === 0) {
          end++;
          break;
        }
      }
      end++;
    }

    const expr = cssText.slice(start, end);
    out += resolveModernCssColor(expr);
    i = end;
  }

  return out;
}

/**
 * Sanitizes Tailwind v4 oklch/oklab CSS inside html2canvas's cloned document.
 */
function sanitizeClonedDocumentForHtml2Canvas(clonedDoc: Document): void {
  try {
    const styles = Array.from(clonedDoc.querySelectorAll("style"));
    for (const styleEl of styles) {
      if (styleEl.textContent && UNSUPPORTED_COLOR_FN_RE.test(styleEl.textContent)) {
        UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;
        styleEl.textContent = sanitizeCssTextForHtml2Canvas(styleEl.textContent);
      }
      UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;
    }

    // Production builds link external CSS bundles; inline & sanitize if readable
    const links = Array.from(
      clonedDoc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    );
    for (const link of links) {
      try {
        const sheet = link.sheet;
        if (!sheet || !sheet.cssRules) continue;
        let combinedCss = "";
        let hasModernColor = false;
        for (let r = 0; r < sheet.cssRules.length; r++) {
          const ruleText = sheet.cssRules[r].cssText;
          if (!hasModernColor && UNSUPPORTED_COLOR_FN_RE.test(ruleText)) {
            hasModernColor = true;
          }
          UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;
          combinedCss += ruleText + "\n";
        }
        if (hasModernColor) {
          const replacementStyle = clonedDoc.createElement("style");
          replacementStyle.textContent = sanitizeCssTextForHtml2Canvas(combinedCss);
          link.parentNode?.insertBefore(replacementStyle, link);
          link.disabled = true;
          link.parentNode?.removeChild(link);
        }
      } catch {
        // Ignore cross-origin sheets such as Google Fonts
      }
    }

    const inlineStyled = Array.from(clonedDoc.querySelectorAll<HTMLElement>("[style]"));
    for (const el of inlineStyled) {
      const styleAttr = el.getAttribute("style");
      if (styleAttr && UNSUPPORTED_COLOR_FN_RE.test(styleAttr)) {
        UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;
        el.setAttribute("style", sanitizeCssTextForHtml2Canvas(styleAttr));
      }
      UNSUPPORTED_COLOR_FN_RE.lastIndex = 0;
    }
  } catch (err) {
    console.warn("CSS sanitization warning:", err);
  }
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob && blob.size > 0) {
          resolve(blob);
          return;
        }
        try {
          const dataUrl = canvas.toDataURL("image/png");
          const parts = dataUrl.split(",");
          if (parts.length === 2) {
            const binStr = atob(parts[1]);
            const bytes = new Uint8Array(binStr.length);
            for (let i = 0; i < binStr.length; i++) {
              bytes[i] = binStr.charCodeAt(i);
            }
            const fallbackBlob = new Blob([bytes], { type: "image/png" });
            if (fallbackBlob.size > 0) {
              resolve(fallbackBlob);
              return;
            }
          }
        } catch {
          // Handled below
        }
        reject(new Error("تعذر تحويل التقرير إلى صورة PNG صالحة"));
      },
      "image/png",
      1.0
    );
  });
}

function computeSinglePageA4Layout(
  canvasWidth: number,
  canvasHeight: number,
  isLandscapeHint: boolean
): {
  orientation: "landscape" | "portrait";
  pdf: jsPDF;
  x: number;
  y: number;
  imgWidth: number;
  imgHeight: number;
} {
  const usableWPortrait = 200; // 210mm - 10mm margin
  const usableHPortrait = 287; // 297mm - 10mm margin
  const usableWLandscape = 287;
  const usableHLandscape = 200;

  const scalePortrait = Math.min(usableWPortrait / canvasWidth, usableHPortrait / canvasHeight);
  const scaleLandscape = Math.min(usableWLandscape / canvasWidth, usableHLandscape / canvasHeight);

  const orientation: "landscape" | "portrait" = isLandscapeHint
    ? scaleLandscape >= scalePortrait * 0.92
      ? "landscape"
      : "portrait"
    : scaleLandscape > scalePortrait
      ? "landscape"
      : "portrait";

  const pdf = new jsPDF(orientation, "mm", "a4");
  const pdfWidth = pdf.internal.pageSize.getWidth();
  const pdfHeight = pdf.internal.pageSize.getHeight();
  const margin = 5;
  const maxWidth = pdfWidth - margin * 2;
  const maxHeight = pdfHeight - margin * 2;

  const ratio = canvasHeight / canvasWidth;
  let imgWidth = maxWidth;
  let imgHeight = imgWidth * ratio;

  if (imgHeight > maxHeight) {
    imgHeight = maxHeight;
    imgWidth = imgHeight / ratio;
  }

  const x = (pdfWidth - imgWidth) / 2;
  const y = Math.max(margin, Math.min(10, (pdfHeight - imgHeight) / 2));

  return { orientation, pdf, x, y, imgWidth, imgHeight };
}

function computeSafeCanvasScale(width: number, height: number): number {
  const maxSafePixels = 14_000_000; // Safe ceiling below mobile WebKit ~16.7MP limit
  const basePixels = Math.max(1, width * height);
  if (basePixels * 4 <= maxSafePixels) return 2;
  return Math.max(1, Math.min(2, Math.sqrt(maxSafePixels / basePixels)));
}

/**
 * Convert a visible DOM element to Image Blob (PNG)
 */
export async function htmlElementToImageBlob(element: HTMLElement): Promise<Blob> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
  }

  const width = Math.max(element.scrollWidth, element.clientWidth, 320);
  const height = Math.max(element.scrollHeight, element.clientHeight, 200);
  const scale = computeSafeCanvasScale(width, height);

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    allowTaint: false,
    backgroundColor: "#ffffff",
    logging: false,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    onclone: sanitizeClonedDocumentForHtml2Canvas,
  });

  return canvasToPngBlob(canvas);
}

/**
 * Convert a visible DOM element into single-page A4 PDF Blob
 */
export async function htmlElementToPdfBlob(
  element: HTMLElement,
  title = "document"
): Promise<Blob> {
  if (typeof document !== "undefined" && document.fonts?.ready) {
    await Promise.race([
      document.fonts.ready,
      new Promise((resolve) => setTimeout(resolve, 1000)),
    ]);
  }

  const width = Math.max(element.scrollWidth, element.clientWidth, 320);
  const height = Math.max(element.scrollHeight, element.clientHeight, 200);
  const scale = computeSafeCanvasScale(width, height);

  const canvas = await html2canvas(element, {
    scale,
    useCORS: true,
    allowTaint: false,
    backgroundColor: "#ffffff",
    logging: false,
    width,
    height,
    windowWidth: width,
    windowHeight: height,
    scrollX: 0,
    scrollY: 0,
    onclone: sanitizeClonedDocumentForHtml2Canvas,
  });

  const imgData = canvas.toDataURL("image/png");
  const { pdf, x, y, imgWidth, imgHeight } = computeSinglePageA4Layout(
    canvas.width,
    canvas.height,
    canvas.width > canvas.height * 1.15
  );

  pdf.addImage(imgData, "PNG", x, y, imgWidth, imgHeight, undefined, "FAST");
  pdf.setProperties({ title });

  return pdf.output("blob");
}

function prepareIsolatedHtmlDocument(htmlContent: string): {
  fullHtml: string;
  isLandscapeHint: boolean;
} {
  const trimmed = (htmlContent || "").trim();
  const isLandscapeHint = /@page\s*\{[^}]*landscape/i.test(trimmed);
  const isFullDoc = /<\s*html[\s>]/i.test(trimmed) || /<\s*!doctype/i.test(trimmed);

  const baseResetStyle = `
    <style data-rtg-capture-reset="true">
      html, body {
        background: #ffffff !important;
        color: #0f172a !important;
        margin: 0;
        direction: rtl;
        -webkit-font-smoothing: antialiased;
      }
      table {
        border-collapse: collapse;
      }
    </style>
  `;

  if (isFullDoc) {
    if (/<\/head>/i.test(trimmed)) {
      return {
        fullHtml: trimmed.replace(/<\/head>/i, `${baseResetStyle}</head>`),
        isLandscapeHint,
      };
    }
    return { fullHtml: `${baseResetStyle}${trimmed}`, isLandscapeHint };
  }

  const fullHtml = `<!DOCTYPE html>
    <html dir="rtl" lang="ar">
    <head>
      <meta charset="UTF-8">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@500;700;900&family=Tajawal:wght@400;600;700;800&display=swap">
      ${baseResetStyle}
      <style>
        * { box-sizing: border-box; font-family: 'Cairo', 'Tajawal', sans-serif; }
        body { padding: 20px; font-size: 12px; line-height: 1.5; }
      </style>
    </head>
    <body>${trimmed}</body>
    </html>`;

  return { fullHtml, isLandscapeHint };
}

/**
 * Renders full HTML cleanly inside an isolated hidden iframe without Tailwind CSS v4 (oklch/oklab)
 * or host dark-mode contamination, then captures it with html2canvas at full width.
 */
async function renderHtmlStringToCanvas(
  htmlContent: string,
  preferredWidth?: number
): Promise<{ canvas: HTMLCanvasElement; isLandscapeHint: boolean }> {
  if (!htmlContent || !htmlContent.trim()) {
    throw new Error("لا يوجد محتوى HTML لتحويله");
  }

  const { fullHtml, isLandscapeHint } = prepareIsolatedHtmlDocument(htmlContent);
  const initialWidth = preferredWidth ?? (isLandscapeHint ? 1123 : 794);

  const iframe = document.createElement("iframe");
  iframe.setAttribute("aria-hidden", "true");
  iframe.style.position = "fixed";
  iframe.style.left = "-12000px";
  iframe.style.top = "0";
  iframe.style.width = `${initialWidth}px`;
  iframe.style.height = "900px";
  iframe.style.border = "0";
  iframe.style.background = "#ffffff";
  iframe.style.pointerEvents = "none";
  iframe.style.zIndex = "-9999";
  document.body.appendChild(iframe);

  try {
    const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
    if (!iframeDoc) {
      throw new Error("تعذر إنشاء إطار العرض المعزول للتقرير");
    }

    iframeDoc.open();

    const loadPromise = new Promise<void>((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        resolve();
      };
      iframe.addEventListener("load", finish, { once: true });
      iframe.contentWindow?.addEventListener("load", finish, { once: true });
    });

    iframeDoc.write(fullHtml);
    iframeDoc.close();

    // Wait for stylesheet/font load with a safe cap so offline environments never hang
    if (iframeDoc.readyState !== "complete") {
      await Promise.race([loadPromise, new Promise((resolve) => setTimeout(resolve, 1500))]);
    }

    if (iframeDoc.fonts?.ready) {
      await Promise.race([
        iframeDoc.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1000)),
      ]);
    }

    const waitFrames = (count = 2) =>
      new Promise<void>((resolve) => {
        let left = count;
        const tick = () => {
          left--;
          if (left <= 0) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });

    await waitFrames(2);

    // Measure natural width so wide multi-column tables never clip horizontally
    const docEl = iframeDoc.documentElement;
    const bodyEl = iframeDoc.body;
    const measuredScrollWidth = Math.max(
      docEl?.scrollWidth || 0,
      bodyEl?.scrollWidth || 0,
      initialWidth
    );

    if (measuredScrollWidth > initialWidth) {
      const expandedWidth = Math.min(2400, measuredScrollWidth + 24);
      iframe.style.width = `${expandedWidth}px`;
      await waitFrames(2);
    }

    const renderWidth = Math.max(
      docEl?.scrollWidth || 0,
      bodyEl?.scrollWidth || 0,
      parseInt(iframe.style.width, 10) || initialWidth
    );
    const renderHeight = Math.max(
      docEl?.scrollHeight || 0,
      bodyEl?.scrollHeight || 0,
      200
    );

    iframe.style.width = `${renderWidth}px`;
    iframe.style.height = `${renderHeight + 24}px`;
    await waitFrames(1);

    const scale = computeSafeCanvasScale(renderWidth, renderHeight);
    const targetNode = bodyEl || docEl;
    if (!targetNode) {
      throw new Error("محتوى التقرير غير مكتمل للالتقاط");
    }

    const canvas = await html2canvas(targetNode, {
      scale,
      useCORS: true,
      allowTaint: false,
      backgroundColor: "#ffffff",
      logging: false,
      width: renderWidth,
      height: renderHeight,
      windowWidth: renderWidth,
      windowHeight: renderHeight,
      scrollX: 0,
      scrollY: 0,
      onclone: sanitizeClonedDocumentForHtml2Canvas,
    });

    if (!canvas || canvas.width === 0 || canvas.height === 0) {
      throw new Error("نتج إطار فارغ عند تصوير التقرير");
    }

    return { canvas, isLandscapeHint };
  } finally {
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  }
}

/**
 * Convert an HTML string to Image Blob (PNG) in an isolated iframe
 */
export async function htmlStringToImageBlob(
  htmlContent: string,
  width?: number
): Promise<{ blob: Blob; dataUrl: string }> {
  const { canvas } = await renderHtmlStringToCanvas(htmlContent, width);
  const dataUrl = canvas.toDataURL("image/png");
  const blob = await canvasToPngBlob(canvas);
  return { blob, dataUrl };
}

/**
 * Convert an HTML string to single-page A4 PDF Blob in an isolated iframe
 */
export async function htmlStringToPdfBlob(
  htmlContent: string,
  title = "تقرير"
): Promise<{ blob: Blob; dataUrl: string }> {
  const { canvas, isLandscapeHint } = await renderHtmlStringToCanvas(htmlContent);
  const imgData = canvas.toDataURL("image/png");

  const { pdf, x, y, imgWidth, imgHeight } = computeSinglePageA4Layout(
    canvas.width,
    canvas.height,
    isLandscapeHint
  );

  pdf.addImage(imgData, "PNG", x, y, imgWidth, imgHeight, undefined, "FAST");
  pdf.setProperties({ title });

  const pdfBlob = pdf.output("blob");
  const pdfDataUrl = pdf.output("dataurlstring");

  return { blob: pdfBlob, dataUrl: pdfDataUrl };
}

/**
 * Share a File (Image or PDF) via Native Web Share API, falling back to automatic download
 */
export async function shareFileOrDownload(
  fileBlob: Blob,
  fileName: string,
  mimeType: string,
  title: string,
  text?: string
): Promise<{ sharedViaNative: boolean; downloaded: boolean; cancelled?: boolean; error?: string }> {
  try {
    if (
      typeof navigator !== "undefined" &&
      typeof File !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      const file = new File([fileBlob], fileName, { type: mimeType });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          files: [file],
          title,
          text: text || title,
        });
        return { sharedViaNative: true, downloaded: false };
      }
    }
  } catch (err: unknown) {
    if ((err as Error)?.name === "AbortError") {
      return { sharedViaNative: false, downloaded: false, cancelled: true };
    }
    console.warn("Native file share fallback:", err);
    downloadBlob(fileBlob, fileName);
    return {
      sharedViaNative: false,
      downloaded: true,
      error: (err as Error)?.message,
    };
  }

  downloadBlob(fileBlob, fileName);
  return { sharedViaNative: false, downloaded: true };
}

/**
 * Generate beautifully formatted Arabic text for an Order to share via WhatsApp, Telegram, or SMS
 */
export function generateOrderShareText(order: Order, shopName?: string): string {
  const store = shopName || "RTG-SYSTEM";
  const isRet =
    order.status === "مرتجع" ||
    order.status === "راجع" ||
    (order.status || "").includes("رجع");

  const lines: string[] = [
    `🧾 *فاتورة مبيعات معتمدة*`,
    `🏪 *المتجر:* ${store}`,
    `🔢 *رقم الفاتورة:* #${order.id}`,
    `📅 *التاريخ:* ${order.date}`,
    `👤 *العميل:* ${order.cName || "زبون نقدي"}`,
  ];

  if (order.cPhone && order.cPhone !== "غير محدد") {
    lines.push(`📞 *الهاتف:* ${order.cPhone}`);
  }
  if (order.cArea && order.cArea !== "المتجر / استلام") {
    lines.push(`📍 *المنطقة:* ${order.cArea}`);
  }

  lines.push(`💳 *طريقة الدفع:* ${order.method || "كاش"}`);

  const seller = order.cashierName || "محمد (المالك)";
  lines.push(`👨‍💼 *البائع / الكاشير:* ${seller}`);

  lines.push(`📊 *الحالة:* ${isRet ? "⚠️ مرتجع / ملغية" : order.status || "تم التوصيل"}`);
  lines.push(`--------------------------------`);
  lines.push(`🛒 *المنتجات والتفاصيل:*`);

  if (order.cartItems && order.cartItems.length > 0) {
    order.cartItems.forEach((item, idx) => {
      lines.push(
        `${idx + 1}. ${item.name} (${item.qty} × ${item.price.toFixed(2)} د.ل) = ${(item.qty * item.price).toFixed(2)} د.ل`
      );
    });
  } else if (order.desc) {
    lines.push(order.desc);
  }

  lines.push(`--------------------------------`);
  if (Number(order.delivery || 0) > 0) {
    lines.push(`🚚 *رسوم التوصيل:* ${Number(order.delivery).toFixed(2)} د.ل`);
  }
  if (Number(order.discount || 0) > 0) {
    lines.push(`🏷️ *قيمة الخصم:* -${Number(order.discount).toFixed(2)} د.ل`);
  }
  lines.push(`💰 *المبلغ الإجمالي:* ${order.total.toFixed(2)} د.ل`);
  lines.push(`--------------------------------`);
  lines.push(`✨ *شكراً لاختياركم متجرنا! نتمنى لكم يوماً سعيداً.*`);
  lines.push(`🚀 _تم الإصدار عبر منظومة RTG-SYSTEM_`);

  return lines.join("\n");
}

/**
 * Generate formatted text for documents/reports (e.g. Sales report, financial summary)
 */
export function generateDocumentShareText(
  title: string,
  contentHtml?: string,
  shopName?: string
): string {
  const store = shopName || "RTG-SYSTEM";
  const plain = contentHtml ? stripHtml(contentHtml).slice(0, 800) : "";

  const lines: string[] = [
    `📊 *${title}*`,
    `🏪 *المتجر:* ${store}`,
    `📅 *التاريخ:* ${new Date().toLocaleDateString("ar-LY")}`,
    `--------------------------------`,
  ];

  if (plain) {
    lines.push(plain.trim());
    lines.push(`--------------------------------`);
  }

  lines.push(`🚀 _منظومة RTG-SYSTEM لإدارة المتاجر والمخزون_`);
  return lines.join("\n");
}

/**
 * Open WhatsApp with prefilled message
 */
export function shareViaWhatsApp(text: string, phone?: string): void {
  const cleanPhone = phone ? phone.replace(/[^\d]/g, "") : "";
  const encodedText = encodeURIComponent(text);
  let url = "";

  if (cleanPhone) {
    url = `https://api.whatsapp.com/send?phone=${cleanPhone}&text=${encodedText}`;
  } else {
    url = `https://api.whatsapp.com/send?text=${encodedText}`;
  }

  window.open(url, "_blank");
}

/**
 * Open Telegram share
 */
export function shareViaTelegram(text: string): void {
  const url = `https://t.me/share/url?text=${encodeURIComponent(text)}`;
  window.open(url, "_blank");
}

/**
 * Open Facebook share
 */
export function shareViaFacebook(text: string): void {
  const url = `https://www.facebook.com/sharer/sharer.php?quote=${encodeURIComponent(text)}`;
  window.open(url, "_blank");
}

/**
 * Native Web Share API for text or url
 */
export async function shareViaNative(title: string, text: string, url?: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.share) {
    try {
      await navigator.share({
        title,
        text,
        url: url || window.location.href,
      });
      return true;
    } catch (e: unknown) {
      if ((e as Error)?.name !== "AbortError") {
        console.warn("Native share error:", e);
      }
      return false;
    }
  }
  return false;
}

/**
 * Checks whether an order was created on today's calendar date
 */
export function isTodayOrder(dateStr: string): boolean {
  if (!dateStr) return true; // If no date recorded, don't hide from active shift
  const clean = toStandardDigits(dateStr);
  const now = new Date();
  const nowYear = now.getFullYear();
  const nowMonth = now.getMonth() + 1;
  const nowDay = now.getDate();

  // Pattern 1: YYYY/MM/DD or YYYY-MM-DD
  const mYMD = clean.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (mYMD) {
    const y = parseInt(mYMD[1], 10);
    const m = parseInt(mYMD[2], 10);
    const d = parseInt(mYMD[3], 10);
    return y === nowYear && m === nowMonth && d === nowDay;
  }

  // Pattern 2: DD/MM/YYYY or DD-MM-YYYY
  const mDMY = clean.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (mDMY) {
    const d = parseInt(mDMY[1], 10);
    const m = parseInt(mDMY[2], 10);
    const y = parseInt(mDMY[3], 10);
    return y === nowYear && m === nowMonth && d === nowDay;
  }

  // Pattern 3: Standard Date object parsing
  const dObj = new Date(clean.replace(/[،,]/g, " "));
  if (!isNaN(dObj.getTime())) {
    return (
      dObj.getFullYear() === nowYear &&
      dObj.getMonth() + 1 === nowMonth &&
      dObj.getDate() === nowDay
    );
  }

  // Pattern 4: Substring match for today's components
  const yStr = String(nowYear);
  const mStr = String(nowMonth).padStart(2, "0");
  const dStr = String(nowDay).padStart(2, "0");
  const mShort = String(nowMonth);
  const dShort = String(nowDay);
  if (
    clean.includes(`${yStr}/${mStr}/${dStr}`) ||
    clean.includes(`${yStr}-${mStr}-${dStr}`) ||
    clean.includes(`${dStr}/${mStr}/${yStr}`) ||
    clean.includes(`${dStr}-${mStr}-${yStr}`) ||
    clean.includes(`${dShort}/${mShort}/${yStr}`) ||
    clean.includes(`${yStr}/${mShort}/${dShort}`)
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether an order was created by the specified user
 * Strict role separation: An employee (cashier) NEVER owns owner/admin orders ("محمد (المالك)")
 */
export function isOrderBelongsToUser(
  order: Order,
  userTitle?: string,
  username?: string,
  role?: "admin" | "employee"
): boolean {
  if (role === "admin") {
    return true;
  }

  const cashier = (order.cashierName || "").trim();

  // If cashier explicitly marked as owner / general manager, employee can NEVER see it
  const isOwnerInvoice =
    cashier.includes("المالك") ||
    cashier.includes("المدير العام") ||
    cashier.includes("مدير المتجر");
  if (isOwnerInvoice) return false;

  // Role: Employee (cashier)
  const title = (userTitle || "").trim().toLowerCase();
  const uname = (username || "").trim().toLowerCase();
  const clean = cashier.toLowerCase();

  if (clean) {
    if (
      (title && (clean === title || clean.includes(title) || title.includes(clean))) ||
      (uname && (clean === uname || clean.includes(uname) || uname.includes(clean))) ||
      clean === "كاشير" ||
      clean.includes("كاشير") ||
      clean.includes("موظف")
    ) {
      return true;
    }
    return false;
  }

  // If cashierName is blank (synced from Google Sheet without column 14),
  // allow the cashier to view today's invoices as long as it's not marked as owner invoice
  return true;
}

/**
 * Robust matcher for Date Picker (YYYY-MM-DD) against invoice date
 */
export function matchesDateFilter(orderDateRaw: string, filterStr: string): boolean {
  if (!filterStr) return true;
  if (!orderDateRaw) return false;

  const normalized = toStandardDigits(orderDateRaw).trim();
  const [fYear, fMonth, fDay] = filterStr.split("-").map((n) => parseInt(n, 10));

  const matchYMD = normalized.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (matchYMD) {
    const oYear = parseInt(matchYMD[1], 10);
    const oMonth = parseInt(matchYMD[2], 10);
    const oDay = parseInt(matchYMD[3], 10);
    if (oMonth === fMonth && oDay === fDay) {
      if (!fYear || oYear === fYear) return true;
    }
    return false;
  }

  const matchDMY = normalized.match(/(\d{1,2})[/-](\d{1,2})[/-](\d{4})/);
  if (matchDMY) {
    const oDay = parseInt(matchDMY[1], 10);
    const oMonth = parseInt(matchDMY[2], 10);
    const oYear = parseInt(matchDMY[3], 10);
    if (oMonth === fMonth && oDay === fDay) {
      if (!fYear || oYear === fYear) return true;
    }
    return false;
  }

  const d = new Date(normalized.replace(/[،,]/g, " "));
  if (!isNaN(d.getTime())) {
    return d.getFullYear() === fYear && d.getMonth() + 1 === fMonth && d.getDate() === fDay;
  }

  const dPart = `${fMonth}/${fDay}`;
  const dPartPadded = `${String(fMonth).padStart(2, "0")}/${String(fDay).padStart(2, "0")}`;
  return (
    normalized.includes(filterStr) ||
    normalized.includes(dPart) ||
    normalized.includes(dPartPadded)
  );
}

/**
 * Copy text to clipboard safely
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    } else {
      const textArea = document.createElement("textarea");
      textArea.value = text;
      textArea.style.position = "fixed";
      textArea.style.left = "-999999px";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const successful = document.execCommand("copy");
      document.body.removeChild(textArea);
      return successful;
    }
  } catch {
    return false;
  }
}
