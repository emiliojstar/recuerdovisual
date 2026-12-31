import { CONFIG } from "./config.js";
import * as G from "./google.js";
import { initPull } from "./pull.js";
import { parseGrid, keyOf, eur } from "./bodas.js";
import { GEO } from "./geo.js";
import { resumen, PROV, MAIN } from "./mapa.js";
import { DESK, initDesktop } from "./desktop.js";
import { parseFicha, fichaFor, fichaHtml, fichaResumen, fichaPhones, parseIdeasDoc, ideaId } from "./fichas.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = n => String(n).padStart(2, "0");
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const sod = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const MESES = ["enero","febrero","marzo","abril","mayo","junio","julio","agosto","septiembre","octubre","noviembre","diciembre"];
const DIAS = ["lunes","martes","miércoles","jueves","viernes","sábado","domingo"];
const fmtDay = d => `${DIAS[(d.getDay() + 6) % 7]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
const fmtTime = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

// ---------- ajustes (en este dispositivo) ----------
const SKEY = "rv_settings";
const DEFAULTS = {
  hidden: [], keyword: CONFIG.WEDDING_KEYWORD, favs: [],
  colors: { boda: "#b5655a", sesion: "#c08a3e", reunion: "#5f7a8a", entrega: "#7d8b73", otro: "#9a8f86" },
};
const S = (() => { try { return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(SKEY) || "{}") }; } catch { return { ...DEFAULTS }; } })();
S.colors = { ...DEFAULTS.colors, ...S.colors };
const saveS = () => localStorage.setItem(SKEY, JSON.stringify(S));
const TYPES = { boda: "Boda", sesion: "Sesión", reunion: "Reunión", entrega: "Entrega", otro: "Otro" };

const st = { tab: "hoy", cals: [], sheetId: null, ideas: [], tareas: [], people: [], month: sod(new Date()), sel: sod(new Date()), path: [], filter: "todo", err: null };

const norm = t => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function classify(ev) {
  const t = norm(ev.summary);
  const kw = norm(S.keyword).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (/\b(pre|post)-?boda/.test(t) || /sesion|fotos/.test(t)) return "sesion";
  if (new RegExp("(^|[^a-z0-9])" + kw + "s?([^a-z0-9]|$)").test(t)) return "boda";
  if (/reunion|llamada|videollamada|meet|zoom|cita/.test(t)) return "reunion";
  if (/entrega|galeria/.test(t)) return "entrega";
  return "otro";
}
function evDates(ev) {
  const allDay = !!ev.start.date;
  const s = allDay ? new Date(ev.start.date + "T00:00:00") : new Date(ev.start.dateTime);
  let e = allDay ? new Date(ev.end.date + "T00:00:00") : new Date(ev.end.dateTime);
  if (allDay) e = addDays(e, -1);
  return { s, e, allDay };
}
const evOnDay = (ev, day) => { const { s, e } = evDates(ev); const a = sod(day), b = addDays(a, 1); return sod(s) < b && (ev.start.date ? addDays(sod(e), 1) : e) > a; };

// ---------- red ----------
const cache = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage.getItem("rv_c_" + k) || "null"); localStorage.setItem("rv_c_" + k, JSON.stringify(v)); } catch {} };
const visibleCals = () => st.cals.filter(c => !S.hidden.includes(c.id));

async function fetchEvents(from, to, q) {
  const out = [];
  await Promise.all(visibleCals().map(async c => {
    try {
      const items = await G.listEvents(c.id, from, to, q);
      items.filter(e => e.status !== "cancelled" && e.start).forEach(e => out.push({ ...e, _cal: c.id, _calName: c.summaryOverride || c.summary, _calColor: c.backgroundColor }));
    } catch (e) { if (e instanceof G.AuthError) throw e; }
  }));
  return out.sort((a, b) => evDates(a).s - evDates(b).s);
}

function toast(msg) { const t = document.createElement("div"); t.className = "toast"; t.textContent = msg; document.body.append(t); setTimeout(() => t.remove(), 2600); }
function sheet(html) {
  const el = document.createElement("div"); el.className = "sheet"; el.innerHTML = `<div class="in">${html}</div>`;
  el.addEventListener("click", e => { if (e.target === el) el.remove(); });
  document.body.append(el); return el;
}
const evTag = ev => { const k = classify(ev); return `<span class="pill" style="background:${S.colors[k]}">${TYPES[k]}</span>`; };
function evRow(ev, withDay) {
  const { s, e, allDay } = evDates(ev); const k = classify(ev);
  const when = allDay ? "Todo el día" : `${fmtTime(s)}–${fmtTime(e)}`;
  return `<div class="ev" data-act="ev" data-id="${esc(ev.id)}" data-cal="${esc(ev._cal)}"><div class="bar" style="background:${S.colors[k]}"></div>
    <div class="grow"><div class="t">${esc(ev.summary || "(sin título)")}</div>
    <div class="s">${withDay ? fmtDay(s) + " · " : ""}${when}${ev.location ? " · " + esc(ev.location) : ""}</div></div>${evTag(ev)}</div>`;
}
const eventsById = new Map();
function remember(list) { list.forEach(e => eventsById.set(e._cal + "|" + e.id, e)); }

// ---------- vistas ----------
const main = () => $("#main");
function loading(t = "Cargando…") { main().innerHTML = `<div class="skel"><i></i><i></i><i></i></div><p class="muted" style="text-align:center">${t}</p>`; }

async function viewHoy() {
  const today = sod(new Date());
  const cached = cache("hoy"); if (cached) paintHoy(cached.events.map(e => e), cached.wed, cached.recent);
  const [events, wedAll, recent] = await Promise.all([
    fetchEvents(today, addDays(today, 8)),
    fetchEvents(today, addDays(today, 400), S.keyword),
    G.driveRecent().catch(() => []),
  ]);
  const wed = wedAll.filter(e => classify(e) === "boda");
  cache("hoy", { events, wed, recent });
  if (st.tab === "hoy") paintHoy(events, wed, recent);
  refreshSide().catch(e => e instanceof G.AuthError && showLogin(true));
}
function paintHoy(events, wed, recent) {
  if (DESK.matches) return paintHoyDesk(events, wed, recent);
  st.lastHoy = [events, wed, recent];
  remember(events); remember(wed);
  const today = sod(new Date());
  const days = [0, 1, 2, 3, 4, 5, 6, 7].map(i => addDays(today, i));
  const hoyEv = events.filter(e => evOnDay(e, today));
  const nextEv = wed.find(e => evDates(e).s >= today), xNext = excelBodas().find(x => x.fecha >= ymd(today));
  const evDay = nextEv ? ymd(sod(evDates(nextEv).s)) : "9999-99-99";
  const hero = xNext && xNext.fecha < evDay
    ? { title: "Boda " + xNext.pareja, d: new Date(xNext.fecha + "T00:00:00"), attrs: `data-act="xbd" data-k="${esc(xNext.key)}"` }
    : nextEv ? { title: nextEv.summary, d: evDates(nextEv).s, attrs: `data-act="boda" data-id="${esc(nextEv.id)}" data-cal="${esc(nextEv._cal)}"` } : null;
  const bm = bodaHoy(wed);
  let h = `<div class="avs"><img src="icons/avatar-emilio.svg" alt=""><img src="icons/avatar-marina.svg" alt=""></div><h1>Hola <em>Picu</em></h1>`;
  if (bm) h += modoBodaHtml(bm);
  if (hero && !bm) {
    const n = Math.round((sod(hero.d) - today) / 864e5);
    h += `<div class="card hero" ${hero.attrs}><div class="muted">Próxima boda</div>
      <div class="row"><div class="big" data-count="${n}">${n}</div><div class="grow"><div style="font-family:var(--serif);font-size:19px">${esc(hero.title)}</div>
      <div class="muted">${n === 0 ? "¡Es hoy!" : n === 1 ? "día" : "días"} · ${esc(fmtDay(hero.d))}</div>
      ${(r => r ? `<div class="muted" style="margin-top:4px">${esc(r)}</div>` : "")(fichaResumen(fichaDe(ymd(hero.d), hero.title)))}</div></div></div>`;
  }
  h += sideCards();
  h += `<div class="tiles">${[["contratos","Contratos",'<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M9 13h8M9 17h6"/>'],["ideas","Ideas de reels",'<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.500c.700.700 1 1.500 1 2.500h6c0-1 .3-1.800 1-2.500A6 6 0 0 0 12 3z"/>'],["tareas","Tareas",'<path d="M5 12l4 4 10-10"/>'],["files","Archivos",ICON.folder]].map(([t,l,p]) => `<a class="tile" data-act="go" data-t="${t}"><svg viewBox="0 0 24 24">${p}</svg><span>${l}</span></a>`).join("")}</div>`;
  h += `<h2>Hoy</h2><div class="card">${hoyEv.length ? hoyEv.map(e => evRow(e)).join("") : '<div class="empty">Nada apuntado para hoy</div>'}</div>`;
  const rest = days.slice(1).map(d => ({ d, l: events.filter(e => evOnDay(e, d)) })).filter(x => x.l.length);
  if (rest.length) h += `<h2>Próximos días</h2>` + rest.map(x => `<div class="muted" style="margin:12px 4px 2px">${esc(fmtDay(x.d))}</div><div class="card">${x.l.map(e => evRow(e)).join("")}</div>`).join("");
  const tareas = st.tareas.filter(t => t.hecha !== "1" && t.limite && t.limite <= ymd(addDays(today, 0)));
  if (tareas.length) h += `<h2>Tareas para hoy</h2><div class="card">${tareas.map(taskRow).join("")}</div>`;
  if (recent && recent.length) h += `<h2>Últimos archivos</h2><div class="card">${recent.slice(0, 6).map(f => fileRow(f)).join("")}</div>`;
  main().innerHTML = h + `<button class="btn fab" data-act="new-ev" aria-label="Nuevo evento">+</button>`;
}

// ---- Inicio de escritorio (solo en pantallas anchas con ratón; el móvil no pasa por aquí) ----
const IC = {
  box: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>',
  eur: '<circle cx="12" cy="12" r="8.500"/><path d="M15.500 9a4 4 0 1 0 0 6M8 11h5M8 13.500h5"/>',
  wallet: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 14.500h2"/>',
  heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z"/>',
};
const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return h; };
function paintHoyDesk(events, wed, recent) {
  st.lastHoy = [events, wed, recent];
  remember(events); remember(wed);
  const today = sod(new Date()), hoy = ymd(today);
  const hoyEv = events.filter(e => evOnDay(e, today));
  const nextEv = wed.find(e => evDates(e).s >= today), xNext = excelBodas().find(x => x.fecha >= hoy);
  const evDay = nextEv ? ymd(sod(evDates(nextEv).s)) : "9999-99-99";
  const hero = xNext && xNext.fecha < evDay
    ? { title: "Boda " + xNext.pareja, d: new Date(xNext.fecha + "T00:00:00"), attrs: `data-act="xbd" data-k="${esc(xNext.key)}"` }
    : nextEv ? { title: nextEv.summary, d: evDates(nextEv).s, attrs: `data-act="boda" data-id="${esc(nextEv.id)}" data-cal="${esc(nextEv._cal)}"` } : null;
  const bm = bodaHoy(wed);
  const nHoy = hoyEv.length;
  let heroH = "";
  if (bm) heroH = modoBodaHtml(bm);
  else if (hero) {
    const n = Math.round((sod(hero.d) - today) / 864e5), frac = Math.max(0, Math.min(1, 1 - n / 365)), C = 2 * Math.PI * 54;
    heroH = `<div class="card hero dk-hero rv" data-tilt ${hero.attrs} style="--i:1"><div class="ringbox"><svg class="ring" viewBox="0 0 128 128"><circle class="r0" cx="64" cy="64" r="54"/><circle class="r1" cx="64" cy="64" r="54" style="--C:${C.toFixed(1)};--off:${(C * (1 - frac)).toFixed(1)}"/></svg>
      <div class="ring-n"><div class="big" data-count="${n}">${n}</div><div class="muted">${n === 0 ? "es hoy" : n === 1 ? "día" : "días"}</div></div></div>
      <div class="grow hero-t"><div class="muted">Próxima boda</div><div class="hero-name">${esc(hero.title)}</div><div class="muted">${esc(fmtDay(hero.d))}</div>
      ${(r => r ? `<div class="muted" style="margin-top:6px">${esc(r)}</div>` : "")(fichaResumen(fichaDe(ymd(hero.d), hero.title)))}</div></div>`;
  }
  // cifras
  const E = st.entregas || cache("entregas") || [], pF = E.filter(x => pendStage("fotos", x.fotos)).length, pV = E.filter(x => pendStage("video", x.video)).length;
  const bx = (st.bx && st.bx.items) || (cache("bodasx") || {}).items;
  const late = (bx || []).filter(x => !x.paid && x.fecha < hoy && x.apagar != null), sumLate = late.reduce((s, x) => s + x.apagar, 0);
  const fut = (bx || []).filter(x => !x.paid && x.fecha >= hoy && x.apagar != null), sumFut = fut.reduce((s, x) => s + x.apagar, 0);
  // bodas de los próximos 12 meses (Excel + calendario, sin repetir días)
  const mons = Array.from({ length: 12 }, (_, i) => { const d = new Date(today.getFullYear(), today.getMonth() + i, 1); return { d, k: ymd(d).slice(0, 7), n: 0 }; });
  const seen = new Set(), prox = [];
  excelBodas().filter(x => x.fecha >= hoy).forEach(x => { seen.add(x.fecha); prox.push({ f: x.fecha, t: x.pareja, w: x.lugar, attrs: `data-act="xbd" data-k="${esc(x.key)}"` }); });
  wed.forEach(e => { const f = ymd(sod(evDates(e).s)); if (f < hoy || seen.has(f)) return; seen.add(f); prox.push({ f, t: e.summary, w: e.location, attrs: `data-act="boda" data-id="${esc(e.id)}" data-cal="${esc(e._cal)}"` }); });
  prox.sort((a, b) => a.f < b.f ? -1 : 1);
  prox.forEach(p => { const m = mons.find(m => m.k === p.f.slice(0, 7)); if (m) m.n++; });
  const total12 = mons.reduce((s, m) => s + m.n, 0), peak = Math.max(1, ...mons.map(m => m.n));
  const stat = (i, icon, label, big, sub, go, cls = "") => `<a class="dstat rv ${cls}" data-tilt=".5" data-lift="-5" style="--i:${i}" data-act="go" data-t="${go}"><span class="dic"><svg viewBox="0 0 24 24">${icon}</svg></span><div class="muted">${label}</div><div class="num">${big}</div><div class="s2">${sub}</div></a>`;
  const stats = [
    stat(2, IC.box, "Entregas pendientes", `<span data-count="${pF + pV}">${pF + pV}</span>`, `Fotos ${pF} · Vídeo ${pV}`, "entregas"),
    stat(3, IC.eur, "Hechas sin cobrar", !bx ? "—" : late.length ? `<span data-count="${Math.round(sumLate)}" data-fmt="eur">${eur(sumLate)}</span>` : "Al día ✓", !bx ? "Abre Cobros" : late.length ? pl(late.length) : "Nada atrasado", "cobros", late.length ? "warn" : ""),
    stat(4, IC.wallet, "Por cobrar de futuras", !bx ? "—" : `<span data-count="${Math.round(sumFut)}" data-fmt="eur">${eur(sumFut)}</span>`, !bx ? "Abre Cobros" : pl(fut.length), "cobros"),
    stat(5, IC.heart, "Bodas, próximos 12 meses", `<span data-count="${total12}">${total12}</span>`, total12 ? "Mira el mapa" : "Nada apuntado aún", "mapa"),
  ].join("");
  // semana
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i)).map((d, i) => {
    const on = events.filter(e => evOnDay(e, d)).sort((a, b) => (a.start.date ? 0 : 1) - (b.start.date ? 0 : 1) || evDates(a).s - evDates(b).s);
    const chips = on.slice(0, 4).map(e => { const { s, allDay } = evDates(e); return `<div class="wk-e" data-act="ev" data-id="${esc(e.id)}" data-cal="${esc(e._cal)}" style="--c:${S.colors[classify(e)]}"><i>${allDay ? "todo el día" : fmtTime(s)}</i>${esc(e.summary || "(sin título)")}</div>`; }).join("");
    return `<div class="wk-d ${i === 0 ? "today" : ""}" style="--j:${i}"><div class="wk-h"><span>${DIAS[(d.getDay() + 6) % 7].slice(0, 3)}</span><b>${d.getDate()}</b></div>${chips || '<div class="wk-0">Libre</div>'}${on.length > 4 ? `<div class="wk-m">+${on.length - 4} más</div>` : ""}</div>`;
  }).join("");
  // columnas
  const rest = Array.from({ length: 7 }, (_, i) => addDays(today, i + 1)).map(d => ({ d, l: events.filter(e => evOnDay(e, d)) })).filter(x => x.l.length);
  const tareas = st.tareas.filter(t => t.hecha !== "1" && t.limite && t.limite <= hoy);
  const c1 = `<h2>Hoy</h2><div class="card rv" style="--i:7">${hoyEv.length ? hoyEv.map(e => evRow(e)).join("") : '<div class="empty">Nada apuntado para hoy</div>'}</div>`
    + (rest.length ? `<h2>Próximos días</h2>` + rest.map((x, i) => `<div class="muted dk-day">${esc(fmtDay(x.d))}</div><div class="card rv" style="--i:${8 + i}">${x.l.map(e => evRow(e)).join("")}</div>`).join("") : "")
    + (tareas.length ? `<h2>Tareas para hoy</h2><div class="card rv" style="--i:9">${tareas.map(taskRow).join("")}</div>` : "");
  const bars = `<div class="card rv dk-bars" style="--i:6"><div class="dk-t">Bodas · próximos 12 meses <b>${total12}</b></div><div class="mbars">${mons.map((m, i) => `<div class="mb ${m.n ? "has" : ""} ${i === 0 ? "now" : ""}" style="--h:${Math.round(m.n / peak * 100)}%;--i:${i}" title="${MESES[m.d.getMonth()]} ${m.d.getFullYear()}: ${pl(m.n)}"><b>${m.n || ""}</b><i></i><span>${MESES[m.d.getMonth()].slice(0, 3)}</span></div>`).join("")}</div></div>`;
  const nextList = prox.length ? `<div class="card rv" style="--i:5"><div class="dk-t">Próximas bodas</div>${prox.slice(0, 5).map(p => { const d = new Date(p.f + "T00:00:00"), n = Math.round((d - today) / 864e5); return `<div class="ev" ${p.attrs}><div class="dt"><b>${d.getDate()}</b><span>${MESES[d.getMonth()].slice(0, 3)}</span></div><div class="grow"><div class="t">${esc(p.t)}</div><div class="s">${esc(p.w || "")}${p.w ? " · " : ""}${n === 0 ? "hoy" : n === 1 ? "mañana" : "en " + n + " días"}</div></div></div>`; }).join("")}</div>` : "";
  const files = recent && recent.length ? `<div class="card rv" style="--i:10"><div class="dk-t">Últimos archivos</div>${recent.slice(0, 5).map(f => fileRow(f)).join("")}</div>` : "";
  const h = `<div class="dk-top ${bm ? "is-bm" : ""}"><div class="dk-greet rv" style="--i:0"><div class="avs"><img src="icons/avatar-emilio.svg" alt=""><img src="icons/avatar-marina.svg" alt=""></div><h1>Hola <em>Picu</em></h1><p class="muted">${nHoy ? `${nHoy} ${nHoy === 1 ? "evento" : "eventos"} para hoy` : "Hoy no hay nada apuntado"}</p></div>${heroH}</div>
    <div class="dk-stats">${stats}</div>
    <div class="card dk-week rv" style="--i:6"><div class="dk-t">Esta semana</div><div class="wk">${week}</div></div>
    <div class="dk-cols"><div class="dk-c1">${c1}</div><div class="dk-c2">${nextList}${bars}${files}</div></div>
    <button class="btn fab" data-act="new-ev" aria-label="Nuevo evento">+</button>`;
  const m = main(), sig = String(hash(h));
  if (m.dataset.hoySig === sig && m.querySelector(".dk-top")) return;
  m.innerHTML = h; m.dataset.hoySig = sig;
}

async function viewCal() {
  const m = st.month, from = addDays(new Date(m.getFullYear(), m.getMonth(), 1), -8), to = addDays(new Date(m.getFullYear(), m.getMonth() + 1, 1), 8);
  paintCal(cache("cal_" + ymd(m).slice(0, 7)) || []);
  const evs = await fetchEvents(from, to);
  cache("cal_" + ymd(m).slice(0, 7), evs);
  if (st.tab === "cal") paintCal(evs);
}
function paintCal(evs) {
  remember(evs);
  const filtered = evs.filter(e => st.filter === "todo" || classify(e) === st.filter);
  const m = st.month, first = new Date(m.getFullYear(), m.getMonth(), 1);
  const lead = (first.getDay() + 6) % 7, start = addDays(first, -lead), todayS = ymd(new Date());
  let grid = ["L","M","X","J","V","S","D"].map(x => `<div class="dow">${x}</div>`).join("");
  for (let i = 0; i < 42; i++) {
    const d = addDays(start, i), on = filtered.filter(e => evOnDay(e, d)).sort((x, y) => (x.start.date ? 0 : 1) - (y.start.date ? 0 : 1) || (evDates(x).s - evDates(y).s));
    const sel = ymd(d) === ymd(st.sel), chips = on.slice(0, 2).map(e => `<i class="mc" style="background:${S.colors[classify(e)]}">${esc(e.summary || "(sin título)")}</i>`).join("");
    grid += `<div class="d ${d.getMonth() !== m.getMonth() ? "out" : ""} ${ymd(d) === todayS ? "today" : ""} ${sel ? "sel" : ""}" data-act="day" data-d="${ymd(d)}"><b>${d.getDate()}</b>${chips}${on.length > 2 ? `<span class="more">+${on.length - 2} más</span>` : ""}</div>`;
  }
  const dayEv = filtered.filter(e => evOnDay(e, st.sel));
  main().innerHTML = `<div class="cal-head"><button data-act="prev">‹</button><h2 style="margin:0">${MESES[m.getMonth()]} <em>${m.getFullYear()}</em></h2><button data-act="next">›</button></div>
    <div class="chips">${[["todo","Todo"],...Object.entries(TYPES)].map(([k, l]) => `<button class="chip ${st.filter === k ? "on" : ""}" data-act="filter" data-k="${k}">${l}</button>`).join("")}</div>
    <div class="card"><div class="month">${grid}</div></div>
    <h2>${esc(fmtDay(st.sel))}</h2><div class="card">${dayEv.length ? dayEv.map(e => evRow(e)).join("") : '<div class="empty">Sin eventos este día</div>'}</div>
    <button class="btn fab" data-act="new-ev" aria-label="Nuevo evento">+</button>`;
}

async function viewBodas() {
  const today = sod(new Date());
  const cached = cache("bodas"); if (cached) paintBodas(cached);
  const evs = (await fetchEvents(addDays(today, -730), addDays(today, 500), S.keyword)).filter(e => classify(e) === "boda");
  cache("bodas", evs);
  if (st.tab === "bodas") paintBodas(evs);
  Promise.all([loadBodasX(), loadFichas()]).then(() => { if (st.tab === "bodas") paintBodas(st.lastBodas || evs); }).catch(() => {});
}
const excelBodas = () => (((st.bx && st.bx.items) || (cache("bodasx") || {}).items) || []).filter(x => x.tipo === "Boda");
function paintBodas(evs) {
  st.lastBodas = evs; remember(evs);
  const today = sod(new Date()), td = ymd(today);
  const calDays = new Set(evs.map(e => ymd(sod(evDates(e).s))));
  const rows = [
    ...evs.map(e => ({ d: ymd(sod(evDates(e).s)), end: ymd(sod(evDates(e).e)), title: e.summary, sub: e.location, attrs: `data-act="boda" data-id="${esc(e.id)}" data-cal="${esc(e._cal)}"` })),
    ...excelBodas().filter(x => !calDays.has(x.fecha)).map(x => ({ d: x.fecha, end: x.fecha, title: "Boda " + x.pareja, sub: x.lugar, attrs: `data-act="xbd" data-k="${esc(x.key)}"` })),
  ].sort((p, q) => (p.d < q.d ? -1 : 1));
  const fut = rows.filter(r => r.end >= td), past = rows.filter(r => r.end < td).reverse();
  const card = r => { const dd = new Date(r.d + "T00:00:00"), n = Math.round((dd - today) / 864e5);
    return `<div class="ev" ${r.attrs}><div class="bar" style="background:${S.colors.boda}"></div><div class="grow"><div class="t">${esc(r.title)}</div><div class="s">${esc(fmtDay(dd))}${(f => f ? " · " + esc(fichaResumen(f)) : r.sub ? " · " + esc(r.sub) : "")(fichaDe(r.d, r.title))}</div></div>${n >= 0 ? `<span class="muted">${n} d</span>` : ""}</div>`; };
  let h = `<h1>Bodas</h1>${seg("bodas")}<p class="muted">${fut.length} próximas · ${past.length} pasadas</p><h2>Próximas</h2><div class="card">${fut.length ? fut.map(card).join("") : `<div class="empty">No hay bodas futuras</div>`}</div>`;
  const byYear = {}; past.forEach(r => (byYear[r.d.slice(0, 4)] ||= []).push(r));
  Object.keys(byYear).sort((x, y) => y - x).forEach(y => h += `<h2>${y} <span class="muted">· ${byYear[y].length}</span></h2><div class="card">${byYear[y].map(card).join("")}</div>`);
  main().innerHTML = h;
}

const ICON = {
  folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  doc: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M9 13h8M9 17h6"/>',
  img: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="M5 18l5-5 4 4 2-2 3 3"/>',
  vid: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3z"/>',
  sheet: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 10h16M4 15h16M10 4v16"/>',
};
const iconFor = m => m === "application/vnd.google-apps.folder" ? "folder" : m.startsWith("image/") ? "img" : m.startsWith("video/") ? "vid" : /sheet|excel|csv/.test(m) ? "sheet" : "doc";
function fileRow(f, extra = "") {
  const isF = f.mimeType === "application/vnd.google-apps.folder"; const k = iconFor(f.mimeType);
  const mod = f.modifiedTime ? new Date(f.modifiedTime).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" }) : "";
  return isF ? `<div class="file folder" data-act="folder" data-id="${esc(f.id)}" data-name="${esc(f.name)}"><svg viewBox="0 0 24 24">${ICON.folder}</svg><div class="grow"><div class="n">${esc(f.name)}</div></div><span class="muted">›</span></div>`
    : `<a class="file" href="${esc(f.webViewLink || "#")}" target="_blank" rel="noopener"><svg viewBox="0 0 24 24">${ICON[k]}</svg><div class="grow"><div class="n">${esc(f.name)}</div><div class="muted">${mod}${extra}</div></div></a>`;
}

async function viewFiles(q) {
  const cur = st.path[st.path.length - 1];
  const crumbs = `<div class="crumbs"><a data-act="root">Archivos</a>${st.path.map((p, i) => ` › <a data-act="crumb" data-i="${i}">${esc(p.name)}</a>`).join("")}</div>`;
  let h = `<h1>Archivos</h1><div class="row" style="margin:10px 0"><input id="q" type="search" placeholder="Buscar en el Drive…" value="${esc(q || "")}"><button class="btn" data-act="search" style="flex:none">Buscar</button></div>`;
  if (q) {
    loading("Buscando…"); let r = []; try { r = await G.driveSearch(q); } catch (e) { return fail(e); }
    main().innerHTML = h + `<div class="crumbs"><a data-act="root">‹ Volver</a> · ${r.length} resultados</div><div class="card">${r.map(f => fileRow(f)).join("") || '<div class="empty">Nada encontrado</div>'}</div>`; return;
  }
  if (!cur) {
    h += `<h2>Carpetas fijadas</h2><div class="card">${S.favs.length ? S.favs.map(f => `<div class="file folder" data-act="folder" data-id="${esc(f.id)}" data-name="${esc(f.name)}"><svg viewBox="0 0 24 24">${ICON.folder}</svg><div class="grow n">${esc(f.name)}</div><span class="muted">›</span></div>`).join("") : '<div class="empty">Abre una carpeta y pulsa “Fijar” para tenerla aquí</div>'}</div>
      <h2>Ver todo</h2><div class="card"><div class="file folder" data-act="folder" data-id="root" data-name="Mi unidad"><svg viewBox="0 0 24 24">${ICON.folder}</svg><div class="grow n">Mi unidad</div><span class="muted">›</span></div>
      <div class="file folder" data-act="folder" data-id="shared" data-name="Compartido conmigo"><svg viewBox="0 0 24 24">${ICON.folder}</svg><div class="grow n">Compartido conmigo</div><span class="muted">›</span></div></div>`;
    main().innerHTML = h; return;
  }
  const key = "dir_" + cur.id; const c = cache(key);
  const paint = files => { const fixed = S.favs.some(f => f.id === cur.id);
    main().innerHTML = h + crumbs + (cur.id !== "root" && cur.id !== "shared" ? `<button class="chip ${fixed ? "on" : ""}" data-act="fav">${fixed ? "★ Fijada" : "☆ Fijar carpeta"}</button>` : "") + `<div class="card">${files.map(f => fileRow(f)).join("") || '<div class="empty">Carpeta vacía</div>'}</div>`; };
  if (c) paint(c); else loading();
  try { const files = await G.driveList(cur.id); cache(key, files); if (st.tab === "files") paint(files); } catch (e) { fail(e); }
}

async function viewContratos() {
  const c = cache("contratos2"); if (c) paintContratos(c); else loading("Buscando contratos…");
  try {
    let files = await G.driveContractsSigned();
    if (!files) files = (await G.driveContratos()).map(f => ({ ...f, _group: String((f.name.match(/\b(20\d\d)\b/) || [])[1] || new Date(f.createdTime || f.modifiedTime).getFullYear()) }));
    cache("contratos2", files); if (st.tab === "contratos") paintContratos(files);
  } catch (e) { fail(e); }
}
const cleanContract = n => n.replace(/\.(pdf|docx?|odt)$/i, "").replace(/\b(contratos?|firmado|nuevo|rv-?\d*|video|fotos?|boda|para|recuerdo visual)\b/gi, " ").replace(/[-–_.]+/g, " ").replace(/\s+/g, " ").trim();
function paintContratos(files) {
  const by = {}; files.forEach(f => (by[f._group || "Sin año"] ||= []).push(f));
  const order = k => /^\d{4}$/.test(k) ? 0 : k === "Plantillas" ? 1 : 2;
  const keys = Object.keys(by).sort((x, y) => order(x) - order(y) || (order(x) === 0 ? y - x : x < y ? -1 : 1));
  const signed = files.filter(f => f._group !== "Plantillas").length;
  let h = `<h1>Contratos</h1><p class="muted">${signed} archivos firmados, por año, más las plantillas. Se abren en Drive.</p>
    <input id="cq" type="search" placeholder="Filtrar por nombre de pareja…" style="margin:8px 0">`;
  keys.forEach(y => { by[y].sort((p, q) => ((q.modifiedTime || "") < (p.modifiedTime || "") ? -1 : 1)); h += `<h2>${esc(y)} <span class="muted">· ${by[y].length}</span></h2><div class="card cgroup">${by[y].map(f => fileRow(f)).join("")}</div>`; });
  if (!files.length) h += `<div class="empty">No he encontrado ninguno.</div>`;
  main().innerHTML = h;
}

// ---- ideas y tareas (hoja de la app) ----
async function ensureSheet() {
  if (st.sheetId) return true;
  try { st.sheetId = await G.findOrCreateSheet(); await loadSheetData(); return true; } catch (e) { fail(e); return false; }
}
async function loadSheetData() {
  const [i, t, c, e] = await Promise.all([G.readTab(st.sheetId, "Ideas"), G.readTab(st.sheetId, "Tareas"), G.readTab(st.sheetId, "Config"), G.readTab(st.sheetId, "Entregas")]);
  st.ideas = i; st.tareas = t; st.people = c.filter(x => x.clave.startsWith("persona") && x.valor).map(x => x.valor);
  cache("ideas", i); cache("tareas", t);
  st.entregas = e; cache("entregas", e);
}
const ESTADOS = ["idea", "grabando", "editado", "publicado"];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const ideaRow = i => `<div class="ev" data-act="idea" data-id="${esc(i.id)}"><div class="grow"><div class="t">${esc(i.titulo)}</div><div class="s">${esc(i.etiqueta || "")}${i.autor ? " · " + esc(i.autor) : ""}</div></div><span class="pill" style="background:${{idea:"#9a8f86",grabando:"#c08a3e",editado:"#5f7a8a",publicado:"#7d8b73"}[i.estado] || "#9a8f86"}">${esc(i.estado)}</span></div>`;
async function viewIdeas() {
  st.ideas = cache("ideas") || st.ideas; st.docIdeas = st.docIdeas || cache("ideasdoc"); paintIdeas();
  const doc = G.ideasDoc().then(d => { if (d) { st.docIdeas = { file: d.file, items: parseIdeasDoc(d.html) }; cache("ideasdoc", st.docIdeas); } }).catch(e => { if (e instanceof G.AuthError) throw e; });
  if (await ensureSheet() && st.tab === "ideas") { await loadSheetData(); paintIdeas(); }
  await doc; if (st.tab === "ideas") paintIdeas();
}
// Ideas = las del documento «IDEAS CONTENIDO» (en vivo) con su estado guardado en la app + las apuntadas en la app
function allIdeas() {
  const saved = new Map(st.ideas.map(i => [i.id, i])), items = (st.docIdeas && st.docIdeas.items) || [], ids = new Set();
  const fromDoc = items.map(titulo => { const id = ideaId(titulo); ids.add(id); const s = saved.get(id);
    return s ? { ...s, titulo, doc: 1 } : { id, titulo, descripcion: "", estado: "idea", etiqueta: "Documento", autor: "", doc: 1, virtual: 1 }; });
  return [...st.ideas.filter(i => !ids.has(i.id)).reverse(), ...fromDoc];
}
function paintIdeas() {
  const f = st.filter in { idea: 1, grabando: 1, editado: 1, publicado: 1 } ? st.filter : "todo";
  const l = allIdeas().filter(i => f === "todo" || i.estado === f), d = st.docIdeas && st.docIdeas.file;
  main().innerHTML = `<h1>Ideas de <em>reels</em></h1><div class="chips">${["todo", ...ESTADOS].map(k => `<button class="chip ${f === k ? "on" : ""}" data-act="ifilter" data-k="${k}">${k}</button>`).join("")}</div>
    <div class="card">${l.map(ideaRow).join("") || '<div class="empty">Aún no hay ideas. Pulsa + para apuntar la primera.</div>'}</div>
    ${d ? `<p class="muted note">Las ideas con la etiqueta «Documento» salen del documento «IDEAS CONTENIDO» y se actualizan solas cuando lo editáis en Drive. Toca una para cambiar su estado.</p><a class="btn ghost" style="display:block;text-align:center;text-decoration:none" href="${esc(d.webViewLink)}" target="_blank" rel="noopener">Abrir el documento</a>` : ""}<button class="btn fab" data-act="new-idea">+</button>`;
}
const taskRow = t => `<div class="ev" data-act="task" data-id="${esc(t.id)}"><div class="check ${t.hecha === "1" ? "on" : ""}" data-act="toggle" data-id="${esc(t.id)}"></div><div class="grow"><div class="t ${t.hecha === "1" ? "done" : ""}">${esc(t.titulo)}</div><div class="s">${esc(t.responsable || "Sin asignar")}${t.limite ? " · " + esc(t.limite.split("-").reverse().join("/")) : ""}</div></div></div>`;
async function viewTareas() {
  st.tareas = cache("tareas") || st.tareas; paintTareas();
  if (await ensureSheet() && st.tab === "tareas") { await loadSheetData(); paintTareas(); }
}
function paintTareas() {
  const open = st.tareas.filter(t => t.hecha !== "1").sort((a, b) => (a.limite || "9") < (b.limite || "9") ? -1 : 1), done = st.tareas.filter(t => t.hecha === "1");
  main().innerHTML = `<h1>Tareas</h1><div class="card">${open.map(taskRow).join("") || '<div class="empty">Todo al día ✓</div>'}</div>${done.length ? `<h2>Hechas</h2><div class="card">${done.slice(-10).map(taskRow).join("")}</div>` : ""}<button class="btn fab" data-act="new-task">+</button>`;
}

// ---- Fichas de cada boda (Drive: INFORMACIÓN DE LAS BODAS, solo lectura) ----
async function loadFichas() {
  if (!st.fichas) st.fichas = cache("fichas") || [];
  try {
    const docs = await G.driveFichas(); if (!docs) return;
    const old = new Map(st.fichas.map(f => [f.id, f])), out = [];
    for (let i = 0; i < docs.length; i += 5) await Promise.all(docs.slice(i, i + 5).map(async d => {
      const o = old.get(d.id);
      if (o && o.mt === d.modifiedTime) return out.push(o);
      try { out.push({ ...parseFicha(await G.exportHtml(d.id), d), mt: d.modifiedTime }); } catch (e) { if (e instanceof G.AuthError) throw e; if (o) out.push(o); }
    }));
    st.fichas = out; cache("fichas", out);
  } catch (e) { if (e instanceof G.AuthError) throw e; }
}
const fichaDe = (fecha, nombre) => fichaFor(st.fichas || cache("fichas"), fecha, nombre, ymd(new Date()));

// ---- MODO BODA: si hoy hay boda, Hoy se convierte en la hoja de ruta del día ----
const hm = d => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
function bodaHoy(wed) {
  const td = ymd(new Date()), demo = location.hash === "#boda", ok = f => demo ? f >= td : f === td;
  const c = [...wed.map(e => ({ title: e.summary, fecha: ymd(sod(evDates(e).s)), end: ymd(sod(evDates(e).e)) })).filter(x => demo ? x.fecha >= td : x.fecha <= td && x.end >= td),
    ...excelBodas().filter(x => ok(x.fecha)).map(x => ({ title: "Boda " + x.pareja, fecha: x.fecha }))].sort((p, q) => (p.fecha < q.fecha ? -1 : 1));
  return c[0] ? { title: c[0].title, fecha: demo ? c[0].fecha : td, demo } : null;
}
function nextStep(f) {
  if (!f || !f.horario.length) return null;
  const now = hm(new Date()), nx = f.horario.find(x => x.h > now);
  if (!nx) return { txt: "Ya está todo el horario hecho. ¡Buen trabajo!" };
  const [h, m] = nx.h.split(":").map(Number), d = new Date(); const mins = h * 60 + m - (d.getHours() * 60 + d.getMinutes());
  return { txt: `${nx.h} · ${nx.t}`, en: mins < 60 ? `en ${mins} min` : `en ${Math.floor(mins / 60)} h ${mins % 60} min` };
}
// Direcciones de las casas (y del lugar) a partir de la ficha; «misma casa que novio» apunta a la dirección del otro
function direcciones(f) {
  if (!f) return [];
  const casas = f.rows.filter(r => /^casa/i.test(r[0])), real = casas.filter(r => !/^misma/i.test(r[1]));
  return casas.map(([l, v]) => /^misma/i.test(v) ? [l, "Misma casa", (real[0] || [])[1] || ""] : [l, v, v]).filter(x => x[2]);
}
function modoBodaHtml(b) {
  const f = fichaDe(b.fecha, b.title), ns = b.demo ? null : nextStep(f), now = hm(new Date());
  const phones = fichaPhones(f);
  const where = f && f.lugar ? f.lugar : "";
  return `<div class="bm"><div class="tag">Modo boda${b.demo ? " · vista previa" : ""}</div><h2>${esc(b.title.replace(/^boda\s+/i, ""))}</h2>
    <div class="where">${f && f.cer ? "Ceremonia " + esc(f.cer) : ""}${where ? " · " + esc(where) : ""}</div>
    ${ns ? `<div class="nextbox"><b>Siguiente</b><div id="bm-next">${esc(ns.txt)}${ns.en ? ` <small>· ${ns.en}</small>` : ""}</div></div>` : ""}
    <div class="acts">${where ? `<a href="https://maps.google.com/?daddr=${encodeURIComponent(where)}" target="_blank" rel="noopener">Ir al sitio</a>` : ""}${phones.map(([l, n]) => `<a href="tel:${esc(n.replace(/[^\d+]/g, ""))}">Llamar · ${esc(l)}</a>`).join("")}</div>
    ${(dirs => dirs.length ? `<h3>Direcciones</h3><div class="dirs">${dirs.map(([l, v, q]) => `<a href="https://maps.google.com/?daddr=${encodeURIComponent(q)}" target="_blank" rel="noopener"><span>${esc(l)}</span><b>${esc(v)}</b></a>`).join("")}</div>` : "")(direcciones(f))}
    ${f && f.horario.length ? `<h3>Horario</h3><div class="tl">${f.horario.map(x => `<div class="${!b.demo && x.h <= now ? "past" : ""}"><span>${esc(x.h)}</span>${esc(x.t)}</div>`).join("")}</div>` : `<p class="where">No hay ficha con horario para hoy en la carpeta de Drive.</p>`}
    </div>`;
}
setInterval(() => { const el = document.getElementById("bm-next"); if (el && st.lastHoy && st.tab === "hoy") { const b = bodaHoy(st.lastHoy[1]); const ns = b && nextStep(fichaDe(b.fecha, b.title)); if (ns) el.innerHTML = esc(ns.txt) + (ns.en ? ` <small>· ${ns.en}</small>` : ""); } }, 30000);

// ---- Mapa: cuántas bodas hay en cada provincia por año (sale del Excel) ----
const PCOL = { "04": "#d9694f", "18": "#7d8b73", "30": "#5f7a8a" };
async function viewMapa() {
  if (!st.bx) st.bx = cache("bodasx");
  paintMapa();
  await loadBodasX(); if (st.tab === "mapa") paintMapa();
}
function paintMapa() {
  const all = excelBodas(), years = [...new Set(all.map(x => x.fecha.slice(0, 4)))].sort();
  if (!st.mapYear || (st.mapYear !== "todos" && !years.includes(st.mapYear))) st.mapYear = years.includes(String(new Date().getFullYear())) ? String(new Date().getFullYear()) : "todos";
  const items = st.mapYear === "todos" ? all : all.filter(x => x.fecha.startsWith(st.mapYear)), R = resumen(items); st.mapR = R;
  const cnt = p => (R.por[p] || []).length, otras = Object.keys(R.por).filter(p => !MAIN.includes(p)).reduce((s, p) => s + R.por[p].length, 0), max = Math.max(1, ...MAIN.map(cnt));
  const provs = GEO.provs.map(p => `<path class="prov ${MAIN.includes(p.id) ? "main" : ""}" d="${p.d}" ${MAIN.includes(p.id) ? `style="--c:${PCOL[p.id]}" data-act="mp" data-p="${p.id}"` : ""}/>`).join("");
  const labels = MAIN.map(p => { const g = GEO.provs.find(x => x.id === p); return `<g class="plab" style="--c:${PCOL[p]}" data-act="mp" data-p="${p}"><text x="${g.cx}" y="${g.cy - 6}" class="pn">${PROV[p]}</text><text x="${g.cx}" y="${g.cy + 26}" class="pc" data-count="${cnt(p)}">${cnt(p)}</text></g>`; }).join("");
  const pins = R.pins.filter(c => c.y > 0 && c.y < GEO.h && c.x > 0 && c.x < GEO.w).map((c, i) => `<circle class="pin" style="--d:${300 + i * 45}ms;fill:${PCOL[c.p] || "#9a8f86"}" cx="${c.x}" cy="${c.y}" r="${4 + 2.2 * Math.sqrt(c.l.length)}" data-act="mp" data-p="${c.p}" data-m="${esc(c.n)}"/>`).join("");
  const row = (p, l, c, col) => `<div class="mrow" ${p ? `data-act="mp" data-p="${p}"` : ""}><span class="dot" style="background:${col}"></span><div class="grow">${l}<div class="mbar"><i style="width:${(c / max) * 100}%;background:${col}"></i></div></div><b data-count="${c}">${c}</b></div>`;
  main().innerHTML = `<h1>Bodas</h1>${seg("mapa")}
    <div class="chips">${[...years, "todos"].map(y => `<button class="chip ${st.mapYear === y ? "on" : ""}" data-act="myear" data-y="${y}">${y === "todos" ? "Todos" : y}</button>`).join("")}</div>
    <div class="card mapcard"><svg viewBox="0 0 ${GEO.w} ${GEO.h}" role="img" aria-label="Mapa de bodas por provincia">${provs}${labels}${pins}</svg></div>
    <div class="card" style="margin-top:12px"><div class="mtot"><b data-count="${items.length}">${items.length}</b><span class="muted"> bodas ${st.mapYear === "todos" ? "contratadas en total" : "en " + st.mapYear}</span></div>
      ${MAIN.map(p => row(p, PROV[p], cnt(p), PCOL[p])).join("")}
      ${otras ? row("", "Otras provincias", otras, "#9a8f86") : ""}
      ${R.sin.length ? `<div class="mrow" data-act="mp" data-p="sin"><span class="dot" style="background:#d9d0c6"></span><div class="grow">Sin identificar<div class="muted">Toca para ver los lugares</div></div><b>${R.sin.length}</b></div>` : ""}</div>
    <p class="muted note">Sale del Excel «BODAS CONTRATADAS» (columna de lugar), con las bodas ya hechas y las contratadas. Si una boda tiene dos lugares, cuenta en el primero.</p>`;
}
function mapaSheet(p, m) {
  const R = st.mapR || { por: {}, pins: [], sin: [] };
  const l = p === "sin" ? R.sin : m ? (R.pins.find(c => c.p === p && c.n === m) || { l: [] }).l : R.por[p] || [];
  const title = p === "sin" ? "Sin identificar" : (m ? m + " · " : "") + PROV[p];
  sheet(`<h2 style="margin-top:0">${esc(title)}</h2><p class="muted">${l.length} ${l.length === 1 ? "boda" : "bodas"}${st.mapYear === "todos" ? "" : " en " + st.mapYear}</p>
    <div class="card">${[...l].sort((a, b) => (a.fecha < b.fecha ? -1 : 1)).map(x => `<div class="ev" data-act="xbd" data-k="${esc(x.key)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}${x.lugar ? " · " + esc(x.lugar) : ""}</div></div></div>`).join("") || '<div class="empty">Ninguna</div>'}</div>
    <div class="btns"><button class="ghost btn" data-act="close">Cerrar</button></div>`);
}

// Confeti (con los colores de la marca) cuando una entrega pasa a «Entregado»
function confeti() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const c = document.createElement("canvas"); c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:99";
  const W = c.width = innerWidth * 2, H = c.height = innerHeight * 2; document.body.appendChild(c); const g = c.getContext("2d");
  const cols = ["#F59078", "#d9694f", "#7d8b73", "#c08a3e", "#5f7a8a", "#ffffff"];
  const ps = Array.from({ length: 90 }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .55, vx: (Math.random() - .5) * 26, vy: -14 - Math.random() * 20, s: 8 + Math.random() * 12, r: Math.random() * 6, vr: (Math.random() - .5) * .4, c: cols[Math.floor(Math.random() * cols.length)] }));
  const t0 = performance.now();
  (function f(t) { const k = (t - t0) / 1900; g.clearRect(0, 0, W, H);
    ps.forEach(p => { p.vy += .7; p.x += p.vx; p.y += p.vy; p.vx *= .99; p.r += p.vr; g.save(); g.globalAlpha = Math.max(0, 1 - k * k); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); g.restore(); });
    if (k < 1) requestAnimationFrame(f); else c.remove(); })(t0);
}

// ---- Creativos: oficiales (carpeta del Drive, solo lectura) + Inspiración (fotos que subís desde la app) ----
const crName = f => f.name.replace(/\.[a-z0-9]{2,4}$/i, "");
async function viewCreativos() {
  const c = st.cr ||= { tab: "of", of: cache("creativos") || null, ins: cache("inspiracion") || null };
  paintCreativos();
  const jobs = [];
  if (c.tab === "of") jobs.push(G.driveCreativos().then(l => { c.of = l || []; cache("creativos", c.of); }));
  else jobs.push(G.insList().then(l => { c.ins = l; cache("inspiracion", l); }));
  try { await Promise.all(jobs); } catch (e) { if (e instanceof G.AuthError) return fail(e); toast("No se pudo cargar: " + e.message); }
  if (st.tab === "creativos") paintCreativos();
}
function tile(f, act) {
  const vid = /^video\//.test(f.mimeType);
  return `<div class="gt" data-act="${act}" data-id="${esc(f.id)}">${f.thumbnailLink ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" data-id="${esc(f.id)}" data-src="${esc(f.thumbnailLink.replace(/=s\d+$/, "=s400"))}">` : `<div class="ph"></div>`}${vid ? '<i class="play">▶</i>' : ""}<span>${esc(crName(f))}</span></div>`;
}
function paintCreativos() {
  const c = st.cr, seg2 = `<div class="seg"><button class="${c.tab === "of" ? "on" : ""}" data-act="crtab" data-t="of">Oficiales</button><button class="${c.tab === "ins" ? "on" : ""}" data-act="crtab" data-t="ins">Inspiración</button></div>`;
  let body;
  if (c.tab === "of") {
    if (!c.of) return void (main().innerHTML = `<h1>Creativos</h1>${seg2}<div class="skel"><i></i><i></i></div>`);
    const g = {}; c.of.forEach(f => (g[f._group === "Sin año" ? "Principal" : f._group] ||= []).push(f));
    body = Object.entries(g).sort((a, b) => (a[0] === "Principal" ? -1 : b[0] === "Principal" ? 1 : a[0].localeCompare(b[0]))).map(([k, l]) => `<h2>${esc(k)} <span class="muted">· ${l.length}</span></h2><div class="gal">${l.map(f => tile(f, "cro")).join("")}</div>`).join("") || '<div class="empty">No encuentro la carpeta de creativos en el Drive</div>';
    body += `<p class="muted note">Es la carpeta «${esc(CONFIG.CREATIVOS_FOLDER)}» del Drive, solo para ver. Lo nuevo que metáis allí sale aquí.</p>`;
  } else {
    if (!c.ins) return void (main().innerHTML = `<h1>Creativos</h1>${seg2}<div class="skel"><i></i><i></i></div>`);
    const l = c.ins;
    body = `${l.length ? `<div class="gal">${l.map(f => tile(f, "cri")).join("")}</div>` : '<div class="empty">Aún no hay fotos. Pulsa + para subir las de los anuncios.</div>'}<button class="btn fab" data-act="cr-add">+</button>`;
  }
  main().innerHTML = `<h1>Creativos</h1>${seg2}${body}`;
  main().querySelectorAll("img[data-src]").forEach(im => { im.onerror = async () => { im.onerror = null; try { im.src = await G.imgBlobUrl(im.dataset.id); } catch {} }; im.src = im.dataset.src; });
}
async function crViewer(f, mine) {
  const vid = /^video\//.test(f.mimeType);
  const el = sheet(`<h2 style="margin-top:0">${esc(crName(f))}</h2>    <div class="vwr">${vid ? '<div class="empty">Los vídeos se abren en el Drive</div>' : '<div class="skel"><i></i></div>'}</div>
    <div class="btns"><button class="ghost btn" data-act="close">Cerrar</button>${f.webViewLink ? `<a class="btn" style="text-decoration:none;text-align:center" href="${esc(f.webViewLink)}" target="_blank" rel="noopener">Abrir en Drive</a>` : ""}</div>
    ${mine ? '<div class="btns"><button class="danger btn" id="cr-del">Borrar de la app</button></div>' : ""}`);
  if (mine) $("#cr-del", el).onclick = async () => { if (!confirm("¿Borrar esta imagen? Se mueve a la papelera del Drive.")) return; try { await G.insTrash(f.id); st.cr.ins = st.cr.ins.filter(x => x.id !== f.id); cache("inspiracion", st.cr.ins); el.remove(); paintCreativos(); } catch (e) { toast("Error: " + e.message); } };
  if (!vid) try { const u = await G.imgBlobUrl(f.id); const v = $(".vwr", el); if (v) v.innerHTML = `<img src="${u}" alt="" style="width:100%;border-radius:12px;display:block">`; } catch { const v = $(".vwr", el); if (v) v.innerHTML = '<div class="empty">No se pudo cargar la imagen</div>'; }
}
async function reducir(file) {
  const bm = await createImageBitmap(file), k = Math.min(1, 1600 / Math.max(bm.width, bm.height)), c = document.createElement("canvas");
  c.width = Math.round(bm.width * k); c.height = Math.round(bm.height * k); c.getContext("2d").drawImage(bm, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, "image/jpeg", 0.85));
}
function crAddSheet() {
  const el = sheet(`<h2 style="margin-top:0">Subir inspiración</h2><label>Fotos</label><input id="cr-f" type="file" accept="image/*" multiple>
    <div class="btns"><button class="ghost btn" data-act="close">Cancelar</button><button class="btn" id="cr-go">Subir</button></div>`);
  $("#cr-go", el).onclick = async () => {
    const fs = [...$("#cr-f", el).files]; if (!fs.length) return toast("Elige alguna foto"); $("#cr-go", el).disabled = true;
    try {
      for (let i = 0; i < fs.length; i++) { toast(`Subiendo ${i + 1} de ${fs.length}…`); const b = await reducir(fs[i]); const f = await G.insUpload(b, fs[i].name.replace(/\.[a-z0-9]+$/i, "") + ".jpg"); st.cr.ins = [f, ...(st.cr.ins || [])]; }
      cache("inspiracion", st.cr.ins); el.remove(); paintCreativos(); toast("Subido");
    } catch (e) { $("#cr-go", el).disabled = false; toast("Error: " + e.message); }
  };
}

// ---- Buscador general ----
const nq = s => (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const hit = (q, ...fields) => { const h = nq(fields.join(" ")); return q.split(/\s+/).filter(Boolean).every(w => h.includes(w)); };
function viewBuscar() {
  main().innerHTML = `<h1>Buscar</h1><input id="gq" type="search" placeholder="Pareja, lugar, contrato, idea…" autocomplete="off" value="${esc(st.gq || "")}"><div id="gr"></div>`;
  $("#gq").focus(); if (st.gq) searchAll(st.gq);
  if (!st.sheetId) ensureSheet().catch(() => {});
  Promise.all([loadBodasX(), loadFichas(), (!cache("contratos2") ? G.driveContractsSigned().then(f => f && cache("contratos2", f)) : 0)]).then(() => { if (st.tab === "buscar" && st.gq) searchAll(st.gq); }).catch(() => {});
}
function searchAll(raw) {
  st.gq = raw; const q = nq(raw.trim()), out = $("#gr"); if (!out) return;
  if (!q) { out.innerHTML = ""; return; }
  const sec = (t, rows) => rows.length ? `<h2>${t} <span class="muted">· ${rows.length}</span></h2><div class="card">${rows.join("")}</div>` : "";
  const bodas = excelBodas().filter(x => hit(q, x.pareja, x.lugar, x.nota, x.fecha)).slice(0, 12).map(x => `<div class="ev" data-act="xbd" data-k="${esc(x.key)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}${x.lugar ? " · " + esc(x.lugar) : ""}</div></div></div>`);
  const fichas = (st.fichas || cache("fichas") || []).filter(f => hit(q, f.name, f.lugar, f.rows.map(r => r.join(" ")).join(" "), f.notas.join(" "))).slice(0, 10).map(f => `<div class="ev" data-act="ficha" data-id="${esc(f.id)}"><div class="grow"><div class="t">Ficha · ${esc(f.name)}</div><div class="s">${esc(fmtShort(f.fecha))}${f.lugar ? " · " + esc(f.lugar) : ""}</div></div></div>`);
  const contr = (cache("contratos2") || []).filter(f => hit(q, f.name, f._group)).slice(0, 12).map(f => fileRow(f, " · " + esc(f._group || "")));
  const ideas = allIdeas().filter(i => hit(q, i.titulo, i.descripcion)).slice(0, 10).map(ideaRow);
  const tareas = (st.tareas || []).filter(t => hit(q, t.titulo, t.responsable)).slice(0, 10).map(taskRow);
  out.innerHTML = sec("Bodas", bodas) + sec("Fichas", fichas) + sec("Contratos", contr) + sec("Ideas", ideas) + sec("Tareas", tareas) + `<div id="gd"><div class="empty spin">Buscando también en el Drive…</div></div>`;
  clearTimeout(st.gT); st.gT = setTimeout(async () => {
    try { const r = await G.driveSearch(raw.trim()); if (st.gq !== raw || !$("#gd")) return; $("#gd").innerHTML = r.length ? `<h2>En el Drive <span class="muted">· ${r.length}</span></h2><div class="card">${r.slice(0, 20).map(f => fileRow(f)).join("")}</div>` : (out.querySelector(".card") ? "" : '<div class="empty">Nada encontrado</div>'); }
    catch (e) { if ($("#gd")) $("#gd").innerHTML = ""; }
  }, 450);
}
document.addEventListener("input", e => { if (e.target.id === "gq") searchAll(e.target.value); });

// ---- Bodas · Entregas · Cobros ----
const seg = a => `<div class="seg">${[["bodas", "Bodas"], ["entregas", "Entregas"], ["cobros", "Cobros"], ["mapa", "Mapa"]].map(([k, l]) => `<button class="${a === k ? "on" : ""}" data-act="go" data-t="${k}">${l}</button>`).join("")}</div>`;
const pl = n => n + (n === 1 ? " boda" : " bodas");
const fmtShort = f => { if (!f) return ""; const d = new Date(f + "T00:00:00"); return `${d.getDate()} ${MESES[d.getMonth()].slice(0, 3)} ${d.getFullYear()}`; };
const daysFrom = f => Math.round((sod(new Date()) - new Date(f + "T00:00:00")) / 864e5);

async function loadBodasX() {
  const c = cache("bodasx"); if (c && !st.bx) st.bx = c;
  try {
    const file = (st.bx && st.bx.file) || await G.findBodasFile();
    if (!file) { st.bx = { missing: true }; return; }
    const items = parseGrid(await G.readBodasGrid(file.id));
    st.bx = { items, file }; cache("bodasx", st.bx);
  } catch (e) {
    if (e instanceof G.AuthError) throw e;
    if (st.bx && st.bx.file && /not found|404/i.test(e.message)) { st.bx = null; cache("bodasx", null); }
    else if (!st.bx || !st.bx.items) st.bx = { error: e.message };
  }
}
const cobItems = () => ((st.bx && st.bx.items) || []).filter(x => x.apagar != null || x.total != null);

// ---- Cobros (lee el Excel "BODAS CONTRATADAS", solo lectura) ----
async function viewCobros() {
  if (!st.bx) st.bx = cache("bodasx");
  paintCobros();
  await loadBodasX();
  if (st.tab === "cobros") paintCobros();
}
const cobState = (x, hoy) => x.paid ? ["Cobrado", "#7d8b73"] : x.fecha < hoy ? ["Sin cobrar", "#b5655a"] : ["Pendiente", "#c08a3e"];
function cobRow(x, hoy) {
  const d = new Date(x.fecha + "T00:00:00"), [lab, col] = cobState(x, hoy);
  return `<div class="ev cob" data-act="cob" data-k="${esc(x.key)}"><div class="dt"><b>${d.getDate()}</b><span>${MESES[d.getMonth()].slice(0, 3)}</span></div>
    <div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc([x.tipo !== "Boda" ? x.tipo : "", x.lugar, x.reserva].filter(Boolean).join(" · "))}${x.nota ? ` · <em>${esc(x.nota)}</em>` : ""}</div></div>
    <div class="amt"><b>${x.apagar != null ? eur(x.apagar) : "—"}</b><span class="pill" style="background:${col}">${lab}</span></div></div>`;
}
function paintCobros() {
  const head = `<h1>Cobros</h1>${seg("cobros")}`;
  const b = st.bx;
  if (!b) return main().innerHTML = head + `<div class="skel"><i></i><i></i><i></i></div>`;
  if (b.missing) return main().innerHTML = head + `<div class="banner">No encuentro el documento «${esc(CONFIG.BODAS_FILE_NAME)}» en este Drive. Compártelo con la cuenta con la que has entrado.</div>`;
  if (b.error && !b.items) return main().innerHTML = head + `<div class="banner">No he podido leer el Excel: ${esc(b.error)}</div>`;
  const hoy = ymd(new Date()), all = cobItems(), years = [...new Set(all.map(x => x.fecha.slice(0, 4)))].sort();
  const f = st.cf || "pend", y = st.cy || "todas";
  const inYear = all.filter(x => y === "todas" || x.fecha.startsWith(y));
  const unpaid = all.filter(x => !x.paid), late = unpaid.filter(x => x.fecha < hoy && x.apagar != null);
  const sum = l => l.reduce((s, x) => s + (x.apagar || 0), 0);
  const list = inYear.filter(x => f === "todo" || (f === "pend" ? !x.paid : x.paid)).sort((a, c) => f === "cobr" ? (a.fecha < c.fecha ? 1 : -1) : (a.fecha < c.fecha ? -1 : 1));
  const py = y === "todas" ? String(new Date().getFullYear()) : y, ofYear = all.filter(x => x.fecha.startsWith(py) && x.apagar != null && x.total != null);
  // ingresado = reserva (pack − a pagar, ya cobrada al reservar) + lo cobrado después
  const tot = ofYear.reduce((s, x) => s + x.total, 0), done = ofYear.reduce((s, x) => s + Math.max(0, x.total - x.apagar) + (x.paid ? x.apagar : 0), 0), pct = tot ? Math.round(done * 100 / tot) : 0;
  let h = head + `<div class="statrow"><div class="stat"><div class="muted">Por cobrar (próximas bodas)</div><div class="num">${eur(sum(unpaid.filter(x => x.fecha >= hoy)))}</div><div class="s2">${pl(unpaid.filter(x => x.fecha >= hoy && x.apagar != null).length)} · sin las reservas, que ya están ingresadas</div></div>
    <div class="stat ${late.length ? "warn" : ""}"><div class="muted">Hechas sin cobrar</div><div class="num">${late.length ? eur(sum(late)) : "Al día ✓"}</div><div class="s2">${late.length ? pl(late.length) : "Nada atrasado"}</div></div></div>
    <div class="card"><div class="row"><div class="grow muted">Ingresado en ${py} (reservas + cobros)</div><b>${eur(done)}</b><span class="muted">&nbsp;de ${eur(tot)}</span></div><div class="prog"><i style="width:${pct}%"></i></div></div>
    <div class="chips">${[["pend", "Pendientes"], ["cobr", "Cobradas"], ["todo", "Todas"]].map(([k, l]) => `<button class="chip ${f === k ? "on" : ""}" data-act="cf" data-k="${k}">${l}</button>`).join("")}</div>
    <div class="chips">${["todas", ...years].map(k => `<button class="chip ${y === k ? "on" : ""}" data-act="cy" data-k="${k}">${k === "todas" ? "Todos los años" : k}</button>`).join("")}</div>`;
  if (y === "todas") {
    const g = {}; list.forEach(x => (g[x.fecha.slice(0, 4)] ||= []).push(x));
    Object.keys(g).sort((a, c) => f === "cobr" ? c - a : a - c).forEach(k => h += `<h2>${k} <span class="muted">· ${g[k].length}</span></h2><div class="card">${g[k].map(x => cobRow(x, hoy)).join("")}</div>`);
  } else h += `<div class="card">${list.map(x => cobRow(x, hoy)).join("")}</div>`;
  if (!list.length) h += `<div class="empty">Nada en esta lista</div>`;
  h += `<p class="muted note">La reserva se da por ingresada: solo se cuenta como pendiente lo que pone en «A pagar». El estado sale del color de esa celda en tu Excel (verde = cobrado). Los colores son orientativos: si algo no cuadra, se corrige en el Excel y aquí se actualiza al volver a entrar.</p>
    ${b.file && b.file.webViewLink ? `<a class="btn ghost" style="display:block;text-align:center;text-decoration:none" href="${esc(b.file.webViewLink)}" target="_blank" rel="noopener">Abrir el Excel</a>` : ""}`;
  main().innerHTML = h;
}
function cobSheet(x) {
  const hoy = ymd(new Date()), [lab, col] = cobState(x, hoy);
  const r = (l, v) => v ? `<div class="kv"><span>${l}</span><div>${esc(v)}</div></div>` : "";
  const el = sheet(`<h2 style="margin-top:0">${esc(x.pareja)}</h2><p class="muted">${esc(fmtShort(x.fecha))}${x.lugar ? " · " + esc(x.lugar) : ""}</p>
    <span class="pill" style="background:${col}">${lab}</span><div class="card" style="margin-top:12px">${r("Reserva", x.reserva)}${r("Pack", x.pack)}${r("A pagar", x.apagarTxt)}${r("Vídeo", x.videoTxt)}${r("Pre / postboda", x.extras)}</div>
    ${fichaHtml(fichaDe(x.fecha, x.pareja), esc)}<div class="btns"><button class="ghost btn" data-act="close">Cerrar</button>${st.bx.file && st.bx.file.webViewLink ? `<a class="btn" style="text-decoration:none;text-align:center" href="${esc(st.bx.file.webViewLink)}" target="_blank" rel="noopener">Abrir el Excel</a>` : ""}</div>`);
  return el;
}

// ---- Entregas (se guardan en la hoja de la app) ----
const FOTO = [["seleccionar", "Por seleccionar"], ["editar", "Por editar"], ["revisar", "Por revisar"], ["entregado", "Entregadas"], ["no", "No hay fotos"]];
const VID = [["editar", "Por editar"], ["revisar", "Por revisar"], ["entregado", "Entregado"], ["no", "No hay vídeo"]];
const AREAS = { fotos: FOTO, video: VID };
const STAGE_COL = { seleccionar: "#c08a3e", editar: "#5f7a8a", revisar: "#b5655a" };
const lab = (a, c) => ((AREAS[a].find(x => x[0] === c)) || [])[1] || "";
const pendStage = (a, c) => AREAS[a].slice(0, a === "fotos" ? 3 : 2).some(x => x[0] === c);
const nextStage = (a, c) => { const l = AREAS[a], i = l.findIndex(x => x[0] === c); return l[i + 1] && l[i + 1][0] !== "no" ? l[i + 1] : null; };
const entPending = E => E.filter(x => pendStage("fotos", x.fotos) || pendStage("video", x.video));
async function viewEntregas() {
  st.entregas = cache("entregas") || st.entregas || []; paintEntregas();
  if (await ensureSheet() && st.tab === "entregas") { await loadSheetData(); paintEntregas(); }
  if (st.tab === "entregas") { await loadBodasX().catch(() => {}); if (st.tab === "entregas") paintEntregas(); }
}
function entRow(x, area) {
  const nx = nextStage(area, x[area]), n = x.fecha ? daysFrom(x.fecha) : null;
  return `<div class="ev" data-act="ent" data-id="${esc(x.id)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}${n > 0 ? ` · hace ${n} d` : ""}${x.nota ? " · " + esc(x.nota) : ""}</div></div>
    ${nx ? `<button class="nxt" data-act="ent-next" data-id="${esc(x.id)}" data-a="${area}">${nx[0] === "entregado" ? "Entregar ✓" : "→ " + nx[1]}</button>` : ""}</div>`;
}
const candidates = (maxDays) => { const have = new Set((st.entregas || []).map(x => x.clave)), hoy = ymd(new Date());
  return ((st.bx && st.bx.items) || []).filter(x => x.fecha <= hoy && daysFrom(x.fecha) <= maxDays && !have.has(x.key)).sort((a, b) => (a.fecha < b.fecha ? 1 : -1)); };
function paintEntregas() {
  const E = st.entregas || [];
  const grp = (area, code) => { const l = E.filter(x => x[area] === code).sort((a, b) => ((a.fecha || "") < (b.fecha || "") ? -1 : 1));
    return `<div class="grp"><div class="gh"><i style="background:${STAGE_COL[code]}"></i>${lab(area, code)}<span class="cnt">${l.length}</span></div>${l.length ? `<div class="card">${l.map(x => entRow(x, area)).join("")}</div>` : '<div class="gempty">Nada por aquí</div>'}</div>`; };
  const nF = E.filter(x => pendStage("fotos", x.fotos)).length, nV = E.filter(x => pendStage("video", x.video)).length;
  const sug = candidates(21).slice(0, 3);
  const dn = E.filter(x => !pendStage("fotos", x.fotos) && !pendStage("video", x.video)).sort((a, b) => ((a.fecha || "") < (b.fecha || "") ? 1 : -1)).slice(0, 8);
  main().innerHTML = `<h1>Entregas</h1>${seg("entregas")}
    ${sug.length ? `<div class="card sug"><div class="muted">Bodas recientes sin añadir</div>${sug.map(x => `<div class="ev" data-act="ent-add" data-k="${esc(x.key)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}</div></div><span class="pill" style="background:var(--accent)">Añadir</span></div>`).join("")}</div>` : ""}
    <h2>Fotos <span class="muted">· ${nF} pendientes</span></h2>${["seleccionar", "editar", "revisar"].map(c => grp("fotos", c)).join("")}
    <h2>Vídeo <span class="muted">· ${nV} pendientes</span></h2>${["editar", "revisar"].map(c => grp("video", c)).join("")}
    ${dn.length ? `<h2>Entregadas</h2><div class="card">${dn.map(x => `<div class="ev" data-act="ent" data-id="${esc(x.id)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}</div></div><span class="pill" style="background:#7d8b73">Todo entregado</span></div>`).join("")}</div>` : ""}
    <button class="btn fab" data-act="ent-new" aria-label="Añadir a entregas">+</button>`;
}
async function addEntry(o) {
  const e = { id: uid(), clave: o.clave, pareja: o.pareja, fecha: o.fecha, fotos: o.fotos || "seleccionar", video: o.video || "editar", nota: o.nota || "" };
  await G.appendRow(st.sheetId, "Entregas", e); await loadSheetData();
}
function entAddSheet() {
  const c = candidates(150).slice(0, 40);
  const el = sheet(`<h2 style="margin-top:0">Añadir a entregas</h2>${c.length ? `<div class="card">${c.map(x => `<div class="ev" data-act="ent-add" data-k="${esc(x.key)}"><div class="grow"><div class="t">${esc(x.pareja)}</div><div class="s">${esc(fmtShort(x.fecha))}${x.lugar ? " · " + esc(x.lugar) : ""}</div></div><span class="pill" style="background:var(--accent)">Añadir</span></div>`).join("")}</div>` : '<p class="muted">No hay bodas recientes del Excel pendientes de añadir.</p>'}
    <div class="btns"><button class="ghost btn" data-act="close">Cerrar</button><button class="btn" id="ent-man">Otra pareja…</button></div>`);
  $("#ent-man", el).onclick = () => { el.remove(); simpleForm("Nueva entrega", [{ k: "pareja", l: "Pareja" }, { k: "fecha", l: "Fecha de la boda", t: "date", v: ymd(new Date()) }, { k: "nota", l: "Nota (opcional)" }],
    async v => { if (!v.fecha) throw new Error("Falta la fecha"); await addEntry({ clave: keyOf(v.fecha, v.pareja), pareja: v.pareja, fecha: v.fecha, nota: v.nota }); }); };
}
function entForm(x) {
  const L = a => AREAS[a].map(o => o[1]), code = (a, l) => (AREAS[a].find(o => o[1] === l) || [])[0];
  simpleForm("Editar entrega", [{ k: "pareja", l: "Pareja", v: x.pareja }, { k: "fotos", l: "Fotos", o: L("fotos"), v: lab("fotos", x.fotos) }, { k: "video", l: "Vídeo", o: L("video"), v: lab("video", x.video) }, { k: "nota", l: "Nota", v: x.nota }],
    async v => { Object.assign(x, { pareja: v.pareja, fotos: code("fotos", v.fotos), video: code("video", v.video), nota: v.nota }); await G.updateRow(st.sheetId, "Entregas", x._row, x); await loadSheetData(); },
    async () => { await G.clearRow(st.sheetId, "Entregas", x._row); await loadSheetData(); });
}
function sideCards() {
  const E = st.entregas || cache("entregas") || [], pF = E.filter(x => pendStage("fotos", x.fotos)).length, pV = E.filter(x => pendStage("video", x.video)).length;
  const bx = (st.bx && st.bx.items) || (cache("bodasx") || {}).items, hoy = ymd(new Date());
  const late = (bx || []).filter(x => !x.paid && x.fecha < hoy && x.apagar != null), sum = late.reduce((s, x) => s + x.apagar, 0);
  return `<div class="statrow"><a class="stat" data-act="go" data-t="entregas"><div class="muted">Entregas pendientes</div><div class="num">${pF + pV}</div><div class="s2">Fotos ${pF} · Vídeo ${pV}</div></a>
    <a class="stat ${late.length ? "warn" : ""}" data-act="go" data-t="cobros"><div class="muted">Cobros</div><div class="num">${!bx ? "Ver" : late.length ? eur(sum) : "Al día ✓"}</div><div class="s2">${!bx ? "Abre la sección" : late.length ? pl(late.length) + " hechas sin cobrar" : "Nada atrasado"}</div></a></div>`;
}
async function refreshSide() {
  if (st.sideAt && Date.now() - st.sideAt < 60000) return; st.sideAt = Date.now();
  const sig = () => JSON.stringify([st.entregas, st.tareas, st.bx && st.bx.items && st.bx.items.map(x => x.paid), (st.fichas || []).map(f => f.id + f.mt)]);
  const before = sig();
  try { if (!st.sheetId) st.sheetId = await G.findOrCreateSheet(); await loadSheetData(); } catch (e) { if (e instanceof G.AuthError) throw e; }
  try { await loadBodasX(); } catch (e) { if (e instanceof G.AuthError) throw e; }
  await loadFichas();
  if (st.tab === "hoy" && st.lastHoy && sig() !== before) paintHoy(...st.lastHoy);
}

function viewMas() {
  const li = (t, a, d) => `<a data-act="go" data-t="${a}"><div class="grow"><div style="font-weight:600">${t}</div><div class="muted">${d}</div></div><span class="muted">›</span></a>`;
  main().innerHTML = `<h1>Más</h1><div class="card menu">${li("Contratos", "contratos", "Por año, con buscador")}${li("Creativos", "creativos", "Oficiales e inspiración de anuncios")}${li("Ideas de reels", "ideas", "Lista compartida")}${li("Tareas", "tareas", "Para Marina y para ti")}${li("Ajustes", "ajustes", "Cuenta, calendarios y colores")}</div>`;
}
function viewAjustes() {
  main().innerHTML = `<h1>Ajustes</h1><h2>Calendarios visibles</h2><div class="card">${st.cals.map(c => `<label class="row" style="margin:6px 0;color:var(--ink)"><input type="checkbox" style="width:auto" data-act="calvis" data-id="${esc(c.id)}" ${S.hidden.includes(c.id) ? "" : "checked"}><i style="width:10px;height:10px;border-radius:50%;background:${esc(c.backgroundColor)}"></i><span>${esc(c.summaryOverride || c.summary)}</span></label>`).join("")}</div>
    <h2>Colores por tipo</h2><div class="card">${Object.entries(TYPES).map(([k, l]) => `<label class="row" style="margin:8px 0;color:var(--ink)"><input type="color" style="width:46px;padding:2px" data-act="color" data-k="${k}" value="${S.colors[k]}"><span>${l}</span></label>`).join("")}</div>
    <h2>Palabra que marca una boda</h2><div class="card"><input id="kw" value="${esc(S.keyword)}"><p class="muted">Los eventos con esta palabra en el título salen en Bodas.</p></div>
    <h2>Personas (tareas e ideas)</h2><div class="card"><label>Persona 1</label><input id="p1" value="${esc(st.people[0] || "")}"><label>Persona 2</label><input id="p2" value="${esc(st.people[1] || "")}"><button class="btn" style="margin-top:12px" data-act="save-people">Guardar nombres</button></div>
    <h2>Cuenta</h2><div class="card"><button class="ghost btn" data-act="logout" style="width:100%">Cerrar sesión</button></div>`;
}
const VIEWS = { creativos: viewCreativos, mapa: viewMapa, buscar: viewBuscar, hoy: viewHoy, cal: viewCal, bodas: viewBodas, entregas: viewEntregas, cobros: viewCobros, files: () => viewFiles(), mas: viewMas, contratos: viewContratos, ideas: viewIdeas, tareas: viewTareas, ajustes: viewAjustes };

function fail(e) {
  if (e instanceof G.AuthError) return showLogin(true);
  main().innerHTML = `<div class="banner">No he podido cargar: ${esc(e.message)}</div>`; console.error(e);
}
function showLogin(expired) {
  document.body.classList.add("nologin");
  main().innerHTML = `<div class="login"><img class="logo-full" src="icons/logo-full.png" alt="Recuerdo Visual Bodas"><p class="muted">${expired ? "La sesión ha caducado." : "Entra con la cuenta de la empresa para ver el calendario y los archivos."}</p><button class="btn" data-act="login">Entrar con Google</button></div>`;
}

// ---------- formularios ----------
const defaultCal = w => ((w.find(c => (CONFIG.EXTRA_CALENDARS || []).includes(c.id)) || w.find(c => c.primary) || w[0] || {}).id);
function evForm(ev) {
  const isNew = !ev, d = ev ? evDates(ev) : null, base = new Date(st.sel); base.setHours(10, 0, 0, 0);
  const sd = d ? d.s : base, ed = d ? d.e : new Date(base.getTime() + 36e5), all = d ? d.allDay : false;
  const writable = st.cals.filter(c => ["owner", "writer"].includes(c.accessRole));
  const rem = ev?.reminders?.overrides?.[0]?.minutes;
  const el = sheet(`<h2 style="margin-top:0">${isNew ? "Nuevo evento" : "Editar evento"}</h2>
    <label>Título</label><input id="f-t" value="${esc(ev?.summary || "")}" placeholder="Boda Marta y Juan">
    <label>Calendario</label><select id="f-c" ${isNew ? "" : "disabled"}>${writable.map(c => `<option value="${esc(c.id)}" ${(ev ? ev._cal === c.id : c.id === defaultCal(writable)) ? "selected" : ""}>${esc(c.summaryOverride || c.summary)}</option>`).join("")}</select>
    <label class="row" style="color:var(--ink)"><input type="checkbox" id="f-all" style="width:auto" ${all ? "checked" : ""}> Todo el día</label>
    <div class="row"><div class="grow"><label>Día</label><input type="date" id="f-d" value="${ymd(sd)}"></div><div class="grow" id="f-tw"><label>Inicio</label><input type="time" id="f-s" value="${fmtTime(sd)}"></div><div class="grow" id="f-ew"><label>Fin</label><input type="time" id="f-e" value="${fmtTime(ed)}"></div></div>
    <label>Lugar</label><input id="f-l" value="${esc(ev?.location || "")}">
    <label>Notas</label><textarea id="f-n" rows="3">${esc(ev?.description || "")}</textarea>
    <label>Recordatorio</label><select id="f-r">${[["", "El de Google"], ["10", "10 minutos antes"], ["60", "1 hora antes"], ["1440", "1 día antes"], ["10080", "1 semana antes"]].map(([v, l]) => `<option value="${v}" ${String(rem ?? "") === v ? "selected" : ""}>${l}</option>`).join("")}</select>
    <div class="btns"><button class="ghost btn" data-act="close">Cancelar</button><button class="btn" id="f-save">Guardar</button></div>
    ${isNew ? "" : `<div class="btns"><button class="danger btn" id="f-del">Borrar</button></div>`}`);
  const sync = () => { const a = $("#f-all", el).checked; $("#f-tw", el).style.display = $("#f-ew", el).style.display = a ? "none" : ""; }; sync();
  $("#f-all", el).onchange = sync;
  $("#f-save", el).onclick = async () => {
    const title = $("#f-t", el).value.trim(); if (!title) return toast("Pon un título");
    const day = $("#f-d", el).value, a = $("#f-all", el).checked, rm = $("#f-r", el).value;
    const body = { summary: title, location: $("#f-l", el).value, description: $("#f-n", el).value };
    if (a) { body.start = { date: day }; const n = new Date(day + "T00:00:00"); body.end = { date: ymd(addDays(n, 1)) }; }
    else {
      const s = new Date(`${day}T${$("#f-s", el).value}`), e = new Date(`${day}T${$("#f-e", el).value}`); if (e <= s) e.setTime(s.getTime() + 36e5);
      body.start = { dateTime: s.toISOString(), timeZone: CONFIG.TIMEZONE }; body.end = { dateTime: e.toISOString(), timeZone: CONFIG.TIMEZONE };
    }
    body.reminders = rm ? { useDefault: false, overrides: [{ method: "popup", minutes: +rm }] } : { useDefault: true };
    try { isNew ? await G.createEvent($("#f-c", el).value, body) : await G.updateEvent(ev._cal, ev.id, body); el.remove(); localStorage.removeItem("rv_c_hoy"); toast("Guardado"); render(); } catch (e) { e instanceof G.AuthError ? showLogin(true) : toast("Error: " + e.message); }
  };
  if (!isNew) $("#f-del", el).onclick = async () => { if (!confirm("¿Borrar este evento?")) return; try { await G.deleteEvent(ev._cal, ev.id); el.remove(); localStorage.removeItem("rv_c_hoy"); toast("Borrado"); render(); } catch (e) { toast("Error: " + e.message); } };
}
function simpleForm(title, fields, onSave, onDel) {
  const el = sheet(`<h2 style="margin-top:0">${title}</h2>${fields.map(f => `<label>${f.l}</label>${f.o ? `<select id="x-${f.k}">${f.o.map(o => `<option ${o === f.v ? "selected" : ""}>${esc(o)}</option>`).join("")}</select>` : f.area ? `<textarea id="x-${f.k}" rows="4">${esc(f.v || "")}</textarea>` : `<input id="x-${f.k}" type="${f.t || "text"}" value="${esc(f.v || "")}">`}`).join("")}
    <div class="btns"><button class="ghost btn" data-act="close">Cancelar</button><button class="btn" id="x-save">Guardar</button></div>${onDel ? '<div class="btns"><button class="danger btn" id="x-del">Borrar</button></div>' : ""}`);
  $("#x-save", el).onclick = async () => { const v = {}; fields.forEach(f => v[f.k] = $("#x-" + f.k, el).value.trim()); if (!v[fields[0].k]) return toast("Falta el título"); try { await onSave(v); el.remove(); render(); } catch (e) { toast("Error: " + e.message); } };
  if (onDel) $("#x-del", el).onclick = async () => { if (confirm("¿Borrar?")) { try { await onDel(); el.remove(); render(); } catch (e) { toast("Error: " + e.message); } } };
}
const people = () => ["", ...st.people];

// ---------- eventos de usuario ----------
document.addEventListener("click", async e => {
  const a = e.target.closest("[data-act]"); if (!a) return; const act = a.dataset.act;
  const D = a.dataset;
  if (act === "login") return G.startLogin();
  if (act === "close") return a.closest(".sheet").remove();
  if (act === "ev") { const ev = eventsById.get(D.cal + "|" + D.id); if (ev) evForm(ev); return; }
  if (act === "boda") { const ev = eventsById.get(D.cal + "|" + D.id); if (ev) bodaSheet(ev); return; }
  if (act === "new-ev") return evForm(null);
  if (act === "xbd") { const x = excelBodas().find(v => v.key === D.k); if (x) cobSheet(x); return; }
  if (act === "cf") { st.cf = D.k; return paintCobros(); }
  if (act === "cy") { st.cy = D.k; return paintCobros(); }
  if (act === "cob") { const x = cobItems().find(v => v.key === D.k); if (x) cobSheet(x); return; }
  if (act === "ent-new") return entAddSheet();
  if (act === "ent") { const x = st.entregas.find(v => v.id === D.id); if (x) entForm(x); return; }
  if (act === "ent-add") { const x = ((st.bx && st.bx.items) || []).find(v => v.key === D.k); if (!x) return;
    const sh = a.closest(".sheet"); try { await addEntry({ clave: x.key, pareja: x.pareja, fecha: x.fecha, video: x.video === "no" ? "no" : "editar" }); if (sh) sh.remove(); toast("Añadida a entregas"); render(); } catch (er) { toast("Error: " + er.message); } return; }
  if (act === "ent-next") { e.stopPropagation(); const x = st.entregas.find(v => v.id === D.id); if (!x) return; const nx = nextStage(D.a, x[D.a]); if (!nx) return; x[D.a] = nx[0]; render(); if (nx[0] === "entregado") confeti();
    try { await G.updateRow(st.sheetId, "Entregas", x._row, x); cache("entregas", st.entregas); } catch (er) { toast("Error: " + er.message); } return; }
  if (act === "day") { st.sel = new Date(D.d + "T00:00:00"); return viewCal(); }
  if (act === "prev" || act === "next") { st.month = new Date(st.month.getFullYear(), st.month.getMonth() + (act === "next" ? 1 : -1), 1); st.sel = st.month; return viewCal(); }
  if (act === "filter") { st.filter = D.k; return viewCal(); }
  if (act === "ifilter") { st.filter = D.k; return paintIdeas(); }
  if (act === "folder") { st.path.push({ id: D.id, name: D.name }); return viewFiles(); }
  if (act === "root") { st.path = []; return viewFiles(); }
  if (act === "crumb") { st.path = st.path.slice(0, +D.i + 1); return viewFiles(); }
  if (act === "search") { const q = $("#q").value.trim(); return q ? viewFiles(q) : viewFiles(); }
  if (act === "fav") { const cur = st.path[st.path.length - 1]; const i = S.favs.findIndex(f => f.id === cur.id); i >= 0 ? S.favs.splice(i, 1) : S.favs.push(cur); saveS(); return viewFiles(); }
  if (act === "go") return setTab(D.t);
  if (act === "crtab") { st.cr.tab = D.t; return viewCreativos(); }
  if (act === "cr-add") return crAddSheet();
  if (act === "cro") { const f = (st.cr.of || []).find(x => x.id === D.id); if (f) crViewer(f, false); return; }
  if (act === "cri") { const f = (st.cr.ins || []).find(x => x.id === D.id); if (f) crViewer(f, true); return; }
  if (act === "myear") { st.mapYear = D.y; return paintMapa(); }
  if (act === "mp") return mapaSheet(D.p, D.m);
  if (act === "ficha") { const f = (st.fichas || cache("fichas") || []).find(x => x.id === D.id); if (f) sheet(`<h2 style="margin-top:0">${esc(f.name)}</h2><p class="muted">${esc(fmtShort(f.fecha))}</p>${fichaHtml(f, esc)}<div class="btns"><button class="ghost btn" data-act="close">Cerrar</button></div>`); return; }
  if (act === "logout") { G.logout(); return showLogin(); }
  if (act === "save-people") { try { await G.updateRow(st.sheetId, "Config", 2, { clave: "persona1", valor: $("#p1").value.trim() }); await G.updateRow(st.sheetId, "Config", 3, { clave: "persona2", valor: $("#p2").value.trim() }); st.people = [$("#p1").value.trim(), $("#p2").value.trim()].filter(Boolean); toast("Guardado"); } catch (er) { toast("Error: " + er.message); } return; }
  if (act === "new-idea") return simpleForm("Nueva idea", [{ k: "titulo", l: "Idea" }, { k: "descripcion", l: "Descripción / referencias", area: 1 }, { k: "etiqueta", l: "Etiqueta (boda real, educativo, tendencia…)" }, { k: "estado", l: "Estado", o: ESTADOS, v: "idea" }, { k: "autor", l: "Quién la apunta", o: people() }],
    async v => { const o = { id: uid(), ...v, fecha: ymd(new Date()) }; await G.appendRow(st.sheetId, "Ideas", o); st.ideas.push(o); localStorage.setItem("rv_c_ideas", JSON.stringify(st.ideas)); });
  if (act === "idea") { const i = allIdeas().find(x => x.id === D.id); if (!i) return; return simpleForm("Editar idea", [{ k: "titulo", l: "Idea", v: i.titulo }, { k: "descripcion", l: "Descripción / referencias", area: 1, v: i.descripcion }, { k: "etiqueta", l: "Etiqueta", v: i.etiqueta }, { k: "estado", l: "Estado", o: ESTADOS, v: i.estado }, { k: "autor", l: "Quién la apunta", o: people(), v: i.autor }],
    async v => { if (i.doc) v.titulo = i.titulo; if (i.virtual) { await G.appendRow(st.sheetId, "Ideas", { id: i.id, ...v, fecha: ymd(new Date()) }); await loadSheetData(); } else { Object.assign(i, v); await G.updateRow(st.sheetId, "Ideas", i._row, i); } },
    i.virtual ? undefined : async () => { await G.clearRow(st.sheetId, "Ideas", i._row); await loadSheetData(); }); }
  if (act === "new-task") return simpleForm("Nueva tarea", [{ k: "titulo", l: "Tarea" }, { k: "responsable", l: "Responsable", o: people() }, { k: "limite", l: "Fecha límite", t: "date" }],
    async v => { const o = { id: uid(), ...v, hecha: "", creada: ymd(new Date()) }; await G.appendRow(st.sheetId, "Tareas", o); await loadSheetData(); });
  if (act === "toggle") { e.stopPropagation(); const t = st.tareas.find(x => x.id === D.id); t.hecha = t.hecha === "1" ? "" : "1"; render(); try { await G.updateRow(st.sheetId, "Tareas", t._row, t); localStorage.setItem("rv_c_tareas", JSON.stringify(st.tareas)); } catch (er) { toast("Error: " + er.message); } return; }
  if (act === "task") { const t = st.tareas.find(x => x.id === D.id); return simpleForm("Editar tarea", [{ k: "titulo", l: "Tarea", v: t.titulo }, { k: "responsable", l: "Responsable", o: people(), v: t.responsable }, { k: "limite", l: "Fecha límite", t: "date", v: t.limite }],
    async v => { Object.assign(t, v); await G.updateRow(st.sheetId, "Tareas", t._row, t); }, async () => { await G.clearRow(st.sheetId, "Tareas", t._row); await loadSheetData(); }); }
});
document.addEventListener("change", e => {
  const a = e.target.dataset?.act;
  if (a === "calvis") { const id = e.target.dataset.id; S.hidden = e.target.checked ? S.hidden.filter(x => x !== id) : [...S.hidden, id]; saveS(); ["hoy", "bodas"].forEach(k => localStorage.removeItem("rv_c_" + k)); }
  if (a === "color") { S.colors[e.target.dataset.k] = e.target.value; saveS(); }
  if (e.target.id === "kw") { S.keyword = e.target.value.trim() || "boda"; saveS(); }
});
document.addEventListener("input", e => {
  if (e.target.id === "cq") { const q = e.target.value.toLowerCase(); document.querySelectorAll(".cgroup .file").forEach(f => f.style.display = f.textContent.toLowerCase().includes(q) ? "" : "none"); }
});
document.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.id === "q") $('[data-act="search"]').click(); });

function bodaSheet(ev) {
  const { s } = evDates(ev); const names = (ev.summary || "").replace(new RegExp(S.keyword, "ig"), "").replace(/[-–:]/g, " ").trim();
  const el = sheet(`<h2 style="margin-top:0">${esc(ev.summary)}</h2><p class="muted">${esc(fmtDay(s))}${ev.location ? " · " + esc(ev.location) : ""}</p>
    ${ev.description ? `<div class="card" style="white-space:pre-wrap">${esc(ev.description)}</div>` : ""}
    ${fichaHtml(fichaDe(ymd(sod(s)), ev.summary), esc)}
    <h2>Documentos de esta pareja</h2><div id="bd" class="card"><div class="empty spin">Buscando en el Drive…</div></div>
    <div class="btns"><button class="ghost btn" data-act="close">Cerrar</button><button class="btn" id="b-ed">Editar evento</button></div>`);
  $("#b-ed", el).onclick = () => { el.remove(); evForm(ev); };
  const q = names.split(/\s+y\s+|\s+&\s+|\s+/).filter(w => w.length > 2 && !/^(de|del|la|el|los|las)$/i.test(w)).slice(0, 2).join(" ");
  (q ? G.driveSearch(q) : Promise.resolve([])).then(r => { $("#bd", el).innerHTML = r.length ? r.slice(0, 25).map(f => fileRow(f)).join("") : '<div class="empty">No he encontrado nada con ese nombre</div>'; }).catch(() => { $("#bd", el).innerHTML = '<div class="empty">No se pudo buscar</div>'; });
}

// ---------- navegación ----------
const TABS = [["hoy", "Hoy", '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>'],
  ["cal", "Calendario", '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'],
  ["bodas", "Bodas", '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z"/>'],
  ["files", "Archivos", ICON.folder], ["mas", "Más", '<circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/>']];
function buildNav() { $("#tabs").innerHTML = TABS.map(([k, l, p]) => `<button data-k="${k}"><svg viewBox="0 0 24 24">${p}</svg>${l}</button>`).join(""); $("#tabs").onclick = e => { const b = e.target.closest("button"); if (b) setTab(b.dataset.k); }; }
function animate() {
  const m = main(); if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  m.classList.remove("anim"); void m.offsetWidth; [...m.children].forEach((el, i) => el.style.animationDelay = Math.min(i, 9) * 55 + "ms"); m.classList.add("anim");
  m.querySelectorAll("[data-count]").forEach(el => { const n = +el.dataset.count, t0 = performance.now(); const f = t => { const k = Math.min(1, (t - t0) / 900); const v = Math.round(n * (1 - Math.pow(1 - k, 3))); el.textContent = el.dataset.fmt === "eur" ? eur(v) : v; if (k < 1) requestAnimationFrame(f); }; requestAnimationFrame(f); });
  setTimeout(() => m.classList.remove("anim"), DESK.matches ? 2800 : 1200);
}
function setTab(t) { st.tab = t; st.animNext = true; st.filter = "todo"; if (t !== "files") st.path = []; render(); window.scrollTo(0, 0); }
async function render() {
  const nav = ["entregas", "cobros", "mapa"].includes(st.tab) ? "bodas" : ["hoy", "cal", "bodas", "files", "mas"].includes(st.tab) ? st.tab : "mas";
  document.querySelectorAll("#tabs button").forEach(b => b.classList.toggle("on", b.dataset.k === nav));
  document.body.dataset.tab = st.tab; document.body.classList.remove("nologin"); document.dispatchEvent(new CustomEvent("rv:tab", { detail: st.tab }));
  const obs = new MutationObserver(() => { if (st.animNext && !main().querySelector(".skel")) { st.animNext = false; obs.disconnect(); animate(); } });
  if (st.animNext) obs.observe(main(), { childList: true });
  try { await VIEWS[st.tab](); } catch (e) { fail(e); }
  setTimeout(() => obs.disconnect(), 4000);
}

async function boot() {
  buildNav(); initDesktop(); document.addEventListener("rv:rerender", () => { if (document.body.classList.contains("nologin")) return; st.animNext = true; render(); });
  const r = await G.handleRedirect();
  if (r && !r.ok && r.error !== "state") { /* silencioso fallido */ }
  if (!(await G.ensureToken())) return showLogin(false);
  try {
    st.cals = await G.calendarList();
    if (await G.addSharedCalendars(st.cals)) st.cals = await G.calendarList();
    const prim = st.cals.find(c => c.primary); if (prim) G.rememberEmail(prim.id);
    const cs = cache("sheet"); if (cs) { st.ideas = cache("ideas") || []; st.tareas = cache("tareas") || []; }
  } catch (e) { return fail(e); }
  st.animNext = true; render();
  document.addEventListener("visibilitychange", async () => { if (document.visibilityState !== "visible") return; const t = await G.ensureToken(); if (t && !document.querySelector(".sheet")) render(); else if (!t) location.reload(); });
}
// Actualización: el service worker se revisa siempre y la app se recarga sola si hay versión nueva
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).then(reg => {
    const chk = () => reg.update().catch(() => {});
    chk(); document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && chk());
    window.__swReg = reg;
  }).catch(() => {});
  let reloaded = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !reloaded && !document.querySelector(".sheet")) { reloaded = true; location.reload(); } });
}
initPull(async () => { try { await window.__swReg?.update(); } catch {} await new Promise(r => setTimeout(r, 400)); location.reload(); });
boot();
