// Startseite „Übersicht“: Zahlen, was zu erledigen ist, die besten Angebote, Stand der Anfragen, neueste Unterlagen.
import { $, esc, fmtEur, fmtNum, count, ago, icon, setHtml, placeOf, photoHtml, coverOf, meterHtml } from "./util.js?v=28ada5ba30";
import { api } from "./cloud.js?v=28ada5ba30";
import { INQ, lastOf, openErrors, remember, bindDocs, docIcon, kindLabel, showInquiry, useKinds } from "./post.js?v=28ada5ba30";

const TILES = [["top", "Rechnung geht auf", "check", "green"], ["near", "Knapp dran", "near", "orange"],
  ["new", "Neu seit gestern", "plus", "blue"], ["dropped", "Preis gesenkt", "down", "indigo"]];
export const countsOf = (s) => ({ top: s.top, near: s.near, new: s.new_24h, dropped: s.price_drops });
/** Was bei einem Portal schiefging. ImmoScout24 und ImmoMetrica kommen über das Postfach, nicht über deren Seite. */
export const troubleOf = (s) => (s.access === "mail" ? `Mails von ${s.label} nicht gelesen` : `${s.label} war nicht erreichbar`);
export const topLabel = (s) => (s.top_rule === "reel" ? "Rechnung geht auf" : "Top-Deals");

const head = (title, link = "", go = "") => `<div class="sec-head"><h2>${title}</h2>${link ? `<button class="link" ${go}>${link}</button>` : ""}</div>`;
const chevron = `<span class="chev">${icon("chevron")}</span>`;

export function renderTiles(s) {
  const n = countsOf(s);
  setHtml($("#start-tiles"), TILES.map(([key, label, ic, tone]) => `<button class="tile" data-group="${key}">
      <span class="badge-icon ${tone}">${icon(ic)}</span><span class="tile-value">${(n[key] ?? 0).toLocaleString("de-DE")}</span>
      <span class="tile-label">${key === "top" ? topLabel(s) : label}</span></button>`).join(""));
}

// ------------------------------------------------------------------ Zu erledigen
function todoList(inq, status) {
  const rows = [];
  for (const it of inq.items) {
    const fresh = it.messages.filter((m) => m.kind !== "eigene" && !m.seen_by.includes(inq.ich));
    const go = `data-inq="${esc(it.uid)}"`, base = { sub: it.title, at: lastOf(it), go };
    if (it.messages.some((m) => m.unsure)) rows.push({ ...base, icon: "question", tone: "orange", title: "Gehört diese Mail zu diesem Objekt?" });
    else if (it.shown_state === "unzustellbar") rows.push({ ...base, icon: "alert", tone: "red", title: "Anfrage nicht zustellbar" });
    else if (fresh.some((m) => m.kind === "antwort")) rows.push({ ...base, icon: "mail", tone: "blue", title: "Neue Antwort" });
    else if (fresh.length) rows.push({ ...base, icon: "mail", tone: "gray", title: "Automatische Antwort" });
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : -1));
  const late = inq.items.filter((it) => it.shown_state === "offen" && Date.now() - new Date(it.sent_at) > 7 * 86400e3).length;
  if (late) rows.push({ icon: "clock", tone: "gray", title: count(late, "Anfrage ohne Antwort", "Anfragen ohne Antwort"), sub: "seit über einer Woche", go: 'data-go="anfragen"' });
  openErrors(inq.fehler).forEach((f) => rows.push({ icon: "alert", tone: "red", title: "Eine Änderung wurde nicht ausgeführt", sub: f.note, at: f.at, go: 'data-go="anfragen"' }));
  (status?.sources || []).filter((s) => ["blockiert", "fehler", "nicht erlaubt"].includes(s.last?.status))
    .forEach((s) => rows.push({ icon: "alert", tone: "orange", title: troubleOf(s), sub: s.last.error, at: s.last.started_at, go: 'data-go="quellen"' }));
  return rows;
}

function renderTodo(rows) {
  const shown = rows.slice(0, rows.length > 6 ? 5 : 6), rest = rows.length - shown.length;
  setHtml($("#start-todo"), rows.length ? `${head("Zu erledigen")}<div class="group">${shown.map((r) => `<button class="row" ${r.go}>
      <span class="badge-icon ${r.tone}">${icon(r.icon)}</span>
      <span class="row-main"><span class="row-title">${esc(r.title)}</span><span class="row-sub">${esc(r.sub || "")}</span></span>
      ${r.at ? `<span class="row-side">${ago(r.at)}</span>` : ""}${chevron}</button>`).join("")}
      ${rest ? `<button class="row" data-go="anfragen"><span class="row-main row-sub">Alle ${rows.length} ansehen</span>${chevron}</button>` : ""}</div>` : "");
}

// ------------------------------------------------------------------ Beste Angebote
export function offerHtml(it, nearFrom) {
  const c = coverOf(it, nearFrom);
  const facts = [it.living_area && `${fmtNum(it.living_area)} m²`, it.rooms && `${fmtNum(it.rooms)} Zi.`].filter(Boolean).join(" · ");
  return `<button class="offer" data-uid="${esc(it.uid)}">${photoHtml(it)}
    <span class="offer-body"><span class="offer-title">${esc(it.title || "Ohne Titel")}</span>
      <span class="offer-place">${esc(placeOf(it))}${it.near_label && !it.near_label.startsWith("in ") ? ` · ${esc(it.near_label)}` : ""}</span>
      <span class="offer-facts"><b>${fmtEur(it.price)}</b><span>${facts}</span></span>
      <span class="cover ${c.cls}">${c.percent == null ? "" : `<b>${c.percent} %</b>`}<span>${esc(c.label)}</span>${meterHtml(c)}</span></span></button>`;
}

function renderOffers(data, s, near) {
  const all = near ? s.near : s.top;
  setHtml($("#start-offers"), data.items.length ? `${head(near ? "Am nächsten dran" : "Beste Angebote", all > data.items.length ? `Alle ${all} ansehen` : "", `data-group="${near ? "near" : "top"}"`)}
    <div class="offers">${data.items.map((it) => offerHtml(it, s.near_from)).join("")}</div>` : "");
}

// ------------------------------------------------------------------ Anfragen und Unterlagen
function renderInq(inq) {
  const parts = Object.entries(INQ).map(([key, [label, cls]]) => ({ label, cls, n: inq.items.filter((i) => i.shown_state === key).length })).filter((p) => p.n);
  const last = inq.items.slice().sort((a, b) => (lastOf(a) < lastOf(b) ? 1 : -1)).slice(0, 4);
  setHtml($("#start-inq"), head("Anfragen", inq.items.length ? "Alle ansehen" : "", 'data-go="anfragen"') + (inq.items.length ? `<div class="group">
      <div class="sum"><div class="sum-num"><b>${inq.items.length}</b> ${inq.items.length === 1 ? "Objekt" : "Objekte"} angeschrieben</div>
        <div class="split" aria-hidden="true">${parts.map((p) => `<i class="${p.cls}" style="flex-grow:${p.n}"></i>`).join("")}</div>
        <div class="legend">${parts.map((p) => `<span class="status ${p.cls}">${p.n} ${esc(p.label[0].toLowerCase() + p.label.slice(1))}</span>`).join("")}</div></div>
      ${last.map((it) => `<button class="row" data-inq="${esc(it.uid)}"><span class="row-main"><span class="row-title">${esc(it.title)}</span>
        <span class="row-sub"><span class="status ${INQ[it.shown_state][1]}">${INQ[it.shown_state][0]}</span></span></span><span class="row-side">${ago(lastOf(it))}</span>${chevron}</button>`).join("")}</div>`
    : `<div class="group blank"><span class="badge-icon blue">${icon("mail")}</span><b>Noch niemand angeschrieben</b>
      <p>${inq.auto ? "Nach der nächsten Suche schreibt ImmoRadar die Anbieter der passenden Wohnungen an." : "Der automatische Versand ist aus. Sobald er freigegeben ist, steht hier, wer geantwortet hat."}</p></div>`));
}

function renderDocs(items) {
  const docs = items.flatMap((it) => it.documents.filter((d) => d.kind !== "aussortiert").map((d) => ({ ...d, object: it.title })));
  const last = docs.slice().sort((a, b) => (a.added_at < b.added_at ? 1 : -1)).slice(0, 5);
  const objects = items.filter((it) => it.documents.some((d) => d.kind !== "aussortiert")).length;
  remember(docs);
  setHtml($("#start-docs"), head("Unterlagen", docs.length ? "Alle ansehen" : "", 'data-go="unterlagen"') + (docs.length ? `<div class="group">
      <div class="sum"><div class="sum-num"><b>${docs.length}</b> ${docs.length === 1 ? "Datei" : "Dateien"} zu ${objects} ${objects === 1 ? "Objekt" : "Objekten"}</div></div>
      ${last.map((d) => `<div class="row-wrap" data-doc="${esc(d.id)}"><button class="row" data-doc-act="open">${docIcon(d.name)}<span class="row-main"><span class="row-title">${esc(d.name)}</span>
        <span class="row-sub">${esc(kindLabel(d.kind))} · ${esc(d.object)}</span></span><span class="row-side">${ago(d.added_at)}</span></button></div>`).join("")}</div>`
    : `<div class="group blank"><span class="badge-icon blue">${icon("folder")}</span><b>Noch keine Unterlagen</b>
      <p>PDFs aus den Antworten werden hier von selbst einsortiert und auf dem Mac gespeichert.</p></div>`));
}

/** Lädt alles für die Übersicht. Rückgabe: Anzahl der Punkte, die zu erledigen sind. */
export async function loadStart(stats, status) {
  renderTiles(stats);
  let near = false;
  const best = async () => {
    const top = await api("/api/listings?only_top=true&limit=3&sort=beste");
    if (top.items.length) return top;
    near = true;
    return api("/api/listings?only_near=true&limit=3&sort=beste");
  };
  const [offers, inq, docs] = await Promise.all([best(), api("/api/inquiries"), api("/api/documents")]);
  useKinds(docs.arten);
  const todo = todoList(inq, status);
  renderTodo(todo);
  renderOffers(offers, stats, near);
  renderInq(inq);
  renderDocs(docs.items);
  return todo.length;
}

export function initStart({ openDrawer, showGroup, reload }) {
  const box = $("#view-uebersicht");
  bindDocs(box, reload);
  box.addEventListener("click", (e) => {
    const t = (sel) => e.target.closest(sel);
    if (t("[data-group]")) showGroup(t("[data-group]").dataset.group);
    else if (t("[data-inq]")) showInquiry(t("[data-inq]").dataset.inq);
    else if (t(".offer")) openDrawer(t(".offer").dataset.uid);
  });
}
