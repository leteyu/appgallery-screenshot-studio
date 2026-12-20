/* ==========================================================================
   AppGallery Screenshot Studio — Core Application
   Zero-dependency, pure client-side screenshot processor + ZIP packager.
   Supports arbitrary resolution / aspect ratio / format / size limit.
   ========================================================================== */

(function () {
  "use strict";

  const MAX_ITEMS = 10;

  const MIN_SIDE = 16;
  const MAX_SIDE = 16384;
  const MAX_AREA = 100000000; // 1e8 pixels safety cap

  const MIME_MAP = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
    avif: "image/avif",
  };

  const LOSSLESS_FORMATS = ["png", "bmp"];

  const FORMAT_HINTS = {
    png: "无损压缩，支持透明，画质不可调；超出体积上限时请改用 JPG / WEBP / AVIF，或开启「超限自动缩小尺寸」。",
    bmp: "未压缩 24 位位图，画质不可调、体积最大，仅用于兼容特定软件；无法通过画质压缩体积。",
    jpg: "有损压缩，不支持透明；自动模式下在体积上限内二分查找最高画质。",
    jpeg: "有损压缩，不支持透明；自动模式下在体积上限内二分查找最高画质。",
    webp: "支持透明与高压缩比；自动模式下在体积上限内二分查找最高画质。",
    avif: "新一代高效压缩格式，同画质体积更小；需要浏览器支持（Chrome / Edge / Firefox 新版本）。",
  };

  const PRESET_RATIOS = {
    "1080x1920": [9, 16],
    "1260x2240": [9, 16],
    "1440x2560": [9, 16],
    "1080x2400": [9, 20],
    "1170x2532": [9, 19.5],
    "1242x2688": [9, 19.5],
    "1920x1080": [16, 9],
    "2560x1440": [16, 9],
    "3840x2160": [16, 9],
    "1080x1080": [1, 1],
    "2048x2048": [1, 1],
    "1080x1440": [3, 4],
    "1440x1080": [4, 3],
    "1080x720": [3, 2],
    "720x1080": [2, 3],
    "2560x1080": [21, 9],
  };

  const DEFAULT_SETTINGS = {
    width: 1080,
    height: 1920,
    ratioW: 9,
    ratioH: 16,
    lockRatio: true,
    zoom: 100,
    crop: null, // { x, y, w, h } in source-image pixels, or null = full image
    format: "png",
    targetEnabled: true,
    targetValue: 5,
    targetUnit: "MB",
    qualityMode: "auto",
    quality: 92,
    downscale: false,
    fitMode: "contain",
    bgColor: "#F5F5F7",
    padding: 6,
    radius: 36,
    shadow: true,
    offsetX: 0,
    offsetY: 0,
    posterEnabled: false,
    posterTitle: "",
    posterSubtitle: "",
  };

  const state = {
    items: [],
    selectedId: null,
    templateSettings: { ...DEFAULT_SETTINGS },
    encodeTimer: null,
    renderToken: 0,
    dragDepth: 0,
    exporting: false,
  };

  // =========================================================================
  // DOM References
  // =========================================================================

  const els = {
    countPill: document.getElementById("countPill"),
    countPillText: document.getElementById("countPillText"),
    themeToggle: document.getElementById("themeToggle"),
    fileInput: document.getElementById("fileInput"),

    emptyDropzone: document.getElementById("emptyDropzone"),
    emptyUploadBtn: document.getElementById("emptyUploadBtn"),
    previewWorkspace: document.getElementById("previewWorkspace"),
    previewIndexBadge: document.getElementById("previewIndexBadge"),
    previewFilename: document.getElementById("previewFilename"),
    previewFrame: document.getElementById("previewFrame"),
    previewStage: document.getElementById("previewStage"),
    previewCanvas: document.getElementById("previewCanvas"),
    renderBadge: document.getElementById("renderBadge"),
    origStats: document.getElementById("origStats"),
    outStats: document.getElementById("outStats"),
    compliancePill: document.getElementById("compliancePill"),
    complianceText: document.getElementById("complianceText"),
    warningBanner: document.getElementById("warningBanner"),
    warningText: document.getElementById("warningText"),
    warningActions: document.getElementById("warningActions"),

    addMoreTopBtn: document.getElementById("addMoreTopBtn"),
    addMoreBtn: document.getElementById("addMoreBtn"),
    clearAllBtn: document.getElementById("clearAllBtn"),
    filmstripHint: document.getElementById("filmstripHint"),
    filmstripList: document.getElementById("filmstripList"),
    filmstripEmpty: document.getElementById("filmstripEmpty"),

    resPresetSelect: document.getElementById("resPresetSelect"),
    aspectGrid: document.getElementById("aspectGrid"),
    aspectOriginalBtn: document.getElementById("aspectOriginalBtn"),
    aspectChips: Array.from(document.querySelectorAll("#aspectGrid .chip")),
    ratioWInput: document.getElementById("ratioWInput"),
    ratioHInput: document.getElementById("ratioHInput"),
    widthInput: document.getElementById("widthInput"),
    heightInput: document.getElementById("heightInput"),
    lockRatioToggle: document.getElementById("lockRatioToggle"),

    zoomRange: document.getElementById("zoomRange"),
    zoomInput: document.getElementById("zoomInput"),
    zoomValue: document.getElementById("zoomValue"),
    cropXInput: document.getElementById("cropXInput"),
    cropYInput: document.getElementById("cropYInput"),
    cropWInput: document.getElementById("cropWInput"),
    cropHInput: document.getElementById("cropHInput"),
    cropClearBtn: document.getElementById("cropClearBtn"),
    cropModeBtn: document.getElementById("cropModeBtn"),
    cropModeLabel: document.getElementById("cropModeLabel"),
    cropEditor: document.getElementById("cropEditor"),
    cropCanvasWrap: document.getElementById("cropCanvasWrap"),
    cropSourceCanvas: document.getElementById("cropSourceCanvas"),
    cropShade: document.getElementById("cropShade"),
    cropBox: document.getElementById("cropBox"),
    cropSizeBadge: document.getElementById("cropSizeBadge"),
    cropResetBtn: document.getElementById("cropResetBtn"),
    cropCancelBtn: document.getElementById("cropCancelBtn"),
    cropApplyBtn: document.getElementById("cropApplyBtn"),

    formatGrid: document.getElementById("formatGrid"),
    formatChips: Array.from(document.querySelectorAll("#formatGrid .chip")),
    formatHint: document.getElementById("formatHint"),
    targetToggle: document.getElementById("targetToggle"),
    targetValueInput: document.getElementById("targetValueInput"),
    targetUnitSelect: document.getElementById("targetUnitSelect"),
    targetQuickChips: Array.from(document.querySelectorAll("#targetQuickRow .chip")),
    qualityModeSegmented: document.getElementById("qualityModeSegmented"),
    qualityManualRow: document.getElementById("qualityManualRow"),
    qualityRange: document.getElementById("qualityRange"),
    qualityInput: document.getElementById("qualityInput"),
    qualityHint: document.getElementById("qualityHint"),
    downscaleToggle: document.getElementById("downscaleToggle"),

    fitSegmented: document.getElementById("fitSegmented"),

    containControls: document.getElementById("containControls"),
    frameControls: document.getElementById("frameControls"),
    coverControls: document.getElementById("coverControls"),
    bgColorPicker: document.getElementById("bgColorPicker"),
    bgColorHex: document.getElementById("bgColorHex"),
    swatchBtns: Array.from(document.querySelectorAll(".swatch-btn")),

    paddingRange: document.getElementById("paddingRange"),
    paddingValue: document.getElementById("paddingValue"),
    radiusRange: document.getElementById("radiusRange"),
    radiusValue: document.getElementById("radiusValue"),
    shadowToggle: document.getElementById("shadowToggle"),

    offsetXRange: document.getElementById("offsetXRange"),
    offsetXValue: document.getElementById("offsetXValue"),
    offsetYRange: document.getElementById("offsetYRange"),
    offsetYValue: document.getElementById("offsetYValue"),
    resetOffsetBtn: document.getElementById("resetOffsetBtn"),

    posterToggle: document.getElementById("posterToggle"),
    posterControls: document.getElementById("posterControls"),
    posterTitleInput: document.getElementById("posterTitleInput"),
    posterSubtitleInput: document.getElementById("posterSubtitleInput"),

    applyAllBtn: document.getElementById("applyAllBtn"),
    exportZipBtn: document.getElementById("exportZipBtn"),
    exportZipLabel: document.getElementById("exportZipLabel"),
    exportSingleBtn: document.getElementById("exportSingleBtn"),
    exportSequentialBtn: document.getElementById("exportSequentialBtn"),

    dragOverlay: document.getElementById("dragOverlay"),
    toastRegion: document.getElementById("toastRegion"),
  };

  // =========================================================================
  // Utilities
  // =========================================================================

  function clamp(v, lo, hi) {
    return Math.min(hi, Math.max(lo, v));
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      const t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return "—";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function targetBytesOf(s) {
    if (!s.targetEnabled) return Infinity;
    const v = Number(s.targetValue);
    if (!Number.isFinite(v) || v <= 0) return Infinity;
    return s.targetUnit === "MB" ? v * 1024 * 1024 : v * 1024;
  }

  function targetLabelOf(s) {
    if (!s.targetEnabled) return "不限制";
    return s.targetValue + " " + s.targetUnit;
  }

  function isLossless(format) {
    return LOSSLESS_FORMATS.indexOf(format) !== -1;
  }

  function isSizeValid(w, h) {
    return (
      Number.isFinite(w) && Number.isFinite(h) &&
      w >= MIN_SIDE && h >= MIN_SIDE &&
      w <= MAX_SIDE && h <= MAX_SIDE &&
      w * h <= MAX_AREA
    );
  }

  function settingsFingerprint(s) {
    return JSON.stringify([
      s.width, s.height,
      s.zoom, s.crop ? [s.crop.x, s.crop.y, s.crop.w, s.crop.h] : null,
      s.format,
      s.targetEnabled, s.targetValue, s.targetUnit,
      s.qualityMode, s.quality,
      s.downscale,
      s.fitMode,
      s.bgColor, s.padding, s.radius, s.shadow,
      s.offsetX, s.offsetY,
      s.posterEnabled, s.posterTitle, s.posterSubtitle,
    ]);
  }

  function hexToRgb(hex) {
    const clean = String(hex || "#F5F5F7").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "0").slice(0, 6);
    const num = parseInt(full, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function isLightColor(hex) {
    const { r, g, b } = hexToRgb(hex);
    const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    return luminance > 0.6;
  }

  function getSelectedItem() {
    if (!state.selectedId) return null;
    return state.items.find((it) => it.id === state.selectedId) || null;
  }

  function getActiveSettings() {
    const item = getSelectedItem();
    return item ? item.settings : state.templateSettings;
  }

  function showToast(message, tone = "default") {
    const el = document.createElement("div");
    el.className = "toast";
    el.dataset.tone = tone;
    el.textContent = message;
    els.toastRegion.appendChild(el);

    const dismiss = () => {
      if (el.dataset.closing === "true") return;
      el.dataset.closing = "true";
      const cleanup = () => {
        if (el.parentNode) el.parentNode.removeChild(el);
      };
      el.addEventListener("transitionend", cleanup, { once: true });
      window.setTimeout(cleanup, 280);
    };

    const timer = window.setTimeout(dismiss, 3200);
    el.addEventListener("click", () => {
      window.clearTimeout(timer);
      dismiss();
    });
  }

  // =========================================================================
  // Pure-JS Zero-Dependency ZIP Packager (PKZIP STORE + CRC32)
  // =========================================================================

  const CRC32_TABLE = (function buildCrc32Table() {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    let crc = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function getDosDateTime(date) {
    const d = date instanceof Date ? date : new Date();
    const year = Math.max(1980, d.getFullYear());
    const dosTime =
      ((d.getHours() & 0x1f) << 11) |
      ((d.getMinutes() & 0x3f) << 5) |
      ((Math.floor(d.getSeconds() / 2)) & 0x1f);
    const dosDate =
      (((year - 1980) & 0x7f) << 9) |
      (((d.getMonth() + 1) & 0x0f) << 5) |
      (d.getDate() & 0x1f);
    return { dosTime, dosDate };
  }

  function buildZipBytes(entries) {
    const encoder = new TextEncoder();
    const { dosTime, dosDate } = getDosDateTime(new Date());
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const entry of entries) {
      const nameBytes = encoder.encode(entry.name);
      const data = entry.data instanceof Uint8Array ? entry.data : new Uint8Array(entry.data);
      const crc = crc32(data);
      const size = data.length;

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, centralOffset, true);
    ev.setUint16(20, 0, true);

    const totalLength = centralOffset + centralSize + eocd.length;
    const out = new Uint8Array(totalLength);
    let pos = 0;
    for (const p of localParts) {
      out.set(p, pos);
      pos += p.length;
    }
    for (const p of centralParts) {
      out.set(p, pos);
      pos += p.length;
    }
    out.set(eocd, pos);
    return out;
  }

  // =========================================================================
  // BMP Encoder (24-bit uncompressed, bottom-up, BGR)
  // =========================================================================

  function canvasToBmpBlob(canvas) {
    const w = canvas.width;
    const h = canvas.height;
    const ctx = canvas.getContext("2d");
    const imgData = ctx.getImageData(0, 0, w, h).data;
    const rowSize = (w * 3 + 3) & ~3;
    const pixelBytes = rowSize * h;
    const fileSize = 54 + pixelBytes;
    const buffer = new ArrayBuffer(fileSize);
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);

    // BITMAPFILEHEADER
    view.setUint16(0, 0x4d42, true); // "BM"
    view.setUint32(2, fileSize, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, 0, true);
    view.setUint32(10, 54, true);

    // BITMAPINFOHEADER
    view.setUint32(14, 40, true);
    view.setInt32(18, w, true);
    view.setInt32(22, h, true); // positive height => bottom-up
    view.setUint16(26, 1, true);
    view.setUint16(28, 24, true);
    view.setUint32(30, 0, true); // BI_RGB
    view.setUint32(34, pixelBytes, true);
    view.setInt32(38, 2835, true);
    view.setInt32(42, 2835, true);
    view.setUint32(46, 0, true);
    view.setUint32(50, 0, true);

    for (let y = 0; y < h; y++) {
      const srcRow = (h - 1 - y) * w * 4;
      let dst = 54 + y * rowSize;
      for (let x = 0; x < w; x++) {
        const i = srcRow + x * 4;
        // composite on white for any alpha
        const a = imgData[i + 3] / 255;
        bytes[dst++] = Math.round(imgData[i + 2] * a + 255 * (1 - a));
        bytes[dst++] = Math.round(imgData[i + 1] * a + 255 * (1 - a));
        bytes[dst++] = Math.round(imgData[i] * a + 255 * (1 - a));
      }
      // remaining padding bytes are already zero
    }
    return new Blob([buffer], { type: "image/bmp" });
  }

  // =========================================================================
  // Canvas Rendering Engine (arbitrary W × H)
  // =========================================================================

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.max(0, Math.min(r, Math.min(w, h) / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function wrapLines(ctx, text, maxWidth, maxLines) {
    const chars = Array.from(text.trim());
    if (!chars.length) return [];
    const lines = [];
    let current = "";
    for (let i = 0; i < chars.length; i++) {
      const next = current + chars[i];
      if (ctx.measureText(next).width > maxWidth && current) {
        lines.push(current);
        current = chars[i];
        if (lines.length === maxLines - 1) {
          let tail = current + chars.slice(i + 1).join("");
          while (tail.length > 1 && ctx.measureText(tail + "…").width > maxWidth) {
            tail = tail.slice(0, -1);
          }
          if (i + 1 < chars.length && ctx.measureText(current + chars.slice(i + 1).join("")).width > maxWidth) {
            tail = tail + "…";
          }
          lines.push(tail);
          return lines;
        }
      } else {
        current = next;
      }
    }
    if (current) lines.push(current);
    return lines;
  }

  function drawBlurredBackdrop(ctx, img, W, H) {
    // Two-stage downscale -> upscale produces smooth Gaussian-like blur
    // consistently across Safari, Chrome, and Firefox without ctx.filter edge artifacts.
    const smallW = 54;
    const smallH = clamp(Math.round((54 * H) / W), 8, 320);
    const midW = Math.round(smallW * 2.5);
    const midH = Math.round(smallH * 2.5);

    const c1 = document.createElement("canvas");
    c1.width = smallW;
    c1.height = smallH;
    const ctx1 = c1.getContext("2d");
    ctx1.imageSmoothingEnabled = true;
    ctx1.imageSmoothingQuality = "high";

    const coverScale = Math.max(smallW / img.naturalWidth, smallH / img.naturalHeight);
    const dw = img.naturalWidth * coverScale;
    const dh = img.naturalHeight * coverScale;
    ctx1.drawImage(img, (smallW - dw) / 2, (smallH - dh) / 2, dw, dh);
    // Blur backdrop uses the cropped region for a consistent color mood
    if (crop) {
      ctx1.clearRect(0, 0, smallW, smallH);
      const bScale = Math.max(smallW / sw, smallH / sh);
      const bdw = sw * bScale;
      const bdh = sh * bScale;
      ctx1.drawImage(img, sx, sy, sw, sh, (smallW - bdw) / 2, (smallH - bdh) / 2, bdw, bdh);
    }

    const c2 = document.createElement("canvas");
    c2.width = midW;
    c2.height = midH;
    const ctx2 = c2.getContext("2d");
    ctx2.imageSmoothingEnabled = true;
    ctx2.imageSmoothingQuality = "high";
    ctx2.drawImage(c1, 0, 0, midW, midH);

    ctx.save();
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(c2, -W * 0.04, -H * 0.04, W * 1.08, H * 1.08);
    ctx.fillStyle = "rgba(12, 14, 18, 0.24)";
    ctx.fillRect(0, 0, W, H);
    ctx.restore();
  }

  function drawPosterCopy(ctx, W, H, s, scale, useLightText) {
    const title = (s.posterTitle || "").trim();
    const subtitle = (s.posterSubtitle || "").trim();
    if (!title && !subtitle) return;

    const maxTextW = W * 0.84;
    const centerX = W / 2;
    const titleColor = useLightText ? "#FFFFFF" : "#111214";
    const subColor = useLightText ? "rgba(255, 255, 255, 0.82)" : "rgba(17, 18, 20, 0.68)";

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "top";

    const fontStack = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "PingFang SC", "Microsoft YaHei", sans-serif';
    let y = H * 0.056;

    if (title) {
      const titleSize = Math.round(62 * scale);
      ctx.font = "700 " + titleSize + "px " + fontStack;
      ctx.fillStyle = titleColor;
      const lines = wrapLines(ctx, title, maxTextW, 2);
      for (const line of lines) {
        ctx.fillText(line, centerX, y);
        y += titleSize * 1.24;
      }
    }

    if (subtitle) {
      y += Math.round(10 * scale);
      const subSize = Math.round(34 * scale);
      ctx.font = "500 " + subSize + "px " + fontStack;
      ctx.fillStyle = subColor;
      const lines = wrapLines(ctx, subtitle, maxTextW, 2);
      for (const line of lines) {
        ctx.fillText(line, centerX, y);
        y += subSize * 1.32;
      }
    }

    ctx.restore();
  }

  /**
   * Clamp a crop rect {x,y,w,h} (source-image pixels) to the image bounds.
   * Returns null when no crop is set / nothing remains.
   */
  function normalizeCrop(crop, imgW, imgH) {
    if (!crop) return null;
    let x = Math.round(Number(crop.x));
    let y = Math.round(Number(crop.y));
    let w = Math.round(Number(crop.w));
    let h = Math.round(Number(crop.h));
    if (![x, y, w, h].every(Number.isFinite)) return null;
    x = clamp(x, 0, imgW - 1);
    y = clamp(y, 0, imgH - 1);
    w = clamp(w, 1, imgW - x);
    h = clamp(h, 1, imgH - y);
    if (w < 1 || h < 1) return null;
    return { x, y, w, h };
  }

  function renderItemToCanvas(canvas, img, settings) {
    const W = settings.width;
    const H = settings.height;
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext("2d");
    const scale = Math.min(W, H) / 1080;
    const fullW = img.naturalWidth || img.width;
    const fullH = img.naturalHeight || img.height;
    const crop = normalizeCrop(settings.crop, fullW, fullH);
    // Source rect actually drawn (crop window or full image)
    const sx = crop ? crop.x : 0;
    const sy = crop ? crop.y : 0;
    const sw = crop ? crop.w : fullW;
    const sh = crop ? crop.h : fullH;
    // Zoom grows the source window around its center (zoom > 100% crops in)
    const zoom = clamp(Number(settings.zoom) || 100, 10, 400) / 100;
    const zsw = Math.max(1, Math.min(sw, sw / zoom));
    const zsh = Math.max(1, Math.min(sh, sh / zoom));
    const zx = sx + (sw - zsw) / 2;
    const zy = sy + (sh - zsh) / 2;
    // Effective "image" dimensions after crop + zoom, used by fit modes
    const imgW = zsw;
    const imgH = zsh;

    ctx.save();
    ctx.clearRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";

    const hasPoster = Boolean(
      settings.posterEnabled &&
      ((settings.posterTitle || "").trim() || (settings.posterSubtitle || "").trim())
    );

    if (settings.fitMode === "cover") {
      const coverScale = Math.max(W / imgW, H / imgH);
      const dw = imgW * coverScale;
      const dh = imgH * coverScale;
      const overflowX = Math.max(0, dw - W);
      const overflowY = Math.max(0, dh - H);
      const dx = -overflowX / 2 - (overflowX / 2) * (settings.offsetX / 100);
      const dy = -overflowY / 2 - (overflowY / 2) * (settings.offsetY / 100);
      ctx.drawImage(img, zx, zy, zsw, zsh, dx, dy, dw, dh);

      if (hasPoster) {
        const grad = ctx.createLinearGradient(0, 0, 0, H * 0.28);
        grad.addColorStop(0, "rgba(10, 12, 16, 0.68)");
        grad.addColorStop(0.65, "rgba(10, 12, 16, 0.32)");
        grad.addColorStop(1, "rgba(10, 12, 16, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, W, H * 0.28);
        drawPosterCopy(ctx, W, H, settings, scale, true);
      }

      ctx.restore();
      return;
    }

    // Contain or Blur background
    let lightBg = false;
    if (settings.fitMode === "blur") {
      drawBlurredBackdrop(ctx, img, W, H);
      lightBg = false;
    } else {
      ctx.fillStyle = settings.bgColor || "#F5F5F7";
      ctx.fillRect(0, 0, W, H);
      lightBg = isLightColor(settings.bgColor || "#F5F5F7");
    }

    const padX = W * (settings.padding / 100);
    const padBottom = H * (settings.padding / 100);
    const padTop = hasPoster ? Math.max(H * 0.195, padBottom) : padBottom;

    if (hasPoster) {
      drawPosterCopy(ctx, W, H, settings, scale, !lightBg);
    }

    const boxX = padX;
    const boxY = padTop;
    const boxW = Math.max(10, W - padX * 2);
    const boxH = Math.max(10, H - padTop - padBottom);

    const fitScale = Math.min(boxW / imgW, boxH / imgH);
    const dw = imgW * fitScale;
    const dh = imgH * fitScale;
    const dx = boxX + (boxW - dw) / 2;
    const dy = boxY + (boxH - dh) / 2;
    const radius = settings.radius * scale;

    if (settings.shadow) {
      ctx.save();
      ctx.shadowColor = lightBg ? "rgba(15, 23, 42, 0.18)" : "rgba(0, 0, 0, 0.42)";
      ctx.shadowBlur = 52 * scale;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 22 * scale;
      drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
      ctx.fillStyle = lightBg ? "#FFFFFF" : "#111214";
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.clip();
    ctx.drawImage(img, zx, zy, zsw, zsh, dx, dy, dw, dh);
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.strokeStyle = lightBg ? "rgba(0, 0, 0, 0.08)" : "rgba(255, 255, 255, 0.14)";
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  // =========================================================================
  // Encoding & Size-Limit Compression Engine
  // =========================================================================

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new Error("Canvas toBlob returned null"));
        },
        mimeType,
        quality
      );
    });
  }

  function downscaleCanvas(source, w, h) {
    const next = document.createElement("canvas");
    next.width = w;
    next.height = h;
    const nctx = next.getContext("2d");
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = "high";
    nctx.drawImage(source, 0, 0, w, h);
    return next;
  }

  async function binarySearchEncode(canvas, mime, limit, startQ) {
    const first = await canvasToBlob(canvas, mime, startQ);
    if (first.size <= limit) {
      return { blob: first, quality: startQ, fits: true };
    }
    let low = 0.03;
    let high = startQ;
    let best = null;
    let bestQ = low;
    for (let iter = 0; iter < 9; iter++) {
      const mid = (low + high) / 2;
      const candidate = await canvasToBlob(canvas, mime, mid);
      if (candidate.size <= limit) {
        best = candidate;
        bestQ = mid;
        low = mid;
      } else {
        high = mid;
      }
      if (high - low < 0.012) break;
    }
    if (best) return { blob: best, quality: bestQ, fits: true };
    const minBlob = await canvasToBlob(canvas, mime, 0.03);
    return { blob: minBlob, quality: 0.03, fits: minBlob.size <= limit };
  }

  /**
   * Encode canvas according to format / target limit / quality mode / downscale.
   * Returns { blob, size, quality, width, height, fits, downscaled, unsupported }
   */
  async function encodeWithSettings(canvas, s) {
    const format = s.format;
    const limit = targetBytesOf(s);
    const hasLimit = Number.isFinite(limit);
    const origW = canvas.width;
    const origH = canvas.height;

    // --- BMP: custom encoder, no quality control ---
    if (format === "bmp") {
      let work = canvas;
      let cw = origW;
      let ch = origH;
      let blob = canvasToBmpBlob(work);
      let downscaled = false;
      let guard = 0;
      while (hasLimit && blob.size > limit && s.downscale && guard < 24 && cw > MIN_SIDE && ch > MIN_SIDE) {
        cw = Math.max(MIN_SIDE, Math.round(cw * 0.85));
        ch = Math.max(MIN_SIDE, Math.round(ch * 0.85));
        work = downscaleCanvas(canvas, cw, ch);
        blob = canvasToBmpBlob(work);
        downscaled = true;
        guard++;
      }
      return {
        blob, size: blob.size, quality: null,
        width: cw, height: ch,
        fits: !hasLimit || blob.size <= limit,
        downscaled,
        unsupported: false,
      };
    }

    const mime = MIME_MAP[format] || "image/png";

    // --- PNG: lossless, no quality control ---
    if (format === "png") {
      let work = canvas;
      let cw = origW;
      let ch = origH;
      let blob = await canvasToBlob(work, mime);
      let downscaled = false;
      let guard = 0;
      while (hasLimit && blob.size > limit && s.downscale && guard < 24 && cw > MIN_SIDE && ch > MIN_SIDE) {
        cw = Math.max(MIN_SIDE, Math.round(cw * 0.85));
        ch = Math.max(MIN_SIDE, Math.round(ch * 0.85));
        work = downscaleCanvas(canvas, cw, ch);
        blob = await canvasToBlob(work, mime);
        downscaled = true;
        guard++;
      }
      return {
        blob, size: blob.size, quality: null,
        width: cw, height: ch,
        fits: !hasLimit || blob.size <= limit,
        downscaled,
        unsupported: false,
      };
    }

    // --- Lossy formats: jpg / jpeg / webp / avif ---
    let work = canvas;
    let cw = origW;
    let ch = origH;
    let downscaled = false;
    const manualQ = clamp(Number(s.quality) || 92, 1, 100) / 100;

    for (let attempt = 0; attempt < 16; attempt++) {
      let result;
      if (s.qualityMode === "manual") {
        const b = await canvasToBlob(work, mime, manualQ);
        result = { blob: b, quality: manualQ, fits: !hasLimit || b.size <= limit };
      } else {
        result = await binarySearchEncode(work, mime, hasLimit ? limit : Infinity, 0.92);
      }

      // Detect unsupported encoder (browser silently falls back to png)
      if (result.blob.type && result.blob.type !== mime) {
        return {
          blob: result.blob, size: result.blob.size, quality: null,
          width: cw, height: ch, fits: false, downscaled: false,
          unsupported: true,
        };
      }

      if (result.fits) {
        return {
          blob: result.blob, size: result.blob.size, quality: result.quality,
          width: cw, height: ch, fits: true,
          downscaled, unsupported: false,
        };
      }

      // Doesn't fit: stop unless downscale is allowed
      if (!s.downscale || cw <= MIN_SIDE || ch <= MIN_SIDE) {
        return {
          blob: result.blob, size: result.blob.size, quality: result.quality,
          width: cw, height: ch, fits: false,
          downscaled, unsupported: false,
        };
      }

      cw = Math.max(MIN_SIDE, Math.round(cw * 0.88));
      ch = Math.max(MIN_SIDE, Math.round(ch * 0.88));
      if (cw === work.width && ch === work.height) break;
      work = downscaleCanvas(canvas, cw, ch);
      downscaled = true;
    }

    const finalBlob = await canvasToBlob(work, mime, s.qualityMode === "manual" ? manualQ : 0.03);
    return {
      blob: finalBlob, size: finalBlob.size,
      quality: s.qualityMode === "manual" ? manualQ : 0.03,
      width: cw, height: ch,
      fits: !hasLimit || finalBlob.size <= limit,
      downscaled, unsupported: false,
    };
  }

  function makeThumbDataUrl(sourceCanvas) {
    const W = sourceCanvas.width;
    const H = sourceCanvas.height;
    const maxSide = 256;
    let tw;
    let th;
    if (W >= H) {
      tw = maxSide;
      th = Math.max(1, Math.round((maxSide * H) / W));
    } else {
      th = maxSide;
      tw = Math.max(1, Math.round((maxSide * W) / H));
    }
    const tCanvas = document.createElement("canvas");
    tCanvas.width = tw;
    tCanvas.height = th;
    const tCtx = tCanvas.getContext("2d");
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = "medium";
    tCtx.drawImage(sourceCanvas, 0, 0, tw, th);
    return tCanvas.toDataURL("image/jpeg", 0.78);
  }

  async function renderAndEncodeItem(item, targetCanvas) {
    const canvas = targetCanvas || document.createElement("canvas");
    const s = item.settings;
    renderItemToCanvas(canvas, item.img, s);
    const enc = await encodeWithSettings(canvas, s);
    const thumbUrl = makeThumbDataUrl(canvas);

    const sizeValid = isSizeValid(s.width, s.height);
    const compliant = sizeValid && enc.fits && !enc.unsupported;

    let reason = "";
    if (!sizeValid) reason = "size-invalid";
    else if (enc.unsupported) reason = "format-unsupported";
    else if (!enc.fits) {
      if (isLossless(s.format)) reason = "lossless-over-limit";
      else reason = "lossy-over-limit";
    } else if (enc.downscaled) reason = "downscaled";

    item.rendered = {
      key: settingsFingerprint(s),
      blob: enc.blob,
      size: enc.size,
      width: enc.width,
      height: enc.height,
      requestedWidth: s.width,
      requestedHeight: s.height,
      quality: enc.quality,
      compliant,
      downscaled: enc.downscaled,
      reason,
      thumbUrl,
    };

    return item.rendered;
  }

  // =========================================================================
  // Segmented Control Indicator (Pure Transform, Interruptible)
  // =========================================================================

  function initSegmentedControl(groupEl, onChange) {
    const buttons = Array.from(groupEl.querySelectorAll(".segmented-btn"));
    const thumb = groupEl.querySelector(".segmented-thumb");
    if (thumb && buttons.length) {
      thumb.style.width = "calc((100% - 6px) / " + buttons.length + ")";
    }

    function setValue(val, silent) {
      let activeIdx = 0;
      buttons.forEach((btn, idx) => {
        const match = btn.dataset.value === val;
        btn.setAttribute("aria-checked", match ? "true" : "false");
        if (match) activeIdx = idx;
      });
      if (thumb) {
        thumb.style.transform = "translateX(" + (activeIdx * 100) + "%)";
      }
      if (!silent && typeof onChange === "function") {
        onChange(val);
      }
    }

    buttons.forEach((btn) => {
      btn.addEventListener("click", () => {
        setValue(btn.dataset.value, false);
      });
    });

    return { setValue };
  }

  // =========================================================================
  // UI Sync & Rendering Flow
  // =========================================================================

  let qualityModeControl;
  let fitControl;

  function updateCountStatus() {
    const count = state.items.length;
    els.countPillText.textContent = "已上传 " + count + " / " + MAX_ITEMS + " 张";
    els.countPill.dataset.state = count === 0 ? "neutral" : (count >= MAX_ITEMS ? "warn" : "pass");

    if (count === 0) {
      els.filmstripHint.textContent = "上传后可在此切换、排序或删除";
    } else if (count >= MAX_ITEMS) {
      els.filmstripHint.textContent = "已满 " + MAX_ITEMS + " 张上限";
    } else {
      els.filmstripHint.textContent = "共 " + count + " 张 · 最多 " + MAX_ITEMS + " 张";
    }

    const hasItems = count > 0;
    els.clearAllBtn.disabled = !hasItems || state.exporting;
    els.applyAllBtn.disabled = count < 2 || state.exporting;
    els.exportZipBtn.disabled = !hasItems || state.exporting;
    els.exportSingleBtn.disabled = !hasItems || state.exporting;
    els.exportSequentialBtn.disabled = !hasItems || state.exporting;
    els.addMoreBtn.disabled = count >= MAX_ITEMS || state.exporting;
    els.addMoreTopBtn.disabled = count >= MAX_ITEMS || state.exporting;
    els.cropModeBtn.disabled = count === 0 || state.exporting;

    if (!state.exporting) {
      els.exportZipLabel.textContent = hasItems
        ? "打包下载 ZIP（" + count + " 张）"
        : "打包下载 ZIP";
    }
  }

  function ratioMatches(rw, rh, cw, ch) {
    if (!(rw > 0 && rh > 0 && cw > 0 && ch > 0)) return false;
    return Math.abs(rw / rh - cw / ch) / (cw / ch) < 0.006;
  }

  function syncInspectorFromSettings(s) {
    fitControl.setValue(s.fitMode, true);
    syncPreviewFrameAspect(s);

    // --- Size section ---
    const presetKey = s.width + "x" + s.height;
    const hasPreset = Array.prototype.some.call(els.resPresetSelect.options, (o) => o.value === presetKey);
    els.resPresetSelect.value = hasPreset ? presetKey : "";

    els.aspectChips.forEach((chip) => {
      const match = ratioMatches(s.ratioW, s.ratioH, Number(chip.dataset.rw), Number(chip.dataset.rh));
      chip.setAttribute("aria-pressed", match ? "true" : "false");
    });
    if (document.activeElement !== els.ratioWInput) els.ratioWInput.value = String(s.ratioW);
    if (document.activeElement !== els.ratioHInput) els.ratioHInput.value = String(s.ratioH);
    if (document.activeElement !== els.widthInput) els.widthInput.value = String(s.width);
    if (document.activeElement !== els.heightInput) els.heightInput.value = String(s.height);
    els.lockRatioToggle.setAttribute("aria-checked", s.lockRatio ? "true" : "false");

    const sel = getSelectedItem();
    els.aspectOriginalBtn.disabled = !sel;

    // --- Image edit: zoom & crop ---
    const zoom = clamp(Math.round(Number(s.zoom) || 100), 10, 400);
    els.zoomValue.textContent = zoom + "%";
    if (document.activeElement !== els.zoomRange) els.zoomRange.value = String(zoom);
    if (document.activeElement !== els.zoomInput) els.zoomInput.value = String(zoom);

    const crop = sel ? normalizeCrop(s.crop, sel.origWidth, sel.origHeight) : null;
    const cropInputs = [
      [els.cropXInput, crop ? crop.x : ""],
      [els.cropYInput, crop ? crop.y : ""],
      [els.cropWInput, crop ? crop.w : ""],
      [els.cropHInput, crop ? crop.h : ""],
    ];
    cropInputs.forEach(([input, val]) => {
      if (document.activeElement !== input) input.value = String(val);
    });
    const cropActive = Boolean(crop);
    els.cropClearBtn.disabled = !cropActive;
    els.cropModeBtn.disabled = !sel || state.exporting;
    els.cropModeBtn.setAttribute("aria-pressed", cropActive ? "true" : "false");
    els.cropModeLabel.textContent = cropActive ? "已裁剪 · 重新框选" : "框选裁剪";

    // --- Format & volume ---
    els.formatChips.forEach((chip) => {
      chip.setAttribute("aria-pressed", chip.dataset.format === s.format ? "true" : "false");
    });
    els.formatHint.textContent = FORMAT_HINTS[s.format] || "";

    els.targetToggle.setAttribute("aria-checked", s.targetEnabled ? "true" : "false");
    if (document.activeElement !== els.targetValueInput) {
      els.targetValueInput.value = String(s.targetValue);
    }
    els.targetUnitSelect.value = s.targetUnit;
    els.targetValueInput.disabled = !s.targetEnabled;
    els.targetUnitSelect.disabled = !s.targetEnabled;

    const targetKB = s.targetUnit === "MB" ? s.targetValue * 1024 : s.targetValue;
    els.targetQuickChips.forEach((chip) => {
      const kb = Number(chip.dataset.kb);
      const active = s.targetEnabled && Math.abs(targetKB - kb) < 0.01;
      chip.setAttribute("aria-pressed", active ? "true" : "false");
    });

    const lossless = isLossless(s.format);
    qualityModeControl.setValue(s.qualityMode, true);
    els.qualityManualRow.hidden = !(s.qualityMode === "manual" && !lossless);
    els.qualityRange.value = String(s.quality);
    if (document.activeElement !== els.qualityInput) els.qualityInput.value = String(s.quality);
    els.qualityRange.disabled = lossless;
    els.qualityInput.disabled = lossless;
    els.qualityModeSegmented.dataset.disabled = lossless ? "true" : "false";
    if (lossless) {
      els.qualityHint.textContent = "无损格式不使用画质参数。";
    } else if (s.qualityMode === "manual") {
      els.qualityHint.textContent = "手动模式：固定画质输出；若超过体积上限且已开启自动缩小，会缩小尺寸来满足上限。";
    } else {
      els.qualityHint.textContent = "自动：在体积上限内二分查找最高画质。";
    }
    els.downscaleToggle.setAttribute("aria-checked", s.downscale ? "true" : "false");

    // --- Fit ---
    const isContain = s.fitMode === "contain";
    const isCover = s.fitMode === "cover";
    els.containControls.hidden = !isContain;
    els.frameControls.hidden = isCover;
    els.coverControls.hidden = !isCover;

    const upperHex = String(s.bgColor || "#F5F5F7").toUpperCase();
    els.bgColorPicker.value = upperHex;
    els.bgColorHex.textContent = upperHex;
    els.swatchBtns.forEach((btn) => {
      btn.dataset.active = btn.dataset.color.toUpperCase() === upperHex ? "true" : "false";
    });

    els.paddingRange.value = String(s.padding);
    els.paddingValue.textContent = s.padding + "%";
    els.radiusRange.value = String(s.radius);
    els.radiusValue.textContent = s.radius + "px";
    els.shadowToggle.setAttribute("aria-checked", s.shadow ? "true" : "false");

    els.offsetXRange.value = String(s.offsetX);
    els.offsetXValue.textContent = (s.offsetX > 0 ? "+" : "") + s.offsetX + "%";
    els.offsetYRange.value = String(s.offsetY);
    els.offsetYValue.textContent = (s.offsetY > 0 ? "+" : "") + s.offsetY + "%";

    els.posterToggle.setAttribute("aria-checked", s.posterEnabled ? "true" : "false");
    els.posterControls.hidden = !s.posterEnabled;
    if (document.activeElement !== els.posterTitleInput) {
      els.posterTitleInput.value = s.posterTitle || "";
    }
    if (document.activeElement !== els.posterSubtitleInput) {
      els.posterSubtitleInput.value = s.posterSubtitle || "";
    }
  }

  function renderFilmstrip() {
    const count = state.items.length;
    els.filmstripList.innerHTML = "";

    if (count === 0) {
      els.filmstripList.appendChild(els.filmstripEmpty);
      els.filmstripEmpty.hidden = false;
      return;
    }

    state.items.forEach((item, idx) => {
      const card = document.createElement("div");
      card.className = "slot-card";
      card.setAttribute("role", "option");
      card.setAttribute("aria-selected", item.id === state.selectedId ? "true" : "false");
      card.tabIndex = 0;

      const thumbWrap = document.createElement("div");
      thumbWrap.className = "slot-thumb-wrap";

      const imgEl = document.createElement("img");
      imgEl.className = "slot-thumb";
      imgEl.alt = "截图 " + (idx + 1);
      imgEl.src = (item.rendered && item.rendered.thumbUrl) || item.objectUrl;
      thumbWrap.appendChild(imgEl);

      const idxBadge = document.createElement("span");
      idxBadge.className = "slot-index";
      idxBadge.textContent = pad2(idx + 1);
      thumbWrap.appendChild(idxBadge);

      const dot = document.createElement("span");
      dot.className = "slot-status";
      dot.dataset.state = item.rendered && !item.rendered.compliant ? "warn" : "pass";
      dot.title = item.rendered && !item.rendered.compliant ? "未满足当前设置（体积上限 / 尺寸）" : "符合当前设置";
      thumbWrap.appendChild(dot);

      const controls = document.createElement("div");
      controls.className = "slot-controls";

      const leftBtn = document.createElement("button");
      leftBtn.type = "button";
      leftBtn.className = "slot-btn";
      leftBtn.textContent = "←";
      leftBtn.title = "向左移动";
      leftBtn.setAttribute("aria-label", "向左移动第 " + (idx + 1) + " 张");
      leftBtn.disabled = idx === 0;
      leftBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveItem(idx, -1);
      });

      const rightBtn = document.createElement("button");
      rightBtn.type = "button";
      rightBtn.className = "slot-btn";
      rightBtn.textContent = "→";
      rightBtn.title = "向右移动";
      rightBtn.setAttribute("aria-label", "向右移动第 " + (idx + 1) + " 张");
      rightBtn.disabled = idx === count - 1;
      rightBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        moveItem(idx, 1);
      });

      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "slot-btn slot-btn-del";
      delBtn.textContent = "×";
      delBtn.title = "删除此图";
      delBtn.setAttribute("aria-label", "删除第 " + (idx + 1) + " 张");
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        removeItem(item.id);
      });

      controls.append(leftBtn, rightBtn, delBtn);
      card.append(thumbWrap, controls);

      card.addEventListener("click", () => selectItem(item.id));
      card.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          selectItem(item.id);
        }
      });

      els.filmstripList.appendChild(card);
    });
  }

  function addWarningAction(label, onClick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-warn-action";
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    els.warningActions.appendChild(btn);
  }

  function updateMetricsUI(item) {
    if (!item) return;
    els.origStats.textContent =
      item.origWidth + "×" + item.origHeight + " · " + formatBytes(item.origSize);

    const r = item.rendered;
    if (!r || !r.blob) {
      els.outStats.textContent = "计算中…";
      els.warningBanner.hidden = true;
      return;
    }

    const fmtLabel = item.settings.format.toUpperCase();
    const qText = r.quality !== null && r.quality !== undefined ? " · Q" + Math.round(r.quality * 100) : "";
    const dimsText = r.width + "×" + r.height;
    els.outStats.textContent = dimsText + " · " + fmtLabel + " · " + formatBytes(r.size) + qText;

    els.warningActions.innerHTML = "";

    if (r.compliant && !r.downscaled) {
      els.compliancePill.dataset.state = "pass";
      els.complianceText.textContent = item.settings.targetEnabled ? "符合上限" : "已输出";
      els.warningBanner.hidden = true;
      return;
    }

    if (r.compliant && r.downscaled) {
      els.compliancePill.dataset.state = "pass";
      els.complianceText.textContent = "已自动缩小";
      els.warningBanner.hidden = false;
      els.warningText.textContent =
        "为满足 " + targetLabelOf(item.settings) + " 体积上限，输出尺寸已由 " +
        r.requestedWidth + "×" + r.requestedHeight + " 自动缩小为 " + r.width + "×" + r.height + "。";
      addWarningAction("关闭自动缩小", () => updateSelectedSetting("downscale", false));
      return;
    }

    els.compliancePill.dataset.state = "warn";

    if (r.reason === "size-invalid") {
      els.complianceText.textContent = "尺寸无效";
      els.warningBanner.hidden = false;
      els.warningText.textContent =
        "输出尺寸超出允许范围：单边需在 " + MIN_SIDE + " ~ " + MAX_SIDE + " px，且总像素不超过 1 亿。请调整宽高。";
      return;
    }

    if (r.reason === "format-unsupported") {
      els.complianceText.textContent = "格式不支持";
      els.warningBanner.hidden = false;
      els.warningText.textContent =
        "当前浏览器不支持导出 " + fmtLabel + " 格式（已回退为其他格式），请切换为 JPG、WEBP 或 PNG。";
      addWarningAction("切换为 JPG", () => updateSelectedSetting("format", "jpg"));
      addWarningAction("切换为 WEBP", () => updateSelectedSetting("format", "webp"));
      return;
    }

    if (r.reason === "lossless-over-limit") {
      els.complianceText.textContent = "超出上限";
      els.warningBanner.hidden = false;
      els.warningText.textContent =
        fmtLabel + " 为无损格式，当前体积 " + formatBytes(r.size) + " 超过上限 " + targetLabelOf(item.settings) +
        "。可切换有损格式，或开启「超限自动缩小尺寸」。";
      addWarningAction("切换为 JPG", () => updateSelectedSetting("format", "jpg"));
      addWarningAction("切换为 WEBP", () => updateSelectedSetting("format", "webp"));
      addWarningAction("切换为 AVIF", () => updateSelectedSetting("format", "avif"));
      if (!item.settings.downscale) {
        addWarningAction("开启自动缩小尺寸", () => updateSelectedSetting("downscale", true));
      }
      return;
    }

    // lossy-over-limit
    els.complianceText.textContent = "超出上限";
    els.warningBanner.hidden = false;
    els.warningText.textContent =
      "画质已降到最低，体积 " + formatBytes(r.size) + " 仍超过上限 " + targetLabelOf(item.settings) +
      "。可开启「超限自动缩小尺寸」，或提高体积上限 / 更换格式。";
    if (!item.settings.downscale) {
      addWarningAction("开启自动缩小尺寸", () => updateSelectedSetting("downscale", true));
    }
    addWarningAction("切换为 WEBP", () => updateSelectedSetting("format", "webp"));
    addWarningAction("切换为 AVIF", () => updateSelectedSetting("format", "avif"));
  }

  function updateStageVisibility() {
    const item = getSelectedItem();
    const hasItem = Boolean(item);
    els.emptyDropzone.hidden = hasItem;
    els.previewWorkspace.hidden = !hasItem;

    if (hasItem) {
      const idx = state.items.findIndex((it) => it.id === item.id);
      els.previewIndexBadge.textContent = pad2(idx + 1) + " / " + pad2(state.items.length);
      els.previewFilename.textContent = item.name;
      syncPreviewFrameAspect(item.settings);
    }
  }

  /**
   * Preview frame mirrors the output aspect ratio so visitors see the real shape.
   * Uses max-height / max-width constraints so ultra-wide and ultra-tall both fit.
   */
  function syncPreviewFrameAspect(s) {
    const frame = els.previewFrame;
    if (!frame || !s || !(s.width > 0 && s.height > 0)) return;
    const ratio = s.width / s.height;
    frame.style.aspectRatio = s.width + " / " + s.height;
    if (ratio >= 1) {
      frame.style.height = "auto";
      frame.style.width = "min(100%, 460px)";
    } else {
      frame.style.width = "auto";
      frame.style.height = "min(56dvh, 520px)";
    }
  }

  function schedulePreviewEncode(immediate) {
    const item = getSelectedItem();
    if (!item) return;

    renderItemToCanvas(els.previewCanvas, item.img, item.settings);

    if (state.encodeTimer) {
      window.clearTimeout(state.encodeTimer);
      state.encodeTimer = null;
    }

    const token = ++state.renderToken;
    const run = async () => {
      els.renderBadge.dataset.visible = "true";
      try {
        const res = await renderAndEncodeItem(item, els.previewCanvas);
        if (token !== state.renderToken) return;
        updateMetricsUI(item);
        renderFilmstrip();
      } catch (err) {
        if (token === state.renderToken) {
          showToast("图片编码失败，请重试", "warn");
        }
      } finally {
        if (token === state.renderToken) {
          els.renderBadge.dataset.visible = "false";
        }
      }
    };

    if (immediate) {
      run();
    } else {
      state.encodeTimer = window.setTimeout(run, 150);
    }
  }

  function updateSelectedSetting(key, value, immediateEncode = true) {
    const item = getSelectedItem();
    if (item) {
      item.settings[key] = value;
      state.templateSettings[key] = value;
      syncInspectorFromSettings(item.settings);
      schedulePreviewEncode(immediateEncode);
    } else {
      state.templateSettings[key] = value;
      syncInspectorFromSettings(state.templateSettings);
    }
  }

  /**
   * Apply output dimensions with clamping. Keeps aspect ratio when needed.
   */
  function applySize(w, h, immediateEncode, forceSync) {
    w = Math.round(w);
    h = Math.round(h);
    const wBefore = w;
    const hBefore = h;
    w = clamp(w, MIN_SIDE, MAX_SIDE);
    h = clamp(h, MIN_SIDE, MAX_SIDE);
    if (w * h > MAX_AREA) {
      const k = Math.sqrt(MAX_AREA / (w * h));
      w = Math.max(MIN_SIDE, Math.floor(w * k));
      h = Math.max(MIN_SIDE, Math.floor(h * k));
      showToast("总像素超过 1 亿上限，已自动按比例缩小到 " + w + "×" + h, "warn");
    }
    const item = getSelectedItem();
    const s = item ? item.settings : state.templateSettings;
    s.width = w;
    s.height = h;
    state.templateSettings.width = w;
    state.templateSettings.height = h;
    syncPreviewFrameAspect(s);

    if (forceSync || w !== wBefore || h !== hBefore) {
      els.widthInput.value = String(w);
      els.heightInput.value = String(h);
    }

    if (item) {
      syncInspectorFromSettings(item.settings);
      schedulePreviewEncode(immediateEncode);
    } else {
      syncInspectorFromSettings(state.templateSettings);
    }
  }

  function applyRatio(rw, rh) {
    if (!(rw > 0 && rh > 0)) return;
    const item = getSelectedItem();
    const s = item ? item.settings : state.templateSettings;
    s.ratioW = rw;
    s.ratioH = rh;
    state.templateSettings.ratioW = rw;
    state.templateSettings.ratioH = rh;
    // Keep current width as the anchor, recompute height from the new ratio.
    // If the result would break the side limits, re-anchor on the bound instead.
    let w = s.width;
    let h = (w * rh) / rw;
    if (h > MAX_SIDE) {
      h = MAX_SIDE;
      w = (h * rw) / rh;
    } else if (h < MIN_SIDE) {
      h = MIN_SIDE;
      w = (h * rw) / rh;
    }
    applySize(w, h, false, true);
  }

  function selectItem(id) {
    const target = state.items.find((it) => it.id === id);
    if (!target) return;
    state.selectedId = target.id;
    updateStageVisibility();
    syncInspectorFromSettings(target.settings);
    renderFilmstrip();

    const needsEncode = !target.rendered || target.rendered.key !== settingsFingerprint(target.settings);
    if (needsEncode) {
      schedulePreviewEncode(true);
    } else {
      renderItemToCanvas(els.previewCanvas, target.img, target.settings);
      updateMetricsUI(target);
    }
  }

  function moveItem(index, delta) {
    const nextIdx = index + delta;
    if (nextIdx < 0 || nextIdx >= state.items.length) return;
    const moved = state.items.splice(index, 1)[0];
    state.items.splice(nextIdx, 0, moved);
    updateStageVisibility();
    renderFilmstrip();
  }

  function removeItem(id) {
    const idx = state.items.findIndex((it) => it.id === id);
    if (idx === -1) return;
    const removed = state.items.splice(idx, 1)[0];
    if (removed.objectUrl) URL.revokeObjectURL(removed.objectUrl);

    if (state.selectedId === id) {
      const next = state.items[Math.min(idx, state.items.length - 1)] || null;
      state.selectedId = next ? next.id : null;
    }

    updateCountStatus();
    updateStageVisibility();
    renderFilmstrip();

    if (state.selectedId) {
      selectItem(state.selectedId);
    } else {
      syncInspectorFromSettings(state.templateSettings);
    }
  }

  function clearAllItems() {
    for (const item of state.items) {
      if (item.objectUrl) URL.revokeObjectURL(item.objectUrl);
    }
    state.items = [];
    state.selectedId = null;
    updateCountStatus();
    updateStageVisibility();
    renderFilmstrip();
    syncInspectorFromSettings(state.templateSettings);
    showToast("已清空全部截图");
  }

  // =========================================================================
  // File Loading & Batch Import
  // =========================================================================

  function loadImageFile(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => resolve({ img, url });
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("无法读取图片: " + file.name));
      };
      img.src = url;
    });
  }

  async function importFiles(fileList) {
    const incoming = Array.from(fileList || []).filter((f) => f && f.type && f.type.startsWith("image/"));
    if (!incoming.length) {
      showToast("未检测到支持的图片文件", "warn");
      return;
    }

    const remaining = MAX_ITEMS - state.items.length;
    if (remaining <= 0) {
      showToast("已达到上限 10 张，请先删除部分截图再导入", "warn");
      return;
    }

    const slice = incoming.slice(0, remaining);
    const skipped = incoming.length - slice.length;
    let addedCount = 0;
    let firstAddedId = null;

    for (const file of slice) {
      try {
        const { img, url } = await loadImageFile(file);
        const item = {
          id: "img-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8),
          name: file.name || "pasted-image.png",
          origSize: file.size || 0,
          origWidth: img.naturalWidth,
          origHeight: img.naturalHeight,
          objectUrl: url,
          img,
          settings: { ...state.templateSettings },
          rendered: null,
        };
        state.items.push(item);
        if (!firstAddedId) firstAddedId = item.id;
        addedCount++;
      } catch (err) {
        // Skip unreadable image silently and report after loop
      }
    }

    if (addedCount === 0) {
      showToast("图片读取失败，请检查文件是否损坏", "warn");
      return;
    }

    updateCountStatus();
    if (!state.selectedId && firstAddedId) {
      selectItem(firstAddedId);
    } else {
      updateStageVisibility();
      renderFilmstrip();
      const offscreen = document.createElement("canvas");
      for (const it of state.items) {
        if (!it.rendered && it.id !== state.selectedId) {
          await renderAndEncodeItem(it, offscreen);
        }
      }
      renderFilmstrip();
    }

    if (skipped > 0) {
      showToast("已导入 " + addedCount + " 张，超出 10 张上限的 " + skipped + " 张已忽略", "warn");
    } else {
      showToast("已导入 " + addedCount + " 张截图", "pass");
    }
  }

  // =========================================================================
  // Batch Apply & Export Flows
  // =========================================================================

  async function applyCurrentToAll() {
    const current = getSelectedItem();
    if (!current || state.items.length < 2) return;

    const src = current.settings;
    els.applyAllBtn.disabled = true;
    els.applyAllBtn.textContent = "正在批量应用…";

    const offscreen = document.createElement("canvas");
    for (const item of state.items) {
      if (item.id === current.id) continue;
      item.settings = {
        ...item.settings,
        width: src.width,
        height: src.height,
        ratioW: src.ratioW,
        ratioH: src.ratioH,
        lockRatio: src.lockRatio,
        zoom: src.zoom,
        crop: src.crop ? { ...src.crop } : null,
        format: src.format,
        targetEnabled: src.targetEnabled,
        targetValue: src.targetValue,
        targetUnit: src.targetUnit,
        qualityMode: src.qualityMode,
        quality: src.quality,
        downscale: src.downscale,
        fitMode: src.fitMode,
        bgColor: src.bgColor,
        padding: src.padding,
        radius: src.radius,
        shadow: src.shadow,
        offsetX: src.offsetX,
        offsetY: src.offsetY,
        posterEnabled: src.posterEnabled,
        posterTitle: item.settings.posterTitle || src.posterTitle,
        posterSubtitle: item.settings.posterSubtitle || src.posterSubtitle,
      };
      await renderAndEncodeItem(item, offscreen);
    }

    renderFilmstrip();
    els.applyAllBtn.textContent = "应用当前参数到全部图片";
    updateCountStatus();
    showToast("已将当前参数应用到全部 " + state.items.length + " 张图片", "pass");
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function getOutputFilename(item, index) {
    const r = item.rendered;
    const w = r ? r.width : item.settings.width;
    const h = r ? r.height : item.settings.height;
    const ext = item.settings.format;
    return "screenshot-" + pad2(index + 1) + "-" + w + "x" + h + "." + ext;
  }

  async function ensureItemRendered(item, offscreen) {
    const fp = settingsFingerprint(item.settings);
    if (!item.rendered || !item.rendered.blob || item.rendered.key !== fp) {
      await renderAndEncodeItem(item, offscreen);
    }
    return item.rendered;
  }

  async function exportSingleCurrent() {
    const item = getSelectedItem();
    if (!item || state.exporting) return;
    const idx = state.items.findIndex((it) => it.id === item.id);
    const offscreen = document.createElement("canvas");
    const rendered = await ensureItemRendered(item, offscreen);
    const filename = getOutputFilename(item, idx);
    triggerDownload(rendered.blob, filename);
    showToast("已下载 " + filename, "pass");
  }

  async function exportAllZip() {
    if (!state.items.length || state.exporting) return;
    state.exporting = true;
    updateCountStatus();

    const offscreen = document.createElement("canvas");
    const entries = [];
    let nonCompliantCount = 0;

    try {
      for (let i = 0; i < state.items.length; i++) {
        els.exportZipLabel.textContent = "正在打包 (" + (i + 1) + "/" + state.items.length + ")…";
        const item = state.items[i];
        const rendered = await ensureItemRendered(item, offscreen);
        if (!rendered.compliant) nonCompliantCount++;
        const buf = await rendered.blob.arrayBuffer();
        entries.push({
          name: getOutputFilename(item, i),
          data: new Uint8Array(buf),
        });
      }

      const zipBytes = buildZipBytes(entries);
      const zipBlob = new Blob([zipBytes], { type: "application/zip" });
      const firstR = state.items[0].rendered;
      const zipName = firstR
        ? "screenshots-" + firstR.width + "x" + firstR.height + ".zip"
        : "screenshots.zip";
      triggerDownload(zipBlob, zipName);

      if (nonCompliantCount > 0) {
        showToast("已打包下载 ZIP，但有 " + nonCompliantCount + " 张未满足当前设置请注意检查", "warn");
      } else {
        showToast("已成功打包下载 " + entries.length + " 张截图 ZIP", "pass");
      }
    } catch (err) {
      showToast("ZIP 打包失败，可尝试「逐张导出全部」", "warn");
    } finally {
      state.exporting = false;
      renderFilmstrip();
      updateCountStatus();
    }
  }

  async function exportAllSequential() {
    if (!state.items.length || state.exporting) return;
    state.exporting = true;
    updateCountStatus();

    const offscreen = document.createElement("canvas");
    try {
      for (let i = 0; i < state.items.length; i++) {
        const item = state.items[i];
        const rendered = await ensureItemRendered(item, offscreen);
        triggerDownload(rendered.blob, getOutputFilename(item, i));
        await new Promise((r) => window.setTimeout(r, 240));
      }
      showToast("已逐张导出全部 " + state.items.length + " 张截图", "pass");
    } catch (err) {
      showToast("逐张导出过程中发生错误", "warn");
    } finally {
      state.exporting = false;
      updateCountStatus();
    }
  }

  // =========================================================================
  // Crop Editor — interactive region select (drag / move / resize handles)
  // =========================================================================

  const cropState = {
    open: false,
    img: null, // source image element
    imgW: 0,
    imgH: 0,
    rect: { x: 0, y: 0, w: 0, h: 0 }, // in source-image pixels
    drag: null, // { mode, startPxX, startPxY, orig }
  };

  function cropRectFromSettings(item) {
    // null = no crop yet (editor starts empty: drag to draw a new box)
    return normalizeCrop(item.settings.crop, item.origWidth, item.origHeight);
  }

  function openCropEditor() {
    const item = getSelectedItem();
    if (!item || cropState.open) return;
    cropState.open = true;
    cropState.img = item.img;
    cropState.imgW = item.origWidth;
    cropState.imgH = item.origHeight;
    cropState.rect = cropRectFromSettings(item);

    const c = els.cropSourceCanvas;
    c.width = cropState.imgW;
    c.height = cropState.imgH;
    c.getContext("2d").drawImage(item.img, 0, 0);

    els.cropEditor.dataset.open = "true";
    els.cropModeBtn.setAttribute("aria-pressed", "true");
    requestAnimationFrame(() => {
      layoutCropEditor();
      updateCropBoxUI();
    });
  }

  function closeCropEditor(applied) {
    if (!cropState.open) return;
    cropState.open = false;
    cropState.drag = null;
    els.cropEditor.dataset.open = "false";
    const item = getSelectedItem();
    els.cropModeBtn.setAttribute("aria-pressed", item && item.settings.crop ? "true" : "false");
    if (applied) {
      showToast("已应用裁剪 " + cropState.rect.w + " × " + cropState.rect.h, "pass");
    }
  }

  function applyCropRect() {
    const item = getSelectedItem();
    if (!item) return;
    const r = cropState.rect && cropState.rect.w > 0 && cropState.rect.h > 0
      ? normalizeCrop(cropState.rect, cropState.imgW, cropState.imgH)
      : null;
    const full = !r || (r.x === 0 && r.y === 0 && r.w === cropState.imgW && r.h === cropState.imgH);
    item.settings.crop = full ? null : r;
    state.templateSettings.crop = item.settings.crop;
    closeCropEditor(true);
    syncInspectorFromSettings(item.settings);
    schedulePreviewEncode(true);
  }

  function layoutCropEditor() {
    if (!cropState.open) return;
    const wrap = els.cropCanvasWrap;
    const stage = els.previewStage;
    const availW = Math.max(160, stage.clientWidth - 8);
    const availH = Math.max(200, stage.clientHeight - 8);
    const k = Math.min(availW / cropState.imgW, availH / cropState.imgH, 1);
    const dispW = Math.max(80, Math.round(cropState.imgW * k));
    const dispH = Math.max(80, Math.round(cropState.imgH * k));
    wrap.style.width = dispW + "px";
    wrap.style.height = dispH + "px";
    wrap.dataset.scale = String(dispW / cropState.imgW);
  }

  function updateCropBoxUI() {
    if (!cropState.open) return;
    const k = Number(els.cropCanvasWrap.dataset.scale) || 1;
    const r = cropState.rect;
    if (!r || !(r.w > 0) || !(r.h > 0)) {
      // no selection yet: hide box & shade, badge shows full size hint
      els.cropBox.style.display = "none";
      els.cropShade.style.clipPath = "inset(0 0 100% 0)";
      els.cropSizeBadge.textContent = "拖拽框选保留范围";
      return;
    }
    els.cropBox.style.display = "block";
    els.cropBox.style.left = r.x * k + "px";
    els.cropBox.style.top = r.y * k + "px";
    els.cropBox.style.width = r.w * k + "px";
    els.cropBox.style.height = r.h * k + "px";
    els.cropSizeBadge.textContent = Math.round(r.w) + " × " + Math.round(r.h);
    // Dim everything outside the crop window (percentages of displayed size)
    const left = (r.x / cropState.imgW) * 100;
    const top = (r.y / cropState.imgH) * 100;
    const right = ((cropState.imgW - (r.x + r.w)) / cropState.imgW) * 100;
    const bottom = ((cropState.imgH - (r.y + r.h)) / cropState.imgH) * 100;
    els.cropShade.style.clipPath =
      "inset(" + top + "% " + right + "% " + bottom + "% " + left + "%)";
  }

  function cropPointFromEvent(e) {
    const wrap = els.cropCanvasWrap;
    const rect = wrap.getBoundingClientRect();
    const k = Number(wrap.dataset.scale) || 1;
    return {
      x: clamp((e.clientX - rect.left) / k, 0, cropState.imgW),
      y: clamp((e.clientY - rect.top) / k, 0, cropState.imgH),
    };
  }

  const CROP_MIN_PX = 8; // minimum crop side in source pixels

  function cropHitTest(p) {
    const r = cropState.rect;
    if (!r || !(r.w > 0) || !(r.h > 0)) return "new";
    const k = Number(els.cropCanvasWrap.dataset.scale) || 1;
    const tol = 12 / k; // 12 css px tolerance
    const nearL = Math.abs(p.x - r.x) <= tol;
    const nearR = Math.abs(p.x - (r.x + r.w)) <= tol;
    const nearT = Math.abs(p.y - r.y) <= tol;
    const nearB = Math.abs(p.y - (r.y + r.h)) <= tol;
    if (nearT && nearL) return "nw";
    if (nearT && nearR) return "ne";
    if (nearB && nearL) return "sw";
    if (nearB && nearR) return "se";
    if (nearT) return "n";
    if (nearB) return "s";
    if (nearL) return "w";
    if (nearR) return "e";
    if (p.x > r.x && p.x < r.x + r.w && p.y > r.y && p.y < r.y + r.h) return "move";
    return "new";
  }

  function cropCursorFor(mode) {
    switch (mode) {
      case "nw": case "se": return "nwse-resize";
      case "ne": case "sw": return "nesw-resize";
      case "n": case "s": return "ns-resize";
      case "e": case "w": return "ew-resize";
      case "move": return "move";
      default: return "crosshair";
    }
  }

  function cropDragMove(e) {
    if (!cropState.drag) return;
    e.preventDefault();
    const d = cropState.drag;
    const p = cropPointFromEvent(e);
    const imgW = cropState.imgW;
    const imgH = cropState.imgH;

    if (d.mode === "move") {
      const nx = clamp(d.orig.x + (p.x - d.startX), 0, imgW - d.orig.w);
      const ny = clamp(d.orig.y + (p.y - d.startY), 0, imgH - d.orig.h);
      cropState.rect = { x: nx, y: ny, w: d.orig.w, h: d.orig.h };
    } else if (d.mode === "new") {
      const x1 = clamp(Math.min(d.startX, p.x), 0, imgW);
      const y1 = clamp(Math.min(d.startY, p.y), 0, imgH);
      const x2 = clamp(Math.max(d.startX, p.x), 0, imgW);
      const y2 = clamp(Math.max(d.startY, p.y), 0, imgH);
      cropState.rect = {
        x: x1,
        y: y1,
        w: Math.max(CROP_MIN_PX, x2 - x1),
        h: Math.max(CROP_MIN_PX, y2 - y1),
      };
    } else {
      // resize handles: adjust the edges named by the mode
      let { x, y, w, h } = d.orig;
      let x2 = x + w;
      let y2 = y + h;
      if (d.mode.indexOf("w") !== -1) x = clamp(p.x, 0, x2 - CROP_MIN_PX);
      if (d.mode.indexOf("e") !== -1) x2 = clamp(p.x, x + CROP_MIN_PX, imgW);
      if (d.mode.indexOf("n") !== -1) y = clamp(p.y, 0, y2 - CROP_MIN_PX);
      if (d.mode.indexOf("s") !== -1) y2 = clamp(p.y, y + CROP_MIN_PX, imgH);
      cropState.rect = { x, y, w: x2 - x, h: y2 - y };
    }
    updateCropBoxUI();
  }

  function cropDragEnd() {
    if (!cropState.drag) return;
    cropState.drag = null;
    els.cropCanvasWrap.style.cursor = "crosshair";
  }

  function wireCropEditor() {
    els.cropModeBtn.addEventListener("click", () => {
      if (cropState.open) {
        closeCropEditor(false);
      } else {
        openCropEditor();
      }
    });

    els.cropApplyBtn.addEventListener("click", applyCropRect);
    els.cropCancelBtn.addEventListener("click", () => closeCropEditor(false));
    els.cropResetBtn.addEventListener("click", () => {
      cropState.rect = { x: 0, y: 0, w: cropState.imgW, h: cropState.imgH };
      updateCropBoxUI();
    });

    const wrap = els.cropCanvasWrap;

    wrap.addEventListener("pointerdown", (e) => {
      if (!cropState.open || e.button !== 0) return;
      const p = cropPointFromEvent(e);
      const mode = cropHitTest(p);
      cropState.drag = { mode, startX: p.x, startY: p.y, orig: { ...cropState.rect } };
      wrap.style.cursor = cropCursorFor(mode);
      wrap.setPointerCapture(e.pointerId);
      if (mode === "new") {
        cropState.rect = { x: p.x, y: p.y, w: CROP_MIN_PX, h: CROP_MIN_PX };
        updateCropBoxUI();
      }
      e.preventDefault();
    });

    wrap.addEventListener("pointermove", (e) => {
      if (!cropState.open) return;
      if (!cropState.drag) {
        const p = cropPointFromEvent(e);
        wrap.style.cursor = cropCursorFor(cropHitTest(p));
        return;
      }
      cropDragMove(e);
    });

    wrap.addEventListener("pointerup", cropDragEnd);
    wrap.addEventListener("pointercancel", cropDragEnd);

    // Keyboard: Enter applies, Escape cancels while the editor is open
    window.addEventListener("keydown", (e) => {
      if (!cropState.open) return;
      if (e.key === "Enter") {
        e.preventDefault();
        applyCropRect();
      } else if (e.key === "Escape") {
        e.preventDefault();
        closeCropEditor(false);
      }
    });

    window.addEventListener("resize", () => {
      if (cropState.open) {
        layoutCropEditor();
        updateCropBoxUI();
      }
    });
  }

  // =========================================================================
  // Theme & Event Wiring
  // =========================================================================

  function toggleTheme() {
    const isDark = document.documentElement.dataset.theme === "dark";
    const next = isDark ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("agss-theme", next);
    } catch (e) {}
  }

  function wireEvents() {
    qualityModeControl = initSegmentedControl(els.qualityModeSegmented, (val) => {
      updateSelectedSetting("qualityMode", val, true);
    });
    fitControl = initSegmentedControl(els.fitSegmented, (val) => {
      updateSelectedSetting("fitMode", val, true);
    });

    els.themeToggle.addEventListener("click", toggleTheme);

    const openPicker = () => {
      els.fileInput.value = "";
      els.fileInput.click();
    };
    els.emptyUploadBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      openPicker();
    });
    els.emptyDropzone.addEventListener("click", openPicker);
    els.emptyDropzone.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openPicker();
      }
    });
    els.addMoreTopBtn.addEventListener("click", openPicker);
    els.addMoreBtn.addEventListener("click", openPicker);
    els.clearAllBtn.addEventListener("click", clearAllItems);

    els.fileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length) {
        importFiles(e.target.files);
      }
    });

    // Global drag & drop
    window.addEventListener("dragenter", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
      state.dragDepth++;
      els.dragOverlay.dataset.open = "true";
      els.dragOverlay.setAttribute("aria-hidden", "false");
    });

    window.addEventListener("dragover", (e) => {
      if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes("Files")) return;
      e.preventDefault();
    });

    window.addEventListener("dragleave", (e) => {
      if (state.dragDepth <= 0) return;
      e.preventDefault();
      state.dragDepth--;
      if (state.dragDepth === 0) {
        els.dragOverlay.dataset.open = "false";
        els.dragOverlay.setAttribute("aria-hidden", "true");
      }
    });

    window.addEventListener("drop", (e) => {
      e.preventDefault();
      state.dragDepth = 0;
      els.dragOverlay.dataset.open = "false";
      els.dragOverlay.setAttribute("aria-hidden", "true");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        importFiles(e.dataTransfer.files);
      }
    });

    // Clipboard paste (Ctrl+V / Cmd+V)
    window.addEventListener("paste", (e) => {
      const items = e.clipboardData && e.clipboardData.items;
      if (!items) return;
      const imageFiles = [];
      for (const item of items) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length) {
        e.preventDefault();
        importFiles(imageFiles);
      }
    });

    // Keyboard navigation between screenshots
    window.addEventListener("keydown", (e) => {
      const tag = document.activeElement && document.activeElement.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!state.items.length || !state.selectedId) return;
      const idx = state.items.findIndex((it) => it.id === state.selectedId);
      if (e.key === "ArrowLeft" && idx > 0) {
        e.preventDefault();
        selectItem(state.items[idx - 1].id);
      } else if (e.key === "ArrowRight" && idx < state.items.length - 1) {
        e.preventDefault();
        selectItem(state.items[idx + 1].id);
      }
    });

    // ----- Size section -----
    els.resPresetSelect.addEventListener("change", (e) => {
      const val = e.target.value;
      if (!val) return;
      const parts = val.split("x");
      const w = parseInt(parts[0], 10);
      const h = parseInt(parts[1], 10);
      if (!(w > 0 && h > 0)) return;
      const r = PRESET_RATIOS[val];
      const item = getSelectedItem();
      const s = item ? item.settings : state.templateSettings;
      if (r) {
        s.ratioW = r[0];
        s.ratioH = r[1];
        state.templateSettings.ratioW = r[0];
        state.templateSettings.ratioH = r[1];
      } else {
        const g = gcd(w, h);
        s.ratioW = w / g;
        s.ratioH = h / g;
        state.templateSettings.ratioW = s.ratioW;
        state.templateSettings.ratioH = s.ratioH;
      }
      applySize(w, h, true);
    });

    els.aspectChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        applyRatio(Number(chip.dataset.rw), Number(chip.dataset.rh));
      });
    });

    els.aspectOriginalBtn.addEventListener("click", () => {
      const item = getSelectedItem();
      if (!item) return;
      const w = item.origWidth;
      const h = item.origHeight;
      if (!(w > 0 && h > 0)) return;
      const g = gcd(w, h);
      applyRatio(w / g, h / g);
      showToast("已匹配原图比例 " + (w / g) + " : " + (h / g), "pass");
    });

    const onRatioInput = () => {
      const rw = parseFloat(els.ratioWInput.value);
      const rh = parseFloat(els.ratioHInput.value);
      if (!(rw > 0) || !(rh > 0)) {
        syncInspectorFromSettings(getActiveSettings());
        return;
      }
      // Changing the aspect ratio is an explicit shape choice: always re-fit the
      // output size to the new ratio (keeping current width as the anchor).
      applyRatio(rw, rh);
    };
    els.ratioWInput.addEventListener("change", onRatioInput);
    els.ratioHInput.addEventListener("change", onRatioInput);

    els.widthInput.addEventListener("input", (e) => {
      const w = parseInt(e.target.value, 10);
      if (!Number.isFinite(w) || w <= 0) return;
      const item = getSelectedItem();
      const s = item ? item.settings : state.templateSettings;
      let h = s.height;
      if (s.lockRatio && s.ratioW > 0) h = Math.round((w * s.ratioH) / s.ratioW);
      applySize(w, h, false);
    });
    els.widthInput.addEventListener("change", (e) => {
      const w = parseInt(e.target.value, 10);
      if (!Number.isFinite(w) || w <= 0) {
        syncInspectorFromSettings(getActiveSettings());
        return;
      }
      applySize(getActiveSettings().width, getActiveSettings().height, true);
    });

    els.heightInput.addEventListener("input", (e) => {
      const h = parseInt(e.target.value, 10);
      if (!Number.isFinite(h) || h <= 0) return;
      const item = getSelectedItem();
      const s = item ? item.settings : state.templateSettings;
      let w = s.width;
      if (s.lockRatio && s.ratioH > 0) w = Math.round((h * s.ratioW) / s.ratioH);
      applySize(w, h, false);
    });
    els.heightInput.addEventListener("change", (e) => {
      const h = parseInt(e.target.value, 10);
      if (!Number.isFinite(h) || h <= 0) {
        syncInspectorFromSettings(getActiveSettings());
        return;
      }
      applySize(getActiveSettings().width, getActiveSettings().height, true);
    });

    els.lockRatioToggle.addEventListener("click", () => {
      const cur = getActiveSettings().lockRatio;
      updateSelectedSetting("lockRatio", !cur, false);
    });

    // ----- Image edit: zoom & crop -----
    els.zoomRange.addEventListener("input", (e) => {
      updateSelectedSetting("zoom", Number(e.target.value), false);
    });
    els.zoomRange.addEventListener("change", (e) => {
      updateSelectedSetting("zoom", Number(e.target.value), true);
    });
    els.zoomInput.addEventListener("change", (e) => {
      const v = clamp(Math.round(Number(e.target.value) || 100), 10, 400);
      updateSelectedSetting("zoom", v, true);
    });

    const onCropInputs = (immediate) => {
      const item = getSelectedItem();
      if (!item) return;
      const x = els.cropXInput.value.trim();
      const y = els.cropYInput.value.trim();
      const w = els.cropWInput.value.trim();
      const h = els.cropHInput.value.trim();
      if (!x && !y && !w && !h) {
        // all cleared -> remove crop
        if (item.settings.crop) {
          item.settings.crop = null;
          state.templateSettings.crop = null;
          syncInspectorFromSettings(item.settings);
          schedulePreviewEncode(immediate);
        }
        return;
      }
      const W = item.origWidth;
      const H = item.origHeight;
      const cx = x === "" ? 0 : clamp(Math.round(Number(x)) || 0, 0, W - 1);
      const cy = y === "" ? 0 : clamp(Math.round(Number(y)) || 0, 0, H - 1);
      const cw = w === "" ? W - cx : clamp(Math.round(Number(w)) || 1, 1, W - cx);
      const ch = h === "" ? H - cy : clamp(Math.round(Number(h)) || 1, 1, H - cy);
      const rect = normalizeCrop({ x: cx, y: cy, w: cw, h: ch }, W, H);
      item.settings.crop = rect;
      state.templateSettings.crop = rect;
      syncInspectorFromSettings(item.settings);
      schedulePreviewEncode(immediate);
    };
    [els.cropXInput, els.cropYInput, els.cropWInput, els.cropHInput].forEach((input) => {
      input.addEventListener("input", () => onCropInputs(false));
      input.addEventListener("change", () => onCropInputs(true));
    });

    els.cropClearBtn.addEventListener("click", () => {
      const item = getSelectedItem();
      if (!item) return;
      item.settings.crop = null;
      state.templateSettings.crop = null;
      syncInspectorFromSettings(item.settings);
      schedulePreviewEncode(true);
      showToast("已清除裁剪，恢复完整原图", "pass");
    });

    wireCropEditor();

    // ----- Format & volume -----
    els.formatChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        updateSelectedSetting("format", chip.dataset.format, true);
      });
    });

    els.targetToggle.addEventListener("click", () => {
      const cur = getActiveSettings().targetEnabled;
      updateSelectedSetting("targetEnabled", !cur, true);
    });

    const onTargetValue = (immediate) => {
      const v = parseFloat(els.targetValueInput.value);
      if (!Number.isFinite(v) || v <= 0) return;
      updateSelectedSetting("targetValue", v, immediate);
    };
    els.targetValueInput.addEventListener("input", () => onTargetValue(false));
    els.targetValueInput.addEventListener("change", () => onTargetValue(true));

    els.targetUnitSelect.addEventListener("change", (e) => {
      updateSelectedSetting("targetUnit", e.target.value, true);
    });

    els.targetQuickChips.forEach((chip) => {
      chip.addEventListener("click", () => {
        const kb = Number(chip.dataset.kb);
        const item = getSelectedItem();
        const s = item ? item.settings : state.templateSettings;
        if (kb >= 1024) {
          s.targetUnit = "MB";
          s.targetValue = Math.round((kb / 1024) * 100) / 100;
        } else {
          s.targetUnit = "KB";
          s.targetValue = kb;
        }
        s.targetEnabled = true;
        state.templateSettings.targetEnabled = true;
        state.templateSettings.targetUnit = s.targetUnit;
        state.templateSettings.targetValue = s.targetValue;
        if (item) {
          syncInspectorFromSettings(item.settings);
          schedulePreviewEncode(true);
        } else {
          syncInspectorFromSettings(state.templateSettings);
        }
      });
    });

    els.qualityRange.addEventListener("input", (e) => {
      updateSelectedSetting("quality", Number(e.target.value), false);
    });
    els.qualityRange.addEventListener("change", (e) => {
      updateSelectedSetting("quality", Number(e.target.value), true);
    });

    els.qualityInput.addEventListener("change", (e) => {
      const v = clamp(Number(e.target.value) || 92, 1, 100);
      updateSelectedSetting("quality", v, true);
    });

    els.downscaleToggle.addEventListener("click", () => {
      const cur = getActiveSettings().downscale;
      updateSelectedSetting("downscale", !cur, true);
    });

    // ----- Fit -----
    els.swatchBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        updateSelectedSetting("bgColor", btn.dataset.color, false);
      });
    });

    els.bgColorPicker.addEventListener("input", (e) => {
      updateSelectedSetting("bgColor", e.target.value, false);
    });

    els.paddingRange.addEventListener("input", (e) => {
      updateSelectedSetting("padding", Number(e.target.value), false);
    });

    els.radiusRange.addEventListener("input", (e) => {
      updateSelectedSetting("radius", Number(e.target.value), false);
    });

    els.shadowToggle.addEventListener("click", () => {
      const cur = getActiveSettings().shadow;
      updateSelectedSetting("shadow", !cur, false);
    });

    els.offsetXRange.addEventListener("input", (e) => {
      updateSelectedSetting("offsetX", Number(e.target.value), false);
    });

    els.offsetYRange.addEventListener("input", (e) => {
      updateSelectedSetting("offsetY", Number(e.target.value), false);
    });

    els.resetOffsetBtn.addEventListener("click", () => {
      const s = getActiveSettings();
      s.offsetX = 0;
      s.offsetY = 0;
      state.templateSettings.offsetX = 0;
      state.templateSettings.offsetY = 0;
      syncInspectorFromSettings(s);
      schedulePreviewEncode(false);
    });

    // ----- Poster -----
    els.posterToggle.addEventListener("click", () => {
      const cur = getActiveSettings().posterEnabled;
      updateSelectedSetting("posterEnabled", !cur, false);
    });

    els.posterTitleInput.addEventListener("input", (e) => {
      updateSelectedSetting("posterTitle", e.target.value, false);
    });

    els.posterSubtitleInput.addEventListener("input", (e) => {
      updateSelectedSetting("posterSubtitle", e.target.value, false);
    });

    // ----- Batch apply & Export -----
    els.applyAllBtn.addEventListener("click", applyCurrentToAll);
    els.exportZipBtn.addEventListener("click", exportAllZip);
    els.exportSingleBtn.addEventListener("click", exportSingleCurrent);
    els.exportSequentialBtn.addEventListener("click", exportAllSequential);
  }

  // =========================================================================
  // Runtime format capability detection
  // =========================================================================

  function detectEncodeSupport() {
    const c = document.createElement("canvas");
    c.width = 2;
    c.height = 2;
    c.getContext("2d").fillRect(0, 0, 2, 2);
    const probe = (mime) => {
      try {
        return c.toDataURL(mime, 0.8).indexOf("data:" + mime) === 0;
      } catch (e) {
        return false;
      }
    };
    const support = {
      png: probe("image/png"),
      jpg: probe("image/jpeg"),
      jpeg: probe("image/jpeg"),
      webp: probe("image/webp"),
      avif: probe("image/avif"),
      bmp: true,
    };
    els.formatChips.forEach((chip) => {
      if (!support[chip.dataset.format]) {
        chip.hidden = true;
        chip.disabled = true;
      }
    });
    return support;
  }

  // Expose internals for automated verification if running in test harness
  if (typeof window !== "undefined") {
    window.__AGSS_TEST__ = { buildZipBytes, crc32, encodeWithSettings, canvasToBmpBlob };
  }

  // Initialize
  wireEvents();
  detectEncodeSupport();
  syncInspectorFromSettings(state.templateSettings);
  updateCountStatus();
  updateStageVisibility();
  renderFilmstrip();
})();
