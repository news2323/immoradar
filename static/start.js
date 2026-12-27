// Startseite „Übersicht“: vier Zahlen, was zu erledigen ist, die besten Angebote, Stand der Anfragen, neueste Unterlagen.
import { $, esc, count, ago, setHtml, offerHtml, chevron } from "./util.js?v=ef6c3a1de3";
import { CLOUD, api } from "./cloud.js?v=ef6c3a1de3";
import { INQ, lastOf, inquirySummary, documentSummary, openErrors, remember, bindDocs, docIcon, kindLabel, showInquiry, useKinds } from "./post.js?v=ef6c3a1de3";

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
    else if (it.shown_state === "braucht_dich") rows.push({ ...base, tone: "warn", title: it.form_state === "unklar" ? "Ist diese Anfrage angekommen?" : "Anfrage braucht einen Handgriff" });
    else if (it.shown_state === "fehler") rows.push({ ...base, tone: "err", title: "Anfrage nicht gesendet" });
    else if (it.shown_state === "unzustellbar") rows.push({ ...base, tone: "err", title: "Anfrage nicht zustellbar" });
    else if (fresh.some((m) => m.kind === "antwort")) rows.push({ ...base, tone: "blue", title: "Neue Antwort" });
    else if (fresh.length) rows.push({ ...base, tone: "", title: "Automatische Antwort" });
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  const late = inq.items.filter((it) => it.shown_state === "offen" && Date.now() - new Date(it.sent_at) > 7 * 86400e3).length;
  if (late) rows.push({ tone: "", title: count(late, "Anfrage ohne Antwort", "Anfragen ohne Antwort"), sub: "seit über einer Woche", go: 'data-go="anfragen"' });
  openErrors(inq.fehler).forEach((f) => rows.push({ tone: "err", title: "Eine Änderung wurde nicht ausgeführt", sub: f.note, at: f.at, go: 'data-go="anfragen"' }));
  (status?.sources || []).filter((s) => ["blockiert", "fehler", "nicht erlaubt"].includes(s.last?.status))
    .forEach((s) => rows.push({ tone: "warn", title: troubleOf(s), sub: s.last.error, at: s.last.started_at, go: 'data-go="quellen"' }));
  return rows;
}

function renderTodo(rows) {
  const shown = rows.slice(0, rows.length > 5 ? 4 : 5);
  setHtml($("#start-todo"), rows.length ? `<div class="calm"><h2>Zu erledigen</h2>${shown.map((r) => `<button class="row" ${r.go}>
      <i class="dot ${r.tone}"></i><span class="row-main"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(r.sub || "")}</span></span>
      ${r.at ? `<span class="row-side">${ago(r.at)}</span>` : ""}${chevron}</button>`).join("")}
      ${rows.length > shown.length ? `<button class="row" data-go="anfragen"><span class="row-main link">Alle ${rows.length} ansehen</span>${chevron}</button>` : ""}</div>` : "");
}

// ------------------------------------------------------------------ Beste Angebote
function renderOffers(data, s, near) {
  const all = near ? s.near : s.top;
  setHtml($("#start-offers"), data.items.length ? `<div class="head"><h2>${near ? "Am nächsten dran" : "Beste Angebote"}</h2>${all > data.items.length ? `<button class="more" data-group="${near ? "near" : "top"}">Alle ${all} ansehen</button>` : ""}</div>
    <div class="offers">${data.items.map((it) => offerHtml(it, s.near_from)).join("")}</div>` : "");
}

// ------------------------------------------------------------------ Anfragen und Unterlagen
const calmHead = (title, go, any) => `<div class="calm-head"><h2>${title}</h2>${any ? `<button class="more" data-go="${go}">Alle ansehen</button>` : ""}</div>`;

function renderInq(inq) {
  const last = inq.items.slice().sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1)).slice(0, 4);
  setHtml($("#start-inq"), `${calmHead("Anfragen", "anfragen", last.length)}<p class="calm-text">${esc(inquirySummary(inq.items))}${last.length ? "" : inq.auto ? " Los geht es nach der nächsten täglichen Suche." : " Das automatische Versenden ist aus."}</p>
    ${last.map((it) => `<button class="row" data-inq="${esc(it.uid)}"><span class="row-main"><span class="row-title">${esc(it.title)}</span>
      <span class="row-sub"><span class="status ${INQ[it.shown_state][1]}">${INQ[it.shown_state][0]}</span></span></span><span class="row-side">${ago(lastOf(it))}</span>${chevron}</button>`).join("")}
    ${last.length || CLOUD ? "" : '<div><button class="more" data-go="versand">Versand einrichten</button></div>'}`);
}

function renderDocs(items) {
  const docs = items.flatMap((it) => it.documents.filter((d) => d.kind !== "aussortiert").map((d) => ({ ...d, object: it.title })));
  const last = docs.slice().sort((a, b) => (a.added_at < b.added_at ? 1 : -1)).slice(0, 4);
  remember(docs);
  setHtml($("#start-docs"), `${calmHead("Unterlagen", "unterlagen", last.length)}<p class="calm-text">${esc(documentSummary(items))}${last.length ? "" : " PDFs aus den Antworten werden hier von selbst einsortiert und auf dem Mac gespeichert."}</p>
    ${last.map((d) => `<div data-doc="${esc(d.id)}"><button class="row" data-doc-act="open">${docIcon(d.name)}<span class="row-main"><span class="row-title">${esc(d.name)}</span>
      <span class="row-sub">${esc(kindLabel(d.kind))} · ${esc(d.object)}</span></span><span class="row-side">${ago(d.added_at)}</span></button></div>`).join("")}`);
}

/** Lädt alles für die Übersicht. Rückgabe: wer gerade davor sitzt. */
export async function loadStart(stats, status) {
  renderNumbers(stats);
  let near = false;
  const best = async () => {
    const top = await api("/api/listings?only_top=true&limit=3&sort=beste");
    if (top.items.length) return top;
    near = true;
    return api("/api/listings?only_near=true&limit=3&sort=beste");
  };
  const [offers, inq, docs] = await Promise.all([best(), api("/api/inquiries"), api("/api/documents")]);
  useKinds(docs.arten);
  renderTodo(todoList(inq, status));
  renderOffers(offers, stats, near);
  renderInq(inq);
  renderDocs(docs.items);
  return inq.ich;
}

export function initStart({ showGroup, reload }) {
  const box = $("#view-uebersicht");
  bindDocs(box, reload);
  box.addEventListener("click", (e) => {
    const group = e.target.closest("[data-group]")?.dataset.group, inq = e.target.closest("[data-inq]")?.dataset.inq;
    if (group) showGroup(group);
    else if (inq) showInquiry(inq);
  });
}
