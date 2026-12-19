/* ==========================================================================
   AppGallery Screenshot Studio — Core Application
   Zero-dependency, pure client-side 9:16 screenshot processor + ZIP packager.
   ========================================================================== */

(function () {
  "use strict";

  const MAX_ITEMS = 10;
  const MIN_RECOMMENDED = 3;

  const LIMITS = {
    png: 5 * 1024 * 1024,
    jpg: 5 * 1024 * 1024,
    jpeg: 5 * 1024 * 1024,
    webp: 200 * 1024,
  };

  const MIME_MAP = {
    png: "image/png",
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    webp: "image/webp",
  };

  const FORMAT_HINTS = {
    png: "无损格式，上限 5 MB；若超出可一键切换 JPG 或 WEBP。",
    jpg: "上限 5 MB，已启用自动二分画质压缩，确保严格合规。",
    jpeg: "上限 5 MB，已启用自动二分画质压缩，确保严格合规。",
    webp: "上限 200 KB，已启用自动二分画质压缩，优先保证 200 KB 内最高清晰度。",
  };

  const DEFAULT_SETTINGS = {
    resolution: "1080x1920",
    format: "png",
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

    resSegmented: document.getElementById("resSegmented"),
    formatSegmented: document.getElementById("formatSegmented"),
    formatHint: document.getElementById("formatHint"),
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

  function parseResolution(resStr) {
    const parts = resStr.split("x");
    return {
      width: Number(parts[0]) || 1080,
      height: Number(parts[1]) || 1920,
    };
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

  function settingsFingerprint(s) {
    return JSON.stringify([
      s.resolution,
      s.format,
      s.fitMode,
      s.bgColor,
      s.padding,
      s.radius,
      s.shadow,
      s.offsetX,
      s.offsetY,
      s.posterEnabled,
      s.posterTitle,
      s.posterSubtitle,
    ]);
  }

  function hexToRgb(hex) {
    const clean = String(hex || "#F5F5F7").replace("#", "");
    const full = clean.length === 3
      ? clean.split("").map((c) => c + c).join("")
      : clean.padEnd(6, "0").slice(0, 6);
    const num = parseInt(full, 16);
    return {
      r: (num >> 16) & 255,
      g: (num >> 8) & 255,
      b: num & 255,
    };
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

  /**
   * Build a standard PKZIP archive (STORE method) from [{ name: string, data: Uint8Array }]
   * @param {Array<{ name: string, data: Uint8Array }>} entries
   * @returns {Uint8Array}
   */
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

      // Local File Header (30 bytes + filename)
      const localHeader = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true); // signature
      lv.setUint16(4, 20, true);         // version needed (2.0)
      lv.setUint16(6, 0x0800, true);     // UTF-8 filename flag
      lv.setUint16(8, 0, true);          // compression method: STORE
      lv.setUint16(10, dosTime, true);
      lv.setUint16(12, dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);         // extra field length
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      // Central Directory Header (46 bytes + filename)
      const centralHeader = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true); // signature
      cv.setUint16(4, 20, true);         // version made by
      cv.setUint16(6, 20, true);         // version needed
      cv.setUint16(8, 0x0800, true);     // UTF-8 flag
      cv.setUint16(10, 0, true);         // STORE
      cv.setUint16(12, dosTime, true);
      cv.setUint16(14, dosDate, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);         // extra length
      cv.setUint16(32, 0, true);         // comment length
      cv.setUint16(34, 0, true);         // disk number
      cv.setUint16(36, 0, true);         // internal attrs
      cv.setUint32(38, 0, true);         // external attrs
      cv.setUint32(42, offset, true);    // local header offset
      centralHeader.set(nameBytes, 46);

      centralParts.push(centralHeader);
      offset += localHeader.length + data.length;
    }

    const centralOffset = offset;
    let centralSize = 0;
    for (const part of centralParts) centralSize += part.length;

    // End of Central Directory Record (22 bytes)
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
  // Canvas Rendering Engine (9:16 Exact)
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
          // Last line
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
    const smallH = 96;
    const midW = 135;
    const midH = 240;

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
    // Subtle dark scrim for crisp visual hierarchy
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

  function renderItemToCanvas(canvas, img, settings) {
    const { width: W, height: H } = parseResolution(settings.resolution);
    if (canvas.width !== W || canvas.height !== H) {
      canvas.width = W;
      canvas.height = H;
    }
    const ctx = canvas.getContext("2d");
    const scale = W / 1080;
    const imgW = img.naturalWidth || img.width;
    const imgH = img.naturalHeight || img.height;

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
      ctx.drawImage(img, dx, dy, dw, dh);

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

    // Poster copy area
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

    // Soft layered drop shadow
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

    // Clipped foreground screenshot
    ctx.save();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.clip();
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();

    // Crisp 1px hairline border for optical separation
    ctx.save();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, radius);
    ctx.lineWidth = Math.max(1, 1.5 * scale);
    ctx.strokeStyle = lightBg ? "rgba(0, 0, 0, 0.08)" : "rgba(255, 255, 255, 0.14)";
    ctx.stroke();
    ctx.restore();

    ctx.restore();
  }

  // =========================================================================
  // Spec Compliance & Binary-Search Auto-Compression Engine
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

  async function encodeCompliantBlob(canvas, format) {
    const mime = MIME_MAP[format] || "image/png";
    const limit = LIMITS[format] || LIMITS.png;

    if (format === "png") {
      const blob = await canvasToBlob(canvas, mime);
      const ok = blob.size <= limit;
      return {
        blob,
        size: blob.size,
        quality: null,
        compliant: ok,
        reason: ok ? "" : "png-over-5mb",
      };
    }

    const initialQ = format === "webp" ? 0.88 : 0.92;
    const firstBlob = await canvasToBlob(canvas, mime, initialQ);

    if (format === "webp" && firstBlob.type !== "image/webp") {
      return {
        blob: firstBlob,
        size: firstBlob.size,
        quality: null,
        compliant: false,
        reason: "webp-unsupported",
      };
    }

    if (firstBlob.size <= limit) {
      return {
        blob: firstBlob,
        size: firstBlob.size,
        quality: initialQ,
        compliant: true,
        reason: "",
      };
    }

    // Binary search for highest quality that stays strictly <= limit
    let low = 0.05;
    let high = initialQ;
    let bestBlob = null;
    let bestQ = low;

    for (let iter = 0; iter < 9; iter++) {
      const mid = (low + high) / 2;
      const candidate = await canvasToBlob(canvas, mime, mid);
      if (candidate.size <= limit) {
        bestBlob = candidate;
        bestQ = mid;
        low = mid;
      } else {
        high = mid;
      }
      if (high - low < 0.012) break;
    }

    if (bestBlob) {
      return {
        blob: bestBlob,
        size: bestBlob.size,
        quality: bestQ,
        compliant: true,
        reason: "",
      };
    }

    const minBlob = await canvasToBlob(canvas, mime, 0.05);
    const minOk = minBlob.size <= limit;
    return {
      blob: minBlob,
      size: minBlob.size,
      quality: 0.05,
      compliant: minOk,
      reason: minOk ? "" : (format === "webp" ? "webp-over-200kb" : "lossy-over-limit"),
    };
  }

  function makeThumbDataUrl(sourceCanvas) {
    const tCanvas = document.createElement("canvas");
    tCanvas.width = 162;
    tCanvas.height = 288;
    const tCtx = tCanvas.getContext("2d");
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = "medium";
    tCtx.drawImage(sourceCanvas, 0, 0, tCanvas.width, tCanvas.height);
    return tCanvas.toDataURL("image/jpeg", 0.78);
  }

  async function renderAndEncodeItem(item, targetCanvas) {
    const canvas = targetCanvas || document.createElement("canvas");
    const s = item.settings;
    renderItemToCanvas(canvas, item.img, s);
    const encoded = await encodeCompliantBlob(canvas, s.format);
    const { width, height } = parseResolution(s.resolution);
    const thumbUrl = makeThumbDataUrl(canvas);

    item.rendered = {
      key: settingsFingerprint(s),
      blob: encoded.blob,
      size: encoded.size,
      width,
      height,
      quality: encoded.quality,
      compliant: encoded.compliant && width >= 1080 && height >= 1920 && width * 16 === height * 9,
      reason: encoded.reason,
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

  let resControl;
  let formatControl;
  let fitControl;

  function updateCountStatus() {
    const count = state.items.length;
    els.countPillText.textContent = "已上传 " + count + " / " + MAX_ITEMS + " 张";

    if (count === 0) {
      els.countPill.dataset.state = "neutral";
      els.filmstripHint.textContent = "请上传 3 ~ 10 张截图";
    } else if (count < MIN_RECOMMENDED) {
      els.countPill.dataset.state = "warn";
      els.filmstripHint.textContent = "还需至少 " + (MIN_RECOMMENDED - count) + " 张以达到 3~10 张规范";
    } else {
      els.countPill.dataset.state = "pass";
      els.filmstripHint.textContent = "数量已满足 3 ~ 10 张规范";
    }

    const hasItems = count > 0;
    els.clearAllBtn.disabled = !hasItems || state.exporting;
    els.applyAllBtn.disabled = count < 2 || state.exporting;
    els.exportZipBtn.disabled = !hasItems || state.exporting;
    els.exportSingleBtn.disabled = !hasItems || state.exporting;
    els.exportSequentialBtn.disabled = !hasItems || state.exporting;
    els.addMoreBtn.disabled = count >= MAX_ITEMS || state.exporting;
    els.addMoreTopBtn.disabled = count >= MAX_ITEMS || state.exporting;

    if (!state.exporting) {
      els.exportZipLabel.textContent = hasItems
        ? "打包下载 ZIP（" + count + " 张）"
        : "打包下载 ZIP";
    }
  }

  function syncInspectorFromSettings(s) {
    resControl.setValue(s.resolution, true);
    formatControl.setValue(s.format, true);
    fitControl.setValue(s.fitMode, true);

    els.formatHint.textContent = FORMAT_HINTS[s.format] || "";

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
      dot.title = item.rendered && !item.rendered.compliant ? "超出体积限制，请调整格式或分辨率" : "符合规范";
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
    const qText = r.quality !== null ? " · Q" + Math.round(r.quality * 100) : "";
    els.outStats.textContent =
      r.width + "×" + r.height + " · " + fmtLabel + " · " + formatBytes(r.size) + qText;

    if (r.compliant) {
      els.compliancePill.dataset.state = "pass";
      els.complianceText.textContent = "完全合规";
      els.warningBanner.hidden = true;
      return;
    }

    els.compliancePill.dataset.state = "warn";
    els.complianceText.textContent = "超出限制";
    els.warningBanner.hidden = false;
    els.warningActions.innerHTML = "";

    if (r.reason === "png-over-5mb") {
      els.warningText.textContent =
        "当前 PNG 体积为 " + formatBytes(r.size) + "，超过了 5 MB 限制。建议一键切换为 JPG（≤ 5 MB）或 WEBP（≤ 200 KB）。";

      const toJpg = document.createElement("button");
      toJpg.type = "button";
      toJpg.className = "btn btn-warn-action";
      toJpg.textContent = "一键切换 JPG";
      toJpg.addEventListener("click", () => updateSelectedSetting("format", "jpg"));

      const toWebp = document.createElement("button");
      toWebp.type = "button";
      toWebp.className = "btn btn-warn-action";
      toWebp.textContent = "一键切换 WEBP";
      toWebp.addEventListener("click", () => updateSelectedSetting("format", "webp"));

      els.warningActions.append(toJpg, toWebp);
    } else if (r.reason === "webp-over-200kb") {
      els.warningText.textContent =
        "该图片细节较复杂，WEBP 最低画质仍为 " + formatBytes(r.size) + "（超过 200 KB）。建议切换为 1080×1920 或使用 JPG 格式。";

      if (item.settings.resolution !== "1080x1920") {
        const lowerRes = document.createElement("button");
        lowerRes.type = "button";
        lowerRes.className = "btn btn-warn-action";
        lowerRes.textContent = "降至 1080×1920";
        lowerRes.addEventListener("click", () => updateSelectedSetting("resolution", "1080x1920"));
        els.warningActions.appendChild(lowerRes);
      }

      const toJpg = document.createElement("button");
      toJpg.type = "button";
      toJpg.className = "btn btn-warn-action";
      toJpg.textContent = "一键切换 JPG";
      toJpg.addEventListener("click", () => updateSelectedSetting("format", "jpg"));
      els.warningActions.appendChild(toJpg);
    } else if (r.reason === "webp-unsupported") {
      els.warningText.textContent =
        "当前浏览器不支持 Canvas 导出 WEBP 格式，请切换为 JPG、JPEG 或 PNG。";
      const toJpg = document.createElement("button");
      toJpg.type = "button";
      toJpg.className = "btn btn-warn-action";
      toJpg.textContent = "切换为 JPG";
      toJpg.addEventListener("click", () => updateSelectedSetting("format", "jpg"));
      els.warningActions.appendChild(toJpg);
    } else {
      els.warningText.textContent =
        "当前输出体积（" + formatBytes(r.size) + "）超过规范限制，请尝试降低分辨率或更换格式。";
    }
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
    }
  }

  function schedulePreviewEncode(immediate) {
    const item = getSelectedItem();
    if (!item) return;

    // Immediate zero-latency Canvas redraw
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
        // Refresh only the selected thumbnail in filmstrip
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
      // Pre-encode newly added background items for compliance dots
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
        resolution: src.resolution,
        format: src.format,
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
    const { width, height } = parseResolution(item.settings.resolution);
    const ext = item.settings.format;
    return "screenshot-" + pad2(index + 1) + "-" + width + "x" + height + "." + ext;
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
      triggerDownload(zipBlob, "appgallery-screenshots-9x16.zip");

      if (nonCompliantCount > 0) {
        showToast("已打包下载 ZIP，但有 " + nonCompliantCount + " 张超出体积限制请注意检查", "warn");
      } else if (state.items.length < MIN_RECOMMENDED) {
        showToast("已打包下载 ZIP（当前 " + state.items.length + " 张，规范建议 3~10 张）", "warn");
      } else {
        showToast("已成功打包下载 " + entries.length + " 张合规截图 ZIP", "pass");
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
    // Segmented controls
    resControl = initSegmentedControl(els.resSegmented, (val) => {
      updateSelectedSetting("resolution", val, true);
    });
    formatControl = initSegmentedControl(els.formatSegmented, (val) => {
      updateSelectedSetting("format", val, true);
    });
    fitControl = initSegmentedControl(els.fitSegmented, (val) => {
      updateSelectedSetting("fitMode", val, true);
    });

    // Theme toggle
    els.themeToggle.addEventListener("click", toggleTheme);

    // File triggers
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

    // Keyboard navigation between screenshots (zero animation, instant response)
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

    // Background swatches & color picker
    els.swatchBtns.forEach((btn) => {
      btn.addEventListener("click", () => {
        updateSelectedSetting("bgColor", btn.dataset.color, false);
      });
    });

    els.bgColorPicker.addEventListener("input", (e) => {
      updateSelectedSetting("bgColor", e.target.value, false);
    });

    // Sliders (live canvas scrub, debounced blob encode)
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

    // Poster toggle & text inputs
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

    // Batch apply & Export
    els.applyAllBtn.addEventListener("click", applyCurrentToAll);
    els.exportZipBtn.addEventListener("click", exportAllZip);
    els.exportSingleBtn.addEventListener("click", exportSingleCurrent);
    els.exportSequentialBtn.addEventListener("click", exportAllSequential);
  }

  // Expose ZIP builder for automated verification if running in test harness
  if (typeof window !== "undefined") {
    window.__AGSS_TEST__ = { buildZipBytes, crc32 };
  }

  // Initialize
  wireEvents();
  syncInspectorFromSettings(state.templateSettings);
  updateCountStatus();
  updateStageVisibility();
  renderFilmstrip();
})();
