// Kleine Helfer, die alle Teile des Dashboards benutzen.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const eur = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const num = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });
export const fmtEur = (v) => (v == null ? "–" : eur.format(v));
export const fmtNum = (v) => (v == null ? "–" : num.format(v));
export const pct = (v, digits = 1) => (v == null ? "–" : `${(v * 100).toLocaleString("de-DE", { maximumFractionDigits: digits, minimumFractionDigits: digits })} %`);
export const count = (n, one, many) => `${n.toLocaleString("de-DE")} ${n === 1 ? one : many}`;

export function ago(iso) {
  if (!iso) return "–";
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 0) {
    const m = Math.round(-diff / 60);
    return m < 60 ? `in ${m} Min.` : `in ${Math.round(m / 60)} Std.`;
  }
  if (diff < 60) return "gerade eben";
  if (diff < 3600) return `vor ${Math.round(diff / 60)} Min.`;
  if (diff < 86400) return `vor ${Math.round(diff / 3600)} Std.`;
  const d = Math.round(diff / 86400);
  return d === 1 ? "gestern" : `vor ${d} Tagen`;
}
export const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("de-DE", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "–");
export const fmtDay = (iso) => (iso ? new Date(iso).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit", year: "numeric" }) : "–");
/** „heute, 13:34“, „morgen, 06:00“, sonst „24.12., 09:09“ */
export function fmtWhen(iso) {
  if (!iso) return "–";
  const d = new Date(iso), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const word = { "-1": "gestern", 0: "heute", 1: "morgen" }[Math.round((day(d) - day(new Date())) / 86400e3)];
  return `${word || d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}, ${d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" })}`;
}
export const fmtSize = (n) => (n == null ? "" : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`);

// ------------------------------------------------------------------ Symbole (Strichstärke wie SF Symbols)
const PATHS = {
  star: '<path d="m12 3.4 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9L6.6 20l1.1-6L3.3 9.8l6-.9z"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  external: '<path d="M13.5 4.5h6v6M19.5 4.5l-8.5 8.5M17.5 13.5v4.5a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8A1.5 1.5 0 0 1 6 6.5h4.5"/>',
  home: '<path d="M3.5 10.8 12 4l8.5 6.8M5.5 9.5V19a1 1 0 0 0 1 1H10v-5.5h4V20h3.5a1 1 0 0 0 1-1V9.5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  mail: '<rect x="3" y="5.5" width="18" height="13" rx="2.5"/><path d="m3.8 7.5 7.1 5.3a1.9 1.9 0 0 0 2.2 0l7.1-5.3"/>',
  question: '<path d="M8.8 9.2a3.2 3.2 0 1 1 4.9 2.7c-1 .7-1.7 1.3-1.7 2.6M12 18v.1"/>',
  alert: '<path d="M12 6.5v7M12 17.5v.1"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  near: '<path d="M5 18 18 5M9 5h9v9"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/>',
  folder: '<path d="M3 7.5A2 2 0 0 1 5 5.5h4l2 2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3"/>',
};
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;

// ------------------------------------------------------------------ Darstellung eines Angebots (Liste, Übersicht, Details)
export const placeOf = (it) => it.municipality || it.city || "Ort unbekannt";
export const realPhoto = (url) => !!url && !/placeholder/i.test(url);       // manche Portale liefern ein „kein Foto“-Bild
export const photoHtml = (it) => `<span class="photo">${icon("home")}${realPhoto(it.image_url) ? `<img src="${esc(it.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>`;
/** Stichwörter aus dem Inserat stehen klein in den Einstellungen: „nießbrauch“ → „Nießbrauch“, „zum ausbau“ → „zum Ausbau“ */
export const keyword = (w) => ({ niessbrauch: "Nießbrauch", "zum ausbau": "zum Ausbau" }[w] || (/ |bedürftig$|^unausgebaut$/.test(w) ? w : w[0].toUpperCase() + w.slice(1)));

/** Wie weit die Miete die Kosten deckt: Farbe, Prozent und ein Satz dazu. */
export function coverOf(it, nearFrom = 0.8) {
  const qc = it.quickcheck;
  if (!qc || qc.ratio == null) return { cls: "none", percent: null, label: "Keine Miete bekannt" };
  if (qc.passes) return { cls: "pass", percent: Math.round(qc.ratio * 100), label: "Rechnung geht auf" };
  const percent = Math.floor(qc.ratio * 100), why = (qc.blocked_by || [])[0];
  if (qc.math_passes) return { cls: "near", percent, label: why ? `Erst klären: ${keyword(why)}` : "Erst klären" };
  return { cls: qc.ratio >= nearFrom ? "near" : "low", percent, label: qc.break_even_price ? `Geht auf bis ${fmtEur(qc.break_even_price)}` : "Rechnung geht nicht auf" };
}
export const meterHtml = (c) => `<i class="meter"><i style="width:${Math.min(100, c.percent || 0)}%"></i></i>`;

/** Nur zeichnen, wenn sich etwas geändert hat: Bilder flackern nicht und nichts springt beim Lesen. */
export function setHtml(el, html) {
  if (el.shownHtml === html) return false;
  el.shownHtml = html;
  el.innerHTML = html;
  return true;
}

let toastTimer;
/** Kurze Meldung unten. action: { label, run } für einen Knopf wie „Rückgängig“. */
export function toast(msg, ms = 2600, action = null) {
  const el = $("#toast");
  el.textContent = msg;
  if (action) {
    const b = Object.assign(document.createElement("button"), { textContent: action.label });
    b.onclick = () => { el.classList.remove("show"); action.run(); };
    el.append(b);
  }
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), Math.max(ms, String(msg).length * 55));
}

export const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
