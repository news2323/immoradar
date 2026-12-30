// Startseite „Übersicht“: vier Zahlen, was zu erledigen ist, die besten Angebote, Stand der Anfragen, neueste Unterlagen.
import { $, esc, count, ago, setHtml, offerHtml, offersHead, chevron, placeOf, auctionWhen } from "./util.js?v=c463cf6e69";
import { api } from "./cloud.js?v=c463cf6e69";
import { INQ, lastOf, inquirySummary, documentSummary, openErrors, errorPage, remember, bindDocs, docIcon, kindLabel, showInquiry, showDrafts, useKinds } from "./post.js?v=c463cf6e69";

const NUMBERS = [["top", ""], ["near", "Knapp dran"], ["new", "Neu seit gestern"], ["dropped", "Preis gesenkt"]];
export const countsOf = (s) => ({ top: s.top, near: s.near, new: s.new_24h, dropped: s.price_drops });
/** Was bei einem Portal schiefging. ImmoScout24 und ImmoMetrica kommen über das Postfach, nicht über deren Seite. */
export const troubleOf = (s) => (s.access === "mail" ? `Mails von ${s.label} nicht gelesen` : `${s.label} war nicht erreichbar`);
export const topLabel = (s) => (s.top_rule === "reel" ? "Rechnung geht auf" : "Top-Deals");

export function renderNumbers(s) {
  const n = countsOf(s);
  setHtml($("#start-numbers"), NUMBERS.map(([key, label]) => `<button class="number ${key === "top" && n.top ? "pass" : ""}" data-group="${key}"><b>${(n[key] ?? 0).toLocaleString("de-DE")}</b><span>${label || topLabel(s)}</span></button>`).join(""));
}

// ------------------------------------------------------------------ Zu erledigen
function todoList(inq, status) {
  const rows = [];
  for (const it of inq.items) {
    const fresh = it.messages.filter((m) => m.kind !== "eigene" && !m.seen_by.includes(inq.ich));
    const base = { sub: it.title, at: lastOf(it), go: `data-inq="${esc(it.uid)}"` };
    if (it.messages.some((m) => m.unsure)) rows.push({ ...base, tone: "warn", title: "Gehört diese Mail zu diesem Objekt?" });
    else if (it.shown_state === "braucht_dich") rows.push({ ...base, tone: "warn", title: it.form_state === "unklar" ? "Ist diese Anfrage rausgegangen?" : "Formular ist offen, das Senden fehlt noch" });
    else if (it.shown_state === "fehler") rows.push({ ...base, tone: "err", title: "Anfrage nicht gesendet" });
    else if (it.shown_state === "unzustellbar") rows.push({ ...base, tone: "err", title: "Anfrage nicht zustellbar" });
    else if (fresh.some((m) => m.kind === "antwort")) rows.push({ ...base, tone: "blue", title: "Neue Antwort" });
    else if (it.reply_draft) rows.push({ ...base, at: it.reply_draft.changed_at, tone: "blue", title: "Eine Antwort liegt als Entwurf bereit" });
    else if (fresh.length) rows.push({ ...base, tone: "", title: "Automatische Antwort" });
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  const drafts = inq.entwuerfe, places = [...new Set(drafts.map((d) => d.municipality || d.city).filter(Boolean))].join(", ");
  if (drafts.length) rows.unshift({ tone: "blue", title: drafts.length === 1 ? "Eine Anfrage liegt als Entwurf bereit" : `${drafts.length} Anfragen liegen als Entwurf bereit`, sub: places, go: "data-drafts" });
  const late = inq.items.filter((it) => it.shown_state === "offen" && Date.now() - new Date(it.sent_at) > 7 * 86400e3).length;
  if (late) rows.push({ tone: "", title: count(late, "Anfrage ohne Antwort", "Anfragen ohne Antwort"), sub: "seit über einer Woche", go: 'data-go="anfragen"' });
  rows.unshift(...openErrors(inq.fehler).map((f) => ({ tone: "err", title: "Eine Änderung wurde nicht ausgeführt", sub: f.note, at: f.at, go: `data-go="${errorPage(f)}"` })));
  (status?.sources || []).filter((s) => ["blockiert", "fehler", "nicht erlaubt"].includes(s.last?.status))
    .forEach((s) => rows.push({ tone: "warn", title: troubleOf(s), sub: s.last.error, at: s.last.started_at, go: 'data-go="quellen"' }));
  return rows;
}

function renderTodo(rows) {
  const shown = rows.slice(0, rows.length > 5 ? 4 : 5);
  setHtml($("#start-todo"), rows.length ? `<div class="box"><h2>Zu erledigen</h2>${shown.map((r) => `<button class="row" ${r.go}>
      <i class="dot ${r.tone}"></i><span class="row-main"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(r.sub || "")}</span></span>
      ${r.at ? `<span class="row-side">${ago(r.at)}</span>` : ""}${chevron}</button>`).join("")}
      ${rows.length > shown.length ? `<button class="row" data-go="anfragen"><span class="row-main link">Alle ${rows.length} ansehen</span>${chevron}</button>` : ""}</div>` : "");
}

// ------------------------------------------------------------------ Beste Angebote
function renderOffers(data, s, next) {
  const it = next.items[0];
  setHtml($("#start-offers"), data.items.length ? `<div class="head"><h2>Beste Angebote</h2><button class="more" data-group="">Alle ${data.total.toLocaleString("de-DE")} ansehen</button></div>
    <div class="offers">${offersHead()}${data.items.map((x) => offerHtml(x, s.near_from)).join("")}</div>
    ${it ? `<button class="row auctions" data-group="auction"><span class="row-main"><span class="row-title">${count(next.total, "Zwangsversteigerung", "Zwangsversteigerungen")} in eurem Gebiet</span><span class="row-sub">Die nächste am ${auctionWhen(it)} in ${esc(placeOf(it))}</span></span>${chevron}</button>` : ""}` : "");
}

// ------------------------------------------------------------------ Anfragen und Unterlagen
const boxHead = (title, go, any) => `<div class="box-head"><h2>${title}</h2>${any ? `<button class="more" data-go="${go}">Alle</button>` : ""}</div>`;

function renderInq(inq) {
  const last = inq.items.slice().sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1)).slice(0, 4);
  setHtml($("#start-inq"), `${boxHead("Anfragen", "anfragen", last.length)}<p class="box-text">${esc(inquirySummary(inq))}</p>
    ${last.map((it) => `<button class="row" data-inq="${esc(it.uid)}"><span class="row-main"><span class="row-title">${esc(it.title)}</span>
      <span class="row-sub"><span class="status ${INQ[it.shown_state][1]}">${INQ[it.shown_state][0]}</span></span></span><span class="row-side">${ago(lastOf(it))}</span>${chevron}</button>`).join("")}
    ${last.length || !inq.entwuerfe.length ? "" : '<div><button class="more" data-drafts>Entwürfe ansehen</button></div>'}`);
}

function renderDocs(items) {
  const docs = items.flatMap((it) => it.documents.filter((d) => d.kind !== "aussortiert").map((d) => ({ ...d, object: it.title })));
  const last = docs.slice().sort((a, b) => (a.added_at < b.added_at ? 1 : -1)).slice(0, 4);
  remember(docs);
  setHtml($("#start-docs"), `${boxHead("Unterlagen", "unterlagen", last.length)}<p class="box-text">${esc(documentSummary(items))}${last.length ? "" : " PDFs aus den Antworten werden hier von selbst einsortiert und auf dem Mac gespeichert."}</p>
    ${last.map((d) => `<div data-doc="${esc(d.id)}"><button class="row" data-doc-act="open">${docIcon(d.name)}<span class="row-main"><span class="row-title">${esc(d.name)}</span>
      <span class="row-sub">${esc(kindLabel(d.kind))} · ${esc(d.object)}</span></span><span class="row-side">${ago(d.added_at)}</span></button></div>`).join("")}`);
}

/** Lädt alles für die Übersicht. Rückgabe: wer gerade davor sitzt. */
export async function loadStart(stats, status) {
  renderNumbers(stats);
  const [offers, inq, docs, next] = await Promise.all([api("/api/listings?limit=6&sort=beste"), api("/api/inquiries"), api("/api/documents"), api("/api/listings?only_auction=true&sort=termin&limit=1")]);
  useKinds(docs.arten);
  renderTodo(todoList(inq, status));
  renderOffers(offers, stats, next);
  renderInq(inq);
  renderDocs(docs.items);
  return inq.ich;
}

export function initStart({ showGroup, reload }) {
  const box = $("#view-uebersicht");
  bindDocs(box, reload);
  box.addEventListener("click", (e) => {
    const group = e.target.closest("[data-group]")?.dataset.group, inq = e.target.closest("[data-inq]")?.dataset.inq;
    if (e.target.closest("[data-drafts]")) showDrafts();
    else if (group != null) showGroup(group);
    else if (inq) showInquiry(inq);
  });
}
