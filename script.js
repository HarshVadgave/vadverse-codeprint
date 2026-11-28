"use strict";
const A4 = { w: 210, h: 297 };
const PX = 25.4 / 96; // mm per CSS pixel at 1:1
const MIN_RATIO = 0.45; // below this share of on-screen size, warn
const HEADER_MM = 9;
const TYPES = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 30 * 1024 * 1024,
  MAX_SIDE = 12000;
const $ = (s) => document.querySelector(s);
const state = { code: [], out: null, zoom: 1, fit: true };
let uid = 0;

/* ---------- Layout: single source of truth for preview AND pdf ---------- */
/* Two independent components. Neither reads the other's size, and there is no shared scale factor. */
const CODE_MAX_FRAC = 0.6; // part of the printable height the code section may use (fixed, so it never depends on the output)
// CODE section: depends ONLY on the number of code screenshots, their aspect ratios, the printable width and the fixed row layout.
function layoutCode(codes, x0, y0, W, H, g) {
  const n = codes.length,
    sumA = codes.reduce((s, i) => s + i.w / i.h, 0);
  const rowH = Math.min((W - (n - 1) * g) / sumA, H * CODE_MAX_FRAC); // one shared row height, images keep their aspect ratio
  let x = x0;
  const boxes = codes.map((img, i) => {
    const w = (rowH * img.w) / img.h,
      b = { img, x, y: y0, w, h: rowH, role: "code " + (i + 1) };
    x += w + g;
    return b;
  });
  return { boxes, rowH };
}
// OUTPUT section: depends ONLY on its own aspect ratio, the printable width and the height left below the code section.
function layoutOutput(out, x0, y0, W, H, usedAbove) {
  const R = H - usedAbove; // R = H - (code height + standard gap)
  if (R < 1) return null;
  const w = Math.min(W, (R * out.w) / out.h),
    h = (w * out.h) / out.w; // contain-fit, never stretched
  // Sits one standard gap below the code section. When the height is the limit (h === R) its bottom edge
  // lands exactly on the bottom margin; when the width is the limit it stays close to the code, with no empty band.
  return { img: out, x: x0, y: y0 + usedAbove, w, h, role: "output" };
}
function computeLayout(codes, out, m, g, hh) {
  const x0 = m,
    y0 = m + hh,
    W = A4.w - 2 * m,
    H = A4.h - 2 * m - hh;
  const res = {
    items: [],
    minRatio: Infinity,
    codeRatio: Infinity,
    outRatio: Infinity,
    overlap: false,
    codeBottom: y0,
    outTop: null,
    valid: W > 20 && H > 20,
  };
  if (!res.valid || (!codes.length && !out)) return res;
  const add = (b) => {
    const q = b.w / (b.img.w * PX);
    res.minRatio = Math.min(res.minRatio, q);
    if (b.role === "output") res.outRatio = Math.min(res.outRatio, q);
    else res.codeRatio = Math.min(res.codeRatio, q);
    res.items.push(b);
  };
  let used = 0;
  if (codes.length) {
    const c = layoutCode(codes, x0, y0, W, H, g);
    c.boxes.forEach(add);
    res.codeBottom = y0 + c.rowH;
    used = c.rowH + g;
  }
  if (out) {
    const o = layoutOutput(out, x0, y0, W, H, used);
    if (!o) res.overlap = true;
    else {
      add(o);
      res.outTop = o.y;
      res.overlap = codes.length > 0 && o.y < res.codeBottom + g - 0.01;
    }
  }
  return res;
}
function currentLayout() {
  const m = clamp(+$("#margin").value, 0, 40),
    g = clamp(+$("#gap").value, 0, 20);
  const hh =
    $("#expNo").value.trim() || $("#expTitle").value.trim() ? HEADER_MM : 0;
  return { m, g, hh, ...computeLayout(state.code, state.out, m, g, hh) };
}
function clamp(v, a, b) {
  return isNaN(v) ? a : Math.min(b, Math.max(a, v));
}
function headerText() {
  const n = $("#expNo").value.trim(),
    t = $("#expTitle").value.trim();
  return [n && "Experiment " + n, t].filter(Boolean).join(": ");
}

/* ---------- Files ---------- */
function loadImage(file) {
  return new Promise((res, rej) => {
    const url = URL.createObjectURL(file),
      el = new Image();
    el.onload = () => {
      const w = el.naturalWidth,
        h = el.naturalHeight,
        bad = (m) => {
          URL.revokeObjectURL(url);
          rej(new Error(m));
        };
      if (!w || !h) return bad(file.name + " is empty.");
      if (w > MAX_SIDE || h > MAX_SIDE)
        return bad(
          `${file.name} is too large (${w}×${h}px). Resize it below ${MAX_SIDE}px.`,
        );
      res({
        id: ++uid,
        name: file.name,
        type: file.type,
        url,
        el,
        w,
        h,
        orig: { url, el, w, h },
        mode: "original",
        rect: null,
        procUrl: null,
        seen: false,
      });
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      rej(new Error(file.name + " could not be read as an image."));
    };
    el.src = url;
  });
}
async function addFiles(kind, files) {
  files = [...files];
  const isOut = kind === "out";
  if (isOut && files.length > 1) {
    toast(
      "Program output takes exactly one image. Using the first file.",
      "error",
    );
    files = files.slice(0, 1);
  }
  const added = [];
  for (const f of files) {
    if (!TYPES.includes(f.type)) {
      toast(`"${f.name}" is not supported. Use PNG, JPG or WebP.`, "error");
      continue;
    }
    if (f.size > MAX_BYTES) {
      toast(`"${f.name}" is over 30 MB.`, "error");
      continue;
    }
    if (!isOut && state.code.length >= 3) {
      toast(
        "Only 3 source code screenshots are allowed. Remove one first.",
        "error",
      );
      break;
    }
    try {
      const img = await loadImage(f);
      if (isOut) {
        if (state.out) freeImg(state.out);
        state.out = img;
      } else state.code.push(img);
      added.push(img);
    } catch (e) {
      toast(e.message, "error");
    }
  }
  render();
  for (const img of added) await editImage(img); // review auto-crop proposal for each new screenshot
}
function freeImg(img) {
  URL.revokeObjectURL(img.orig.url);
  if (img.procUrl) URL.revokeObjectURL(img.procUrl);
  if (img.el !== img.orig.el && img.el.width) img.el.width = img.el.height = 0;
}
function removeImg(kind, id) {
  if (kind === "out") {
    freeImg(state.out);
    state.out = null;
  } else {
    const i = state.code.findIndex((x) => x.id === id);
    freeImg(state.code[i]);
    state.code.splice(i, 1);
  }
  render();
}
function move(id, d) {
  const i = state.code.findIndex((x) => x.id === id),
    j = i + d;
  if (j < 0 || j >= state.code.length) return;
  [state.code[i], state.code[j]] = [state.code[j], state.code[i]];
  render();
}
function replaceImg(kind, id) {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = TYPES.join(",");
  inp.onchange = async () => {
    const f = inp.files[0];
    if (!f) return;
    if (!TYPES.includes(f.type))
      return toast(
        `"${f.name}" is not supported. Use PNG, JPG or WebP.`,
        "error",
      );
    try {
      const img = await loadImage(f);
      if (kind === "out") {
        freeImg(state.out);
        state.out = img;
      } else {
        const i = state.code.findIndex((x) => x.id === id);
        freeImg(state.code[i]);
        state.code[i] = img;
      }
      render();
      await editImage(img);
    } catch (e) {
      toast(e.message, "error");
    }
  };
  inp.click();
}

/* ---------- Rendering ---------- */
function thumbItem(img, kind, idx, total) {
  const li = document.createElement("li");
  const im = document.createElement("img");
  im.src = img.url;
  im.alt = "";
  const nm = document.createElement("div");
  nm.className = "nm";
  nm.textContent = img.name;
  const sm = document.createElement("small");
  sm.textContent = `${img.w} × ${img.h}px · ${{ auto: "Auto crop", manual: "Manual crop", original: "Original" }[img.mode]}`;
  nm.appendChild(sm);
  const tb = document.createElement("div");
  tb.className = "tb";
  const btn = (t, label, fn, dis) => {
    const b = document.createElement("button");
    b.textContent = t;
    b.title = label;
    b.setAttribute("aria-label", label);
    b.disabled = !!dis;
    b.onclick = fn;
    tb.appendChild(b);
  };
  if (kind === "code") {
    btn("↑", "Move earlier", () => move(img.id, -1), idx === 0);
    btn("↓", "Move later", () => move(img.id, 1), idx === total - 1);
  }
  btn("Crop", "Crop screenshot", () => editImage(img));
  btn("Replace", "Replace image", () => replaceImg(kind, img.id));
  btn("✕", "Remove image", () => removeImg(kind, img.id));
  li.append(im, nm, tb);
  return li;
}
function render() {
  $("#codeCount").textContent = state.code.length + " / 3";
  $("#outCount").textContent = (state.out ? 1 : 0) + " / 1";
  const cl = $("#codeList"),
    ol = $("#outList");
  cl.replaceChildren(
    ...state.code.map((im, i) => thumbItem(im, "code", i, state.code.length)),
  );
  ol.replaceChildren(...(state.out ? [thumbItem(state.out, "out")] : []));
  renderPreview();
}
function renderPreview() {
  const L = currentLayout(),
    page = $("#page"),
    stage = $("#stage");
  const base = Math.max(
    220,
    Math.min(stage.clientWidth - (innerWidth < 860 ? 20 : 40), 560),
  );
  if (state.fit) state.zoom = 1;
  const pw = base * state.zoom;
  page.style.width = pw + "px";
  const k = pw / A4.w; // px per mm
  page.replaceChildren();
  if (!L.items.length) {
    const e = document.createElement("div");
    e.className = "empty";
    e.textContent =
      "Add a code screenshot and an output screenshot to see your page.";
    page.appendChild(e);
  }
  const ht = headerText();
  if (ht) {
    const h = document.createElement("div");
    h.className = "hd";
    h.textContent = ht;
    h.style.cssText = `left:${L.m * k}px;top:${L.m * k}px;font-size:${((12 * 25.4) / 72) * k}px;line-height:1`;
    page.appendChild(h);
  }
  L.items.forEach((it) => {
    const im = document.createElement("img");
    im.src = it.img.url;
    im.alt = it.role;
    im.style.cssText = `left:${(it.x / A4.w) * 100}%;top:${(it.y / A4.h) * 100}%;width:${(it.w / A4.w) * 100}%;height:${(it.h / A4.h) * 100}%`;
    page.appendChild(im);
  });
  $("#zVal").textContent = Math.round(state.zoom * 100) + "%";
  const w = $("#warn"),
    msgs = problems(L);
  w.hidden = !msgs.length;
  w.textContent = msgs.join(" ");
}
function problems(L) {
  const msgs = [];
  if (!L.valid) msgs.push("Margins are too large for an A4 page. Reduce them.");
  else if (L.overlap)
    msgs.push(
      "The output would overlap the code screenshots. Crop the code screenshots further or use fewer of them.",
    );
  else if (L.items.length && L.minRatio < MIN_RATIO) {
    const part =
      L.outRatio < MIN_RATIO
        ? "The output screenshot has"
        : "The code screenshots have";
    msgs.push(
      `${part} to be scaled down to ${Math.round(L.minRatio * 100)}% of its on-screen size to fit, so text may be hard to read. Crop the code screenshots further, use fewer code screenshots, or reduce margins and spacing.`,
    );
  }
  return msgs;
}

/* ---------- PDF ---------- */
function toData(img) {
  // normalise via canvas (handles WebP, caps huge images)
  const cap = 4000,
    s = Math.min(1, cap / Math.max(img.w, img.h));
  const c = document.createElement("canvas");
  c.width = Math.round(img.w * s);
  c.height = Math.round(img.h * s);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img.el, 0, 0, c.width, c.height);
  const jpg = img.type === "image/jpeg";
  return {
    data: c.toDataURL(jpg ? "image/jpeg" : "image/png", 0.92),
    fmt: jpg ? "JPEG" : "PNG",
  };
}
async function generate() {
  if (!window.jspdf)
    return toast(
      "The PDF library did not load. Check your internet connection and reload.",
      "error",
    );
  if (!state.code.length)
    return toast("Add at least one source code screenshot.", "error");
  if (!state.out) return toast("Add the program output screenshot.", "error");
  const L = currentLayout();
  if (!L.valid) return toast("Margins are too large for an A4 page.", "error");
  const msgs = problems(L);
  if (msgs.length && !confirm(msgs.join(" ") + "\n\nGenerate the PDF anyway?"))
    return;
  const btn = $("#genBtn");
  btn.disabled = true;
  btn.textContent = "Generating…";
  try {
    await new Promise((r) => setTimeout(r, 30));
    const doc = new window.jspdf.jsPDF({
      unit: "mm",
      format: "a4",
      orientation: "portrait",
      compress: true,
    });
    doc.setFillColor(255, 255, 255);
    doc.rect(0, 0, A4.w, A4.h, "F");
    const ht = headerText();
    if (ht) {
      doc.setFont("helvetica", "bold");
      doc.setFontSize(12);
      doc.text(ht, L.m, L.m, { baseline: "top" });
    }
    for (const it of L.items) {
      const { data, fmt } = toData(it.img);
      doc.addImage(data, fmt, it.x, it.y, it.w, it.h, undefined, "FAST");
    }
    if (doc.getNumberOfPages() !== 1)
      throw new Error("Output was not exactly one page.");
    doc.save("CodePrint_Experiment.pdf");
    toast("PDF downloaded: CodePrint_Experiment.pdf", "success");
  } catch (e) {
    toast("Could not create the PDF: " + e.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Generate PDF";
  }
}

/* ---------- Smart auto-crop ---------- */
/* DETECT-START */
// Pure function: RGBA pixels of a downscaled copy -> content rectangle as fractions of the image.
function detectContent(d, w, h, marginPct) {
  const N = w * h,
    full = { fx: 0, fy: 0, fw: 1, fh: 1 },
    lum = new Float32Array(N),
    hist = new Uint32Array(4096);
  const key = (p) =>
    ((d[p] >> 4) << 8) | ((d[p + 1] >> 4) << 4) | (d[p + 2] >> 4);
  for (let i = 0, p = 0; i < N; i++, p += 4) {
    lum[i] = 0.299 * d[p] + 0.587 * d[p + 1] + 0.114 * d[p + 2];
    hist[key(p)]++;
  }
  let bi = 0;
  for (let i = 1; i < 4096; i++) if (hist[i] > hist[bi]) bi = i;
  let br = 0,
    bg = 0,
    bb = 0; // dominant background colour, refined in two passes
  for (let pass = 0; pass < 2; pass++) {
    let sr = 0,
      sg = 0,
      sb = 0,
      n = 0;
    for (let p = 0; p < N * 4; p += 4) {
      const ok =
        pass === 0
          ? key(p) === bi
          : Math.abs(d[p] - br) <= 10 &&
            Math.abs(d[p + 1] - bg) <= 10 &&
            Math.abs(d[p + 2] - bb) <= 10;
      if (ok) {
        sr += d[p];
        sg += d[p + 1];
        sb += d[p + 2];
        n++;
      }
    }
    br = sr / n;
    bg = sg / n;
    bb = sb / n;
  }
  const c = Math.max(4, Math.round(Math.min(w, h) / 90)),
    gw = Math.ceil(w / c),
    gh = Math.ceil(h / c),
    G = gw * gh;
  const hx = new Uint16Array(G),
    hy = new Uint16Array(G),
    nb = new Uint16Array(G),
    tot = new Uint16Array(G);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        g = ((y / c) | 0) * gw + ((x / c) | 0),
        p = i * 4;
      tot[g]++;
      if (
        Math.abs(d[p] - br) <= 6 &&
        Math.abs(d[p + 1] - bg) <= 6 &&
        Math.abs(d[p + 2] - bb) <= 6
      )
        nb[g]++;
      if (x < w - 1 && Math.abs(lum[i + 1] - lum[i]) >= 14) hx[g]++; // text has edges in BOTH directions,
      if (y < h - 1 && Math.abs(lum[i + w] - lum[i]) >= 14) hy[g]++; // straight panel borders only in one
    }
  const tex = new Uint8Array(G),
    keep = new Uint8Array(G);
  for (let g = 0; g < G; g++)
    tex[g] = hx[g] >= 1 && hy[g] >= 1 && hx[g] + hy[g] >= 3 ? 1 : 0;
  let M = 0;
  for (let gy = 0; gy < gh; gy++)
    for (let gx = 0; gx < gw; gx++) {
      // drop isolated specks (icons, noise)
      if (!tex[gy * gw + gx]) continue;
      let n = -1;
      for (let yy = Math.max(0, gy - 3); yy <= Math.min(gh - 1, gy + 3); yy++)
        for (let xx = Math.max(0, gx - 3); xx <= Math.min(gw - 1, gx + 3); xx++)
          n += tex[yy * gw + xx];
      if (n >= 2) {
        keep[gy * gw + gx] = 1;
        M++;
      }
    }
  if (M < 6)
    return {
      ...full,
      reliable: false,
      note: "No clear content boundaries were found.",
    };
  // main panel = largest connected region of background-coloured cells
  const seen = new Uint8Array(G),
    st = new Int32Array(G);
  let P = null;
  for (let s0 = 0; s0 < G; s0++) {
    if (seen[s0] || nb[s0] < tot[s0] * 0.5) continue;
    let sp = 0,
      n = 0,
      x0 = gw,
      y0 = gh,
      x1 = 0,
      y1 = 0;
    st[sp++] = s0;
    seen[s0] = 1;
    while (sp) {
      const g = st[--sp],
        gx = g % gw,
        gy = (g / gw) | 0;
      n++;
      x0 = Math.min(x0, gx);
      x1 = Math.max(x1, gx);
      y0 = Math.min(y0, gy);
      y1 = Math.max(y1, gy);
      for (const q of [
        gx > 0 && g - 1,
        gx < gw - 1 && g + 1,
        gy > 0 && g - gw,
        gy < gh - 1 && g + gw,
      ])
        if (q !== false && !seen[q] && nb[q] >= tot[q] * 0.5) {
          seen[q] = 1;
          st[sp++] = q;
        }
    }
    if (!P || n > P.n)
      P = { n, x0: x0 - 3, y0: y0 - 3, x1: x1 + 3, y1: y1 + 3 };
  }
  const cells = [];
  let inside = 0;
  for (let g = 0; g < G; g++)
    if (keep[g]) {
      const gx = g % gw,
        gy = (g / gw) | 0,
        inP = !!P && gx >= P.x0 && gx <= P.x1 && gy >= P.y0 && gy <= P.y1;
      cells.push([gx, gy, inP]);
      if (inP) inside++;
    }
  // If a lot of text lies outside the main panel (mixed backgrounds) keep everything, to be safe.
  const useInside = inside >= 6 && (M - inside) / M <= 0.25;
  let x0 = gw,
    y0 = gh,
    x1 = 0,
    y1 = 0;
  for (const [gx, gy, inP] of cells)
    if (inP || !useInside) {
      x0 = Math.min(x0, gx);
      x1 = Math.max(x1, gx);
      y0 = Math.min(y0, gy);
      y1 = Math.max(y1, gy);
    }
  const pad = c + (marginPct / 100) * Math.min(w, h);
  const X0 = Math.max(0, x0 * c - pad),
    Y0 = Math.max(0, y0 * c - pad),
    X1 = Math.min(w, (x1 + 1) * c + pad),
    Y1 = Math.min(h, (y1 + 1) * c + pad);
  const area = ((X1 - X0) * (Y1 - Y0)) / (w * h);
  if (area < 0.03)
    return {
      ...full,
      reliable: false,
      note: "The detected area is very small, so it may be wrong.",
    };
  if (area > 0.94)
    return { ...full, reliable: true, note: "Nothing significant to trim." };
  return {
    fx: X0 / w,
    fy: Y0 / h,
    fw: (X1 - X0) / w,
    fh: (Y1 - Y0) / h,
    reliable: true,
    note:
      `Detected content (${Math.round(area * 100)}% of the image).` +
      (useInside
        ? ""
        : " Mixed backgrounds found, so a wider area was kept to be safe."),
  };
}
/* DETECT-END */

async function analyseAuto(img, marginPct) {
  const o = img.orig,
    s = Math.min(1, 800 / Math.max(o.w, o.h));
  const cv = document.createElement("canvas"),
    w = (cv.width = Math.max(1, Math.round(o.w * s))),
    h = (cv.height = Math.max(1, Math.round(o.h * s)));
  await new Promise((r) => setTimeout(r, 0));
  const ctx = cv.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(o.el, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h).data;
  cv.width = cv.height = 0; // release the temporary canvas
  const r = detectContent(d, w, h, marginPct);
  const x = Math.max(0, Math.floor(r.fx * o.w)),
    y = Math.max(0, Math.floor(r.fy * o.h));
  const x2 = Math.min(o.w, Math.ceil((r.fx + r.fw) * o.w)),
    y2 = Math.min(o.h, Math.ceil((r.fy + r.fh) * o.h));
  return {
    rect: { x, y, w: x2 - x, h: y2 - y },
    reliable: r.reliable,
    note: r.note,
  };
}
async function applyCrop(img, mode, r) {
  const o = img.orig,
    full =
      mode === "original" ||
      (r.x === 0 && r.y === 0 && r.w >= o.w && r.h >= o.h);
  const oldEl = img.el,
    oldUrl = img.procUrl;
  if (full) {
    img.el = o.el;
    img.url = o.url;
    img.w = o.w;
    img.h = o.h;
    img.mode = "original";
    img.rect = null;
    img.procUrl = null;
  } else {
    const cv = document.createElement("canvas");
    cv.width = r.w;
    cv.height = r.h;
    cv.getContext("2d").drawImage(o.el, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const blob = await new Promise((res) => cv.toBlob(res, "image/png"));
    if (!blob) throw new Error("Canvas could not export the crop.");
    img.procUrl = URL.createObjectURL(blob);
    img.el = cv;
    img.url = img.procUrl;
    img.w = r.w;
    img.h = r.h;
    img.mode = mode;
    img.rect = { ...r };
  }
  if (oldUrl) URL.revokeObjectURL(oldUrl); // only after the new state is safely in place
  if (oldEl !== o.el && oldEl !== img.el) oldEl.width = oldEl.height = 0;
}

/* ---------- Crop editor ---------- */
const ed = {
  img: null,
  mode: "original",
  rect: null,
  start: null,
  zoom: 1,
  scale: 1,
  drag: null,
  margin: 2,
  resolve: null,
  raf: 0,
};
const fullRect = (o) => ({ x: 0, y: 0, w: o.w, h: o.h });
function editImage(img) {
  return new Promise((res) => {
    ed.img = img;
    ed.resolve = res;
    ed.zoom = 1;
    ed.drag = null;
    ed.start = { mode: img.mode, rect: img.rect ? { ...img.rect } : null };
    ed.mode = img.mode;
    ed.rect = img.rect ? { ...img.rect } : fullRect(img.orig);
    $("#cropName").textContent = img.name;
    $("#edImg").src = img.orig.url;
    $("#cropNote").textContent = "";
    $("#cropModal").hidden = false;
    document.body.style.overflow = "hidden";
    layoutEditor();
    setMode(ed.mode);
    if (!img.seen) {
      img.seen = true;
      doAuto();
    } else refreshEd();
    $("#cropApply").focus();
  });
}
function closeEditor() {
  $("#cropModal").hidden = true;
  document.body.style.overflow = "";
  $("#edImg").removeAttribute("src");
  const p = $("#edPrev");
  p.width = p.height = 1;
  ed.img = null;
  if (ed.resolve) {
    const r = ed.resolve;
    ed.resolve = null;
    r();
  }
}
function layoutEditor() {
  if (!ed.img) return;
  const o = ed.img.orig,
    st = $("#edStage"),
    fit = Math.min(
      (st.clientWidth - 26) / o.w,
      Math.max(220, innerHeight * 0.5) / o.h,
    );
  ed.scale = Math.max(0.01, fit * ed.zoom);
  const wr = $("#edWrap");
  wr.style.width = o.w * ed.scale + "px";
  wr.style.height = o.h * ed.scale + "px";
  $("#edZoom").textContent = Math.round(ed.zoom * 100) + "%";
  refreshEd();
}
function setMode(m) {
  ed.mode = m;
  document
    .querySelectorAll("[data-mode]")
    .forEach((b) => b.classList.toggle("on", b.dataset.mode === m));
}
function refreshEd() {
  if (!ed.img) return;
  const o = ed.img.orig,
    r = ed.rect,
    k = ed.scale,
    el = $("#edRect");
  el.style.cssText = `left:${r.x * k}px;top:${r.y * k}px;width:${r.w * k}px;height:${r.h * k}px`;
  $("#edDims").textContent = `Original: ${o.w} × ${o.h}px`;
  $("#edCrop").textContent =
    `Cropped: ${r.w} × ${r.h}px (${Math.round(((r.w * r.h) / (o.w * o.h)) * 100)}% of original)`;
  cancelAnimationFrame(ed.raf);
  ed.raf = requestAnimationFrame(() => {
    if (!ed.img) return;
    const cv = $("#edPrev"),
      s = Math.min(1, 320 / r.w, 240 / r.h);
    cv.width = Math.max(1, Math.round(r.w * s));
    cv.height = Math.max(1, Math.round(r.h * s));
    cv.getContext("2d").drawImage(
      o.el,
      r.x,
      r.y,
      r.w,
      r.h,
      0,
      0,
      cv.width,
      cv.height,
    );
  });
}
async function doAuto() {
  const img = ed.img;
  if (!img) return;
  $("#cropNote").textContent = "Analysing…";
  try {
    const r = await analyseAuto(img, ed.margin);
    if (ed.img !== img) return;
    ed.rect = r.rect;
    setMode("auto");
    refreshEd();
    $("#cropNote").textContent =
      r.note +
      (r.reliable
        ? " Check the box, then apply."
        : " The full image is kept. Try Manual Crop for a better result.");
  } catch (e) {
    if (ed.img === img)
      $("#cropNote").textContent =
        "Auto crop failed. Your original is untouched. Try Manual Crop.";
  }
}
async function applyEd() {
  const img = ed.img,
    o = img.orig,
    r = ed.rect;
  if (
    !r ||
    !(r.w >= 1 && r.h >= 1) ||
    r.x < 0 ||
    r.y < 0 ||
    r.x + r.w > o.w ||
    r.y + r.h > o.h
  )
    return toast("That crop selection is not valid.", "error");
  const b = $("#cropApply");
  b.disabled = true;
  try {
    await applyCrop(img, ed.mode, r);
    render();
    toast(
      img.mode === "original"
        ? "Using the original screenshot."
        : `Crop applied: ${img.w} × ${img.h}px.`,
      "success",
    );
    closeEditor();
  } catch (e) {
    toast("Crop failed. Your original is unchanged.", "error");
  } finally {
    b.disabled = false;
  }
}
function edDown(e) {
  if (!ed.img) return;
  ed.drag = {
    h: e.target.dataset.h || "move",
    x: e.clientX,
    y: e.clientY,
    r: { ...ed.rect },
  };
  if (ed.mode !== "manual") setMode("manual");
  try {
    e.target.setPointerCapture(e.pointerId);
  } catch (_) {}
  e.preventDefault();
}
function edMove(e) {
  const dg = ed.drag;
  if (!dg) return;
  const o = ed.img.orig,
    dx = (e.clientX - dg.x) / ed.scale,
    dy = (e.clientY - dg.y) / ed.scale,
    r0 = dg.r,
    h = dg.h;
  const MIN = Math.max(1, Math.min(20, Math.floor(Math.min(o.w, o.h) / 2)));
  let x1 = r0.x,
    y1 = r0.y,
    x2 = r0.x + r0.w,
    y2 = r0.y + r0.h;
  if (h === "move") {
    x1 = clamp(r0.x + dx, 0, o.w - r0.w);
    y1 = clamp(r0.y + dy, 0, o.h - r0.h);
    x2 = x1 + r0.w;
    y2 = y1 + r0.h;
  } else {
    if (h.includes("w")) x1 = clamp(x1 + dx, 0, x2 - MIN);
    if (h.includes("e")) x2 = clamp(x2 + dx, x1 + MIN, o.w);
    if (h.includes("n")) y1 = clamp(y1 + dy, 0, y2 - MIN);
    if (h.includes("s")) y2 = clamp(y2 + dy, y1 + MIN, o.h);
  }
  ed.rect = {
    x: Math.round(x1),
    y: Math.round(y1),
    w: Math.round(x2 - x1),
    h: Math.round(y2 - y1),
  };
  refreshEd();
}
const er = $("#edRect");
er.onpointerdown = edDown;
er.onpointermove = edMove;
er.onpointerup = er.onpointercancel = () => {
  ed.drag = null;
};
$("#cropAuto").onclick = doAuto;
$("#cropManual").onclick = () => {
  setMode("manual");
  $("#cropNote").textContent =
    "Drag the box to move it, or drag its edges and corners to resize.";
};
$("#cropOrig").onclick = () => {
  ed.rect = fullRect(ed.img.orig);
  setMode("original");
  refreshEd();
  $("#cropNote").textContent = "The complete screenshot will be used.";
};
$("#cropReset").onclick = () => {
  ed.mode = ed.start.mode;
  ed.rect = ed.start.rect ? { ...ed.start.rect } : fullRect(ed.img.orig);
  setMode(ed.mode);
  refreshEd();
  $("#cropNote").textContent =
    "Selection reset to how it was when you opened this editor.";
};
$("#cropApply").onclick = applyEd;
$("#cropClose").onclick = closeEditor;
$("#edMargin").oninput = (e) => {
  ed.margin = clamp(+e.target.value, 0, 10);
  if (ed.mode === "auto") doAuto();
};
const edZoom = (d) => {
  ed.zoom = clamp(+(ed.zoom + d).toFixed(2), 0.5, 4);
  layoutEditor();
};
$("#edZIn").onclick = () => edZoom(0.25);
$("#edZOut").onclick = () => edZoom(-0.25);
$("#edZFit").onclick = () => {
  ed.zoom = 1;
  layoutEditor();
};
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && ed.img) closeEditor();
});
addEventListener("resize", layoutEditor);

/* ---------- UI wiring ---------- */
function toast(msg, type = "") {
  const t = document.createElement("div");
  t.className = "toast " + type;
  t.textContent = msg;
  $("#toasts").appendChild(t);
  setTimeout(() => t.remove(), 4500);
}
function zone(dropId, inputId, kind) {
  const d = $(dropId),
    inp = $(inputId);
  d.onclick = () => inp.click();
  d.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      inp.click();
    }
  };
  inp.onchange = () => {
    addFiles(kind, inp.files);
    inp.value = "";
  };
  ["dragenter", "dragover"].forEach((ev) =>
    d.addEventListener(ev, (e) => {
      e.preventDefault();
      d.classList.add("over");
    }),
  );
  ["dragleave", "drop"].forEach((ev) =>
    d.addEventListener(ev, (e) => {
      e.preventDefault();
      d.classList.remove("over");
    }),
  );
  d.addEventListener("drop", (e) => addFiles(kind, e.dataTransfer.files));
}
zone("#codeDrop", "#codeInput", "code");
zone("#outDrop", "#outInput", "out");
["#expNo", "#expTitle", "#margin", "#gap"].forEach((s) =>
  $(s).addEventListener("input", renderPreview),
);
$("#genBtn").onclick = generate;
$("#printBtn").onclick = () => {
  state.fit = true;
  renderPreview();
  window.print();
};
$("#resetBtn").onclick = () => {
  [...state.code, state.out].filter(Boolean).forEach(freeImg);
  state.code = [];
  state.out = null;
  ["#expNo", "#expTitle"].forEach((s) => ($(s).value = ""));
  $("#margin").value = 10;
  $("#gap").value = 4;
  state.fit = true;
  render();
  toast("Everything was cleared.");
};
const zoomBy = (d) => {
  state.fit = false;
  state.zoom = clamp(+(state.zoom + d).toFixed(2), 0.4, 2.5);
  renderPreview();
};
$("#zIn").onclick = () => zoomBy(0.15);
$("#zOut").onclick = () => zoomBy(-0.15);
$("#zFit").onclick = () => {
  state.fit = true;
  renderPreview();
};
addEventListener("resize", renderPreview);
render();
