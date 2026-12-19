// Clasifica el «lugar» del Excel por municipio/provincia y calcula los números del mapa.
import { GEO } from "./geo.js";
import { norm } from "./bodas.js";

export const PROV = { "04": "Almería", "18": "Granada", "30": "Murcia", "03": "Alicante", "29": "Málaga", "23": "Jaén", "02": "Albacete", "14": "Córdoba", "41": "Sevilla" };
export const MAIN = ["04", "18", "30"];
const n2 = s => norm(s).replace(/[^a-z0-9]+/g, " ").trim();
const ALIAS = { roquetas: "roquetas de mar" };
const entries = [];
GEO.munis.forEach(m => m.n.split("/").forEach(v => { const k = n2(v); if (k.length >= 4) entries.push({ k, p: m.p, x: m.x, y: m.y, n: v.trim() }); }));
Object.entries(ALIAS).forEach(([a, full]) => { const e = entries.find(x => x.k === full); if (e) entries.push({ ...e, k: a }); });
entries.sort((a, b) => b.k.length - a.k.length);

// Devuelve el primer lugar que aparece en el texto: {p, x, y, n} o null
export function lugarDe(texto) {
  const t = " " + n2(texto) + " "; let best = null;
  for (const e of entries) {
    const i = t.indexOf(" " + e.k + " "); if (i < 0) continue;
    if (!best || i < best.i || (i === best.i && e.k.length > best.e.k.length)) best = { i, e };
  }
  return best && best.e;
}

// items: bodas del Excel; devuelve por provincia y el detalle
export function resumen(items) {
  const por = {}, pins = new Map(), sin = [];
  items.forEach(x => {
    const l = lugarDe(x.lugar);
    if (!l) { sin.push(x); return; }
    (por[l.p] ||= []).push(x);
    const k = l.n + "|" + l.p, c = pins.get(k) || { x: l.x, y: l.y, p: l.p, n: l.n, l: [] }; c.l.push(x); pins.set(k, c);
  });
  return { por, pins: [...pins.values()], sin };
}
