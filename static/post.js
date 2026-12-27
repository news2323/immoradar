// E-Mails und Unterlagen: Seiten „Anfragen“ und „Unterlagen“, Dateiansicht, Unterlagen im Angebot.
import { $, $$, esc, fmtEur, fmtNum, fmtDate, fmtDay, fmtSize, ago, toast, randomId } from "./util.js?v=2e2dd57903";
import { CLOUD, api, macState, uploadFile, fileUrl } from "./cloud.js?v=2e2dd57903";

let app = {};           // Funktionen aus app.js: openDrawer, closeDrawer, refreshStats, setView
const later = () => (CLOUD ? (macState().on ? "Wird in den nächsten Minuten übernommen" : "Wird übernommen, sobald der Mac wieder an ist") : "Gespeichert");
const factsOf = (it) => [it.municipality || it.city, it.living_area && `${fmtNum(it.living_area)} m²`, it.price && fmtEur(it.price)].filter(Boolean).join(" · ");
const patch = (path, body) => api(path, { method: "PATCH", body: JSON.stringify(body) });

// ------------------------------------------------------------------ Unterlagen eines Objekts
let kinds = [];
const kindLabel = (key) => kinds.find((k) => k.key === key)?.label || key;
const VIEWABLE = ["application/pdf", "image/jpeg", "image/png"];
const extOf = (name) => (/\.([a-z0-9]{1,5})$/i.exec(name)?.[1] || "?").toUpperCase();

export function checklistHtml(docs) {
  return `<div class="checks">${kinds.filter((k) => k.wanted).map((k) => {
    const mine = docs.filter((d) => d.kind === k.key);
    const years = [...new Set(mine.map((d) => d.year).filter(Boolean))].sort().join(", ");
    return `<span class="check-item ${mine.length ? "ok" : ""}">${mine.length ? "✓" : "○"} ${esc(k.label)}${years ? ` <b>${years}</b>` : ""}</span>`;
  }).join("")}</div>`;
}

function docHtml(d) {
  const info = [d.year, d.pages && `${d.pages} ${d.pages === 1 ? "Seite" : "Seiten"}`, fmtSize(d.size), fmtDay(d.added_at), d.message_id ? "" : d.added_by && `von ${d.added_by}`].filter(Boolean).join(" · ");
  const note = d.pending ? "wird noch übernommen" : d.online < 0 ? "liegt nicht mehr im Ordner" : CLOUD && !d.online ? "wird gerade hochgeladen" : "";
  return `<div class="doc" data-doc="${esc(d.id)}">
    <button class="doc-open" data-doc-act="open"><span class="doc-ext">${esc(extOf(d.name))}</span>
      <span class="doc-main"><span class="doc-name">${esc(d.name)}</span><span class="kpi-hint">${esc(info)}${note ? ` · <i>${note}</i>` : ""}</span></span></button>
    <select data-doc-act="kind" aria-label="Art der Unterlage" ${d.pending ? "disabled" : ""}>${kinds.map((k) => `<option value="${k.key}" ${k.key === d.kind ? "selected" : ""}>${esc(k.label)}</option>`).join("")}</select>
    <button class="icon-btn" data-doc-act="save" title="Herunterladen" aria-label="Herunterladen"><svg viewBox="0 0 24 24"><path d="M12 4v11M7 11l5 5 5-5M5 20h14"/></svg></button>
    ${CLOUD ? "" : '<button class="icon-btn" data-doc-act="finder" title="Im Finder zeigen" aria-label="Im Finder zeigen"><svg viewBox="0 0 24 24"><path d="M3 6h6l2 2h10v11H3z"/></svg></button>'}
  </div>`;
}

export function docsHtml(uid, docs) {
  const groups = kinds.map((k) => [k, docs.filter((d) => d.kind === k.key)]).filter(([, list]) => list.length);
  return `<div class="docs" data-docs="${esc(uid)}">
    ${checklistHtml(docs)}
    ${groups.map(([k, list]) => `<div class="doc-group ${k.key === "aussortiert" ? "dim" : ""}"><h4>${esc(k.label)}</h4>${list.map(docHtml).join("")}</div>`).join("") || '<p class="kpi-hint">Noch keine Unterlagen. Anhänge aus Antworten erscheinen hier von selbst.</p>'}
    <label class="btn doc-add"><input type="file" multiple hidden accept=".pdf,.jpg,.jpeg,.png,.heic,.tif,.tiff,.zip,.doc,.docx,.xls,.xlsx,.odt,.ods,.rtf,.txt,.csv"><span>Datei hinzufügen</span></label>
  </div>`;
}

const known = new Map();        // Kennung → Unterlage, für Klicks
const remember = (docs) => docs.forEach((d) => known.set(d.id, d));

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
function bindDocs(root, reload) {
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
      if (ok) toast(CLOUD ? later() : `${ok} ${ok === 1 ? "Datei" : "Dateien"} gespeichert und einsortiert`);
      reload();
    }
  });
}

// ------------------------------------------------------------------ Seite „Anfragen“
const INQ = { offen: ["Keine Antwort", "warn"], beantwortet: ["Beantwortet", "ok"], unzustellbar: ["Nicht zustellbar", "err"], erledigt: ["Erledigt", "idle"] };
const MSG_KIND = { antwort: "Antwort", automatisch: "Automatische Antwort", unzustellbar: "Nicht zustellbar", eigene: "Eure Mail" };
const inq = { items: [], filter: "alle", open: null, tab: "mails", drafts: new Map(), ids: new Map(), hidden: [] };
try { inq.hidden = JSON.parse(localStorage.getItem("immo_fehler_weg") || "[]"); } catch (_) { /* egal */ }

export async function loadInquiries() {
  try {
    Object.assign(inq, await api("/api/inquiries"));
    kinds = inq.arten;
    renderInquiries();
  } catch (e) { $("#inq-list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`; throw e; }
}

const lastOf = (it) => it.messages[it.messages.length - 1]?.received_at || it.sent_at;
const draftOf = (uid) => inq.drafts.get(uid) ?? `Guten Tag,\n\n\n\n${inq.signatur}`;
export const isWriting = () => [...inq.drafts].some(([uid, text]) => uid === inq.open && text !== `Guten Tag,\n\n\n\n${inq.signatur}`) && document.activeElement?.id === "reply-text";

function mailHtml(m, it) {
  const out = m.kind === "eigene" || m.first;
  const docs = it.documents.filter((d) => d.message_id && d.message_id === m.message_id);
  const rest = m.kind === "eigene" ? m.attachments || [] : [];
  const who = m.first ? `an ${it.email}` : out ? (m.written_by ? `geschrieben von ${m.written_by}` : "") : `von ${m.sender}`;
  const others = inq.items.filter((x) => x.uid !== it.uid);
  return `<div class="inq-mail ${out ? "out" : ""}">
    <div class="inq-mail-head"><b>${m.first ? "Anfrage" : MSG_KIND[m.kind]}</b><span>${who ? `${esc(who)} · ` : ""}${m.pending ? `<i>${macState().on ? "wird gleich gesendet" : "wird gesendet, sobald der Mac an ist"}</i>` : fmtDate(m.received_at)}</span></div>
    ${m.subject ? `<div class="inq-subject">${esc(m.subject)}</div>` : ""}
    <div class="desc">${esc(m.body || "")}</div>
    ${docs.length || rest.length ? `<div class="mail-files">${docs.map((d) => `<span data-doc="${esc(d.id)}"><button class="file-chip" data-doc-act="open"><b>${esc(extOf(d.name))}</b> ${esc(d.name)}</button></span>`).join("")}${rest.map((n) => `<span class="file-chip">${esc(n)}</span>`).join("")}</div>` : ""}
    ${m.links?.length ? `<div class="hint-box"><b>Download-Link in der Mail.</b> Er wird nicht automatisch geöffnet. Lade die Dateien selbst herunter und füge sie unter „Unterlagen“ hinzu:
      ${m.links.filter((l) => /^https?:\/\//i.test(l.url)).map((l) => `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" title="${esc(l.url)}">${esc(l.host)}</a>`).join(", ")}</div>` : ""}
    ${m.skipped?.length ? `<p class="kpi-hint">Nicht gespeichert: ${esc(m.skipped.join("; "))}</p>` : ""}
    ${m.spam ? '<p class="kpi-hint"><b>Lag im Spam-Ordner.</b> Öffne Anhänge und Links nur, wenn du den Absender kennst.</p>' : ""}
    ${m.unsure ? `<div class="hint-box">Nur über den Absender zugeordnet. Gehört die Mail zu diesem Objekt?
      <div class="actions wrap"><button class="btn small" data-assign="${esc(it.uid)}" data-message="${esc(m.message_id)}">Ja, passt</button>
      ${others.length ? `<select data-move="${esc(m.message_id)}" aria-label="Anderem Objekt zuordnen"><option value="">Anderes Objekt …</option>${others.map((x) => `<option value="${esc(x.uid)}">${esc(x.title)}</option>`).join("")}</select>` : ""}</div></div>` : ""}
  </div>`;
}

function rowHtml(it) {
  const [label, cls] = INQ[it.shown_state];
  const days = Math.floor((Date.now() - new Date(it.sent_at)) / 86400e3);
  const docs = it.documents.filter((d) => d.kind !== "aussortiert").length;
  const line = it.messages.length ? ago(lastOf(it)) : days < 1 ? "heute gesendet" : `wartet seit ${days} ${days === 1 ? "Tag" : "Tagen"}`;
  return `<button class="inq-row ${it.uid === inq.open ? "on" : ""} ${it.unseen ? "unread" : ""}" data-uid="${esc(it.uid)}">
    <span class="inq-title">${esc(it.title)}</span>
    <span class="inq-meta">${esc(factsOf(it))}${it.listing_status !== "active" ? " · nicht mehr online" : ""}</span>
    <span class="inq-foot"><span class="status ${cls}">${label}</span><span class="inq-meta">${line}${docs ? ` · ${docs} ${docs === 1 ? "Unterlage" : "Unterlagen"}` : ""}</span>${it.unseen ? `<span class="badge new">${it.unseen} neu</span>` : ""}</span>
  </button>`;
}

function detailHtml(it) {
  const mails = [{ first: true, kind: "eigene", received_at: it.sent_at, subject: it.subject, body: it.body }, ...it.messages];
  const n = it.documents.filter((d) => d.kind !== "aussortiert").length;
  return `<div class="inq-detail-head">
      <button class="btn small inq-back" data-back>Zurück</button>
      <h2>${esc(it.title)}</h2><div class="inq-meta">${esc(factsOf(it))}</div>
      <div class="inq-actions">
        <div class="status-row">${["offen", "beantwortet", "erledigt"].map((s) => `<button class="seg ${it.shown_state === s ? "on" : ""}" data-state="${s}">${INQ[s][0]}</button>`).join("")}
          ${it.state ? '<button class="seg" data-state="auto">Automatisch erkennen</button>' : ""}</div>
        <div class="actions"><button class="btn small" data-open-listing>Zum Objekt</button><a class="btn small" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a></div>
      </div>
      <div class="tabs" role="tablist"><button role="tab" aria-selected="${inq.tab === "mails"}" data-tab="mails">E-Mails (${mails.length})</button><button role="tab" aria-selected="${inq.tab === "docs"}" data-tab="docs">Unterlagen (${n})</button></div>
    </div>
    ${inq.tab === "docs" ? docsHtml(it.uid, it.documents) : `<div class="inq-mails">${mails.map((m) => mailHtml(m, it)).join("")}</div>
    <div class="composer"><div class="kpi-hint">Antwort an <b>${esc(it.reply_address)}</b></div>
      <textarea id="reply-text" rows="9" aria-label="Antwort">${esc(draftOf(it.uid))}</textarea>
      <div class="actions"><button class="btn btn-primary" id="reply-send">Antwort senden</button><span class="kpi-hint">Geht genau so raus, im Namen von ${esc(inq.signatur.split("\n")[1] || "")} und im selben E-Mail-Verlauf.</span></div></div>`}`;
}

function renderInquiries() {
  const count = (f) => inq.items.filter((i) => f === "alle" || i.shown_state === f).length;
  const filters = [["alle", "Alle"], ...Object.entries(INQ).map(([k, v]) => [k, v[0]])].filter(([k]) => k === "alle" || k === inq.filter || count(k));
  $("#inq-filter").innerHTML = filters.map(([k, l]) => `<button class="seg ${inq.filter === k ? "on" : ""}" data-filter="${k}">${l} (${count(k)})</button>`).join("");
  const errors = (inq.fehler || []).filter((f) => !inq.hidden.includes(f.id));
  $("#inq-errors").innerHTML = errors.map((f) => `<div class="notice err"><span><b>Nicht ausgeführt${f.person ? ` (${esc(f.person)}, ${ago(f.at)})` : ""}:</b> ${esc(f.note)}${f.title ? ` – ${esc(f.title)}` : ""}</span><button class="btn small" data-hide="${esc(f.id)}">Verstanden</button></div>`).join("");
  const items = inq.items.filter((i) => inq.filter === "alle" || i.shown_state === inq.filter).sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1));
  $("#post").classList.toggle("none", !items.length);
  $("#inq-list").innerHTML = items.length ? items.map(rowHtml).join("") : inq.items.length
    ? '<div class="empty"><h3>Nichts in dieser Auswahl</h3></div>'
    : `<div class="empty"><h3>Noch keine Anfrage gesendet</h3>${inq.auto ? "Nach dem nächsten Lauf um 6 Uhr stehen hier die angeschriebenen Objekte." : "Der automatische Versand ist aus. Sobald er freigegeben ist, stehen hier alle angeschriebenen Objekte mit Mails und Unterlagen."}</div>`;
  if (!items.some((i) => i.uid === inq.open)) inq.open = null;
  if (!inq.open && items.length && !items[0].unseen && matchMedia("(min-width: 1001px)").matches) inq.open = items[0].uid;
  renderDetail();
}

function renderDetail() {
  const it = inq.items.find((x) => x.uid === inq.open);
  $("#post").classList.toggle("open", !!it);
  $$("#inq-list .inq-row").forEach((r) => r.classList.toggle("on", r.dataset.uid === inq.open));
  if (!it) { $("#inq-detail").innerHTML = inq.items.length ? '<div class="empty">Wähle links ein Objekt aus.</div>' : ""; return; }
  remember(it.documents);
  const box = $("#inq-detail"), old = $("#reply-text"), focus = old && document.activeElement === old ? [old.selectionStart, old.selectionEnd] : null;
  const same = box.dataset.uid === it.uid && box.dataset.tab === inq.tab, top = box.scrollTop;
  box.innerHTML = detailHtml(it);
  Object.assign(box.dataset, { uid: it.uid, tab: inq.tab });
  box.scrollTop = same ? top : 0;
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

async function sendReply() {
  const it = inq.items.find((x) => x.uid === inq.open), text = $("#reply-text").value.trim(), btn = $("#reply-send");
  if (text === `Guten Tag,\n\n\n\n${inq.signatur}`.trim() || text.length < 5) { toast("Bitte erst deine Antwort schreiben"); $("#reply-text").focus(); return; }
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
  const searching = lib.kind || words.length;
  $("#doc-list").innerHTML = items.map((it) => {
    const n = it.documents.filter((d) => d.kind !== "aussortiert").length;
    return `<details class="inq" data-uid="${esc(it.uid)}" ${searching || lib.open.has(it.uid) ? "open" : ""}>
      <summary><div class="inq-main"><div class="inq-title">${esc(it.title)}</div><div class="inq-meta">${esc(factsOf(it))}${it.sent_at ? ` · angefragt am ${fmtDay(it.sent_at)}` : ""}</div></div>
        <div class="inq-side"><span class="status ${n ? "ok" : "idle"}">${n ? `${n} ${n === 1 ? "Unterlage" : "Unterlagen"}` : "Noch nichts da"}</span></div></summary>
      <div class="inq-body">${docsHtml(it.uid, it.docs)}
        <div class="actions wrap"><button class="btn small" data-open-listing>Zum Objekt</button>${it.sent_at ? '<button class="btn small" data-open-mails>E-Mails ansehen</button>' : ""}</div></div></details>`;
  }).join("") || (lib.items.length ? '<div class="empty"><h3>Nichts gefunden</h3></div>'
    : '<div class="empty"><h3>Noch keine Unterlagen</h3>Sobald ein Anbieter antwortet, werden seine Anhänge hier nach Art sortiert. Eigene Dateien kannst du in jedem Angebot unter „Unterlagen“ hinzufügen.</div>');
}

// ------------------------------------------------------------------ Unterlagen im Angebot
export async function drawerDocs(uid) {
  const box = $("#drawer-docs");
  if (!box) return;
  const r = await api("/api/documents");
  kinds = r.arten;
  const it = r.items.find((x) => x.uid === uid), docs = it?.documents || [];
  remember(docs);
  box.innerHTML = `<h3>Unterlagen ${docs.length ? `<small>${docs.length}</small>` : ""}</h3>${docsHtml(uid, docs)}${it?.sent_at ? '<button class="btn small" data-open-mails style="margin-top:10px">E-Mails ansehen</button>' : ""}`;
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
    const tab = t.closest("[data-tab]")?.dataset.tab;
    if (tab && t.closest(".tabs")) { inq.tab = tab; renderDetail(); return; }
    const st = t.closest("[data-state]")?.dataset.state;
    if (st) run(() => patch(`/api/inquiries/${encodeURIComponent(uid)}`, { state: st }), CLOUD ? later() : "Status gespeichert");
    if (t.dataset.assign) run(() => patch("/api/messages", { message_id: t.dataset.message, uid: t.dataset.assign }), "Zuordnung bestätigt");
    if (t.id === "reply-send") sendReply();
  });
  box.addEventListener("change", (e) => {
    const { move } = e.target.dataset;
    if (move && e.target.value) run(() => patch("/api/messages", { message_id: move, uid: e.target.value }), "Mail und Anhänge verschoben");
  });
  box.addEventListener("input", (e) => { if (e.target.id === "reply-text") inq.drafts.set(inq.open, e.target.value); });
  box.addEventListener("focusin", (e) => {
    if (e.target.id === "reply-text" && !inq.drafts.has(inq.open)) setTimeout(() => e.target.setSelectionRange(12, 12));      // Zeile nach „Guten Tag,“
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
