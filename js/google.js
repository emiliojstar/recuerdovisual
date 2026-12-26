import { CONFIG } from "./config.js";

const K_TOKEN = "rv_token";      // {access_token, expires_at}
const K_STATE = "rv_state";
const K_HINT = "rv_hint";        // email usado, para login_hint
const K_SID = "rv_sid";          // sesión larga guardada en el servidor (Cloudflare)

const redirectUri = () => location.origin + location.pathname;

function rand() {
  const a = new Uint8Array(16); crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, "0")).join("");
}

export function loadToken() {
  try {
    const t = JSON.parse(localStorage.getItem(K_TOKEN) || "null");
    if (t && t.expires_at > Date.now() + 30000) return t.access_token;
  } catch {}
  return null;
}

export function hasEverLoggedIn() { return !!localStorage.getItem(K_HINT); }

function saveToken(access_token, expires_in) {
  const exp = Date.now() + (parseInt(expires_in || 3600, 10) - 60) * 1000;
  localStorage.setItem(K_TOKEN, JSON.stringify({ access_token, expires_at: exp }));
}

async function worker(path, body) {
  const r = await fetch(CONFIG.AUTH_URL + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, data };
}

export function startLogin() {
  const state = rand();
  localStorage.setItem(K_STATE, state);
  const p = new URLSearchParams({
    client_id: CONFIG.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: CONFIG.SCOPES.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    state,
    prompt: "select_account consent",
  });
  location.href = "https://accounts.google.com/o/oauth2/v2/auth?" + p;
}

// Procesa el regreso desde Google (?code=...). Devuelve null si no hay regreso, o {ok, error?}
export async function handleRedirect() {
  const q = new URLSearchParams(location.search);
  if (!q.has("code") && !q.has("error")) return null;
  const code = q.get("code"), err = q.get("error"), state = q.get("state");
  history.replaceState(null, "", location.pathname);
  if (state !== localStorage.getItem(K_STATE)) return { ok: false, error: "state" };
  localStorage.removeItem(K_STATE);
  if (err) return { ok: false, error: err };
  try {
    const r = await worker("/exchange", { code });
    if (!r.ok) return { ok: false, error: r.data.error || "exchange" };
    localStorage.setItem(K_SID, r.data.sid);
    saveToken(r.data.access_token, r.data.expires_in);
    return { ok: true };
  } catch { return { ok: false, error: "network" }; }
}

let refreshing = null;
// Devuelve un token válido: el guardado o uno nuevo pedido al servidor. null si hay que entrar de nuevo.
export async function ensureToken(force = false) {
  if (!force) { const t = loadToken(); if (t) return t; }
  const sid = localStorage.getItem(K_SID);
  if (!sid) return null;
  if (!refreshing) refreshing = (async () => {
    try {
      const r = await worker("/refresh", { sid });
      if (r.ok) { saveToken(r.data.access_token, r.data.expires_in); return r.data.access_token; }
      if (r.status === 401 || r.status === 400) { localStorage.removeItem(K_SID); localStorage.removeItem(K_TOKEN); }
    } catch {}
    return null;
  })().finally(() => { refreshing = null; });
  return refreshing;
}

export function rememberEmail(email) { if (email) localStorage.setItem(K_HINT, email); }
export function logout() {
  const sid = localStorage.getItem(K_SID);
  localStorage.removeItem(K_TOKEN); localStorage.removeItem(K_SID);
  if (sid) worker("/logout", { sid }).catch(() => {});
}

export class AuthError extends Error {}

async function api(url, opts = {}) {
  let token = await ensureToken();
  if (!token) throw new AuthError("no-token");
  const call = t => fetch(url, { ...opts, headers: { Authorization: "Bearer " + t, "Content-Type": "application/json", ...(opts.headers || {}) } });
  let r = await call(token);
  if (r.status === 401) {
    localStorage.removeItem(K_TOKEN);
    token = await ensureToken(true);
    if (!token) throw new AuthError("expired");
    r = await call(token);
    if (r.status === 401) { localStorage.removeItem(K_TOKEN); throw new AuthError("expired"); }
  }
  if (r.status === 204) return null;
  if (opts.raw) { if (!r.ok) throw new Error("Error " + r.status); return r.text(); }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((data.error && data.error.message) || "Error " + r.status);
  return data;
}

const CAL = "https://www.googleapis.com/calendar/v3";
const DRV = "https://www.googleapis.com/drive/v3";

export const calendarList = async () => (await api(`${CAL}/users/me/calendarList?minAccessRole=reader`)).items || [];

export async function listEvents(calId, timeMin, timeMax, q) {
  const p = new URLSearchParams({
    timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(),
    singleEvents: "true", orderBy: "startTime", maxResults: "250",
  });
  if (q) p.set("q", q);
  return (await api(`${CAL}/calendars/${encodeURIComponent(calId)}/events?${p}`)).items || [];
}
export const createEvent = (calId, body) =>
  api(`${CAL}/calendars/${encodeURIComponent(calId)}/events`, { method: "POST", body: JSON.stringify(body) });
export const updateEvent = (calId, id, body) =>
  api(`${CAL}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(body) });
export const deleteEvent = (calId, id) =>
  api(`${CAL}/calendars/${encodeURIComponent(calId)}/events/${encodeURIComponent(id)}`, { method: "DELETE" });

const FIELDS = "nextPageToken,files(id,name,mimeType,modifiedTime,webViewLink,shortcutDetails)";
const base = { fields: FIELDS, pageSize: "100", supportsAllDrives: "true", includeItemsFromAllDrives: "true", orderBy: "folder,name" };

function qEsc(s) { return s.replace(/\\/g, "\\\\").replace(/'/g, "\\'"); }

export async function driveList(folderId) {
  const q = folderId === "shared" ? "sharedWithMe = true and trashed = false" : `'${qEsc(folderId)}' in parents and trashed = false`;
  const p = new URLSearchParams({ ...base, q });
  return (await api(`${DRV}/files?${p}`)).files || [];
}
export async function driveSearch(text) {
  const t = qEsc(text);
  const p = new URLSearchParams({ ...base, orderBy: "modifiedTime desc", q: `(name contains '${t}' or fullText contains '${t}') and trashed = false` });
  return (await api(`${DRV}/files?${p}`)).files || [];
}
export const driveFolderName = async (id) =>
  (await api(`${DRV}/files/${encodeURIComponent(id)}?fields=id,name,parents&supportsAllDrives=true`));

// ---- Hoja de datos (ideas y tareas): solo toca el archivo que crea la propia app (scope drive.file)
const SHEETS = "https://sheets.googleapis.com/v4/spreadsheets";
export const SHEET_NAME = "Recuerdo Visual - Datos de la app";
export const TABS = {
  Ideas: ["id", "titulo", "descripcion", "estado", "etiqueta", "autor", "fecha"],
  Tareas: ["id", "titulo", "responsable", "limite", "hecha", "creada"],
  Config: ["clave", "valor"],
  Entregas: ["id", "clave", "pareja", "fecha", "fotos", "video", "nota"],
};

export async function findOrCreateSheet() {
  const p = new URLSearchParams({
    q: `name = '${SHEET_NAME}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
    fields: "files(id,name)", pageSize: "5",
  });
  const found = (await api(`${DRV}/files?${p}`)).files || [];
  if (found.length) { await ensureTabs(found[0].id); return found[0].id; }
  const created = await api(SHEETS, {
    method: "POST",
    body: JSON.stringify({
      properties: { title: SHEET_NAME, locale: "es_ES", timeZone: CONFIG.TIMEZONE },
      sheets: Object.keys(TABS).map(t => ({ properties: { title: t } })),
    }),
  });
  const id = created.spreadsheetId;
  await api(`${SHEETS}/${id}/values:batchUpdate`, {
    method: "POST",
    body: JSON.stringify({
      valueInputOption: "RAW",
      data: Object.entries(TABS).map(([t, cols]) => ({ range: `${t}!A1`, values: [cols] })),
    }),
  });
  await api(`${SHEETS}/${id}/values/Config!A2:B3?valueInputOption=RAW`, {
    method: "PUT", body: JSON.stringify({ values: [["persona1", "Marina"], ["persona2", ""]] }),
  });
  return id;
}

// Añade a una hoja ya existente las pestañas nuevas (p. ej. Entregas) sin tocar lo que hay
async function ensureTabs(id) {
  const r = await api(`${SHEETS}/${id}?fields=sheets.properties.title`);
  const have = new Set((r.sheets || []).map(s => s.properties.title));
  const missing = Object.keys(TABS).filter(t => !have.has(t));
  if (!missing.length) return;
  await api(`${SHEETS}/${id}:batchUpdate`, { method: "POST", body: JSON.stringify({ requests: missing.map(t => ({ addSheet: { properties: { title: t } } })) }) });
  await api(`${SHEETS}/${id}/values:batchUpdate`, { method: "POST", body: JSON.stringify({ valueInputOption: "RAW", data: missing.map(t => ({ range: `${t}!A1`, values: [TABS[t]] })) }) });
}

export async function readTab(sheetId, tab) {
  const r = await api(`${SHEETS}/${sheetId}/values/${tab}!A1:Z2000`);
  const rows = r.values || [];
  const head = TABS[tab];
  return rows.slice(1).map((row, i) => {
    const o = { _row: i + 2 };
    head.forEach((h, j) => (o[h] = row[j] || ""));
    return o;
  }).filter(o => o.id || o.titulo || o.clave);
}
export const appendRow = (sheetId, tab, obj) =>
  api(`${SHEETS}/${sheetId}/values/${tab}!A1:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`, {
    method: "POST", body: JSON.stringify({ values: [TABS[tab].map(h => obj[h] ?? "")] }),
  });
export const updateRow = (sheetId, tab, row, obj) =>
  api(`${SHEETS}/${sheetId}/values/${tab}!A${row}?valueInputOption=RAW`, {
    method: "PUT", body: JSON.stringify({ values: [TABS[tab].map(h => obj[h] ?? "")] }),
  });
export async function clearRow(sheetId, tab, row) {
  await api(`${SHEETS}/${sheetId}/values/${tab}!A${row}:Z${row}:clear`, { method: "POST", body: "{}" });
}
export const driveRecent = async () => {
  const p = new URLSearchParams({
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)", pageSize: "8",
    orderBy: "viewedByMeTime desc", q: "trashed = false and mimeType != 'application/vnd.google-apps.folder' and viewedByMeTime != null",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  });
  return (await api(`${DRV}/files?${p}`)).files || [];
};
export async function driveContratos() {
  const p = new URLSearchParams({
    fields: "files(id,name,mimeType,createdTime,modifiedTime,webViewLink,parents)", pageSize: "200", orderBy: "createdTime desc",
    q: "name contains 'contrato' and trashed = false and mimeType != 'application/vnd.google-apps.folder'",
    supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  });
  return (await api(`${DRV}/files?${p}`)).files || [];
}

// ---- Excel de la empresa "BODAS CONTRATADAS": solo lectura (scope drive.readonly)
export async function findBodasFile() {
  const p = new URLSearchParams({
    q: `name = '${qEsc(CONFIG.BODAS_FILE_NAME)}' and mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`,
    fields: "files(id,name,webViewLink,modifiedTime)", pageSize: "5", supportsAllDrives: "true", includeItemsFromAllDrives: "true",
  });
  return ((await api(`${DRV}/files?${p}`)).files || [])[0] || null;
}
export async function readBodasGrid(id) {
  const p = new URLSearchParams({ includeGridData: "true", fields: "sheets(properties(title),data(rowData(values(formattedValue,effectiveValue,effectiveFormat/backgroundColor))))" });
  const r = await api(`${SHEETS}/${encodeURIComponent(id)}?${p}`);
  return (r.sheets && r.sheets[0] && r.sheets[0].data && r.sheets[0].data[0] && r.sheets[0].data[0].rowData) || [];
}

// Añade a la lista los calendarios compartidos de la empresa si todavía no están
export async function addSharedCalendars(list) {
  const have = new Set(list.map(c => c.id)); let added = false;
  for (const id of CONFIG.EXTRA_CALENDARS || []) {
    if (have.has(id)) continue;
    try { await api(`${CAL}/users/me/calendarList`, { method: "POST", body: JSON.stringify({ id }) }); added = true; }
    catch (e) { if (e instanceof AuthError) throw e; }
  }
  return added;
}

// Contratos firmados: todos los archivos de la carpeta, agrupados por su subcarpeta (el año)
const FOLDER = "application/vnd.google-apps.folder";
async function findFolder(name) {
  const p = new URLSearchParams({ q: `name = '${qEsc(name)}' and mimeType = '${FOLDER}' and trashed = false`, fields: "files(id,name)", pageSize: "5", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
  return ((await api(`${DRV}/files?${p}`)).files || [])[0] || null;
}
async function walkFolder(id, group, depth, out) {
  const p = new URLSearchParams({ q: `'${qEsc(id)}' in parents and trashed = false`, fields: "files(id,name,mimeType,createdTime,modifiedTime,webViewLink,thumbnailLink)", pageSize: "500", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
  const kids = (await api(`${DRV}/files?${p}`)).files || [];
  await Promise.all(kids.map(k => k.mimeType === FOLDER ? (depth < 3 ? walkFolder(k.id, depth === 0 ? k.name : group, depth + 1, out) : null) : out.push({ ...k, _group: group || "Sin año" })));
}
export async function driveContractsSigned() {
  const [root, tpl] = await Promise.all([findFolder(CONFIG.CONTRACTS_FOLDER), findFolder(CONFIG.TEMPLATES_FOLDER).catch(() => null)]);
  if (!root) return null;
  const out = [];
  await Promise.all([walkFolder(root.id, "", 0, out), tpl ? walkFolder(tpl.id, "Plantillas", 1, out) : null]);
  return out;
}

// Fichas de las bodas (docs por año) e ideas de reels (un doc): se leen exportando a HTML, solo lectura
const GDOC = "application/vnd.google-apps.document";
export const exportHtml = id => api(`${DRV}/files/${encodeURIComponent(id)}/export?mimeType=text%2Fhtml`, { raw: true });
async function kids(id) {
  const p = new URLSearchParams({ q: `'${qEsc(id)}' in parents and trashed = false`, fields: "files(id,name,mimeType,modifiedTime,webViewLink)", pageSize: "500", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
  return (await api(`${DRV}/files?${p}`)).files || [];
}
export async function driveFichas() {
  const root = await findFolder(CONFIG.INFO_FOLDER); if (!root) return null;
  const y0 = new Date().getFullYear();
  const years = (await kids(root.id)).filter(k => k.mimeType === FOLDER && /^20\d\d$/.test(k.name) && +k.name >= y0);
  return (await Promise.all(years.map(y => kids(y.id)))).flat().filter(k => k.mimeType === GDOC);
}
export async function ideasDoc() {
  const p = new URLSearchParams({ q: `name = '${qEsc(CONFIG.IDEAS_DOC)}' and mimeType = '${GDOC}' and trashed = false`, fields: "files(id,name,modifiedTime,webViewLink)", pageSize: "3", supportsAllDrives: "true", includeItemsFromAllDrives: "true" });
  const f = ((await api(`${DRV}/files?${p}`)).files || [])[0]; if (!f) return null;
  return { file: f, html: await exportHtml(f.id) };
}

// ---- Creativos oficiales (carpeta existente, solo lectura) e Inspiración (carpeta propia de la app) ----
export async function driveCreativos() {
  const root = await findFolder(CONFIG.CREATIVOS_FOLDER); if (!root) return null;
  const out = []; await walkFolder(root.id, "", 0, out);
  return out.filter(f => /^(image|video)\//.test(f.mimeType));
}
export async function imgBlobUrl(id) {
  const token = await ensureToken(); if (!token) throw new AuthError("no-token");
  const r = await fetch(`${DRV}/files/${encodeURIComponent(id)}?alt=media`, { headers: { Authorization: "Bearer " + token } });
  if (!r.ok) throw new Error("Error " + r.status);
  return URL.createObjectURL(await r.blob());
}
async function insFolder(create) {
  let f = await findFolder(CONFIG.INSPIRACION_FOLDER);
  if (!f && create) f = await api(`${DRV}/files?fields=id,name`, { method: "POST", body: JSON.stringify({ name: CONFIG.INSPIRACION_FOLDER, mimeType: FOLDER }) });
  return f;
}
export async function insList() {
  const f = await insFolder(false); if (!f) return [];
  const p = new URLSearchParams({ q: `'${qEsc(f.id)}' in parents and trashed = false`, fields: "files(id,name,mimeType,createdTime,webViewLink,thumbnailLink,appProperties)", pageSize: "500", orderBy: "createdTime desc" });
  return ((await api(`${DRV}/files?${p}`)).files || []);
}
export async function insUpload(blob, name, etiqueta) {
  const f = await insFolder(true), token = await ensureToken(); if (!token) throw new AuthError("no-token");
  const meta = { name, parents: [f.id], appProperties: { etiqueta: etiqueta || "" } }, b = "rvb" + Date.now();
  const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${b}\r\nContent-Type: ${blob.type || "image/jpeg"}\r\n\r\n`, blob, `\r\n--${b}--`]);
  const r = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,createdTime,webViewLink,thumbnailLink,appProperties", { method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "multipart/related; boundary=" + b }, body });
  const d = await r.json().catch(() => ({})); if (!r.ok) throw new Error((d.error && d.error.message) || "Error " + r.status);
  return d;
}
export const insTrash = id => api(`${DRV}/files/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify({ trashed: true }) });
