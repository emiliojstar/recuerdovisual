// Lee la hoja "BODAS CONTRATADAS" (solo lectura) y la convierte en una lista de bodas.
// El año de cada fila sale de los encabezados de sección (2025, 2026…), no de la fecha guardada,
// porque en el Excel el año de las celdas de fecha no es fiable.
const pad = n => String(n).padStart(2, "0");
export const norm = t => (t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
export const keyOf = (fecha, pareja) => fecha + "|" + norm(pareja).replace(/[^a-z0-9]+/g, " ").trim();
const txt = c => ((c && c.formattedValue) || "").trim();
const num = c => (c && c.effectiveValue && typeof c.effectiveValue.numberValue === "number") ? c.effectiveValue.numberValue : null;
const bg = c => c && c.effectiveFormat && c.effectiveFormat.backgroundColor;
// verde claro o fuerte (los colores son orientativos: solo se usa como pista)
export const isGreen = c => !!c && (c.green || 0) >= 0.55 && (c.green || 0) - (c.red || 0) > 0.12 && (c.green || 0) - (c.blue || 0) > 0.12;
const euros = s => { const m = (s || "").match(/(\d[\d.]*)\s*€/); return m ? parseInt(m[1].replace(/\./g, ""), 10) : null; };
export const eur = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + " €";

export function parseGrid(rowData) {
  const rows = (rowData || []).map(r => r.values || []);
  const isHead = r => /^20\d\d$/.test(txt(r[0])) && !txt(r[1]) && !txt(r[2]);
  const first = rows.find(isHead);
  let year = first ? +txt(first[0]) - 1 : new Date().getFullYear();
  const out = [];
  for (const r of rows) {
    if (isHead(r)) { year = +txt(r[0]); continue; }
    const serial = num(r[1]), name = txt(r[2]);
    if (serial === null || !name) continue; // filas de contacto o vacías
    const d0 = new Date(Date.UTC(1899, 11, 30) + serial * 864e5);
    const fecha = `${year}-${pad(d0.getUTCMonth() + 1)}-${pad(d0.getUTCDate())}`;
    const F = txt(r[5]), E = txt(r[4]), H = txt(r[7]);
    const apagar = euros(F), total = euros(E);
    const tipo = /^comuni/i.test(name) ? "Comunión" : /^sesi[oó]n/i.test(name) ? "Sesión" : /^bodas\s+(de\s+)?plata/i.test(name) ? "Otro" : "Boda";
    const pareja = name.replace(/^boda\s+(de\s+)?/i, "").trim() || name;
    const extra = F.replace(/^a pagar\s*/i, "").replace(/^[\d.]+\s*€\s*/, "").replace(/^\((.*)\)$/, "$1").trim();
    out.push({
      key: keyOf(fecha, pareja), fecha, pareja, tipo, lugar: txt(r[6]),
      reserva: txt(r[3]), pack: E, apagarTxt: F, apagar, total,
      nota: extra.length > 2 ? extra : "",
      paid: isGreen(bg(r[5])) || apagar === 0,
      video: !H ? "" : /no hay v[ií]deo|^no$/i.test(H) ? "no" : "si", videoTxt: H, extras: txt(r[8]),
    });
  }
  return out.sort((a, b) => (a.fecha < b.fecha ? -1 : 1));
}
