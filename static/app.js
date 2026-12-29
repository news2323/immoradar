// ImmoRadar Dashboard – ohne Build-Schritt, reines ES-Modul.
// Derselbe Code läuft am Mac und online; woher die Daten kommen, regelt cloud.js.
import { $, $$, esc, fmtEur, fmtNum, pct, count, ago, fmtDate, fmtWhen, icon, lineHtml, setHtml, toast, placeOf, realPhoto, keyword, coverOf, isNew, offState, lastSeen, offerHtml, offersHead, shownOffers, names } from "./util.js?v=849beb2382";
import { CLOUD, api, refresh, macState, person, logout, NeedLogin, showLogin } from "./cloud.js?v=849beb2382";
import { initPost, loadInquiries, loadDocuments, drawerDocs, inquiryPanel, showInquiry, closeViewer, isWriting } from "./post.js?v=849beb2382";
import { initCalculator, showCalculator, financePanel, fillCalculator } from "./rechner.js?v=849beb2382";
import { initDossier, showObject, leaveObject, openObject } from "./auswertung.js?v=849beb2382";
import { initChat, openChat, chatPlace, chatChanged } from "./chat.js?v=849beb2382";
import { initLinks, openLink, addOffer } from "./tun.js?v=849beb2382";
import { initStart, loadStart, renderNumbers, countsOf, topLabel, troubleOf } from "./start.js?v=849beb2382";

let online = null, send = null, claude = null;          // Einstellungen „Online-Zugang“, „Anfragen“ und „Claude“, gibt es nur am Mac
let first = null;                       // die ersten Zahlen; bis sie da sind, stehen Platzhalter auf der Seite

const NO_FILTERS = { q: "", group: "", property_type: "", source: "", rented: "", price_max: "", area_min: "" };
const state = {
  view: "",
  config: null,
  stats: null,
  status: null,
  items: [],
  total: 0,
  offset: 0,
  pageSize: 40,
  filters: { ...NO_FILTERS, sort: "beste" },
  wasRunning: false,
  subs: {},                             // graue Zeile neben der Überschrift je Seite
  trail: [],                            // Angebote, durch die man in den Details blättern kann
  object: null,                         // Angebot, dessen Unterlagen offen sind
  item: null,                           // Angebot in den offenen Details
};

const STATUS_NAMES = { neu: "Neu", kontaktiert: "Kontaktiert", besichtigt: "Besichtigt", verworfen: "Verworfen" };
const nearFrom = () => state.stats?.near_from ?? 0.8;
const sourceLabel = (key) => state.config?.sources?.[key] || key;
const typeLabel = (key) => state.config?.property_types?.[key] || key || "–";
const remembered = { get: (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (_) { /* egal */ } } };

// ------------------------------------------------------------------- Seiten
const VIEWS = {
  uebersicht: { section: "uebersicht" },
  angebote: { title: "Angebote", section: "angebote" },
  favoriten: { title: "Merkliste", section: "angebote" },
  rechner: { title: "Rechner", section: "rechner", sub: "Was die Finanzierung im Monat kostet" },
  anfragen: { title: "Anfragen", section: "anfragen" },
  unterlagen: { title: "Unterlagen", section: "unterlagen" },
  bewertung: { title: "Einstellungen", section: "bewertung", set: true, sub: CLOUD ? "Ändern lassen sie sich am Mac" : "" },
  quellen: { title: "Einstellungen", section: "quellen", set: true },
  versand: { title: "Einstellungen", section: "versand", set: true, local: true },
  claude: { title: "Einstellungen", section: "claude", set: true, local: true },
  online: { title: "Einstellungen", section: "online", set: true, local: true },
};
const usable = (view) => !!VIEWS[view] && !(CLOUD && VIEWS[view].local);

// Nicht (mehr) angemeldet → Anmeldefeld; alles andere als kurze Meldung
function problem(e) {
  if (e instanceof NeedLogin) showLogin(e.message);
  else toast(e.message, 5000);
}

const hello = () => { const h = new Date().getHours(); return h < 4 || h >= 18 ? "Guten Abend" : h < 11 ? "Guten Morgen" : "Guten Tag"; };

/** Überschrift: schwarz die Seite, grau daneben kurz, was es dort gerade gibt. */
function setSub(view, text) {
  state.subs[view] = text;
  if (state.view === view) showTitle();
}
function showTitle() {
  const v = VIEWS[state.view], me = CLOUD ? person() : remembered.get("immo_ich");
  $("#page-title").textContent = v.title || `${hello()}${me ? `, ${me}` : ""}`;
  $("#page-sub").textContent = (state.subs[state.view] ?? v.sub ?? "").replace(/\.$/, "");
}

/** uid: „Unterlagen“ hat für jedes Angebot eine eigene Unterseite, #unterlagen/<uid>. */
function setView(view, uid = null) {
  if (view === "einstellungen") view = remembered.get("immo_einstellung") || "bewertung";
  if (!usable(view)) view = "uebersicht";
  const v = VIEWS[view];
  if (view !== "unterlagen") uid = null;
  if (state.view !== view || state.object !== uid) window.scrollTo(0, 0);
  state.view = view;
  state.object = uid;
  if (!uid) leaveObject();
  $$(".nav-item").forEach((b) => {
    b.classList.toggle("active", b.dataset.go === view);
    if (b.dataset.go === view) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current");
  });
  $("#gear").classList.toggle("active", !!v.set);
  $("#set-tabs").hidden = !v.set;
  $$("#set-tabs .pill").forEach((b) => b.classList.toggle("on", b.dataset.go === view));
  if (v.set) remembered.set("immo_einstellung", view);
  showTitle();
  $$(".hero-side [data-for]").forEach((b) => (b.hidden = !b.dataset.for.split(" ").includes(view)));
  $$(".view").forEach((s) => (s.hidden = s.id !== `view-${v.section}`));
  if (view === "uebersicht") showStart().catch(problem);
  else if (v.section === "angebote") {
    $("#filters").hidden = view === "favoriten";
    renderGroups();
    loadListings(true);
  } else if (view === "rechner") showCalculator().catch(problem);
  else if (view === "anfragen") loadInquiries().catch(problem);
  else if (view === "unterlagen") showDocuments().catch(problem);
  else if (view === "online") online.loadOnline(() => state.view === "online").catch(problem);
  else if (view === "versand") send.loadSend(() => state.view === "versand").catch(problem);
  else if (view === "claude") claude.loadClaude(() => state.view === "claude").catch(problem);
  else if (view === "quellen") { renderSources(); loadRuns(); }
  else if (view === "bewertung") renderRules();
  history.replaceState(null, "", `#${view}${uid ? `/${encodeURIComponent(uid)}` : ""}`);
  chatPlace();
}
function goHash() {
  const { hash } = location;
  if (hash.startsWith("#tu/")) { setView(state.view); openLink(hash); return; }        // danach steht wieder die Adresse der Seite da
  const [view, uid] = hash.slice(1).split("/");
  setView(view, uid ? decodeURIComponent(uid) : null);
}

/** Seite „Unterlagen“: die Liste oder ein einzelnes Angebot. */
async function showDocuments() {
  const uid = state.object;
  $("#doc-list").hidden = !!uid;
  $("#doc-page").hidden = !uid;
  const items = await loadDocuments();
  if (uid && uid === state.object) await showObject(uid, items);
}

// ------------------------------------------------------------------- Gespräch mit Claude: worum es geht und was es ändert
function place() {
  const it = state.open ? state.item : null, doc = !it && state.view === "unterlagen" ? openObject() : null;
  return { ansicht: state.view, uid: it?.uid || doc?.uid || null, label: it ? `${placeOf(it)}, ${fmtEur(it.price)}` : doc?.label || "" };
}

function showFiltered(filter) {
  resetFilters();
  Object.assign(state.filters, { sort: "beste" }, filter);
  for (const [key, id] of Object.entries(FIELDS)) $(id).value = state.filters[key];
  setView("angebote");
}

/** Claude hat etwas geändert: zeigen, was jetzt gilt. Online kommt der neue Stand erst, wenn der Mac ihn hochgeladen hat. */
async function changed(uids) {
  if (CLOUD) for (const s of [3, 6, 12, 20]) { await new Promise((r) => setTimeout(r, s * 1000)); if (await refresh()) break; }
  await refreshStats();
  if (state.open && (uids.has(state.open) || uids.has("")) && document.activeElement?.id !== "notes") openDrawer(state.open, state.trail);
  if (VIEWS[state.view].section === "angebote") loadListings(true);
  else if (state.view === "rechner" || state.view === "claude" || isWriting()) return;
  else if (state.view === "bewertung") renderRules();
  else await showLatest();
}

async function showStart() {
  await first;
  const s = state.stats;
  state.subs.uebersicht = s.top ? `${s.top === 1 ? "Eine Wohnung rechnet" : `${s.top} Wohnungen rechnen`} sich.` : s.near ? `Gerade rechnet sich keine Wohnung, ${s.near} ${s.near === 1 ? "ist" : "sind"} knapp dran.` : "Gerade rechnet sich keine Wohnung.";
  if (state.view === "uebersicht") showTitle();
  const me = await loadStart(s, state.status);
  if (me && me !== remembered.get("immo_ich")) { remembered.set("immo_ich", me); if (state.view === "uebersicht") showTitle(); }
}

// ------------------------------------------------------------------- Zahlen in Leiste, Übersicht und Auswahl
function renderCounts() {
  const s = state.stats;
  if (!s) return;
  $("#nav-replies").hidden = !s.unseen_replies;
  $("#nav-replies").textContent = s.unseen_replies || "";
  const places = [...new Set((state.config?.profiles || []).filter((p) => p.active !== false).flatMap((p) => (p.filters?.region?.points || []).map((x) => x.name)))];
  setSub("angebote", `${count(s.active, "Wohnung", "Wohnungen")}${places.length ? ` rund um ${places.join(" und ")}` : ""}.`);
  setSub("favoriten", s.favorites ? `${count(s.favorites, "Angebot, das", "Angebote, die")} ihr euch gemerkt habt.` : "Hier steht, was ihr euch merkt.");
  renderNumbers(s);
  renderGroups();
}

function renderGroups() {
  const s = state.stats;
  if (!s) return;
  const n = countsOf(s);
  const groups = [["", "Alle", s.active], ["top", topLabel(s), n.top], ["near", "Knapp dran", n.near], ["new", "Neu", n.new], ["dropped", "Preis gesenkt", n.dropped]];
  if (!CLOUD && s.out) groups.push(["out", "Aussortiert", s.out]);
  setHtml($("#f-group"), groups.map(([key, label, k]) => `<button class="pill ${state.filters.group === key ? "on" : ""} ${key === "out" ? "apart" : ""}" data-group="${key}" aria-pressed="${state.filters.group === key}">${label}<small>${(k ?? 0).toLocaleString("de-DE")}</small></button>`).join(""));
}

/** Von der Übersicht: genau die Angebote zeigen, die die Zahl dort meint. */
function showGroup(group) {
  resetFilters();
  state.filters.group = group;
  setView("angebote");
}

// --------------------------------------------------------------------- Liste
const MORE = ["property_type", "source", "rented", "price_max", "area_min"];       // Felder neben der Suche
function listingQuery() {
  const f = state.filters, p = new URLSearchParams({ sort: f.sort, limit: state.pageSize, offset: state.offset });
  if (state.view === "favoriten") {        // Gemerktes bleibt sichtbar, auch wenn es offline geht
    p.set("gemerkt", "true");
    p.set("include_inactive", "true");
    return p;
  }
  for (const key of ["q", ...MORE]) if (f[key]) p.set(key, f[key]);
  if (f.group) p.set(`only_${f.group}`, "true");
  return p;
}

let listRun = 0;
async function loadListings(reset = false) {
  const run = ++listRun;
  if (reset) {
    state.offset = 0;
    $("#list").innerHTML = '<div class="offer wait"></div>'.repeat(8);
  }
  try {
    const data = await api(`/api/listings?${listingQuery()}`);
    if (run !== listRun) return;          // inzwischen wurde schon etwas anderes gewählt
    state.items = reset ? data.items : state.items.concat(data.items);
    state.total = data.total;
    renderList();
  } catch (e) {
    $("#list").innerHTML = `<div class="empty"><h3>Konnte Angebote nicht laden</h3>${esc(e.message)}</div>`;
  }
}

function renderList() {
  const list = $("#list"), f = state.filters, more = MORE.filter((k) => f[k]).length;
  $("#result-meta").textContent = `${count(state.total, "Wohnung passt", "Wohnungen passen")} dazu`;
  $("#f-count").hidden = !more;
  $("#f-count").textContent = more || "";
  $$(".filter-more .field").forEach((el) => el.classList.toggle("set", !!$("input, select", el).value));
  $("#f-sort").value = f.sort;
  $("#btn-more").hidden = state.items.length >= state.total;
  $(".list-head").hidden = !state.items.length || (!more && !f.q);
  if (state.items.length) { list.innerHTML = offersHead(f.sort) + state.items.map((it) => offerHtml(it, nearFrom())).join(""); return; }
  list.innerHTML = state.view === "favoriten" ? `<div class="empty"><h3>Noch nichts gemerkt</h3>Tippe bei einem Angebot auf den Stern. Dann steht es hier, und die Anfrage an den Anbieter liegt als Entwurf bereit.</div>`
    : state.status?.running && !state.stats?.active ? `<div class="empty"><h3>Suche läuft …</h3>Die ersten Angebote erscheinen in wenigen Minuten.</div>`
    : `<div class="empty"><h3>Nichts gefunden</h3>Mit dieser Auswahl gibt es gerade kein Angebot.<br><button class="btn" data-reset>Alle Angebote zeigen</button></div>`;
}

/** Eigenschaften in den Details, als Text statt als bunte Schilder. */
function marksHtml(it) {
  const auction = it.extra?.auction;
  return [
    offState(it.status) && ["warn", offState(it.status)[0].toUpperCase() + offState(it.status).slice(1)],
    lastSeen(it) && ["", lastSeen(it)],
    isNew(it) && ["new", "Neu"],
    it.price_dropped && it.previous_price && ["good", `Preis gesenkt, vorher ${fmtEur(it.previous_price)}`],
    auction && ["warn", "Versteigerung"],
    it.rented && ["", "Vermietet"],
    it.commission_free && ["", "Provisionsfrei"],
    it.seller_type === "privat" && ["", "Von privat"],
    it.gross_yield && ["", `Rendite ${pct(it.gross_yield)}`],
  ].filter(Boolean).map(([cls, text]) => `<span class="${cls}">${esc(text)}</span>`).join("");
}

function placeLine(it) {
  const town = placeOf(it), district = /^\d/.test(it.district || "") ? "" : it.district;       // dort steht manchmal nur eine Entfernung
  const first = (s) => s.split(/[ ,(-]/)[0], city = it.city && first(it.city) !== first(town) ? it.city : "";      // „Gundelfingen a. d. Donau“ nicht doppelt
  const part = district && !town.includes(district) ? district : city;
  const near = it.near_label && !it.near_label.startsWith("in ") ? it.near_label : "";
  return [[it.zip, town].filter(Boolean).join(" ") + (part ? `, ${part}` : ""), near].filter(Boolean).join(" · ");
}

/** Gemerkt: Der Entwurf für die Anfrage kommt von selbst dazu, außer das Objekt ist schon angeschrieben oder offline. */
function markedToast({ entwurf, folgt }) {
  if (!entwurf) toast("Steht jetzt auf der Merkliste");
  else if (folgt) toast(`Gemerkt. Der Entwurf ${macState().on ? "liegt in ein paar Minuten bereit" : "kommt, sobald der Mac wieder an ist"}.`, 5000);
  else toast("Gemerkt. Der Entwurf liegt bereit.", 6000, { label: "Ansehen", run: () => showInquiry(entwurf) });
}

/** Merkliste ({ gemerkt }) oder Stand ({ user_status }) ändern. Verwerfen nimmt ein Angebot auch von der Merkliste, sonst
    bleibt es dort, bis es jemand herunternimmt. before: wie es vorher war, für „Rückgängig“. */
async function mark(uid, change, before = null) {
  const r = await api(`/api/listings/${encodeURIComponent(uid)}`, { method: "PATCH", body: JSON.stringify(change) });
  const now = { user_status: r.user_status, gemerkt: r.gemerkt, status: r.status };
  for (const it of [shownOffers.get(uid), state.items.find((x) => x.uid === uid)]) if (it) Object.assign(it, now);
  refreshStats();
  if (!before) return now;
  const undo = { label: "Rückgängig", run: async () => { await mark(uid, before); showAgain(uid); } };
  if (change.gemerkt) markedToast(r);
  else if (change.gemerkt === false) toast("Von der Merkliste genommen", 6000, undo);
  else if (change.user_status === "verworfen") toast(before.gemerkt ? "Verworfen und von der Merkliste genommen" : "Angebot verworfen", 6000, undo);
  else toast("Stand gespeichert");
  return now;
}
const mineOf = (it) => ({ user_status: it.user_status, gemerkt: !!it.gemerkt });

/** Karte nach einer Änderung neu zeichnen oder aus der Liste nehmen. */
function updateCard(uid) {
  const it = shownOffers.get(uid), cards = $$(`.view:not([hidden]) .offer[data-uid="${CSS.escape(uid)}"]`);
  if (!it || !cards.length) return;
  const gone = state.view === "favoriten" ? !it.gemerkt : it.user_status === "verworfen";
  if (!gone) { cards.forEach((c) => { c.outerHTML = offerHtml(it, nearFrom()); }); return; }
  if (state.view === "uebersicht") { showStart().catch(problem); return; }
  state.items = state.items.filter((x) => x.uid !== uid);
  state.total -= 1;
  if (!state.items.length) { renderList(); return; }
  cards.forEach((c) => c.remove());
  $("#result-meta").textContent = `${count(state.total, "Wohnung passt", "Wohnungen passen")} dazu`;
}

// ------------------------------------------------------------------- Details
const closeButton = `<button class="sheet-close" id="drawer-close" aria-label="Schließen">${icon("close")}</button>`;
let backTo = null;       // Element, das vor dem Öffnen den Fokus hatte
const visibleOffers = () => $$(".view:not([hidden]) .offer[data-uid]").map((el) => el.dataset.uid);

/** Zum Angebot davor oder danach blättern, ohne die Details zu schließen. */
async function step(by) {
  const at = state.trail.indexOf(state.open) + by;
  if (at < 0 || !state.trail.length) return;
  if (at >= state.trail.length) {
    if (VIEWS[state.view].section !== "angebote" || state.items.length >= state.total) return;
    state.offset += state.pageSize;
    await loadListings(false);
    state.trail.push(...visibleOffers().filter((uid) => !state.trail.includes(uid)));
    if (at >= state.trail.length) return;
  }
  openDrawer(state.trail[at], state.trail);
}

function stepsHtml(uid) {
  const at = state.trail.indexOf(uid), all = VIEWS[state.view].section === "angebote" ? Math.max(state.total, state.trail.length) : state.trail.length;
  if (at < 0 || all < 2) return "";
  return `<span class="steps"><button class="icon-btn prev" data-step="-1" title="Voriges Angebot (Pfeil links)" aria-label="Voriges Angebot" ${at ? "" : "disabled"}>${icon("chevron")}</button><small>${at + 1} von ${all.toLocaleString("de-DE")}</small><button class="icon-btn" data-step="1" title="Nächstes Angebot (Pfeil rechts)" aria-label="Nächstes Angebot" ${at + 1 < all ? "" : "disabled"}>${icon("chevron")}</button></span>`;
}

async function openDrawer(uid, trail = visibleOffers()) {
  const drawer = $("#drawer");
  state.trail = trail.includes(uid) ? trail : [];
  state.open = uid;
  if (!drawer.classList.contains("open")) backTo = document.activeElement;
  drawer.innerHTML = '<div class="sheet-head"></div><div class="sheet-body"><div class="skeleton tall"></div><div class="skeleton"></div></div>';
  drawer.classList.add("open");
  state.item = null;
  drawer.setAttribute("aria-hidden", "false");
  $("#drawer-backdrop").hidden = false;
  document.documentElement.style.overflow = "hidden";       // die Seite dahinter bleibt stehen
  try {
    const it = await api(`/api/listings/${encodeURIComponent(uid)}/detail`);
    if (state.open !== uid) return;       // inzwischen weitergeblättert
    drawer.innerHTML = drawerHtml(it);
    drawer.scrollTop = 0;
    bindDrawer(it);
    state.item = it;
    chatPlace();
    if (!document.activeElement?.closest("#chat")) $("#drawer-close").focus({ preventScroll: true });
  } catch (e) {
    if (state.open !== uid) return;
    drawer.innerHTML = `<div class="sheet-head"><span></span>${closeButton}</div><div class="sheet-body"><div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div></div>`;
    $("#drawer-close").onclick = closeDrawer;
  }
}

function closeDrawer() {
  state.open = null;
  $("#drawer").classList.remove("open");
  $("#drawer").setAttribute("aria-hidden", "true");
  $("#drawer-backdrop").hidden = true;
  document.documentElement.style.overflow = "";
  if (backTo?.isConnected && !document.activeElement?.closest("#chat")) backTo.focus({ preventScroll: true });
  backTo = null;
  chatPlace();
}

function sparkline(history) {
  if (!history || history.length < 2) return "";
  const vals = history.map((h) => h.price);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 100},${50 - ((v - min) / span) * 44 - 3}`).join(" ");
  return `<svg class="spark" viewBox="0 0 100 50" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}

function verdictOf(qc) {
  const gap = fmtEur(Math.abs(qc.gap_month));
  if (qc.ratio == null) return "Keine Miete bekannt, deshalb nicht berechenbar.";
  if (qc.passes) return `Die Rechnung geht auf. Die Miete liegt im Monat <b>${gap}</b> über den Kosten.`;
  return `Die Rechnung geht nicht auf. Im Monat fehlen <b>${gap}</b>.${qc.break_even_price ? ` Sie geht auf bis zu einem Angebotspreis von <b>${fmtEur(qc.break_even_price)}</b>.` : ""}`;
}

/** Woraus sich die Miete laut Mietspiegel zusammensetzt, Zeile für Zeile. Gerechnet wird in rents.py. */
function rentHtml(it, qc) {
  if (!qc.rent_market) return '<p class="hint">Für diesen Ort liegt keine Vergleichsmiete vor.</p>';
  const euro = (v) => Math.abs(v).toFixed(2).replace(".", ","), ads = qc.rent_ads, from = state.config?.rents_ads;
  const parts = (qc.rent_parts || []).map(([text, v], i) => lineHtml(esc(text), i ? `${v < 0 ? "−" : "+"}\u00a0${euro(v)}` : `${euro(v)}\u00a0€/m²`)).join("");
  const link = (url, text) => (url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(text)}</a>` : esc(text));
  const notes = [
    `Quelle: ${link(qc.rent_source_url, qc.rent_source || "Mietspiegel")}. ${qc.rent_year_assumed ? `Das Baujahr ${qc.rent_year} ist angenommen, es steht nicht im Inserat.` : ""}`,
    qc.rent_if_fresh ? `Im Inserat steht nicht genau, was wann saniert wurde. Sind Bad und Böden neu, wären es bis zu ${fmtEur(qc.rent_if_fresh)} mehr im Monat.` : "",
    ads ? `In Anzeigen wird mehr verlangt: im Schnitt ${euro(ads[0])} €/m² in ${esc(ads[1])} (${link(from?.url, from?.titel || "Wohnungsmarktbarometer")}). Damit rechnet ImmoRadar nicht.` : "",
  ].filter(Boolean);
  return `<details class="fold" data-fold="miete" ${remembered.get("immo_miete") === "0" ? "" : "open"}><summary>So entsteht die ${qc.rent_basis_kind === "ist" ? "Vergleichsmiete" : "Miete"}${icon("chevron")}</summary>
      ${parts}
      ${lineHtml("Laut Mietspiegel je m²", `${euro(qc.rent_market_sqm)} €/m²`, true)}
      ${lineHtml(`Für ${fmtNum(it.living_area)} m²`, `${fmtEur(qc.rent_market)} / Mon.`, true)}
      ${qc.rent_range ? lineHtml("Übliche Spanne", `${fmtEur(qc.rent_range[0])} bis ${fmtEur(qc.rent_range[1])}`) : ""}
      <p class="hint">${notes.join("<br>")}</p>
    </details>`;
}

function checkPanel(it) {
  const qc = it.quickcheck;
  if (!qc) return `<section class="panel check"><h3>Rechnung<button class="link" data-ask>Mit Claude prüfen</button></h3><p class="desc">Ohne Preis und Wohnfläche nicht berechenbar.</p></section>`;
  const p = qc.params || {}, c = coverOf(it, nearFrom());
  const de = (v) => String(v).replace(".", ","), share = (v) => `${de(+(v * 100).toFixed(2))} %`, month = (v) => `${fmtEur(v)} / Mon.`;
  const kind = qc.rent_own ? "Kaltmiete, selbst eingetragen" : qc.rent_basis_kind === "ist" ? "Kaltmiete laut Inserat" : qc.rent_estimated_from_neighbour ? "Kaltmiete, geschätzt" : "Kaltmiete laut Mietspiegel";
  const max = Math.max(qc.rent_net || 0, qc.cost_month || 0) || 1;
  const mentioned = (qc.warnings || []).map(keyword);
  const over = qc.rent_actual && qc.rent_market ? Math.round((qc.rent_actual / qc.rent_market - 1) * 100) : null;
  const bar = (label, v, cls) => `<div class="compare ${cls}"><span>${label}</span><b>${month(v)}</b><i><i style="width:${Math.max(1, Math.round((v / max) * 100))}%"></i></i></div>`;
  const notes = [
    over == null ? "" : `Die Miete liegt ${Math.abs(over)} % ${over > 0 ? "über" : "unter"} dem Mietspiegel.`,
    qc.rented && qc.rent_basis_kind !== "ist" ? "Laut Inserat vermietet, die Miete steht aber nicht drin. Beim Anbieter erfragen." : "",
    qc.hausgeld ? `Hausgeld ${it.own_values?.hausgeld == null ? "laut Inserat" : "selbst eingetragen"}: ${month(qc.hausgeld)}` : "",
  ].filter(Boolean);
  return `<section class="panel check">
    <h3>Rechnung<button class="link" data-ask>Mit Claude prüfen</button></h3>
    <div class="check-top ${c.cls}">${c.percent == null ? "" : `<span class="check-num">${c.percent} %</span>`}<p>${verdictOf(qc)}</p></div>
    ${qc.rent_net != null ? bar("Miete nach Ausfallwagnis", qc.rent_net, `rent ${c.cls}`) + bar("Kosten", qc.cost_month, "") : ""}
    ${qc.rent_note ? `<p class="caution"><b>Vor dem Kauf prüfen:</b> ${esc(qc.rent_note)}.</p>` : ""}
    ${mentioned.length ? `<p class="caution"><b>Im Inserat erwähnt:</b> ${esc(mentioned.join(", "))}</p>` : ""}
    <details class="fold" data-fold="rechnung" ${remembered.get("immo_rechnung") === "0" ? "" : "open"}><summary>So wird gerechnet${icon("chevron")}</summary>
      ${lineHtml(`Kaufpreis − ${Math.round(p.verhandlung * 100)} % Verhandlung`, fmtEur(qc.price_negotiated))}
      ${p.zins != null ? lineHtml(`Zins ${share(p.zins)} im Jahr`, month(qc.zins_month)) : ""}
      ${p.tilgung != null ? lineHtml(`Tilgung ${share(p.tilgung)} im Jahr`, month(qc.tilgung_month)) : ""}
      ${lineHtml(p.zins != null ? "Bankrate" : `Bankrate (Zins + Tilgung ${share(p.annuitaet)})`, month(qc.rate_month))}
      ${lineHtml(`Rücklage Instandhaltung (${de(p.ruecklage_eur_qm_monat)} €/m²)`, month(qc.reserve_month))}
      ${lineHtml("Kosten im Monat", month(qc.cost_month), true)}
      ${lineHtml(kind, qc.rent_basis ? month(qc.rent_basis) : "unbekannt")}
      ${qc.rent_basis ? lineHtml(`Mietausfallwagnis (${share(p.mietausfall || 0)})`, `− ${month(qc.vacancy_month)}`) + lineHtml("Miete nach Ausfallwagnis", month(qc.rent_net), true) : ""}
      ${qc.break_even_price ? lineHtml("Geht auf bis Angebotspreis", fmtEur(qc.break_even_price)) : ""}
      ${notes.length ? `<p class="hint">${notes.join("<br>")}</p>` : ""}
      <p class="hint">Vor dem Kauf trotzdem prüfen: Zustand, Lage, Hausgeld, Rücklagen der WEG, Protokolle der Eigentümerversammlungen, Kaufnebenkosten und eure Finanzierung.</p>
    </details>
    ${rentHtml(it, qc)}
    ${ownHtml(it)}
  </section>`;
}

// Was ihr besser wisst als das Inserat, zum Beispiel die Kaltmiete aus dem Mietvertrag. Dieselben Felder wie OWN in eigene.py
const OWN = { rent_monthly: ["Kaltmiete", "€"], hausgeld: ["Hausgeld", "€"], year_built: ["Baujahr", ""] };
const ownText = (own) => [...Object.entries(OWN).filter(([key]) => own[key] != null).map(([key, [label, unit]]) => `${label} ${unit ? fmtEur(own[key]) : own[key]}`), own.rented == null ? "" : own.rented ? "vermietet" : "frei"].filter(Boolean).join(", ");

function ownHtml(it) {
  const own = it.own_values || {}, text = ownText(own);
  const field = ([key, [label, unit]]) => `<label><span>${label}</span><span class="own-input"><input name="${key}" inputmode="decimal" autocomplete="off" value="${own[key] == null ? "" : String(own[key]).replace(".", ",")}" placeholder="${it[key] == null ? "unbekannt" : esc(String(Math.round(it[key])))}">${unit ? `<em>${unit}</em>` : ""}</span></label>`;
  return `<details class="fold own"><summary>${text ? "Eigene Werte ändern" : "Eigene Werte eintragen"}${icon("chevron")}</summary>
      <form id="own-form" autocomplete="off">
        <div class="own-fields">${Object.entries(OWN).map(field).join("")}
          <label><span>Vermietet</span><select name="rented"><option value="">laut Inserat</option><option value="ja" ${own.rented === true ? "selected" : ""}>ja</option><option value="nein" ${own.rented === false ? "selected" : ""}>nein</option></select></label></div>
        <div class="actions wrap"><button class="btn small">Übernehmen</button>${text ? '<button type="button" class="link" data-own-reset>Alle herausnehmen</button>' : ""}</div>
      </form>
      <p class="hint">Sie gelten statt der Angabe im Inserat, auch nach dem nächsten Suchlauf. Ein leeres Feld nimmt den Wert wieder heraus.</p></details>
    ${text ? `<p class="hint own-now">${it.pending_values ? `<i>Wird neu gerechnet, sobald der Mac die Werte hat.</i> ` : ""}Eigene Werte: ${esc(text)}</p>` : ""}`;
}

/** Eigene Werte speichern und das Angebot mit der neuen Rechnung zeigen. */
async function saveOwn(uid, werte) {
  const r = await api(`/api/listings/${encodeURIComponent(uid)}/werte`, { method: "PUT", body: JSON.stringify({ werte }) });
  toast(r.ausstehend ? `Gespeichert. ${macState().on ? "Neu gerechnet wird in den nächsten Minuten." : "Neu gerechnet wird, sobald der Mac wieder an ist."}` : "Übernommen und neu gerechnet", 4000);
  showAgain(uid);
}

/** Ein Angebot hat sich geändert: offene Details, Zahlen und Listen neu laden. */
function showAgain(uid) {
  if (state.open === uid) openDrawer(uid, state.trail);
  refreshStats();
  if (state.view === "uebersicht") showStart().catch(problem); else if (VIEWS[state.view].section === "angebote") loadListings(true);
}

function readOwn(form, it) {
  const own = it.own_values || {}, out = {};
  for (const key of Object.keys(OWN)) {
    const text = form[key].value.replace(/[\s.€]/g, "").replace(",", "."), x = text === "" ? null : Number(text);
    if (Number.isNaN(x)) { form[key].focus(); toast(`${OWN[key][0]}: Bitte eine Zahl eintragen`); return null; }
    if (x !== (own[key] ?? null)) out[key] = x;
  }
  const rented = { ja: true, nein: false }[form.rented.value] ?? null;
  if (rented !== (own.rented ?? null)) out.rented = rented;
  return out;
}

function factsPanel(it) {
  const market = it.price_per_sqm && it.market_price_sqm ? Math.round((it.price_per_sqm / it.market_price_sqm - 1) * 100) : null;
  const facts = [
    ["Objektart", typeLabel(it.property_type)],
    ["Grundstück", it.plot_area && `${fmtNum(it.plot_area)} m²`],
    ["Vermietet", it.rented == null ? "" : it.rented ? "ja" : "nein"],
    ["Energieklasse", it.energy_class],
    ["Vergleichspreis", it.market_price_sqm && `${fmtEur(it.market_price_sqm)}/m²${market == null ? "" : ` (${market > 0 ? "+" : "−"}${Math.abs(market)} %)`}`],
    ["Anbieter", it.seller_type && `${it.seller_type[0].toUpperCase()}${it.seller_type.slice(1)}`],
    ["Provision", it.commission_free == null ? "" : it.commission_free ? "keine" : "ja"],
    ["Lage", it.near_label],
    ["Erfasst", fmtWhen(it.first_seen)],
  ].filter(([, v]) => v);
  return `<section class="panel late"><h3>Angaben</h3><div class="facts">${facts.map(([k, v]) => lineHtml(esc(k), esc(v))).join("")}</div></section>`;
}

function scorePanel(it) {
  const rows = (it.score_breakdown || []).map((c) => lineHtml(`${esc(c.label)}<small>${esc(c.detail || "")}</small>`, c.points == null ? "keine Daten" : `${fmtNum(c.points)} von ${fmtNum(c.weight)}`)).join("");
  return rows ? `<section class="panel late"><details class="fold"><summary><span>Deal-Score: ${it.score == null ? "–" : Math.round(it.score)} von 100 Punkten</span>${icon("chevron")}</summary>${rows}</details></section>` : "";
}

// Portale liefern Beschreibungen als einen Block mit Formatzeichen: Überschriften und Listen bekommen eigene Zeilen
const descHtml = (text) => esc(text
  .replace(/(^|\s+)#+\s+/g, "\n\n")
  .replace(/\s*\*\*([^*]{2,60}:)\*\*\s*/g, "\n\n**$1**\n")
  .replace(/\s*\\-\s*|\s+•\s+/g, "\n• ")
  .replace(/\\([-*_#+.!()[\]])/g, "$1")
  .trim()).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>").replaceAll("**", "");

/** Merkliste und Stand sind zweierlei: Auch was kontaktiert ist, bleibt gemerkt. */
const mineHtml = (it) => `<button class="btn mark ${it.gemerkt ? "on" : ""}" id="btn-mark" aria-pressed="${!!it.gemerkt}" title="${it.gemerkt ? "Von der Merkliste nehmen" : "Auf die Merkliste setzen"}">${icon("star")}<span>${it.gemerkt ? "Auf der Merkliste" : "Merken"}</span></button>
  <div class="segments wide" id="status-row" role="group" aria-label="Euer Stand">${Object.entries(STATUS_NAMES).map(([k, l]) => `<button class="seg ${it.user_status === k ? "on" : ""}" data-status="${k}" aria-pressed="${it.user_status === k}">${l}</button>`).join("")}</div>`;

function drawerHtml(it) {
  const imgs = [...new Set((it.extra?.images?.length ? it.extra.images : [it.image_url]).filter(realPhoto))];
  const history = it.price_history || [], place = [it.street, placeLine(it)].filter(Boolean).join(", ");
  const figures = [["Wohnfläche", it.living_area && `${fmtNum(it.living_area)} m²`], ["Zimmer", it.rooms && fmtNum(it.rooms)], ["Preis je m²", it.price_per_sqm && fmtEur(it.price_per_sqm)],
    ["Kaltmiete", it.rent_monthly && fmtEur(it.rent_monthly)], ["Hausgeld", it.hausgeld && fmtEur(it.hausgeld)], ["Baujahr", it.year_built]].filter(([, v]) => v);
  const out = it.status === "aussortiert";
  return `
  <div class="sheet-head">
    <span class="sheet-from">${esc(sourceLabel(it.source))}</span>
    <div class="actions">${stepsHtml(it.uid)}${it.url ? `<a class="btn small" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">Zum Inserat</a>` : ""}${closeButton}</div>
  </div>
  <div class="sheet-body">
    <div class="sheet-top ${imgs.length ? "" : "no-photo"}">
      ${imgs.length ? `<div class="gallery-box"><div class="gallery" id="gallery">${imgs.map((src) => `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`).join("")}</div>
        ${imgs.length > 1 ? `<button class="turn prev" data-turn="-1" aria-label="Voriges Bild">${icon("chevron")}</button><button class="turn next" data-turn="1" aria-label="Nächstes Bild">${icon("chevron")}</button>` : ""}</div>` : ""}
      <div class="summary">
        <h2>${esc(it.title)}</h2>
        <p>${esc(place)}</p>
        <div class="marks">${marksHtml(it)}</div>
        <div class="sum-price"><b>${fmtEur(it.price)}</b>${it.price_note ? `<span>${esc(it.price_note)}</span>` : ""}</div>
        <div class="figures">${figures.map(([k, v]) => `<div><span>${k}</span><b>${v}</b></div>`).join("")}</div>
        <div class="mine" id="mine">${mineHtml(it)}</div>
        ${it.out_reason ? `<div class="caution out-note"><span><b>${out ? "Aussortiert" : "Vorsicht"}:</b> ${esc(it.out_reason)}</span>${CLOUD || (!out && it.gemerkt) ? "" : `<button class="btn small" id="btn-keep">${out ? "Doch behalten" : "Wieder aussortieren"}</button>`}</div>` : ""}
      </div>
    </div>
    <div class="sheet-cols">
      <div>
        ${checkPanel(it)}
        ${factsPanel(it)}
        ${it.description ? `<section class="panel late"><h3>Beschreibung</h3><div class="desc">${descHtml(it.description)}</div>${it.detail_fetched_at ? "" : '<p class="hint">Auszug aus der Ergebnisliste. Alles steht im Inserat.</p>'}</section>` : ""}
        ${scorePanel(it)}
      </div>
      <div>
        <section class="panel" id="inquiry" data-uid="${esc(it.uid)}"><h3>Anfrage an den Anbieter</h3></section>
        <section class="panel" id="finance"><h3>Finanzierung</h3></section>
        <section class="panel"><h3>Notizen</h3><textarea id="notes" aria-label="Notizen" placeholder="Rückruf, Besichtigungstermin, offene Fragen">${esc(it.notes || "")}</textarea></section>
        <section class="panel" id="drawer-docs"><h3>Unterlagen</h3></section>
        ${history.length > 1 ? `<section class="panel"><h3>Preisverlauf</h3>${sparkline(history)}${history.slice().reverse().map((h) => lineHtml(fmtDate(h.seen_at), fmtEur(h.price))).join("")}</section>` : ""}
        ${(it.also_on || []).length ? `<section class="panel"><h3>Auch inseriert</h3>${it.also_on.map((a) => lineHtml(a.url ? `<a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceLabel(a.source))}</a>` : esc(sourceLabel(a.source)), fmtEur(a.price))).join("")}</section>` : ""}
      </div>
    </div>
  </div>`;
}

function bindDrawer(it) {
  const uid = it.uid;
  $("#drawer-close").onclick = closeDrawer;
  drawerDocs(uid).catch(problem);
  $("#drawer [data-ask]").onclick = () => openChat({ about: true });
  $$("#drawer [data-turn]").forEach((b) => (b.onclick = () => { const g = $("#gallery"); g.scrollBy({ left: b.dataset.turn * g.clientWidth, behavior: "smooth" }); }));
  $$("#drawer .fold[data-fold]").forEach((f) => f.addEventListener("toggle", () => remembered.set(`immo_${f.dataset.fold}`, f.open ? "1" : "0")));
  $("#mine").onclick = async (e) => {
    const b = e.target.closest("button"), was = it.status;
    if (!b || b.dataset.status === it.user_status) return;
    Object.assign(it, await mark(uid, b.dataset.status ? { user_status: b.dataset.status } : { gemerkt: !it.gemerkt }, mineOf(it)));
    updateCard(uid);
    if (state.open !== uid) return;
    if (it.status !== was) { openDrawer(uid, state.trail); return; }          // aussortiert oder wieder dabei
    $("#mine").innerHTML = mineHtml(it);
    inquiryPanel(it).catch(problem);
  };
  inquiryPanel(it).catch(problem);
  financePanel(it).catch(problem);
  if ($("#own-form")) {
    $("#own-form").onsubmit = (e) => {
      e.preventDefault();
      const werte = readOwn(e.target, it);
      if (werte && !Object.keys(werte).length) toast("Es hat sich nichts geändert"); else if (werte) saveOwn(uid, werte);
    };
    if ($("[data-own-reset]")) $("[data-own-reset]").onclick = () => saveOwn(uid, Object.fromEntries(Object.keys(it.own_values).map((key) => [key, null])));
  }
  if ($("#btn-keep")) $("#btn-keep").onclick = async () => {
    const keep = it.status === "aussortiert";
    await api(`/api/listings/${encodeURIComponent(uid)}`, { method: "PATCH", body: JSON.stringify({ keep }) });
    toast(keep ? "Steht wieder bei den Angeboten" : "Wieder aussortiert");
    closeDrawer();
    refreshStats();
    if (VIEWS[state.view].section === "angebote") loadListings(true); else showStart().catch(problem);
  };
  let timer;
  $("#notes").oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await api(`/api/listings/${encodeURIComponent(uid)}`, { method: "PATCH", body: JSON.stringify({ notes: e.target.value }) });
      toast("Notiz gespeichert");
    }, 700);
  };
}

// ------------------------------------------------------------------ Portale
const STATUS_CLASS = { ok: "ok", blockiert: "err", fehler: "err", "nicht erlaubt": "err", teilweise: "warn", "nicht eingerichtet": "warn", running: "warn", abgebrochen: "idle" };
const STATUS_TEXT = { ok: "Verbunden", running: "Läuft gerade", teilweise: "Teilweise" };
const capital = (s) => s[0].toUpperCase() + s.slice(1);

function renderSources() {
  const st = state.status;
  if (!st) return;
  const row = (label, text, meta, cls, status, error = "") => `<div class="row source"><span class="row-main"><span class="row-title">${esc(label)}</span><span class="row-sub wrap">${esc(text)}</span>
      ${meta ? `<span class="row-sub wrap">${esc(meta)}</span>` : ""}${error ? `<span class="row-sub wrap bad">${esc(error)}</span>` : ""}</span><span class="status ${cls}">${esc(status)}</span></div>`;
  setHtml($("#source-grid"), st.sources.map((s) => {
    const last = s.last, setup = s.access === "mail" && (!last || last.status === "nicht eingerichtet");
    const meta = [`${s.listings.toLocaleString("de-DE")} aktive Angebote`, s.access === "mail" ? "kommt per E-Mail" : "", last ? `letzter Abruf ${ago(last.started_at)}: ${last.found} gefunden, ${last.new} neu` : ""].filter(Boolean).join(" · ");
    return row(s.label, s.description, meta, setup ? "idle" : STATUS_CLASS[last?.status] || "idle", setup ? "Noch nicht eingerichtet" : last ? STATUS_TEXT[last.status] || capital(last.status) : "Noch nicht gelaufen", last?.error);
  }).concat(st.planned.map((p) => row(p.label, p.description, "", "idle", p.access === "blocked" ? "Gesperrt" : "Geplant"))).join(""));
}

async function loadRuns() {
  const data = await api("/api/runs?limit=10");
  const rows = data.items.map((r) => {
    const detail = r.sources.map((s) => `${sourceLabel(s.source)}${s.status === "ok" ? "" : ` (${s.status})`} ${s.found || 0}`).join(", ");
    return `<tr><td>${fmtWhen(r.started_at)}</td><td><span class="status ${STATUS_CLASS[r.status] || "idle"}">${esc(r.status === "ok" ? "Fertig" : r.status === "running" ? "Läuft" : capital(r.status))}</span></td>
      <td class="num">${r.found}</td><td class="num">${r.new}</td><td class="num">${r.updated}</td><td class="num">${r.filtered}</td>
      <td class="wrap">${esc(detail)}${r.message ? `<div class="clamp" title="${esc(r.message)}">${esc(r.message)}</div>` : ""}</td></tr>`;
  }).join("");
  $("#runs-table").innerHTML = `<thead><tr><th>Start</th><th>Status</th><th class="num">Gefunden</th><th class="num">Neu</th><th class="num">Geändert</th><th class="num">Aussortiert</th><th>Gefunden je Portal</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7">Noch keine Suchläufe.</td></tr>'}</tbody>`;
}

// ----------------------------------------------------------- Rechnung einstellen
const fmtField = (f, v) => {
  const x = v * f.scale;
  return Number.isInteger(f.step) ? String(Math.round(x)) : x.toFixed(1);
};

async function renderTuner() {
  const b = await api("/api/bewertung");
  state.bewertung = b;
  $("#tuner-grid").innerHTML = b.felder.map((f) => {
    const changed = Math.abs(b.werte[f.key] - b.reel[f.key]) > 1e-9;
    return `<label class="tune ${changed ? "changed" : ""}" data-key="${f.key}">
      <span class="tune-text"><span class="tune-label">${esc(f.label)}</span><span class="tune-help">${esc(f.help)}</span></span>
      <span class="tune-input"><input type="number" inputmode="decimal" name="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"
        value="${fmtField(f, b.werte[f.key])}"><em>${esc(f.unit)}</em></span>
    </label>`;
  }).join("");
  tunerPreview();
  renderPresets(b);
  if (CLOUD) $$("#tuner input, #tuner button").forEach((el) => (el.disabled = true));
}

function renderPresets(b) {
  $("#preset-list").innerHTML = b.filter.map((p) => `
    <span class="preset ${b.aktiv === p.name ? "on" : ""}">
      <button type="button" class="preset-apply" data-name="${esc(p.name)}" aria-pressed="${b.aktiv === p.name}">${esc(p.name)}</button>
      ${p.fest ? "" : `<button type="button" class="preset-del" data-name="${esc(p.name)}" aria-label="Filter löschen" title="Filter löschen">${icon("close")}</button>`}
    </span>`).join("");
  $("#tuner-state").textContent = b.aktiv ? "" : "Eigene Werte, nicht gespeichert";
}

function tunerValues() {
  const out = {};
  for (const f of state.bewertung.felder) {
    const raw = $(`#tuner-grid input[name="${f.key}"]`).value.replace(",", ".");
    const v = Number(raw);
    if (raw === "" || Number.isNaN(v) || v < f.min || v > f.max) return null;
    out[f.key] = v / f.scale;
  }
  return out;
}

function tunerPreview() {
  const w = tunerValues() || state.bewertung.werte;
  const price = 300000, area = 70;
  const neg = price * (1 - w.verhandlung), zins = neg * w.zins / 12, tilg = neg * w.tilgung / 12;
  const rate = zins + tilg, res = area * w.ruecklage_eur_qm_monat;
  const need = (rate + res) / (1 - w.mietausfall);
  $("#tuner-preview").innerHTML = `<b>Beispiel: Wohnung für ${fmtEur(price)} mit ${area} m²</b>
    ${lineHtml("Preis nach Verhandlung", fmtEur(neg))}${lineHtml("Zins", `${fmtEur(zins)} / Mon.`)}${lineHtml("Tilgung", `${fmtEur(tilg)} / Mon.`)}${lineHtml("Rücklage", `${fmtEur(res)} / Mon.`)}
    ${lineHtml("Kosten im Monat", fmtEur(rate + res), true)}${lineHtml(`Nötige Kaltmiete<small>mit Mietausfallwagnis, ${fmtNum(need / area)} €/m²</small>`, fmtEur(need), true)}`;
}

let tunerTimer;
function bindTuner() {
  if (CLOUD) { $("#tuner").classList.add("readonly"); return; }        // online nur ansehen
  $("#tuner-grid").addEventListener("input", (e) => {
    const label = e.target.closest(".tune");
    const vals = tunerValues();
    label?.classList.toggle("invalid", !vals && !!e.target.value);
    tunerPreview();
    clearTimeout(tunerTimer);
    if (!vals) return;
    $("#tuner-state").textContent = "Wird neu bewertet …";
    tunerTimer = setTimeout(async () => {
      try {
        const r = await api("/api/bewertung", { method: "PUT", body: JSON.stringify({ werte: vals }) });
        afterTuner(r, "Neu bewertet");
      } catch (err) { toast(err.message); }
    }, 700);
  });
  $("#preset-list").addEventListener("click", async (e) => {
    const del = e.target.closest(".preset-del");
    const apply = e.target.closest(".preset-apply");
    if (del) {
      if (!confirm(`Filter „${del.dataset.name}“ löschen?`)) return;
      state.bewertung = await api(`/api/bewertung/filter/${encodeURIComponent(del.dataset.name)}`, { method: "DELETE" });
      renderPresets(state.bewertung);
      toast("Filter gelöscht");
    } else if (apply) {
      const p = state.bewertung.filter.find((x) => x.name === apply.dataset.name);
      const r = await api("/api/bewertung", { method: "PUT", body: JSON.stringify({ werte: p.werte }) });
      afterTuner(r, `Filter „${p.name}“ aktiv`);
    }
  });
  $("#preset-save").addEventListener("click", async () => {
    const name = $("#preset-name").value.trim();
    if (!name) { $("#preset-name").focus(); toast("Bitte einen Namen eingeben"); return; }
    try {
      state.bewertung = await api("/api/bewertung/filter", { method: "POST", body: JSON.stringify({ name }) });
      $("#preset-name").value = "";
      renderPresets(state.bewertung);
      toast(`Filter „${name}“ gespeichert`);
    } catch (err) { toast(err.message); }
  });
  $("#preset-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#preset-save").click(); } });
}

async function afterTuner(r, msg) {
  state.stats = r.stats;
  renderCounts();
  state.bewertung = r;
  const s = r.stats;
  toast(`${msg}: Rechnung geht bei ${s.top} auf, ${s.near} knapp dran`);
  await renderTuner();
}

async function renderRules() {
  renderTuner();
  const cfg = await api("/api/config");
  state.config = cfg;
  $("#rent-count").textContent = count((cfg.rents || []).length, "Stadt", "Städte");
  $("#market-count").textContent = count(new Set(cfg.market.map((m) => m.city)).size, "Ort", "Orte");
  $("#profile-count").textContent = `${cfg.profiles.filter((p) => p.active !== false).length} aktiv`;
  $("#market-table").innerHTML = `<thead><tr><th>Ort</th><th>Objektgruppe</th><th class="num">Ø €/m²</th><th class="num">Spanne</th><th class="num">Trend 1 J.</th><th>Quelle</th></tr></thead><tbody>${
    cfg.market.map((m) => `<tr><td>${esc(m.city)}</td><td>${esc(m.property_group === "wohnung" ? "Wohnungen" : "Häuser")}</td><td class="num">${fmtEur(m.price_sqm)}</td>
      <td class="num">${fmtEur(m.price_low)} – ${fmtEur(m.price_high)}</td><td class="num">${m.trend_1y == null ? "–" : `${m.trend_1y > 0 ? "+" : ""}${fmtNum(m.trend_1y)} %`}</td><td>${esc(m.source)}</td></tr>`).join("")
    || '<tr><td colspan="6">Noch keine Marktdaten. Sie kommen mit dem ersten Abruf von Immowelt.</td></tr>'}</tbody>`;
  const num2 = (v) => v.toFixed(2).replace(".", ",");
  $("#rent-table").innerHTML = `<thead><tr><th>Stadt</th><th class="num">Baujahr 1965</th><th class="num">Baujahr 1985</th><th class="num">Baujahr 2018</th><th>Gültig ab</th><th>Quelle</th></tr></thead><tbody>${
    (cfg.rents || []).map((m) => `<tr><td>${esc(m.city)}</td><td class="num">${num2(m.alt)} €</td><td class="num">${num2(m.mittel)} €</td><td class="num">${num2(m.neu)} €</td>
      <td>${m.gueltig_ab ? new Date(m.gueltig_ab).toLocaleDateString("de-DE") : "–"}</td><td><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.titel)}</a></td></tr>`).join("")}</tbody>`;
  $("#profiles").innerHTML = cfg.profiles.map((p) => {
    const f = p.filters || {};
    const reg = f.region ? `${(f.region.points || []).map((x) => x.name).join(" – ")} +${f.region.radius_km} km${(f.region.points || []).length > 1 ? " (inkl. dazwischen)" : ""}` : "";
    const fl = [reg, f.price_min && `ab ${fmtEur(f.price_min)}`, f.price_max && `bis ${fmtEur(f.price_max)}`, f.living_area_min && `ab ${f.living_area_min} m²`,
      (f.property_types || []).map(typeLabel).join(", ")].filter(Boolean).join(" · ");
    const urls = Object.entries(p.sources || {}).flatMap(([k, list]) => (list || []).map((u) => `<li><b>${esc(sourceLabel(k))}:</b> ${esc(u)}</li>`)).join("");
    return `<div class="row source"><span class="row-main"><span class="row-title">${esc(p.name || p.id)}</span><span class="row-sub wrap">${esc(fl)}${(f.exclude_keywords || []).length ? ` · ohne: ${esc(f.exclude_keywords.join(", "))}` : ""}</span>
      ${urls ? `<details class="fold"><summary>Suchadressen${icon("chevron")}</summary><ul>${urls}</ul></details>` : ""}</span><span class="status ${p.active === false ? "idle" : "ok"}">${p.active === false ? "Pausiert" : "Aktiv"}</span></div>`;
  }).join("");
}

// ------------------------------------------------------------------- Stand
function statusLine() {
  const st = state.status, lr = st.last_run, bad = st.sources.filter((s) => ["blockiert", "fehler", "nicht erlaubt"].includes(s.last?.status));
  if (CLOUD) {
    const mac = macState();
    return mac.on ? ["ok", "Mac ist an"] : ["warn", `Mac ist aus, Stand ${ago(mac.last)}`];
  }
  if (st.running) return ["busy", "Suche läuft …"];
  if (!lr) return ["idle", "Noch keine Suche"];
  return bad.length ? ["warn", bad.length === 1 ? troubleOf(bad[0]) : `${bad.length} Portale waren nicht erreichbar`] : ["ok", "Alles in Ordnung"];
}

const statusRows = () => {
  const st = state.status, lr = st.last_run;
  return [lr && ["Letzte Suche", fmtWhen(lr.finished_at || lr.started_at)], st.next_run && ["Nächste Suche", fmtWhen(st.next_run)]].filter(Boolean);
};

function renderStatus() {
  const st = state.status;
  if (!st) return;
  if (!CLOUD) {
    $("#btn-run").disabled = st.running;
    $("#btn-run").textContent = st.running ? "Suche läuft …" : "Jetzt suchen";
  }
  const [cls, text] = statusLine();
  $("#gear").classList.toggle("warn", !CLOUD && cls === "warn");
  setHtml($("#foot"), `<span class="status ${cls}">${esc(text)}</span>${statusRows().map(([k, v]) => `<span>${k} ${v}</span>`).join("")}
    ${CLOUD ? `<span class="foot-end">Angemeldet als ${esc(person())} · <button class="link" data-logout>Abmelden</button></span>` : ""}`);
}

async function refreshStatus() {
  try {
    state.status = await api("/api/status");
    renderStatus();
    if (state.view === "quellen") renderSources();
    if (state.wasRunning && !state.status.running) {
      toast("Suche abgeschlossen");
      await refreshStats();
      if (state.view === "uebersicht") showStart().catch(problem);
      if (VIEWS[state.view]?.section === "angebote") loadListings(true);
      if (state.view === "quellen") loadRuns();
    }
    state.wasRunning = state.status.running;
  } catch (_) { /* Server kurz weg – nächster Versuch */ }
}

async function refreshStats() {
  state.stats = await api("/api/stats");
  renderCounts();
}

// --------------------------------------------------------------------- Start
const FIELDS = { q: "#f-q", property_type: "#f-type", source: "#f-source", rented: "#f-rented", price_max: "#f-pmax", area_min: "#f-amin" };
function resetFilters() {
  Object.assign(state.filters, NO_FILTERS);
  for (const id of Object.values(FIELDS)) $(id).value = "";
}

function bindFilters() {
  const f = state.filters, reload = () => loadListings(true);
  let t;
  const typing = (id, key, ms) => $(id).addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { f[key] = e.target.value.trim(); reload(); }, ms); });
  const choice = (id, key) => $(id).addEventListener("change", (e) => { f[key] = e.target.value; reload(); });
  typing("#f-q", "q", 250); typing("#f-pmax", "price_max", 400); typing("#f-amin", "area_min", 400);
  choice("#f-type", "property_type"); choice("#f-source", "source"); choice("#f-rented", "rented"); choice("#f-sort", "sort");
  $("#list").addEventListener("click", (e) => {       // Überschriften der Spalten: noch ein Klick dreht die Reihenfolge um
    const keys = e.target.closest("[data-sort]")?.dataset.sort.split(" ");
    if (keys) { f.sort = keys[(keys.indexOf(f.sort) + 1) % keys.length]; reload(); }
  });
  $("#f-group").addEventListener("click", (e) => {
    const b = e.target.closest("[data-group]");
    if (b) { f.group = b.dataset.group; renderGroups(); reload(); }
  });
  $("#f-toggle").addEventListener("click", (e) => e.currentTarget.setAttribute("aria-expanded", $("#f-more").classList.toggle("open")));
  $("#f-reset").addEventListener("click", () => { const { group } = f; resetFilters(); f.group = group; reload(); });
  $("#btn-more").addEventListener("click", () => { state.offset += state.pageSize; loadListings(false); });
}

/** Klicks auf Karten, in der Liste genauso wie auf der Übersicht. */
function bindOffers(root) {
  root.addEventListener("click", async (e) => {
    if (e.target.closest("[data-reset]")) { showGroup(""); return; }
    const card = e.target.closest(".offer[data-uid]");
    if (!card) return;
    if (e.target.closest("a")) return;          // „Inserat öffnen“
    const uid = card.dataset.uid, before = mineOf(shownOffers.get(uid)), act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) { openDrawer(uid); return; }
    await mark(uid, act === "hide" ? { user_status: "verworfen" } : { gemerkt: !before.gemerkt }, before);
    updateCard(uid);
  });
  root.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("offer")) openDrawer(e.target.dataset.uid);
  });
}

async function init() {
  first = Promise.all([refreshStatus(), refreshStats()]);
  first.catch(() => { /* wird unten gemeldet */ });
  state.config = await api("/api/config");
  names.sources = state.config.sources;
  const types = new Set(state.config.profiles.flatMap((p) => p.filters?.property_types || []));
  $("#f-type-label").hidden = types.size === 1;        // wird nur eine Art gesucht, gibt es nichts auszuwählen
  $("#f-type").insertAdjacentHTML("beforeend", Object.entries(state.config.property_types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(""));
  $("#f-source").insertAdjacentHTML("beforeend", Object.entries(state.config.sources).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(""));
  bindFilters();
  bindOffers($("#list"));
  bindOffers($("#start-offers"));
  bindTuner();
  const openObjectPage = (uid) => { closeDrawer(); setView("unterlagen", uid); };
  initPost({ openDrawer, closeDrawer, refreshStats, setView, setSub, showObject: openObjectPage });
  initDossier({ openDrawer, refreshStats, setView, chatPlace, openChat });
  initCalculator({ closeDrawer, setView });
  initStart({ showGroup, reload: () => { refreshStats(); showStart().catch(problem); } });
  if (CLOUD) $$("#set-tabs .pill").filter((b) => VIEWS[b.dataset.go].local).forEach((b) => b.remove());
  else {
    [online, send, claude] = await Promise.all([import("./online.js"), import("./send.js"), import("./claude.js")]);
    online.initOnline();
    send.initSend();
    claude.initClaude({ chatChanged });
  }
  const go = { openDrawer, showInquiry, showFiltered, showObject: openObjectPage, fillCalculator: (values) => fillCalculator(values).then(() => setView("rechner")).catch(problem) };
  const after = (uid) => { state.open = uid; showAgain(uid); };         // danach zeigen, was jetzt gilt
  initChat({ ...go, closeDrawer, setView, changed, place });
  initLinks({ ...go, added: after,
    mark: async (it, change) => { await mark(it.uid, change, mineOf(it)); after(it.uid); },
    note: async (it, notes) => { await api(`/api/listings/${encodeURIComponent(it.uid)}`, { method: "PATCH", body: JSON.stringify({ notes }) }); toast("Notiz gespeichert"); after(it.uid); },
    saveOwn: async (it, werte) => { state.open = it.uid; await saveOwn(it.uid, werte); } });
  $("#offer-add").addEventListener("click", () => addOffer());
  document.addEventListener("click", (e) => {
    const go = e.target.closest("[data-go]")?.dataset.go;
    if (go) setView(go);
    if (e.target.closest("[data-logout]")) logout();
  });
  $("#drawer-backdrop").addEventListener("click", closeDrawer);
  $("#drawer").addEventListener("click", (e) => { const b = e.target.closest("[data-step]"); if (b) step(Number(b.dataset.step)); });
  document.addEventListener("keydown", (e) => {
    if (!$("#drawer").classList.contains("open")) { if (e.key === "Escape") closeViewer(); return; }
    if (e.key === "Escape") { if (!closeViewer()) closeDrawer(); }
    else if (["ArrowLeft", "ArrowRight"].includes(e.key) && !e.metaKey && !e.altKey && $("#viewer").hidden && !e.target.closest?.("input, textarea, select, .gallery")) step(e.key === "ArrowRight" ? 1 : -1);
  });
  if (CLOUD) {
    // Gesucht wird am Mac, jeden Morgen; der Knopf holt nur den neuesten Stand
    $("#btn-run").textContent = "Neu laden";
    $("#btn-run").dataset.for = "uebersicht angebote favoriten anfragen unterlagen quellen";
    $("#btn-run").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await refresh(); await showLatest(); toast("Neuester Stand geladen"); } catch (err) { problem(err); }
      btn.disabled = false;
    });
  } else $("#btn-run").addEventListener("click", async () => {
    const r = await api("/api/runs", { method: "POST" });
    toast(r.started ? "Suche gestartet, das dauert ein paar Minuten" : r.message);
    state.wasRunning = true;
    refreshStatus();
  });
  goHash();
  window.addEventListener("hashchange", goHash);
  await first;
  if (!CLOUD) { setInterval(refreshStatus, 8000); setInterval(watchLocal, 60e3); return; }
  // Online: jede Minute nachsehen, ob es etwas Neues gibt (unveränderte Dateien werden nicht erneut geladen)
  const look = async () => {
    if (document.hidden) return;
    try { if (await refresh()) await showLatest(); else renderStatus(); } catch (e) { if (e instanceof NeedLogin) showLogin(e.message); }
  };
  setInterval(look, 60e3);
  document.addEventListener("visibilitychange", look);
}

// Neuen Stand anzeigen, ohne jemanden beim Schreiben, Lesen oder Blättern zu stören
async function showLatest() {
  await Promise.all([refreshStatus(), refreshStats()]);
  if (state.view === "uebersicht") await showStart();
  if (state.view === "anfragen" && !isWriting()) await loadInquiries(false);
  if (state.view === "unterlagen" && !$("#doc-page .doc-add input:disabled")) await showDocuments();
}

// Am Mac: neue Antworten und Änderungen aus dem Online-Dashboard erscheinen von selbst
async function watchLocal() {
  if (document.hidden || !["uebersicht", "anfragen", "unterlagen"].includes(state.view)) return;
  try { await showLatest(); } catch (_) { /* nächster Versuch folgt */ }
}

// Fehlgeschlagene Klicks melden; Bilder, die es beim Portal nicht mehr gibt, einfach weglassen
window.addEventListener("unhandledrejection", (e) => problem(e.reason));
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG" && e.target.closest(".photo, .gallery")) e.target.remove(); }, true);

init().catch((e) => {
  if (e instanceof NeedLogin) showLogin(e.message);
  else {
    for (const id of ["#start-numbers", "#start-offers", "#start-inq", "#start-docs"]) $(id).hidden = true;
    $("#start-todo").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}<br><button class="btn">Erneut versuchen</button></div>`;
    $("#start-todo .btn").onclick = () => location.reload();
  }
});
