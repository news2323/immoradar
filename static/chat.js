// Gespräche mit Claude: eine Spalte rechts neben der Seite, auf schmalen Bildschirmen darüber.
//   Wem das Abo gehört: Gefragt und gerechnet wird am Mac (chat.py). Online gehen Fragen als Änderung dorthin, die
//   Antworten holt cloud.js verschlüsselt ab.
//   Alle anderen fragen über ihr eigenes Claude-Konto: Hier entsteht der Text dafür, sie fügen ihn dort ein (uebergabe.js).
import { $, esc, ago, copyText, fmtNext, icon, setHtml, toast, randomId } from "./util.js?v=c463cf6e69";
import { CLOUD, api, macState, person } from "./cloud.js?v=c463cf6e69";
import { briefing } from "./uebergabe.js?v=c463cf6e69";

const TAB = randomId();             // Claude öffnet Seiten nur in dem Tab, in dem gefragt wurde
const store = { get: (k) => { try { return sessionStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (_) { /* egal */ } } };
let app = {};                       // Funktionen aus app.js
// id: das offene Gespräch, null = ein neues. sent: gerade abgeschickt, steht noch nicht im Stand vom Mac. take: Frage für das eigene Konto
const talk = { open: false, id: null, view: null, list: [], ready: null, owner: null, pause: null, listing: false, about: true, sent: null, take: null, known: new Set(), timer: null, error: "" };

const docked = () => matchMedia("(min-width: 1100px)").matches;
const working = () => !!talk.sent || talk.view?.stand === "arbeitet";
const me = () => (CLOUD ? person() : talk.me);
const owns = () => !CLOUD || (!!talk.owner && me() === talk.owner);
/** Antwortet Claude hier, oder geht die Frage ins eigene Konto? */
const direct = () => (CLOUD ? !!talk.ready && owns() : talk.ready !== false);

// ------------------------------------------------------------------ Text von Claude: ein kleiner Teil von Markdown
function inline(text) {
  return text.replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replace(/(^|[\s(„])\*([^*\s][^*]*)\*(?=$|[\s).,;:!?“])/g, "$1<i>$2</i>")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, to) => {
      const [, what, uid] = /^(angebot|anfrage):([\w:.-]+)$/.exec(to) || [];
      if (uid) return `<button type="button" class="link" data-${what === "angebot" ? "offer" : "letter"}="${uid}">${label}</button>`;
      const host = /^https:\/\/([\w.-]+)(?=[/?#]|$)/.exec(to)?.[1];
      return host ? `<a href="${to}" target="_blank" rel="noopener noreferrer">${label}</a>${label.includes(host) ? "" : ` (${host.replace(/^www\./, "")})`}` : label;
    });
}

export function markdown(source) {
  const lines = esc(source).split("\n"), out = [];
  let list = null, para = [];
  const flush = () => {
    if (para.length) out.push(`<p>${inline(para.join("<br>"))}</p>`);
    if (list) out.push(`<${list.tag}>${list.items.map((x) => `<li>${inline(x)}</li>`).join("")}</${list.tag}>`);
    para = []; list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], item = /^\s*(?:([-*•])|(\d+)[.)])\s+(.*)$/.exec(line), head = /^#{1,6}\s+(.*)$/.exec(line);
    if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1] || "")) {
      flush();
      const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((x) => x.trim()), right = cells(lines[i + 1]).map((x) => /-:$/.test(x));
      const row = (r, tag) => `<tr>${cells(r).map((x, n) => `<${tag}${right[n] ? ' class="num"' : ""}>${inline(x)}</${tag}>`).join("")}</tr>`;
      let body = "", k = i + 2;
      for (; /^\s*\|/.test(lines[k] || ""); k++) body += row(lines[k], "td");
      out.push(`<div class="table-wrap"><table class="table"><thead>${row(line, "th")}</thead><tbody>${body}</tbody></table></div>`);
      i = k - 1;
    } else if (head) { flush(); out.push(`<h4>${inline(head[1])}</h4>`); }
    else if (item) {
      const tag = item[2] ? "ol" : "ul";
      if (list?.tag !== tag) { flush(); list = { tag, items: [] }; }
      list.items.push(item[3]);
    } else if (!line.trim() || /^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { if (!list || !/^\s*(?:[-*•]|\d+[.)])\s/.test(lines[i + 1] || "")) flush(); }
    else if (list && /^\s{2,}/.test(line)) list.items[list.items.length - 1] += `<br>${line.trim()}`;
    else { if (list) flush(); para.push(line); }
  }
  flush();
  return out.join("");
}

// ------------------------------------------------------------------ Darstellung
const stepHtml = (s) => `<li class="${s.laeuft ? "busy" : s.ok ? "ok" : "no"}">${s.ok ? icon("check") : ""}<span>${esc(s.text)}</span></li>`;

/** Arbeitsschritte: Was sich geändert hat, steht immer da, der Rest klappt nach der Antwort zusammen. */
function partsHtml(parts, running) {
  let out = "", steps = [];
  const flush = (last) => {
    if (!steps.length) return;
    const open = last && running, quiet = open ? [] : steps.filter((s) => s.aendert == null && !s.laeuft), loud = steps.filter((s) => !quiet.includes(s));
    if (quiet.length) out += `<details class="chat-steps"><summary>${quiet.length === 1 ? esc(quiet[0].text) : `${quiet.length} Schritte`}${icon("chevron")}</summary><ul>${quiet.map(stepHtml).join("")}</ul></details>`;
    if (loud.length) out += `<ul class="chat-steps">${loud.map(stepHtml).join("")}</ul>`;
    steps = [];
  };
  for (const p of parts) {
    if (p.art === "schritt") { steps.push(p); continue; }
    flush(false);
    if (p.art === "text") out += `<div class="chat-text">${markdown(p.text)}</div>`;
    if (p.art === "hinweis") out += `<p class="hint">${esc(p.text)}</p>`;
    if (p.art === "frage") {
      out += `<div class="ask"><h3>${p.punkte.length > 1 ? "Soll ich das machen?" : esc(p.punkte[0])}</h3>${p.punkte.length > 1 ? `<ul>${p.punkte.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>` : ""}
        ${p.antwort ? `<p>${p.antwort === "ja" ? "Ja" : "Nein"}, ${esc(p.von)}</p>` : !direct() ? "<p>Noch nicht beantwortet</p>" : `<div class="actions"><button class="btn btn-primary" data-answer="ja">Ja</button><button class="btn" data-answer="nein">Nein</button></div>`}</div>`;
    }
  }
  flush(true);
  return out;
}

const bubble = (m) => `<div class="chat-me">${m.wer !== me() ? `<small>${esc(m.wer)}</small>` : ""}<p>${esc(m.text)}</p></div>`;

/** Was gerade geschieht, solange noch nichts zu lesen ist. */
function waitText() {
  if (!CLOUD || !talk.sent) return "Denkt nach …";
  if (!macState().on) return "Der Mac ist gerade aus. Claude antwortet, sobald er wieder an ist.";
  return asleep() ? "Der Mac meldet sich gerade nicht, vermutlich schläft er. Claude antwortet, sobald er aufwacht. Du kannst die Seite so lange schließen." : "Wird an den Mac geschickt. Das dauert ein paar Sekunden …";
}
const asleep = () => CLOUD && (!macState().on || Date.now() - (talk.sent?.at || Date.now()) >= 45e3);

function talkHtml() {
  const v = talk.view, messages = [], busy = working();
  for (const m of v?.nachrichten || []) {         // eine Antwort in mehreren Schritten steht als eine da
    const before = messages[messages.length - 1];
    if (!m.wer && before && !before.wer) before.teile = [...before.teile, ...m.teile]; else messages.push({ ...m });
  }
  if (talk.sent) messages.push({ wer: me(), text: talk.sent.text });
  const last = messages[messages.length - 1];
  const html = messages.map((m) => (m.wer ? bubble(m) : `<div class="chat-claude">${partsHtml(m.teile, busy && m === last)}</div>`));
  const quiet = busy && (last?.wer || !last?.teile?.some((p) => p.laeuft || (p.art === "text" && p === last.teile[last.teile.length - 1])));
  if (quiet) html.push(`<p class="status busy wrap">${waitText()}</p>${talk.sent && asleep() ? '<div class="actions"><button class="btn small" data-chat="mitnehmen">Stattdessen in der Claude-App fragen</button></div>' : ""}`);
  if (v?.stand === "fehler" && !talk.sent) html.push(`<div class="notice err"><span>${esc(v.hinweis || "Das hat nicht geklappt")}.</span>${direct() ? '<button class="btn small" data-chat="nochmal">Nochmal</button>' : ""}</div>`);
  if (talk.error) html.push(`<div class="notice err"><span>${esc(talk.error)}</span></div>`);
  if (v && !direct()) html.push(`<p class="hint">${owns() ? "Weiterschreiben geht wieder, sobald Claude am Mac verbunden ist." : `Dieses Gespräch hat ${esc(v.von)} geführt. Unter „Neu“ stellst du eigene Fragen.`}</p>`);
  else if (v?.lang && !busy) html.push('<p class="hint">Dieses Gespräch ist lang, jede Frage braucht jetzt mehr vom Kontingent. Für ein neues Thema fang am besten ein neues an.</p>');
  return html;
}

const IDEAS = { angebot: ["Rechnet sich dieses Angebot?", "Was dürfte es kosten, damit es aufgeht?", "Was sollte ich den Anbieter fragen?"],
  versteigerung: ["Worauf muss ich bei dieser Versteigerung achten?", "Ab welcher Wohnfläche geht die Rechnung auf?", "Bis zu welchem Gebot rechnet es sich?"],
  unterlagen: ["Was steht Wichtiges in den Unterlagen?", "Welche Unterlagen fehlen noch?", "Kommt eine Sonderumlage auf uns zu?"],
  antwort: ["Schreib eine Antwort als Entwurf", "Was schreibt der Anbieter?", "Welche Unterlagen fehlen noch?"],
  entwurf: ["Mach die Anfrage kürzer", "Frag auch nach der letzten Mieterhöhung", "Rechnet sich dieses Angebot?"],
  sonst: ["Welche Angebote sind am nächsten dran?", "Was steht gerade an?"] };
const LAST = { hier: "Zeig mir Wohnungen in Augsburg bis 250.000 €", dort: "Vergleich die Angebote auf der Merkliste" };

const ideasHtml = (place) => `<div class="chat-ideas">${(place.uid && talk.about ? IDEAS[place.about] : [...IDEAS.sonst, direct() ? LAST.hier : LAST.dort]).map((x) => `<button class="btn" data-idea>${x}</button>`).join("")}</div>`;

function emptyHtml(place) {
  if (!CLOUD && talk.ready === false) {
    return `<div class="chat-empty"><h3>Claude ist noch nicht verbunden</h3><p>Dafür meldest du dich einmal mit deinem Claude-Konto an. Es läuft über dein Abo und kostet nichts extra.</p>
      <button class="btn btn-primary" data-chat="einrichten">Einrichten</button></div>`;
  }
  if (direct()) {
    return `<div class="chat-empty"><h3>Was möchtest du wissen?</h3><p>Claude prüft Angebote mit eurer Rechnung, spielt andere Preise und Zinsen durch, trägt Dinge ein und öffnet Seiten für dich.</p>
      ${talk.pause ? `<p class="status warn wrap">Dein Claude-Kontingent ist gerade aufgebraucht. Weiter geht es ${fmtNext(talk.pause, "ab")}.</p>` : ""}${ideasHtml(place)}</div>`;
  }
  return `<div class="chat-empty"><h3>Was möchtest du wissen?</h3><p>Du fragst über dein eigenes Claude-Konto, ein kostenloses reicht. Schreib hier deine Frage. ImmoRadar packt dazu, was Claude für die Antwort braucht, und du fügst alles dort ein.</p>
    ${ideasHtml(place)}</div>`;
}

// ------------------------------------------------------------------ Die Frage ins eigene Claude-Konto mitnehmen
const CLAUDE = "https://claude.ai/new";
const paste = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘V" : "Strg+V";

function takeHtml() {
  const t = talk.take, asked = bubble({ wer: me(), text: t.question });
  if (t.busy) return [asked, '<p class="status busy">Wird zusammengestellt …</p>'];
  return [asked, `<div class="ask take"><h3>${t.copied ? "Kopiert. Jetzt weiter in Claude" : "Fast fertig"}</h3>
      <ol>${t.copied ? "" : `<li>Kopier zuerst den Text. <button class="btn small" data-chat="kopieren">Text kopieren</button></li>`}
        <li><a class="btn ${t.copied ? "btn-primary" : ""}" href="${CLAUDE}" target="_blank" rel="noopener noreferrer">Claude öffnen</a></li>
        <li>Dort einfügen${matchMedia("(hover: hover)").matches ? ` (${paste})` : ""} und senden. Wird der Text zu einem Anhang, schreib „Los“ dazu.</li>
        <li>Rückfragen stellst du gleich dort weiter. Schlägt Claude eine Änderung vor, klick auf den Link. ImmoRadar fragt dich noch einmal, bevor etwas passiert.</li></ol></div>`,
    `<div class="take-more"><details class="fold"><summary>Text ansehen${icon("chevron")}</summary><textarea class="take-text" readonly aria-label="Text für Claude">${esc(t.text)}</textarea></details>${t.copied ? '<button type="button" class="link" data-chat="kopieren">Nochmal kopieren</button>' : ""}</div>`,
    `<p class="hint">Darin stehen ${t.uid ? "Angaben, Rechnung, Notizen, E-Mails und Auswertung zu diesem Angebot" : "eure Angebote und offenen Anfragen"}, ohne E-Mail-Adressen und Telefonnummern. Ob Anthropic daraus lernen darf, stellst du in deinem Konto unter Datenschutz ein.</p>`];
}

/** Muss direkt beim Klick laufen, sonst darf die Seite nicht kopieren. */
async function handOver(question) {
  question = question.trim();
  if (!question || talk.take?.busy) return;
  const place = app.place(), take = { question, uid: talk.about ? place.uid : null, busy: true }, text = briefing(question, take), copying = copyText(text);
  Object.assign(talk, { take, listing: false, error: "" });
  $("#chat-text").value = "";
  grow();
  render();
  try {
    take.text = await text;
    Object.assign(take, { copied: await copying, busy: false });
  } catch (e) {
    Object.assign(talk, { take: null, error: e.message });
    $("#chat-text").value = question;
    grow();
  }
  render();
  $("#chat-body").scrollTop = 0;
}

async function copyAgain() {
  const t = talk.take, ok = await copyText(t.text);
  if (ok) { t.copied = true; render(); toast("Kopiert"); return; }
  $("#chat .fold").open = true;             // der Browser erlaubt es nicht: zum Selbstkopieren markieren
  $("#chat .take-text").select();
  toast("Dein Browser lässt das nicht zu. Der Text ist markiert, kopier ihn von Hand.", 6000);
}

const listHtml = () => `<div class="chat-list">${talk.list.map((c) => `<div class="row"><button class="row-main" data-talk="${esc(c.id)}"><span class="row-title">${esc(c.titel)}</span><span class="row-sub">${esc(c.von)} · ${ago(c.am)}</span></button>
    ${owns() ? `<button class="icon-btn" data-delete="${esc(c.id)}" aria-label="Gespräch löschen" title="Löschen">${icon("close")}</button>` : ""}</div>`).join("") || '<div class="chat-empty"><p>Noch keine Gespräche.</p></div>'}</div>`;

/** Nur anfassen, was sich geändert hat: So bleibt markierter Text markiert, und nichts springt. */
function patchList(box, parts) {
  parts.forEach((html, i) => {
    if (!box.children[i]) box.append(document.createElement("div"));
    setHtml(box.children[i], html);
  });
  while (box.children.length > parts.length) box.lastChild.remove();
}

function render() {
  const box = $("#chat"), body = $("#chat-body"), place = app.place();
  box.hidden = !talk.open;
  document.documentElement.classList.toggle("chat-on", talk.open);
  $("#chat-open").classList.toggle("active", talk.open);
  if (!talk.open) return;
  const fresh = !talk.view && !talk.sent, reading = !!talk.view && !direct(), follow = body.scrollHeight - body.scrollTop - body.clientHeight < 60 || body.dataset.talk !== String(talk.id);
  $("#chat-title").textContent = talk.listing ? "Gespräche" : talk.view?.titel || "Claude";
  const list = $("#chat [data-chat=liste]");
  list.classList.toggle("active", talk.listing);
  list.hidden = !direct() && !talk.list.length;
  patchList(body, talk.listing ? [listHtml()] : talk.take ? takeHtml() : fresh && !talk.error ? [(CLOUD && talk.ready == null) || talk.id ? '<p class="status busy">Wird geladen …</p>' : emptyHtml(place)] : talkHtml());
  $("#chat-form").hidden = talk.listing || reading || (!CLOUD && talk.ready === false);
  $("#chat-send").title = direct() ? "Senden" : "Für Claude zusammenstellen";
  const chip = place.uid && talk.about ? place.label : "";
  setHtml($("#chat-about"), chip ? `<span>${esc(chip)}</span><button type="button" class="icon-btn" data-chat="ohne" aria-label="Ohne dieses Angebot fragen" title="Ohne dieses Angebot fragen">${icon("close")}</button>` : "");
  $("#chat-about").hidden = !chip;
  $("#chat-send").hidden = working() && !talk.sent && !talk.take;
  $("#chat-send").disabled = talk.take ? talk.take.busy : !!talk.sent;
  $("#chat-stop").hidden = !working() || !!talk.sent || !!talk.take;
  body.dataset.talk = String(talk.id);
  if (follow && !talk.listing && !talk.take) body.scrollTop = body.scrollHeight;
}

// ------------------------------------------------------------------ Was Claude auf der Seite tut
const PAGES = { merkliste: "favoriten", portale: "quellen", kontaktangaben: "versand" };

/** Eine Seite öffnen. Auf schmalen Bildschirmen tritt das Gespräch dafür zurück. */
function command(b) {
  if (!docked()) close();
  if (b.uid && b.seite === "anfragen") app.showInquiry(b.uid);
  else if (b.uid && b.seite === "unterlagen") app.showObject(b.uid);
  else if (b.uid) { if (b.seite) app.setView(PAGES[b.seite] || b.seite); app.openDrawer(b.uid); }
  else {
    app.closeDrawer();
    if (b.filter) app.showFiltered(b.filter);
    else if (b.rechner && Object.keys(b.rechner).length) app.fillCalculator(b.rechner);
    else app.setView(PAGES[b.seite] || b.seite);
  }
}

/** Neue Schritte: Befehle für diesen Tab ausführen und die Seite auffrischen, wenn sich Daten geändert haben. first: nur merken. */
function react(view, first) {
  const changed = new Set();
  view.nachrichten.forEach((m) => (m.teile || []).forEach((p, i) => {
    const key = `${m.nr}/${i}`;
    if (p.art !== "schritt" || p.laeuft || talk.known.has(key)) return;
    talk.known.add(key);
    if (first) return;
    if (p.aendert != null) changed.add(p.aendert);
    if (p.befehl?.tab === TAB) command(p.befehl);
  }));
  if (changed.size) app.changed(changed);
}

// ------------------------------------------------------------------ Laden
async function load() {
  if (!talk.id || (talk.sent && !talk.sent.there && !talk.view)) return;       // ein neues Gespräch gibt es erst, wenn die Frage angekommen ist
  const id = talk.id, had = talk.view;
  const v = await api(`/api/chats/${id}${had ? `?seit=${encodeURIComponent(had.ist)}` : ""}`);
  if (talk.id !== id || v.gleich) return;
  const waiting = had?.stand === "arbeitet" || !!talk.sent;
  if (talk.sent && v.nachrichten.some((m) => m.id === talk.sent.id)) talk.sent = null;
  talk.view = v;
  react(v, !had && !waiting);
  if (waiting && !working()) {          // fertig
    if (!talk.open) $("#chat-open").classList.add("news");
    loadList();
  }
  render();
}

async function loadList() {
  const r = await api("/api/chats").catch(() => null);
  if (!r) return;
  Object.assign(talk, { list: r.chats, ready: r.bereit, owner: r.fuer, pause: r.pause, me: r.ich });
  render();
}

/** Solange Claude arbeitet, wird oft nachgesehen, sonst selten: Der andere kann im selben Gespräch schreiben. */
function plan(soon = false) {
  clearTimeout(talk.timer);
  if (!talk.open && !working()) return;
  const ms = soon ? 50 : working() ? (CLOUD ? 3000 : document.hidden ? 1500 : 350) : CLOUD ? 30e3 : 5000;
  talk.timer = setTimeout(async () => {
    try { if (!document.hidden || working()) await load(); if (talk.sent) render(); else if (!soon && !working() && !document.hidden) await loadList(); } catch (e) { if (!talk.view && !talk.sent) { talk.id = null; render(); } }      // inzwischen gelöscht
    plan();
  }, ms);
}

function show(id) {
  Object.assign(talk, { id, view: null, sent: null, take: null, listing: false, error: "", known: new Set() });
  store.set("immo_chat", id || "");
  render();
  plan(true);
}

// ------------------------------------------------------------------ Fragen, antworten, anhalten
const change = (how, body = {}) => api(`/api/chats/${talk.id}/${how}`, { method: "POST", body: JSON.stringify({ ...body, tab: TAB }) });

async function send(text) {
  if (!direct() || talk.take) { handOver(text); return; }
  text = text.trim();
  if (!text || talk.sent || talk.view?.stand === "arbeitet") return;
  const place = app.place(), id = randomId();
  if (!talk.id) { talk.id = randomId(); store.set("immo_chat", talk.id); }
  Object.assign(talk, { sent: { id, text, at: Date.now() }, error: "" });
  $("#chat-text").value = "";
  grow();
  render();
  const body = $("#chat-body");
  body.scrollTop = body.scrollHeight;
  try {
    await change("frage", { id, text, ansicht: place.ansicht, uid: talk.about ? place.uid : null });
    if (talk.sent?.id === id) talk.sent.there = true;
  } catch (e) {
    Object.assign(talk, { sent: null, error: e.message });
    if (!talk.view) talk.id = null;
    if (!$("#chat-text").value) $("#chat-text").value = text;       // nichts Getipptes verlieren
    grow();
    render();
  }
  plan(true);
}

async function act(how, body) {
  const v = talk.view;
  if (how !== "stopp") {                // gleich zeigen, was geklickt ist. Der nächste Stand vom Mac bestätigt es
    const parts = v.nachrichten.flatMap((m) => m.teile || []), asked = parts.filter((p) => p.art === "frage" && !p.antwort).pop();
    if (how === "antwort" && asked) Object.assign(asked, { antwort: body.ja ? "ja" : "nein", von: me() });
    v.stand = "arbeitet";
    render();
  }
  try { await change(how, body); } catch (e) { toast(e.message, 5000); talk.view = null; }          // hat nicht geklappt: alles neu laden
  plan(true);
}

/** Das Feld wächst mit dem Text. */
function grow() {
  const el = $("#chat-text");
  el.style.height = "auto";
  el.style.height = `${Math.min(el.scrollHeight + 2, 180)}px`;
}

// ------------------------------------------------------------------ Öffnen und schließen
export function close() {
  talk.open = false;
  store.set("immo_chat_offen", "");
  render();
  plan();
}

/** about: zu diesem Angebot, dann beginnt ein neues Gespräch. */
export function openChat({ about = false } = {}) {
  talk.open = true;
  $("#chat-open").classList.remove("news");
  store.set("immo_chat_offen", "1");
  if (about && !working()) { talk.about = true; if (talk.view?.nachrichten.length || talk.listing || talk.take) show(null); }
  render();
  loadList();
  plan(true);
  if (docked() || !about) $("#chat-text").focus({ preventScroll: true });
}

/** Die Seite hat gewechselt: Der Bezug unter dem Gespräch zeigt, worum es jetzt geht. */
export function chatPlace() {
  talk.about = true;
  if (talk.open) render();
}

export function initChat(functions) {
  app = functions;
  const box = $("#chat"), field = $("#chat-text");
  $("#chat-open").onclick = () => (talk.open ? close() : openChat());
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.offer) { if (!docked()) close(); app.openDrawer(d.offer); }
    if (d.letter) { if (!docked()) close(); app.showInquiry(d.letter); }
    if ("idea" in d) send(b.textContent);
    if (d.answer) act("antwort", { ja: d.answer === "ja" });
    if (d.talk) show(d.talk);
    if (d.delete && confirm("Dieses Gespräch für euch beide löschen?")) {
      try { await api(`/api/chats/${d.delete}/loeschen`, { method: "POST", body: "{}" }); } catch (x) { toast(x.message); return; }
      talk.list = talk.list.filter((c) => c.id !== d.delete);
      if (talk.id === d.delete) Object.assign(talk, { id: null, view: null, sent: null });
      render();
    }
    if (d.chat === "zu") close();
    if (d.chat === "neu") { show(null); field.focus(); }
    if (d.chat === "liste") { talk.listing = !talk.listing; render(); if (talk.listing) loadList(); }
    if (d.chat === "ohne") { talk.about = false; render(); field.focus(); }
    if (d.chat === "nochmal") act("nochmal");
    if (d.chat === "stopp") act("stopp");
    if (d.chat === "mitnehmen") handOver(talk.sent.text);
    if (d.chat === "kopieren") copyAgain();
    if (d.chat === "einrichten") { if (!docked()) close(); app.setView("claude"); }
  });
  $("#chat-form").addEventListener("submit", (e) => { e.preventDefault(); send(field.value); });
  field.addEventListener("input", grow);
  field.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && matchMedia("(hover: hover)").matches) { e.preventDefault(); send(field.value); }      // am Handy macht Enter eine neue Zeile
  });
  box.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); $("#chat-open").focus(); } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && (talk.open || working())) plan(true); });
  talk.id = store.get("immo_chat") || null;
  talk.open = store.get("immo_chat_offen") === "1" && docked();
  loadList();
  if (talk.open) { render(); plan(true); }
}
export const chatChanged = () => loadList();
