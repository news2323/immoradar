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
/** Für etwas, das noch kommt: „heute ab 12:49 Uhr“, „am 31.12. um 04:07 Uhr“ */
export function fmtNext(iso, word) {
  const [day, time] = fmtWhen(iso).split(", ");
  return `${/^\d/.test(day) ? `am ${day}` : day} ${word} ${time} Uhr`;
}
export const fmtSize = (n) => (n == null ? "" : n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1).replace(".", ",")} MB`);

/** „215.000“, „215000“ und „4,5“ verstehen. null: keine Zahl. */
export function numberOf(text) {
  const t = String(text ?? "").replace(/[\s€%]/g, ""), x = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) ? t.replace(/\./g, "").replace(",", ".") : t.replace(",", "."));
  return t && Number.isFinite(x) && x >= 0 ? x : null;
}

// ------------------------------------------------------------------ Symbole (Strichstärke wie SF Symbols)
const PATHS = {
  star: '<path d="m12 3.4 2.7 5.5 6 .9-4.4 4.2 1.1 6-5.4-2.9L6.6 20l1.1-6L3.3 9.8l6-.9z"/>',
  close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  home: '<path d="M3.5 10.8 12 4l8.5 6.8M5.5 9.5V19a1 1 0 0 0 1 1H10v-5.5h4V20h3.5a1 1 0 0 0 1-1V9.5"/>',
  chevron: '<path d="m9 5 7 7-7 7"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  save: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M5 20h14"/>',
  open: '<path d="M13.5 4.5h6v6M19.2 4.8 11 13M18 13.8v3.7a2 2 0 0 1-2 2H6.5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h3.7"/>',
  reload: '<path d="M19.5 12a7.500 7.500 0 1 1-2.200-5.300L19.500 9M19.500 4.500V9H15"/>',
  folder: '<path d="M3 7.5A2 2 0 0 1 5 5.5h4l2 2h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
};
export const lineHtml = (k, v, strong = false) => `<div class="line ${strong ? "strong" : ""}"><span>${k}</span><b>${v}</b></div>`;
export const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${PATHS[name]}</svg>`;
export const chevron = `<span class="chev">${icon("chevron")}</span>`;

// ------------------------------------------------------------------ Darstellung eines Angebots (Liste, Übersicht, Details)
export const placeOf = (it) => it.municipality || it.city || "Ort unbekannt";
export const isNew = (it) => Date.now() - new Date(it.first_seen).getTime() < 86400e3;
export const realPhoto = (url) => !!url && !/placeholder/i.test(url);       // manche Portale liefern ein „kein Foto“-Bild
/** Stichwörter aus dem Inserat stehen klein in den Einstellungen: „rohbau“ → „Rohbau“ */
export const keyword = (w) => (/bedürftig$/.test(w) ? w : w[0].toUpperCase() + w.slice(1));
/** Zustand des Inserats, wenn es nicht (mehr) in der normalen Liste steht. */
const OFF = { active: "", aussortiert: "aussortiert", gefiltert: "passt nicht mehr zur Suche", archiv: "passt nicht mehr zur Suche" };
export const offState = (status) => OFF[status] ?? "nicht mehr verfügbar";
/** Manche Portale melden nur neue Angebote. Ob ein gemerktes noch online ist, weiß dann niemand sicher, nur wann es zuletzt dabei war. */
export const lastSeen = (it) => (it.gemerkt && it.status === "active" && Date.now() - new Date(it.last_seen) > 4 * 86400e3 ? `Zuletzt gesehen am ${fmtDay(it.last_seen)}` : "");

/** Zwangsversteigerung: „14. Januar 2027, 8:45 Uhr“ */
export const auctionWhen = (it) => { const d = new Date(it.auction_at); return `${d.toLocaleDateString("de-DE", { day: "numeric", month: "long", year: "numeric" })}, ${d.toLocaleTimeString("de-DE", { hour: "numeric", minute: "2-digit" })} Uhr`; };
/** Wie viele Wohnungen ein ganzes Haus hat. „etwa“, wenn es nicht im Inserat steht, sondern aus der Fläche geschätzt ist. */
export const unitsText = (it) => { const qc = it.quickcheck || {}, n = it.units || qc.units; return it.property_type === "mehrfamilienhaus" && n ? `${!it.units && qc.units_assumed ? "etwa " : ""}${count(n, "Wohnung", "Wohnungen")}` : ""; };

/** Wie weit die Miete die Kosten deckt: Farbe, Prozent und ein Satz dazu. */
export function coverOf(it, nearFrom = 0.8) {
  const qc = it.quickcheck;
  if (!qc || qc.ratio == null) return { cls: "none", percent: null, label: !qc && it.need_sqm ? `Rechnet sich ab etwa ${fmtNum(it.need_sqm)} m² Wohnfläche` : "Keine Miete bekannt" };
  const percent = qc.passes ? Math.round(qc.ratio * 100) : Math.floor(qc.ratio * 100), label = `Miete deckt ${percent} % der Kosten`;
  if (qc.passes) return { cls: "pass", percent, label: qc.rent_high ? `${label}, hohe Miete` : label };
  return { cls: qc.ratio >= nearFrom ? "near" : "low", percent, label };
}

export const shownOffers = new Map();       // Kennung → Angebot, für Klicks auf eine Zeile
export const names = { sources: {}, one: "Wohnung", many: "Wohnungen" };          // Portale und wonach gesucht wird, füllt app.js
export const signed = (v) => `${v < 0 ? "−" : "+"} ${fmtEur(Math.abs(v))}`;
export const capital = (t) => t[0].toUpperCase() + t.slice(1);

/** Woher die Miete in der Rechnung kommt. */
export const rentKind = (qc) => (qc.rent_basis_kind === "ist" ? (qc.rent_own ? "selbst eingetragen" : qc.rent_unclear ? "kalt oder warm?" : qc.rent_high ? "sehr hoch" : "laut Inserat") : qc.rent_basis_kind ? (qc.rent_estimated_from_neighbour ? "geschätzt" : "Mietspiegel") : "unbekannt");

/** Überschriften der Spalten. Mit sort lässt sich nach Preis und Rechnung sortieren. */
export function offersHead(sort) {
  const by = (keys, label, title = "") => { const on = keys.includes(sort); return `<button data-sort="${keys.join(" ")}" class="${on ? "on" : ""} ${sort === "preis_ab" ? "down" : ""}" title="${title || "Danach sortieren"}">${label}</button>`; };
  const hint = "Miete minus Zins, Tilgung und Rücklage";
  return `<div class="offers-head"><span></span><span>${names.one}</span>${sort ? by(["preis_auf", "preis_ab"], "Preis") : "<span>Preis</span>"}<span>Kaltmiete</span>${sort ? by(["beste"], "Überschuss im Monat", `${hint}. Danach sortieren`) : `<span title="${hint}">Überschuss im Monat</span>`}<span></span></div>`;
}

/** Zeile für ein Angebot: Bild, Ort und Titel, Preis, Miete, Ergebnis der Rechnung und die Knöpfe. */
export function offerHtml(it, nearFrom) {
  shownOffers.set(it.uid, it);
  const c = coverOf(it, nearFrom), qc = it.quickcheck || {}, fav = !!it.gemerkt, off = offState(it.status), out = it.status === "aussortiert";
  const kind = { mehrfamilienhaus: "Mehrfamilienhaus", haus: "Haus" }[it.property_type], noArea = it.need_sqm && qc.ratio == null;       // Versteigerung ohne Wohnfläche
  const facts = [it.living_area && `${fmtNum(it.living_area)} m²`, unitsText(it) || (it.rooms && `${fmtNum(it.rooms)} Zimmer`), it.rented == null ? "" : it.rented ? "vermietet" : "frei", names.sources[it.source]].filter(Boolean).join(" · ");
  const tags = [off && ["gone", capital(off)], it.auction_at && ["auction", `Versteigerung ${new Date(it.auction_at).toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })}`], kind && ["", kind], !off && isNew(it) && ["new", "Neu"], it.price_dropped && it.previous_price && ["good", "Preis gesenkt"], ["kontaktiert", "besichtigt"].includes(it.user_status) && ["", capital(it.user_status)], lastSeen(it) && ["", lastSeen(it)]].filter(Boolean);
  return `<article class="offer ${off ? (out ? "" : "off") : c.cls}" data-uid="${esc(it.uid)}" tabindex="0">
    <span class="photo">${icon("home")}${realPhoto(it.image_url) ? `<img src="${esc(it.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}</span>
    <div class="offer-main">
      <div class="offer-place"><b>${esc(placeOf(it))}</b>${tags.map(([cls, text]) => `<span class="tag ${cls}">${text}</span>`).join("")}</div>
      <div class="offer-title" title="${esc(it.title || "")}">${esc(it.title || "Ohne Titel")}</div>
      <div class="offer-facts">${out ? `<span class="why">${esc(it.out_reason)}</span>` : esc(facts)}</div>
    </div>
    <div class="offer-num price" data-label="Preis"><b>${fmtEur(it.price)}</b><small>${[it.price_per_sqm && `${fmtEur(it.price_per_sqm)}/m²`, it.price_note].filter(Boolean).map(esc).join(" · ")}</small></div>
    <div class="offer-num rent" data-label="Kaltmiete"><b>${fmtEur(qc.rent_basis)}</b><small class="${qc.rent_high ? "why" : ""}">${noArea ? "Fläche fehlt" : rentKind(qc)}</small></div>
    <div class="offer-num calc" data-label="${noArea ? "Rechnung" : "Überschuss / Monat"}"><b>${noArea ? `ab ${fmtNum(it.need_sqm)} m²` : qc.gap_month == null ? "–" : signed(qc.gap_month)}</b><small>${noArea ? "geht es auf" : c.percent == null ? "nicht berechenbar" : `<span>Miete </span>deckt ${c.percent} %`}</small></div>
    <div class="offer-tools">
      <button class="icon-btn star ${fav ? "on" : ""}" data-act="fav" aria-pressed="${fav}" aria-label="Merken" title="${fav ? "Von der Merkliste nehmen" : "Merken"}">${icon("star")}</button>
      <button class="icon-btn" data-act="hide" aria-label="Verwerfen" title="Verwerfen">${icon("close")}</button>
      ${it.url ? `<a class="icon-btn out" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" aria-label="Inserat öffnen" title="Inserat öffnen">${icon("open")}</a>` : ""}
    </div>
  </article>`;
}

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

/** Weckt den Helfer in Chrome (nur am Mac), damit er nicht erst beim nächsten Nachsehen anfängt. */
export function wakeHelper(id) {
  try { chrome.runtime.sendMessage(id, { art: "los" }, () => void chrome.runtime.lastError); } catch (_) { /* nicht da */ }
}

/** Text kopieren, auch wenn er noch zusammengestellt wird: Safari erlaubt es nur direkt beim Klick. Rückgabe: hat es geklappt? */
export async function copyText(text) {
  const later = Promise.resolve(text);
  try { await navigator.clipboard.write([new ClipboardItem({ "text/plain": later.then((t) => new Blob([t], { type: "text/plain" })) })]); return true; } catch (_) { /* älterer Browser */ }
  try { await navigator.clipboard.writeText(await later); return true; } catch (_) { return false; }
}

export const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, "0")).join("");
