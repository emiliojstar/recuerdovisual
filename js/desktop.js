// Versión de escritorio: barra lateral, luces que siguen al ratón, atajos de teclado.
// Solo se activa en pantallas anchas con ratón; en el móvil no hace nada.
export const DESK = matchMedia("(min-width:1100px) and (hover:hover) and (pointer:fine)");

const P = {
  hoy: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>',
  bodas: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.600-7 10-7 10z"/>',
  entregas: '<path d="M3 7l9-4 9 4-9 4-9-4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>',
  cobros: '<circle cx="12" cy="12" r="8.500"/><path d="M15.500 9a4 4 0 1 0 0 6M8 11h5M8 13.500h5"/>',
  mapa: '<path d="M12 21s-6-5.200-6-10a6 6 0 0 1 12 0c0 4.800-6 10-6 10z"/><circle cx="12" cy="11" r="2.200"/>',
  contratos: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M9 13h8M9 17h6"/>',
  files: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  creativos: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.500"/><path d="M4 17l5-4 4 3 3-2 4 3"/>',
  ideas: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.500c.700.700 1 1.500 1 2.500h6c0-1 .3-1.800 1-2.500A6 6 0 0 0 12 3z"/>',
  tareas: '<path d="M5 12l4 4 10-10"/>',
  ajustes: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.500-4M4 5v4h4M4 13a8 8 0 0 0 14.500 4M20 19v-4h-4"/>',
};
const GROUPS = [
  ["", [["hoy", "Hoy", "1"], ["cal", "Calendario", "2"], ["bodas", "Bodas", "3"]]],
  ["Bodas", [["entregas", "Entregas", "4"], ["cobros", "Cobros", "5"], ["mapa", "Mapa", "6"]]],
  ["Trabajo", [["contratos", "Contratos", "7"], ["files", "Archivos", "8"], ["creativos", "Creativos", "9"], ["ideas", "Ideas de reels", "i"], ["tareas", "Tareas", "t"]]],
];
const KEYS = {}; GROUPS.forEach(([, l]) => l.forEach(([k, , key]) => KEYS[key] = k));
const GLOW = ".card,.dstat,.gt,.tile,.stat,.bm,.wk-d";

let side, aurora, spot, on = false, tab = "hoy";
let mx = innerWidth / 2, my = innerHeight / 3, sx = mx, sy = my, raf = 0, tiltEl = null;

function svg(p) { return `<svg viewBox="0 0 24 24">${p}</svg>`; }
function buildSide() {
  let N = 0;
  side = document.createElement("aside"); side.id = "side";
  side.innerHTML = `<div class="sb-brand"><img src="icons/logo.png" alt="" onerror="this.remove()"><span>Recuerdo <em>Visual</em></span></div>
    <a class="sb-search" data-act="go" data-t="buscar">${svg('<circle cx="11" cy="11" r="6"/><path d="M16 16l4 4"/>')}<span>Buscar</span><kbd>/</kbd></a>
    <nav class="sb-nav"><i class="ind"></i>${GROUPS.map(([t, l]) => (t ? `<div class="sb-g">${t}</div>` : "") + l.map(([k, n, key]) => `<a class="sb-i" style="--n:${++N}" data-act="go" data-t="${k}">${svg(P[k])}<span>${n}</span><kbd>${key}</kbd></a>`).join("")).join("")}</nav>
    <div class="sb-foot"><a class="sb-i" style="--n:11" data-act="go" data-t="ajustes">${svg(P.ajustes)}<span>Ajustes</span></a>
      <button class="sb-i sb-ref" style="--n:12" id="sb-ref" type="button">${svg(P.refresh)}<span>Actualizar</span></button>
      <div class="sb-who"><img src="icons/avatar-emilio.svg" alt=""><img src="icons/avatar-marina.svg" alt=""><span>Emilio y Marina</span></div>
      <div class="sb-hint"><div><kbd>/</kbd> buscar · <kbd>N</kbd> nuevo evento</div><div><kbd>←</kbd><kbd>→</kbd> cambiar de mes</div></div></div>`;
  document.body.append(side);
  side.querySelector("#sb-ref").onclick = async e => {
    e.currentTarget.classList.add("go");
    try { await window.__swReg?.update(); } catch {}
    setTimeout(() => location.reload(), 500);
  };
  moveInd();
}
function moveInd() {
  if (!side) return;
  const ind = side.querySelector(".ind"), it = side.querySelector(`.sb-i[data-t="${tab}"]`);
  side.querySelectorAll(".sb-i").forEach(x => x.classList.toggle("on", x === it));
  if (!it || !it.closest(".sb-nav")) { ind.style.opacity = 0; return; }
  ind.style.opacity = 1; ind.style.height = it.offsetHeight + "px"; ind.style.transform = `translateY(${it.offsetTop}px)`;
}
function buildAurora() {
  aurora = document.createElement("div"); aurora.id = "aurora";
  const pts = Array.from({ length: 16 }, (_, i) => `<b class="pt" style="--x:${(i * 6.4 + Math.random() * 5).toFixed(1)}%;--s:${(4 + Math.random() * 9).toFixed(1)}px;--d:${(16 + Math.random() * 18).toFixed(1)}s;--t:${(-Math.random() * 30).toFixed(1)}s;--dx:${(Math.random() * 120 - 60).toFixed(0)}px"></b>`).join("");
  aurora.innerHTML = '<i class="b1"></i><i class="b2"></i><i class="b3"></i>' + pts + '<i class="spot"></i>';
  document.body.prepend(aurora); spot = aurora.querySelector(".spot");
}
function tick() {
  raf = 0; sx += (mx - sx) * .12; sy += (my - sy) * .12;
  if (spot) spot.style.transform = `translate3d(${sx - 320}px,${sy - 320}px,0)`;
  if (Math.abs(mx - sx) > .5 || Math.abs(my - sy) > .5) raf = requestAnimationFrame(tick);
}
function onMove(e) {
  mx = e.clientX; my = e.clientY; if (!raf) raf = requestAnimationFrame(tick);
  const c = e.target.closest && e.target.closest(GLOW);
  if (c) { const r = c.getBoundingClientRect(); c.style.setProperty("--mx", e.clientX - r.left + "px"); c.style.setProperty("--my", e.clientY - r.top + "px"); }
  const t = e.target.closest && e.target.closest("[data-tilt]");
  if (tiltEl && tiltEl !== t) { tiltEl.style.transform = ""; tiltEl = null; }
  if (t) { const k = +t.dataset.tilt || 1, r = t.getBoundingClientRect(), px = (e.clientX - r.left) / r.width - .5, py = (e.clientY - r.top) / r.height - .5; t.style.transform = `perspective(1000px) translateY(${+t.dataset.lift || 0}px) rotateX(${(-py * 4 * k).toFixed(2)}deg) rotateY(${(px * 5 * k).toFixed(2)}deg) translateZ(0)`; tiltEl = t; }
  const fab = document.querySelector(".fab");
  if (fab) { const r = fab.getBoundingClientRect(), dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), near = Math.hypot(dx, dy) < 140;
    fab.style.setProperty("--fx", near ? (dx * .3).toFixed(1) + "px" : "0px"); fab.style.setProperty("--fy", near ? (dy * .3).toFixed(1) + "px" : "0px"); }
}
function onKey(e) {
  if (!on || e.ctrlKey || e.metaKey || e.altKey) return;
  const tg = e.target, typing = tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable);
  if (e.key === "Escape") { const s = document.querySelector(".sheet"); if (s) { s.remove(); e.preventDefault(); } return; }
  if (typing) return;
  if (e.key === "/") { e.preventDefault(); document.querySelector('#side [data-t="buscar"]')?.click(); return; }
  if (document.querySelector(".sheet")) return;
  const k = e.key.toLowerCase();
  if (KEYS[k]) { document.querySelector(`#side .sb-nav [data-t="${KEYS[k]}"]`)?.click(); return; }
  if (k === "n") { document.querySelector('[data-act="new-ev"]')?.click(); return; }
  if (e.key === "ArrowLeft") document.querySelector('[data-act="prev"]')?.click();
  if (e.key === "ArrowRight") document.querySelector('[data-act="next"]')?.click();
}
function enable() {
  if (on) return; on = true;
  document.documentElement.classList.add("desk");
  buildSide(); buildAurora();
  document.addEventListener("pointermove", onMove, { passive: true });
  addEventListener("resize", moveInd);
  document.fonts && document.fonts.ready.then(moveInd);
}
function disable() {
  if (!on) return; on = false;
  document.documentElement.classList.remove("desk");
  side?.remove(); aurora?.remove(); side = aurora = spot = null;
  document.removeEventListener("pointermove", onMove); removeEventListener("resize", moveInd);
}
export function initDesktop() {
  const sync = () => { DESK.matches ? enable() : disable(); };
  sync();
  document.addEventListener("keydown", onKey);
  DESK.addEventListener("change", () => { sync(); document.dispatchEvent(new CustomEvent("rv:rerender")); });
  document.addEventListener("rv:tab", e => { tab = e.detail; moveInd(); });
}
