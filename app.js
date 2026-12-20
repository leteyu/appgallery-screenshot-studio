(function () {
  "use strict";

  var FREE_MAX_SLOTS = 50;
  var AG_MIN_SLOTS = 3;
  var AG_MAX_SLOTS = 10;

  var FORMATS = {
    png:  { mime: "image/png",   ext: "png",  label: "PNG",  lossy: false, alpha: true },
    jpg:  { mime: "image/jpeg",  ext: "jpg",  label: "JPG",  lossy: true,  alpha: false },
    jpeg: { mime: "image/jpeg",  ext: "jpeg", label: "JPEG", lossy: true,  alpha: false },
    webp: { mime: "image/webp",  ext: "webp", label: "WEBP", lossy: true,  alpha: true },
    bmp:  { mime: "image/bmp",   ext: "bmp",  label: "BMP",  lossy: false, alpha: false, custom: "bmp" },
    ico:  { mime: "image/x-icon",ext: "ico",  label: "ICO",  lossy: false, alpha: true,  custom: "ico" },
    avif: { mime: "image/avif",  ext: "avif", label: "AVIF", lossy: true,  alpha: true }
  };

  /* =========================================================
   * Safe Numeric Input Parsing Helpers (No Mid-Typing Clamping)
   * ========================================================= */
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function parseNumericDraft(raw, min, max, allowDecimal) {
    var text = String(raw == null ? "" : raw).trim();
    if (!text || text === "-" || text === "." || text === "-.") {
      return { valid: false, intermediate: true };
    }
    if (allowDecimal && text.endsWith(".")) {
      return { valid: false, intermediate: true };
    }
    var n = Number(text);
    if (!Number.isFinite(n)) {
      return { valid: false, intermediate: true };
    }
    if (n < min || n > max) {
      // Mid-typing (e.g. typing "1" or "10" toward "1080" when min=16): do NOT clamp yet!
      return { valid: false, intermediate: true };
    }
    return {
      valid: true,
      intermediate: false,
      value: allowDecimal ? n : Math.round(n)
    };
  }

  function commitNumericValue(raw, fallback, min, max, allowDecimal) {
    var text = String(raw == null ? "" : raw).trim();
    if (!text) return clamp(fallback, min, max);
    var n = Number(text);
    if (!Number.isFinite(n)) return clamp(fallback, min, max);
    var clamped = clamp(n, min, max);
    return allowDecimal ? clamped : Math.round(clamped);
  }

  /* =========================================================
   * Pure Vanilla JS Encoders: CRC32, PKZIP, 24-bit BMP, ICO
   * Zero external dependencies, 100% offline.
   * ========================================================= */
  var CRC32_TABLE = (function () {
    var table = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var k = 0; k < 8; k++) {
        c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      }
      table[i] = c >>> 0;
    }
    return table;
  })();

  function crc32(bytes) {
    var crc = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) {
      crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  }

  function getDosDateTime(date) {
    var d = date || new Date();
    var year = Math.max(1980, d.getFullYear()) - 1980;
    var dosTime = ((d.getHours() & 0x1f) << 11) | ((d.getMinutes() & 0x3f) << 5) | ((d.getSeconds() >> 1) & 0x1f);
    var dosDate = ((year & 0x7f) << 9) | (((d.getMonth() + 1) & 0x0f) << 5) | (d.getDate() & 0x1f);
    return { dosTime: dosTime, dosDate: dosDate };
  }

  function buildZip(files) {
    var encoder = new TextEncoder();
    var now = getDosDateTime(new Date());
    var localParts = [];
    var centralParts = [];
    var offset = 0;
    var centralSize = 0;

    for (var i = 0; i < files.length; i++) {
      var file = files[i];
      var nameBytes = encoder.encode(file.name);
      var data = file.data instanceof Uint8Array ? file.data : new Uint8Array(file.data);
      var crc = crc32(data);
      var size = data.length;

      var localHeader = new Uint8Array(30 + nameBytes.length);
      var lv = new DataView(localHeader.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, now.dosTime, true);
      lv.setUint16(12, now.dosDate, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);

      localParts.push(localHeader, data);

      var centralHeader = new Uint8Array(46 + nameBytes.length);
      var cv = new DataView(centralHeader.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, now.dosTime, true);
      cv.setUint16(14, now.dosDate, true);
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
      centralSize += centralHeader.length;
    }

    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    var totalLength = offset + centralSize + eocd.length;
    var out = new Uint8Array(totalLength);
    var cursor = 0;
    for (var p = 0; p < localParts.length; p++) {
      out.set(localParts[p], cursor);
      cursor += localParts[p].length;
    }
    for (var c = 0; c < centralParts.length; c++) {
      out.set(centralParts[c], cursor);
      cursor += centralParts[c].length;
    }
    out.set(eocd, cursor);
    return out;
  }

  function encodeBmp(imageData) {
    var width = imageData.width;
    var height = imageData.height;
    var rgba = imageData.data;
    var rowStride = Math.ceil((width * 3) / 4) * 4;
    var pixelSize = rowStride * height;
    var fileSize = 54 + pixelSize;
    var buf = new Uint8Array(fileSize);
    var view = new DataView(buf.buffer);

    buf[0] = 0x42;
    buf[1] = 0x4d;
    view.setUint32(2, fileSize, true);
    view.setUint32(6, 0, true);
    view.setUint32(10, 54, true);

    view.setUint32(14, 40, true);
    view.setInt32(18, width, true);
    view.setInt32(22, height, true);
    view.setUint16(26, 1, true);
    view.setUint16(28, 24, true);
    view.setUint32(30, 0, true);
    view.setUint32(34, pixelSize, true);
    view.setInt32(38, 2835, true);
    view.setInt32(42, 2835, true);
    view.setUint32(46, 0, true);
    view.setUint32(50, 0, true);

    for (var y = 0; y < height; y++) {
      var srcY = height - 1 - y;
      var dstRow = 54 + y * rowStride;
      for (var x = 0; x < width; x++) {
        var si = (srcY * width + x) * 4;
        var a = rgba[si + 3] / 255;
        var r = Math.round(rgba[si] * a + 255 * (1 - a));
        var g = Math.round(rgba[si + 1] * a + 255 * (1 - a));
        var b = Math.round(rgba[si + 2] * a + 255 * (1 - a));
        var di = dstRow + x * 3;
        buf[di] = b;
        buf[di + 1] = g;
        buf[di + 2] = r;
      }
    }
    return buf;
  }

  function encodeIco(pngBytes, width, height) {
    var payload = pngBytes instanceof Uint8Array ? pngBytes : new Uint8Array(pngBytes);
    var out = new Uint8Array(22 + payload.length);
    var view = new DataView(out.buffer);

    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);

    out[6] = width >= 256 ? 0 : Math.max(1, width & 0xff);
    out[7] = height >= 256 ? 0 : Math.max(1, height & 0xff);
    out[8] = 0;
    out[9] = 0;
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, payload.length, true);
    view.setUint32(18, 22, true);

    out.set(payload, 22);
    return out;
  }

  if (typeof module !== "undefined" && module.exports) {
    module.exports = {
      crc32: crc32,
      buildZip: buildZip,
      encodeBmp: encodeBmp,
      encodeIco: encodeIco,
      parseNumericDraft: parseNumericDraft,
      commitNumericValue: commitNumericValue
    };
  }

  if (typeof document === "undefined") {
    return;
  }

  /* =========================================================
   * App State & Utilities
   * ========================================================= */
  var state = {
    items: [],
    selectedId: null,
    nextId: 1,
    ruleMode: "free",
    viewMode: "preview",
    activeTab: "size",
    avifSupported: null
  };

  var toastTimer = null;
  var encodeDebounceTimer = null;
  var offscreenCanvas = document.createElement("canvas");
  var icoCanvas = document.createElement("canvas");

  function defaultSettings(origW, origH) {
    return {
      width: 1080,
      height: 1920,
      lockAspect: true,
      ratioMode: "9:16",
      ratioW: 9,
      ratioH: 16,

      fmtKey: "png",
      sizeLimitVal: 0,
      sizeLimitUnit: "KB",
      quality: 92,
      autoCompress: true,

      fitMode: "contain",
      zoom: 100,
      panX: 0,
      panY: 0,
      rotate: 0,
      flipH: false,
      flipV: false,

      crop: {
        x: 0,
        y: 0,
        w: origW || 1080,
        h: origH || 1920
      },
      cropLockRatio: false,

      transparentBg: false,
      bgColor: "#F4F5F7",
      padding: 6,
      radius: 28,
      shadow: true,

      posterEnabled: false,
      posterTitle: "",
      posterSubtitle: ""
    };
  }

  function clampDim(v) {
    var n = Math.round(Number(v) || 0);
    return clamp(n, 16, 8192);
  }

  function gcd(a, b) {
    a = Math.abs(Math.round(a));
    b = Math.abs(Math.round(b));
    while (b) {
      var t = a % b;
      a = b;
      b = t;
    }
    return a || 1;
  }

  function formatRatioText(w, h) {
    if (!w || !h) return "--";
    var g = gcd(w, h);
    var rw = Math.round(w / g);
    var rh = Math.round(h / g);
    if (rw <= 32 && rh <= 32) return rw + ":" + rh;
    var r = w / h;
    if (r >= 1) return r.toFixed(2).replace(/.?0+$/, "") + ":1";
    return "1:" + (1 / r).toFixed(2).replace(/.?0+$/, "");
  }

  function formatBytes(bytes) {
    if (bytes == null) return "--";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 100 * 1024 ? 1 : 0) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function getMaxBytes(s) {
    var val = Number(s.sizeLimitVal) || 0;
    if (val <= 0) return 0;
    return Math.round(val * (s.sizeLimitUnit === "MB" ? 1024 * 1024 : 1024));
  }

  function getRelativeLuminance(hex) {
    var clean = String(hex || "#F4F5F7").replace("#", "");
    if (clean.length === 3) {
      clean = clean[0] + clean[0] + clean[1] + clean[1] + clean[2] + clean[2];
    }
    var r = parseInt(clean.slice(0, 2), 16) / 255;
    var g = parseInt(clean.slice(2, 4), 16) / 255;
    var b = parseInt(clean.slice(4, 6), 16) / 255;
    function lin(v) {
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    }
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  function getSelectedItem() {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].id === state.selectedId) return state.items[i];
    }
    return null;
  }

  function getOutputFilename(item, index) {
    var num = String(index + 1).padStart(2, "0");
    var s = item.settings;
    var fmt = FORMATS[s.fmtKey];
    return "image-" + num + "-" + s.width + "x" + s.height + "." + fmt.ext;
  }

  function showToast(msg) {
    dom.toast.textContent = msg;
    dom.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      dom.toast.hidden = true;
    }, 2800);
  }

  // Never clobber an input while the user is actively typing in it!
  function setInputValueSafe(el, val) {
    if (!el || document.activeElement === el) return;
    el.value = String(val);
  }

  function bindNumericInput(el, opts) {
    if (!el) return;
    el.addEventListener("input", function () {
      var bounds = opts.getBounds ? opts.getBounds() : { min: opts.min, max: opts.max };
      var parsed = parseNumericDraft(el.value, bounds.min, bounds.max, Boolean(opts.allowDecimal));
      if (parsed.valid && opts.onDraft) {
        opts.onDraft(parsed.value);
      }
    });

    function commit() {
      var bounds = opts.getBounds ? opts.getBounds() : { min: opts.min, max: opts.max };
      var fallback = opts.getFallback ? opts.getFallback() : bounds.min;
      var committed = commitNumericValue(el.value, fallback, bounds.min, bounds.max, Boolean(opts.allowDecimal));
      el.value = opts.format ? opts.format(committed) : String(committed);
      if (opts.onCommit) {
        opts.onCommit(committed);
      }
    }

    el.addEventListener("blur", commit);
    el.addEventListener("keydown", function (e) {
      if (e.key === "Enter") {
        e.preventDefault();
        commit();
        el.blur();
      }
    });
  }

  /* =========================================================
   * DOM References
   * ========================================================= */
  var dom = {
    ruleModeGroup: document.getElementById("ruleModeGroup"),
    slotStatusPill: document.getElementById("slotStatusPill"),
    slotStatusText: document.getElementById("slotStatusText"),
    themeToggleBtn: document.getElementById("themeToggleBtn"),

    viewModeTabs: document.getElementById("viewModeTabs"),
    previewMeta: document.getElementById("previewMeta"),
    previewBadges: document.getElementById("previewBadges"),
    badgeDim: document.getElementById("badgeDim"),
    badgeRatio: document.getElementById("badgeRatio"),
    badgeFmt: document.getElementById("badgeFmt"),
    badgeSize: document.getElementById("badgeSize"),
    badgeStatus: document.getElementById("badgeStatus"),

    overlimitAlert: document.getElementById("overlimitAlert"),
    overlimitDesc: document.getElementById("overlimitDesc"),
    quickFixJpgBtn: document.getElementById("quickFixJpgBtn"),
    quickFixWebpBtn: document.getElementById("quickFixWebpBtn"),
    quickFixScaleBtn: document.getElementById("quickFixScaleBtn"),

    cropToolbar: document.getElementById("cropToolbar"),
    cropXInput: document.getElementById("cropXInput"),
    cropYInput: document.getElementById("cropYInput"),
    cropWInput: document.getElementById("cropWInput"),
    cropHInput: document.getElementById("cropHInput"),
    cropLockRatioCheck: document.getElementById("cropLockRatioCheck"),
    cropFullBtn: document.getElementById("cropFullBtn"),
    cropCenterBtn: document.getElementById("cropCenterBtn"),
    cropApplyBtn: document.getElementById("cropApplyBtn"),

    dropzone: document.getElementById("dropzone"),
    emptyState: document.getElementById("emptyState"),
    emptyUploadBtn: document.getElementById("emptyUploadBtn"),
    canvasWrap: document.getElementById("canvasWrap"),
    previewCanvasFrame: document.getElementById("previewCanvasFrame"),
    previewCanvas: document.getElementById("previewCanvas"),
    stageZoomPill: document.getElementById("stageZoomPill"),
    renderSpinner: document.getElementById("renderSpinner"),

    cropCanvasWrap: document.getElementById("cropCanvasWrap"),
    cropCanvas: document.getElementById("cropCanvas"),
    cropSizeReadout: document.getElementById("cropSizeReadout"),

    addMoreBtn: document.getElementById("addMoreBtn"),
    clearAllBtn: document.getElementById("clearAllBtn"),
    thumbList: document.getElementById("thumbList"),

    inspectorCard: document.getElementById("inspectorCard"),
    inspectorTabs: document.getElementById("inspectorTabs"),
    followOrigSizeBtn: document.getElementById("followOrigSizeBtn"),
    resPresetGroup: document.getElementById("resPresetGroup"),
    outWidthInput: document.getElementById("outWidthInput"),
    outHeightInput: document.getElementById("outHeightInput"),
    swapDimBtn: document.getElementById("swapDimBtn"),
    lockAspectToggle: document.getElementById("lockAspectToggle"),

    ratioPresetGroup: document.getElementById("ratioPresetGroup"),
    ratioWInput: document.getElementById("ratioWInput"),
    ratioHInput: document.getElementById("ratioHInput"),

    qualityReadout: document.getElementById("qualityReadout"),
    fmtGroup: document.getElementById("fmtGroup"),
    fmtNote: document.getElementById("fmtNote"),
    sizeLimitPresetGroup: document.getElementById("sizeLimitPresetGroup"),
    sizeLimitInput: document.getElementById("sizeLimitInput"),
    sizeLimitUnit: document.getElementById("sizeLimitUnit"),
    lossyQualityField: document.getElementById("lossyQualityField"),
    qualityRange: document.getElementById("qualityRange"),
    qualityInput: document.getElementById("qualityInput"),
    autoCompressToggle: document.getElementById("autoCompressToggle"),

    resetTransformBtn: document.getElementById("resetTransformBtn"),
    toggleCropViewBtn: document.getElementById("toggleCropViewBtn"),
    fitGroup: document.getElementById("fitGroup"),
    zoomRange: document.getElementById("zoomRange"),
    zoomInput: document.getElementById("zoomInput"),
    panXRange: document.getElementById("panXRange"),
    panXInput: document.getElementById("panXInput"),
    panYRange: document.getElementById("panYRange"),
    panYInput: document.getElementById("panYInput"),
    rotateRange: document.getElementById("rotateRange"),
    rotateInput: document.getElementById("rotateInput"),
    rotLeftBtn: document.getElementById("rotLeftBtn"),
    rotRightBtn: document.getElementById("rotRightBtn"),
    flipHBtn: document.getElementById("flipHBtn"),
    flipVBtn: document.getElementById("flipVBtn"),

    transparentBgRow: document.getElementById("transparentBgRow"),
    transparentBgToggle: document.getElementById("transparentBgToggle"),
    bgColorField: document.getElementById("bgColorField"),
    bgColorInput: document.getElementById("bgColorInput"),
    bgColorHex: document.getElementById("bgColorHex"),
    frameStyleControls: document.getElementById("frameStyleControls"),
    paddingRange: document.getElementById("paddingRange"),
    paddingVal: document.getElementById("paddingVal"),
    radiusRange: document.getElementById("radiusRange"),
    radiusVal: document.getElementById("radiusVal"),
    shadowToggle: document.getElementById("shadowToggle"),

    posterToggle: document.getElementById("posterToggle"),
    posterFields: document.getElementById("posterFields"),
    posterTitleInput: document.getElementById("posterTitleInput"),
    posterSubtitleInput: document.getElementById("posterSubtitleInput"),

    applyAllBtn: document.getElementById("applyAllBtn"),
    downloadZipBtn: document.getElementById("downloadZipBtn"),
    downloadSingleBtn: document.getElementById("downloadSingleBtn"),
    downloadEachBtn: document.getElementById("downloadEachBtn"),
    exportSummary: document.getElementById("exportSummary"),

    mobileExportBar: document.getElementById("mobileExportBar"),
    mobileBarDim: document.getElementById("mobileBarDim"),
    mobileBarMeta: document.getElementById("mobileBarMeta"),
    mobileDownloadSingleBtn: document.getElementById("mobileDownloadSingleBtn"),
    mobileDownloadZipBtn: document.getElementById("mobileDownloadZipBtn"),

    fileInput: document.getElementById("fileInput"),
    toast: document.getElementById("toast")
  };

  /* =========================================================
   * Feature Detection (AVIF encoding support)
   * ========================================================= */
  (function detectAvifSupport() {
    try {
      var testCanvas = document.createElement("canvas");
      testCanvas.width = 2;
      testCanvas.height = 2;
      testCanvas.toBlob(function (blob) {
        state.avifSupported = Boolean(blob && blob.type === "image/avif");
      }, "image/avif", 0.8);
    } catch (e) {
      state.avifSupported = false;
    }
  })();

  /* =========================================================
   * Canvas 2D Output Rendering Engine
   * ========================================================= */
  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    var radius = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function fitTextFontSize(ctx, text, maxWidth, baseSize, minSize, weight) {
    var size = baseSize;
    while (size > minSize) {
      ctx.font = weight + " " + size + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif";
      if (ctx.measureText(text).width <= maxWidth) break;
      size -= 2;
    }
    return size;
  }

  function drawPosterHeader(ctx, w, headerH, scale, settings, isDarkBg) {
    var title = (settings.posterTitle || "").trim();
    var subtitle = (settings.posterSubtitle || "").trim();
    if (!title && !subtitle) return;

    var maxTextW = w * 0.86;
    var titleColor = isDarkBg ? "#F8FAFC" : "#111318";
    var subColor = isDarkBg ? "rgba(248, 250, 252, 0.78)" : "rgba(17, 19, 24, 0.66)";

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (title && subtitle) {
      var tSize = fitTextFontSize(ctx, title, maxTextW, Math.round(58 * scale), Math.round(20 * scale), 700);
      ctx.font = "700 " + tSize + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = titleColor;
      ctx.fillText(title, w / 2, headerH * 0.44);

      var sSize = fitTextFontSize(ctx, subtitle, maxTextW, Math.round(30 * scale), Math.round(14 * scale), 500);
      ctx.font = "500 " + sSize + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = subColor;
      ctx.fillText(subtitle, w / 2, headerH * 0.74);
    } else if (title) {
      var onlyTSize = fitTextFontSize(ctx, title, maxTextW, Math.round(60 * scale), Math.round(20 * scale), 700);
      ctx.font = "700 " + onlyTSize + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = titleColor;
      ctx.fillText(title, w / 2, headerH * 0.56);
    } else {
      var onlySSize = fitTextFontSize(ctx, subtitle, maxTextW, Math.round(34 * scale), Math.round(14 * scale), 600);
      ctx.font = "600 " + onlySSize + "px -apple-system, BlinkMacSystemFont, 'PingFang SC', 'HarmonyOS Sans SC', 'Microsoft YaHei', sans-serif";
      ctx.fillStyle = titleColor;
      ctx.fillText(subtitle, w / 2, headerH * 0.56);
    }
    ctx.restore();
  }

  function getValidCrop(item) {
    var c = item.settings.crop || { x: 0, y: 0, w: item.origW, h: item.origH };
    var cx = clamp(Math.round(c.x || 0), 0, Math.max(0, item.origW - 1));
    var cy = clamp(Math.round(c.y || 0), 0, Math.max(0, item.origH - 1));
    var cw = clamp(Math.round(c.w || item.origW), 1, item.origW - cx);
    var ch = clamp(Math.round(c.h || item.origH), 1, item.origH - cy);
    return { x: cx, y: cy, w: cw, h: ch };
  }

  function drawTransformedCrop(ctx, img, crop, centerX, centerY, baseW, baseH, settings) {
    var zoomFactor = (settings.zoom || 100) / 100;
    var rad = ((settings.rotate || 0) * Math.PI) / 180;
    var sx = settings.flipH ? -1 : 1;
    var sy = settings.flipV ? -1 : 1;
    var drawW = baseW * zoomFactor;
    var drawH = baseH * zoomFactor;

    ctx.save();
    ctx.translate(centerX + (settings.panX || 0), centerY + (settings.panY || 0));
    if (rad !== 0) ctx.rotate(rad);
    if (sx !== 1 || sy !== 1) ctx.scale(sx, sy);
    ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();
  }

  function renderItemToCanvas(canvas, item) {
    var settings = item.settings;
    var w = clampDim(settings.width);
    var h = clampDim(settings.height);
    var scale = Math.min(w, h) / 1080;

    if (canvas.width !== w) canvas.width = w;
    if (canvas.height !== h) canvas.height = h;

    var ctx = canvas.getContext("2d");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.clearRect(0, 0, w, h);

    var img = item.img;
    var crop = getValidCrop(item);
    var fmt = FORMATS[settings.fmtKey];
    var useTransparent = Boolean(settings.transparentBg && fmt.alpha && (settings.fitMode === "contain" || settings.fitMode === "free"));

    var hasPoster = Boolean(
      settings.posterEnabled &&
      ((settings.posterTitle || "").trim() || (settings.posterSubtitle || "").trim())
    );
    var headerH = hasPoster ? Math.round(h * 0.165) : 0;

    var isDarkBg = false;
    if (settings.fitMode === "blur") {
      isDarkBg = true;
      var bgScale = Math.max(w / crop.w, h / crop.h) * 1.14;
      var bgW = crop.w * bgScale;
      var bgH = crop.h * bgScale;
      var bgX = (w - bgW) / 2;
      var bgY = (h - bgH) / 2;
      ctx.save();
      ctx.filter = "blur(" + Math.max(8, Math.round(40 * scale)) + "px)";
      ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, bgX, bgY, bgW, bgH);
      ctx.restore();
      ctx.fillStyle = "rgba(14, 16, 20, 0.28)";
      ctx.fillRect(0, 0, w, h);
    } else if (!useTransparent) {
      ctx.fillStyle = settings.bgColor || "#F4F5F7";
      ctx.fillRect(0, 0, w, h);
      isDarkBg = getRelativeLuminance(settings.bgColor) < 0.42;
    }

    if (settings.fitMode === "cover" || settings.fitMode === "free") {
      var fitS = settings.fitMode === "cover"
        ? Math.max(w / crop.w, h / crop.h)
        : Math.min(w / crop.w, h / crop.h);
      drawTransformedCrop(ctx, img, crop, w / 2, h / 2, crop.w * fitS, crop.h * fitS, settings);

      if (hasPoster) {
        if (settings.fitMode === "cover") {
          var grad = ctx.createLinearGradient(0, 0, 0, headerH * 1.45);
          grad.addColorStop(0, "rgba(14, 16, 20, 0.72)");
          grad.addColorStop(0.65, "rgba(14, 16, 20, 0.30)");
          grad.addColorStop(1, "rgba(14, 16, 20, 0)");
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, w, headerH * 1.45);
          drawPosterHeader(ctx, w, headerH, scale, settings, true);
        } else {
          drawPosterHeader(ctx, w, headerH, scale, settings, isDarkBg);
        }
      }
      return;
    }

    if (hasPoster) {
      drawPosterHeader(ctx, w, headerH, scale, settings, isDarkBg);
    }

    var padX = Math.round(w * (settings.padding / 100));
    var padY = Math.round(h * (settings.padding / 100));
    var topY = hasPoster ? headerH + Math.round(padY * 0.25) : padY;
    var bottomPad = hasPoster ? Math.max(padY, Math.round(h * 0.035)) : padY;
    var availW = Math.max(16, w - padX * 2);
    var availH = Math.max(16, h - topY - bottomPad);

    var containScale = Math.min(availW / crop.w, availH / crop.h);
    var fgW = Math.max(1, Math.round(crop.w * containScale));
    var fgH = Math.max(1, Math.round(crop.h * containScale));
    var fgX = Math.round((w - fgW) / 2);
    var fgY = Math.round(topY + (availH - fgH) / 2);
    var radius = Math.round(settings.radius * scale);

    if (settings.shadow) {
      ctx.save();
      ctx.shadowColor = isDarkBg ? "rgba(0, 0, 0, 0.46)" : "rgba(17, 19, 24, 0.18)";
      ctx.shadowBlur = Math.round(52 * scale);
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = Math.round(18 * scale);
      ctx.fillStyle = isDarkBg ? "#0E1014" : "#FFFFFF";
      drawRoundedRectPath(ctx, fgX, fgY, fgW, fgH, radius);
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    drawRoundedRectPath(ctx, fgX, fgY, fgW, fgH, radius);
    ctx.clip();
    drawTransformedCrop(ctx, img, crop, fgX + fgW / 2, fgY + fgH / 2, fgW, fgH, settings);
    ctx.restore();

    if (radius > 0) {
      ctx.save();
      drawRoundedRectPath(ctx, fgX, fgY, fgW, fgH, radius);
      ctx.strokeStyle = isDarkBg ? "rgba(255, 255, 255, 0.12)" : "rgba(17, 19, 24, 0.06)";
      ctx.lineWidth = Math.max(1, Math.round(1.5 * scale));
      ctx.stroke();
      ctx.restore();
    }
  }

  /* =========================================================
   * Interactive Crop Canvas Engine (Touch-friendly 8-handle box)
   * ========================================================= */
  var cropState = {
    scale: 1,
    drawW: 0,
    drawH: 0,
    dragMode: null,
    startPx: 0,
    startPy: 0,
    startCrop: null
  };

  function renderCropCanvas() {
    var item = getSelectedItem();
    if (!item || state.viewMode !== "crop") return;

    var canvas = dom.cropCanvas;
    var maxW = Math.max(260, Math.min(dom.dropzone.clientWidth - 28, 820));
    var maxH = Math.max(240, Math.min(Math.round(window.innerHeight * 0.54), 500));
    var fit = Math.min(maxW / item.origW, maxH / item.origH);
    var cssW = Math.max(120, Math.round(item.origW * fit));
    var cssH = Math.max(120, Math.round(item.origH * fit));
    var dpr = Math.min(window.devicePixelRatio || 1, 2);

    cropState.scale = cssW / item.origW;
    cropState.drawW = cssW;
    cropState.drawH = cssH;

    canvas.style.width = cssW + "px";
    canvas.style.height = cssH + "px";
    if (canvas.width !== Math.round(cssW * dpr)) canvas.width = Math.round(cssW * dpr);
    if (canvas.height !== Math.round(cssH * dpr)) canvas.height = Math.round(cssH * dpr);

    var ctx = canvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);

    ctx.drawImage(item.img, 0, 0, cssW, cssH);

    var c = getValidCrop(item);
    var rx = c.x * cropState.scale;
    var ry = c.y * cropState.scale;
    var rw = c.w * cropState.scale;
    var rh = c.h * cropState.scale;

    ctx.fillStyle = "rgba(0, 0, 0, 0.56)";
    ctx.beginPath();
    ctx.rect(0, 0, cssW, cssH);
    ctx.rect(rx, ry, rw, rh);
    ctx.fill("evenodd");

    ctx.strokeStyle = "rgba(255, 255, 255, 0.45)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(rx + rw / 3, ry); ctx.lineTo(rx + rw / 3, ry + rh);
    ctx.moveTo(rx + (rw * 2) / 3, ry); ctx.lineTo(rx + (rw * 2) / 3, ry + rh);
    ctx.moveTo(rx, ry + rh / 3); ctx.lineTo(rx + rw, ry + rh / 3);
    ctx.moveTo(rx, ry + (rh * 2) / 3); ctx.lineTo(rx + rw, ry + (rh * 2) / 3);
    ctx.stroke();

    ctx.strokeStyle = "#FFFFFF";
    ctx.lineWidth = 2;
    ctx.strokeRect(rx + 0.5, ry + 0.5, Math.max(1, rw - 1), Math.max(1, rh - 1));

    var handles = getCropHandlePoints(rx, ry, rw, rh);
    for (var k = 0; k < handles.length; k++) {
      var hpt = handles[k];
      var isCorner = hpt.id.length === 2;
      var hw = isCorner ? 12 : 10;
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = "#111318";
      ctx.lineWidth = 1.6;
      ctx.fillRect(hpt.x - hw / 2, hpt.y - hw / 2, hw, hw);
      ctx.strokeRect(hpt.x - hw / 2, hpt.y - hw / 2, hw, hw);
    }

    ctx.restore();

    setInputValueSafe(dom.cropXInput, c.x);
    setInputValueSafe(dom.cropYInput, c.y);
    setInputValueSafe(dom.cropWInput, c.w);
    setInputValueSafe(dom.cropHInput, c.h);
    dom.cropSizeReadout.textContent = c.w + " × " + c.h + " px";
  }

  function getCropHandlePoints(rx, ry, rw, rh) {
    return [
      { id: "nw", x: rx, y: ry, cursor: "nwse-resize" },
      { id: "n",  x: rx + rw / 2, y: ry, cursor: "ns-resize" },
      { id: "ne", x: rx + rw, y: ry, cursor: "nesw-resize" },
      { id: "e",  x: rx + rw, y: ry + rh / 2, cursor: "ew-resize" },
      { id: "se", x: rx + rw, y: ry + rh, cursor: "nwse-resize" },
      { id: "s",  x: rx + rw / 2, y: ry + rh, cursor: "ns-resize" },
      { id: "sw", x: rx, y: ry + rh, cursor: "nesw-resize" },
      { id: "w",  x: rx, y: ry + rh / 2, cursor: "ew-resize" }
    ];
  }

  function hitTestCrop(px, py, item, pointerType) {
    var c = getValidCrop(item);
    var rx = c.x * cropState.scale;
    var ry = c.y * cropState.scale;
    var rw = c.w * cropState.scale;
    var rh = c.h * cropState.scale;
    var hitRadius = pointerType === "touch" ? 28 : 14;

    var handles = getCropHandlePoints(rx, ry, rw, rh);
    for (var i = 0; i < handles.length; i++) {
      var h = handles[i];
      if (Math.abs(px - h.x) <= hitRadius && Math.abs(py - h.y) <= hitRadius) {
        return { mode: h.id, cursor: h.cursor };
      }
    }
    if (px >= rx && px <= rx + rw && py >= ry && py <= ry + rh) {
      return { mode: "move", cursor: "move" };
    }
    return { mode: null, cursor: "default" };
  }

  function applyCropDrag(item, dxImg, dyImg) {
    var sc = cropState.startCrop;
    var mode = cropState.dragMode;
    var ow = item.origW;
    var oh = item.origH;
    var minSz = Math.min(20, ow, oh);
    var lock = Boolean(item.settings.cropLockRatio);
    var targetRatio = item.settings.width / item.settings.height;

    var nx = sc.x;
    var ny = sc.y;
    var nw = sc.w;
    var nh = sc.h;

    if (mode === "move") {
      nx = clamp(Math.round(sc.x + dxImg), 0, ow - sc.w);
      ny = clamp(Math.round(sc.y + dyImg), 0, oh - sc.h);
      item.settings.crop = { x: nx, y: ny, w: sc.w, h: sc.h };
      return;
    }

    var right = sc.x + sc.w;
    var bottom = sc.y + sc.h;

    if (mode.indexOf("w") !== -1) {
      nx = clamp(Math.round(sc.x + dxImg), 0, right - minSz);
      nw = right - nx;
    }
    if (mode.indexOf("e") !== -1) {
      nw = clamp(Math.round(sc.w + dxImg), minSz, ow - sc.x);
    }
    if (mode.indexOf("n") !== -1) {
      ny = clamp(Math.round(sc.y + dyImg), 0, bottom - minSz);
      nh = bottom - ny;
    }
    if (mode.indexOf("s") !== -1) {
      nh = clamp(Math.round(sc.h + dyImg), minSz, oh - sc.y);
    }

    if (lock && targetRatio > 0) {
      if (mode === "n" || mode === "s") {
        nw = Math.round(nh * targetRatio);
        nx = Math.round(sc.x + (sc.w - nw) / 2);
        if (nx < 0) nx = 0;
        if (nx + nw > ow) { nw = ow - nx; nh = Math.round(nw / targetRatio); }
      } else {
        nh = Math.round(nw / targetRatio);
        if (mode.indexOf("n") !== -1) {
          ny = bottom - nh;
          if (ny < 0) { ny = 0; nh = bottom; nw = Math.round(nh * targetRatio); if (mode.indexOf("w") !== -1) nx = right - nw; }
        } else {
          if (ny + nh > oh) { nh = oh - ny; nw = Math.round(nh * targetRatio); if (mode.indexOf("w") !== -1) nx = right - nw; }
        }
      }
      nx = clamp(Math.round(nx), 0, ow - minSz);
      ny = clamp(Math.round(ny), 0, oh - minSz);
      nw = clamp(Math.round(nw), minSz, ow - nx);
      nh = clamp(Math.round(nh), minSz, oh - ny);
    }

    item.settings.crop = { x: nx, y: ny, w: nw, h: nh };
  }

  /* =========================================================
   * Encoding & Auto-Compression Engine
   * ========================================================= */
  function canvasToBlob(canvas, mime, quality) {
    return new Promise(function (resolve, reject) {
      canvas.toBlob(function (blob) {
        if (!blob) {
          reject(new Error("Canvas toBlob returned null"));
          return;
        }
        resolve(blob);
      }, mime, quality);
    });
  }

  async function encodeCanvas(canvas, settings) {
    var fmtKey = settings.fmtKey;
    var fmt = FORMATS[fmtKey];
    var maxBytes = getMaxBytes(settings);

    if (fmt.custom === "bmp") {
      var ctx = canvas.getContext("2d");
      var imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      var bmpBytes = encodeBmp(imgData);
      var bmpBlob = new Blob([bmpBytes], { type: "image/bmp" });
      return { blob: bmpBlob, quality: null, compliant: maxBytes <= 0 || bmpBlob.size <= maxBytes, fallbackUsed: false };
    }

    if (fmt.custom === "ico") {
      var targetCanvas = canvas;
      var icoW = canvas.width;
      var icoH = canvas.height;
      if (icoW > 256 || icoH > 256) {
        var s = Math.min(256 / icoW, 256 / icoH);
        icoW = Math.max(1, Math.round(icoW * s));
        icoH = Math.max(1, Math.round(icoH * s));
        icoCanvas.width = icoW;
        icoCanvas.height = icoH;
        var ictx = icoCanvas.getContext("2d");
        ictx.imageSmoothingEnabled = true;
        ictx.imageSmoothingQuality = "high";
        ictx.clearRect(0, 0, icoW, icoH);
        ictx.drawImage(canvas, 0, 0, icoW, icoH);
        targetCanvas = icoCanvas;
      }
      var pngForIco = await canvasToBlob(targetCanvas, "image/png");
      var pngBuf = await pngForIco.arrayBuffer();
      var icoBytes = encodeIco(new Uint8Array(pngBuf), icoW, icoH);
      var icoBlob = new Blob([icoBytes], { type: "image/x-icon" });
      return { blob: icoBlob, quality: null, compliant: maxBytes <= 0 || icoBlob.size <= maxBytes, fallbackUsed: false };
    }

    if (!fmt.lossy) {
      var pngBlob = await canvasToBlob(canvas, fmt.mime);
      return { blob: pngBlob, quality: null, compliant: maxBytes <= 0 || pngBlob.size <= maxBytes, fallbackUsed: false };
    }

    var startQ = clamp((settings.quality || 92) / 100, 0.01, 1);
    var initialBlob = await canvasToBlob(canvas, fmt.mime, startQ);
    var fallbackUsed = Boolean(initialBlob.type && initialBlob.type !== fmt.mime);

    if (fallbackUsed || maxBytes <= 0 || !settings.autoCompress || initialBlob.size <= maxBytes) {
      return { blob: initialBlob, quality: startQ, compliant: maxBytes <= 0 || initialBlob.size <= maxBytes, fallbackUsed: fallbackUsed };
    }

    var low = 0.05;
    var high = startQ;
    var bestBlob = null;
    var bestQ = null;

    for (var step = 0; step < 9; step++) {
      var mid = (low + high) / 2;
      var candidate = await canvasToBlob(canvas, fmt.mime, mid);
      if (candidate.size <= maxBytes) {
        bestBlob = candidate;
        bestQ = mid;
        low = mid;
      } else {
        high = mid;
      }
    }

    if (bestBlob) {
      return { blob: bestBlob, quality: bestQ, compliant: true, fallbackUsed: false };
    }

    var minBlob = await canvasToBlob(canvas, fmt.mime, 0.05);
    return { blob: minBlob, quality: 0.05, compliant: minBlob.size <= maxBytes, fallbackUsed: false };
  }

  async function processItem(item, drawOnPreview) {
    item.renderToken = (item.renderToken || 0) + 1;
    var token = item.renderToken;
    var isSelected = item.id === state.selectedId;
    var targetCanvas = (drawOnPreview && isSelected) ? dom.previewCanvas : offscreenCanvas;

    renderItemToCanvas(targetCanvas, item);

    if (isSelected) dom.renderSpinner.hidden = false;

    try {
      var encoded = await encodeCanvas(targetCanvas, item.settings);
      if (token !== item.renderToken) return;

      if (item.thumbUrl) URL.revokeObjectURL(item.thumbUrl);
      item.blob = encoded.blob;
      item.sizeBytes = encoded.blob.size;
      item.actualQuality = encoded.quality;
      item.compliant = encoded.compliant;
      item.fallbackUsed = encoded.fallbackUsed;

      if (item.settings.fmtKey === "ico" || item.settings.fmtKey === "bmp") {
        var thumbBlob = await canvasToBlob(targetCanvas, "image/png");
        item.thumbUrl = URL.createObjectURL(thumbBlob);
      } else {
        item.thumbUrl = URL.createObjectURL(encoded.blob);
      }

      updateUI();
    } catch (err) {
      console.error("Failed to process item:", err);
      if (isSelected) showToast("图像处理失败，请重试");
    } finally {
      if (item.id === state.selectedId && token === item.renderToken) {
        dom.renderSpinner.hidden = true;
      }
    }
  }

  /* =========================================================
   * File Loading & Queue Management
   * ========================================================= */
  function loadImageFromFile(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = function () {
        URL.revokeObjectURL(url);
        reject(new Error("无法读取图片: " + file.name));
      };
      img.src = url;
    });
  }

  async function addFiles(fileList) {
    var files = Array.prototype.filter.call(fileList || [], function (f) {
      return f && f.type && f.type.indexOf("image/") === 0;
    });
    if (!files.length) {
      showToast("未检测到有效的图片文件");
      return;
    }

    var remaining = FREE_MAX_SLOTS - state.items.length;
    if (remaining <= 0) {
      showToast("已达到最大 " + FREE_MAX_SLOTS + " 张上限，请先删除部分图片");
      return;
    }

    var toLoad = files.slice(0, remaining);
    if (files.length > remaining) {
      showToast("单次队列最多支持 " + FREE_MAX_SLOTS + " 张，已导入前 " + remaining + " 张");
    }

    var sel = getSelectedItem();
    var added = [];

    for (var i = 0; i < toLoad.length; i++) {
      try {
        var img = await loadImageFromFile(toLoad[i]);
        var baseSettings = sel
          ? Object.assign({}, sel.settings, {
              crop: { x: 0, y: 0, w: img.naturalWidth, h: img.naturalHeight },
              zoom: 100, panX: 0, panY: 0, rotate: 0, flipH: false, flipV: false,
              posterTitle: "", posterSubtitle: ""
            })
          : defaultSettings(img.naturalWidth, img.naturalHeight);

        var item = {
          id: state.nextId++,
          name: toLoad[i].name || ("粘贴图片-" + state.nextId + ".png"),
          img: img,
          origW: img.naturalWidth,
          origH: img.naturalHeight,
          settings: baseSettings,
          blob: null,
          sizeBytes: null,
          actualQuality: null,
          compliant: true,
          fallbackUsed: false,
          thumbUrl: null,
          renderToken: 0
        };
        state.items.push(item);
        added.push(item);
      } catch (e) {
        showToast(e.message || "部分图片读取失败");
      }
    }

    if (!added.length) return;
    if (!state.selectedId) state.selectedId = added[0].id;
    syncInspectorToSelected();
    updateUI();

    for (var j = 0; j < added.length; j++) {
      await processItem(added[j], added[j].id === state.selectedId);
    }
    if (state.viewMode === "crop") renderCropCanvas();
  }

  function selectItem(id) {
    if (state.selectedId === id) return;
    state.selectedId = id;
    syncInspectorToSelected();
    var item = getSelectedItem();
    if (item) {
      if (state.viewMode === "crop") renderCropCanvas();
      else renderItemToCanvas(dom.previewCanvas, item);
    }
    updateUI();
  }

  function moveItem(index, delta) {
    var target = index + delta;
    if (target < 0 || target >= state.items.length) return;
    var temp = state.items[index];
    state.items[index] = state.items[target];
    state.items[target] = temp;
    updateUI();
  }

  function removeItem(index) {
    var removed = state.items.splice(index, 1)[0];
    if (removed && removed.thumbUrl) URL.revokeObjectURL(removed.thumbUrl);
    if (state.selectedId === removed.id) {
      var next = state.items[Math.min(index, state.items.length - 1)];
      state.selectedId = next ? next.id : null;
      syncInspectorToSelected();
      if (next) {
        if (state.viewMode === "crop") renderCropCanvas();
        else renderItemToCanvas(dom.previewCanvas, next);
      }
    }
    updateUI();
  }

  function clearAll() {
    for (var i = 0; i < state.items.length; i++) {
      if (state.items[i].thumbUrl) URL.revokeObjectURL(state.items[i].thumbUrl);
    }
    state.items = [];
    state.selectedId = null;
    state.viewMode = "preview";
    updateUI();
    showToast("已清空全部图片");
  }

  /* =========================================================
   * UI Sync & Inspector Updates
   * ========================================================= */
  function setActiveByAttr(container, selector, attr, value) {
    var btns = container.querySelectorAll(selector);
    for (var i = 0; i < btns.length; i++) {
      btns[i].classList.toggle("is-active", btns[i].getAttribute(attr) === value);
    }
  }

  function setInspectorTab(tabKey) {
    state.activeTab = tabKey;
    var tabs = dom.inspectorTabs.querySelectorAll(".itab");
    for (var i = 0; i < tabs.length; i++) {
      var isAct = tabs[i].getAttribute("data-tab") === tabKey;
      tabs[i].classList.toggle("is-active", isAct);
      tabs[i].setAttribute("aria-selected", String(isAct));
    }
    var panels = document.querySelectorAll(".tab-panel");
    for (var j = 0; j < panels.length; j++) {
      panels[j].hidden = panels[j].getAttribute("data-panel") !== tabKey;
    }
  }

  function syncInspectorToSelected() {
    var item = getSelectedItem();
    if (!item) return;
    var s = item.settings;

    setInputValueSafe(dom.outWidthInput, s.width);
    setInputValueSafe(dom.outHeightInput, s.height);
    dom.lockAspectToggle.checked = Boolean(s.lockAspect);

    var resBtns = dom.resPresetGroup.querySelectorAll(".pill-btn");
    for (var i = 0; i < resBtns.length; i++) {
      var match = Number(resBtns[i].getAttribute("data-w")) === s.width && Number(resBtns[i].getAttribute("data-h")) === s.height;
      resBtns[i].classList.toggle("is-active", match);
    }

    setActiveByAttr(dom.ratioPresetGroup, ".pill-btn", "data-ratio", s.ratioMode);
    setInputValueSafe(dom.ratioWInput, Number(s.ratioW.toFixed(3)));
    setInputValueSafe(dom.ratioHInput, Number(s.ratioH.toFixed(3)));

    setActiveByAttr(dom.fmtGroup, ".pill-btn", "data-fmt", s.fmtKey);
    var fmt = FORMATS[s.fmtKey];
    dom.lossyQualityField.hidden = !fmt.lossy;
    dom.qualityRange.value = String(s.quality);
    setInputValueSafe(dom.qualityInput, s.quality);
    dom.autoCompressToggle.checked = Boolean(s.autoCompress);

    if (s.fmtKey === "avif" && state.avifSupported === false) {
      dom.fmtNote.textContent = "当前浏览器暂不支持原生 AVIF 编码（将自动回退为 PNG，建议使用新版 Chrome/Edge 或改用 WEBP）";
      dom.fmtNote.hidden = false;
    } else if (s.fmtKey === "ico" && (s.width > 256 || s.height > 256)) {
      dom.fmtNote.textContent = "ICO 图标规范上限为 256×256，导出时将自动按比例缩放至 256px 以内以保证兼容";
      dom.fmtNote.hidden = false;
    } else {
      dom.fmtNote.hidden = true;
    }

    setInputValueSafe(dom.sizeLimitInput, s.sizeLimitVal);
    dom.sizeLimitUnit.value = s.sizeLimitUnit;
    var limBtns = dom.sizeLimitPresetGroup.querySelectorAll(".pill-btn");
    for (var j = 0; j < limBtns.length; j++) {
      var lv = Number(limBtns[j].getAttribute("data-val"));
      var lu = limBtns[j].getAttribute("data-unit");
      var isLimMatch = (lv === 0 && Number(s.sizeLimitVal) === 0) || (lv === Number(s.sizeLimitVal) && lu === s.sizeLimitUnit);
      limBtns[j].classList.toggle("is-active", isLimMatch);
    }

    setActiveByAttr(dom.fitGroup, ".seg-btn", "data-fit", s.fitMode);
    dom.zoomRange.value = String(s.zoom);
    setInputValueSafe(dom.zoomInput, s.zoom);
    dom.stageZoomPill.textContent = s.zoom + "%";

    dom.panXRange.value = String(clamp(s.panX, -1000, 1000));
    setInputValueSafe(dom.panXInput, Math.round(s.panX));
    dom.panYRange.value = String(clamp(s.panY, -1000, 1000));
    setInputValueSafe(dom.panYInput, Math.round(s.panY));

    dom.rotateRange.value = String(s.rotate);
    setInputValueSafe(dom.rotateInput, s.rotate);
    dom.flipHBtn.classList.toggle("is-active", Boolean(s.flipH));
    dom.flipVBtn.classList.toggle("is-active", Boolean(s.flipV));

    dom.cropLockRatioCheck.checked = Boolean(s.cropLockRatio);

    var canAlpha = fmt.alpha && (s.fitMode === "contain" || s.fitMode === "free");
    dom.transparentBgRow.hidden = !canAlpha;
    dom.transparentBgToggle.checked = Boolean(s.transparentBg && canAlpha);

    var showSolidColor = s.fitMode !== "blur" && !(s.transparentBg && canAlpha);
    dom.bgColorField.hidden = !showSolidColor;
    dom.bgColorInput.value = s.bgColor;
    dom.bgColorHex.textContent = s.bgColor.toUpperCase();
    var swatches = document.querySelectorAll(".swatch");
    for (var k = 0; k < swatches.length; k++) {
      swatches[k].classList.toggle("is-active", swatches[k].getAttribute("data-color").toUpperCase() === s.bgColor.toUpperCase());
    }

    var isFramed = s.fitMode === "contain" || s.fitMode === "blur";
    dom.frameStyleControls.hidden = !isFramed;
    dom.paddingRange.value = String(s.padding);
    dom.paddingVal.textContent = s.padding + "%";
    dom.radiusRange.value = String(s.radius);
    dom.radiusVal.textContent = s.radius + " px";
    dom.shadowToggle.checked = Boolean(s.shadow);

    dom.posterToggle.checked = Boolean(s.posterEnabled);
    dom.posterFields.hidden = !s.posterEnabled;
    setInputValueSafe(dom.posterTitleInput, s.posterTitle || "");
    setInputValueSafe(dom.posterSubtitleInput, s.posterSubtitle || "");
  }

  function updateUI() {
    var count = state.items.length;
    var item = getSelectedItem();

    setActiveByAttr(dom.ruleModeGroup, ".mode-btn", "data-rule", state.ruleMode);
    dom.slotStatusPill.classList.remove("is-neutral", "is-warn", "is-ok");
    if (state.ruleMode === "appgallery") {
      if (count === 0) {
        dom.slotStatusPill.classList.add("is-neutral");
        dom.slotStatusText.textContent = "0 / 10 张";
      } else if (count < AG_MIN_SLOTS) {
        dom.slotStatusPill.classList.add("is-warn");
        dom.slotStatusText.textContent = count + " / 10 张（需 3~10）";
      } else if (count > AG_MAX_SLOTS) {
        dom.slotStatusPill.classList.add("is-warn");
        dom.slotStatusText.textContent = count + " 张（超 10 张）";
      } else {
        dom.slotStatusPill.classList.add("is-ok");
        dom.slotStatusText.textContent = count + " / 10 张 ✓";
      }
    } else {
      dom.slotStatusPill.classList.add(count > 0 ? "is-ok" : "is-neutral");
      dom.slotStatusText.textContent = count + " 张";
    }

    setActiveByAttr(dom.viewModeTabs, ".view-tab", "data-view", state.viewMode);
    dom.toggleCropViewBtn.textContent = state.viewMode === "crop"
      ? "返回成品预览视图"
      : "进入交互式框选裁剪视图";

    dom.clearAllBtn.disabled = count === 0;
    dom.addMoreBtn.disabled = count >= FREE_MAX_SLOTS;
    dom.inspectorCard.classList.toggle("is-disabled", !item);
    dom.applyAllBtn.disabled = count < 2;
    dom.downloadZipBtn.disabled = count === 0;
    dom.downloadSingleBtn.disabled = !item;
    dom.downloadEachBtn.disabled = count === 0;

    var hasItem = Boolean(item);
    dom.emptyState.hidden = hasItem;
    dom.previewBadges.hidden = !hasItem;
    dom.dropzone.classList.toggle("has-image", hasItem);
    dom.mobileExportBar.hidden = !hasItem;

    dom.canvasWrap.hidden = !hasItem || state.viewMode !== "preview";
    dom.cropCanvasWrap.hidden = !hasItem || state.viewMode !== "crop";
    dom.cropToolbar.hidden = !hasItem || state.viewMode !== "crop";

    if (!item) {
      dom.previewMeta.textContent = "上传或粘贴图片即可开始自由编辑";
      dom.overlimitAlert.hidden = true;
      dom.qualityReadout.textContent = "无损输出";
      dom.exportSummary.textContent = "上传图片后即可自由编辑并导出";
    } else {
      var s = item.settings;
      var fmt = FORMATS[s.fmtKey];
      var maxBytes = getMaxBytes(s);
      var c = getValidCrop(item);

      dom.previewMeta.textContent =
        "原图 " + item.origW + "×" + item.origH + " · 裁剪 " + c.w + "×" + c.h + " → " + s.width + "×" + s.height + " px";

      dom.badgeDim.textContent = s.width + "×" + s.height;
      dom.badgeRatio.textContent = formatRatioText(s.width, s.height);
      dom.badgeFmt.textContent = fmt.label;
      dom.badgeSize.textContent = formatBytes(item.sizeBytes);

      var statusText = maxBytes > 0 ? (item.compliant ? "合规 ✓" : "超限") : "就绪 ✓";
      dom.badgeStatus.textContent = statusText;
      dom.badgeStatus.className = "chip " + (item.compliant ? "is-ok" : "is-err");

      if (item.actualQuality != null) {
        dom.qualityReadout.textContent = "实际画质 " + Math.round(item.actualQuality * 100) + "%";
      } else {
        dom.qualityReadout.textContent = "无损 " + fmt.label;
      }

      if (!item.compliant && maxBytes > 0 && item.sizeBytes != null) {
        var delta = item.sizeBytes - maxBytes;
        dom.overlimitAlert.hidden = false;
        dom.quickFixJpgBtn.hidden = s.fmtKey === "jpg";
        dom.quickFixWebpBtn.hidden = s.fmtKey === "webp";
        dom.overlimitDesc.textContent =
          fmt.label + " 当前 " + formatBytes(item.sizeBytes) + "，超出上限 " + formatBytes(maxBytes) + "（多出 " + formatBytes(delta) + "）：";
      } else {
        dom.overlimitAlert.hidden = true;
      }

      var compactLine = s.width + "×" + s.height + " · " + fmt.label + " · " + formatBytes(item.sizeBytes);
      dom.exportSummary.textContent = compactLine + (item.compliant ? " · ✓" : " · 超限");
      dom.mobileBarDim.textContent = s.width + "×" + s.height;
      dom.mobileBarMeta.textContent = fmt.label + " · " + formatBytes(item.sizeBytes) + " · " + statusText;
    }

    renderThumbList();
  }

  function renderThumbList() {
    var container = dom.thumbList;
    container.innerHTML = "";
    if (!state.items.length) {
      var empty = document.createElement("div");
      empty.className = "thumb-empty";
      empty.textContent = "暂无图片，上传后将在此展示每张图的分辨率、格式、体积与状态。";
      container.appendChild(empty);
      return;
    }

    for (var i = 0; i < state.items.length; i++) {
      (function (item, index) {
        var card = document.createElement("div");
        card.className = "thumb-card" + (item.id === state.selectedId ? " is-selected" : "");
        card.setAttribute("role", "listitem");
        card.addEventListener("click", function () { selectItem(item.id); });

        var box = document.createElement("div");
        box.className = "thumb-preview-box";
        if (item.thumbUrl) {
          var img = document.createElement("img");
          img.src = item.thumbUrl;
          img.alt = item.name;
          box.appendChild(img);
        }

        var idxBadge = document.createElement("span");
        idxBadge.className = "thumb-index";
        idxBadge.textContent = "#" + (index + 1);
        box.appendChild(idxBadge);

        var stBadge = document.createElement("span");
        stBadge.className = "thumb-state " + (item.compliant ? "is-ok" : "is-err");
        stBadge.textContent = item.compliant ? "✓" : "超限";
        box.appendChild(stBadge);

        var s = item.settings;
        var fmt = FORMATS[s.fmtKey];
        var meta = document.createElement("div");
        meta.className = "thumb-meta";
        meta.innerHTML =
          "<strong>" + s.width + "×" + s.height + " · " + fmt.label + "</strong>" +
          "<span>" + formatRatioText(s.width, s.height) + " · " + formatBytes(item.sizeBytes) + "</span>";

        var tools = document.createElement("div");
        tools.className = "thumb-tools";

        var leftBtn = document.createElement("button");
        leftBtn.type = "button";
        leftBtn.className = "thumb-btn";
        leftBtn.textContent = "←";
        leftBtn.title = "左移";
        leftBtn.disabled = index === 0;
        leftBtn.addEventListener("click", function (e) { e.stopPropagation(); moveItem(index, -1); });

        var rightBtn = document.createElement("button");
        rightBtn.type = "button";
        rightBtn.className = "thumb-btn";
        rightBtn.textContent = "→";
        rightBtn.title = "右移";
        rightBtn.disabled = index === state.items.length - 1;
        rightBtn.addEventListener("click", function (e) { e.stopPropagation(); moveItem(index, 1); });

        var delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.className = "thumb-btn is-danger";
        delBtn.textContent = "✕";
        delBtn.title = "删除";
        delBtn.addEventListener("click", function (e) { e.stopPropagation(); removeItem(index); });

        tools.appendChild(leftBtn);
        tools.appendChild(rightBtn);
        tools.appendChild(delBtn);

        card.appendChild(box);
        card.appendChild(meta);
        card.appendChild(tools);
        container.appendChild(card);
      })(state.items[i], i);
    }
  }

  function scheduleUpdate(immediateEncode) {
    var item = getSelectedItem();
    if (!item) return;
    syncInspectorToSelected();
    if (state.viewMode === "crop") {
      renderCropCanvas();
    } else {
      renderItemToCanvas(dom.previewCanvas, item);
    }
    clearTimeout(encodeDebounceTimer);
    if (immediateEncode) {
      processItem(item, state.viewMode === "preview");
    } else {
      encodeDebounceTimer = setTimeout(function () {
        processItem(item, state.viewMode === "preview");
      }, 120);
    }
  }

  function setViewMode(mode) {
    if (state.viewMode === mode) return;
    state.viewMode = mode;
    updateUI();
    var item = getSelectedItem();
    if (!item) return;
    if (mode === "crop") {
      renderCropCanvas();
    } else {
      renderItemToCanvas(dom.previewCanvas, item);
      processItem(item, true);
    }
  }

  /* =========================================================
   * Export & Batch Apply
   * ========================================================= */
  function triggerDownload(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
  }

  async function ensureAllRendered() {
    for (var i = 0; i < state.items.length; i++) {
      if (!state.items[i].blob) {
        await processItem(state.items[i], state.items[i].id === state.selectedId);
      }
    }
  }

  async function downloadSingle() {
    var item = getSelectedItem();
    if (!item) return;
    if (!item.blob) await processItem(item, true);
    var idx = state.items.indexOf(item);
    var filename = getOutputFilename(item, idx);
    triggerDownload(item.blob, filename);
    showToast("已导出 " + filename);
  }

  async function downloadAllZip() {
    if (!state.items.length) return;
    dom.downloadZipBtn.disabled = true;
    dom.mobileDownloadZipBtn.disabled = true;
    dom.downloadZipBtn.textContent = "打包中…";
    try {
      await ensureAllRendered();
      var files = [];
      for (var i = 0; i < state.items.length; i++) {
        var item = state.items[i];
        var buf = await item.blob.arrayBuffer();
        files.push({ name: getOutputFilename(item, i), data: new Uint8Array(buf) });
      }
      var zipBytes = buildZip(files);
      var zipBlob = new Blob([zipBytes], { type: "application/zip" });
      triggerDownload(zipBlob, "screenshot-studio-export.zip");
      showToast("已打包下载 " + files.length + " 张图片（ZIP）");
    } catch (err) {
      console.error("ZIP export error:", err);
      showToast("打包失败，请尝试逐张导出");
    } finally {
      dom.downloadZipBtn.textContent = "打包 ZIP";
      dom.downloadZipBtn.disabled = state.items.length === 0;
      dom.mobileDownloadZipBtn.disabled = state.items.length === 0;
    }
  }

  async function downloadAllIndividually() {
    if (!state.items.length) return;
    await ensureAllRendered();
    for (var i = 0; i < state.items.length; i++) {
      (function (item, idx) {
        setTimeout(function () {
          triggerDownload(item.blob, getOutputFilename(item, idx));
        }, idx * 200);
      })(state.items[i], i);
    }
    showToast("开始逐张导出全部 " + state.items.length + " 张图片");
  }

  async function applyCurrentToAll() {
    var src = getSelectedItem();
    if (!src || state.items.length < 2) return;
    var s = src.settings;
    dom.applyAllBtn.disabled = true;
    dom.applyAllBtn.textContent = "正在批量应用…";
    try {
      for (var i = 0; i < state.items.length; i++) {
        var target = state.items[i];
        if (target.id === src.id) continue;
        var ts = target.settings;
        ts.width = s.width;
        ts.height = s.height;
        ts.lockAspect = s.lockAspect;
        ts.ratioMode = s.ratioMode;
        ts.ratioW = s.ratioW;
        ts.ratioH = s.ratioH;
        ts.fmtKey = s.fmtKey;
        ts.sizeLimitVal = s.sizeLimitVal;
        ts.sizeLimitUnit = s.sizeLimitUnit;
        ts.quality = s.quality;
        ts.autoCompress = s.autoCompress;
        ts.fitMode = s.fitMode;
        ts.transparentBg = s.transparentBg;
        ts.bgColor = s.bgColor;
        ts.padding = s.padding;
        ts.radius = s.radius;
        ts.shadow = s.shadow;
        ts.posterEnabled = s.posterEnabled;
        if (s.posterEnabled && !ts.posterTitle && !ts.posterSubtitle) {
          ts.posterTitle = s.posterTitle;
          ts.posterSubtitle = s.posterSubtitle;
        }
        await processItem(target, false);
      }
      showToast("已将当前参数应用到全部 " + state.items.length + " 张图片");
    } finally {
      dom.applyAllBtn.textContent = "应用当前参数到全部图片";
      dom.applyAllBtn.disabled = state.items.length < 2;
    }
  }

  /* =========================================================
   * Event Listeners
   * ========================================================= */
  dom.themeToggleBtn.addEventListener("click", function () {
    var current = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
    var next = current === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    try { localStorage.setItem("ag-tool-theme", next); } catch (e) {}
  });

  // 4-Tab Inspector
  dom.inspectorTabs.addEventListener("click", function (e) {
    var btn = e.target.closest(".itab");
    if (!btn) return;
    setInspectorTab(btn.getAttribute("data-tab"));
  });

  // Rule Mode Switcher
  dom.ruleModeGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".mode-btn");
    if (!btn) return;
    state.ruleMode = btn.getAttribute("data-rule");
    if (state.ruleMode === "appgallery") {
      var item = getSelectedItem();
      if (item) {
        var s = item.settings;
        s.width = 1080; s.height = 1920; s.ratioMode = "9:16"; s.ratioW = 9; s.ratioH = 16; s.lockAspect = true;
        if (s.fmtKey === "webp") { s.sizeLimitVal = 200; s.sizeLimitUnit = "KB"; }
        else { s.sizeLimitVal = 5; s.sizeLimitUnit = "MB"; }
        scheduleUpdate(true);
      }
      showToast("已切换至华为应用市场规范（3~10 张 · 9:16）");
    } else {
      showToast("已切换至自由批量模式（最多 50 张）");
    }
    updateUI();
  });

  // View Mode Tabs
  dom.viewModeTabs.addEventListener("click", function (e) {
    var btn = e.target.closest(".view-tab");
    if (!btn || !getSelectedItem()) return;
    setViewMode(btn.getAttribute("data-view"));
  });

  dom.toggleCropViewBtn.addEventListener("click", function () {
    if (!getSelectedItem()) return;
    setViewMode(state.viewMode === "crop" ? "preview" : "crop");
  });

  // File Import & Drag/Paste
  function openFilePicker() {
    dom.fileInput.value = "";
    dom.fileInput.click();
  }
  dom.emptyUploadBtn.addEventListener("click", openFilePicker);
  dom.addMoreBtn.addEventListener("click", openFilePicker);
  dom.clearAllBtn.addEventListener("click", clearAll);
  dom.fileInput.addEventListener("change", function (e) {
    if (e.target.files && e.target.files.length) addFiles(e.target.files);
  });

  ["dragenter", "dragover"].forEach(function (evName) {
    dom.dropzone.addEventListener(evName, function (e) {
      e.preventDefault(); e.stopPropagation();
      dom.dropzone.classList.add("is-dragover");
    });
  });
  ["dragleave", "drop"].forEach(function (evName) {
    dom.dropzone.addEventListener(evName, function (e) {
      e.preventDefault(); e.stopPropagation();
      dom.dropzone.classList.remove("is-dragover");
    });
  });
  dom.dropzone.addEventListener("drop", function (e) {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
      addFiles(e.dataTransfer.files);
    }
  });
  window.addEventListener("dragover", function (e) { e.preventDefault(); });
  window.addEventListener("drop", function (e) {
    e.preventDefault();
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length && !dom.dropzone.contains(e.target)) {
      addFiles(e.dataTransfer.files);
    }
  });
  window.addEventListener("paste", function (e) {
    var activeTag = document.activeElement && document.activeElement.tagName;
    if (activeTag === "INPUT" || activeTag === "TEXTAREA" || activeTag === "SELECT") return;
    var items = e.clipboardData && e.clipboardData.items;
    if (!items) return;
    var pasted = [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf("image/") === 0) {
        var f = items[i].getAsFile();
        if (f) pasted.push(f);
      }
    }
    if (pasted.length) {
      e.preventDefault();
      addFiles(pasted);
    }
  });

  /* --- Preview Canvas Interactive Zoom & Pan --- */
  var panDrag = { active: false, pointerId: null, startX: 0, startY: 0, origPanX: 0, origPanY: 0 };

  dom.previewCanvas.addEventListener("wheel", function (e) {
    var item = getSelectedItem();
    if (!item || state.viewMode !== "preview") return;
    e.preventDefault();
    var step = e.deltaY < 0 ? 6 : -6;
    item.settings.zoom = clamp(Math.round(item.settings.zoom + step), 10, 500);
    scheduleUpdate(false);
  }, { passive: false });

  dom.previewCanvas.addEventListener("pointerdown", function (e) {
    var item = getSelectedItem();
    if (!item || state.viewMode !== "preview") return;
    panDrag.active = true;
    panDrag.pointerId = e.pointerId;
    panDrag.startX = e.clientX;
    panDrag.startY = e.clientY;
    panDrag.origPanX = item.settings.panX || 0;
    panDrag.origPanY = item.settings.panY || 0;
    dom.previewCanvas.classList.add("is-dragging");
    dom.previewCanvas.setPointerCapture(e.pointerId);
  });

  dom.previewCanvas.addEventListener("pointermove", function (e) {
    if (!panDrag.active) return;
    var item = getSelectedItem();
    if (!item) return;
    var rect = dom.previewCanvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var ratioX = dom.previewCanvas.width / rect.width;
    var ratioY = dom.previewCanvas.height / rect.height;
    item.settings.panX = Math.round(panDrag.origPanX + (e.clientX - panDrag.startX) * ratioX);
    item.settings.panY = Math.round(panDrag.origPanY + (e.clientY - panDrag.startY) * ratioY);
    scheduleUpdate(false);
  });

  function endPanDrag(e) {
    if (!panDrag.active) return;
    panDrag.active = false;
    dom.previewCanvas.classList.remove("is-dragging");
    try { dom.previewCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    scheduleUpdate(true);
  }
  dom.previewCanvas.addEventListener("pointerup", endPanDrag);
  dom.previewCanvas.addEventListener("pointercancel", endPanDrag);

  dom.previewCanvas.addEventListener("dblclick", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.zoom = 100;
    item.settings.panX = 0;
    item.settings.panY = 0;
    item.settings.rotate = 0;
    item.settings.flipH = false;
    item.settings.flipV = false;
    scheduleUpdate(true);
    showToast("已重置缩放、位置与旋转");
  });

  /* --- Interactive Crop Canvas Pointer Events --- */
  function getCanvasCoords(canvas, clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    return { x: clientX - rect.left, y: clientY - rect.top };
  }

  dom.cropCanvas.addEventListener("pointerdown", function (e) {
    var item = getSelectedItem();
    if (!item || state.viewMode !== "crop") return;
    var pt = getCanvasCoords(dom.cropCanvas, e.clientX, e.clientY);
    var hit = hitTestCrop(pt.x, pt.y, item, e.pointerType);
    if (!hit.mode) return;
    cropState.dragMode = hit.mode;
    cropState.startPx = pt.x;
    cropState.startPy = pt.y;
    cropState.startCrop = Object.assign({}, getValidCrop(item));
    dom.cropCanvas.setPointerCapture(e.pointerId);
  });

  dom.cropCanvas.addEventListener("pointermove", function (e) {
    var item = getSelectedItem();
    if (!item || state.viewMode !== "crop") return;
    var pt = getCanvasCoords(dom.cropCanvas, e.clientX, e.clientY);
    if (!cropState.dragMode) {
      var hit = hitTestCrop(pt.x, pt.y, item, e.pointerType);
      dom.cropCanvas.style.cursor = hit.cursor;
      return;
    }
    var dxImg = (pt.x - cropState.startPx) / cropState.scale;
    var dyImg = (pt.y - cropState.startPy) / cropState.scale;
    applyCropDrag(item, dxImg, dyImg);
    renderCropCanvas();
  });

  function endCropDrag(e) {
    if (!cropState.dragMode) return;
    cropState.dragMode = null;
    try { dom.cropCanvas.releasePointerCapture(e.pointerId); } catch (err) {}
    var item = getSelectedItem();
    if (item) processItem(item, false);
  }
  dom.cropCanvas.addEventListener("pointerup", endCropDrag);
  dom.cropCanvas.addEventListener("pointercancel", endCropDrag);

  /* --- Safe Bindings for ALL Numeric Inputs --- */
  function applyWidthValue(w, immediate) {
    var item = getSelectedItem();
    if (!item) return;
    var s = item.settings;
    s.width = w;
    if (s.lockAspect && s.ratioW > 0 && s.ratioH > 0) {
      s.height = clampDim((w * s.ratioH) / s.ratioW);
    } else {
      var g = gcd(s.width, s.height);
      s.ratioW = s.width / g;
      s.ratioH = s.height / g;
      s.ratioMode = "free";
    }
    scheduleUpdate(immediate);
  }

  function applyHeightValue(h, immediate) {
    var item = getSelectedItem();
    if (!item) return;
    var s = item.settings;
    s.height = h;
    if (s.lockAspect && s.ratioW > 0 && s.ratioH > 0) {
      s.width = clampDim((h * s.ratioW) / s.ratioH);
    } else {
      var g = gcd(s.width, s.height);
      s.ratioW = s.width / g;
      s.ratioH = s.height / g;
      s.ratioMode = "free";
    }
    scheduleUpdate(immediate);
  }

  bindNumericInput(dom.outWidthInput, {
    min: 16, max: 8192, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.width : 1080; },
    onDraft: function (v) { applyWidthValue(v, false); },
    onCommit: function (v) { applyWidthValue(v, true); }
  });

  bindNumericInput(dom.outHeightInput, {
    min: 16, max: 8192, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.height : 1920; },
    onDraft: function (v) { applyHeightValue(v, false); },
    onCommit: function (v) { applyHeightValue(v, true); }
  });

  function applyRatioValues(rw, rh, immediate) {
    var item = getSelectedItem();
    if (!item) return;
    var s = item.settings;
    s.ratioW = rw;
    s.ratioH = rh;
    s.lockAspect = true;
    s.ratioMode = "free";
    s.height = clampDim((s.width * rh) / rw);
    scheduleUpdate(immediate);
  }

  bindNumericInput(dom.ratioWInput, {
    min: 0.1, max: 100, allowDecimal: true,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.ratioW : 9; },
    format: function (v) { return String(Number(v.toFixed(3))); },
    onDraft: function (v) { var it = getSelectedItem(); if (it) applyRatioValues(v, it.settings.ratioH, false); },
    onCommit: function (v) { var it = getSelectedItem(); if (it) applyRatioValues(v, it.settings.ratioH, true); }
  });

  bindNumericInput(dom.ratioHInput, {
    min: 0.1, max: 100, allowDecimal: true,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.ratioH : 16; },
    format: function (v) { return String(Number(v.toFixed(3))); },
    onDraft: function (v) { var it = getSelectedItem(); if (it) applyRatioValues(it.settings.ratioW, v, false); },
    onCommit: function (v) { var it = getSelectedItem(); if (it) applyRatioValues(it.settings.ratioW, v, true); }
  });

  bindNumericInput(dom.sizeLimitInput, {
    min: 0, max: 100000, allowDecimal: true,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.sizeLimitVal : 0; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.sizeLimitVal = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.sizeLimitVal = v; scheduleUpdate(true); } }
  });

  bindNumericInput(dom.qualityInput, {
    min: 1, max: 100, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.quality : 92; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.quality = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.quality = v; scheduleUpdate(true); } }
  });

  bindNumericInput(dom.zoomInput, {
    min: 10, max: 500, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.zoom : 100; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.zoom = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.zoom = v; scheduleUpdate(true); } }
  });

  bindNumericInput(dom.panXInput, {
    min: -4000, max: 4000, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.panX : 0; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.panX = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.panX = v; scheduleUpdate(true); } }
  });

  bindNumericInput(dom.panYInput, {
    min: -4000, max: 4000, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.panY : 0; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.panY = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.panY = v; scheduleUpdate(true); } }
  });

  bindNumericInput(dom.rotateInput, {
    min: -180, max: 180, allowDecimal: false,
    getFallback: function () { var it = getSelectedItem(); return it ? it.settings.rotate : 0; },
    onDraft: function (v) { var it = getSelectedItem(); if (it) { it.settings.rotate = v; scheduleUpdate(false); } },
    onCommit: function (v) { var it = getSelectedItem(); if (it) { it.settings.rotate = v; scheduleUpdate(true); } }
  });

  // Safe Crop X/Y/W/H bindings
  function updateCropField(field, val, immediate) {
    var item = getSelectedItem();
    if (!item) return;
    var c = getValidCrop(item);
    c[field] = val;
    c.x = clamp(c.x, 0, Math.max(0, item.origW - 1));
    c.y = clamp(c.y, 0, Math.max(0, item.origH - 1));
    c.w = clamp(c.w, 1, item.origW - c.x);
    c.h = clamp(c.h, 1, item.origH - c.y);
    item.settings.crop = c;
    renderCropCanvas();
    if (immediate) processItem(item, false);
  }

  bindNumericInput(dom.cropXInput, {
    getBounds: function () { var it = getSelectedItem(); return { min: 0, max: it ? Math.max(0, it.origW - 1) : 0 }; },
    getFallback: function () { var it = getSelectedItem(); return it ? getValidCrop(it).x : 0; },
    onDraft: function (v) { updateCropField("x", v, false); },
    onCommit: function (v) { updateCropField("x", v, true); }
  });
  bindNumericInput(dom.cropYInput, {
    getBounds: function () { var it = getSelectedItem(); return { min: 0, max: it ? Math.max(0, it.origH - 1) : 0 }; },
    getFallback: function () { var it = getSelectedItem(); return it ? getValidCrop(it).y : 0; },
    onDraft: function (v) { updateCropField("y", v, false); },
    onCommit: function (v) { updateCropField("y", v, true); }
  });
  bindNumericInput(dom.cropWInput, {
    getBounds: function () { var it = getSelectedItem(); return { min: 1, max: it ? it.origW : 1 }; },
    getFallback: function () { var it = getSelectedItem(); return it ? getValidCrop(it).w : 1; },
    onDraft: function (v) { updateCropField("w", v, false); },
    onCommit: function (v) { updateCropField("w", v, true); }
  });
  bindNumericInput(dom.cropHInput, {
    getBounds: function () { var it = getSelectedItem(); return { min: 1, max: it ? it.origH : 1 }; },
    getFallback: function () { var it = getSelectedItem(); return it ? getValidCrop(it).h : 1; },
    onDraft: function (v) { updateCropField("h", v, false); },
    onCommit: function (v) { updateCropField("h", v, true); }
  });

  // Crop toolbar buttons
  dom.cropLockRatioCheck.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.cropLockRatio = e.target.checked;
    if (e.target.checked) {
      var c = getValidCrop(item);
      var r = item.settings.width / item.settings.height;
      var nw = c.w;
      var nh = Math.round(nw / r);
      if (nh > item.origH) { nh = item.origH; nw = Math.round(nh * r); }
      var nx = clamp(Math.round(c.x + (c.w - nw) / 2), 0, item.origW - nw);
      var ny = clamp(Math.round(c.y + (c.h - nh) / 2), 0, item.origH - nh);
      item.settings.crop = { x: nx, y: ny, w: Math.max(1, nw), h: Math.max(1, nh) };
      renderCropCanvas();
      processItem(item, false);
    }
  });

  dom.cropFullBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.crop = { x: 0, y: 0, w: item.origW, h: item.origH };
    renderCropCanvas();
    processItem(item, false);
  });

  dom.cropCenterBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    var r = item.settings.width / item.settings.height;
    var cw = item.origW;
    var ch = Math.round(cw / r);
    if (ch > item.origH) { ch = item.origH; cw = Math.round(ch * r); }
    var cx = Math.round((item.origW - cw) / 2);
    var cy = Math.round((item.origH - ch) / 2);
    item.settings.crop = { x: cx, y: cy, w: Math.max(1, cw), h: Math.max(1, ch) };
    renderCropCanvas();
    processItem(item, false);
  });

  dom.cropApplyBtn.addEventListener("click", function () {
    setViewMode("preview");
    showToast("裁剪区域已应用");
  });

  window.addEventListener("resize", function () {
    if (state.viewMode === "crop") renderCropCanvas();
  });

  /* --- Resolution, Lock & Ratio Presets --- */
  dom.resPresetGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".pill-btn");
    var item = getSelectedItem();
    if (!btn || !item) return;
    var w = Number(btn.getAttribute("data-w"));
    var h = Number(btn.getAttribute("data-h"));
    var g = gcd(w, h);
    item.settings.width = w;
    item.settings.height = h;
    item.settings.ratioW = w / g;
    item.settings.ratioH = h / g;
    item.settings.ratioMode = (w / g <= 32 && h / g <= 32) ? (w / g) + ":" + (h / g) : "free";
    scheduleUpdate(true);
  });

  dom.followOrigSizeBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    var w = clampDim(item.origW);
    var h = clampDim(item.origH);
    var g = gcd(w, h);
    item.settings.width = w;
    item.settings.height = h;
    item.settings.ratioMode = "orig";
    item.settings.ratioW = w / g;
    item.settings.ratioH = h / g;
    scheduleUpdate(true);
    showToast("已设为原图尺寸 " + w + "×" + h + " px");
  });

  dom.swapDimBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    var s = item.settings;
    var tw = s.width; s.width = s.height; s.height = tw;
    var tr = s.ratioW; s.ratioW = s.ratioH; s.ratioH = tr;
    if (s.ratioMode.indexOf(":") !== -1) {
      var parts = s.ratioMode.split(":");
      s.ratioMode = parts[1] + ":" + parts[0];
    }
    scheduleUpdate(true);
  });

  dom.lockAspectToggle.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.lockAspect = e.target.checked;
    if (!e.target.checked) {
      item.settings.ratioMode = "free";
    } else {
      var g = gcd(item.settings.width, item.settings.height);
      item.settings.ratioW = item.settings.width / g;
      item.settings.ratioH = item.settings.height / g;
    }
    syncInspectorToSelected();
  });

  dom.ratioPresetGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".pill-btn");
    var item = getSelectedItem();
    if (!btn || !item) return;
    var mode = btn.getAttribute("data-ratio");
    var s = item.settings;
    s.ratioMode = mode;

    if (mode === "free") {
      s.lockAspect = false;
      syncInspectorToSelected();
      return;
    }

    s.lockAspect = true;
    if (mode === "orig") {
      var g = gcd(item.origW, item.origH);
      s.ratioW = item.origW / g;
      s.ratioH = item.origH / g;
    } else {
      var parts = mode.split(":");
      s.ratioW = Number(parts[0]);
      s.ratioH = Number(parts[1]);
    }
    s.height = clampDim((s.width * s.ratioH) / s.ratioW);
    scheduleUpdate(true);
  });

  /* --- Format & Size Limit Controls --- */
  dom.fmtGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".pill-btn");
    var item = getSelectedItem();
    if (!btn || !item) return;
    var fmtKey = btn.getAttribute("data-fmt");
    item.settings.fmtKey = fmtKey;
    if (state.ruleMode === "appgallery") {
      if (fmtKey === "webp") { item.settings.sizeLimitVal = 200; item.settings.sizeLimitUnit = "KB"; }
      else if (fmtKey === "png" || fmtKey === "jpg" || fmtKey === "jpeg") { item.settings.sizeLimitVal = 5; item.settings.sizeLimitUnit = "MB"; }
    }
    scheduleUpdate(true);
  });

  dom.sizeLimitPresetGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".pill-btn");
    var item = getSelectedItem();
    if (!btn || !item) return;
    item.settings.sizeLimitVal = Number(btn.getAttribute("data-val"));
    item.settings.sizeLimitUnit = btn.getAttribute("data-unit");
    scheduleUpdate(true);
  });

  dom.sizeLimitUnit.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.sizeLimitUnit = e.target.value;
    scheduleUpdate(true);
  });

  dom.qualityRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.quality = clamp(Math.round(Number(e.target.value)), 1, 100);
    scheduleUpdate(false);
  });

  dom.autoCompressToggle.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.autoCompress = e.target.checked;
    scheduleUpdate(true);
  });

  dom.quickFixJpgBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.fmtKey = "jpg";
    item.settings.autoCompress = true;
    scheduleUpdate(true);
  });

  dom.quickFixWebpBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.fmtKey = "webp";
    item.settings.autoCompress = true;
    scheduleUpdate(true);
  });

  dom.quickFixScaleBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item || !item.sizeBytes) return;
    var maxB = getMaxBytes(item.settings);
    if (maxB <= 0) return;
    var factor = clamp(Math.sqrt(maxB / item.sizeBytes) * 0.88, 0.25, 0.9);
    item.settings.width = clampDim(item.settings.width * factor);
    item.settings.height = clampDim(item.settings.height * factor);
    scheduleUpdate(true);
    showToast("已按比例缩小输出尺寸至 " + item.settings.width + "×" + item.settings.height);
  });

  /* --- Transform, Background & Poster Controls --- */
  dom.fitGroup.addEventListener("click", function (e) {
    var btn = e.target.closest(".seg-btn");
    var item = getSelectedItem();
    if (!btn || !item) return;
    item.settings.fitMode = btn.getAttribute("data-fit");
    scheduleUpdate(true);
  });

  dom.zoomRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.zoom = clamp(Math.round(Number(e.target.value)), 10, 500);
    scheduleUpdate(false);
  });

  dom.panXRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.panX = Math.round(Number(e.target.value));
    scheduleUpdate(false);
  });

  dom.panYRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.panY = Math.round(Number(e.target.value));
    scheduleUpdate(false);
  });

  dom.rotateRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.rotate = clamp(Math.round(Number(e.target.value)), -180, 180);
    scheduleUpdate(false);
  });

  function stepRotate(delta) {
    var item = getSelectedItem();
    if (!item) return;
    var next = item.settings.rotate + delta;
    while (next > 180) next -= 360;
    while (next < -180) next += 360;
    item.settings.rotate = next;
    scheduleUpdate(true);
  }
  dom.rotLeftBtn.addEventListener("click", function () { stepRotate(-90); });
  dom.rotRightBtn.addEventListener("click", function () { stepRotate(90); });

  dom.flipHBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.flipH = !item.settings.flipH;
    scheduleUpdate(true);
  });

  dom.flipVBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.flipV = !item.settings.flipV;
    scheduleUpdate(true);
  });

  dom.resetTransformBtn.addEventListener("click", function () {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.zoom = 100;
    item.settings.panX = 0;
    item.settings.panY = 0;
    item.settings.rotate = 0;
    item.settings.flipH = false;
    item.settings.flipV = false;
    item.settings.crop = { x: 0, y: 0, w: item.origW, h: item.origH };
    scheduleUpdate(true);
    showToast("已重置当前照片的裁剪、缩放、位置与旋转");
  });

  dom.transparentBgToggle.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.transparentBg = e.target.checked;
    scheduleUpdate(true);
  });

  document.querySelectorAll(".swatch").forEach(function (sw) {
    sw.addEventListener("click", function () {
      var item = getSelectedItem();
      if (!item) return;
      item.settings.bgColor = sw.getAttribute("data-color");
      item.settings.transparentBg = false;
      scheduleUpdate(true);
    });
  });

  dom.bgColorInput.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.bgColor = e.target.value;
    item.settings.transparentBg = false;
    scheduleUpdate(false);
  });

  dom.paddingRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.padding = Number(e.target.value);
    scheduleUpdate(false);
  });

  dom.radiusRange.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.radius = Number(e.target.value);
    scheduleUpdate(false);
  });

  dom.shadowToggle.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.shadow = e.target.checked;
    scheduleUpdate(true);
  });

  dom.posterToggle.addEventListener("change", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.posterEnabled = e.target.checked;
    scheduleUpdate(true);
  });

  dom.posterTitleInput.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.posterTitle = e.target.value;
    scheduleUpdate(false);
  });

  dom.posterSubtitleInput.addEventListener("input", function (e) {
    var item = getSelectedItem();
    if (!item) return;
    item.settings.posterSubtitle = e.target.value;
    scheduleUpdate(false);
  });

  // Export & Batch (both Desktop Footer & Sticky Mobile Bar)
  dom.applyAllBtn.addEventListener("click", applyCurrentToAll);
  dom.downloadZipBtn.addEventListener("click", downloadAllZip);
  dom.downloadSingleBtn.addEventListener("click", downloadSingle);
  dom.downloadEachBtn.addEventListener("click", downloadAllIndividually);
  dom.mobileDownloadSingleBtn.addEventListener("click", downloadSingle);
  dom.mobileDownloadZipBtn.addEventListener("click", downloadAllZip);

  setInspectorTab("size");
  updateUI();
})();
