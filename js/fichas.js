// Fichas de cada boda (Google Docs de "INFORMACIÓN DE LAS BODAS") e ideas de reels (doc "IDEAS CONTENIDO").
// Todo se lee en vivo con la sesión del usuario; nada de esto vive en el repositorio.
import { norm } from "./bodas.js";

const clean = s => (s || "").replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
const doc = html => new DOMParser().parseFromString(html, "text/html");
const STOP = new Set(["boda", "bodas", "de", "del", "la", "el", "los", "las", "y", "e", "con", "mari", "maria"]);
export const tokens = s => norm(s).replace(/[^a-z\s]/g, " ").split(/\s+/).filter(w => w.length > 2 && !STOP.has(w));

function findDate(t) {
  const m = /(\d{1,2})\s*[-\/.]\s*(\d{1,2})\s*[-\/.]\s*(\d{2,4})/.exec(t || "");
  if (!m) return null;
  let y = +m[3]; if (y < 100) y += 2000;
  return `${y}-${String(+m[2]).padStart(2, "0")}-${String(+m[1]).padStart(2, "0")}`;
}

export function parseFicha(html, meta) {
  const d = doc(html), rows = [], horario = [], notas = [];
  d.querySelectorAll("tr").forEach(tr => {
    const c = [...tr.children].map(td => clean(td.textContent));
    if (c.length >= 2 && c[0] && c[1]) rows.push([c[0], c.slice(1).filter(Boolean).join(" · ")]);
  });
  let fecha = null;
  [...d.querySelectorAll("p")].filter(p => !p.closest("table")).forEach((p, i) => {
    const t = clean(p.textContent); if (!t) return;
    const f = findDate(t);
    if (f && !fecha) { fecha = f; return; }
    const m = /^(\d{1,2}):(\d{2})\s*(.*)$/.exec(t);
    if (m) horario.push({ h: m[1].padStart(2, "0") + ":" + m[2], t: m[3] }); else notas.push(t);
  });
  horario.sort((a, b) => (a.h < b.h ? -1 : 1));
  const cerTxt = horario.find(x => /ceremonia/i.test(x.t) && /(empieza|comienza|inicio)/i.test(x.t));
  let cer = cerTxt ? cerTxt.h : "";
  if (!cer) { const n = notas.map(x => /ceremonia.*?(\d{1,2}:\d{2})/i.exec(x)).find(Boolean); if (n) cer = n[1].padStart(5, "0"); }
  const lugarRow = rows.find(r => /ceremonia|celebraci|lugar/i.test(r[0]));
  return { id: meta.id, name: meta.name, url: meta.webViewLink || "", fecha, rows, horario, notas, cer, lugar: lugarRow ? lugarRow[1] : "" };
}

// Busca la ficha de una boda por fecha; si hay varias ese día, la que más se parezca por nombre.
export function fichaFor(fichas, fecha, nombre, hoy) {
  const l = (fichas || []).filter(f => f.fecha && f.fecha === fecha && f.fecha >= hoy);
  if (l.length <= 1) return l[0] || null;
  const t = new Set(tokens(nombre));
  return l.map(f => [tokens(f.name).filter(w => t.has(w)).length, f]).sort((a, b) => b[0] - a[0])[0][1];
}

const isPhone = v => /^[\d\s+()-]{9,}$/.test(v);
const isPlace = l => /casa|ceremonia|celebraci|lugar|hotel|finca/i.test(l);

export function fichaHtml(f, esc) {
  if (!f) return "";
  const val = (l, v) => isPhone(v) ? `<a href="tel:${esc(v.replace(/[^\d+]/g, ""))}">${esc(v)}</a>`
    : isPlace(l) && !/^misma/i.test(v) ? `<a href="https://maps.google.com/?q=${encodeURIComponent(v)}" target="_blank" rel="noopener">${esc(v)}</a>` : esc(v);
  return `<h2>Ficha del día</h2>
    ${f.rows.length ? `<div class="card">${f.rows.map(([l, v]) => `<div class="kv"><span>${esc(l)}</span><div>${val(l, v)}</div></div>`).join("")}</div>` : ""}
    ${f.horario.length ? `<h2>Horario</h2><div class="card">${f.horario.map(x => `<div class="kv"><span>${esc(x.h)}</span><div>${esc(x.t)}</div></div>`).join("")}</div>` : ""}
    ${f.notas.length ? `<div class="card" style="white-space:pre-wrap">${f.notas.map(esc).join("\n")}</div>` : ""}
    ${f.url ? `<a class="btn ghost" style="display:block;text-align:center;text-decoration:none;margin-top:10px" href="${esc(f.url)}" target="_blank" rel="noopener">Abrir la ficha en Drive</a>` : ""}`;
}

// Resumen corto para listas: «Ceremonia 12:30 · Thalasia…»
export const fichaResumen = f => f ? [f.cer ? "ceremonia " + f.cer : "", f.lugar].filter(Boolean).join(" · ") : "";

// ---- Ideas de reels: el documento es una lista numerada ----
export function parseIdeasDoc(html) {
  const d = doc(html);
  let items = [...d.querySelectorAll("li")].map(li => clean(li.textContent));
  if (!items.length) items = [...d.querySelectorAll("p")].map(p => clean(p.textContent));
  return items.filter(Boolean);
}
export function ideaId(titulo) {
  let h = 0; const s = norm(titulo).replace(/[^a-z0-9]+/g, " ").trim();
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return "d_" + (h >>> 0).toString(36);
}

// Teléfonos de la ficha como [etiqueta corta, número]
export const fichaPhones = f => f ? f.rows.filter(r => isPhone(r[1])).map(r => [r[0].replace(/^contacto (de la |del |de )?/i, "").trim() || r[0], r[1]]) : [];
