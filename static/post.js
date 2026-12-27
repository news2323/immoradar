// E-Mails und Unterlagen: Seiten „Anfragen“ und „Unterlagen“, Dateiansicht, Unterlagen im Angebot.
import { $, $$, esc, fmtEur, fmtNum, fmtDay, fmtSize, fmtWhen, ago, count, icon, setHtml, toast, randomId, wakeHelper, offState, names, chevron } from "./util.js?v=b2495c9ef4";
import { CLOUD, api, macState, uploadFile, fileUrl } from "./cloud.js?v=b2495c9ef4";

let app = {};           // Funktionen aus app.js: openDrawer, closeDrawer, refreshStats, setView, setSub
const later = () => (CLOUD ? (macState().on ? "Wird in den nächsten Minuten übernommen" : "Wird übernommen, sobald der Mac wieder an ist") : "Gespeichert");
const factsOf = (it) => [it.municipality || it.city, it.living_area && `${fmtNum(it.living_area)} m²`, it.price && fmtEur(it.price)].filter(Boolean).join(" · ");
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

/** Die angeforderten Unterlagen: was ist da, was fehlt noch? */
function checklistHtml(docs) {
  return `<div class="checks">${kinds.filter((k) => k.wanted).map((k) => {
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

function docsHtml(uid, docs) {
  const sorted = kinds.flatMap((k) => docs.filter((d) => d.kind === k.key));
  return `<div class="docs" data-docs="${esc(uid)}">
    ${checklistHtml(docs)}
    ${sorted.length ? `<div class="doc-rows">${sorted.map(docHtml).join("")}</div>` : '<p class="hint">Noch keine Dateien. Anhänge aus Antworten erscheinen hier von selbst.</p>'}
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

async function openDoc(doc) {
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
    el.src = url;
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
  braucht_dich: ["Zu erledigen", "warn"], fehler: ["Nicht gesendet", "err"], unterwegs: ["Wird gesendet", "busy"], wartet: ["Wartet auf Versand", "busy"] };
const CHOICES = ["beantwortet", "offen", "erledigt"];           // das darf man selbst einstellen
export const isSent = (it) => it.channel !== "formular" || it.form_state === "gesendet";
const MSG_KIND = { antwort: "Antwort", automatisch: "Automatische Antwort", unzustellbar: "Nicht zustellbar", eigene: "Eure Mail" };
const inq = { items: [], filter: "alle", open: null, tab: "mails", drafts: new Map(), ids: new Map(), hidden: [] };
try { inq.hidden = JSON.parse(localStorage.getItem("immo_fehler_weg") || "[]"); } catch (_) { /* egal */ }
export const openErrors = (errors) => (errors || []).filter((f) => !inq.hidden.includes(f.id));

export async function loadInquiries() {
  try {
    Object.assign(inq, await api("/api/inquiries"));
    kinds = inq.arten;
    renderInquiries();
    watchHelper();
  } catch (e) { $("#post").className = "post none"; $("#inq-list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`; throw e; }
}

/** Solange der Helfer arbeitet, den Stand alle paar Sekunden zeigen. */
let watching;
function watchHelper() {
  clearTimeout(watching);
  if (CLOUD || !inq.items.some((i) => i.shown_state === "unterwegs" || (i.shown_state === "wartet" && i.form_by !== "automatisch"))) return;
  watching = setTimeout(() => { if ($("#view-anfragen").hidden) return; if (isWriting()) watchHelper(); else loadInquiries().then(app.refreshStats).catch(() => {}); }, 2500);
}

/** „2 von 5 Anbietern haben geantwortet.“ */
export function inquirySummary(items) {
  const sent = items.filter(isSent), n = sent.length, k = sent.filter((i) => i.messages.some((m) => m.kind === "antwort")).length;
  if (!n) return items.length ? `${items.length === 1 ? "Eine Anfrage ist" : `${items.length} Anfragen sind`} noch nicht raus.` : "Noch niemand angeschrieben.";
  if (n === 1) return k ? "Der Anbieter hat geantwortet." : "Ein Anbieter ist angeschrieben.";
  return k ? `${k} von ${n} Anbietern ${k === 1 ? "hat" : "haben"} geantwortet.` : `${n} Anbieter sind angeschrieben.`;
}

export const lastOf = (it) => it.messages[it.messages.length - 1]?.received_at || it.sent_at;
const emptyDraft = () => `Guten Tag,\n\n\n\n${inq.signatur}`;
const toText = (it) => (it.channel === "formular" ? `über das Kontaktformular${it.portal ? ` von ${it.portal}` : ""}` : `an ${it.email}`);
const draftOf = (uid) => inq.drafts.get(uid) ?? emptyDraft();
export const isWriting = () => [...inq.drafts].some(([uid, text]) => uid === inq.open && text !== emptyDraft()) && document.activeElement?.id === "reply-text";

function mailHtml(m, it) {
  const out = m.kind === "eigene" || m.first;
  const docs = it.documents.filter((d) => d.message_id && d.message_id === m.message_id);
  const rest = m.kind === "eigene" ? m.attachments || [] : [];
  const who = m.first ? toText(it) : out ? (m.written_by ? `geschrieben von ${m.written_by}` : `an ${it.email}`) : m.sender;
  const others = inq.items.filter((x) => x.uid !== it.uid);
  return `<article class="mail ${out ? "out" : ""}">
    <header><span><b>${m.first ? "Anfrage" : MSG_KIND[m.kind]}</b><span class="row-sub">${esc(who)}</span></span>
      <time>${m.pending ? `<i>${macState().on ? "wird gleich gesendet" : "wird gesendet, sobald der Mac an ist"}</i>` : m.first && !isSent(it) ? (it.form_state === "unklar" ? "nicht bestätigt" : "noch nicht gesendet") : fmtWhen(m.received_at)}</time></header>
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
  const [label, cls] = INQ[it.shown_state], docs = useful(it.documents).length;
  return `<button class="inq-row ${it.uid === inq.open ? "on" : ""} ${it.unseen ? "unread" : ""}" data-uid="${esc(it.uid)}">
    <span class="inq-top"><span class="inq-title">${it.unseen ? '<i class="unread-dot" title="Ungelesen"></i>' : ""}${esc(it.title)}</span><time>${ago(lastOf(it))}</time></span>
    <span class="row-sub">${esc(factsOf(it))}${offState(it.listing_status) ? ` · ${offState(it.listing_status)}` : ""}</span>
    <span class="row-sub"><span class="status ${cls}">${label}</span>${docs ? ` · ${files(docs)}` : ""}</span>
  </button>`;
}

/** Formular-Anfrage, die noch nicht sicher raus ist: was los ist und was man tun kann. */
function askHtml(it) {
  if (isSent(it) || it.state) return "";
  const s = it.form_state, helper = !CLOUD && inq.helfer?.verbunden, button = (how, label, main) => `<button class="btn ${main ? "btn-primary" : ""}" data-form="${how}">${label}</button>`;
  const listing = `<a class="btn" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a>`, back = button("abbrechen", "Zurückziehen");
  const again = helper ? button("nochmal", s === "fehler" ? "Nochmal versuchen" : it.form_mode === "senden" ? "Öffnen und senden" : "Formular öffnen", true) : `${listing}<button class="btn" data-copy-text>Text kopieren</button>`;
  const [title, text, buttons] = {
    wartet: ["Wartet auf den Versand.", it.form_by === "automatisch" ? "Der Helfer schickt die Anfragen nacheinander ab, solange Chrome auf dem Mac offen ist." : helper || CLOUD ? "Der Helfer in Chrome öffnet gleich das Inserat." : "Der Helfer meldet sich gerade nicht. Ist Chrome offen?", back],
    laeuft: ["Das Formular wird ausgefüllt.", "Der Helfer arbeitet gerade in Chrome.", ""],
    sendet: ["Die Anfrage wird gesendet.", "Der Helfer wartet auf die Bestätigung des Portals.", ""],
    unklar: ["Ist die Anfrage angekommen?", `${it.form_note || ""} Sieh beim Portal oder in deinem Postfach nach, ob eine Bestätigung da ist.`, button("gesendet", "Ja, ist raus", true) + (helper ? button("nochmal", "Nein, nochmal senden") : listing) + back],
    braucht_dich: CLOUD ? ["Hier geht es von Hand weiter.", `Am Mac steht: „${it.form_note || ""}“ Du kannst die Anfrage auch selbst im Inserat stellen und hier abhaken.`, again + button("gesendet", "Ist gesendet") + back]
      : ["Hier bist du dran.", it.form_note || "", again + button("gesendet", "Ist gesendet") + back],
    fehler: ["Die Anfrage ging nicht raus.", it.form_note || "", again + button("gesendet", "Habe ich selbst gesendet") + back],
  }[s] || ["", "", ""];
  return title ? `<div class="ask"><h3>${title.replace(/\.$/, "")}</h3><p>${esc(text)}</p>${buttons ? `<div class="actions wrap">${buttons}</div>` : ""}</div>` : "";
}

const composerHtml = (it) => (it.reply_address ? `<div class="composer"><label for="reply-text">Antwort an <b>${esc(it.reply_address)}</b></label>
      <textarea id="reply-text" rows="9">${esc(draftOf(it.uid))}</textarea>
      <div class="actions"><span class="hint">Geht genau so raus, im Namen von ${esc(inq.signatur.split("\n")[1] || "")} und im selben E-Mail-Verlauf.</span><button class="btn btn-primary" id="reply-send">Antwort senden</button></div></div>`
  : isSent(it) ? '<p class="hint after">Sobald der Anbieter per E-Mail antwortet, steht das hier und ihr könnt zurückschreiben.</p>' : "");

function stateSelect(it) {
  if (!isSent(it) && !it.state) return `<span class="status ${INQ[it.shown_state][1]}">${INQ[it.shown_state][0]}</span>`;
  const own = [...(CHOICES.includes(it.shown_state) ? [] : [it.shown_state]), ...CHOICES];
  return `<select data-state aria-label="Status der Anfrage" title="Status ändern">${[...own.map((k) => [k, INQ[k][0]]), ["auto", "Automatisch erkennen"]].map(([k, l]) => `<option value="${k}" ${it.shown_state === k ? "selected" : ""}>${l}</option>`).join("")}</select>`;
}

function detailHtml(it) {
  const mails = [{ first: true, kind: "eigene", received_at: it.sent_at, subject: it.subject, body: it.body }, ...it.messages];
  const tab = (key, label, n) => `<button class="seg ${inq.tab === key ? "on" : ""}" role="tab" aria-selected="${inq.tab === key}" data-tab="${key}">${label}<small>${n}</small></button>`;
  return `<div class="inq-head">
      <button class="back" data-back>${icon("chevron")}Alle Anfragen</button>
      <h2>${esc(it.title)}</h2>
      <p class="row-sub">${esc(factsOf(it))} · <button class="link" data-open-listing>Zum Objekt</button> · <a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a></p>
      <div class="inq-tools">
        <div class="segments" role="tablist">${tab("mails", "E-Mails", mails.length)}${tab("docs", "Unterlagen", useful(it.documents).length)}</div>
        ${stateSelect(it)}
      </div>
    </div>
    ${inq.tab === "docs" ? docsHtml(it.uid, it.documents) : `${askHtml(it)}<div class="mails">${mails.map((m) => mailHtml(m, it)).join("")}</div>${composerHtml(it)}`}`;
}

/** Nur am Mac: Wohnungen, die sich rechnen und noch nicht angefragt sind. Ein Klick zeigt Text und Empfänger. */
function readyHtml() {
  const rows = inq.bereit || [], way = (r) => (r.email ? `per E-Mail an ${r.email}` : r.weg === "aus" ? "keine E-Mail-Adresse bekannt" : `über das Kontaktformular von ${names.sources[r.source] || r.source}`);
  if (!rows.length) return "";
  const forms = rows.filter((r) => !r.email && r.weg !== "aus");
  const need = [...(forms.length && !inq.helfer?.eingerichtet ? ["der Helfer in Chrome"] : []), ...new Set(forms.flatMap((r) => r.fehlt))];
  return `<div class="box ready"><div class="box-head"><h2>Bereit zum Anfragen</h2><button class="more" data-go="versand">${inq.auto ? "Automatisch: an" : "Automatisch: aus"}</button></div>
    <p class="box-text">${count(rows.length, "Wohnung rechnet", "Wohnungen rechnen")} sich und ${rows.length === 1 ? "ist" : "sind"} noch nicht angefragt.${inq.auto ? " Das passiert nach der nächsten täglichen Suche." : ""}${need.length ? ` Für die Kontaktformulare fehlt noch: ${esc(need.join(", "))}. <button class="link" data-go="versand">Einrichten</button>` : ""}</p>
    ${rows.map((r) => `<button class="row" data-ready="${esc(r.uid)}"><span class="row-main"><span class="row-title">${esc(r.title)}</span><span class="row-sub wrap">${esc([r.city, r.price && fmtEur(r.price), way(r)].filter(Boolean).join(" · "))}</span></span><span class="row-side link">Anfrage ansehen</span>${chevron}</button>`).join("")}</div>`;
}

const HOW = [["Anschreiben", "ImmoRadar bittet die Anbieter der passenden Wohnungen um alle Unterlagen, per E-Mail oder über das Kontaktformular."],
  ["Antworten", "Antworten erscheinen hier von selbst. Ihr könnt beide direkt zurückschreiben."],
  ["Unterlagen", "PDFs werden nach Art sortiert, auf dem Mac gespeichert und sind für euch beide online sichtbar."]];

function renderInquiries() {
  const n = (f) => inq.items.filter((i) => f === "alle" || i.shown_state === f).length;
  const filters = [["alle", "Alle"], ...Object.entries(INQ).map(([k, v]) => [k, v[0]])].filter(([k]) => k === "alle" || k === inq.filter || n(k));
  $("#inq-filter").hidden = !inq.items.length;
  setHtml($("#inq-filter"), filters.map(([k, l]) => `<button class="pill ${inq.filter === k ? "on" : ""}" data-filter="${k}" aria-pressed="${inq.filter === k}">${l}<small>${n(k)}</small></button>`).join(""));
  app.setSub("anfragen", inquirySummary(inq.items));
  setHtml($("#inq-errors"), openErrors(inq.fehler).map((f) => `<div class="notice err"><span><b>Nicht ausgeführt${f.person ? ` (${esc(f.person)}, ${ago(f.at)})` : ""}:</b> ${esc(f.note)}${f.title ? ` – ${esc(f.title)}` : ""}</span><button class="btn small" data-hide="${esc(f.id)}">Verstanden</button></div>`).join(""));
  setHtml($("#inq-ready"), readyHtml());
  const items = inq.items.filter((i) => inq.filter === "alle" || i.shown_state === inq.filter).sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1));
  $("#post").classList.toggle("none", !items.length);
  if (!items.some((i) => i.uid === inq.open)) inq.open = null;
  if (!inq.open && items.length && !items[0].unseen && matchMedia("(min-width: 1001px)").matches) inq.open = items[0].uid;
  $("#inq-list").innerHTML = items.length ? items.map(rowHtml).join("") : inq.items.length
    ? '<div class="empty"><h3>Nichts in dieser Auswahl</h3></div>'
    : `<div class="how"><h2>So läuft es ab</h2><p>${inq.auto ? "Nach der nächsten täglichen Suche stehen hier die ersten Objekte." : "Das automatische Versenden ist noch aus."}</p>
      <ol>${HOW.map(([title, text]) => `<li><b>${title}</b><span>${text}</span></li>`).join("")}</ol></div>`;
  renderDetail();
}

function renderDetail() {
  const it = inq.items.find((x) => x.uid === inq.open);
  $("#post").classList.toggle("open", !!it);
  $$("#inq-list .inq-row").forEach((r) => r.classList.toggle("on", r.dataset.uid === inq.open));
  if (!it) { $("#inq-detail").innerHTML = inq.items.length ? '<p class="hint">Wähle links ein Objekt aus.</p>' : ""; $("#inq-detail").dataset.uid = ""; return; }
  remember(it.documents);
  const box = $("#inq-detail"), old = $("#reply-text"), focus = old && document.activeElement === old ? [old.selectionStart, old.selectionEnd] : null;
  const same = box.dataset.uid === it.uid && box.dataset.tab === inq.tab;
  box.innerHTML = detailHtml(it);
  Object.assign(box.dataset, { uid: it.uid, tab: inq.tab });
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

export async function showInquiry(uid) {
  inq.filter = "alle";
  inq.open = uid;
  app.closeDrawer();
  app.setView("anfragen");
}

const FORM_DONE = { gesendet: "Als gesendet vermerkt", nochmal: "Der Helfer öffnet das Inserat in Chrome", abbrechen: "Zurückgezogen. Für diese Wohnung fragt ImmoRadar nicht mehr von selbst an." };
async function changeForm(it, how, btn) {
  if (how === "abbrechen" && !confirm("Diese Anfrage zurückziehen? Sie wird dann nicht gesendet.")) return;
  btn.disabled = true;
  try {
    await api(`/api/inquiries/${encodeURIComponent(it.uid)}/formular`, { method: "POST", body: JSON.stringify({ wie: how }) });
    if (how === "nochmal") wakeHelper(inq.helfer?.kennung);
    toast(CLOUD ? later() : FORM_DONE[how], 4000);
  } catch (e) { toast(e.message, 6000); }
  await loadInquiries();
  app.refreshStats();
}

async function sendReply() {
  const it = inq.items.find((x) => x.uid === inq.open), text = $("#reply-text").value.trim(), btn = $("#reply-send");
  if (text === emptyDraft().trim() || text.length < 5) { toast("Bitte erst deine Antwort schreiben"); $("#reply-text").focus(); return; }
  if (!confirm(`Antwort jetzt an ${it.reply_address} senden?`)) return;
  if (!inq.ids.has(it.uid)) inq.ids.set(it.uid, randomId());        // dieselbe Kennung bei einem zweiten Versuch
  btn.disabled = true; btn.textContent = "Wird gesendet …";
  try {
    await api(`/api/inquiries/${encodeURIComponent(it.uid)}/reply`, { method: "POST", body: JSON.stringify({ text, id: inq.ids.get(it.uid) }) });
    inq.ids.delete(it.uid); inq.drafts.delete(it.uid);
    toast(CLOUD ? (macState().on ? "Wird in den nächsten Minuten gesendet" : "Wird gesendet, sobald der Mac wieder an ist") : "Antwort gesendet");
    await loadInquiries();
  } catch (e) {
    if (!CLOUD) inq.ids.delete(it.uid);
    toast(e.message, 6000); btn.disabled = false; btn.textContent = "Antwort senden";
    if (!CLOUD) loadInquiries();
  }
}

// ------------------------------------------------------------------ Seite „Unterlagen“
const lib = { items: [], q: "", kind: "", open: new Set(), touched: false };

export async function loadDocuments() {
  try {
    const r = await api("/api/documents");
    lib.items = r.items; kinds = r.arten; lib.folder = r.ordner;
    renderDocuments();
  } catch (e) { $("#doc-list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`; throw e; }
}

function renderDocuments() {
  const all = lib.items.flatMap((i) => i.documents);
  remember(all);
  $("#doc-kind").innerHTML = `<option value="">Alle Arten (${all.length})</option>` + kinds.filter((k) => all.some((d) => d.kind === k.key)).map((k) => `<option value="${k.key}" ${lib.kind === k.key ? "selected" : ""}>${esc(k.label)} (${all.filter((d) => d.kind === k.key).length})</option>`).join("");
  const words = lib.q.toLowerCase().split(/\s+/).filter(Boolean);
  const hit = (...v) => { const hay = v.join(" ").toLowerCase(); return words.every((w) => hay.includes(w)); };
  const items = lib.items.map((it) => {
    const docs = it.documents.filter((d) => (!lib.kind || d.kind === lib.kind) && hit(it.title, factsOf(it), d.name, kindLabel(d.kind), d.year || ""));
    return { ...it, docs, show: lib.kind || words.length ? docs.length : true };
  }).filter((it) => it.show);
  if (!lib.touched && items.length) lib.open = new Set(items.filter((i) => i.documents.length).slice(0, 3).map((i) => i.uid));
  const searching = lib.kind || words.length, wanted = kinds.filter((k) => k.wanted);
  $("#doc-bar").hidden = !all.length;
  app.setSub("unterlagen", documentSummary(lib.items));
  $("#doc-list").innerHTML = items.map((it) => {
    const n = useful(it.documents).length, there = wanted.filter((k) => it.documents.some((d) => d.kind === k.key)).length;
    return `<details class="object" data-uid="${esc(it.uid)}" ${searching || lib.open.has(it.uid) ? "open" : ""}>
      <summary><span class="row-main"><span class="object-title">${esc(it.title)}</span><span class="row-sub">${esc(factsOf(it))}${it.sent_at ? ` · angefragt am ${fmtDay(it.sent_at)}` : ""}</span></span>
        <span class="row-side">${n ? `${files(n)}<br><small>${there} von ${wanted.length} wichtigen da</small>` : "Noch nichts da"}</span><span class="chev">${icon("chevron")}</span></summary>
      <div class="object-body">${docsHtml(it.uid, it.docs)}
        <div class="actions wrap"><button class="link" data-open-listing>Zum Objekt</button>${it.sent_at ? '<button class="link" data-open-mails>E-Mails ansehen</button>' : ""}</div></div></details>`;
  }).join("") || (lib.items.length ? '<div class="empty"><h3>Nichts gefunden</h3></div>'
    : '<div class="empty"><h3>Hier landet, was die Anbieter schicken.</h3>PDFs werden von selbst nach Objekt und Art sortiert.<br>Eigene Dateien könnt ihr in jedem Angebot hinzufügen.</div>');
}

// ------------------------------------------------------------------ Unterlagen im Angebot
export async function drawerDocs(uid) {
  const box = $("#drawer-docs");
  if (!box) return;
  const r = await api("/api/documents");
  kinds = r.arten;
  const it = r.items.find((x) => x.uid === uid), docs = it?.documents || [];
  remember(docs);
  box.innerHTML = `<h3>Unterlagen${it?.sent_at ? '<button class="link" data-open-mails>E-Mails ansehen</button>' : ""}</h3>${docsHtml(uid, docs)}`;
  if (!box.dataset.bound) {
    box.dataset.bound = "1";
    bindDocs(box, () => { drawerDocs(uid).catch((e) => toast(e.message)); app.refreshStats(); });
    box.addEventListener("click", (e) => { if (e.target.closest("[data-open-mails]")) showInquiry(uid); });
  }
}

// ------------------------------------------------------------------ Verknüpfen
export function initPost(functions) {
  app = functions;
  const uidOf = (e) => e.target.closest("[data-uid]")?.dataset.uid;
  $("#inq-filter").addEventListener("click", (e) => {
    const f = e.target.closest("[data-filter]")?.dataset.filter;
    if (f) { inq.filter = f; renderInquiries(); }
  });
  $("#inq-errors").addEventListener("click", (e) => {
    const id = e.target.dataset.hide;
    if (!id) return;
    e.stopPropagation();
    inq.hidden = [...inq.hidden, id].slice(-100);
    localStorage.setItem("immo_fehler_weg", JSON.stringify(inq.hidden));
    renderInquiries();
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
    if (t.id === "reply-send") sendReply();
    const it = inq.items.find((x) => x.uid === uid);
    if (t.dataset.form) changeForm(it, t.dataset.form, t);
    if ("copyText" in t.dataset) navigator.clipboard.writeText(it.body).then(() => toast("Text kopiert"), () => toast("Kopieren ging nicht"));
  });
  box.addEventListener("change", (e) => {
    const { move } = e.target.dataset;
    if (move && e.target.value) run(() => patch("/api/messages", { message_id: move, uid: e.target.value }), "Mail und Anhänge verschoben");
    if ("state" in e.target.dataset) run(() => patch(`/api/inquiries/${encodeURIComponent(inq.open)}`, { state: e.target.value }), CLOUD ? later() : "Status gespeichert");
  });
  box.addEventListener("input", (e) => { if (e.target.id === "reply-text") inq.drafts.set(inq.open, e.target.value); });
  box.addEventListener("focusin", (e) => {
    if (e.target.id === "reply-text" && !inq.drafts.has(inq.open)) setTimeout(() => e.target.setSelectionRange(12, 12));      // Zeile nach „Guten Tag,“
  });
  bindDocs(box, () => { loadInquiries(); app.refreshStats(); });
  $("#inq-ready").addEventListener("click", async (e) => {
    const uid = e.target.closest("[data-ready]")?.dataset.ready;
    if (!uid) return;
    await app.openDrawer(uid, inq.bereit.map((r) => r.uid));
    $("#inquiry [data-look]")?.click();
    $("#inquiry")?.scrollIntoView({ block: "nearest" });
  });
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
  list.addEventListener("toggle", (e) => {
    const { uid } = e.target.dataset;
    if (!uid || lib.q || lib.kind) return;
    if (e.target.open !== lib.open.has(uid)) lib.touched = true;
    e.target.open ? lib.open.add(uid) : lib.open.delete(uid);
  }, true);
  list.addEventListener("click", (e) => {
    if (e.target.closest("[data-open-listing]")) app.openDrawer(uidOf(e));
    if (e.target.closest("[data-open-mails]")) showInquiry(uidOf(e));
  });
  bindDocs(list, () => { loadDocuments(); app.refreshStats(); });
  let t;
  $("#doc-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { lib.q = e.target.value.trim(); renderDocuments(); }, 200); });
  $("#doc-kind").addEventListener("change", (e) => { lib.kind = e.target.value; renderDocuments(); });
  if (CLOUD) $("#doc-folder").remove();
  else $("#doc-folder").addEventListener("click", () => api("/api/documents/open-folder", { method: "POST", body: "{}" }).catch((e) => toast(e.message)));
  $("#viewer-close").addEventListener("click", closeViewer);
  $("#viewer").addEventListener("click", (e) => { if (e.target.id === "viewer") closeViewer(); });
}
