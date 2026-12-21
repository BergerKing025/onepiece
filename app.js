/* One Piece Log — vanilla JS, no build step. Ratings live in localStorage on your device. */
(() => {
"use strict";

// ---------- tiny helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const sum = a => a.reduce((x, y) => x + y, 0);
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const f2 = v => (v == null ? "–" : v.toFixed(2));
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const fmtDate = s => s ? new Date(s + "T00:00:00Z").toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" }) : "";
const initials = n => n.split(/[\s.]+/).filter(Boolean).slice(0, 2).map(w => w[0]).join("").toUpperCase();

const LS_R = "oplog.ratings.v1", LS_S = "oplog.settings.v1";
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { toast("Couldn't save on this device"); } if (typeof syncTouch === "function") syncTouch(k); }
};

// ---------- state ----------
let D, byN = {}, R = store.get(LS_R, {}), S = Object.assign({ cover: true, cols: 3 }, store.get(LS_S, {}));
const LS_E = "oplog.edits.v1";
let BASE, baseN = new Set();
let ALIASES = {}, IMG = { characters: [], volumes: [] }, charImgMap = new Map(), volImgMap = new Map();
const LS_P = "oplog.photos.v1";
let PHOTOS = store.get(LS_P, {});
let EDITS = (() => { const e = store.get(LS_E, null); return e && e.chapters && Array.isArray(e.added) ? e : { chapters: {}, added: [] }; })();
const ui = { rankBy: "saga", rankAll: false, q: "", saga: "", arc: "", rf: "", vol: "", sort: "n", limit: 120, cq: "", cLimit: 80,
             vSaga: "", vDone: false, vSort: "vol", insMode: "saga", charMode: "saga", insN: 15, bestMin: 10, storyBy: "saga", pageSize: 120 };
const LS_U = "oplog.ui.v1", UI_KEYS = ["rankBy", "rankAll", "insMode", "insN", "bestMin", "storyBy", "charMode", "vSaga", "vDone", "vSort"];
const UIS = store.get(LS_U, {}), OPEN = new Set(Array.isArray(UIS.open) ? UIS.open : []);
for (const k of UI_KEYS) if (k in UIS) ui[k] = UIS[k];
ui.openSagas = new Set(Array.isArray(UIS.sagas) ? UIS.sagas : []);
const dk = key => `data-dk="${esc(key)}" ${OPEN.has(key) ? "open" : ""}`;
function uiSave() {
  const o = {}; for (const k of UI_KEYS) o[k] = ui[k];
  o.sagas = [...ui.openSagas]; o.open = [...OPEN].slice(-300);
  try { localStorage.setItem(LS_U, JSON.stringify(o)); } catch {}
}
document.addEventListener("toggle", e => { const d = e.target; if (d && d.dataset && d.dataset.dk) { d.open ? OPEN.add(d.dataset.dk) : OPEN.delete(d.dataset.dk); uiSave(); } }, true);
let idx = null; // character index, rebuilt when cover-story setting changes

const rt = c => (c.n in R ? R[c.n] : c.rating);
const charsOf = c => (S.cover && c.coverChars.length ? [...new Set([...c.chars, ...c.coverChars])] : c.chars);
function avg(list) {
  const r = list.map(rt).filter(v => v != null);
  return { avg: r.length ? sum(r) / r.length : null, n: r.length, total: list.length };
}

function buildIndex() {
  const byChar = new Map();
  for (const c of D.chapters) for (const name of charsOf(c)) {
    if (!byChar.has(name)) byChar.set(name, []);
    byChar.get(name).push(c);
  }
  idx = { byChar, bySlug: new Map(D.characters.map(x => [x.slug, x.name])) };
}
const grp = (list, key) => { const m = new Map(); for (const c of list) { const k = key(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); } return m; };
const sagaTotals = () => grp(D.chapters, c => c.saga);
const arcTotals = () => grp(D.chapters, c => c.arc);

// ---------- rating colors: red (1) to green (10); 11 is its own thing ----------
const RSTOPS = ["#c93a3a", "#e0603f", "#e8803a", "#eda23a", "#efc23f", "#d3cf45", "#a9cf4f", "#7cc656", "#4fb85f", "#2fa866"];
const hexMix = (a, b, t) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
function rateVars(v) {
  if (v == null || v >= 11) return "";
  const x = Math.min(10, Math.max(1, v)) - 1, i = Math.min(8, Math.floor(x));
  return `--rb:${hexMix(RSTOPS[i], RSTOPS[i + 1], x - i)};--rf:${v < 2.6 ? "#fff" : "#10222b"}`;
}
const rateCls = v => (v != null && v >= 11 ? "eleven" : "");

// ---------- saga and arc colors: one hue per saga, arcs are shades of it ----------
const SAGA_HUES = { "East Blue": "#2e79c7", "Alabasta": "#d8a02f", "Sky Island": "#6fb8e8", "Water Seven": "#2a9d8f", "Thriller Bark": "#7b4bb7", "Summit War": "#c0392b", "Fish-Man Island": "#e56b9a", "Dressrosa": "#e8742a", "Whole Cake Island": "#8c5a2b", "Wano Country": "#3f8f4f", "Final": "#5b6575" };
const sagaColor = s => SAGA_HUES[s] || "#6b7b88";
let ARC_COLORS = null;
function arcColor(name) {
  if (!ARC_COLORS || ARC_COLORS.n !== D.arcs.length) {
    const m = new Map(); const by = grp(D.arcs, a => a.saga);
    for (const [sg, arcs] of by) arcs.forEach((a, i) => {
      const u = arcs.length > 1 ? i / (arcs.length - 1) : 0.5, [h, sat] = hexHsl(sagaColor(sg));
      m.set(a.name, `hsl(${Math.round(h + (u - 0.5) * 44)} ${Math.round(Math.max(sat, 0.5) * 100)}% ${Math.round((0.34 + u * 0.34) * 100)}%)`);
    });
    ARC_COLORS = { n: D.arcs.length, m };
  }
  return ARC_COLORS.m.get(name) || "#6b7b88";
}
function hexHsl(x) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16) / 255), mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn, l = (mx + mn) / 2;
  let h = 0; if (d) h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, d ? d / (1 - Math.abs(2 * l - 1)) : 0];
}
const dot = c => `<i class="dot" style="background:${c}"></i>`;

// ---------- ui atoms ----------
function ratingBadge(c) {
  const r = rt(c);
  return `<span class="rt ${r == null ? "empty" : rateCls(r)}" style="${rateVars(r)}">${r == null ? "Rate" : r}</span>`;
}
function chapterRow(c, { showArc = true, tag = "" } = {}) {
  return `<a class="item" href="#/chapter/${c.n}">
    <span class="n">${c.n}</span>
    <span class="grow"><span class="t">${esc(c.title || "Untitled")}</span>
    <span class="m">${tag ? `<span class="tag">${esc(tag)}</span>` : ""}${showArc ? dot(arcColor(c.arc)) + esc(c.arc) + (c.vol ? ", vol. " + c.vol : "") : (c.date ? fmtDate(c.date) : "")}</span></span>
    ${ratingBadge(c)}</a>`;
}
function volCoverImg(n) {
  // If no volume files are listed in images/index.json, fall back to the naming pattern Volume_001.png
  const f = volImgMap.get(n) || (IMG.volumes.length ? null : `Volume_${String(n).padStart(3, "0")}.png`);
  return f ? `<img src="images/volumes/${encodeURIComponent(f)}" alt="" loading="lazy" onerror="this.remove()">` : ""; }
function avatar(name, cls = "") {
  const f = charImgMap.get(name), ph = PHOTOS[name];
  return `<span class="avatar ${cls}" aria-hidden="true">${esc(initials(name))}${ph ? `<img src="${ph.d}" alt="">` : f ? `<img src="images/characters/${encodeURIComponent(f)}" alt="" loading="lazy" onerror="this.remove()">` : ""}</span>`;
}
function hbars(rows, color) { // rows: [{label, value, total, main?, cover?, href?, text?}]
  return `<div class="bars" ${color ? `style="--bar:${color}"` : ""}>${rows.map(r => {
    const tag = r.href ? "a" : "div", w = v => (r.total ? (v / r.total) * 100 : 0);
    const fill = r.main != null ? `<i style="width:${w(r.main)}%"></i><i class="cv" style="width:${w(r.cover)}%"></i>` : `<i style="width:${Math.max(w(r.value), r.value ? 1.5 : 0)}%"></i>`;
    return `<${tag} class="b" ${r.href ? `href="${r.href}"` : ""} style="text-decoration:none;color:inherit">
      <span class="top2"><span class="nm">${esc(r.label)}</span><span class="vl">${r.text ?? `${r.value} / ${r.total}${r.cover ? ` (${r.main} main, ${r.cover} cover)` : ""}`}</span></span>
      <span class="track">${fill}</span></${tag}>`;
  }).join("")}</div>`;
}
// Sagas-tab style rows that open to a list of chapters. rows need {label, value, total, l, color, dkey, main?, cover?}.
function storyOpen(rows, rowHtml) {
  return `<div class="list stories">${rows.map(r => {
    const w = v => (r.total ? (v / r.total) * 100 : 0), a = avg(r.l);
    const fill = r.main != null ? `<i style="width:${w(r.main)}%"></i><i class="cv" style="width:${w(r.cover)}%"></i>` : `<i style="width:${Math.max(w(r.value), r.value ? 1.5 : 0)}%"></i>`;
    return `<details class="sbd" style="--c:${r.color}" ${dk(r.dkey)}><summary class="story" style="--c:${r.color}"><span class="grow"><span class="t">${esc(r.label)}</span>
      <span class="m">${r.value} of ${r.total} chapters${r.cover ? `, ${r.cover} cover` : ""}</span><span class="mini">${fill}</span></span>
      ${a.avg != null ? `<span class="rt ${rateCls(a.avg)}" style="${rateVars(a.avg)}">${a.avg.toFixed(2)}</span>` : ""}
      <span class="chev-i" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></span></summary>
      <div class="list bd-list">${r.l.map(rowHtml).join("")}</div></details>`;
  }).join("")}</div>`;
}
const seg = (name, opts, cur, label = "") => `<div class="seg" role="group"${label ? ` aria-label="${label}"` : ""}>${opts.map(([v, l]) => `<button data-act="${name}" data-v="${v}" aria-pressed="${String(cur) === String(v)}">${l}</button>`).join("")}</div>`;

// ---------- pages ----------
const GEAR = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>`;
function pageStats() {
  const all = avg(D.chapters);
  const released = D.chapters.filter(c => c.date);
  const nextUn = D.chapters.find(c => rt(c) == null && c.chars.length);
  const items = rankItems(ui.rankBy);
  const shown = ui.rankAll ? items : items.slice(0, ui.rankBy === "saga" ? 11 : 10);
  const bins = []; for (let v = 3.5; v <= 11; v += .5) bins.push(v);
  const counts = bins.map(b => D.chapters.filter(c => rt(c) === b).length);
  const maxC = Math.max(...counts, 1);
  const best = D.chapters.filter(c => rt(c) != null).sort((a, b) => rt(b) - rt(a) || a.n - b.n).slice(0, 10);

  return `<div class="row" style="justify-content:space-between;align-items:flex-start"><h1>Your ratings</h1><button class="icon-btn" data-act="settings" aria-label="Settings">${GEAR}</button></div>
  <p class="sub">${all.n} of ${D.chapters.length} chapters rated.</p>
  <section class="card">
    <div class="row between" style="align-items:flex-end">
      <div><div class="big" style="font-size:72px">${all.avg == null ? "–" : all.avg.toFixed(2)}</div><div class="muted small">average rating</div></div>
      <div style="text-align:right"><div class="big" style="font-size:40px">${pct(all.n, D.chapters.length)}%</div><div class="muted small">${all.n} rated</div></div>
    </div>
    <div class="progress" style="margin:14px 0 12px"><i style="width:${pct(all.n, D.chapters.length)}%"></i></div>
    ${nextUn ? `<button class="btn gold block" data-act="rate" data-n="${nextUn.n}">Rate chapter ${nextUn.n}</button>` : ""}
  </section>

  <h2>Favorites</h2>
  ${seg("rankBy", [["saga", "Sagas"], ["arc", "Arcs"], ["vol", "Volumes"]], ui.rankBy)}
  <p class="muted small" style="margin:8px 2px">Average rating. Hollow dots have fewer than 3 rated chapters.</p>
  <div class="list" style="padding-top:6px">
    <div class="axis"><span>4</span><span>6</span><span>8</span><span>10</span></div>
    ${shown.map(rankRow).join("")}
  </div>
  ${items.length > shown.length ? `<button class="btn ghost block more" data-act="rankAll">Show all ${items.length}</button>` : (ui.rankAll && items.length > 11 ? `<button class="btn ghost block more" data-act="rankAll">Show fewer</button>` : "")}

  <h2>How you rate</h2>
  <section class="card">
    <div class="hist">${counts.map(c => `<div class="col"><span>${c || ""}</span><i style="height:${(c / maxC) * 78}%"></i></div>`).join("")}</div>
    <div class="hist-x">${bins.map(b => `<span>${Number.isInteger(b) ? b : ""}</span>`).join("")}</div>
  </section>

  <h2>Top chapters</h2>
  <div class="list">${best.length ? best.map(c => chapterRow(c)).join("") : `<div class="empty">Rate some chapters to see them here.</div>`}</div>

  ${insightsHtml()}`;
}
function rankItems(by) {
  let items;
  if (by === "saga") items = [...sagaTotals()].map(([k, l]) => ({ label: k, sub: "", color: sagaColor(k), href: `#/saga/${encodeURIComponent(k)}`, ...avg(l) }));
  else if (by === "arc") items = [...arcTotals()].map(([k, l]) => ({ label: k, sub: l[0].saga, color: arcColor(k), href: `#/arc/${encodeURIComponent(k)}`, ...avg(l) }));
  else items = [...grp(D.chapters.filter(c => c.vol), c => c.vol)].map(([k, l]) => ({ label: "Volume " + k, sub: l[0].saga, color: sagaColor(l[0].saga), href: `#/volume/${k}`, ...avg(l) }));
  return items.filter(i => i.n).sort((a, b) => b.avg - a.avg || b.n - a.n);
}
function rankRow(i) {
  const x = Math.min(100, Math.max(0, ((i.avg - 4) / 6) * 100));
  return `<a class="rank" href="${i.href}" style="text-decoration:none;color:inherit">
    <span class="top2"><span class="nm">${i.color ? dot(i.color) : ""}${esc(i.label)} <span class="muted small">${esc(i.sub)}${i.sub ? ", " : ""}${i.n} rated</span></span><span class="vl">${f2(i.avg)}</span></span>
    <span class="dotrack ${i.n < 3 ? "low" : ""}"><i style="left:${x}%"></i></span></a>`;
}

// --- volumes ---
function volumeList() {
  const m = grp(D.chapters, c => c.vol ?? 0);
  return [...m].sort((a, b) => (a[0] || 1e9) - (b[0] || 1e9)).map(([vol, list]) => ({ vol, list, ...avg(list), saga: [...new Set(list.map(c => c.saga))].join(" / ") }));
}
function shelfHtml() {
  let vols = volumeList().filter(v => !ui.vSaga || v.list.some(c => c.saga === ui.vSaga));
  if (ui.vDone) vols = vols.filter(v => v.vol && v.n < v.total);
  if (ui.vSort === "rating") vols = vols.filter(v => v.avg != null).sort((a, b) => b.avg - a.avg || a.vol - b.vol).concat(vols.filter(v => v.avg == null));
  if (!vols.length) return `<div class="empty">No volumes match.</div>`;
  const cols = Math.min(5, Math.max(1, +S.cols || 3));
  return `<div class="shelf" data-cols="${cols}">${vols.map(v => `
    <a class="vol" href="#/volume/${v.vol}" style="text-decoration:none;color:inherit">
      <div class="cover"><div class="ph"><span class="vn">${v.vol || "New"}</span><span class="sg">${esc(v.saga)}</span></div>${v.vol ? volCoverImg(v.vol) : ""}
        ${v.avg != null ? `<span class="avg"><span class="rt ${rateCls(v.avg)}" style="${rateVars(v.avg)}">${v.avg.toFixed(1)}</span></span>` : ""}</div>
      <div class="cap"><b>${v.vol ? "Vol. " + v.vol : "Uncollected"}</b><span class="muted">ch. ${v.list[0].n}–${v.list[v.list.length - 1].n}</span></div>
      <div class="mini"><i style="width:${pct(v.n, v.total)}%"></i></div></a>`).join("")}</div>`;
}
function pageVolumes() {
  return `<div class="hscroll vtop" id="vsagas"><button class="chip" data-act="vSaga" data-v="" aria-pressed="${!ui.vSaga}">All</button>
    ${D.sagas.map(s => `<button class="chip" data-act="vSaga" data-v="${esc(s)}" aria-pressed="${ui.vSaga === s}">${esc(s)}</button>`).join("")}</div>
  <div class="vtools">${seg("vDone", [["0", "All"], ["1", "Unrated"]], ui.vDone ? "1" : "0", "Show")}${seg("vSort", [["vol", "Volume"], ["rating", "Rating"]], ui.vSort, "Sort by")}<button class="btn ghost sm cols" data-act="vCols" aria-label="Covers per row: ${S.cols}. Tap to change">▦ ${S.cols}</button></div>
  <div id="shelfwrap">${shelfHtml()}</div>`;
}
// Update the shelf and the pressed states in place, so the saga strip keeps its scroll position.
function refreshVolumes() {
  const w = $("#shelfwrap"); if (!w) { render({ keepScroll: true }); return; }
  const y = window.scrollY;
  w.innerHTML = shelfHtml();
  const cur = { vSaga: ui.vSaga, vDone: ui.vDone ? "1" : "0", vSort: ui.vSort };
  const cb = $("#app .cols"); if (cb) { cb.textContent = "▦ " + S.cols; cb.setAttribute("aria-label", `Covers per row: ${S.cols}. Tap to change`); }
  document.querySelectorAll("#app [data-act]").forEach(b => { const a = b.dataset.act; if (a in cur) b.setAttribute("aria-pressed", String(cur[a] === b.dataset.v)); });
  window.scrollTo(0, y);
}
function pageVolume(id) {
  const vol = +id || 0;
  const list = D.chapters.filter(c => (c.vol ?? 0) === vol);
  if (!list.length) return `<div class="empty">Volume not found.</div>`;
  const a = avg(list);
  const arcs = [...new Set(list.map(c => c.arc))];
  const cast = new Map();
  for (const c of list) for (const n of charsOf(c)) cast.set(n, (cast.get(n) || 0) + 1);
  const volNs = new Set(list.map(c => c.n));
  const isDb = n => { const f = (idx.byChar.get(n) || [])[0]; return !!f && volNs.has(f.n); };
  const castList = [...cast].sort((x, y) => isDb(y[0]) - isDb(x[0]) || y[1] - x[1] || x[0].localeCompare(y[0]));
  const vols = volumeList().map(v => v.vol); const i = vols.indexOf(vol);
  const prev = i > 0 ? vols[i - 1] : null, next = i < vols.length - 1 ? vols[i + 1] : null;
  const vt = (D.volumeTitles || {})[vol];
  const step = `<div class="vnav solo"><span class="vstep">${prev != null ? `<a class="btn ghost sm" href="#/volume/${prev}">‹ Vol. ${prev}</a>` : ""}${next != null ? `<a class="btn ghost sm nx" href="#/volume/${next}">${next ? "Vol. " + next : "Uncollected"} ›</a>` : ""}</span></div>`;
  return `<p style="margin:10px 0 0"><a class="link" href="#/volumes" data-back>‹ Back</a></p>
  <div class="row" style="align-items:flex-start;gap:16px;margin-top:10px">
    ${vol && volImgMap.get(vol) ? `<button class="photo-btn hero-cover" data-act="zoomVol" data-f="${esc(encodeURIComponent(volImgMap.get(vol)))}" aria-label="View larger cover of volume ${vol}">` : `<div class="hero-cover">`}<div class="cover"><div class="ph"><span class="vn">${vol || "New"}</span><span class="sg">${esc([...new Set(list.map(c => c.saga))].join(" / "))}</span></div>${vol ? volCoverImg(vol) : ""}</div>${vol && volImgMap.get(vol) ? `</button>` : `</div>`}
    <div class="grow">${vol && vt ? `<div class="muted small">Volume ${vol}</div>` : ""}<h1 style="font-size:${vt ? 30 : 40}px;margin-top:0">${vol ? (vt || "Volume " + vol) : "Not collected yet"}</h1>
      <p class="muted" style="margin:0 0 6px">${esc(arcs.join(", "))}</p>
      <p class="muted small" style="margin:0">Chapters ${list[0].n}–${list[list.length - 1].n}${list[0].date ? ", " + fmtDate(list[0].date) : ""}</p>
      <div class="row" style="margin-top:12px;gap:14px"><div><div class="big" style="font-size:38px">${a.avg == null ? "–" : a.avg.toFixed(2)}</div><div class="muted small">average</div></div>
      <div><div class="big" style="font-size:38px">${a.n}/${a.total}</div><div class="muted small">rated</div></div></div></div>
  </div>
  <h2 style="margin-bottom:8px">Chapters</h2>
  ${step}
  <div class="list">${list.map(c => chapterRow(c, { showArc: false })).join("")}</div>
  <h2>Characters in this volume</h2>
  ${castList.length ? `<div class="list">${castList.map(([n, k]) => { const f = (idx.byChar.get(n) || [])[0], db = f && volNs.has(f.n);
    return `<a class="item ${db ? "is-debut" : ""}" href="#/character/${slugify(n)}" style="text-decoration:none;color:inherit">
    ${avatar(n)}<span class="grow"><span class="t">${esc(n)}</span><span class="m">${k} ${k === 1 ? "chapter" : "chapters"}${db ? `, debut in chapter ${f.n}` : ""}</span></span>${db ? `<span class="debut">Debut</span>` : ""}</a>`; }).join("")}</div>` : '<div class="empty">No cast recorded yet.</div>'}`;
}

// --- chapters ---
const RFILT = [["", "Any rating"], ["unrated", "Not rated yet"], ["rated", "Rated"], ["11", "Rated 11"], ["9", "9 to 10.5"], ["7", "7 to 8.5"], ["5", "5 to 6.5"], ["low", "Under 5"]];
function ratingOk(r, f) {
  if (!f) return true;
  if (f === "unrated") return r == null;
  if (r == null) return false;
  return f === "rated" || (f === "11" ? r >= 11 : f === "9" ? r >= 9 && r < 11 : f === "7" ? r >= 7 && r < 9 : f === "5" ? r >= 5 && r < 7 : r < 5);
}
function filteredChapters() {
  const q = ui.q.trim().toLowerCase();
  const l = D.chapters.filter(c =>
    (!ui.saga || c.saga === ui.saga) && (!ui.arc || c.arc === ui.arc) && (!ui.vol || String(c.vol ?? 0) === ui.vol) && ratingOk(rt(c), ui.rf) &&
    (!q || String(c.n) === q || c.title.toLowerCase().includes(q) || charsOf(c).some(n => nameHit(n, q))));
  if (ui.sort === "high") l.sort((a, b) => (rt(b) ?? -1) - (rt(a) ?? -1) || a.n - b.n);
  else if (ui.sort === "low") l.sort((a, b) => (rt(a) ?? 99) - (rt(b) ?? 99) || a.n - b.n);
  else if (ui.sort === "new") l.reverse();
  return l;
}
const filtersOn = () => !!(ui.saga || ui.arc || ui.vol || ui.rf || ui.sort !== "n");
function chapterListHtml() {
  const l = filteredChapters();
  if (!l.length) return `<div class="empty">No chapters match these filters.</div>`;
  const shown = l.slice(0, ui.limit);
  return `<div class="list">${shown.map(c => chapterRow(c)).join("")}</div>
    <p class="muted small" style="text-align:center;margin-top:10px">${shown.length} of ${l.length} chapters</p>
    ${l.length > shown.length ? `<button class="btn ghost block" data-act="moreCh">Show more</button>` : ""}`;
}
function pageChapters() {
  const arcs = D.arcs.filter(a => !ui.saga || a.saga === ui.saga);
  const vols = volumeList().map(v => v.vol);
  const opt = (val, label, cur) => `<option value="${esc(String(val))}" ${String(cur) === String(val) ? "selected" : ""}>${esc(label)}</option>`;
  return `<h1 class="sr">Chapters</h1>
  <input class="field" type="search" placeholder="Search title, number or character" aria-label="Search chapters" value="${esc(ui.q)}" data-bind="q" enterkeyhint="search" style="margin-top:12px">
  <div class="filters">
    <select class="field" data-bind="saga" aria-label="Saga">${opt("", "All sagas", ui.saga)}${D.sagas.map(x => opt(x, x, ui.saga)).join("")}</select>
    <select class="field" data-bind="arc" aria-label="Arc">${opt("", "All arcs", ui.arc)}${arcs.map(a => opt(a.name, a.name, ui.arc)).join("")}</select>
    <select class="field" data-bind="cvol" aria-label="Volume">${opt("", "All volumes", ui.vol)}${vols.map(v => opt(v, v ? "Volume " + v : "Not collected", ui.vol)).join("")}</select>
    <select class="field" data-bind="rf" aria-label="Rating">${RFILT.map(([k, t]) => opt(k, t, ui.rf)).join("")}</select>
    <select class="field ${filtersOn() ? "" : "full"}" data-bind="sort" aria-label="Sort by">${[["n", "Chapter order"], ["new", "Newest first"], ["high", "Highest rated"], ["low", "Lowest rated"]].map(([k, t]) => opt(k, t, ui.sort)).join("")}</select>
    ${filtersOn() ? `<button class="btn ghost" data-act="clearF">Clear filters</button>` : ""}
  </div>
  <div id="chlist" style="margin-top:6px">${chapterListHtml()}</div>`;
}
function pageChapter(id) {
  const i = D.chapters.findIndex(x => x.n === +id), c = D.chapters[i];
  if (!c) return `<div class="empty">Chapter not found.</div>`;
  const prev = D.chapters[i - 1], next = D.chapters[i + 1];
  const r = rt(c);
  const mainCast0 = c.chars, coverCast0 = c.coverChars.filter(n => !c.chars.includes(n));
  const nth = k => { const t = k % 100; return k + (t >= 11 && t <= 13 ? "th" : ["th", "st", "nd", "rd"][k % 10] || "th"); };
  const ord = n => { const l = idx.byChar.get(n) || [], k = l.findIndex(x => x.n === c.n); return k < 0 ? "Not counted in totals" : `${nth(k + 1)} appearance of ${l.length}`; };
  const debut = n => (idx.byChar.get(n) || [])[0]?.n === c.n;
  const debutsFirst = l => [...l.filter(debut), ...l.filter(n => !debut(n))];
  const mainCast = debutsFirst(mainCast0), coverCast = debutsFirst(coverCast0);
  const row = n => `<a class="item ${debut(n) ? "is-debut" : ""}" href="#/character/${slugify(n)}" style="text-decoration:none;color:inherit">${avatar(n)}<span class="grow"><span class="t">${esc(n)}</span><span class="m">${ord(n)}</span></span>${debut(n) ? `<span class="debut">Debut</span>` : ""}</a>`;
  return `<div class="vnav"><a class="link" href="#/chapters" data-back>‹ Back</a>
    <span class="vstep">${prev ? `<a class="btn ghost sm" href="#/chapter/${prev.n}">‹ ${prev.n}</a>` : ""}${next ? `<a class="btn ghost sm" href="#/chapter/${next.n}">${next.n} ›</a>` : ""}</span></div>
  <p class="muted small" style="margin:14px 0 0">Chapter ${c.n}${c.vol ? `, <a class="link" href="#/volume/${c.vol}">volume ${c.vol}</a>` : ""}${c.date ? ", " + fmtDate(c.date) : ""}</p>
  <h1 style="font-size:36px;margin:4px 0 6px">${esc(c.title || "Untitled")}</h1>
  <p class="muted" style="margin:0"><a class="link" href="#/chapters?arc=${encodeURIComponent(c.arc)}">${esc(c.arc)}</a>, ${esc(c.saga)} saga</p>
  <div class="rate-card"><span class="rt lg ${r == null ? "empty" : rateCls(r)}" style="${rateVars(r)}">${r == null ? "–" : r}</span>
    <div class="grow"><div class="muted small">${r == null ? "Not rated yet" : "Your rating"}</div></div>
    <button class="btn gold" data-act="rate" data-n="${c.n}">${r == null ? "Rate" : "Change"}</button></div>
  ${c.cover ? `<p class="muted small" style="margin:14px 0 0">Cover story: <b>${esc(c.cover)}</b></p>` : ""}
  <h2>Characters in this chapter</h2>
  ${mainCast.length ? `<div class="list">${mainCast.map(row).join("")}</div>` : '<div class="empty">No cast recorded yet.</div>'}
  ${coverCast.length ? `<h2>Cover story characters</h2><div class="list">${coverCast.map(row).join("")}</div>` : ""}
  <button class="btn ghost block" style="margin-top:16px" data-act="editCh" data-n="${c.n}">Edit chapter details</button>`;
}

// --- characters ---
const normQ = s => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "");
function akaOf(name) {
  const out = new Set((BASE.aka || {})[name] || []);
  for (const [old, nw] of Object.entries(BASE.renames || {})) if (nw === name) out.add(old);
  return [...out];
}
let akaCache = new Map();
function nameHit(name, q) {
  if (!q) return true;
  let e = akaCache.get(name); if (!e) { e = [name, ...akaOf(name)].map(s => [s.toLowerCase(), normQ(s)]); akaCache.set(name, e); }
  const nq = normQ(q);
  return e.some(([l, n]) => l.includes(q) || (nq && n.includes(nq)));
}
function charListHtml() {
  const q = ui.cq.trim().toLowerCase();
  const all = D.characters.map(x => ({ ...x, k: (idx.byChar.get(x.name) || []).length })).filter(x => x.k).sort((a, b) => b.k - a.k || a.name.localeCompare(b.name));
  const l = all.filter(x => nameHit(x.name, q));
  if (!l.length) return `<div class="empty">No characters match “${esc(ui.cq)}”.</div>`;
  const shown = l.slice(0, ui.cLimit);
  return `<div class="list">${shown.map(x => `<a class="item" href="#/character/${x.slug}" style="text-decoration:none;color:inherit">
    ${avatar(x.name)}<span class="grow"><span class="t">${esc(x.name)}</span>${q && !x.name.toLowerCase().includes(q) ? `<span class="m">Also known as ${esc(akaOf(x.name).find(s => nameHit(s, q)) || "")}</span>` : ""}<span class="m">${x.k} chapters, ${pct(x.k, D.chapters.length)}% of the series</span></span></a>`).join("")}</div>
    ${l.length > shown.length ? `<button class="btn ghost block more" data-act="moreChar">Show more (${l.length - shown.length} left)</button>` : ""}`;
}
function pageCharacters() {
  return `<h1>Characters</h1>
  <p class="sub">${idx.byChar.size} characters. Pick one to see where they appear.</p>
  <input class="field" type="search" placeholder="Search characters" value="${esc(ui.cq)}" data-bind="cq" enterkeyhint="search">
  <div id="charlist" style="margin-top:12px">${charListHtml()}</div>`;
}
function presenceStrip(list, isMain) {
  const maxN = D.chapters[D.chapters.length - 1].n, BIN = 12, bins = Math.ceil(maxN / BIN);
  const mainSet = new Set(list.filter(isMain).map(c => c.n)), anySet = new Set(list.map(c => c.n)), data = [];
  for (let b = 0; b < bins; b++) {
    let m = 0, cv = 0, t = 0;
    for (let n = b * BIN + 1; n <= Math.min(maxN, (b + 1) * BIN); n++) { t++; if (mainSet.has(n)) m++; else if (anySet.has(n)) cv++; }
    data.push([b * BIN + 1, Math.min(maxN, (b + 1) * BIN), m, cv, t]);
  }
  const bounds = []; let prev = null;
  for (const c of D.chapters) { if (c.saga !== prev) { bounds.push([c.n, c.saga]); prev = c.saga; } }
  const W = bins * 4, H = 56;
  const bars = data.map((d, i) => { const hm = (d[2] / d[4]) * H, hc = (d[3] / d[4]) * H;
    const mid = byN[Math.min(maxN, Math.round((d[0] + d[1]) / 2))] || byN[d[0]], fc = mid ? arcColor(mid.arc) : "var(--sea)";
    return `<rect x="${i * 4 + .5}" y="${H - hm}" width="3" height="${hm}" rx="1" fill="${fc}"/><rect x="${i * 4 + .75}" y="${H - hm - hc + .75}" width="2.5" height="${Math.max(0, hc - .75)}" rx="1" fill="${fc}" fill-opacity=".22" stroke="${fc}" stroke-width="1.2" stroke-dasharray="2 2" vector-effect="non-scaling-stroke"/>`; }).join("");
  const lines = bounds.slice(1).map(([n]) => `<line x1="${((n - 1) / BIN) * 4}" x2="${((n - 1) / BIN) * 4}" y1="0" y2="${H + 8}" stroke="var(--line)" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join("");
  return `<div class="strip">
    <svg viewBox="0 0 ${W} ${H + 10}" preserveAspectRatio="none" role="img" aria-label="Appearances across the series">${lines}<line x1="0" x2="${W}" y1="${H + .5}" y2="${H + .5}" stroke="var(--ink2)" stroke-width="1" vector-effect="non-scaling-stroke"/>${bars}</svg></div>
    <div class="readout">Gray lines mark where each saga begins. Dashed outlines are cover stories.</div>`;
}
function aboutHtml(name) {
  const x = (D.extras || {})[name], ak = akaOf(name); if (!x && !ak.length) return "";
  if (!x) return `<h2>About</h2><section class="card"><dl class="about"><div><dt>Also known as</dt><dd>${esc(ak.join(", "))}</dd></div></dl></section>`;
  const rows = [["Also known as", ak.join(", ")], ["Status", x.status], ["Age", x.age], ["Birthday", x.birthday], ["From", x.origin],
    ["Occupation", x.job && x.job.split(";").map(t => t.trim()).filter(Boolean).slice(0, 3).join(", ")]].filter(r => r[1]);
  return `<h2>About</h2><section class="card">${x.bio ? `<p class="bio">${esc(x.bio)}</p>` : ""}
    ${rows.length ? `<dl class="about">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(String(v))}</dd></div>`).join("")}</dl>` : ""}
    <p class="muted small" style="margin:10px 0 0">From the One Piece wiki.</p></section>`;
}
function pageCharacter(slug) {
  const name = idx.bySlug.get(slug) || (() => { const o = Object.entries(BASE.renames || {}).find(([k]) => slugify(k) === slug); return o ? o[1] : undefined; })();
  if (!name) return `<div class="empty">Character not found.</div>`;
  const mainAll = D.chapters.filter(c => c.chars.includes(name));
  const coverAll = D.chapters.filter(c => c.coverChars.includes(name));
  const mainSet = new Set(mainAll.map(c => c.n));
  const isMain = c => mainSet.has(c.n);
  const list = S.cover ? D.chapters.filter(c => mainSet.has(c.n) || c.coverChars.includes(name)) : mainAll;
  const twoTone = S.cover && coverAll.length > 0;
  const a = avg(list), all = avg(D.chapters);
  const st = sagaTotals(), at = arcTotals();
  const bySaga = grp(list, c => c.saga), byArc = grp(list, c => c.arc);
  const split = l => (twoTone ? { main: l.filter(isMain).length, cover: l.filter(c => !isMain(c)).length } : {});
  const sagaRows = D.sagas.map(s => { const l = bySaga.get(s) || []; return { label: s, value: l.length, ...split(l), total: st.get(s).length, l, color: sagaColor(s), dkey: `c:${name}:saga:${s}` }; });
  const arcGroups = D.sagas.map(s => ({ saga: s, rows: D.arcs.filter(x => x.saga === s && byArc.has(x.name)).map(x => { const l = byArc.get(x.name); return { label: x.name, value: l.length, ...split(l), total: at.get(x.name).length, l, color: arcColor(x.name), dkey: `c:${name}:arc:${x.name}` }; }) })).filter(g => g.rows.length);
  const rowC = c => chapterRow(c, { showArc: false, tag: tagFor(c) });
  const absentArcs = D.arcs.filter(x => !byArc.has(x.name)).length;
  let gap = null;
  for (let i = 1; i < list.length; i++) { const g = list[i].n - list[i - 1].n - 1; if (g > 0 && (!gap || g > gap.len)) gap = { len: g, from: list[i - 1].n + 1, to: list[i].n - 1 }; }
  const diff = a.avg != null && all.avg != null ? a.avg - all.avg : null;
  const stories = [...grp(coverAll, c => c.cover || "Untitled cover story")];
  const tagFor = c => (!isMain(c) ? `Cover story: ${c.cover || "untitled"}` : S.cover && c.coverChars.includes(name) ? `Also in cover story: ${c.cover || "untitled"}` : "");
  const key = twoTone ? `<div class="key"><span><i></i>Main story</span><span><i class="cv"></i>Cover story only</span></div>` : "";
  const file = charImgMap.get(name), mine = PHOTOS[name];
  const photo = avatar(name, "xl");

  const coverHtml = stories.length ? `<h2>Cover stories</h2>
    <p class="muted small" style="margin:-4px 0 10px">${esc(name)} appears in ${coverAll.length} chapter${coverAll.length === 1 ? "" : "s"} through ${stories.length} cover stor${stories.length === 1 ? "y" : "ies"}. ${S.cover ? "These are included in the totals and charts on this page." : "These are not counted in the totals on this page. Settings turns them on."}</p>
    ${stories.map(([title, l]) => {
      const others = new Map(); for (const c of l) for (const n of c.coverChars) if (n !== name) others.set(n, (others.get(n) || 0) + 1);
      const w = [...others].sort((x, y) => y[1] - x[1]).slice(0, 5).map(x => x[0]);
      const sg = [...new Set(l.map(c => c.saga))];
      return `<details class="group list" style="margin-bottom:10px" ${dk(`c:${name}:cover:${title}`)}><summary><div class="group-h"><span>${esc(title)}</span><span style="white-space:nowrap">${l.length} chapter${l.length === 1 ? "" : "s"}</span></div></summary>
        <div class="item" style="min-height:0;display:block"><span class="m">Chapters ${l[0].n} to ${l[l.length - 1].n}, ${esc(sg.join(" / "))}.${w.length ? ` Also featuring ${esc(w.join(", "))}.` : ""}</span></div>
        ${l.map(c => chapterRow(c, { showArc: false, tag: isMain(c) ? "Also in main story" : "" })).join("")}</details>`;
    }).join("")}` : "";

  return `<p style="margin:10px 0 0"><a class="link" href="#/characters" data-back>‹ Back</a></p>
  <div class="row" style="gap:16px;margin-top:10px;align-items:flex-start">
    ${mine ? `<button class="photo-btn" data-act="zoomImg" data-mine="1" data-n="${esc(name)}" aria-label="View larger photo of ${esc(name)}">${photo}</button>` : file ? `<button class="photo-btn" data-act="zoomImg" data-f="${esc(encodeURIComponent(file))}" aria-label="View larger photo of ${esc(name)}">${photo}</button>` : photo}
    <div class="grow"><h1 style="margin:0;font-size:40px">${esc(name)}</h1>
      <div class="ctotal"><span class="v">${list.length}</span><span class="u">chapters</span><span class="l">${pct(list.length, D.chapters.length)}% of the series</span></div>
      ${((D.extras || {})[name] || {}).bounty ? `<div class="bounty"><span class="v">฿${D.extras[name].bounty.toLocaleString("en-US")}</span><span class="l">bounty</span></div>` : ""}
      <div class="photo-actions"><button class="btn ghost sm" data-act="pickPhoto">${mine || file ? "Change photo" : "Add photo"}</button>${mine ? `<button class="btn ghost sm" data-act="rmPhoto" data-n="${esc(name)}">Use original</button>` : ""}
        <input type="file" accept="image/*" id="photoin" data-photoin="${esc(name)}" hidden></div></div>
  </div>
  <div class="facts">
    <div><div class="v">${mainAll.length}</div><div class="l">in the main story</div></div>
    <div><div class="v">${coverAll.length}</div><div class="l">${coverAll.length ? `in ${stories.length} cover stor${stories.length === 1 ? "y" : "ies"}${S.cover ? "" : ", not counted in the total"}` : "in cover stories"}</div></div>
    <div><div class="v">${list.length ? list[0].n + "–" + list[list.length - 1].n : "–"}</div><div class="l">first to latest chapter</div></div>
    <div><div class="v">${gap ? gap.len : list.length > 1 ? 0 : "–"}</div><div class="l">${gap ? `longest gap between appearances, chapter${gap.len === 1 ? "" : "s"} ${gap.from === gap.to ? gap.from : `${gap.from} to ${gap.to}`}` : list.length > 1 ? "longest gap, never missed a chapter" : "longest gap, needs two appearances"}</div></div>
    <div><div class="v">${[...bySaga.keys()].length} / ${D.sagas.length}</div><div class="l">sagas appeared in</div></div>
    <div><div class="v">${a.avg == null ? "–" : a.avg.toFixed(2)}</div><div class="l">avg rating of their chapters${diff == null ? "" : ` (${diff >= 0 ? "+" : "−"}${Math.abs(diff).toFixed(2)} vs. all)`}</div></div>
  </div>
  ${aboutHtml(name)}
  ${coverHtml}
  <h2>Across the series</h2><section class="card">${key}${presenceStrip(list, isMain)}</section>
  <h2>Breakdown by chapter</h2><section class="card">${seg("charMode", [["saga", "By saga"], ["arc", "By arc"]], ui.charMode)}
    <div style="margin-top:12px">${key}${ui.charMode === "arc"
      ? `${arcGroups.map(g => `<div class="sagahead">${esc(g.saga)}</div>${storyOpen(g.rows, rowC)}`).join("")}${absentArcs ? `<p class="muted small" style="margin:12px 0 0">Not in ${absentArcs} of ${D.arcs.length} arcs.</p>` : ""}`
      : storyOpen(sagaRows.filter(r => r.l.length), rowC)}</div></section>`;
}
function bindStrip() {
  const el = $("#strip"); if (!el) return;
  const bins = JSON.parse(el.dataset.bins), read = $("#stripread");
  const upd = e => {
    const r = el.getBoundingClientRect(), t = e.touches ? e.touches[0] : e;
    const i = Math.max(0, Math.min(bins.length - 1, Math.floor(((t.clientX - r.left) / r.width) * bins.length)));
    const [a, b, m, cv, tot] = bins[i];
    read.innerHTML = `<b>Chapters ${a} to ${b}</b>: main story in ${m} of ${tot}${cv ? `, cover story only in ${cv}` : ""}`;
  };
  el.addEventListener("pointerdown", upd); el.addEventListener("pointermove", e => { if (e.buttons || e.pointerType === "touch") upd(e); });
}

// --- character insights (shown on the Stats page) ---
function insightsHtml() {
  const byArcMode = ui.insMode === "arc";
  const cols = byArcMode ? D.arcs.map(a => ({ key: a.name, label: a.name, color: arcColor(a.name) })) : D.sagas.map(s => ({ key: s, label: s, color: sagaColor(s) }));
  const totals = byArcMode ? arcTotals() : sagaTotals();
  const top = [...idx.byChar].sort((a, b) => b[1].length - a[1].length).slice(0, ui.insN);
  const heat = top.map(([name, list]) => {
    const g = grp(list, c => (byArcMode ? c.arc : c.saga));
    return `<tr><th class="rowh" scope="row">${esc(name)}</th>${cols.map(col => {
      const k = (g.get(col.key) || []).length, t = totals.get(col.key).length, p = k / t;
      return `<td><button data-act="cell" data-name="${esc(name)}" data-col="${esc(col.label)}" data-k="${k}" data-t="${t}" aria-label="${esc(name)}, ${esc(col.label)}: ${k} of ${t}"
        style="background:color-mix(in srgb, var(--sea) ${Math.round(p * 100)}%, var(--surface2));color:${p > .5 ? "var(--on-sea)" : "var(--ink)"}">${!byArcMode && k ? Math.round(p * 100) : ""}</button></td>`;
    }).join("")}</tr>`;
  }).join("");
  const best = [...idx.byChar].map(([name, list]) => ({ name, ...avg(list) })).filter(x => x.n >= ui.bestMin).sort((a, b) => b.avg - a.avg).slice(0, 10);

  return `<h2>Who appears where</h2>
  <section class="card">
    ${seg("insMode", [["saga", "By saga"], ["arc", "By arc"]], ui.insMode)}
    <div class="filters" style="margin:10px 0 10px"><select class="field full" data-bind="insN" aria-label="Characters shown">${[10, 15, 25, 40].map(n => `<option value="${n}" ${ui.insN === n ? "selected" : ""}>Top ${n} characters</option>`).join("")}</select></div>
    <div class="heat-scroll"><table class="heat ${byArcMode ? "arcs" : ""}"><thead><tr><th></th>${cols.map(c => `<th class="col" style="border-bottom:3px solid ${c.color}">${esc(c.label)}</th>`).join("")}</tr></thead><tbody>${heat}</tbody></table></div>
    <div class="readout" id="cellread">Tap a cell for the exact count. ${byArcMode ? "" : "Numbers are the percent of each saga's chapters."}</div>
    <div class="legend"><span>Absent</span><span class="ramp"></span><span>In every chapter</span></div>
  </section>

  <h2>Characters in your best chapters</h2>
  <div class="filters" style="margin-top:0"><select class="field full" data-bind="bestMin" aria-label="Minimum rated chapters">${[5, 10, 20, 40].map(n => `<option value="${n}" ${ui.bestMin === n ? "selected" : ""}>At least ${n} rated chapters</option>`).join("")}</select></div>
  <div class="list" style="margin-top:10px;padding-top:6px"><div class="axis"><span>4</span><span>6</span><span>8</span><span>10</span></div>
    ${best.length ? best.map(x => rankRow({ label: x.name, sub: "", n: x.n, avg: x.avg, href: `#/character/${slugify(x.name)}` })).join("") : `<div class="empty">Rate more chapters, or lower the minimum.</div>`}</div>`;
}

// --- sagas and arcs ---
const scopeList = (kind, name) => kind === "all" ? D.chapters : D.chapters.filter(c => (kind === "saga" ? c.saga : c.arc) === name);
const rng = l => `chapters ${l[0].n} to ${l[l.length - 1].n}`;
function storyRow(kind, name, sub) {
  const l = scopeList(kind, name), a = avg(l), col = kind === "saga" ? sagaColor(name) : arcColor(name);
  return `<a class="story" href="#/${kind}/${encodeURIComponent(name)}" style="--c:${col}">
    <span class="grow"><span class="t">${esc(name)}</span><span class="m">${sub ? esc(sub) + ", " : ""}${rng(l)}</span>
    <span class="mini"><i style="width:${pct(a.n, a.total)}%"></i></span></span>
    ${a.avg != null ? `<span class="rt ${rateCls(a.avg)}" style="${rateVars(a.avg)}">${a.avg.toFixed(2)}</span>` : `<span class="rt empty">–</span>`}</a>`;
}
function pageStory() {
  const open = ui.openSagas || (ui.openSagas = new Set());
  const seg2 = `<div style="margin-top:12px">${seg("storyBy", [["saga", "Sagas"], ["all", "All"]], ui.storyBy === "all" ? "all" : "saga")}</div>`;
  if (ui.storyBy === "all") return seg2 + pageScope("all", "", true);
  return `${seg2}<p class="muted small" style="margin:10px 2px 0">Tap a saga for its page. Tap the arrow to see its arcs.</p>
  <div class="list stories" style="margin-top:10px">${D.sagas.map(sg => {
    const arcs = D.arcs.filter(x => x.saga === sg), isOpen = open.has(sg);
    return `<div class="sgb"><div class="sg-row">${storyRow("saga", sg, `${arcs.length} ${arcs.length === 1 ? "arc" : "arcs"}`)}
      <button class="chev" data-act="sagaToggle" data-v="${esc(sg)}" aria-expanded="${isOpen}" aria-label="${isOpen ? "Hide" : "Show"} arcs in ${esc(sg)}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9l6 6 6-6"/></svg></button></div>
      ${isOpen ? `<div class="subarcs">${arcs.map(x => storyRow("arc", x.name, "")).join("")}</div>` : ""}</div>`;
  }).join("")}</div>`;
}
function ratingGraph(list, showLegend) {
  const n = list.length, avgv = avg(list).avg;
  const bars = list.map((c, i) => {
    const r = rt(c), col = arcColor(c.arc);
    if (r == null) return `<rect x="${i + .07}" y="98" width=".86" height="2" fill="#aeb9bd"/>`;
    const h = (Math.min(r, 11) / 11) * 100;
    return `<rect x="${i + .07}" y="${100 - h}" width=".86" height="${h}" fill="${col}"/>${r >= 11 ? `<rect x="${i + .07}" y="0" width=".86" height="5" fill="#c026d3"/>` : ""}`;
  }).join("");
  const line = v => `${(v / 11) * 100}%`;
  const arcs = [...new Set(list.map(c => c.arc))];
  return `<section class="card"><div class="chart"><svg viewBox="0 0 ${n} 100" preserveAspectRatio="none" role="img" aria-label="Rating of each chapter">${bars}</svg>
    <span class="gl" style="bottom:${line(10)}"><b>10</b></span><span class="gl" style="bottom:${line(5)}"><b>5</b></span>
    ${avgv != null ? `<span class="gl avg" style="bottom:${line(avgv)}"><b>${avgv.toFixed(1)}</b></span>` : ""}</div>
    <div class="chart-x"><span>Ch. ${list[0].n}</span><span>Ch. ${list[n - 1].n}</span></div>
    ${showLegend && arcs.length > 1 ? `<div class="legend-arcs">${arcs.map(a => `<a href="#/arc/${encodeURIComponent(a)}">${dot(arcColor(a))}${esc(a)}</a>`).join("")}</div>` : ""}
    <p class="muted small" style="margin:8px 0 0">Each bar is one chapter. Gray ticks are unrated. The dashed line is your average.</p></section>`;
}
function pageScope(kind, name, embed = false) {
  const ALL = kind === "all";
  const list = scopeList(kind, name);
  if (!list.length) return `<div class="empty">Not found.</div>`;
  const col = ALL ? "var(--sea)" : kind === "saga" ? sagaColor(name) : arcColor(name);
  const order = kind === "saga" ? D.sagas : D.arcs.map(a => a.name), i = order.indexOf(name);
  const prev = order[i - 1], next = order[i + 1];
  const a = avg(list), rated = list.filter(c => rt(c) != null);
  const rs = rated.map(rt).sort((x, y) => x - y);
  const median = rs.length ? (rs.length % 2 ? rs[(rs.length - 1) / 2] : (rs[rs.length / 2 - 1] + rs[rs.length / 2]) / 2) : null;
  const hi = rated.length ? rated.reduce((m, c) => (rt(c) > rt(m) ? c : m)) : null, lo = rated.length ? rated.reduce((m, c) => (rt(c) < rt(m) ? c : m)) : null;
  const vols = list.map(c => c.vol).filter(Boolean), v0 = vols.length ? Math.min(...vols) : null, v1 = vols.length ? Math.max(...vols) : null;
  const sagaName = list[0].saga, arcs = ALL ? [] : D.arcs.filter(x => x.saga === name);
  const tile = (v, l, style = "") => `<div class="tile"><div class="v" ${style ? `style="${style}"` : ""}>${v}</div><div class="l">${l}</div></div>`;
  const bins = []; const lowB = Math.min(3.5, rs.length ? Math.floor(rs[0] * 2) / 2 : 3.5); for (let v = lowB; v <= 11; v += .5) bins.push(v);
  const counts = bins.map(b => rated.filter(c => rt(c) === b).length), maxC = Math.max(...counts, 1);
  const cnt = new Map(); for (const c of list) for (const n of charsOf(c)) cnt.set(n, (cnt.get(n) || 0) + 1);
  const freq = [...cnt].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, 12)
    .map(([n, k]) => ({ label: n, value: k, total: list.length, text: `${k} chapters (${pct(k, list.length)}%)`, href: `#/character/${slugify(n)}` }));
  const first = list[0].n, last = list[list.length - 1].n;
  const debuts = [...idx.byChar].filter(([, l]) => l[0].n >= first && l[0].n <= last).sort((x, y) => x[1][0].n - y[1][0].n);
  const top5 = [...rated].sort((x, y) => rt(y) - rt(x) || x.n - y.n).slice(0, 5);
  const headHtml = ALL ? `<div class="scope-head" style="--c:${col}"><p class="muted small" style="margin:0">Every chapter</p>
    <h1 style="margin:2px 0 4px;font-size:38px">Whole series</h1>
    <p class="muted small" style="margin:0">Chapters ${first} to ${last}${v0 ? `, volumes ${v0} to ${v1}` : ""}, ${D.sagas.length} sagas, ${D.arcs.length} arcs</p></div>` : "";
  return `${ALL ? "" : `<div class="vnav"><a class="link" href="#/story" data-story="${kind}" data-back>‹ Back</a>
    <span class="vstep">${prev ? `<a class="btn ghost sm" href="#/${kind}/${encodeURIComponent(prev)}">‹ ${esc(prev)}</a>` : ""}${next ? `<a class="btn ghost sm" href="#/${kind}/${encodeURIComponent(next)}">${esc(next)} ›</a>` : ""}</span></div>`}
  ${ALL ? headHtml : `<div class="scope-head" style="--c:${col}"><p class="muted small" style="margin:0">${kind === "saga" ? "Saga" : `Arc in the <a class="link" href="#/saga/${encodeURIComponent(sagaName)}">${esc(sagaName)}</a> saga`}</p>
    <h1 style="margin:2px 0 4px;font-size:38px">${esc(name)}</h1>
    <p class="muted small" style="margin:0">Chapters ${first} to ${last}${v0 ? `, ${v0 === v1 ? "volume " + v0 : `volumes ${v0} to ${v1}`}` : ""}${kind === "saga" ? `, ${arcs.length} ${arcs.length === 1 ? "arc" : "arcs"}` : ""}</p></div>`}
  <div class="tiles">
    ${tile(a.avg == null ? "–" : a.avg.toFixed(2), "average rating", a.avg == null ? "" : `color:${rateVars(a.avg).match(/#[0-9a-f]{6}/)?.[0] || "inherit"}`)}
    ${tile(`${a.n}/${a.total}`, "chapters rated")}
    ${tile(median == null ? "–" : median, "median")}
    ${tile(rated.length ? pct(rated.filter(c => rt(c) >= 9).length, rated.length) + "%" : "–", "rated 9 or higher")}
    ${tile(hi ? `${rt(hi)}` : "–", hi ? `best, <a class="link" href="#/chapter/${hi.n}">ch. ${hi.n}</a>` : "best")}
    ${tile(lo ? `${rt(lo)}` : "–", lo ? `lowest, <a class="link" href="#/chapter/${lo.n}">ch. ${lo.n}</a>` : "lowest")}
  </div>
  <div class="progress" style="margin:12px 0 0"><i style="width:${pct(a.n, a.total)}%;background:${col}"></i></div>

  <h2>Chapter by chapter</h2>
  ${ratingGraph(list, kind === "saga")}

  <h2>How you rated it</h2>
  <section class="card"><div class="hist" style="--bar:${col}">${counts.map(c => `<div class="col"><span>${c || ""}</span><i style="height:${(c / maxC) * 78}%"></i></div>`).join("")}</div>
    <div class="hist-x">${bins.map(b => `<span>${Number.isInteger(b) ? b : ""}</span>`).join("")}</div></section>

  ${ALL ? `<h2>Sagas</h2><div class="list stories">${D.sagas.map(sg => storyRow("saga", sg, "")).join("")}</div>` : ""}
  ${kind === "saga" ? `<h2>Arcs</h2><div class="list stories">${arcs.map(x => storyRow("arc", x.name, "")).join("")}</div>` : ""}

  <h2>Most frequent characters</h2>
  <section class="card">${freq.length ? hbars(freq, col) : `<div class="empty">No cast recorded.</div>`}</section>

  ${ALL ? "" : `<h2>New characters${debuts.length ? ` (${debuts.length})` : ""}</h2>
  ${debuts.length ? `<div class="list">${debuts.slice(0, OPEN.has(`debuts:${kind}:${name}`) ? debuts.length : 10).map(([n, l]) => `<a class="item" href="#/character/${slugify(n)}">${avatar(n)}<span class="grow"><span class="t">${esc(n)}</span><span class="m">Debut in chapter ${l[0].n}, ${l.length} ${l.length === 1 ? "appearance" : "appearances"} overall</span></span></a>`).join("")}</div>
    ${debuts.length > 10 ? `<button class="btn ghost block" style="margin-top:8px" data-act="debutsMore" data-v="debuts:${esc(kind)}:${esc(name)}">${OPEN.has(`debuts:${kind}:${name}`) ? "Show fewer" : `Show all ${debuts.length}`}</button>` : ""}` : `<div class="empty">No debuts here.</div>`}`}

  <h2>Top chapters</h2>
  <div class="list">${top5.length ? top5.map(c => chapterRow(c)).join("") : `<div class="empty">Rate some chapters to see them here.</div>`}</div>
  <a class="btn ghost block" style="margin-top:14px" href="#/chapters${ALL ? "" : `?${kind}=${encodeURIComponent(name)}`}">See all ${list.length} chapters</a>`;
}

// ---------- overlays ----------
let sheet = null;
function openRate(n) {
  const c = byN[n]; if (!c) return;
  sheet = { n, v: rt(c) };
  drawSheet();
}
function drawSheet() {
  const c = byN[sheet.n], v = sheet.v;
  const again = !!$(".sheet");
  $("#overlay").innerHTML = `<div class="scrim ${again ? "still" : ""}" data-act="closeSheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="Rate chapter ${c.n}">
    <div class="grab"></div><button class="sheet-x" data-act="closeSheet" aria-label="Close">×</button>
    <div class="muted small">Chapter ${c.n}${c.vol ? ", volume " + c.vol : ""}${c.date ? ", " + fmtDate(c.date) : ""}</div>
    <h2>${esc(c.title || "Untitled")}</h2>
    <div class="muted small">${esc(c.arc)}, ${esc(c.saga)} saga</div>
    <div class="dial"><button class="step" data-act="nudge" data-v="-0.5" aria-label="Lower by half a point">−</button>
      <div class="val ${v == null ? "unset" : rateCls(v)}" style="${rateVars(v)}" aria-live="polite">${v == null ? "–" : v}</div>
      <button class="step" data-act="nudge" data-v="0.5" aria-label="Raise by half a point">+</button></div>
    <input type="range" min="1" max="11" step="0.5" value="${v ?? 7}" data-bind="slider" aria-label="Rating" style="accent-color:${v == null ? "var(--gold)" : v >= 11 ? "#c026d3" : (rateVars(v).match(/#[0-9a-f]{6}/) || [])[0]}">
    <div class="quick">${[5, 6, 7, 8, 9, 10, 11].map(q => `<button class="${rateCls(q)}" data-act="setv" data-v="${q}" aria-pressed="${v === q}" ${v === q ? `style="${rateVars(q)}"` : ""}>${q}</button>`).join("")}</div>
    <div class="actions"><button class="btn ghost" data-act="clearRating">${rt(c) == null ? "Close" : "Clear"}</button>
      <button class="btn gold" data-act="saveRating" ${v == null ? "disabled" : ""}>Save${byN[c.n + 1] ? " and next" : ""}</button></div>
  </div></div>`;
}
// iOS can leave the fixed tab bar floating mid-screen after the keyboard closes; nudge the viewport back.
function fixViewport() {
  const ae = document.activeElement;
  if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
  const y = window.scrollY; window.scrollTo(0, y + 1); window.scrollTo(0, y);
}
document.addEventListener("focusout", () => setTimeout(fixViewport, 150));
if (window.visualViewport) window.visualViewport.addEventListener("resize", () => setTimeout(fixViewport, 150));
function closeSheet() { sheet = null; eform = null; vform = null; $("#overlay").innerHTML = ""; setTimeout(fixViewport, 150); }
function saveRating(next) {
  const n = sheet.n; R[n] = sheet.v; store.set(LS_R, R);
  toast(`Chapter ${n} rated ${sheet.v}`);
  if (next && byN[n + 1]) { openRate(n + 1); } else closeSheet();
  render({ keepScroll: true });
}
function openSettings() {
  const json = JSON.stringify({ app: "oplog", exported: new Date().toISOString(), ratings: Object.fromEntries(D.chapters.filter(c => rt(c) != null).map(c => [c.n, rt(c)])), edits: EDITS });
  $("#overlay").innerHTML = `<div class="scrim" data-act="closeSheet"><div class="sheet" role="dialog" aria-modal="true" aria-label="Settings"><div class="grab"></div><button class="sheet-x" data-act="closeSheet" aria-label="Close">×</button>
    <h2>Settings</h2>
    <label class="check"><input type="checkbox" data-bind="cover" ${S.cover ? "checked" : ""}> Count cover-story characters in appearances</label>
    <h2 style="font-size:20px;margin-top:20px">Add or change</h2>
    <div class="actions" style="margin-top:8px;grid-template-columns:1fr 1fr"><button class="btn ghost" data-act="addCh">Add chapter</button><button class="btn ghost" data-act="editVol" data-vol="new">Add volume</button></div>
    ${syncSection()}
    <h2 style="font-size:20px;margin-top:20px">Back up your ratings and edits</h2>
    <p class="muted small">Ratings and any chapters or details you added are stored on this device. Copy a backup now and then, and paste it back to restore on a new phone.</p>
    <textarea class="field" id="bk" readonly>${esc(json)}</textarea>
    <div class="actions" style="margin-top:8px"><button class="btn ghost" data-act="copyBk">Copy backup</button><button class="btn ghost" data-act="shareBk">Share or save</button></div>
    <h2 style="font-size:20px;margin-top:20px">Restore</h2>
    <textarea class="field" id="imp" placeholder="Paste a backup here"></textarea>
    <div class="actions" style="margin-top:8px"><button class="btn ghost" data-act="resetR">Use spreadsheet ratings</button><button class="btn gold" data-act="importBk">Restore backup</button></div>
    <button class="btn ghost block" style="margin-top:8px" data-act="discardEdits">Discard my chapter edits</button>
    <p class="muted small" style="margin-top:14px">Data: ${D.chapters.length} chapters, built ${esc(D.generated)}.</p>
  </div></div>`;
}
function toast(msg) {
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; t.setAttribute("role", "status");
  document.body.appendChild(t); setTimeout(() => t.remove(), 1800);
}

// ---------- editing chapters & volumes ----------
function applyEdits() {
  const RN = BASE.renames || {}, mapN = l => (Array.isArray(l) ? l.map(n => RN[n] || n) : l);
  for (const e of Object.values(EDITS.chapters)) { if (e.chars) e.chars = mapN(e.chars); if (e.coverChars) e.coverChars = mapN(e.coverChars); }
  for (const a of EDITS.added) { if (a.chars) a.chars = mapN(a.chars); if (a.coverChars) a.coverChars = mapN(a.coverChars); }
  const ch = BASE.chapters.map(c => { const e = EDITS.chapters[c.n]; return e ? { ...c, ...e } : c; });
  for (const a of EDITS.added) if (!baseN.has(a.n)) ch.push({ rating: null, vol: null, date: null, cover: null, coverChars: [], chars: [], title: "", ...a });
  ch.sort((a, b) => a.n - b.n);
  const sagas = [], arcs = [], seen = new Set(), counts = new Map();
  for (const c of ch) {
    if (!sagas.includes(c.saga)) sagas.push(c.saga);
    if (!seen.has(c.saga + "\u0000" + c.arc)) { seen.add(c.saga + "\u0000" + c.arc); arcs.push({ saga: c.saga, name: c.arc }); }
    for (const nm of [...c.chars, ...c.coverChars]) counts.set(nm, (counts.get(nm) || 0) + 1);
  }
  const characters = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => ({ name, slug: slugify(name) }));
  D = { ...BASE, chapters: ch, sagas, arcs, characters };
  byN = {}; for (const c of ch) byN[c.n] = c;
  buildIndex(); buildImgMaps();
}
// Match picture files to characters/volumes. Ignores case, spaces, underscores, dashes, punctuation and file type.
// A file matches a character when the character's name words appear in the file name, so "ALBER (KING).png"
// matches "King". The closest file wins. images/aliases.json can give other spellings or an exact file.
const tok = s => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z0-9]+/).filter(Boolean);
const seqAt = (hay, nd) => { for (let i = 0; i + nd.length <= hay.length; i++) if (nd.every((x, j) => hay[i + j] === x)) return i; return -1; };
function buildImgMaps() {
  charImgMap = new Map(); volImgMap = new Map();
  for (const f of IMG.volumes) { const m = f.match(/\d+/); if (m && !volImgMap.has(+m[0])) volImgMap.set(+m[0], f); }
  const files = IMG.characters.map(f => ({ f, t: tok(f.replace(/\.[^.]+$/, "")) }));
  for (const c of D.characters) {
    const old = Object.keys(BASE.renames || {}).find(k => BASE.renames[k] === c.name);
    const alt = [].concat(ALIASES[c.name] || (old && ALIASES[old]) || [], old ? [old] : []);
    const exact = alt.find(a => IMG.characters.includes(a));
    if (exact) { charImgMap.set(c.name, exact); continue; }
    const names = [tok(c.name), ...alt.map(tok)].filter(t => t.length);
    let best = null;
    for (const file of files) for (const t of names) {
      const i = seqAt(file.t, t); if (i < 0) continue;
      const score = (t.length === file.t.length ? 1000 : 0) - (file.t.length - t.length) + (i === 0 ? 1.5 : 0);
      if (!best || score > best.score) best = { score, f: file.f };
    }
    if (best) charImgMap.set(c.name, best.f);
  }
}
function saveEdits() { store.set(LS_E, EDITS); applyEdits(); }
function setFields(n, fields) {
  if (baseN.has(n)) EDITS.chapters[n] = { ...(EDITS.chapters[n] || {}), ...fields };
  else { const a = EDITS.added.find(x => x.n === n); if (a) Object.assign(a, fields); }
}

let eform = null, vform = null;
function openEdit(n) {
  const c = byN[n];
  eform = { mode: "edit", n, newSaga: false, newArc: false,
    f: { title: c.title, date: c.date || "", vol: c.vol ?? "", saga: c.saga, arc: c.arc, chars: [...c.chars], cover: c.cover || "", coverChars: [...c.coverChars] } };
  drawEdit();
}
function openAdd() {
  const last = D.chapters[D.chapters.length - 1];
  eform = { mode: "new", n: last.n + 1, newSaga: false, newArc: false,
    f: { title: "", date: new Date().toLocaleDateString("en-CA"), vol: "", saga: last.saga, arc: last.arc, chars: [], cover: "", coverChars: [] } };
  drawEdit();
}
function chipEditor(key, label) {
  const list = eform.f[key];
  return `<div class="fld"><span class="flab">${label}</span>
    <div class="chips" style="margin-bottom:8px">${list.map((n, i) => `<button class="chip" data-act="rmChar" data-k="${key}" data-i="${i}" aria-label="Remove ${esc(n)}">${esc(n)} <b>×</b></button>`).join("") || '<span class="muted small">None yet</span>'}</div>
    <div class="row"><input class="field" placeholder="Add a character" data-addin="${key}" enterkeyhint="done" autocomplete="off" autocorrect="off" spellcheck="false" autocapitalize="words"><button class="btn ghost" data-act="addChar" data-k="${key}">Add</button></div>
    <div class="sugs" data-sugs="${key}"></div></div>`;
}
function drawEdit() {
  const prevScroll = $(".sheet") ? $(".sheet").scrollTop : 0, redraw = !!$(".sheet");
  const e = eform, f = e.f, isNew = e.mode === "new", added = !baseN.has(e.n);
  const arcOpts = D.arcs.filter(a => a.saga === f.saga);
  const newArc = e.newArc || e.newSaga || !arcOpts.length;
  const prev = byN[e.n - 1];
  let pc = null; for (let i = e.n - 1; i >= Math.max(1, e.n - 80); i--) { const c = byN[i]; if (c && (c.cover || c.coverChars.length)) { pc = c; break; } }
  if (!e.cmode) {
    if (f.cover || f.coverChars.length) e.cmode = pc && (pc.cover || "") === (f.cover || "") ? "same" : "new";
    else if (isNew && pc && pc.n === e.n - 1) { e.cmode = "same"; f.cover = pc.cover || ""; f.coverChars = [...pc.coverChars]; }
    else e.cmode = "none";
  }
  $("#overlay").innerHTML = `<div class="scrim ${prevScroll || redraw ? "still" : ""}"><div class="sheet" role="dialog" aria-modal="true" aria-label="${isNew ? "Add chapter" : "Edit chapter " + e.n}"><div class="grab"></div><button class="sheet-x" data-act="closeSheet" aria-label="Close">×</button>
    <h2>${isNew ? "Add chapter" : "Edit chapter " + e.n}</h2>
    ${isNew ? `<div class="fld"><label class="flab" for="f-n">Chapter number</label><input class="field" id="f-n" type="number" inputmode="numeric" min="1" data-f="n" value="${e.n}"></div>` : ""}
    <div class="fld"><label class="flab" for="f-title">Title</label><input class="field" id="f-title" data-f="title" value="${esc(f.title)}" placeholder="Chapter title" autocapitalize="words"></div>
    <div class="filters"><div><label class="flab" for="f-date">Release date</label><input class="field" id="f-date" type="date" data-f="date" value="${esc(f.date)}"></div>
    <div><label class="flab" for="f-vol">Volume</label><input class="field" id="f-vol" type="number" inputmode="numeric" min="1" data-f="vol" value="${esc(f.vol)}" placeholder="Not in a volume"></div></div>
    <div class="filters"><div><label class="flab" for="f-saga">Saga</label><select class="field" id="f-saga" data-bind="fsaga">${D.sagas.map(s => `<option ${!e.newSaga && f.saga === s ? "selected" : ""}>${esc(s)}</option>`).join("")}<option value="__new" ${e.newSaga ? "selected" : ""}>New saga…</option></select></div>
    <div><label class="flab" for="f-arc">Arc</label><select class="field" id="f-arc" data-bind="farc">${arcOpts.map(a => `<option ${!newArc && f.arc === a.name ? "selected" : ""}>${esc(a.name)}</option>`).join("")}<option value="__new" ${newArc ? "selected" : ""}>New arc…</option></select></div></div>
    ${e.newSaga ? `<div class="fld"><label class="flab" for="f-nsaga">New saga name</label><input class="field" id="f-nsaga" data-f="saga" value="${esc(f.saga)}" autocapitalize="words"></div>` : ""}
    ${newArc ? `<div class="fld"><label class="flab" for="f-narc">New arc name</label><input class="field" id="f-narc" data-f="arc" value="${esc(f.arc)}" autocapitalize="words"></div>` : ""}
    ${chipEditor("chars", "Characters in this chapter")}
    ${prev && prev.chars.length ? `<button class="btn ghost block" style="margin-top:8px;min-height:40px" data-act="copyCast">Copy cast from chapter ${prev.n}</button>` : ""}
    <div class="fld"><span class="flab">Cover story</span>
      ${seg("coverMode", [["none", "None"], ...(pc ? [["same", "Same as ch. " + pc.n]] : []), ["new", "New"]], e.cmode)}
      ${e.cmode === "same" ? `<p class="muted small" style="margin:8px 2px 0">Continues “${esc(pc.cover || "untitled")}” from chapter ${pc.n}.</p>` : ""}
      ${e.cmode === "new" ? `<input class="field" data-f="cover" value="${esc(f.cover)}" placeholder="Cover story title" aria-label="Cover story title" autocapitalize="words" style="margin-top:8px">` : ""}
      ${e.cmode !== "none" ? chipEditor("coverChars", "Cover story characters") : ""}</div>
    <div class="err" id="ferr" role="alert"></div>
    <div class="actions"><button class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn gold" data-act="saveEdit">${isNew ? "Add chapter" : "Save changes"}</button></div>
    ${!isNew && added ? `<button class="btn ghost block danger" style="margin-top:8px" data-act="delCh">Delete this chapter</button>` : ""}
    ${!isNew && !added && EDITS.chapters[e.n] ? `<button class="btn ghost block danger" style="margin-top:8px" data-act="delCh">Reset to original details</button>` : ""}
  </div></div>`;
  $(".sheet").scrollTop = prevScroll;
}
function addChars(key) {
  const inp = $(`[data-addin="${key}"]`); if (!inp) return;
  const known = new Map(D.characters.map(c => [c.name.toLowerCase(), c.name]));
  for (let nm of inp.value.split(",").map(x => x.replace(/\s+/g, " ").trim()).filter(Boolean)) {
    nm = known.get(nm.toLowerCase()) || (nm === nm.toLowerCase() ? nm.replace(/(^|\s)(\S)/g, (_, a, b) => a + b.toUpperCase()) : nm);
    if (!eform.f[key].includes(nm)) eform.f[key].push(nm);
  }
  drawEdit(); const again = $(`[data-addin="${key}"]`); if (again) again.focus();
}
function saveEdit() {
  const e = eform, f = e.f, fail = m => { $("#ferr").textContent = m; };
  if (!Number.isInteger(e.n) || e.n < 1) return fail("Enter a chapter number.");
  if (e.mode === "new" && byN[e.n]) return fail(`Chapter ${e.n} already exists. Edit it from the Rate tab instead.`);
  if (!f.saga.trim() || !f.arc.trim()) return fail("Choose or type a saga and an arc.");
  const vol = f.vol === "" || f.vol == null ? null : parseInt(f.vol, 10);
  if (vol !== null && !(vol >= 1)) return fail("Volume must be a number of 1 or more, or left empty.");
  const fields = { title: f.title.trim(), date: f.date || null, vol, saga: f.saga.trim(), arc: f.arc.trim(), chars: f.chars, cover: f.cover.trim() || null, coverChars: f.coverChars };
  if (e.mode === "new") { EDITS.added = EDITS.added.filter(a => a.n !== e.n); EDITS.added.push({ n: e.n, ...fields }); } else setFields(e.n, fields);
  const n = e.n, isNew = e.mode === "new";
  saveEdits(); closeSheet(); render({ keepScroll: true });
  if (isNew) { toast(`Added chapter ${n}`); openRate(n); } else toast(`Saved chapter ${n}`);
}
function deleteEdit() {
  const n = eform.n;
  if (!baseN.has(n)) { if (!confirm(`Delete chapter ${n}? Its rating is removed too.`)) return; EDITS.added = EDITS.added.filter(a => a.n !== n); delete R[n]; store.set(LS_R, R); }
  else { if (!confirm(`Reset chapter ${n} to the details from your spreadsheet?`)) return; delete EDITS.chapters[n]; }
  saveEdits(); closeSheet(); toast(baseN.has(n) ? "Reset to original" : "Chapter deleted"); render({ keepScroll: true });
}

function openVol(v) {
  const vols = D.chapters.map(c => c.vol).filter(Boolean), maxV = vols.length ? Math.max(...vols) : 0;
  const vol = v === "new" || !v ? maxV + 1 : +v;
  const unc = D.chapters.filter(c => !c.vol), inV = D.chapters.filter(c => c.vol === vol);
  const from = unc.length ? unc[0].n : (inV.length ? inV[inV.length - 1].n + 1 : D.chapters[D.chapters.length - 1].n + 1);
  const to = unc.length ? Math.min(unc[unc.length - 1].n, from + 8) : from;
  vform = { vol, from, to }; drawVol();
}
function volPreview() {
  const { vol, from, to } = vform;
  if (!(vol >= 1)) return "Enter a volume number.";
  if (!(from >= 1 && to >= from)) return "Enter the first and last chapter of the volume.";
  const list = D.chapters.filter(c => c.n >= from && c.n <= to);
  if (!list.length) return "No chapters in that range yet. Add them from the Rate tab first.";
  const other = list.filter(c => c.vol && c.vol !== vol).length;
  return `Puts ${list.length} chapter${list.length === 1 ? "" : "s"} (${list[0].n} to ${list[list.length - 1].n}) in volume ${vol}.${other ? ` ${other} move from another volume.` : ""}`;
}
function drawVol() {
  $("#overlay").innerHTML = `<div class="scrim"><div class="sheet" role="dialog" aria-modal="true" aria-label="Assign chapters to a volume"><div class="grab"></div><button class="sheet-x" data-act="closeSheet" aria-label="Close">×</button>
    <h2>Assign chapters to a volume</h2>
    <p class="muted small">Use this when a new volume is released.</p>
    <div class="fld"><label class="flab" for="v-vol">Volume number</label><input class="field" id="v-vol" type="number" inputmode="numeric" min="1" data-vf="vol" value="${Number.isNaN(vform.vol) ? "" : vform.vol}"></div>
    <div class="filters"><div><label class="flab" for="v-from">First chapter</label><input class="field" id="v-from" type="number" inputmode="numeric" min="1" data-vf="from" value="${Number.isNaN(vform.from) ? "" : vform.from}"></div>
    <div><label class="flab" for="v-to">Last chapter</label><input class="field" id="v-to" type="number" inputmode="numeric" min="1" data-vf="to" value="${Number.isNaN(vform.to) ? "" : vform.to}"></div></div>
    <p class="small" id="vprev" style="margin-top:12px" aria-live="polite">${esc(volPreview())}</p>
    <div class="actions" style="margin-top:12px"><button class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn gold" data-act="saveVol">Save volume</button></div>
  </div></div>`;
}
function saveVol() {
  const { vol, from, to } = vform;
  const list = D.chapters.filter(c => c.n >= from && c.n <= to);
  if (!(vol >= 1) || !list.length) { $("#vprev").textContent = volPreview(); return; }
  for (const c of list) setFields(c.n, { vol });
  saveEdits(); closeSheet(); toast(`Volume ${vol} saved`);
  const target = `#/volume/${vol}`;
  if (location.hash === target) render({ keepScroll: true }); else location.hash = target;
}

// ---------- router ----------
const scrollMem = {};
let lastHash = "";
function route() {
  const h = location.hash.replace(/^#\/?/, "") || "stats";
  const [path, qs] = h.split("?"); const parts = path.split("/");
  return { page: parts[0], arg: parts[1] && decodeURIComponent(parts[1]), qs: new URLSearchParams(qs || "") };
}
function render({ keepScroll = false } = {}) {
  if (!D) return;
  const y = window.scrollY, r = route();
  const hx = keepScroll ? [...document.querySelectorAll("#app .hscroll")].map(e => e.scrollLeft) : [];
  let html, after;
  switch (r.page) {
    case "volumes": html = pageVolumes(); break;
    case "volume": html = pageVolume(r.arg); break;
    case "chapters": {
      if (r.qs.has("saga")) { ui.saga = r.qs.get("saga"); ui.arc = ""; ui.limit = ui.pageSize; history.replaceState(null, "", "#/chapters"); }
      if (r.qs.has("arc")) { const a = D.arcs.find(x => x.name === r.qs.get("arc")); ui.arc = r.qs.get("arc"); ui.saga = a ? a.saga : ""; ui.limit = ui.pageSize; history.replaceState(null, "", "#/chapters"); }
      html = pageChapters(); break; }
    case "chapter": html = pageChapter(r.arg); break;
    case "characters": html = pageCharacters(); break;
    case "character": html = pageCharacter(r.arg); break;
    case "story": html = pageStory(); break;
    case "saga": html = pageScope("saga", r.arg); break;
    case "arc": html = pageScope("arc", r.arg); break;
    default: html = pageStats();
  }
  $("#app").innerHTML = html;
  if (after) after();
  document.querySelectorAll("#app .hscroll").forEach((e, i) => { if (hx[i]) e.scrollLeft = hx[i]; });
  const tab = r.page === "insights" ? "stats" : (r.page === "saga" || r.page === "arc") ? "story" : r.page === "volume" ? "volumes" : r.page === "chapter" ? "chapters" : r.page === "character" ? "characters" : r.page;
  document.querySelectorAll("#tabs a").forEach(a => a.toggleAttribute("aria-current", false) || (a.dataset.tab === tab && a.setAttribute("aria-current", "page")));
  const cur = location.hash;
  if (keepScroll) window.scrollTo(0, y);
  else window.scrollTo(0, scrollMem[cur] || 0);
  uiSave();
}
const navStack = [location.hash];
document.addEventListener("click", e => {
  const l = e.target.closest && e.target.closest("a[data-back]"); if (!l) return;
  if (navStack.length > 1) { e.preventDefault(); history.back(); }
});
window.addEventListener("hashchange", () => { if (navStack.length > 1 && navStack[navStack.length - 2] === location.hash) navStack.pop(); else navStack.push(location.hash); scrollMem[lastHash] = window.__lastY || 0; lastHash = location.hash; closeSheet(); render(); });
window.addEventListener("scroll", () => { window.__lastY = window.scrollY; }, { passive: true });

// ---------- events ----------
document.addEventListener("click", e => {
  const el = e.target.closest("[data-act]"); if (!el) return;
  const act = el.dataset.act, v = el.dataset.v;
  if (act === "closeSheet") { if (e.target === el || el.classList.contains("btn") || el.classList.contains("sheet-x") || el.dataset.any) closeSheet(); return; }
  e.stopPropagation?.();
  switch (act) {
    case "rate": openRate(+el.dataset.n); break;
    case "settings": openSettings(); break;
    case "clearF": ui.saga = ui.arc = ui.vol = ui.rf = ""; ui.sort = "n"; ui.limit = ui.pageSize; render({ keepScroll: true }); break;
    case "rankBy": ui.rankBy = v; ui.rankAll = false; render({ keepScroll: true }); break;
    case "rankAll": ui.rankAll = !ui.rankAll; render({ keepScroll: true }); break;
    case "vSaga": ui.vSaga = v; refreshVolumes(); break;
    case "vDone": ui.vDone = v === "1"; refreshVolumes(); break;
    case "vSort": ui.vSort = v; refreshVolumes(); break;
    case "vCols": S.cols = S.cols >= 5 ? 1 : (+S.cols || 3) + 1; store.set(LS_S, S); refreshVolumes(); break;
    case "sagaToggle": { const o = ui.openSagas || (ui.openSagas = new Set()); o.has(v) ? o.delete(v) : o.add(v); render({ keepScroll: true }); break; }
    case "debutsMore": OPEN.has(v) ? OPEN.delete(v) : OPEN.add(v); render({ keepScroll: true }); break;
    case "storyBy": ui.storyBy = v; render({ keepScroll: true }); break;
    case "charMode": ui.charMode = v; render({ keepScroll: true }); break;
    case "insMode": ui.insMode = v; render({ keepScroll: true }); break;
    case "moreCh": ui.limit += ui.pageSize; $("#chlist").innerHTML = chapterListHtml(); break;
    case "moreChar": ui.cLimit += 80; $("#charlist").innerHTML = charListHtml(); break;
    case "zoomVol": $("#overlay").innerHTML = `<div class="scrim" data-act="closeSheet" style="align-items:center;padding:20px"><img class="zoom" data-act="closeSheet" data-any="1" src="images/volumes/${el.dataset.f}" alt="Volume cover"></div>`; break;
    case "zoomImg": $("#overlay").innerHTML = `<div class="scrim" data-act="closeSheet" style="align-items:center;padding:20px"><img class="zoom" data-act="closeSheet" data-any="1" src="${el.dataset.mine ? (PHOTOS[el.dataset.n] || {}).d : "images/characters/" + el.dataset.f}" alt="Character photo"></div>`; break;
    case "editCh": openEdit(+el.dataset.n); break;
    case "addCh": openAdd(); break;
    case "editVol": openVol(el.dataset.vol); break;
    case "saveEdit": saveEdit(); break;
    case "delCh": deleteEdit(); break;
    case "rmChar": eform.f[el.dataset.k].splice(+el.dataset.i, 1); drawEdit(); break;
    case "pickPhoto": { const inp = $("#photoin"); if (inp) inp.click(); break; }
    case "savePhoto": savePhoto(); break;
    case "rmPhoto": if (confirm("Go back to the original photo for " + el.dataset.n + "?")) removePhoto(el.dataset.n); break;
    case "addChar": addChars(el.dataset.k); break;
    case "pickChar": { const inp = $(`[data-addin="${el.dataset.k}"]`); if (inp) { inp.value = el.dataset.v; addChars(el.dataset.k); } break; }
    case "coverMode": {
      const e = eform, f = e.f, v = el.dataset.v; let pc = null;
      for (let i = e.n - 1; i >= Math.max(1, e.n - 80); i--) { const c = byN[i]; if (c && (c.cover || c.coverChars.length)) { pc = c; break; } }
      e.cmode = v;
      if (v === "none") { f.cover = ""; f.coverChars = []; }
      else if (v === "same" && pc) { f.cover = pc.cover || ""; if (!f.coverChars.length) f.coverChars = [...pc.coverChars]; }
      else if (v === "new") { if (pc && f.cover === (pc.cover || "")) f.cover = ""; }
      drawEdit(); break; }
    case "copyCast": { const prev = byN[eform.n - 1]; if (prev) { for (const nm of prev.chars) if (!eform.f.chars.includes(nm)) eform.f.chars.push(nm); drawEdit(); } break; }
    case "saveVol": saveVol(); break;
    case "discardEdits": if (confirm("Remove all chapters you added and all chapter details you changed? Ratings are kept.")) { EDITS = { chapters: {}, added: [] }; saveEdits(); closeSheet(); toast("Chapter edits discarded"); render({ keepScroll: true }); } break;
    case "nudge": sheet.v = Math.min(11, Math.max(1, (sheet.v ?? 7) + +v)); drawSheet(); break;
    case "setv": sheet.v = +v; drawSheet(); break;
    case "saveRating": saveRating(true); break;
    case "clearRating": {
      const c = byN[sheet.n];
      if (rt(c) != null) { R[c.n] = null; store.set(LS_R, R); toast(`Cleared chapter ${c.n}`); render({ keepScroll: true }); }
      closeSheet(); break; }
    case "cell": $("#cellread").innerHTML = `<b>${esc(el.dataset.name)}</b> in ${esc(el.dataset.col)}: ${el.dataset.k} of ${el.dataset.t} chapters`; break;
    case "copyBk": { const t = $("#bk"); t.select(); (navigator.clipboard?.writeText(t.value) || Promise.reject()).then(() => toast("Backup copied"), () => { document.execCommand("copy"); toast("Backup copied"); }); break; }
    case "syncOn": {
      const repo = $("#sy-repo").value.trim().replace(/^https?:\/\/github\.com\//, "").replace(/\.git$/, "").replace(/\/$/, ""), token = $("#sy-token").value.trim(), path = ($("#sy-path").value.trim() || "oplog-sync.json").replace(/^\//, "");
      if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) { syncMsg = "Enter the repository as owner/name and paste the token."; syncUi(); break; }
      SYNC = { repo, token, path }; store.set(LS_Y, SYNC); syncNow(false).then(() => { if (SYNC && SYNC.last) openSettings(); else { const m = syncMsg; SYNC = null; try { localStorage.removeItem(LS_Y); } catch {} syncMsg = m; syncUi(); } });
      break; }
    case "syncNow": syncNow(false); break;
    case "syncOff": if (confirm("Disconnect sync on this device? Your ratings stay here and in the repository.")) { SYNC = null; try { localStorage.removeItem(LS_Y); } catch {} syncMsg = ""; openSettings(); } break;
    case "shareBk": {
      const text = $("#bk").value;
      if (navigator.share) navigator.share({ title: "One Piece Log backup", text }).catch(() => {});
      else { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: "application/json" })); a.download = "oplog-backup.json"; a.click(); }
      break; }
    case "importBk": {
      try {
        const obj = JSON.parse($("#imp").value.trim());
        if (obj.app !== "oplog" || typeof obj.ratings !== "object") throw 0;
        if (obj.edits && obj.edits.chapters && Array.isArray(obj.edits.added)) { EDITS = obj.edits; store.set(LS_E, EDITS); applyEdits(); }
        R = {}; for (const [k, val] of Object.entries(obj.ratings)) if (byN[k] && typeof val === "number") R[k] = val;
        // chapters rated in the spreadsheet but absent from the backup stay cleared
        for (const c of D.chapters) if (c.rating != null && !(c.n in R)) R[c.n] = null;
        store.set(LS_R, R); closeSheet(); toast("Backup restored"); render({ keepScroll: true });
      } catch { toast("That isn't a valid backup"); }
      break; }
    case "resetR": if (confirm("Replace all ratings in the app with the ones from the spreadsheet?")) { R = {}; store.set(LS_R, R); closeSheet(); toast("Ratings reset"); render({ keepScroll: true }); } break;
  }
});
document.addEventListener("input", e => {
  const el = e.target.closest("[data-bind]"); if (!el) return;
  const k = el.dataset.bind;
  if (el.dataset.f) { return; }
  if (k === "q") { ui.q = el.value; ui.limit = ui.pageSize; $("#chlist").innerHTML = chapterListHtml(); }
  else if (k === "cq") { ui.cq = el.value; ui.cLimit = 80; $("#charlist").innerHTML = charListHtml(); }
  else if (k === "slider") { sheet.v = +el.value; const val = $(".dial .val"); val.textContent = sheet.v; val.classList.remove("unset"); const s = $('[data-act="saveRating"]'); s.disabled = false; document.querySelectorAll(".quick button").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.v === sheet.v))); }
});
function showSugs(inp) {
  const key = inp.dataset.addin, box = $(`[data-sugs="${key}"]`); if (!box || !eform) return;
  const q = inp.value.split(",").pop().trim().toLowerCase(), have = new Set([...eform.f.chars, ...eform.f.coverChars]);
  if (!q) { box.innerHTML = ""; return; }
  const l = D.characters.filter(c => !eform.f[key].includes(c.name) && nameHit(c.name, q))
    .sort((x, y) => (x.name.toLowerCase().startsWith(q) ? 0 : 1) - (y.name.toLowerCase().startsWith(q) ? 0 : 1) || x.name.localeCompare(y.name)).slice(0, 8);
  const exact = D.characters.some(c => c.name.toLowerCase() === q);
  box.innerHTML = l.map(c => `<button type="button" class="sug" data-act="pickChar" data-k="${key}" data-v="${esc(c.name)}">${esc(c.name)}</button>`).join("")
    + (!exact ? `<button type="button" class="sug new" data-act="pickChar" data-k="${key}" data-v="${esc(inp.value.split(",").pop().trim())}">Add “${esc(inp.value.split(",").pop().trim())}” as new</button>` : "");
}
document.addEventListener("change", e => {
  const t = e.target; if (!t.dataset || t.dataset.photoin === undefined) return;
  const f = t.files && t.files[0]; t.value = ""; if (f) openCrop(t.dataset.photoin, f);
});
document.addEventListener("mousedown", e => { if (e.target.closest && e.target.closest(".sug")) e.preventDefault(); });
document.addEventListener("input", e => {
  const el = e.target; if (!el.dataset) return;
  if (el.dataset.addin !== undefined) { showSugs(el); return; }
  if (el.dataset.f && eform) { const k = el.dataset.f; if (k === "n") eform.n = parseInt(el.value, 10); else eform.f[k] = el.value; }
  else if (el.dataset.vf && vform) { vform[el.dataset.vf] = el.value === "" ? NaN : parseInt(el.value, 10); const pv = $("#vprev"); if (pv) pv.textContent = volPreview(); }
});
document.addEventListener("change", e => {
  const el = e.target.closest("[data-bind]"); if (!el) return;
  const k = el.dataset.bind;
  if (k === "fsaga") { const v = el.value, f = eform.f; if (v === "__new") { eform.newSaga = true; eform.newArc = true; f.saga = ""; f.arc = ""; } else { eform.newSaga = false; eform.newArc = false; f.saga = v; const arcs = D.arcs.filter(a => a.saga === v); f.arc = arcs.length ? arcs[arcs.length - 1].name : ""; } drawEdit(); }
  else if (k === "farc") { const v = el.value; if (v === "__new") { eform.newArc = true; eform.f.arc = ""; } else { eform.newArc = false; eform.f.arc = v; } drawEdit(); }
  else if (k === "saga") { ui.saga = el.value; ui.arc = ""; ui.limit = ui.pageSize; render({ keepScroll: true }); }
  else if (k === "arc") { ui.arc = el.value; ui.limit = ui.pageSize; render({ keepScroll: true }); }
  else if (k === "cvol") { ui.vol = el.value; ui.limit = ui.pageSize; render({ keepScroll: true }); }
  else if (k === "rf") { ui.rf = el.value; ui.limit = ui.pageSize; render({ keepScroll: true }); }
  else if (k === "sort") { ui.sort = el.value; ui.limit = ui.pageSize; render({ keepScroll: true }); }
  else if (k === "insN") { ui.insN = +el.value; render({ keepScroll: true }); }
  else if (k === "bestMin") { ui.bestMin = +el.value; render({ keepScroll: true }); }
  else if (k === "cover") { S.cover = el.checked; store.set(LS_S, S); buildIndex(); render({ keepScroll: true }); }
});
document.addEventListener("keydown", e => {
  if (e.key === "Enter" && e.target.matches && e.target.matches("[data-addin]")) { e.preventDefault(); addChars(e.target.dataset.addin); return; } if (e.key === "Escape" && $("#overlay").innerHTML) closeSheet(); });



// ---------- custom character photos (pan and zoom crop) ----------
let crop = null;
const OUT = 480;
function openCrop(name, file) {
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    $("#overlay").innerHTML = `<div class="scrim" data-act="closeSheet"><div class="sheet" role="dialog" aria-label="Adjust photo">
      <div class="grab"></div><button class="sheet-x" data-act="closeSheet" aria-label="Close">×</button>
      <h2 style="margin:6px 0 2px;font-size:26px">Adjust photo</h2>
      <p class="muted small" style="margin:0">${esc(name)}. Drag to move, pinch or use the slider to zoom. The circle shows how it appears in lists.</p>
      <div class="crop" id="cropbox"><canvas id="cropc"></canvas><div class="crop-ring"></div></div>
      <input type="range" id="cropz" min="1" max="4" step="0.01" value="1" aria-label="Zoom" style="width:100%;accent-color:var(--sea)">
      <div class="actions" style="margin-top:14px"><button class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn gold" data-act="savePhoto">Save photo</button></div></div></div>`;
    const box = $("#cropbox"), cv = $("#cropc"), V = box.clientWidth, dpr = Math.min(3, window.devicePixelRatio || 1);
    cv.width = cv.height = Math.round(V * dpr);
    const min = Math.max(V / img.naturalWidth, V / img.naturalHeight);
    crop = { name, img, V, dpr, min, s: min, tx: (V - img.naturalWidth * min) / 2, ty: (V - img.naturalHeight * min) / 2, url };
    cropDraw(); cropBind(box, cv);
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast("Couldn't read that image"); };
  img.src = url;
}
function cropClamp() {
  const c = crop; c.s = Math.min(c.min * 4, Math.max(c.min, c.s));
  c.tx = Math.min(0, Math.max(c.V - c.img.naturalWidth * c.s, c.tx)); c.ty = Math.min(0, Math.max(c.V - c.img.naturalHeight * c.s, c.ty));
}
function cropDraw() {
  const c = crop, cv = $("#cropc"); if (!c || !cv) return;
  cropClamp();
  const g = cv.getContext("2d"); g.setTransform(c.dpr, 0, 0, c.dpr, 0, 0); g.fillStyle = "#000"; g.fillRect(0, 0, c.V, c.V);
  g.drawImage(c.img, c.tx, c.ty, c.img.naturalWidth * c.s, c.img.naturalHeight * c.s);
  const z = $("#cropz"); if (z) z.value = c.s / c.min;
}
function cropZoom(ns, cx = crop.V / 2, cy = crop.V / 2) {
  const c = crop, ix = (cx - c.tx) / c.s, iy = (cy - c.ty) / c.s;
  c.s = ns; c.tx = cx - ix * ns; c.ty = cy - iy * ns; cropDraw();
}
function cropBind(box, cv) {
  const ptrs = new Map(); let lastDist = 0;
  box.addEventListener("pointerdown", e => { box.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]); lastDist = 0; });
  box.addEventListener("pointermove", e => {
    if (!ptrs.has(e.pointerId) || !crop) return;
    const prev = ptrs.get(e.pointerId); ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 1) { crop.tx += e.clientX - prev[0]; crop.ty += e.clientY - prev[1]; cropDraw(); }
    else if (ptrs.size === 2) {
      const [p1, p2] = [...ptrs.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), r = box.getBoundingClientRect();
      if (lastDist) cropZoom(crop.s * d / lastDist, (p1[0] + p2[0]) / 2 - r.left, (p1[1] + p2[1]) / 2 - r.top);
      lastDist = d;
    }
  });
  const up = e => { ptrs.delete(e.pointerId); lastDist = 0; };
  box.addEventListener("pointerup", up); box.addEventListener("pointercancel", up);
  box.addEventListener("wheel", e => { e.preventDefault(); const r = box.getBoundingClientRect(); cropZoom(crop.s * (e.deltaY < 0 ? 1.06 : 0.94), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  $("#cropz").addEventListener("input", e => cropZoom(crop.min * +e.target.value));
}
function savePhoto() {
  const c = crop; if (!c) return;
  const out = document.createElement("canvas"); out.width = out.height = OUT;
  const g = out.getContext("2d"), k = OUT / c.V; g.fillStyle = "#000"; g.fillRect(0, 0, OUT, OUT);
  g.drawImage(c.img, c.tx * k, c.ty * k, c.img.naturalWidth * c.s * k, c.img.naturalHeight * c.s * k);
  const prev = PHOTOS[c.name];
  PHOTOS[c.name] = { d: out.toDataURL("image/jpeg", 0.85) };
  try { localStorage.setItem(LS_P, JSON.stringify(PHOTOS)); }
  catch { if (prev) PHOTOS[c.name] = prev; else delete PHOTOS[c.name]; toast("Not enough space to save this photo"); return; }
  META.pt[c.name] = { t: Date.now() }; metaSave(); syncTouch(LS_P);
  URL.revokeObjectURL(c.url); const nm = c.name; crop = null; closeSheet(); render({ keepScroll: true }); toast(`Photo updated for ${nm}`);
}
function removePhoto(name) {
  delete PHOTOS[name]; try { localStorage.setItem(LS_P, JSON.stringify(PHOTOS)); } catch {}
  META.pt[name] = { t: Date.now(), x: 1 }; metaSave(); syncTouch(LS_P); render({ keepScroll: true });
}

// ---------- sync across devices (private GitHub repo + token) ----------
const LS_Y = "oplog.sync.v1", LS_M = "oplog.syncmeta.v1";
let SYNC = store.get(LS_Y, null);
let META = store.get(LS_M, null) || { rt: {}, et: 0, st: 0, pr: null };
META.pt = META.pt || {};
let syncing = false, syncTimer = null, syncApplying = false, syncMsg = "", lastPull = 0;
const metaSave = () => { try { localStorage.setItem(LS_M, JSON.stringify(META)); } catch {} };
if (!META.pr) { META.pr = { ...R }; metaSave(); }
function syncTouch(k) {
  if (syncApplying || k === LS_Y || k === LS_M) return;
  const now = Date.now();
  if (k === LS_R) {
    const prev = META.pr || {};
    for (const n of new Set([...Object.keys(prev), ...Object.keys(R)])) {
      const a = n in prev ? prev[n] : undefined, b = n in R ? R[n] : undefined;
      if (a !== b) META.rt[n] = now;
    }
    META.pr = { ...R };
  } else if (k === LS_E) META.et = now;
  else if (k === LS_S) META.st = now;
  else if (k !== LS_P) return;
  metaSave();
  if (SYNC) { syncMsg = "Waiting to sync…"; syncUi(); clearTimeout(syncTimer); syncTimer = setTimeout(() => syncNow(true), 2500); }
}
const b64e = s => btoa(unescape(encodeURIComponent(s)));
const b64d = s => decodeURIComponent(escape(atob(s.replace(/\s/g, ""))));
function syncUi() { const el = $("#syncst"); if (el) el.textContent = syncMsg; }
function syncApi(path) { return `https://api.github.com/repos/${SYNC.repo}/contents/${path.split("/").map(encodeURIComponent).join("/")}`; }
async function ghFetch(url, opt = {}) {
  const r = await fetch(url, { cache: "no-store", ...opt, headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + SYNC.token, "X-GitHub-Api-Version": "2022-11-28", ...(opt.headers || {}) } });
  return r;
}
function syncErr(r) {
  if (r.status === 401) return "The token was rejected. Check that it hasn't expired.";
  if (r.status === 403) return "The token isn't allowed to do that. It needs Contents read and write on this repo.";
  if (r.status === 404) return "Couldn't find that repository. Check the name and the token's repo access.";
  return "GitHub returned an error (" + r.status + ").";
}
function localSnapshot() {
  const ratings = {};
  for (const n of new Set([...Object.keys(META.rt), ...Object.keys(R)])) {
    const e = { t: META.rt[n] || 0 }; if (n in R) e.v = R[n]; ratings[n] = e;
  }
  const photos = Object.fromEntries(Object.entries(META.pt).map(([n, e]) => [n, { t: e.t || 0, s: e.s || slugify(n), ...(e.x ? { x: 1 } : {}) }]));
  return { app: "oplog", v: 1, ratings, edits: EDITS, et: META.et || 0, settings: S, st: META.st || 0, photos };
}
function mergeRemote(rem) {
  let changed = false;
  syncApplying = true;
  try {
    for (const [n, e] of Object.entries(rem.ratings || {})) {
      const lt = META.rt[n] || 0, rtm = e.t || 0;
      if (rtm > lt) {
        if ("v" in e) R[n] = e.v; else delete R[n];
        META.rt[n] = rtm; changed = true;
      }
    }
    if (changed) { store.set(LS_R, R); META.pr = { ...R }; }
    if ((rem.et || 0) > (META.et || 0) && rem.edits && rem.edits.chapters && Array.isArray(rem.edits.added)) {
      EDITS = rem.edits; META.et = rem.et; store.set(LS_E, EDITS); applyEdits(); changed = true;
    }
    if ((rem.st || 0) > (META.st || 0) && rem.settings) {
      S = Object.assign({ cover: true, cols: 3 }, rem.settings); META.st = rem.st; store.set(LS_S, S); buildIndex(); changed = true;
    }
  } finally { syncApplying = false; }
  metaSave();
  return changed;
}
async function syncPhotos(rem) {
  const rp = (rem && rem.photos) || {}; let changed = false;
  for (const [name, e] of Object.entries(rp)) {
    if ((e.t || 0) <= ((META.pt[name] || {}).t || 0)) continue;
    if (e.x) delete PHOTOS[name];
    else {
      const r = await ghFetch(syncApi("photos/" + e.s + ".jpg")); if (!r.ok) continue;
      const j = await r.json(); PHOTOS[name] = { d: "data:image/jpeg;base64," + String(j.content).replace(/\s/g, "") };
    }
    META.pt[name] = { t: e.t, s: e.s, ...(e.x ? { x: 1 } : {}) }; changed = true;
  }
  for (const [name, e] of Object.entries(META.pt)) {
    if (e.x || !PHOTOS[name] || (e.t || 0) <= ((rp[name] || {}).t || 0)) continue;
    const path = "photos/" + slugify(name) + ".jpg", g = await ghFetch(syncApi(path)); let sha;
    if (g.ok) sha = (await g.json()).sha;
    const p = await ghFetch(syncApi(path), { method: "PUT", body: JSON.stringify({ message: "Photo: " + name, content: PHOTOS[name].d.split(",")[1], ...(sha ? { sha } : {}) }) });
    if (!p.ok) throw new Error(syncErr(p));
    e.s = slugify(name);
  }
  if (changed) { try { localStorage.setItem(LS_P, JSON.stringify(PHOTOS)); } catch {} }
  metaSave(); return changed;
}
async function syncNow(quiet, tries = 0) {
  if (!SYNC || syncing) return;
  syncing = true; syncMsg = "Syncing…"; syncUi();
  try {
    const r = await ghFetch(syncApi(SYNC.path) + (SYNC.branch ? "?ref=" + encodeURIComponent(SYNC.branch) : ""));
    let sha = null, rem = null;
    if (r.status === 404) { rem = null; }
    else if (!r.ok) throw new Error(syncErr(r));
    else { const j = await r.json(); sha = j.sha; try { rem = JSON.parse(b64d(j.content || "")); } catch { throw new Error("The sync file in the repository isn't valid. Delete it there and sync again."); } if (rem.app !== "oplog") throw new Error("That file isn't an app sync file. Pick a different file name."); }
    let changed = rem ? mergeRemote(rem) : false;
    if (await syncPhotos(rem)) changed = true;
    const snap = localSnapshot();
    if (!rem || JSON.stringify(snap) !== JSON.stringify({ ...rem, ratings: rem.ratings || {} })) {
      const body = { message: "Sync " + new Date().toISOString(), content: b64e(JSON.stringify(snap)), ...(sha ? { sha } : {}), ...(SYNC.branch ? { branch: SYNC.branch } : {}) };
      const p = await ghFetch(syncApi(SYNC.path), { method: "PUT", body: JSON.stringify(body) });
      if (p.status === 409 || p.status === 422) { syncing = false; if (tries < 2) return syncNow(quiet, tries + 1); throw new Error("Another device changed the file at the same time. Try again."); }
      if (!p.ok) throw new Error(syncErr(p));
    }
    SYNC.last = Date.now(); store.set(LS_Y, SYNC);
    syncMsg = "Synced " + new Date(SYNC.last).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    syncUi();
    if (changed) { render({ keepScroll: true }); if (!quiet) toast("Updated from your other device"); }
  } catch (e) {
    syncMsg = (e && e.message && !/fetch|network/i.test(e.message)) ? e.message : "Couldn't reach GitHub. Your changes are saved here and will sync later.";
    syncUi();
  } finally { syncing = false; }
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && SYNC && Date.now() - lastPull > 30000) { lastPull = Date.now(); syncNow(true); } });
function syncSection() {
  if (SYNC) return `<h2 style="font-size:20px;margin-top:20px">Sync across devices</h2>
    <p class="muted small">Connected to <b>${esc(SYNC.repo)}</b> (${esc(SYNC.path)}). Ratings, chapter edits and settings sync automatically.</p>
    <p class="small" id="syncst" role="status">${esc(syncMsg || (SYNC.last ? "Last synced " + new Date(SYNC.last).toLocaleString() : ""))}</p>
    <div class="actions" style="margin-top:8px"><button class="btn gold" data-act="syncNow">Sync now</button><button class="btn ghost" data-act="syncOff">Disconnect</button></div>`;
  return `<h2 style="font-size:20px;margin-top:20px">Sync across devices</h2>
    <p class="muted small">Keep ratings and edits the same on every device using a private GitHub repository you own. Create an empty private repo, then make a fine-grained token limited to that repo with Contents set to read and write. Enter the same details on each device.</p>
    <input class="field" id="sy-repo" placeholder="owner/repository" autocapitalize="none" autocorrect="off" spellcheck="false">
    <input class="field" id="sy-token" type="password" placeholder="Access token" autocapitalize="none" autocorrect="off" style="margin-top:8px">
    <input class="field" id="sy-path" value="oplog-sync.json" autocapitalize="none" autocorrect="off" style="margin-top:8px" aria-label="File name">
    <p class="muted small" style="margin-top:8px">The token is kept in this browser on this device only.</p>
    <p class="small" id="syncst" role="status">${esc(syncMsg)}</p>
    <button class="btn gold block" style="margin-top:8px" data-act="syncOn">Connect and sync</button>`;
}

// ---------- boot ----------
Promise.all([fetch("data.json").then(r => r.json()), fetch("images/index.json").then(r => (r.ok ? r.json() : {})).catch(() => ({})), fetch("images/aliases.json").then(r => (r.ok ? r.json() : {})).catch(() => ({}))]).then(([d, ix, al]) => {
  ALIASES = al || {};
  IMG = { characters: ix.characters || [], volumes: ix.volumes || [] };
  BASE = d; baseN = new Set(d.chapters.map(c => c.n));
  applyEdits(); lastHash = location.hash; render();
  try { navigator.storage?.persist?.(); } catch {}
  if (SYNC) { lastPull = Date.now(); syncNow(true); }
}).catch(() => { $("#app").innerHTML = `<div class="empty">Couldn't load data.json. Open this app from its web address instead of a local file.</div>`; });
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) navigator.serviceWorker.register("sw.js").catch(() => {});
})();
