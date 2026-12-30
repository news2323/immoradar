// Woher das Dashboard seine Daten hat:
//   am Mac   direkt von der API des Servers (/api/…)
//   online   verschlüsselte Dateien aus dem privaten Daten-Repo auf GitHub. Entschlüsselt wird erst hier im Browser.
// Änderungen im Online-Dashboard werden als verschlüsselte Dateien unter aktionen/ abgelegt; der Mac führt sie aus
// (jede Minute, solange er an ist). Bis dahin zeigt das Dashboard sie schon als „ausstehend“ an.
import { esc, randomId } from "./util.js?v=c463cf6e69";

export const CLOUD = document.documentElement.hasAttribute("data-online");
export const MAX_FILE = 60 * 1024 * 1024;
const PART = 8 * 1024 * 1024;
const KEY = "immoradar_zugang";
const MAGIC = [0x49, 0x52, 0x31, 0];            // „IR1“

export class NeedLogin extends Error {}

// ------------------------------------------------------------- am Mac
async function localApi(path, opts = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...opts });
  if (!res.ok) {
    let msg = `Fehler ${res.status}`;
    try { msg = (await res.json()).detail || msg; } catch (_) { /* keine Meldung dabei */ }
    throw new Error(typeof msg === "string" ? msg : `Fehler ${res.status}`);
  }
  return res.json();
}

export const api = (path, opts) => (CLOUD ? cloudApi(path, opts) : localApi(path, opts));

// ---------------------------------------------------- Verschlüsselung
const enc = new TextEncoder(), dec = new TextDecoder();
const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const toB64 = (bytes) => new Promise((ok, fail) => {
  const r = new FileReader();
  r.onload = () => ok(r.result.slice(r.result.indexOf(",") + 1));
  r.onerror = () => fail(new Error("Datei nicht lesbar"));
  r.readAsDataURL(new Blob([bytes]));
});

let session = null, dataKey = null;
for (const store of CLOUD ? [localStorage, sessionStorage] : []) {
  try { session = session || JSON.parse(store.getItem(KEY) || "null"); } catch (_) { /* unlesbar = nicht angemeldet */ }
}
export const person = () => session?.name || "";

async function aes() {
  if (!dataKey) dataKey = await crypto.subtle.importKey("raw", fromB64(session.key), "AES-GCM", false, ["encrypt", "decrypt"]);
  return dataKey;
}

async function unseal(path, buf) {
  const b = new Uint8Array(buf);
  if (!MAGIC.every((x, i) => b[i] === x)) throw new Error("Unbekanntes Dateiformat");
  try {
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(4, 16), additionalData: enc.encode(path) }, await aes(), b.subarray(16));
  } catch (_) {
    throw new NeedLogin("Die Zugänge wurden erneuert. Bitte mit dem neuen Passwort anmelden.");
  }
}

async function seal(path, bytes) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(path) }, await aes(), bytes);
  return new Blob([new Uint8Array(MAGIC), iv, ct]);
}

async function gunzipJson(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

// ------------------------------------------------------------- GitHub
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function gh(path, { method = "GET", body, etag, raw = true } = {}) {
  const headers = { Authorization: `Bearer ${session.token}`, Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json" };
  if (etag) headers["If-None-Match"] = etag;
  if (body) headers["Content-Type"] = "application/json";
  let r;
  try {
    r = await fetch(`${session.api || "https://api.github.com"}/repos/${session.repo}/contents/${path}`, { method, body, headers, cache: "no-store" });
  } catch (_) { throw new Error("Keine Verbindung. Bitte Internet prüfen."); }
  if (r.status === 401) throw new NeedLogin("Der Zugang gilt nicht mehr. Bitte neu anmelden.");
  if (r.status === 403 || r.status === 429) throw new Error("GitHub lässt gerade keine weiteren Abrufe zu. Bitte in ein paar Minuten noch einmal.");
  return r;
}

async function putFile(path, blob) {
  const body = JSON.stringify({ message: "Änderung", content: await toB64(await blob.arrayBuffer()) });
  for (let i = 0; i < 6; i++) {
    const r = await gh(path, { method: "PUT", body, raw: false });
    if (r.ok) return;
    if (r.status === 422 && i) return;          // beim Versuch davor doch angekommen
    if (r.status !== 409) throw new Error(`Speichern fehlgeschlagen (${r.status})`);
    await wait(300 * 2 ** i + Math.random() * 300);         // gleichzeitig schreibt jemand anderes
  }
  throw new Error("Speichern fehlgeschlagen, bitte noch einmal");
}

const cache = {};       // Pfad → { etag, value }: unveränderte Dateien werden nicht noch einmal geladen
async function load(path) {
  const r = await gh(path, { etag: cache[path]?.etag });
  if (r.status === 304) return false;
  if (r.status === 404) { const had = !!cache[path]; delete cache[path]; return had; }
  if (!r.ok) throw new Error(`GitHub meldet Fehler ${r.status}`);
  cache[path] = { etag: r.headers.get("ETag"), value: await gunzipJson(await unseal(path, await r.arrayBuffer())) };
  return true;
}

// -------------------------------------------------------- Stand laden
const actions = new Map();      // Kennung → Änderung, die der Mac noch nicht ausgeführt hat
let listTag = null;
let view = null;                // Stand vom Mac + ausstehende Änderungen
const post = () => cache["post.bin"]?.value, offers = () => cache["angebote.bin"]?.value;

async function loadActions() {
  const r = await gh("aktionen", { etag: listTag, raw: false });
  if (r.status === 304) return false;
  listTag = r.headers.get("ETag");
  const files = r.ok ? await r.json() : [];
  const ids = new Set();
  let changed = false;
  for (const f of Array.isArray(files) ? files : []) {
    const id = /^\d{13}-([0-9a-f]{24})\.bin$/.exec(f.name)?.[1];
    if (!id) continue;
    ids.add(id);
    if (actions.has(id)) continue;
    const got = await gh(f.path);
    if (!got.ok) continue;
    try { actions.set(id, { ...JSON.parse(dec.decode(await unseal(f.path, await got.arrayBuffer()))), file: f.name }); changed = true; } catch (_) { /* unlesbar */ }
  }
  for (const [id, a] of actions) if (!ids.has(id) && !a.fresh) { actions.delete(id); changed = true; }
  return changed;
}

/** Gibt es etwas zu rechnen oder einzustellen, was der Mac noch nicht ausgeführt hat? */
export const settingsPending = () => [...actions.values()].some((a) => ["bewertung", "suche", "suchlauf", "kontakt", "werte"].includes(a.art));

/** Liste der Gespräche mit Claude. Gibt es noch keine, fehlt die Datei. */
const loadChats = () => load("chats.bin").catch(() => false);

/** Holt den neuesten Stand. Rückgabe: hat sich etwas geändert? */
export async function refresh() {
  if (!session) throw new NeedLogin("");
  const [a, b] = await Promise.all([load("post.bin"), load("angebote.bin"), load("puls.bin"), loadChats()]);
  const c = await loadActions();
  if (!post() || !offers()) throw new Error("Der Mac hat noch keine Daten hochgeladen. Bitte in ein paar Minuten noch einmal.");
  const done = new Set(post().erledigt);
  for (const id of actions.keys()) if (done.has(id)) actions.delete(id);
  if (a || b || c || !view) rebuild();
  return a || b || c;
}

export function macState() {
  const pulse = cache["puls.bin"]?.value, times = [pulse?.am, post()?.stand, offers()?.stand].filter(Boolean).sort();
  const last = times[times.length - 1];
  return { last, on: !!last && Date.now() - new Date(last) < 25 * 60e3 };
}

function rebuild() {
  const { bewertung, suche } = offers();
  view = { entwuerfe: [], absender: { name: "", email: "" }, ...JSON.parse(JSON.stringify({ ...post(), bewertung, suche })), verworfen: new Map() };
  view.angebote = offers().listings.map((it) => ({ ...it, user_status: "neu", notes: null, gemerkt: false, ...(view.nutzer[it.uid] || {}) }));
  view.nachUid = new Map(view.angebote.map((it) => [it.uid, it]));
  const list = [...actions].map(([id, a]) => ({ id, ...a })).sort((x, y) => (x.file < y.file ? -1 : 1));
  for (const a of list) apply(a);
  const marked = new Set(view.angebote.filter((x) => x.gemerkt).map((x) => x.dupe_key || x.uid));
  for (const d of view.entwuerfe) d.gemerkt = marked.has(d.dupe_key || d.uid);
  view.entwuerfe.sort((x, y) => (y.check_ratio ?? 0) - (x.check_ratio ?? 0));
}

function eachDocument(fn) {
  for (const it of [...view.anfragen, ...view.unterlagen]) it.documents.forEach((d) => fn(d, it));
}

function docsOf(uid) {          // Objekt in der Liste der Unterlagen, notfalls neu anlegen
  let it = view.unterlagen.find((x) => x.uid === uid);
  const l = view.nachUid.get(uid);
  if (!it && l) {
    it = { uid, title: l.title, url: l.url, price: l.price, living_area: l.living_area, municipality: l.municipality, city: l.city, source: l.source, property_type: l.property_type, auction_at: l.auction_at, listing_status: l.status, documents: [] };
    view.unterlagen.unshift(it);
  }
  return it;
}

const FACTS = ["uid", "dupe_key", "source", "url", "title", "price", "living_area", "municipality", "city", "image_url", "check_ratio", "check_pass", "first_seen", "portal"];
const factsOf = (it) => Object.fromEntries(FACTS.map((k) => [k, it?.[k] ?? null]));

const sameAs = (it) => (x) => x.uid === it.uid || (!!it.dupe_key && x.dupe_key === it.dupe_key);        // dasselbe Objekt

/** Mit dem Stern kommt der Entwurf, ohne ihn verschwindet er wieder: dieselben Regeln wie mark() und drafts() in inquiry.py. */
function setMark(it, { user_status: status, gemerkt, keep }) {
  if (status === "favorit") [status, gemerkt] = [null, true];         // von einer Seite, die noch von früher offen ist
  if (status === "verworfen") gemerkt = false;
  else if (gemerkt && it.user_status === "verworfen") status ??= "neu";
  it.user_status = status ?? it.user_status;
  it.gemerkt = gemerkt ?? it.gemerkt;
  it.keep = keep ?? it.keep;
  if (["active", "aussortiert"].includes(it.status)) it.status = !it.out_reason || it.keep || it.gemerkt ? "active" : "aussortiert";
  const same = sameAs(it), all = view.angebote.filter(same), d = view.entwuerfe.find(same), marked = all.some((x) => x.gemerkt && x.user_status === "neu");
  const own = (x) => x.uid === d?.uid && (d.created_by || (d.changed_by && x.user_status === "neu"));
  const wanted = all.some((x) => x.status === "active" && x.user_status !== "verworfen" && (marked || (x.user_status === "neu" && x.check_pass) || own(x)));
  if (d && !wanted) view.entwuerfe = view.entwuerfe.filter((x) => x !== d);
  else if (!d && wanted && gemerkt && !it.auction_at && !view.anfragen.some(same)) view.entwuerfe.push({ ...factsOf(it), email: "", subject: "", body: "", pending: true });
}

/** Entwurf wird zur Anfrage: Der Mac trägt sie gleich genauso ein. */
function addInquiry(a, values) {
  const d = view.entwuerfe.find((x) => x.uid === a.uid);
  if (!d) return;
  view.entwuerfe = view.entwuerfe.filter((x) => x !== d);
  view.anfragen.unshift({ ...factsOf(d), listing_status: "active", email: "", subject: a.subject, body: a.body, sent_at: a.am, sent_by: a.person, state: null, form_state: null, reply_address: "",
    messages: [], documents: view.unterlagen.find((x) => x.uid === a.uid)?.documents || [], ...values });
}

function applyDraft(a, q) {
  const d = view.entwuerfe.find((x) => x.uid === a.uid), mark = { changed_by: a.person, changed_at: a.am, pending: true };
  if (a.wie === "speichern" && d) {
    // Der vorbereitete Text hängt davon ab, ob die Anfrage per E-Mail oder über das Formular geht
    const email = a.email.trim(), first = d.original || { subject: d.subject, body: d.body }, ready = { ...first, ...(d.texts && { body: d.texts[email ? "mail" : "form"] }) };
    const same = a.subject === ready.subject && [ready.body, ...Object.values(d.texts || {})].includes(a.body);
    Object.assign(d, mark, { email, subject: a.subject, body: same ? ready.body : a.body, original: same ? null : ready });
    if (same && email === d.known && !d.created_by) Object.assign(d, { changed_by: null, changed_at: null });        // wieder wie vorbereitet
  } else if (a.wie === "verwerfen" && d) {
    view.verworfen.set(a.uid, d);
    view.entwuerfe = view.entwuerfe.filter((x) => x !== d);
  } else if (a.wie === "zurueck" && view.verworfen.has(a.uid)) {
    view.entwuerfe.push(view.verworfen.get(a.uid));
    view.verworfen.delete(a.uid);
  } else if (a.wie === "anlegen" && !d && !q && view.nachUid.has(a.uid)) {         // den Text schreibt der Mac
    view.entwuerfe.push({ ...factsOf(view.nachUid.get(a.uid)), ...mark, created_by: a.person, email: "", subject: "", body: "" });
  } else if (a.wie === "gesendet") addInquiry(a, { channel: "formular", form_state: "gesendet", auto_state: "offen", shown_state: "offen" });
}

/** Bewertung und Suche gelten für alle. Hier steht schon, was der Mac gleich einrechnet; dieselben Regeln wie in bewertung.py und suche.py. */
function applySetting(a) {
  const x = view[a.art], first = a.art === "suche" ? x?.vorgabe : x?.reel;
  if (!x) return;
  if (a.wie === "filter_loeschen") x.filter = x.filter.filter((f) => f.name !== a.name);
  else if (a.wie === "filter_speichern") x.filter = [...x.filter.filter((f) => f.name !== a.name), { name: a.name, werte: a.werte || x.werte, fest: false }];
  else {
    const { orte, ...rest } = a.wie === "zuruecksetzen" ? first : a.werte;
    if (orte) rest.orte = orte.map((o) => [...x.werte.orte, ...first.orte].find((y) => y.name === (o.name ?? o)) || { name: o.name ?? o, kreis: null });
    Object.assign(x.werte, rest);
    Object.assign(x, { pending: true, geaendert: { person: a.person, am: a.am } });
  }
  if (a.art === "suche") x.angepasst = Object.keys(x.werte).filter((k) => JSON.stringify(x.werte[k]) !== JSON.stringify(first[k]));
  else x.aktiv = x.filter.find((f) => Object.keys(x.werte).every((k) => Math.abs(f.werte[k] - x.werte[k]) < 1e-9))?.name ?? null;
}

function apply(a) {
  const q = view.anfragen.find((x) => x.uid === a.uid);
  if (a.art === "angebot") {
    const it = view.nachUid.get(a.uid);
    if (it && a.notes != null) it.notes = a.notes;
    if (it && (a.user_status ?? a.gemerkt ?? a.keep) != null) setMark(it, a);
  } else if (a.art === "werte") {           // gerechnet wird am Mac
    const it = view.nachUid.get(a.uid);
    if (it) {
      it.own_values = Object.fromEntries(Object.entries({ ...it.own_values, ...a.werte }).filter(([, x]) => x != null));
      it.pending_values = true;
    }
  } else if (a.art === "anfrage" && q) {
    q.state = a.state === "auto" ? null : a.state;
    q.shown_state = q.state || q.auto_state;
  } else if (a.art === "formular" && q) {
    if (a.wie === "abbrechen") {           // zurück zu den Entwürfen
      view.anfragen = view.anfragen.filter((x) => x !== q);
      view.entwuerfe.push({ ...factsOf(q), email: q.email, subject: q.subject, body: q.body, hint: "", changed_by: a.person, changed_at: a.am, pending: true });
    }
    else if (a.wie === "gesendet") { Object.assign(q, { form_state: "gesendet", form_note: null, auto_state: "offen" }); q.shown_state = q.state || q.auto_state; }
  } else if (a.art === "entwurf") applyDraft(a, q);
  else if (a.art === "senden") addInquiry(a, { channel: "mail", email: a.email.trim(), pending: true, auto_state: "unterwegs", shown_state: "unterwegs" });
  else if (a.art === "gelesen" && q) {
    q.messages.forEach((m) => { if (!m.seen_by.includes(a.person)) m.seen_by.push(a.person); });
  } else if (a.art === "antwort_entwurf" && q) {
    q.reply_draft = a.wie === "speichern" ? { body: a.text.trim(), changed_by: a.person, changed_at: a.am, pending: true } : null;
  } else if (a.art === "antwort" && q) {
    q.reply_draft = null;
    q.messages.push({ message_id: `aktion:${a.id}`, kind: "eigene", pending: true, body: a.text, subject: "", sender: "", received_at: a.am, written_by: a.person, seen_by: [], attachments: [], links: [], skipped: [] });
  } else if (a.art === "zuordnung" && !a.uid) {
    for (const x of view.anfragen) x.messages = x.messages.filter((m) => m.message_id !== a.message_id);
    for (const x of [...view.anfragen, ...view.unterlagen]) x.documents = x.documents.filter((d) => d.message_id !== a.message_id);
  } else if (a.art === "zuordnung") {
    for (const from of view.anfragen) {
      const i = from.messages.findIndex((m) => m.message_id === a.message_id);
      if (i < 0 || !q) continue;
      const [m] = from.messages.splice(i, 1);
      m.unsure = 0;
      q.messages.push(m);
      q.messages.sort((x, y) => (x.received_at < y.received_at ? -1 : 1));
      if (from === q) break;
      for (const [src, dst] of [[from, q], [docsOf(from.uid), docsOf(q.uid)]]) {
        if (!src || !dst) continue;
        dst.documents.push(...src.documents.filter((d) => d.message_id === a.message_id));
        src.documents = src.documents.filter((d) => d.message_id !== a.message_id);
      }
      break;
    }
  } else if (a.art === "bewertung" || a.art === "suche") applySetting(a);
  else if (a.art === "suchlauf") view.startet = true;
  else if (a.art === "kontakt" && view.versand) {
    Object.assign(view.versand.kontakt, a.werte);
    view.versand.pending = true;
  } else if (a.art === "auswerten") {
    const x = (view.auswertungen ??= {})[a.uid];
    if (x) Object.assign(x, { stand: "laeuft", schritt: macState().on ? "Wartet auf den Mac" : "Beginnt, sobald der Mac wieder an ist" });
  } else if (a.art === "unterlage") {
    eachDocument((d) => { if (d.id === a.doc) d.kind = a.kind; });
  } else if (a.art === "upload") {
    const doc = { id: a.doc, name: a.name, kind: "sonstiges", size: a.size, mime: a.mime, added_at: a.am, added_by: a.person, online: a.teile, pending: true };
    const it = docsOf(a.uid);
    if (it) it.documents.push(doc);
    if (q) q.documents.push({ ...doc });
  }
}

async function act(change, id = randomId()) {
  const a = { person: session.name, am: new Date().toISOString(), ...change };
  const name = `${Date.now()}-${id}.bin`, path = `aktionen/${name}`;
  await putFile(path, await seal(path, enc.encode(JSON.stringify(a))));
  actions.set(id, { ...a, file: name, fresh: true });
  setTimeout(() => { const x = actions.get(id); if (x) x.fresh = false; }, 20e3);        // GitHub zeigt neue Dateien manchmal verzögert
  rebuild();
  return { ok: true, ausstehend: true };
}

// ------------------------------------------------------ Dateien
export async function uploadFile(uid, file, progress = () => {}) {
  if (file.size > MAX_FILE) throw new Error(`${file.name} ist größer als ${MAX_FILE / 1048576} MB`);
  if (!file.size) throw new Error(`${file.name} ist leer`);
  if (!CLOUD) {
    const r = await localApi(`/api/documents?${new URLSearchParams({ uid, name: file.name })}`, { method: "PUT", body: file, headers: { "Content-Type": "application/octet-stream" } });
    if (r.nicht_gespeichert.length) throw new Error(`Nicht gespeichert: ${r.nicht_gespeichert.join("; ")}`);
    if (!r.neu) throw new Error(`${file.name} ist schon da`);
    return;
  }
  const doc = randomId(), teile = Math.ceil(file.size / PART);
  for (let i = 0; i < teile; i++) {
    progress(i / teile);
    const path = `dateien/${doc}.${i}.bin`;
    await putFile(path, await seal(path, await file.slice(i * PART, (i + 1) * PART).arrayBuffer()));
  }
  await act({ art: "upload", uid, doc, teile, name: file.name, size: file.size, mime: file.type });
}

/** Adresse, unter der der Browser die Datei anzeigen oder speichern kann. */
export async function fileUrl(doc, download = false) {
  if (!CLOUD) return `/api/documents/${doc.id}/file${download ? "?download=true" : ""}`;
  if (doc.online < 1) throw new Error(doc.online ? "Die Datei liegt nicht mehr auf dem Mac" : "Die Datei wird gerade noch hochgeladen. Bitte gleich noch einmal.");
  const parts = await Promise.all(Array.from({ length: doc.online }, async (_, i) => {
    const path = `dateien/${doc.id}.${i}.bin`, r = await gh(path);
    if (!r.ok) throw new Error(r.status === 404 ? "Die Datei wurde nicht gefunden" : `GitHub meldet Fehler ${r.status}`);
    return unseal(path, await r.arrayBuffer());
  }));
  return URL.createObjectURL(new Blob(parts, { type: doc.mime || "application/octet-stream" }));
}

// ------------------------------------------------------ /api/listings im Browser
const cmpDesc = (a, b) => String(b || "").localeCompare(String(a || ""));
const SORTS = {
  beste: (a, b) => Number(b.is_top) - Number(a.is_top) || (b.check_ratio ?? -1) - (a.check_ratio ?? -1) || cmpDesc(a.first_seen, b.first_seen),
  score: (a, b) => (b.score ?? -1) - (a.score ?? -1) || cmpDesc(a.first_seen, b.first_seen),
  neu: (a, b) => cmpDesc(a.first_seen, b.first_seen),
  preis_auf: (a, b) => (a.price ?? 1e12) - (b.price ?? 1e12),
  preis_ab: (a, b) => (b.price ?? 0) - (a.price ?? 0),
  qm_preis: (a, b) => (a.price_per_sqm ?? 1e12) - (b.price_per_sqm ?? 1e12),
  rendite: (a, b) => (b.gross_yield ?? -1) - (a.gross_yield ?? -1),
  termin: (a, b) => cmpDesc(b.auction_at || "9999", a.auction_at || "9999") || cmpDesc(a.first_seen, b.first_seen),
};
const alsoOn = (it) => (it.dupe_key ? view.angebote.filter((x) => x.dupe_key === it.dupe_key && x.uid !== it.uid).map((x) => ({ source: x.source, url: x.url, price: x.price })) : []);

const GROUPS = {        // Auswahl über der Liste, dieselben Bedingungen wie _groups() in api.py
  top: (it) => it.is_top,
  near: (it) => it.check_pass === false && it.check_ratio >= offers().stats.near_from,
  new: (it) => it.first_seen >= new Date(Date.now() - 86400e3).toISOString(),
  dropped: (it) => it.price_dropped,
  house: (it) => it.property_type === "mehrfamilienhaus",
  auction: (it) => !!it.auction_at,
};

function listListings(p) {
  const q = (p.get("q") || "").toLowerCase();
  const num = (k) => (p.get(k) ? Number(p.get(k)) : null);
  const priceMax = num("price_max"), areaMin = num("area_min");
  const marked = p.get("gemerkt") === "true", userStatus = p.get("user_status"), source = p.get("source"), ptype = p.get("property_type");
  const wanted = p.get("only_out") === "true" ? "aussortiert" : "active";
  let rows = view.angebote.filter((it) => (it.status === wanted || p.get("include_inactive") === "true")
    && (!marked || it.gemerkt) && (userStatus ? it.user_status === userStatus : it.user_status !== "verworfen"));
  if (!source && !userStatus && !marked) {
    // Dubletten nur einmal zeigen: das bestbewertete Inserat je Objekt
    const best = {};
    const rank = (x) => [x.gemerkt || x.user_status !== "neu" ? 1 : 0, x.score ?? -1];
    for (const it of rows) {
      if (!it.dupe_key) continue;
      const cur = best[it.dupe_key];
      const [a1, a2] = rank(it), [b1, b2] = cur ? rank(cur) : [-1, -2];
      if (!cur || a1 > b1 || (a1 === b1 && (a2 > b2 || (a2 === b2 && it.first_seen < cur.first_seen)))) best[it.dupe_key] = it;
    }
    rows = rows.filter((it) => !it.dupe_key || best[it.dupe_key] === it);
  }
  const groups = Object.keys(GROUPS).filter((g) => p.get(`only_${g}`) === "true");
  rows = rows.filter((it) => {
    if (q && ![it.title, it.description, it.city, it.district, it.zip, it.municipality].some((v) => (v || "").toLowerCase().includes(q))) return false;
    if (source && it.source !== source) return false;
    if (ptype && it.property_type !== ptype) return false;
    if (priceMax != null && !(it.price != null && it.price <= priceMax)) return false;
    if (areaMin != null && !(it.living_area != null && it.living_area >= areaMin)) return false;
    if (p.get("rented") && it.rented !== (p.get("rented") === "true")) return false;
    return groups.every((g) => GROUPS[g](it));
  });
  rows.sort(SORTS[p.get("sort")] || SORTS.beste);
  if (marked) rows.sort((a, b) => Number(b.status === "active") - Number(a.status === "active"));
  const offset = Number(p.get("offset") || 0), limit = Number(p.get("limit") || 60);
  return { total: rows.length, items: rows.slice(offset, offset + limit).map((it) => ({ ...it, also_on: alsoOn(it) })) };
}

const unseenOf = (q) => q.messages.filter((m) => m.kind !== "eigene" && !m.seen_by.includes(session.name)).length;

function stats() {
  const n = (group) => listListings(new URLSearchParams({ limit: 0, [`only_${group}`]: "true" })).total;      // genau so viele, wie die Liste zeigt
  return {
    ...offers().stats,
    active: n("all"), top: n("top"), near: n("near"), new_24h: n("new"), price_drops: n("dropped"), out: n("out"), houses: n("house"), auctions: n("auction"),
    favorites: view.angebote.filter((x) => x.gemerkt && x.user_status !== "verworfen").length,
    unseen_replies: view.anfragen.reduce((n, q) => n + unseenOf(q), 0),
    documents: view.unterlagen.reduce((n, u) => n + u.documents.filter((d) => d.kind !== "aussortiert").length, 0),
  };
}

/** Dasselbe wie brief() in auswertung.py. */
const briefOf = (x) => (x?.stand ? { stand: x.stand, am: x.am, neu: x.neu.length, kritisch: x.ergebnis ? x.ergebnis.punkte.filter((p) => p.gewicht === "kritisch").length : null } : null);

/** Über wessen Abo Claude antwortet (fuer) und ob es gerade geht. */
const chatState = () => cache["chats.bin"]?.value || { bereit: false, fuer: null, pause: null, chats: [] };

/** Gespräche mit Claude: Fragen gehen als Änderung an den Mac, der legt die Antwort unter chats/ ab. */
async function chatApi([, id, how], method, body, since) {
  if (!id) { await loadChats(); return chatState(); }
  if (method === "POST") return act({ ...body, art: "chat", wie: how, chat: id }, body.id);
  const path = `chats/${id}.bin`;
  await load(path);
  const v = cache[path]?.value;
  if (!v) throw new Error("Dieses Gespräch gibt es nicht mehr");
  return v.ist === since ? { ist: since, gleich: true } : v;
}

// ------------------------------------------------------------- API-Ersatz
async function cloudApi(path, opts = {}) {
  if (!view) await refresh();
  const url = new URL(path, location.origin), p = url.searchParams;
  const parts = url.pathname.replace(/^\/api\//, "").split("/").map(decodeURIComponent);
  const method = (opts.method || "GET").toUpperCase(), body = opts.body ? JSON.parse(opts.body) : {};
  const last = parts[parts.length - 1];
  if (parts[0] === "listings") {
    if (parts.length === 1) return method === "POST" ? act({ ...body, art: "neu" }) : listListings(p);
    const it = view.nachUid.get(parts[1]);
    if (!it) throw new Error("Das Inserat ist nicht mehr in der Liste");
    if (last === "werte") return act({ art: "werte", uid: it.uid, werte: body.werte });
    if (method === "PATCH") {
      const r = await act({ art: "angebot", uid: it.uid, ...body }), d = body.gemerkt && view.entwuerfe.find(sameAs(it));
      const { status, user_status, gemerkt } = view.nachUid.get(it.uid);
      return { ...r, status, user_status, gemerkt, entwurf: d ? d.uid : null, folgt: !!d && !d.body };
    }
    return { ...it, also_on: alsoOn(it) };
  }
  if (parts[0] === "inquiries") {
    if (parts.length === 1) {
      return { items: view.anfragen.map((q) => ({ ...q, unseen: unseenOf(q) })), entwuerfe: view.entwuerfe, absender: view.absender, signatur: view.signatur, arten: view.arten, ich: session.name, fehler: view.fehler };
    }
    if (last === "check") return act({ art: "pruefen" });
    if (last === "formular") return act({ art: "formular", uid: parts[1], wie: body.wie });
    if (last === "draft") return act({ ...body, art: "entwurf", uid: parts[1] });
    if (last === "send") { const { id, ...mail } = body; return act({ ...mail, art: "senden", uid: parts[1] }, id); }
    if (last === "reply") { const { id, ...letter } = body; return act({ ...letter, art: "antwort", uid: parts[1] }, id); }
    if (last === "reply-draft") return act({ ...body, art: "antwort_entwurf", uid: parts[1] });
    if (body.state) return act({ art: "anfrage", uid: parts[1], state: body.state });
    if (body.seen) return act({ art: "gelesen", uid: parts[1] });
  }
  if (parts[0] === "messages") return act({ art: "zuordnung", ...body });
  if (parts[0] === "chats") return chatApi(parts, method, body, p.get("seit"));
  if (parts[0] === "auswertung") {
    if (method === "POST") return act({ art: "auswerten", uid: parts[1], neu: !!body.neu });
    const x = view.auswertungen?.[parts[1]] || { uid: parts[1], stand: null, ergebnis: null, neu: [], dateien: {}, lesbar: 0, zu_lesen: 0, seiten: 0 }, { bereit, fuer } = chatState();
    return { ...x, bereit: bereit && fuer === session.name, fuer };
  }
  if (parts[0] === "documents") {
    if (parts.length === 1) return { items: view.unterlagen.map((it) => ({ ...it, auswertung: briefOf(view.auswertungen?.[it.uid]) })), arten: view.arten };
    return act({ art: "unterlage", doc: parts[1], kind: body.kind });
  }
  if (parts[0] === "bewertung" || parts[0] === "suche") {
    if (parts[1]) await act({ art: "bewertung", ...(method === "DELETE" ? { wie: "filter_loeschen", name: parts[2] } : { wie: "filter_speichern", name: body.name, werte: body.werte }) });
    else if (method !== "GET") await act({ art: parts[0], ...(method === "DELETE" ? { wie: "zuruecksetzen" } : { wie: "werte", werte: body.werte }) });
    return JSON.parse(JSON.stringify(view[parts[0]]));
  }
  if (parts[0] === "versand" && parts.length === 1) {
    if (method === "PUT") await act({ art: "kontakt", werte: body.kontakt });
    return JSON.parse(JSON.stringify(view.versand));
  }
  if (parts[0] === "runs" && method === "POST") { await act({ art: "suchlauf" }); return { started: true, ausstehend: true }; }
  if (method === "GET") {
    if (parts[0] === "stats") return stats();
    if (parts[0] === "status") return { ...offers().status, running: !!(view.sucht || view.startet), startet: !!view.startet && !view.sucht };
    if (["config", "runs"].includes(parts[0])) return offers()[parts[0]];
  }
  throw new Error("Das geht nur am Mac");
}

// ------------------------------------------------------------ Anmelden
async function openEntry(password, entry, rounds) {
  const base = await crypto.subtle.importKey("raw", enc.encode(password.toLowerCase().replace(/[^a-z]/g, "")), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(entry.salt), iterations: rounds }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(entry.iv), additionalData: enc.encode("zugang") }, key, fromB64(entry.ct))));
}

export function logout() {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
  location.reload();
}

export function showLogin(message) {
  if (document.querySelector(".setup")) return;
  const el = document.createElement("div");
  el.className = "setup";
  el.innerHTML = `
    <form class="setup-card">
      <img src="static/icon-180.png" alt="" width="72" height="72">
      <h2>ImmoRadar</h2>
      <p>Melde dich mit deinem Passwort an.</p>
      <input type="text" name="username" autocomplete="username" value="ImmoRadar" hidden>
      <input name="pw" type="password" autocomplete="current-password" placeholder="Passwort" aria-label="Passwort" required>
      <p class="setup-err" role="alert" ${message ? "" : "hidden"}>${esc(message || "")}</p>
      <label class="stay"><input type="checkbox" name="stay" checked><span>Auf diesem Gerät angemeldet bleiben</span></label>
      <button class="btn btn-primary" type="submit">Anmelden</button>
    </form>`;
  document.body.appendChild(el);
  const form = el.querySelector("form"), err = el.querySelector(".setup-err"), btn = el.querySelector("button");
  form.pw.focus();
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    btn.disabled = true; btn.textContent = "Wird geprüft …"; err.hidden = true;
    try {
      const r = await fetch("zugang.json", { cache: "no-store" });
      if (!r.ok) throw new Error("Die Anmeldung ist gerade nicht erreichbar");
      const access = await r.json();
      let found = null;
      try { found = await Promise.any(access.zugaenge.map((x) => openEntry(form.pw.value, x, access.runden))); } catch (_) { throw new Error("Das Passwort stimmt nicht"); }
      localStorage.removeItem(KEY); sessionStorage.removeItem(KEY);
      (form.stay.checked ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(found));
      location.reload();
    } catch (x) {
      err.textContent = x.message; err.hidden = false;
      btn.disabled = false; btn.textContent = "Anmelden";
      form.pw.select();
    }
  });
}
