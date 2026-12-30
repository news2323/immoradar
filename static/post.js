// E-Mails und Unterlagen: Seiten „Anfragen“ (Entwürfe und Gesendetes) und „Unterlagen“, Dateiansicht, beides auch im Angebot.
import { $, $$, esc, fmtEur, fmtNum, fmtDay, fmtSize, fmtWhen, ago, count, icon, chevron, isNew, setHtml, toast, randomId, wakeHelper, offState, placeOf } from "./util.js?v=98885a948b";
import { CLOUD, api, macState, uploadFile, fileUrl } from "./cloud.js?v=98885a948b";

let app = {};           // Funktionen aus app.js: openDrawer, closeDrawer, refreshStats, setView, setSub
const later = () => (CLOUD ? (macState().on ? "Wird in den nächsten Minuten übernommen" : "Wird übernommen, sobald der Mac wieder an ist") : "Gespeichert");
export const factsOf = (it) => [it.municipality || it.city, it.living_area && `${fmtNum(it.living_area)} m²`, it.price && fmtEur(it.price)].filter(Boolean).join(" · ");
const patch = (path, body) => api(path, { method: "PATCH", body: JSON.stringify(body) });

// ------------------------------------------------------------------ Unterlagen eines Objekts
let kinds = [];
export const useKinds = (list) => { kinds = list; };
export const kindLabel = (key) => kinds.find((k) => k.key === key)?.label || key;
const VIEWABLE = ["application/pdf", "image/jpeg", "image/png"];
const extOf = (name) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] || "?").toUpperCase();
const EXT_TONE = { PDF: "red", DOC: "blue", DOCX: "blue", ODT: "blue", RTF: "blue", TXT: "gray", XLS: "green", XLSX: "green", ODS: "green", CSV: "green" };
export const docIcon = (name) => `<span class="doc-icon ${EXT_TONE[extOf(name)] || "indigo"}" aria-hidden="true">${esc(extOf(name).slice(0, 4))}</span>`;
const useful = (docs) => docs.filter((d) => d.kind !== "aussortiert");
const files = (n) => count(n, "Datei", "Dateien");

/** „14 Dateien zu 4 Objekten.“ */
export function documentSummary(items) {
  const n = items.map((it) => useful(it.documents).length).filter(Boolean);
  return n.length ? `${files(n.reduce((a, b) => a + b, 0))} zu ${n.length} ${n.length === 1 ? "Objekt" : "Objekten"}.` : "Noch keine Dateien.";
}

/** Was auf der Checkliste steht. Bei ganzen Häusern und Versteigerungen sind es andere Unterlagen als bei Wohnungen. */
const wantedKinds = (it) => kinds.filter((k) => (it.auction_at ? k.auction : ["haus", "mehrfamilienhaus"].includes(it.property_type) ? k.house : k.wanted));

/** Die wichtigen Unterlagen: was ist da, was fehlt noch? */
function checklistHtml(it, docs) {
  return `<div class="checks">${wantedKinds(it).map((k) => {
    const mine = docs.filter((d) => d.kind === k.key), years = [...new Set(mine.map((d) => d.year).filter(Boolean))].sort().join(", ");
    return `<span class="check-item ${mine.length ? "ok" : ""}" title="${mine.length ? "ist da" : "fehlt noch"}"><i role="img" aria-label="${mine.length ? "ist da" : "fehlt noch"}">${mine.length ? icon("check") : ""}</i><span>${esc(k.label)}${years ? ` <small>${years}</small>` : ""}</span></span>`;
  }).join("")}</div>`;
}

function docHtml(d) {
  const info = [d.year, d.pages && count(d.pages, "Seite", "Seiten"), fmtSize(d.size), fmtDay(d.added_at), d.message_id ? "" : d.added_by && `von ${d.added_by}`].filter(Boolean).join(" · ");
  const note = d.pending ? "Wird noch übernommen" : d.online === -1 ? "Liegt nicht mehr im Ordner" : d.online === -2 ? "Bis zur Zuordnung nur auf diesem Mac" : CLOUD && !d.online ? "Wird gerade hochgeladen" : "";
  return `<div class="doc" data-doc="${esc(d.id)}">
    <button class="doc-open" data-doc-act="open">${docIcon(d.name)}<span class="row-main"><span class="row-title">${esc(d.name)}</span><span class="row-sub">${note ? `<i>${note}</i> · ` : ""}${esc(info)}</span></span></button>
    <select class="plain" data-doc-act="kind" aria-label="Art der Unterlage" title="Art ändern" ${d.pending ? "disabled" : ""}>${kinds.map((k) => `<option value="${k.key}" ${k.key === d.kind ? "selected" : ""}>${esc(k.label)}</option>`).join("")}</select>
    <button class="icon-btn" data-doc-act="save" title="Herunterladen" aria-label="Herunterladen">${icon("save")}</button>
    ${CLOUD ? "" : `<button class="icon-btn" data-doc-act="finder" title="Im Finder zeigen" aria-label="Im Finder zeigen">${icon("folder")}</button>`}
  </div>`;
}

/** note: was unter einer Datei noch stehen soll */
export function docsHtml(it, docs, note = () => "") {
  const sorted = kinds.flatMap((k) => docs.filter((d) => d.kind === k.key));
  return `<div class="docs" data-docs="${esc(it.uid)}">
    ${checklistHtml(it, docs)}
    ${sorted.length ? `<div class="doc-rows">${sorted.map((d) => docHtml(d) + note(d)).join("")}</div>` : `<p class="hint">Noch keine Dateien. ${it.auction_at ? "Ladet hier das Gutachten aus dem ZVG-Portal hoch." : "Anhänge aus Antworten erscheinen hier von selbst."}</p>`}
    <label class="btn small doc-add"><input type="file" multiple hidden accept=".pdf,.jpg,.jpeg,.png,.heic,.tif,.tiff,.zip,.doc,.docx,.xls,.xlsx,.odt,.ods,.rtf,.txt,.csv"><span>Datei hinzufügen</span></label>
  </div>`;
}

const known = new Map();        // Kennung → Unterlage, für Klicks
export const remember = (docs) => docs.forEach((d) => known.set(d.id, d));

async function saveDoc(doc) {
  const url = await fileUrl(doc, true);
  const a = Object.assign(document.createElement("a"), { href: url, download: doc.name });
  document.body.append(a);
  a.click();
  a.remove();
  if (url.startsWith("blob:")) setTimeout(() => URL.revokeObjectURL(url), 60e3);
}

let viewerUrl = null;
export function closeViewer() {
  const v = $("#viewer");
  if (v.hidden) return false;
  v.hidden = true;
  $("#viewer-body").innerHTML = "";
  if (viewerUrl?.startsWith("blob:")) URL.revokeObjectURL(viewerUrl);
  viewerUrl = null;
  return true;
}

/** page: Bei PDFs gleich diese Seite zeigen */
export async function openDoc(doc, page = 0) {
  if (!VIEWABLE.includes(doc.mime)) { await saveDoc(doc); toast("Diese Datei lässt sich nicht im Browser anzeigen und wurde heruntergeladen"); return; }
  $("#viewer-name").textContent = doc.name;
  $("#viewer-body").innerHTML = '<p class="viewer-wait">Wird geladen …</p>';
  $("#viewer").hidden = false;
  $("#viewer-save").onclick = () => saveDoc(doc).catch((e) => toast(e.message));
  try {
    const url = await fileUrl(doc);
    if ($("#viewer").hidden || $("#viewer-name").textContent !== doc.name) return;
    viewerUrl = url;
    const el = document.createElement(doc.mime === "application/pdf" ? "iframe" : "img");
    el.src = page && el.tagName === "IFRAME" ? `${url}#page=${page}` : url;
    if (el.tagName === "IFRAME") el.title = doc.name; else el.alt = doc.name;
    $("#viewer-body").replaceChildren(el);
  } catch (e) { $("#viewer-body").innerHTML = `<p class="viewer-wait">${esc(e.message)}</p>`; }
}

/** Klicks, Auswahl und Datei-Upload in allen Listen von Unterlagen. */
export function bindDocs(root, reload) {
  root.addEventListener("click", async (e) => {
    const act = e.target.closest("button[data-doc-act]")?.dataset.docAct;
    const doc = known.get(e.target.closest("[data-doc]")?.dataset.doc);
    if (!act || !doc) return;
    e.stopPropagation();
    try {
      if (act === "open") await openDoc(doc);
      else if (act === "save") await saveDoc(doc);
      else if (act === "finder") await api("/api/documents/open-folder", { method: "POST", body: JSON.stringify({ doc: doc.id }) });
    } catch (err) { toast(err.message); }
  });
  root.addEventListener("change", async (e) => {
    if (e.target.dataset.docAct === "kind") {
      const doc = known.get(e.target.closest("[data-doc]").dataset.doc);
      try { await patch(`/api/documents/${doc.id}`, { kind: e.target.value }); toast(`Verschoben nach „${kindLabel(e.target.value)}“`); } catch (err) { toast(err.message); }
      reload();
    } else if (e.target.type === "file") {
      const uid = e.target.closest("[data-docs]").dataset.docs, label = e.target.nextElementSibling;
      let ok = 0;
      e.target.disabled = true;
      for (const f of [...e.target.files]) {
        label.textContent = `${f.name} wird gespeichert …`;
        try { await uploadFile(uid, f, (x) => { label.textContent = `${f.name}: ${Math.round(x * 100)} %`; }); ok += 1; } catch (err) { toast(err.message, 5000); await new Promise((r) => setTimeout(r, 1500)); }
      }
      if (ok) toast(CLOUD ? later() : `${files(ok)} gespeichert und einsortiert`);
      reload();
    }
  });
}

// ------------------------------------------------------------------ Seite „Anfragen“
export const INQ = { beantwortet: ["Beantwortet", "ok"], offen: ["Ohne Antwort", "warn"], unzustellbar: ["Nicht zustellbar", "err"], erledigt: ["Erledigt", "idle"],
  braucht_dich: ["Zu erledigen", "warn"], fehler: ["Nicht gesendet", "err"], unterwegs: ["Wird gesendet", "busy"], wartet: ["Wird ausgefüllt", "busy"] };
const CHOICES = ["beantwortet", "offen", "erledigt"];           // das darf man selbst einstellen
/** Ist raus. Was erst halb fertig ist (offenes Formular, unterbrochene Mail), steht noch bei den Entwürfen. */
export const isSent = (it) => !it.form_state || it.form_state === "gesendet";
const fits = (it, filter) => (filter === "entwuerfe" ? !isSent(it) || !!it.reply_draft : isSent(it) && (filter === "gesendet" || it.shown_state === filter));
const MSG_KIND = { antwort: "Antwort", automatisch: "Automatische Antwort", unzustellbar: "Nicht zustellbar", eigene: "Eure Mail" };
// replies und edits: was jemand tippt und noch nicht gesendet oder gespeichert hat
const inq = { items: [], entwuerfe: [], filter: "", open: null, tab: "mails", replies: new Map(), edits: new Map(), ids: new Map(), hidden: [] };
try { inq.hidden = JSON.parse(localStorage.getItem("immo_fehler_weg") || "[]"); } catch (_) { /* egal */ }
export const openErrors = (errors) => (errors || []).filter((f) => !inq.hidden.includes(f.id));
/** Zu welcher Seite eine fehlgeschlagene Änderung gehört. */
export const errorPage = (f) => ({ bewertung: "bewertung", suche: "suche", suchlauf: "suche", kontakt: "versand" }[f.art] || "anfragen");
const errorsHtml = (errors) => errors.map((f) => `<div class="notice err"><div><b>Nicht ausgeführt${f.person ? ` (${esc(f.person)}, ${ago(f.at)})` : ""}:</b> ${esc(f.note)}${f.title ? ` – ${esc(f.title)}` : ""}${f.text ? `<details><summary class="link">Text anzeigen</summary><p>${esc(f.text)}</p></details>` : ""}</div><button class="btn small" data-hide="${esc(f.id)}">Verstanden</button></div>`).join("");
/** Für die Einstellungen: was dort nicht geklappt hat. */
export async function showErrors(box, ...kinds) {
  const { fehler } = await api("/api/inquiries");
  setHtml(box, errorsHtml(openErrors(fehler).filter((f) => kinds.includes(f.art))));
}
const wide = () => $(".main").clientWidth > 1000;      // Liste und Inhalt nebeneinander, wie in styles.css

let shown = "";
/** Holt den neuesten Stand. Rückgabe: Hat sich etwas geändert? */
async function fetchInquiries() {
  const r = await api("/api/inquiries"), now = JSON.stringify([r.items, r.entwuerfe, r.fehler, r.helfer?.verbunden]), changed = now !== shown;
  Object.assign(inq, r);
  kinds = r.arten;
  shown = now;
  for (const uid of inq.edits.keys()) if (!r.entwuerfe.some((d) => d.uid === uid)) inq.edits.delete(uid);      // inzwischen gesendet oder verworfen
  return changed;
}

/** Für Seiten, die nur wissen wollen, ob es zu einem Angebot schon eine Anfrage gibt. */
export const knowInquiries = () => (shown ? null : fetchInquiries());

/** always=false: nur neu zeichnen, wenn es etwas Neues gibt. */
export async function loadInquiries(always = true) {
  try {
    if ((await fetchInquiries()) || always) renderInquiries();
    watchHelper();
  } catch (e) { $("#post").className = "post none"; $("#inq-list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`; throw e; }
}

/** Solange ein Formular in Chrome offen ist oder die Adresse noch gesucht wird, den Stand alle paar Sekunden zeigen. */
let watching;
function watchHelper() {
  clearTimeout(watching);
  if (CLOUD || !(openDraft()?.sucht || inq.items.some((i) => ["wartet", "laeuft", "braucht_dich", "sendet"].includes(i.form_state)))) return;
  watching = setTimeout(() => {
    if ($("#view-anfragen").hidden) return;
    if (document.hidden || isWriting()) watchHelper(); else loadInquiries(false).then(app.refreshStats).catch(() => {});
  }, 2500);
}

/** „3 Entwürfe liegen bereit. 2 von 5 Anbietern haben geantwortet.“ */
export function inquirySummary({ items, entwuerfe }) {
  const ready = entwuerfe.length + items.filter((i) => fits(i, "entwuerfe")).length, sent = items.filter((i) => isSent(i) && !i.pending);
  const n = sent.length, k = sent.filter((i) => i.messages.some((m) => m.kind === "antwort")).length;
  const replies = !n ? (ready ? "" : "Noch niemand angeschrieben.") : n === 1 ? (k ? "Der Anbieter hat geantwortet." : "Ein Anbieter ist angeschrieben.")
    : k ? `${k} von ${n} Anbietern ${k === 1 ? "hat" : "haben"} geantwortet.` : `${n} Anbieter sind angeschrieben.`;
  return [ready ? `${count(ready, "Entwurf liegt", "Entwürfe liegen")} bereit.` : "", replies].filter(Boolean).join(" ");
}

export const lastOf = (it) => it.messages[it.messages.length - 1]?.received_at || it.sent_at;
const emptyReply = () => `Guten Tag,\n\n\n\n${inq.signatur}`;
const toText = (it) => (it.channel === "formular" ? `über das Kontaktformular${it.portal ? ` von ${it.portal}` : ""}` : `an ${it.email}`);
const sendLater = () => (macState().on ? "Wird in den nächsten Minuten gesendet" : "Wird gesendet, sobald der Mac wieder an ist");
/** Tippt hier gerade jemand? Dann wird nichts neu gezeichnet. */
export function isWriting() {
  const el = document.activeElement;
  return el?.id === "reply-text" ? inq.replies.has(inq.open) : !!el?.matches("#inq-detail .draft :is(input, textarea), #inq-detail .mail-form input");
}

function mailHtml(m, it) {
  const out = m.kind === "eigene" || m.first;
  const docs = it.documents.filter((d) => d.message_id && d.message_id === m.message_id);
  const rest = m.kind === "eigene" ? m.attachments || [] : [];
  const who = m.first ? toText(it) + (isSent(it) && it.sent_by ? `, ${it.pending ? "" : "gesendet "}von ${it.sent_by}` : "") : out ? (m.written_by ? `geschrieben von ${m.written_by}` : `an ${it.email}`) : m.sender;
  const others = inq.items.filter((x) => x.uid !== it.uid);
  return `<article class="mail ${out ? "out" : ""}">
    <header><span><b>${m.first ? "Anfrage" : MSG_KIND[m.kind]}</b><span class="row-sub">${esc(who)}</span></span>
      <time>${m.pending || (m.first && it.pending) ? `<i>${macState().on ? "wird gleich gesendet" : "wird gesendet, sobald der Mac an ist"}</i>` : m.first && !isSent(it) ? (it.form_state === "unklar" ? "nicht bestätigt" : "noch nicht gesendet") : fmtWhen(m.received_at)}</time></header>
    ${m.subject ? `<div class="mail-subject">${esc(m.subject)}</div>` : ""}
    <div class="desc">${esc(m.body || "")}</div>
    ${docs.length || rest.length ? `<div class="mail-files">${docs.map((d) => `<span data-doc="${esc(d.id)}"><button class="file-chip" data-doc-act="open">${docIcon(d.name)}<span>${esc(d.name)}</span></button></span>`).join("")}${rest.map((n) => `<span class="file-chip">${docIcon(n)}<span>${esc(n)}</span></span>`).join("")}</div>` : ""}
    ${m.links?.length ? `<div class="hint-box"><b>Download-Link in der Mail.</b> Er wird nicht automatisch geöffnet. Lade die Dateien selbst herunter und füge sie unter „Unterlagen“ hinzu:
      ${m.links.filter((l) => /^https?:\/\//i.test(l.url)).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${esc(l.host)}</a>`).join(", ")}</div>` : ""}
    ${m.skipped?.length ? `<p class="hint">Nicht gespeichert: ${esc(m.skipped.join("; "))}</p>` : ""}
    ${m.spam ? '<div class="hint-box"><b>Lag im Spam-Ordner.</b> Öffne Anhänge und Links nur, wenn du den Absender kennst.</div>' : ""}
    ${m.unsure ? `<div class="hint-box"><b>Gehört diese Mail zu diesem Objekt?</b> ${m.unsure === 2 ? "Sie nennt den Ort und klingt nach einer Antwort, aber weder Nummer noch Titel. Bis du sie zuordnest, ist sie nur hier auf dem Mac zu sehen." : "Sicher zuordnen ließ sie sich nicht."}
      <div class="actions wrap"><button class="btn btn-primary small" data-assign="${esc(it.uid)}" data-message="${esc(m.message_id)}">Ja, passt</button>
      ${others.length ? `<select data-move="${esc(m.message_id)}" aria-label="Anderem Objekt zuordnen"><option value="">Anderes Objekt …</option>${others.map((x) => `<option value="${esc(x.uid)}">${esc(x.title)}</option>`).join("")}</select>` : ""}<button class="btn small" data-dismiss="${esc(m.message_id)}">Zu keinem</button></div></div>` : ""}
  </article>`;
}

function rowHtml(it) {
  const [label, cls] = INQ[it.shown_state], docs = useful(it.documents).length, d = it.reply_draft, reply = d && inq.filter === "entwuerfe";
  const note = inq.replies.has(it.uid) ? "nicht gespeichert" : d?.pending ? "wird übernommen" : "";
  return `<button class="inq-row ${it.uid === inq.open ? "on" : ""} ${it.unseen ? "unread" : ""}" data-uid="${esc(it.uid)}">
    <span class="inq-top"><span class="inq-title">${it.unseen ? '<i class="unread-dot" title="Ungelesen"></i>' : ""}${esc(it.title)}</span>${reply ? `<span class="tag">Antwort</span>` : ""}<time>${ago(reply ? d.changed_at : lastOf(it))}</time></span>
    <span class="row-sub">${esc(factsOf(it))}${offState(it.listing_status) ? ` · ${offState(it.listing_status)}` : ""}</span>
    <span class="row-sub">${reply ? esc([note, `an ${it.reply_address}`].filter(Boolean).join(" · ")) : `<span class="status ${cls}">${label}</span>${docs ? ` · ${files(docs)}` : ""}${d || note ? ` · Antwort ${note || "als Entwurf"}` : ""}`}</span>
  </button>`;
}

/** Angefangen, aber noch nicht sicher raus: was los ist und was man tun kann. */
function askHtml(it) {
  if (isSent(it)) return "";
  const mail = it.channel === "mail", helper = !CLOUD && inq.helfer?.verbunden, button = (how, label, main) => `<button class="btn ${main ? "btn-primary" : ""}" data-form="${how}">${label}</button>`;
  const gone = !!offState(it.listing_status);         // dann gibt es auch keinen Entwurf mehr
  const back = button("abbrechen", gone ? "Entfernen" : "Zurück zu den Entwürfen"), done = button("gesendet", "Habe ich gesendet");
  const again = (label) => (helper ? button("nochmal", label, true) : copyLink(it));
  const [title, text, buttons] = {
    wartet: ["Das Formular wird geöffnet", helper || CLOUD ? "Der Helfer öffnet gleich das Inserat in Chrome und füllt das Formular aus." : "Der Helfer meldet sich gerade nicht. Ist Chrome offen?", back],
    laeuft: ["Das Formular wird ausgefüllt", "Der Helfer arbeitet gerade in Chrome.", ""],
    sendet: ["Die Anfrage wird gesendet", "Der Helfer wartet auf die Bestätigung des Portals.", ""],
    unklar: [mail ? "Ist die E-Mail raus?" : "Ist die Anfrage angekommen?", `${it.form_note || ""}${mail ? "" : " Sieh beim Portal oder in deinem Postfach nach, ob eine Bestätigung da ist."}`, button("gesendet", "Ja, ist raus", true) + button("abbrechen", gone ? "Nein, entfernen" : "Nein, zurück zu den Entwürfen")],
    braucht_dich: CLOUD ? ["Das Formular ist am Mac offen", `Dort steht: „${it.form_note || ""}“ Du kannst die Anfrage auch selbst im Inserat stellen und hier abhaken.`, copyLink(it) + done + back]
      : ["Jetzt bist du dran", it.form_note || "", done + (helper ? button("nochmal", "Formular noch einmal öffnen") : copyLink(it, false)) + back],
    fehler: ["Das hat nicht geklappt", it.form_note || "", again("Nochmal versuchen") + done + back],
  }[it.form_state] || ["", "", ""];
  return title ? `<div class="ask"><h3>${title}</h3><p>${esc(text)}</p>${buttons ? `<div class="actions wrap">${buttons}</div>` : ""}</div>` : "";
}

// ------------------------------------------------------------------ Antwort an den Anbieter
const openItem = () => inq.items.find((x) => x.uid === inq.open);
const savedReply = (it) => it.reply_draft?.body ?? "";
/** Was im Antwortfeld steht, auch ungespeichert. basis: der gespeicherte Entwurf, auf dem es aufbaut, leer = keiner. */
const replyOf = (it) => inq.replies.get(it.uid) ?? { text: savedReply(it) || emptyReply(), basis: savedReply(it) };
/** Seit jemand hier tippt, ist der gespeicherte Entwurf ein anderer oder weg. */
const replyMoved = (it) => inq.replies.has(it.uid) && replyOf(it).basis !== savedReply(it);
const canAnswer = (it) => isSent(it) && !it.pending && !!it.reply_address;
const replyButton = (act, label, cls = "", off = false) => `<button type="button" class="btn ${cls}" data-reply="${act}" ${off ? "disabled" : ""}>${label}</button>`;
const replyHint = () => `Geht genau so raus, im Namen von ${esc(inq.signatur.split("\n")[1] || "")} und im selben E-Mail-Verlauf.`;

const composerHtml = (it) => (canAnswer(it) ? `<div class="composer"><label for="reply-text">Antwort an <b>${esc(it.reply_address)}</b></label>
      <textarea id="reply-text" rows="9" maxlength="20000">${esc(replyOf(it).text)}</textarea>
      <div class="actions"><span class="hint">${replyHint()}</span><span class="actions">${replyButton("speichern", "Als Entwurf speichern")}${replyButton("senden", "Antwort senden", "btn-primary")}</span></div></div>`
  : it.pending || !isSent(it) ? "" : '<p class="hint after">Sobald der Anbieter per E-Mail antwortet, steht das hier und ihr könnt zurückschreiben.</p>');

/** Gespeicherter Entwurf: steht oben, sieht aus wie der einer Anfrage. */
function replyHtml(it) {
  const d = it.reply_draft, moved = replyMoved(it);
  if (!canAnswer(it) || (!d && !moved)) return "";
  const newer = d && it.messages.filter((m) => ["antwort", "eigene"].includes(m.kind) && new Date(m.received_at) > new Date(d.changed_at)).pop();
  const title = !d ? "Der Entwurf ist inzwischen gesendet oder verworfen" : d.changed_by === inq.ich ? "Hier liegt inzwischen ein anderer Entwurf" : `${esc(d.changed_by)} hat inzwischen einen anderen Entwurf gespeichert`;
  return `<section class="reply"><div class="draft-bar">${replyButton("senden", "Antwort senden", "btn-primary", moved)}${replyButton("speichern", "Speichern", "", moved || !inq.replies.has(it.uid))}${d ? replyButton("verwerfen", "Verwerfen", "quiet", moved) : ""}</div>
    ${moved ? `<div class="ask"><h3>${title}</h3><p>Was du geschrieben hast, ist noch nicht gespeichert.</p><div class="actions wrap">${replyButton("fassung", d ? "Gespeicherten Entwurf ansehen" : "Meinen Text verwerfen")}${replyButton("behalten", "Meinen Text behalten")}</div></div>` : ""}
    ${newer ? `<p class="caution"><b>Vorsicht:</b> Nach diesem Entwurf ${newer.kind === "eigene" ? "ist schon eine Antwort rausgegangen. Prüfe, ob es ihn noch braucht." : "kam noch eine Mail vom Anbieter. Prüfe, ob er noch passt."}</p>` : ""}
    <div class="draft"><div class="to"><span>An</span><b>${esc(it.reply_address)}</b></div>
      <textarea id="reply-text" maxlength="20000" aria-label="Text der Antwort">${esc(replyOf(it).text)}</textarea></div>
    <p class="hint after">${replyHint()}${d ? ` Gespeichert von ${esc(d.changed_by)}, ${fmtWhen(d.changed_at)}.` : ""}</p>
    <h3 class="thread">Bisherige E-Mails, neueste zuerst</h3></section>`;
}

function stateSelect(it) {
  if (!isSent(it) || it.pending) return `<span class="status ${INQ[it.shown_state][1]}">${INQ[it.shown_state][0]}</span>`;
  const own = [...(CHOICES.includes(it.shown_state) ? [] : [it.shown_state]), ...CHOICES];
  return `<select data-state aria-label="Status der Anfrage" title="Status ändern">${[...own.map((k) => [k, INQ[k][0]]), ["auto", "Automatisch erkennen"]].map(([k, l]) => `<option value="${k}" ${it.shown_state === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
}

const headHtml = (it) => `<button class="back" data-back>${icon("chevron")}Zurück</button>
      <h2>${esc(it.title)}</h2>
      <p class="row-sub">${esc(factsOf(it))} · <button class="link" data-open-listing>Zum Objekt</button>${it.url ? ` · <a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a>` : ""}</p>`;

function detailHtml(it) {
  const mails = [{ first: true, kind: "eigene", received_at: it.sent_at, subject: it.subject, body: it.body }, ...it.messages];
  const reply = replyHtml(it), list = mails.map((m) => mailHtml(m, it));
  const tab = (key, label, n) => `<button class="seg ${inq.tab === key ? "on" : ""}" role="tab" aria-selected="${inq.tab === key}" data-tab="${key}">${label}<small>${n}</small></button>`;
  return `<div class="inq-head">${headHtml(it)}
      <div class="inq-tools">
        <div class="segments" role="tablist">${tab("mails", "E-Mails", mails.length)}${tab("docs", "Unterlagen", useful(it.documents).length)}</div>
        ${stateSelect(it)}
      </div>
    </div>
    ${inq.tab === "docs" ? docsHtml(it, it.documents) : `${askHtml(it)}${reply}<div class="mails">${(reply ? list.reverse() : list).join("")}</div>${reply ? "" : composerHtml(it)}`}`;
}

// ------------------------------------------------------------------ Entwürfe
const openDraft = () => inq.entwuerfe.find((d) => d.uid === inq.open);
/** Was gerade im Entwurf steht, auch wenn es noch nicht gespeichert ist. basis: der Stand, auf dem das aufbaut. */
function typedOf(d) {
  const e = inq.edits.get(d.uid);         // kam die Adresse erst nach dem Tippen dazu, gilt sie
  return e ? { ...e, email: e.email || d.email } : { email: d.email, subject: d.subject, body: d.body, basis: d.changed_at };
}
/** Der andere hat den Entwurf geändert, während hier noch etwas Ungespeichertes steht. */
const clashes = (d) => inq.edits.has(d.uid) && !!d.changed_by && d.changed_by !== inq.ich && typedOf(d).basis !== d.changed_at;
const wayOf = (d) => (d.email ? "mail" : "form");
/** Per E-Mail oder über das Portal? Nur zu sehen, wenn beides geht. */
const waysHtml = (d) => (d.texts && (d.known || d.email) ? `<div class="inq-tools"><div class="segments" role="group" aria-label="Weg der Anfrage">${[["mail", "Per E-Mail"], ["form", `Über ${esc(d.portal)}`]]
  .map(([k, label]) => `<button class="seg ${wayOf(d) === k ? "on" : ""}" data-way="${k}" aria-pressed="${wayOf(d) === k}">${label}</button>`).join("")}</div></div>` : "");
/** Was zu tun ist, wenn die Anfrage nicht per E-Mail geht. */
function formNote(d, helper) {
  const why = d.known ? "" : d.sucht ? "ImmoRadar sieht gerade nach, ob im Inserat eine E-Mail-Adresse steht." : "Eine E-Mail-Adresse ist nicht bekannt.";
  const where = d.portal ? `Die Anfrage geht über das Kontaktformular von ${esc(d.portal)}.` : "Die Anfrage stellst du auf der Seite des Inserats.";
  const how = helper ? "Der Helfer füllt es in Chrome aus, auf Senden klickst du dort selbst." : "Füg den Text dort ein, klick auf Senden und hak die Anfrage hier ab.";
  const mail = helper || d.source === "kleinanzeigen" ? "" : `Fragt es nach deiner E-Mail-Adresse, nimm <b>${esc(inq.absender.email)}</b>, damit die Antwort hier ankommt.`;
  return `<div class="draft-note"><p>${[why, where, how, mail, esc(d.hint)].filter(Boolean).join(" ")}</p>
      ${d.known ? "" : '<form class="mail-form"><input name="email" type="email" required pattern=".+@.+[.].+" placeholder="E-Mail des Anbieters, falls du sie kennst" aria-label="E-Mail des Anbieters" autocomplete="off"><button class="btn">Übernehmen</button></form>'}</div>`;
}
const copyLink = (it, main = true) => (it.url ? `<a class="btn ${main ? "btn-primary" : ""}" data-copy-text href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Text kopieren und Inserat öffnen</a>`
  : `<button type="button" class="btn ${main ? "btn-primary" : ""}" data-copy-text>Text kopieren</button>`);

function draftRow(d) {
  const covers = d.check_ratio && Math[d.check_pass ? "round" : "floor"](d.check_ratio * 100);
  const note = inq.edits.has(d.uid) ? "nicht gespeichert" : d.pending ? "wird übernommen" : d.original ? `geändert von ${d.changed_by}` : "";
  return `<button class="inq-row ${d.uid === inq.open ? "on" : ""}" data-uid="${esc(d.uid)}">
    <span class="inq-top"><span class="inq-title">${esc(d.title)}</span>${isNew(d) ? '<span class="tag new">Neu</span>' : ""}${d.gemerkt ? '<span class="tag">Gemerkt</span>' : ""}${covers ? `<small class="${d.check_pass ? "pass" : ""}" title="So viel der Kosten deckt die Miete">${covers} %</small>` : ""}</span>
    <span class="row-sub">${esc(factsOf(d))}</span>
    <span class="row-sub">${d.body ? `${note ? `${esc(note)} · ` : ""}${esc(d.email ? `an ${d.email}` : `über ${d.portal || "das Inserat"}`)}` : "wird vorbereitet"}</span>
  </button>`;
}

/** Entwurf wie in einem Mailprogramm. Raus geht er nur mit „Senden“, genau so, wie er dasteht. */
function draftHtml(d) {
  const e = typedOf(d), clash = clashes(d), helper = !CLOUD && inq.helfer?.verbunden && d.portal, by = inq.absender.name;
  const button = (act, label, cls = "", off = false) => `<button type="button" class="btn ${cls}" data-draft="${act}" ${off ? "disabled" : ""}>${label}</button>`;
  if (!d.body) return `<div class="inq-head">${headHtml(d)}</div><p class="draft-note">Der Mac bereitet den Text vor. ${macState().on ? "Das dauert ein paar Minuten." : "Er ist gerade aus und macht das, sobald er wieder an ist."}</p>`;
  const main = d.email ? button("senden", "Senden", "btn-primary", clash) : (helper ? button("ausfuellen", "Formular ausfüllen", "btn-primary", clash) : copyLink(d)) + button("gesendet", "Habe ich gesendet");
  const changed = d.changed_by && (d.original || !d.created_by) ? `Geändert von ${d.changed_by}, ${fmtWhen(d.changed_at)}.` : d.created_by ? `Angelegt von ${d.created_by}.` : "";
  return `<div class="inq-head">${headHtml(d)}${waysHtml(d)}</div>
    <div class="draft-bar">${main}${button("speichern", "Speichern", "", !inq.edits.has(d.uid) || clash)}${d.email && !CLOUD ? button("test", "Testmail an mich") : ""}${button("verwerfen", "Verwerfen", "quiet")}</div>
    ${clash ? `<div class="ask"><h3>${esc(d.changed_by)} hat diesen Entwurf inzwischen geändert</h3><p>Was du geschrieben hast, ist noch nicht gespeichert.</p><div class="actions wrap">${button("fassung", `Fassung von ${esc(d.changed_by)} ansehen`)}${button("behalten", "Meine behalten")}</div></div>` : ""}
    ${d.caution ? `<p class="caution"><b>Vorsicht:</b> ${esc(d.caution)}</p>` : ""}
    ${d.email ? "" : formNote(d, helper)}
    <form class="draft" id="draft">
      ${d.email ? `<label><span>An</span><input name="email" type="email" required pattern=".+@.+[.].+" autocomplete="off" value="${esc(e.email)}"></label>
      <label><span>Betreff</span><input name="subject" required maxlength="300" autocomplete="off" value="${esc(e.subject)}"></label>` : ""}
      <textarea name="body" required maxlength="20000" aria-label="Text der Anfrage">${esc(e.body)}</textarea>
    </form>
    <p class="hint after">${d.email ? `Geht genau so raus, im Namen von ${esc(by)}. Die Antwort erscheint hier im Dashboard.` : ""} ${esc(changed)}${d.original ? ' <button class="link" data-draft="original">Ursprünglicher Text</button>' : ""}</p>`;
}

/** Das Textfeld ist so hoch wie sein Text. Neuere Browser können das von selbst (field-sizing). */
const fitText = (el) => { if (el && el.scrollHeight > el.clientHeight) el.style.height = `${el.scrollHeight + 2}px`; };

function typeDraft(el) {
  const d = openDraft(), before = inq.edits.has(d.uid), e = { ...typedOf(d), [el.name]: el.value };
  if (["email", "subject", "body"].every((k) => e[k] === d[k])) inq.edits.delete(d.uid); else inq.edits.set(d.uid, e);
  if (el.name === "body") fitText(el);
  if (before === inq.edits.has(d.uid)) return;
  $("#inq-detail [data-draft=speichern]").disabled = before;
  renderList();
}

/** Knöpfe am Entwurf. Nur „senden“ verschickt etwas an den Anbieter, und erst nach einer Rückfrage. */
async function draftAct(act, btn) {
  const d = openDraft(), e = typedOf(d), changed = inq.edits.has(d.uid), key = `senden ${d.uid}`;
  const post = (to, body) => api(`/api/inquiries/${encodeURIComponent(d.uid)}/${to}`, { method: "POST", body: JSON.stringify(body) });
  if (act === "original") { inq.edits.set(d.uid, { ...e, ...d.original }); renderInquiries(); return; }
  if (act === "fassung") { inq.edits.delete(d.uid); renderInquiries(); return; }
  if (act === "behalten") { inq.edits.set(d.uid, { ...e, basis: d.changed_at }); renderInquiries(); return; }
  if (act !== "verwerfen" && !$("#draft").reportValidity()) return;
  if (act === "senden" && !confirm(`Anfrage jetzt an ${e.email.trim()} senden?`)) return;
  if (act === "gesendet" && !confirm("Hast du die Anfrage im Formular schon abgeschickt? Dann steht sie ab jetzt unter „Gesendet“.")) return;
  if (act === "verwerfen" && changed && !confirm("Entwurf verwerfen? Was du daran geändert hast, geht verloren.")) return;
  const uids = shownUids(), at = uids.indexOf(d.uid), label = btn.textContent;
  btn.disabled = true;
  try {
    if (act === "test") {
      btn.textContent = "Wird gesendet …";
      const r = await post("test", e);
      toast(`Testmail an ${r.email} gesendet`);
      btn.disabled = false; btn.textContent = label;
      return;
    }
    if (act === "speichern") {
      await post("draft", { wie: "speichern", ...e });
      toast(CLOUD ? later() : "Entwurf gespeichert");
    } else if (act === "ausfuellen") {
      if (changed) await post("draft", { wie: "speichern", ...e });
      await post("fill");
      wakeHelper(inq.helfer.kennung);
      toast("Der Helfer öffnet das Inserat in Chrome", 4000);
    } else if (act === "senden") {
      btn.textContent = "Wird gesendet …";
      if (!inq.ids.has(key)) inq.ids.set(key, randomId());        // dieselbe Kennung bei einem zweiten Versuch
      const r = await post("send", { ...e, id: inq.ids.get(key) });
      inq.ids.delete(key);
      toast(CLOUD ? sendLater() : `Gesendet an ${r.email || e.email.trim()}`, 4000);
    } else {
      await post("draft", { wie: act, ...e });
      if (act === "gesendet") toast(CLOUD ? later() : "Steht jetzt unter „Gesendet“");
      else toast("Entwurf verworfen", 6000, { label: "Rückgängig", run: () => post("draft", { wie: "zurueck" }).then(() => loadInquiries(), (x) => toast(x.message)) });
    }
    inq.edits.delete(d.uid);
    if (["senden", "gesendet", "verwerfen"].includes(act)) inq.open = wide() ? uids[at + 1] || uids[at - 1] || null : null;       // gleich der nächste
  } catch (x) {
    if (!CLOUD) inq.ids.delete(key);
    toast(x.message, 6000);
  }
  await loadInquiries();
  app.refreshStats();
}

/** Adresse von Hand eingetragen: Ab dann geht die Anfrage per E-Mail raus. */
async function addAddress(form) {
  const d = openDraft();
  try {
    await api(`/api/inquiries/${encodeURIComponent(d.uid)}/draft`, { method: "POST", body: JSON.stringify({ wie: "speichern", ...typedOf(d), email: form.email.value }) });
    inq.edits.delete(d.uid);
    document.activeElement?.blur();
    toast(CLOUD ? later() : "Adresse übernommen. Es ist noch nichts gesendet.", 4000);
  } catch (e) { toast(e.message, 6000); }
  loadInquiries();
}

/** Anderer Weg, dieselbe Anfrage. Der vorbereitete Text passt sich an, ein selbst geschriebener bleibt. */
async function setWay(way) {
  const d = openDraft(), e = typedOf(d);
  if (way === wayOf(d)) return;
  const body = Object.values(d.texts).includes(e.body) ? d.texts[way] : e.body;
  try {
    await api(`/api/inquiries/${encodeURIComponent(d.uid)}/draft`, { method: "POST", body: JSON.stringify({ wie: "speichern", ...e, email: way === "mail" ? d.known : "", body }) });
    inq.edits.delete(d.uid);
  } catch (x) { toast(x.message, 6000); }
  loadInquiries();
}

/** Text in die Zwischenablage. Ohne Umweg über ein Versprechen, damit es fertig ist, bevor sich der neue Tab öffnet. */
function copyText(text) {
  const box = Object.assign(document.createElement("textarea"), { value: text });
  box.style.cssText = "position:fixed;opacity:0";
  document.body.append(box);
  box.select();
  const ok = document.execCommand("copy");
  box.remove();
  toast(ok ? "Text kopiert. Füg ihn im Formular ein." : "Kopieren ging nicht. Bitte markier den Text von Hand.", 5000);
}

// ------------------------------------------------------------------ Liste und Inhalt
const HOW = [["Entwurf", "Für jedes Angebot, bei dem die Rechnung aufgeht, und für alles auf der Merkliste liegt hier eine fertige Anfrage."],
  ["Senden", "Ihr lest sie, ändert sie bei Bedarf und schickt sie selbst ab. Von allein geht nichts raus."],
  ["Antworten", "Antworten und PDFs erscheinen hier von selbst. Ihr könnt beide direkt zurückschreiben."]];

const listed = () => inq.items.filter((i) => fits(i, inq.filter)).sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1));
const draftsShown = () => (inq.filter === "entwuerfe" ? inq.entwuerfe : []);
const shownUids = () => [...listed(), ...draftsShown()].map((x) => x.uid);

function renderList() {
  const rows = listed().map(rowHtml).join("") + draftsShown().map(draftRow).join("");
  $("#inq-list").innerHTML = rows || (inq.filter === "entwuerfe" ? '<div class="empty"><h3>Keine Entwürfe</h3>Sobald sich ein neues Angebot rechnet oder ihr euch eines merkt, liegt die Anfrage dafür hier bereit.</div>'
    : inq.items.some(isSent) ? '<div class="empty"><h3>Nichts in dieser Auswahl</h3></div>' : inq.entwuerfe.length || inq.items.length ? '<div class="empty"><h3>Noch nichts gesendet</h3>Die Entwürfe schickt ihr selbst ab, wenn sie passen.</div>'
    : `<div class="how"><h2>So läuft es ab</h2><ol>${HOW.map(([title, text]) => `<li><b>${title}</b><span>${text}</span></li>`).join("")}</ol></div>`);
}

function renderInquiries() {
  const n = (f) => inq.items.filter((i) => fits(i, f)).length, ready = n("entwuerfe") + inq.entwuerfe.length;
  if (!inq.filter) {         // zuerst das, was gerade ansteht, oder worauf jemand geklickt hat
    const it = inq.items.find((i) => i.uid === inq.open);
    inq.filter = it ? (fits(it, "entwuerfe") ? "entwuerfe" : "gesendet") : openDraft() || (ready && !inq.items.some((i) => i.unseen)) ? "entwuerfe" : "gesendet";
  }
  const pills = [["entwuerfe", "Entwürfe", ready], ["gesendet", "Gesendet", n("gesendet")], ...["beantwortet", "offen", "unzustellbar", "erledigt"].map((k) => [k, INQ[k][0], n(k)]).filter(([k, , x]) => x || k === inq.filter)];
  $("#inq-filter").hidden = !ready && !inq.items.length;
  setHtml($("#inq-filter"), pills.map(([k, l, x]) => `<button class="pill ${inq.filter === k ? "on" : ""}" data-filter="${k}" aria-pressed="${inq.filter === k}">${l}<small>${x}</small></button>`).join(""));
  app.setSub("anfragen", inquirySummary(inq));
  setHtml($("#inq-errors"), errorsHtml(openErrors(inq.fehler).filter((f) => errorPage(f) === "anfragen")));
  const uids = shownUids();
  $("#post").classList.toggle("none", !uids.length);
  if (!uids.includes(inq.open)) inq.open = null;
  if (!inq.open && uids.length && wide() && !inq.items.find((i) => i.uid === uids[0])?.unseen) inq.open = uids[0];
  renderList();
  renderDetail();
}

function renderDetail() {
  const d = openDraft(), it = d || inq.items.find((x) => x.uid === inq.open), box = $("#inq-detail"), tab = d ? "entwurf" : inq.tab;
  $("#post").classList.toggle("open", !!it);
  $$("#inq-list .inq-row").forEach((r) => r.classList.toggle("on", r.dataset.uid === inq.open));
  if (!it) { box.innerHTML = shownUids().length ? '<p class="hint">Wähle links ein Objekt aus.</p>' : ""; box.dataset.uid = ""; return; }
  if (!d) remember(it.documents);
  const old = $("#reply-text"), focus = old && document.activeElement === old ? [old.selectionStart, old.selectionEnd] : null;
  const same = box.dataset.uid === it.uid && box.dataset.tab === tab;
  box.innerHTML = d ? draftHtml(d) : detailHtml(it);
  Object.assign(box.dataset, { uid: it.uid, tab });
  fitText($("#inq-detail .draft textarea"));
  const top = $("#post").getBoundingClientRect().top - 72;
  if (!same && top < 0) window.scrollBy(0, top);           // beim Wechsel wieder an den Anfang
  if (focus && same && $("#reply-text")) { $("#reply-text").focus(); $("#reply-text").setSelectionRange(...focus); }
}

async function openInquiry(uid) {
  if (inq.open !== uid) inq.tab = "mails";
  inq.open = uid;
  const it = inq.items.find((x) => x.uid === uid);
  renderDetail();
  if (it?.unseen) {
    try { await patch(`/api/inquiries/${encodeURIComponent(uid)}`, { seen: true }); it.unseen = 0; renderInquiries(); app.refreshStats(); } catch (e) { toast(e.message); }
  }
}

export function showInquiry(uid) {
  Object.assign(inq, { filter: "", open: uid });        // welche Auswahl passt, zeigt sich nach dem Laden
  app.closeDrawer();
  app.setView("anfragen");
}

/** Lässt sich dem Anbieter zu diesem Angebot schon antworten? */
export const canReply = (uid) => inq.items.some((x) => x.uid === uid && x.reply_address && isSent(x) && !x.pending);

const postInquiry = (uid, to, body) => api(`/api/inquiries/${encodeURIComponent(uid)}/${to}`, { method: "POST", body: JSON.stringify(body) });

async function saveReply(it, text) {
  await postInquiry(it.uid, "reply-draft", { wie: "speichern", text, basis: savedReply(it) });
  inq.replies.delete(it.uid);
}

/** Fragen aus der Auswertung als Entwurf einer Antwort ablegen. Gesendet wird erst, wenn jemand auf Senden klickt. */
export async function prepareReply(uid, questions) {
  await fetchInquiries();
  const it = inq.items.find((x) => x.uid === uid);
  if ((it.reply_draft || inq.replies.has(uid)) && !confirm("Es gibt schon einen Entwurf für eine Antwort. Durch die Fragen ersetzen?")) return;
  await saveReply(it, `Guten Tag,\n\nvielen Dank für die Unterlagen. Dazu habe ich noch ein paar Fragen:\n\n${questions}\n\n${inq.signatur}`);
  showInquiry(uid);
  toast("Die Fragen liegen als Entwurf bereit. Lies sie durch, bevor du sendest.", 5000);
}

/** Ein Text aus einem Link (tun.js) wird zum Entwurf: zur Antwort, wenn die Anfrage schon raus ist, sonst zur Anfrage. */
export async function letterFor(offer, words) {
  await fetchInquiries();
  const same = (x) => x.uid === offer.uid || (!!offer.dupe_key && x.dupe_key === offer.dupe_key), it = inq.items.find(same), d = inq.entwuerfe.find(same);
  if (it && !canAnswer(it)) throw new Error(it.pending || !isSent(it) ? "Die Anfrage ist noch nicht sicher raus. Danach geht es" : "Der Anbieter hat noch nicht per E-Mail geantwortet. Bis dahin lässt sich ihm hier nicht schreiben");
  if (!it && !d?.body) throw new Error("Für dieses Angebot gibt es noch keinen Entwurf. Setz es auf die Merkliste, dann kommt er von selbst");
  const text = /gr(ü|ue)(ß|ss)e|gru(ß|ss)/i.test(words.trimEnd().split("\n").slice(-5).join("\n")) ? words : `${words}\n\n${inq.signatur}`;
  return {
    title: it ? "Antwort als Entwurf ablegen?" : "Anfrage so ändern?", text,
    replaces: it ? it.reply_draft?.changed_by : d.original ? d.changed_by : null, lost: inq.replies.has(it?.uid) || inq.edits.has(d?.uid),
    run: async () => {
      if (it) await saveReply(it, text);
      else { await postInquiry(d.uid, "draft", { wie: "speichern", email: d.email, subject: d.subject, body: text, basis: d.changed_at }); inq.edits.delete(d.uid); }
      showInquiry((it || d).uid);
      toast(CLOUD ? later() : "Liegt als Entwurf bereit. Es ist noch nichts gesendet.", 5000);
    },
  };
}

/** Was unter „Anfragen“ gerade offen ist, damit Claude weiß, welche Mail gemeint ist. */
export function openLetter() {
  const d = openDraft(), it = d || openItem();
  return it && { uid: it.uid, label: `${placeOf(it)}, ${fmtEur(it.price)}`, about: d ? "entwurf" : canAnswer(it) ? "antwort" : "angebot" };
}

export function showDrafts() {
  Object.assign(inq, { filter: "entwuerfe", open: null });
  app.setView("anfragen");
}

const FORM_DONE = { gesendet: "Steht jetzt unter „Gesendet“", nochmal: "Der Helfer öffnet das Inserat in Chrome", abbrechen: "Liegt wieder bei den Entwürfen" };
async function changeForm(it, how, btn) {
  btn.disabled = true;
  try {
    await api(`/api/inquiries/${encodeURIComponent(it.uid)}/formular`, { method: "POST", body: JSON.stringify({ wie: how }) });
    if (how === "nochmal") wakeHelper(inq.helfer?.kennung);
    toast(CLOUD ? later() : how === "abbrechen" && offState(it.listing_status) ? "Entfernt" : FORM_DONE[how], 4000);
  } catch (e) { toast(e.message, 6000); }
  await loadInquiries();
  app.refreshStats();
}

function typeReply(el) {
  const it = openItem(), before = inq.replies.has(it.uid), e = { ...replyOf(it), text: el.value };
  if (el.value === (savedReply(it) || emptyReply()) && !replyMoved(it)) inq.replies.delete(it.uid); else inq.replies.set(it.uid, e);
  if (el.closest(".draft")) fitText(el);
  if (before === inq.replies.has(it.uid)) return;
  if (it.reply_draft) $("#inq-detail [data-reply=speichern]").disabled = before;
  renderList();
}

/** Knöpfe an der Antwort. Nur „senden“ verschickt etwas an den Anbieter, und erst nach einer Rückfrage. */
async function replyAct(act, btn) {
  const it = openItem(), { uid, reply_draft: d } = it, e = replyOf(it), text = e.text.trim();
  if (act === "fassung") { inq.replies.delete(uid); renderInquiries(); return; }
  if (act === "behalten") { inq.replies.set(uid, { ...e, basis: savedReply(it) }); renderInquiries(); return; }
  if (act !== "verwerfen" && (text === emptyReply().trim() || text.length < 5)) { toast("Bitte erst deine Antwort schreiben"); $("#reply-text").focus(); return; }
  if (act === "senden" && !confirm(`Antwort jetzt an ${it.reply_address} senden?`)) return;
  if (act === "verwerfen" && inq.replies.has(uid) && !confirm("Entwurf verwerfen? Was du daran geändert hast, geht verloren.")) return;
  btn.disabled = true;
  try {
    if (act === "senden") {
      btn.textContent = "Wird gesendet …";
      if (!inq.ids.has(uid)) inq.ids.set(uid, randomId());        // dieselbe Kennung bei einem zweiten Versuch
      await postInquiry(uid, "reply", { text, basis: e.basis, id: inq.ids.get(uid) });
      inq.ids.delete(uid);
      toast(CLOUD ? sendLater() : "Antwort gesendet");
    } else if (act === "speichern") {
      await saveReply(it, text);
      toast(CLOUD ? later() : "Entwurf gespeichert");
    } else {
      await postInquiry(uid, "reply-draft", { wie: "verwerfen", basis: e.basis });
      toast("Entwurf verworfen", 6000, { label: "Rückgängig", run: () => postInquiry(uid, "reply-draft", { wie: "speichern", text: d.body, basis: "" }).then(() => loadInquiries(), (x) => toast(x.message)) });
    }
    inq.replies.delete(uid);
    if (act !== "speichern" || !d) $("#inq-detail").dataset.uid = "";        // Der Entwurf wechselt den Platz: wieder an den Anfang
  } catch (x) {
    if (!CLOUD) inq.ids.delete(uid);
    toast(x.message, 6000);
  }
  await loadInquiries();
  app.refreshStats();
}

// ------------------------------------------------------------------ Seite „Unterlagen“
const lib = { items: [], q: "", kind: "" };

export async function loadDocuments() {
  try {
    const r = await api("/api/documents");
    lib.items = r.items; kinds = r.arten; lib.folder = r.ordner;
    renderDocuments();
    return r.items;
  } catch (e) { $("#doc-list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`; throw e; }
}

/** Kurz, wie weit Claude mit diesen Unterlagen ist. */
function evalTag(it, n) {
  const a = it.auswertung;
  if (!a || !n) return "";
  if (a.stand === "laeuft") return '<span class="tag">Wird ausgewertet</span>';
  if (!a.am) return "";
  return a.neu ? `<span class="tag new">${count(a.neu, "neue Datei", "neue Dateien")}</span>` : a.kritisch ? `<span class="tag gone">${count(a.kritisch, "kritischer Punkt", "kritische Punkte")}</span>` : '<span class="tag good">Ausgewertet</span>';
}

function renderDocuments() {
  const all = lib.items.flatMap((i) => i.documents);
  remember(all);
  $("#doc-kind").innerHTML = `<option value="">Alle Arten (${all.length})</option>` + kinds.filter((k) => all.some((d) => d.kind === k.key)).map((k) => `<option value="${k.key}" ${lib.kind === k.key ? "selected" : ""}>${esc(k.label)} (${all.filter((d) => d.kind === k.key).length})</option>`).join("");
  const words = lib.q.toLowerCase().split(/\s+/).filter(Boolean), searching = !!(lib.kind || words.length);
  const hit = (...v) => { const hay = v.join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); };
  const items = lib.items.map((it) => {
    const docs = it.documents.filter((d) => (!lib.kind || d.kind === lib.kind) && hit(it.title, factsOf(it), d.name, kindLabel(d.kind), d.year || ""));
    return { ...it, docs };
  }).filter((it) => !searching || it.docs.length);
  $("#doc-bar").hidden = !all.length || !$("#doc-page").hidden;
  app.setSub("unterlagen", documentSummary(lib.items));
  $("#doc-list").innerHTML = items.map((it) => {
    const n = useful(it.documents).length, wanted = wantedKinds(it), there = wanted.filter((k) => it.documents.some((d) => d.kind === k.key)).length;
    return `<div class="object" data-uid="${esc(it.uid)}"><button class="object-row" data-open-object><span class="row-main"><span class="object-title">${esc(it.title)}</span><span class="row-sub">${esc(factsOf(it))}${it.sent_at ? ` · angefragt am ${fmtDay(it.sent_at)}` : ""}</span></span>
        ${evalTag(it, n)}<span class="row-side">${n ? `${files(n)}<br><small>${there} von ${wanted.length} wichtigen da</small>` : "Noch nichts da"}</span>${chevron}</button>
      ${searching ? `<div class="doc-rows">${it.docs.map(docHtml).join("")}</div>` : ""}</div>`;
  }).join("") || (lib.items.length ? '<div class="empty"><h3>Nichts gefunden</h3></div>'
    : '<div class="empty"><h3>Hier landet, was die Anbieter schicken.</h3>PDFs werden von selbst nach Objekt und Art sortiert.<br>Eigene Dateien könnt ihr in jedem Angebot hinzufügen.</div>');
}

// ------------------------------------------------------------------ Unterlagen im Angebot
export async function drawerDocs(offer) {
  const box = $("#drawer-docs"), { uid } = offer;
  if (!box) return;
  const r = await api("/api/documents");
  kinds = r.arten;
  const it = r.items.find((x) => x.uid === uid), docs = it?.documents || [];
  remember(docs);
  const right = useful(docs).length ? `<button class="link" data-open-object>${it.auswertung?.am ? "Zur Auswertung" : "Auswerten"}</button>` : it?.sent_at ? '<button class="link" data-open-mails>E-Mails ansehen</button>' : "";
  box.innerHTML = `<h3>Unterlagen${right}</h3>${docsHtml(offer, docs)}`;
  if (!box.dataset.bound) {
    box.dataset.bound = "1";
    bindDocs(box, () => { drawerDocs(offer).catch((e) => toast(e.message)); app.refreshStats(); });
    box.addEventListener("click", (e) => {
      if (e.target.closest("[data-open-mails]")) showInquiry(uid);
      if (e.target.closest("[data-open-object]")) app.showObject(uid);
    });
  }
}

// ------------------------------------------------------------------ Anfrage im Angebot
export async function inquiryPanel(it) {
  await fetchInquiries();
  const box = $("#inquiry"), same = (x) => x.uid === it.uid || (!!it.dupe_key && x.dupe_key === it.dupe_key);
  if (!box || box.dataset.uid !== it.uid) return;           // inzwischen weitergeblättert
  const sent = inq.items.find(same), d = inq.entwuerfe.find(same), head = (more = "") => `<h3>Anfrage an den Anbieter${more}</h3>`;
  box.hidden = !sent && !d && it.status !== "active";
  if (box.hidden) return;
  if (sent) {
    const [label, cls] = INQ[sent.shown_state];
    box.innerHTML = `${head('<button class="link" data-show>Zur Anfrage</button>')}
      ${isSent(sent) && !sent.pending ? `<p class="hint">Gesendet am ${fmtDay(sent.sent_at)} ${esc(toText(sent))}${sent.sent_by ? `, von ${esc(sent.sent_by)}` : ""}.${sent.reply_draft ? " Eine Antwort liegt als Entwurf bereit." : ""}</p>` : `<p><span class="status ${cls}">${label}</span></p>`}`;
  } else if (d) {
    box.innerHTML = `${head()}<p class="hint">${d.body ? `Liegt als Entwurf bereit, ${esc(d.email ? `an ${d.email}` : d.portal ? `für das Kontaktformular von ${d.portal}` : "nur die E-Mail-Adresse fehlt noch")}` : "Der Entwurf wird vorbereitet"}. Es ist noch nichts gesendet.</p>
      <div class="actions"><button class="btn" data-show>Entwurf ansehen</button></div>`;
  } else {
    const out = it.user_status === "verworfen", due = it.user_status === "neu" && (it.gemerkt || it.check_pass);
    box.innerHTML = `${head()}<p class="hint">${out ? "Für verworfene Angebote gibt es keinen Entwurf." : due ? "Der Entwurf ist verworfen." : "Von selbst entsteht ein Entwurf, wenn die Rechnung aufgeht oder ihr euch das Angebot merkt."}</p>
      ${out ? "" : '<div class="actions"><button class="btn" data-create>Entwurf anlegen</button></div>'}`;
  }
  box.onclick = async (e) => {
    const b = e.target.closest("button");
    if (b && "show" in b.dataset) showInquiry((sent || d).uid);
    if (!b || !("create" in b.dataset)) return;
    b.disabled = true; b.textContent = "Wird angelegt …";
    try {
      await api(`/api/inquiries/${encodeURIComponent(it.uid)}/draft`, { method: "POST", body: JSON.stringify({ wie: "anlegen" }) });
      showInquiry(it.uid);
    } catch (x) { toast(x.message, 6000); b.disabled = false; b.textContent = "Entwurf anlegen"; }
  };
}

// ------------------------------------------------------------------ Verknüpfen
export function initPost(functions) {
  app = functions;
  const uidOf = (e) => e.target.closest("[data-uid]")?.dataset.uid;
  $("#inq-filter").addEventListener("click", (e) => {
    const f = e.target.closest("[data-filter]")?.dataset.filter;
    if (f) { Object.assign(inq, { filter: f, open: wide() ? inq.open : null }); renderInquiries(); }
  });
  $(".main").addEventListener("click", (e) => {
    const id = e.target.dataset.hide;
    if (!id) return;
    inq.hidden = [...inq.hidden, id].slice(-100);
    localStorage.setItem("immo_fehler_weg", JSON.stringify(inq.hidden));
    e.target.closest(".notice").remove();
  });
  $("#inq-list").addEventListener("click", (e) => { const uid = uidOf(e); if (uid) openInquiry(uid); });
  const box = $("#inq-detail");
  const run = async (fn, msg) => { try { await fn(); toast(msg || later()); } catch (e) { toast(e.message); } loadInquiries(); app.refreshStats(); };
  box.addEventListener("click", (e) => {
    const t = e.target, uid = inq.open;
    if (t.closest("[data-back]")) { inq.open = null; $("#post").classList.remove("open"); $$("#inq-list .inq-row").forEach((r) => r.classList.remove("on")); return; }
    if (t.closest("[data-open-listing]")) { app.openDrawer(uid); return; }
    const tab = t.closest("button[data-tab]")?.dataset.tab;
    if (tab) { inq.tab = tab; renderDetail(); return; }
    if (t.dataset.assign) run(() => patch("/api/messages", { message_id: t.dataset.message, uid: t.dataset.assign }), "Zuordnung bestätigt");
    if (t.dataset.dismiss && confirm("Diese Mail aus ImmoRadar nehmen? Im Postfach bleibt sie. Anhänge kommen in den Ordner „Nicht zugeordnet“.")) run(() => patch("/api/messages", { message_id: t.dataset.dismiss, uid: "" }), CLOUD ? later() : "Entfernt");
    if (t.dataset.reply) replyAct(t.dataset.reply, t);
    const it = inq.items.find((x) => x.uid === uid);
    if (t.dataset.form) changeForm(it, t.dataset.form, t);
    if (t.dataset.draft) draftAct(t.dataset.draft, t);
    if (t.dataset.way) setWay(t.dataset.way);
    if ("copyText" in t.dataset) copyText(it ? it.body : typedOf(openDraft()).body);       // danach öffnet der Link das Inserat
  });
  box.addEventListener("submit", (e) => { e.preventDefault(); if (e.target.matches(".mail-form")) addAddress(e.target); });
  box.addEventListener("change", (e) => {
    const { move } = e.target.dataset;
    if (move && e.target.value) run(() => patch("/api/messages", { message_id: move, uid: e.target.value }), "Mail und Anhänge verschoben");
    if ("state" in e.target.dataset) run(() => patch(`/api/inquiries/${encodeURIComponent(inq.open)}`, { state: e.target.value }), CLOUD ? later() : "Status gespeichert");
  });
  box.addEventListener("input", (e) => {
    if (e.target.id === "reply-text") typeReply(e.target);
    else if (e.target.closest("#draft")) typeDraft(e.target);
  });
  window.addEventListener("beforeunload", (e) => { if (inq.edits.size || inq.replies.size) e.preventDefault(); });      // nichts Getipptes verlieren
  box.addEventListener("focusin", (e) => {
    if (e.target.id === "reply-text" && e.target.closest(".composer") && !inq.replies.has(inq.open)) setTimeout(() => e.target.setSelectionRange(12, 12));      // Zeile nach „Guten Tag,“
  });
  bindDocs(box, () => { loadInquiries(); app.refreshStats(); });
  $("#inq-check").addEventListener("click", async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true; btn.textContent = "Prüfe Postfach …";
    try {
      const r = await api("/api/inquiries/check", { method: "POST" });
      toast(r.ausstehend ? (macState().on ? "Der Mac sieht im Postfach nach, das kann ein paar Minuten dauern" : "Der Mac ist gerade aus und sieht danach im Postfach nach")
        : !r.anfragen ? "Noch keine Anfrage gesendet" : r.neu ? `${r.neu} neue ${r.neu === 1 ? "Mail" : "Mails"}` : "Keine neuen Antworten");
      await loadInquiries(); app.refreshStats();
    } catch (err) { toast(err.message); }
    btn.disabled = false; btn.textContent = "Antworten prüfen";
  });

  const list = $("#doc-list");
  list.addEventListener("click", (e) => { if (e.target.closest("[data-open-object]")) app.showObject(uidOf(e)); });
  bindDocs(list, () => { loadDocuments(); app.refreshStats(); });
  let t;
  $("#doc-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { lib.q = e.target.value.trim(); renderDocuments(); }, 200); });
  $("#doc-kind").addEventListener("change", (e) => { lib.kind = e.target.value; renderDocuments(); });
  if (CLOUD) $("#doc-folder").remove();
  else $("#doc-folder").addEventListener("click", () => api("/api/documents/open-folder", { method: "POST", body: "{}" }).catch((e) => toast(e.message)));
  $("#viewer-close").addEventListener("click", closeViewer);
  $("#viewer").addEventListener("click", (e) => { if (e.target.id === "viewer") closeViewer(); });
}
