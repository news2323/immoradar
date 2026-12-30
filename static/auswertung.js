// Unterlagen → ein Angebot: Auswertung durch Claude und alle Dateien auf einer eigenen Seite. Gelesen wird am Mac
// (auswertung.py), hier steht das Ergebnis. Jede Fundstelle öffnet die Datei auf der richtigen Seite.
import { $, esc, fmtEur, fmtNum, fmtWhen, copyText, count, icon, setHtml, toast, coverOf } from "./util.js?v=98885a948b";
import { CLOUD, api, macState, person, refresh } from "./cloud.js?v=98885a948b";
import { bindDocs, docsHtml, factsOf, openDoc, remember, showInquiry, prepareReply, canReply, knowInquiries } from "./post.js?v=98885a948b";

let app = {};
const page = { uid: null, it: null, data: null, timer: null };
export const openObject = () => (page.uid && page.it ? { uid: page.uid, label: `${page.it.municipality || page.it.city || "Angebot"}, ${fmtEur(page.it.price)}` } : null);

const pages = (n) => count(n, "Seite", "Seiten");
const nameOf = (id) => page.it.documents.find((d) => d.id === id)?.name;
const later = (text) => (CLOUD ? `${text} ${macState().on ? "Das dauert ein paar Minuten." : "Das passiert, sobald der Mac wieder an ist."}` : text);

/** Hat der Mac auf dieser Seite wenigstens ein Zitat wiedergefunden? */
function unsure(q) {
  const notes = page.data.dateien[q.id], items = notes && !notes.fehler ? [...notes.werte, ...notes.punkte].filter((x) => x.seite === q.seite) : [];
  return items.length > 0 && items.every((x) => x.belegt === false);
}
function sourceHtml(q) {
  const name = q && nameOf(q.id);
  if (!name) return "";
  return `<button type="button" class="source-link ${unsure(q) ? "unsure" : ""}" data-source="${esc(q.id)}" data-page="${q.seite || ""}" title="${unsure(q) ? "Das Zitat ließ sich auf der Seite nicht wiederfinden. Bitte selbst nachsehen. " : ""}${esc(name)}">${esc(name.replace(/\.\w{2,5}$/, ""))}${q.seite ? `, S. ${q.seite}` : ""}</button>`;
}

// ------------------------------------------------------------------ Die Auswertung
const WEIGHT = { kritisch: ["err", "Kritisch"], pruefen: ["warn", "Nachfragen"], gut: ["ok", "Gut"], info: ["", "Gut zu wissen"] };
const pointHtml = (p, sources) => `<li><span class="dot ${WEIGHT[p.gewicht][0]}" role="img" aria-label="${WEIGHT[p.gewicht][1]}" title="${WEIGHT[p.gewicht][1]}"></span><div><b>${esc(p.titel)}</b><p>${esc(p.text)}</p>${sources ? `<p class="sources">${sources}</p>` : ""}</div></li>`;

function calcHtml(c) {
  if (!c || c.nachher.ratio == null) return "";
  const cover = (x) => coverOf({ quickcheck: x }).percent, before = c.vorher.ratio == null ? "" : ` statt ${cover(c.vorher)} %`;
  const names = { rent_monthly: ["Kaltmiete", fmtEur], hausgeld: ["Hausgeld", fmtEur], year_built: ["Baujahr", String], living_area: ["Wohnfläche", (v) => `${fmtNum(v)} m²`], units: ["Wohnungen", String], rented: ["", (v) => (v ? "vermietet" : "frei")] };
  const values = Object.entries(c.werte).map(([k, v]) => `${names[k][0]} ${names[k][1](v)}`.trim()).join(", ");
  return `<div class="hint-box calc-box"><p><b>${esc(values)}</b> laut Unterlagen. Damit deckt die Miete <b>${cover(c.nachher)} %</b> der Kosten${before}, im Monat ${c.nachher.gap_month < 0 ? "fehlen" : "bleiben"} ${fmtEur(Math.abs(c.nachher.gap_month))}.</p>
    <button class="btn small" data-act="werte">In die Rechnung übernehmen</button></div>`;
}

function resultHtml(d) {
  const r = d.ergebnis;
  const more = d.neu.length && !["laeuft", "wartet"].includes(d.stand) ? `<div class="hint-box"><p><b>${count(d.neu.length, "neue Datei ist", "neue Dateien sind")} noch nicht dabei.</b>${d.seiten ? ` Das sind ${pages(d.seiten)}.` : ""}</p>${d.bereit ? '<button class="btn small" data-act="auswerten">Dazunehmen</button>' : ""}</div>` : "";
  const values = r.zahlen.map((z) => `<div class="line"><span>${esc(z.bezeichnung)}${z.hinweis ? `<small>${esc(z.hinweis)}</small>` : ""}</span><b>${esc(z.betrag)}<small>${sourceHtml(z.quelle)}</small></b></div>`).join("");
  const missing = r.fehlt.map((x) => `<li><span class="dot ${x.wichtig ? "warn" : ""}"></span><div><b>${esc(x.was)}</b><p>${esc(x.warum)}</p></div></li>`).join("");
  return `<p class="dossier-sum">${esc(r.fazit)}</p>${more}
    <div class="dossier-cols"><div>
      <section><h4>Auffälligkeiten</h4>${r.punkte.length ? `<ul class="points">${r.punkte.map((p) => pointHtml(p, p.quellen.map(sourceHtml).filter(Boolean).join(""))).join("")}</ul>` : '<p class="hint">Nichts Besonderes gefunden.</p>'}</section>
      ${missing ? `<section><h4>Das fehlt noch</h4><ul class="points">${missing}</ul></section>` : ""}</div><div>
      <section class="first"><h4>Wichtige Zahlen</h4>${values || '<p class="hint">Keine eindeutigen Zahlen gefunden.</p>'}${calcHtml(d.rechnung)}</section>
      ${r.fragen.length ? `<section><h4>Fragen an den Anbieter</h4><ol class="questions">${r.fragen.map((q) => `<li>${esc(q)}</li>`).join("")}</ol>
        <div class="actions wrap"><button class="btn small" data-act="kopieren">Kopieren</button>${canReply(page.uid) ? '<button class="btn small" data-act="antworten">In die Antwort übernehmen</button>' : ""}</div></section>` : ""}
    </div></div>
    <p class="hint">Claude hat das aus den Dateien gelesen, ihr entscheidet. Der Mac hat jedes Zitat auf seiner Seite gesucht; wo er es nicht gefunden hat, ist die Fundstelle orange. Lasst Wichtiges vor dem Kauf von Fachleuten prüfen.</p>`;
}

/** Warum hier niemand „Auswerten“ klicken kann: Claude ist nicht verbunden, oder es ist das Abo von jemand anderem. */
function whyNot(d) {
  const own = `<div class="actions wrap"><button class="btn" data-act="chat">In Claude fragen</button></div>`;
  if (d.fuer && d.fuer !== person() && CLOUD) return `<p>Ausgewertet wird über das Claude-Abo von ${esc(d.fuer)}, deshalb kann das nur ${esc(d.fuer)} starten. Willst du nicht warten, lade die Dateien unten herunter und häng sie in deinem eigenen Claude-Konto an.</p>${own}`;
  return CLOUD ? `<p>Dafür muss Claude am Mac verbunden sein, unter Einstellungen → Claude.</p>${own}` : '<p>Dafür meldest du dich einmal mit deinem Claude-Konto an.</p><div class="actions"><button class="btn btn-primary" data-act="einrichten">Einrichten</button></div>';
}

function evalHtml() {
  const d = page.data, busy = d.stand === "laeuft", waits = d.stand === "wartet", ready = d.bereit, n = d.lesbar;
  const state = busy ? `<p class="status busy wrap">${esc(d.schritt || "Wird vorbereitet")} …</p>` : waits ? `<p class="status warn wrap">${esc(d.hinweis || "Wartet auf das Kontingent")}. Die Auswertung macht dann von selbst weiter.</p>`
    : d.stand === "fehler" ? `<div class="notice err"><span>${esc(d.hinweis || "Das hat nicht geklappt")}.</span>${ready ? '<button class="btn small" data-act="auswerten">Nochmal</button>' : ""}</div>` : "";
  const head = `<div class="block-head"><h3>Auswertung</h3>${d.ergebnis ? `<span class="row-sub">${fmtWhen(d.am)}${d.von ? `, von ${esc(d.von)}` : ""}</span>` : ""}
    <div class="actions">${d.ergebnis ? `<button class="btn small" data-act="chat">Mit Claude besprechen</button>${busy || waits || !ready ? "" : '<button class="btn small" data-act="neu">Neu auswerten</button>'}` : ""}</div></div>`;
  if (d.ergebnis) return head + state + resultHtml(d);
  if (state) return head + state;
  if (!n) return `${head}<p>Sobald Dateien da sind, liest Claude sie, schreibt die wichtigen Zahlen und Auffälligkeiten heraus und sagt, was noch fehlt.</p>`;
  return `${head}<p>Claude liest ${n === 1 ? "die Datei" : `die ${n} Dateien`}, schreibt die wichtigen Zahlen und Auffälligkeiten heraus, jede mit Fundstelle, und sagt, was noch fehlt und was ihr fragen solltet.</p>
    ${ready ? `<div class="actions wrap"><button class="btn btn-primary" data-act="auswerten">Auswerten</button><span class="hint">${d.seiten ? `${pages(d.seiten)}, kostet nichts extra` : "Kostet nichts extra"}</span></div>` : whyNot(d)}`;
}

/** Unter jeder Datei: was darin steht. */
function noteHtml(doc) {
  const n = page.data?.dateien[doc.id];
  if (!n) return "";
  if (n.fehler) return `<p class="doc-note hint">Nicht ausgewertet: ${esc(n.fehler)}</p>`;
  const place = (x) => `${x.seite ? `<button type="button" class="source-link ${x.belegt === false ? "unsure" : ""}" data-source="${esc(doc.id)}" data-page="${x.seite}">Seite ${x.seite}</button>` : ""}${x.zitat ? `<q>${esc(x.zitat)}</q>` : ""}${x.belegt === false ? '<span class="why">Zitat dort nicht gefunden, bitte nachsehen</span>' : ""}`;
  return `<details class="fold doc-note"><summary>${esc(n.art)}${n.zeitraum ? `, ${esc(n.zeitraum)}` : ""}${icon("chevron")}</summary><p>${esc(n.zusammenfassung)}</p>
    ${n.werte.length ? `<ul class="points">${n.werte.map((w) => `<li><span class="dot"></span><div><b>${esc(w.bezeichnung)}: ${esc(w.betrag)}</b>${w.gilt_fuer === "ganzes Haus" ? " (ganzes Haus)" : ""}<p class="sources">${place(w)}</p></div></li>`).join("")}</ul>` : ""}
    ${n.punkte.length ? `<ul class="points">${n.punkte.map((p) => pointHtml(p, place(p))).join("")}</ul>` : ""}</details>`;
}

// ------------------------------------------------------------------ Seite
function render() {
  const { it } = page, box = $("#doc-page");
  if (!box.children.length) box.innerHTML = '<div id="dossier-head"></div><section class="calm" id="dossier-eval"></section><section id="dossier-docs"></section>';
  setHtml($("#dossier-head"), `<button type="button" class="back show" data-act="liste">${icon("chevron")}Alle Unterlagen</button><h2>${esc(it.title)}</h2>
    <p class="row-sub wrap">${esc(factsOf(it))} · <button class="link" data-act="objekt">Zum Objekt</button>${it.sent_at ? ' · <button class="link" data-act="mails">E-Mails</button>' : ""}${it.url ? ` · <a href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a>` : ""}</p>`);
  setHtml($("#dossier-eval"), page.data ? evalHtml() : '<p class="status busy">Wird geladen …</p>');
  const open = new Set([...box.querySelectorAll(".doc-note[open]")].map((x) => x.previousElementSibling?.dataset.doc));
  if (setHtml($("#dossier-docs"), `<div class="head"><h2>Dateien</h2></div>${docsHtml(it, it.documents, noteHtml)}`)) box.querySelectorAll(".doc-note").forEach((x) => { if (open.has(x.previousElementSibling?.dataset.doc)) x.open = true; });
}

async function load(items = null) {
  const { uid } = page;
  const [docs, data] = await Promise.all([items || api("/api/documents"), api(`/api/auswertung/${encodeURIComponent(uid)}`), knowInquiries()]);
  if (page.uid !== uid) return;
  const it = (docs.items || docs).find((x) => x.uid === uid);
  if (!it) { app.setView("unterlagen"); return; }
  Object.assign(page, { it, data });
  remember(it.documents);
  render();
  app.chatPlace();
  clearTimeout(page.timer);
  if (["laeuft", "wartet"].includes(data.stand)) page.timer = setTimeout(async () => { try { if (CLOUD) await refresh(); if (page.uid === uid && !$("#doc-page").hidden) await load(); } catch (_) { /* nächster Versuch folgt */ } }, CLOUD ? 15e3 : data.stand === "wartet" ? 30e3 : 1500);
}

/** items: die Liste, falls sie gerade geladen wurde. */
export async function showObject(uid, items) {
  if (page.uid !== uid) { Object.assign(page, { uid, it: null, data: null }); $("#doc-page").replaceChildren(); }
  await load(items);
}
export function leaveObject() { clearTimeout(page.timer); page.uid = null; }

async function start(again) {
  const d = page.data;
  if (again && !confirm(`Alle ${d.lesbar} Dateien noch einmal lesen? Das braucht noch einmal ungefähr so viel von deinem Kontingent wie beim ersten Mal. Neue Dateien nimmt „Dazunehmen“ allein dazu.`)) return;
  try {
    await api(`/api/auswertung/${encodeURIComponent(page.uid)}`, { method: "POST", body: JSON.stringify({ neu: !!again }) });
    if (CLOUD) toast(later("Der Mac wertet die Unterlagen aus."), 4000);
  } catch (e) { toast(e.message, 6000); }
  load().catch((e) => toast(e.message));
}

export function initDossier(functions) {
  app = functions;
  const box = $("#doc-page"), reload = () => load().catch((e) => toast(e.message));
  bindDocs(box, () => { reload(); app.refreshStats(); });
  box.addEventListener("click", async (e) => {
    const source = e.target.closest("[data-source]"), act = e.target.closest("[data-act]")?.dataset.act, d = page.data;
    if (source) { const doc = page.it.documents.find((x) => x.id === source.dataset.source); if (doc) openDoc(doc, +source.dataset.page || 0).catch((x) => toast(x.message)); return; }
    if (act === "liste") app.setView("unterlagen");
    if (act === "objekt") app.openDrawer(page.uid);
    if (act === "mails") showInquiry(page.uid);
    if (act === "auswerten") start(false);
    if (act === "neu") start(true);
    if (act === "chat") app.openChat({ about: true });
    if (act === "einrichten") app.setView("claude");
    const text = d?.ergebnis?.fragen.map((q, i) => `${i + 1}. ${q}`).join("\n");
    if (act === "kopieren") copyText(text).then((ok) => toast(ok ? "Fragen kopiert" : "Kopieren ging nicht"));
    if (act === "antworten") prepareReply(page.uid, text).catch((x) => toast(x.message, 6000));
    if (act === "werte") {
      try {
        const r = await api(`/api/listings/${encodeURIComponent(page.uid)}/werte`, { method: "PUT", body: JSON.stringify({ werte: d.rechnung.werte }) });
        toast(r.ausstehend ? later("Gespeichert, der Mac rechnet neu.") : "Übernommen und neu gerechnet", 4000);
      } catch (x) { toast(x.message, 6000); }
      reload(); app.refreshStats();
    }
  });
}
