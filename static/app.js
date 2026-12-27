// ImmoRadar Dashboard – ohne Build-Schritt, reines ES-Modul.
// Derselbe Code läuft am Mac und online; woher die Daten kommen, regelt cloud.js.
import { $, $$, esc, fmtEur, fmtNum, pct, ago, fmtDate, toast } from "./util.js?v=2e2dd57903";
import { CLOUD, api, refresh, macState, person, logout, NeedLogin, showLogin } from "./cloud.js?v=2e2dd57903";
import { initPost, loadInquiries, loadDocuments, drawerDocs, closeViewer, isWriting } from "./post.js?v=2e2dd57903";

let online = null;       // Seite „Online-Zugang“, gibt es nur am Mac

const state = {
  view: "angebote",
  config: null,
  stats: null,
  status: null,
  items: [],
  total: 0,
  offset: 0,
  pageSize: 40,
  filters: { q: "", property_type: "", source: "", price_max: "", area_min: "", sort: "score", only_top: false, only_new: false },
  wasRunning: false,
};

// ------------------------------------------------------------------ helpers
const ICON = {
  star: '<svg viewBox="0 0 24 24"><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  ext: '<svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
  pin: '<svg viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  home: '<svg viewBox="0 0 24 24"><path d="M3 10.5 12 3l9 7.5M5 9v11h14V9"/></svg>',
  undo: '<svg viewBox="0 0 24 24"><path d="M9 14 4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3"/></svg>',
};

const nearFrom = () => state.stats?.near_from ?? 0.8;
const sourceLabel = (key) => state.config?.sources?.[key] || key;
const typeLabel = (key) => state.config?.property_types?.[key] || key || "–";
function scoreClass(score) {
  const top = state.stats?.top_threshold ?? 70;
  if (score == null) return "low";
  return score >= top ? "high" : score >= 50 ? "mid" : "low";
}

// ------------------------------------------------------------------- views
const VIEWS = {
  angebote: { title: "Angebote", sub: "Alle aktiven Kaufangebote aus euren Suchprofilen, nach Deal-Score sortiert.", section: "angebote" },
  favoriten: { title: "Merkliste", sub: "Angebote, die ihr euch gemerkt habt – inklusive Status und Notizen.", section: "angebote" },
  anfragen: { title: "Anfragen", sub: "Der ganze E-Mail-Verkehr zu den angeschriebenen Objekten. Antworten könnt ihr gleich hier.", section: "anfragen" },
  unterlagen: { title: "Unterlagen", sub: "Alle Dateien der Anbieter, nach Objekt und Art sortiert.", section: "unterlagen" },
  quellen: { title: "Quellen & Läufe", sub: "Welche Portale angebunden sind, wie sie abgerufen werden und wie die letzten Läufe verliefen.", section: "quellen" },
  bewertung: { title: "Bewertung", section: "bewertung", sub: CLOUD ? "Nach diesen Werten rechnet ImmoRadar."
    : "Eigene Werte für die Rechnung einstellen, als Filter speichern und mit einem Klick wieder aktivieren." },
  online: { title: "Online-Zugang", sub: "Dasselbe Dashboard im Internet, für alle, die mitarbeiten.", section: "online" },
};

// Nicht (mehr) angemeldet → Anmeldefeld; alles andere als kurze Meldung
function problem(e) {
  if (e instanceof NeedLogin) showLogin(e.message);
  else toast(e.message, 5000);
}

function setView(view) {
  state.view = view;
  const v = VIEWS[view];
  $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  $("#page-title").textContent = v.title;
  $("#page-sub").textContent = v.sub;
  $$(".view").forEach((s) => (s.hidden = s.id !== `view-${v.section}`));
  if (v.section === "angebote") {
    $("#kpis").hidden = view === "favoriten";
    loadListings(true);
  } else if (view === "anfragen") {
    loadInquiries().catch(problem);
  } else if (view === "unterlagen") {
    loadDocuments().catch(problem);
  } else if (view === "online") {
    online.loadOnline(() => state.view === "online").catch(problem);
  } else if (view === "quellen") {
    renderSources();
    loadRuns();
  } else if (view === "bewertung") {
    renderRules();
  }
  history.replaceState(null, "", `#${view}`);
}

// --------------------------------------------------------------------- kpis
function renderKpis() {
  const s = state.stats;
  if (!s) return;
  const items = [
    { label: "Aktive Angebote", value: s.active, hint: s.by_source.map((x) => `${sourceLabel(x.source)} ${x.n}`).join(" · ") || "noch keine Daten" },
    { label: "Neu (24 h)", value: s.new_24h, hint: "seit gestern hinzugekommen" },
    s.top_rule === "reel"
      ? { label: "Rechnung geht auf", value: s.top, hint: "Kaltmiete ≥ Bankrate + Rücklage", accent: true }
      : { label: "Top-Deals", value: s.top, hint: `Score ≥ ${s.top_threshold}`, accent: true },
    { label: "Knapp dran", value: s.near ?? "–", hint: `Miete deckt ${Math.round((s.near_from ?? 0.8) * 100)}–99 %` },
    { label: "Preis gesenkt", value: s.price_drops, hint: "seit Erfassung" },
  ];
  $("#kpis").innerHTML = items.map((k) => `
    <div class="kpi ${k.accent ? "accent" : ""}">
      <div class="kpi-label">${esc(k.label)}</div>
      <div class="kpi-value">${esc(k.value)}</div>
      <div class="kpi-hint">${esc(k.hint)}</div>
    </div>`).join("");
  $("#nav-count-active").textContent = s.active || "";
  $("#nav-count-fav").textContent = s.favorites || "";
  $("#nav-count-replies").textContent = s.unseen_replies ? `${s.unseen_replies} neu` : "";
  $("#nav-count-docs").textContent = s.documents || "";
}

// --------------------------------------------------------------------- list
function listingQuery() {
  const f = state.filters;
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  if (f.property_type) p.set("property_type", f.property_type);
  if (f.source) p.set("source", f.source);
  if (f.price_max) p.set("price_max", f.price_max);
  if (f.area_min) p.set("area_min", f.area_min);
  if (f.only_top) p.set("only_top", "true");
  if (f.only_new) p.set("only_new", "true");
  if (state.view === "favoriten") p.set("user_status", "favorit");
  p.set("sort", f.sort);
  p.set("limit", state.pageSize);
  p.set("offset", state.offset);
  return p.toString();
}

async function loadListings(reset = false) {
  if (reset) {
    state.offset = 0;
    $("#list").innerHTML = '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
  }
  try {
    const data = await api(`/api/listings?${listingQuery()}`);
    state.items = reset ? data.items : state.items.concat(data.items);
    state.total = data.total;
    renderList();
  } catch (e) {
    $("#list").innerHTML = `<div class="empty"><h3>Konnte Angebote nicht laden</h3>${esc(e.message)}</div>`;
  }
}

function renderList() {
  const list = $("#list");
  $("#result-meta").innerHTML = `<span>${state.total.toLocaleString("de-DE")} Angebote</span><span>${state.status?.last_run ? `Stand: ${fmtDate(state.status.last_run.finished_at || state.status.last_run.started_at)}` : ""}</span>`;
  if (!state.items.length) {
    const running = state.status?.running;
    list.innerHTML = state.view === "favoriten"
      ? `<div class="empty"><h3>Noch nichts gemerkt</h3>Markiere Angebote mit dem Stern, dann erscheinen sie hier.</div>`
      : `<div class="empty"><h3>${running ? "Suchlauf läuft …" : "Keine Angebote gefunden"}</h3>${running
        ? "Die Portale werden gerade nacheinander abgefragt. Die ersten Ergebnisse erscheinen in wenigen Minuten."
        : "Passe die Filter an oder starte einen neuen Suchlauf."}</div>`;
    $("#btn-more").hidden = true;
    return;
  }
  list.innerHTML = state.items.map(cardHtml).join("");
  $("#btn-more").hidden = state.items.length >= state.total;
}

function marketDelta(it) {
  if (!it.price_per_sqm || !it.market_price_sqm) return "";
  const d = (it.price_per_sqm - it.market_price_sqm) / it.market_price_sqm;
  const cls = d <= -0.05 ? "good" : d >= 0.05 ? "bad" : "";
  const sign = d > 0 ? "+" : "−";
  return `<span class="delta ${cls}" title="Vergleich: ${fmtEur(it.market_price_sqm)}/m²">${sign}${Math.abs(Math.round(d * 100))} % vs. Markt</span>`;
}

// Reel-Rechnung: Kaltmiete vs. Bankrate + Rücklage
function qcLine(it) {
  const qc = it.quickcheck;
  if (!qc) return "";
  if (qc.ratio == null) return `<div class="qc na">Reel-Rechnung: keine Miete bekannt</div>`;
  const kind = qc.rent_basis_kind === "ist" ? "Ist-Miete" : qc.rent_estimated_from_neighbour ? "Miete geschätzt" : "Mietspiegel";
  const r = Math.round(qc.ratio * 100);
  const cls = qc.passes ? "pass" : qc.ratio >= nearFrom() ? "near" : "";
  const head = qc.passes ? `✓ Rechnung geht auf · ${r} %` : `${r} % gedeckt`;
  return `<div class="qc ${cls}" title="${esc(qc.verdict)}"><b>${head}</b>
    <span>${kind} ${fmtEur(qc.rent_net)} vs. ${fmtEur(qc.cost_month)}/Mon.</span>
    ${qc.passes ? "" : `<span>geht auf bis ${fmtEur(qc.break_even_price)}</span>`}
    ${(qc.warnings || []).length ? `<span class="warn">⚠ ${esc(qc.warnings.join(", "))}</span>` : ""}</div>`;
}

function qcPanel(it) {
  const qc = it.quickcheck;
  if (!qc) return `<div class="panel"><h3>Schnellcheck (Reel-Rechnung)</h3><p class="desc">Ohne Preis und Wohnfläche nicht berechenbar.</p></div>`;
  const p = qc.params || {};
  const num = (v) => String(v).replace(".", ",");
  const pct = (v) => `${String(+(v * 100).toFixed(2)).replace(".", ",")} %`;
  const row = (k, v, strong = false) => `<div class="qc-row ${strong ? "strong" : ""}"><span>${k}</span><b>${v}</b></div>`;
  const rentKind = qc.rent_basis_kind === "ist" ? "Ist-Kaltmiete (lt. Inserat)" : qc.rent_estimated_from_neighbour ? "Kaltmiete (geschätzt)" : "Kaltmiete (lt. Mietspiegel)";
  const verdictCls = qc.passes ? "pass" : qc.ratio != null && qc.ratio >= nearFrom() ? "near" : "fail";
  return `<div class="panel">
    <h3><span>Schnellcheck (Reel-Rechnung)</span><small>Werte unter „Bewertung“</small></h3>
    <div class="qc-verdict ${verdictCls}">${esc(qc.verdict)}</div>
    ${row(`Kaufpreis − ${Math.round(p.verhandlung * 100)} % Verhandlung`, fmtEur(qc.price_negotiated))}
    ${p.zins != null ? row(`Zins ${pct(p.zins)} pro Jahr`, `${fmtEur(qc.zins_month)} / Mon.`) : ""}
    ${p.tilgung != null ? row(`+ Tilgung ${pct(p.tilgung)} pro Jahr`, `${fmtEur(qc.tilgung_month)} / Mon.`) : ""}
    ${row(p.zins != null ? "= Bankrate" : `× ${num(p.annuitaet)} ÷ 12 = Bankrate (Zins + Tilgung)`, `${fmtEur(qc.rate_month)} / Mon.`)}
    ${row(`+ Rücklage Instandhaltung (${num(p.ruecklage_eur_qm_monat)} €/m²)`, `${fmtEur(qc.reserve_month)} / Mon.`)}
    ${row("= Monatliche Belastung", `${fmtEur(qc.cost_month)} / Mon.`, true)}
    ${row(rentKind, qc.rent_basis ? `${fmtEur(qc.rent_basis)} / Mon.` : "unbekannt")}
    ${qc.rent_basis ? row(`− Mietausfallwagnis (${pct(p.mietausfall || 0)})`, `${fmtEur(qc.vacancy_month)} / Mon.`) + row("= Miete nach Ausfallwagnis", `${fmtEur(qc.rent_net)} / Mon.`, true) : ""}
    ${qc.ratio != null ? row("Deckung", `${Math.round(qc.ratio * 100)} %`) : ""}
    ${qc.break_even_price ? row("Rechnung geht auf bis Angebotspreis", fmtEur(qc.break_even_price)) : ""}
    <p class="kpi-hint" style="margin:10px 0 0">
      ${qc.rent_market ? `Vergleichsmiete: ${fmtNum(qc.rent_market_sqm)} €/m² = ${fmtEur(qc.rent_market)}/Mon.<br>${qc.rent_source_url ? `<a href="${esc(qc.rent_source_url)}" target="_blank" rel="noopener">${esc(qc.rent_source)}</a>` : esc(qc.rent_source || "")}, Baujahr ${qc.rent_year}${qc.rent_year_assumed ? " angenommen (steht nicht im Inserat)" : ""}.` : "Für diesen Ort liegt keine Vergleichsmiete vor."}
      ${qc.rent_actual && qc.rent_potential != null ? `<br>Mietpotenzial: Ist-Miete liegt ${Math.abs(Math.round(qc.rent_potential * 100))} % ${qc.rent_potential >= 0 ? "unter" : "über"} dem Mietspiegel.` : ""}
      ${qc.rented && qc.rent_basis_kind !== "ist" ? "<br>Laut Inserat vermietet – die Ist-Miete steht aber nicht drin. Beim Anbieter erfragen." : ""}
      ${qc.hausgeld ? `<br>Hausgeld laut Inserat: ${fmtEur(qc.hausgeld)} / Mon.` : ""}
    </p>
    ${(qc.warnings || []).length ? `<p class="qc-warn">⚠ Im Inserat erwähnt: ${esc(qc.warnings.join(", "))}</p>` : ""}
    <p class="kpi-hint" style="margin:10px 0 0"><b>Vor dem Kauf trotzdem prüfen:</b> Zustand und Baujahr, Lage, Hausgeld, Rücklagen der WEG, Protokolle der Eigentümerversammlungen, Kaufnebenkosten, eure Finanzierung.</p>
  </div>`;
}

function badgesHtml(it) {
  const b = [];
  const isNew = Date.now() - new Date(it.first_seen).getTime() < 86400e3;
  if (isNew) b.push('<span class="badge new">Neu</span>');
  if (it.price_dropped && it.previous_price) b.push(`<span class="badge drop">Preis gesenkt · vorher ${fmtEur(it.previous_price)}</span>`);
  if (it.commission_free) b.push('<span class="badge free">Provisionsfrei</span>');
  if (it.seller_type === "privat") b.push('<span class="badge">Privat</span>');
  if (it.extra?.auction) b.push('<span class="badge warn">Versteigerung</span>');
  if (it.gross_yield) b.push(`<span class="badge free">Rendite ${pct(it.gross_yield)}</span>`);
  if (it.rented) b.push('<span class="badge">Vermietet</span>');
  const others = [...new Set((it.also_on || []).map((a) => (a.source === it.source ? "__self" : a.source)))];
  others.forEach((s) => b.push(`<span class="badge">${s === "__self" ? "Mehrfach inseriert" : `Auch auf ${esc(sourceLabel(s))}`}</span>`));
  if (it.status === "inactive") b.push('<span class="badge gone">Nicht mehr online</span>');
  if (["kontaktiert", "besichtigt"].includes(it.user_status)) b.push(`<span class="badge warn">${esc(it.user_status[0].toUpperCase() + it.user_status.slice(1))}</span>`);
  return b.join("");
}

function cardHtml(it) {
  const town = it.municipality || it.city;
  const loc = [it.zip, town, it.city && it.city !== town ? `(${it.city})` : it.district && it.district !== town ? `(${it.district})` : ""].filter(Boolean).join(" ")
    + (it.near_label ? ` · ${it.near_label}` : "");
  const facts = [
    it.living_area ? `<span class="fact"><b>${fmtNum(it.living_area)}</b> m²</span>` : "",
    it.rooms ? `<span class="fact"><b>${fmtNum(it.rooms)}</b> Zi.</span>` : "",
    it.plot_area ? `<span class="fact"><b>${fmtNum(it.plot_area)}</b> m² Grund</span>` : "",
    it.price_per_sqm ? `<span class="fact"><b>${fmtEur(it.price_per_sqm)}</b>/m²</span>` : "",
    marketDelta(it),
  ].join("");
  const fav = it.user_status === "favorit";
  return `
  <article class="card ${it.is_top ? "top" : ""}" data-uid="${esc(it.uid)}" tabindex="0">
    <div class="thumb">
      ${it.image_url ? `<img src="${esc(it.image_url)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ""}
      <div class="placeholder" ${it.image_url ? 'style="z-index:-1"' : ""}>${ICON.home}</div>
      <span class="src-tag">${esc(sourceLabel(it.source))}</span>
    </div>
    <div class="card-body">
      <h3 class="card-title">${esc(it.title || "Ohne Titel")}</h3>
      <div class="card-loc">${ICON.pin}<span>${esc(loc || "Ort unbekannt")} · ${esc(typeLabel(it.property_type))}</span></div>
      <div class="facts">
        <span class="price">${fmtEur(it.price)}${it.price_note ? `<small>${esc(it.price_note)}</small>` : ""}</span>
        ${facts}
      </div>
      ${qcLine(it)}
      <div class="badges">${badgesHtml(it)}</div>
    </div>
    <div class="card-side">
      <div class="score" title="Deal-Score · Datenbasis ${Math.round((it.score_coverage || 0) * 100)} %">
        <span class="score-val ${scoreClass(it.score)}">${it.score == null ? "–" : Math.round(it.score)}</span>
        <span class="score-cap">Datenbasis ${Math.round((it.score_coverage || 0) * 100)} %</span>
      </div>
      <div class="actions">
        <button class="icon-btn ${fav ? "on" : ""}" data-act="fav" aria-label="${fav ? "Von Merkliste entfernen" : "Merken"}" title="${fav ? "Von Merkliste entfernen" : "Merken"}">${ICON.star}</button>
        <button class="icon-btn" data-act="hide" aria-label="Verwerfen" title="Verwerfen">${ICON.x}</button>
        <a class="icon-btn" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer" data-act="open" aria-label="Beim Portal öffnen" title="Beim Portal öffnen">${ICON.ext}</a>
      </div>
    </div>
  </article>`;
}

async function setUserStatus(uid, status, opts = {}) {
  await api(`/api/listings/${encodeURIComponent(uid)}`, { method: "PATCH", body: JSON.stringify({ user_status: status }) });
  const it = state.items.find((x) => x.uid === uid);
  if (it) it.user_status = status;
  if (!opts.silent) {
    toast(status === "favorit" ? "Zur Merkliste hinzugefügt" : status === "verworfen" ? "Angebot verworfen" : "Status gespeichert");
  }
  refreshStats();
}

// ------------------------------------------------------------------- drawer
async function openDrawer(uid) {
  const drawer = $("#drawer");
  drawer.innerHTML = '<div class="drawer-body"><div class="skeleton"></div></div>';
  drawer.classList.add("open");
  drawer.setAttribute("aria-hidden", "false");
  $("#drawer-backdrop").hidden = false;
  try {
    const it = await api(`/api/listings/${encodeURIComponent(uid)}/detail`);
    drawer.innerHTML = drawerHtml(it);
    bindDrawer(it);
  } catch (e) {
    drawer.innerHTML = `<div class="drawer-body"><div class="empty"><h3>Fehler</h3>${esc(e.message)}</div></div>`;
  }
}

function closeDrawer() {
  $("#drawer").classList.remove("open");
  $("#drawer").setAttribute("aria-hidden", "true");
  $("#drawer-backdrop").hidden = true;
}

function sparkline(history) {
  if (!history || history.length < 2) return "";
  const vals = history.map((h) => h.price);
  const min = Math.min(...vals), max = Math.max(...vals), span = max - min || 1;
  const pts = vals.map((v, i) => `${(i / (vals.length - 1)) * 100},${50 - ((v - min) / span) * 44 - 3}`).join(" ");
  return `<svg class="spark" viewBox="0 0 100 50" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>`;
}

function drawerHtml(it) {
  const imgs = (it.extra?.images?.length ? it.extra.images : [it.image_url]).filter(Boolean);
  const loc = [it.street, it.zip, it.city, it.district && it.district !== it.city ? `(${it.district})` : ""].filter(Boolean).join(" ");
  const facts = [
    ["Kaufpreis", fmtEur(it.price) + (it.price_note ? ` ${it.price_note}` : "")],
    ["Wohnfläche", it.living_area ? `${fmtNum(it.living_area)} m²` : "–"],
    ["Zimmer", fmtNum(it.rooms)],
    ["Preis pro m²", it.price_per_sqm ? fmtEur(it.price_per_sqm) : "–"],
    ["Markt €/m²", it.market_price_sqm ? fmtEur(it.market_price_sqm) : "–"],
    ["Grundstück", it.plot_area ? `${fmtNum(it.plot_area)} m²` : "–"],
    ["Objektart", typeLabel(it.property_type)],
    ["Anbieter", it.seller_type ? `${it.seller_type[0].toUpperCase()}${it.seller_type.slice(1)}` : "–"],
    ["Provision", it.commission_free == null ? "unbekannt" : it.commission_free ? "provisionsfrei" : "mit Provision"],
    ["Energieklasse", it.energy_class || "–"],
    ["Miete (lt. Inserat)", it.rent_monthly ? `${fmtEur(it.rent_monthly)} / Monat` : "–"],
    ["Vermietet", it.rented == null ? "unbekannt" : it.rented ? "ja" : "nein"],
    ["Hausgeld", it.hausgeld ? `${fmtEur(it.hausgeld)} / Monat` : "–"],
    ["Baujahr", it.year_built || "–"],
    ["Lage", it.near_label || "–"],
  ];
  const crits = (it.score_breakdown || []).map((c) => {
    const frac = c.points == null ? 0 : c.points / (c.weight || 1);
    return `<div class="crit ${c.points == null ? "na" : ""}">
      <div class="name">${esc(c.label)}<small>${esc(c.detail || "")}</small></div>
      <div class="bar"><i style="width:${Math.round(frac * 100)}%"></i></div>
      <div class="pts">${c.points == null ? "n. v." : `${fmtNum(c.points)} / ${fmtNum(c.weight)}`}</div>
    </div>`;
  }).join("");
  const statuses = state.config?.user_statuses || ["neu", "favorit", "kontaktiert", "besichtigt", "verworfen"];
  const history = it.price_history || [];
  return `
  <div class="drawer-head">
    <span class="src">${esc(sourceLabel(it.source))} · erfasst ${ago(it.first_seen)}</span>
    <div class="actions">
      <a class="btn btn-primary" href="${esc(it.url)}" target="_blank" rel="noopener noreferrer">${ICON.ext}<span>Zum Inserat</span></a>
      <button class="icon-btn" id="drawer-close" aria-label="Schließen">${ICON.x}</button>
    </div>
  </div>
  <div class="drawer-body">
    ${imgs.length ? `<div class="gallery">${imgs.map((src) => `<img src="${esc(src)}" alt="" loading="lazy" referrerpolicy="no-referrer">`).join("")}</div>` : ""}
    <div>
      <h2>${esc(it.title)}</h2>
      <div class="card-loc" style="margin-top:6px">${ICON.pin}<span>${esc(loc || "Ort unbekannt")}</span></div>
      <div class="badges" style="margin-top:10px">${badgesHtml(it)}</div>
    </div>
    <div class="fact-grid">${facts.map(([k, v]) => `<div><div class="k">${esc(k)}</div><div class="v">${esc(v)}</div></div>`).join("")}</div>
    ${qcPanel(it)}
    <div class="panel">
      <h3><span>Deal-Score <span class="score-val ${scoreClass(it.score)}" style="height:28px;font-size:15px;min-width:40px;margin-left:6px">${it.score == null ? "–" : Math.round(it.score)}</span></span>
        <small>Datenbasis ${Math.round((it.score_coverage || 0) * 100)} %</small></h3>
      ${crits || '<p class="desc">Noch nicht bewertet.</p>'}
      ${it.market_source ? `<p class="kpi-hint" style="margin:8px 0 0">Vergleichswert: ${esc(it.market_source)}</p>` : ""}
    </div>
    <div class="panel">
      <h3>Status &amp; Notizen</h3>
      <div class="status-row" id="status-row">
        ${statuses.map((s) => `<button class="seg ${it.user_status === s ? "on" : ""}" data-status="${s}">${s[0].toUpperCase() + s.slice(1)}</button>`).join("")}
      </div>
      <textarea id="notes" placeholder="Notizen, z. B. Rückruf Makler, Besichtigungstermin, offene Fragen …" style="margin-top:10px">${esc(it.notes || "")}</textarea>
    </div>
    ${CLOUD ? "" : `<div class="panel" id="inquiry"><h3>Anfrage an den Anbieter</h3>
      <p class="kpi-hint" style="margin:0 0 10px">Bittet um Jahresabrechnung, Hausgeld, Instandhaltung, Sonderumlagen, Protokolle, Mietvertrag und Besonderheiten.</p>
      <button class="btn" id="inquiry-open">Anfrage ansehen</button></div>`}
    <div class="panel" id="drawer-docs"><h3>Unterlagen</h3></div>
    ${history.length ? `<div class="panel"><h3>Preisverlauf <small>${history.length} Einträge</small></h3>${sparkline(history)}
      <div class="history">${history.slice().reverse().map((h) => `<div><span>${fmtDate(h.seen_at)}</span><b>${fmtEur(h.price)}</b></div>`).join("")}</div></div>` : ""}
    ${(it.also_on || []).length ? `<div class="panel"><h3>Auch inseriert auf</h3>${it.also_on.map((a) => `<div><a href="${esc(a.url)}" target="_blank" rel="noopener noreferrer">${esc(sourceLabel(a.source))}</a> · ${fmtEur(a.price)}</div>`).join("")}</div>` : ""}
    ${it.description ? `<div class="panel"><h3>Beschreibung <small>${it.detail_fetched_at ? "vollständig von der Detailseite" : "Auszug aus der Ergebnisliste"}</small></h3><div class="desc">${esc(it.description)}</div></div>` : ""}
  </div>`;
}

function bindDrawer(it) {
  $("#drawer-close").onclick = closeDrawer;
  drawerDocs(it.uid).catch(problem);
  $$("#status-row .seg").forEach((b) => (b.onclick = async () => {
    await setUserStatus(it.uid, b.dataset.status);
    $$("#status-row .seg").forEach((x) => x.classList.toggle("on", x === b));
    const card = $(`.card[data-uid="${CSS.escape(it.uid)}"]`);
    if (card) {
      if (b.dataset.status === "verworfen" && state.view !== "favoriten") card.remove();
      else card.outerHTML = cardHtml(state.items.find((x) => x.uid === it.uid) || it);
    }
  }));
  if ($("#inquiry-open")) $("#inquiry-open").onclick = () => openInquiry(it);
  let timer;
  $("#notes").oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      await api(`/api/listings/${encodeURIComponent(it.uid)}`, { method: "PATCH", body: JSON.stringify({ notes: e.target.value }) });
      toast("Notiz gespeichert");
    }, 700);
  };
}

// ------------------------------------------------------------------ Anfrage an den Anbieter
async function openInquiry(it) {
  const box = $("#inquiry");
  const path = `/api/listings/${encodeURIComponent(it.uid)}/inquiry`;
  $("#inquiry-open").disabled = true;
  $("#inquiry-open").textContent = "Suche Kontakt im Inserat …";
  let q;
  try { q = await api(path); } catch (e) { toast(e.message); $("#inquiry-open").disabled = false; $("#inquiry-open").textContent = "Anfrage ansehen"; return; }
  if (!box.isConnected) return;
  const info = q.sent ? `Gesendet am ${fmtDate(q.sent.sent_at)} an ${esc(q.sent.email)}.`
    : q.email ? `Geht an <b>${esc(q.email)}</b>.`
    : "Der Anbieter nennt keine E-Mail-Adresse. Text kopieren und im Kontaktformular des Inserats einfügen.";
  box.innerHTML = `<h3>Anfrage an den Anbieter</h3><p class="kpi-hint" style="margin:0 0 10px">${info}</p>
    <p style="margin:0 0 8px"><b>${esc(q.subject)}</b></p>
    <div class="desc" style="margin-bottom:12px">${esc(q.text)}</div>
    <div class="actions" style="flex-wrap:wrap">
      ${q.email && !q.sent ? '<button class="btn btn-primary" id="inquiry-send">An Anbieter senden</button>' : ""}
      <button class="btn" id="inquiry-copy">Text kopieren</button>
      <button class="btn" id="inquiry-test">Test an mich</button>
    </div>`;
  const send = async (btn, ziel, done) => {
    btn.disabled = true;
    try { const r = await api(path, { method: "POST", body: JSON.stringify({ ziel }) }); toast(`Gesendet an ${r.email}`); if (done) done(); }
    catch (e) { toast(e.message); btn.disabled = false; }
  };
  $("#inquiry-copy").onclick = async () => { await navigator.clipboard.writeText(q.text); toast("Text kopiert"); };
  $("#inquiry-test").onclick = (e) => send(e.currentTarget, "test");
  if ($("#inquiry-send")) $("#inquiry-send").onclick = (e) => {
    if (confirm(`Anfrage jetzt an ${q.email} senden?`)) send(e.currentTarget, "anbieter", () => openDrawer(it.uid));
  };
}

// ------------------------------------------------------------------ sources
const STATUS_CLASS = { ok: "ok", blockiert: "err", fehler: "err", "nicht erlaubt": "err", teilweise: "warn", "nicht eingerichtet": "warn", running: "warn", abgebrochen: "idle" };

function renderSources() {
  const st = state.status;
  if (!st) return;
  const cards = st.sources.map((s) => {
    const last = s.last;
    let badge = '<span class="status idle">Noch nicht gelaufen</span>';
    if (s.access === "mail" && (!last || last.status === "nicht eingerichtet")) badge = '<span class="status warn">E-Mail-Kanal · einzurichten</span>';
    else if (last) badge = `<span class="status ${STATUS_CLASS[last.status] || "idle"}">${esc(last.status === "ok" ? "Verbunden" : last.status === "running" ? "Läuft gerade" : last.status[0].toUpperCase() + last.status.slice(1))}</span>`;
    return `<div class="source">
      <div class="source-head"><span class="source-name">${esc(s.label)}</span>${badge}</div>
      <p>${esc(s.description)}</p>
      <div class="meta">Zugang: ${s.access === "mail" ? "E-Mail-Suchauftrag (IMAP)" : "Direkter Abruf der Ergebnislisten"}</div>
      <div class="meta">${last ? `Letzter Abruf ${ago(last.started_at)} · ${last.pages} Seiten · ${last.found} gefunden · ${last.new} neu` : "–"} · ${s.listings} aktiv</div>
      ${last?.error ? `<div class="err">${esc(last.error)}</div>` : ""}
    </div>`;
  });
  const planned = st.planned.map((p) => `<div class="source">
      <div class="source-head"><span class="source-name">${esc(p.label)}</span>
      <span class="status ${p.access === "blocked" ? "err" : "idle"}">${p.access === "blocked" ? "Bot-Sperre" : "Geplant"}</span></div>
      <p>${esc(p.description)}</p></div>`);
  $("#source-grid").innerHTML = cards.concat(planned).join("");
}

async function loadRuns() {
  const data = await api("/api/runs?limit=15");
  const rows = data.items.map((r) => {
    const detail = r.sources.map((s) => `${sourceLabel(s.source)}: ${s.status}${s.found ? ` (${s.found})` : ""}`).join(" · ");
    return `<tr>
      <td>${fmtDate(r.started_at)}</td><td>${esc(r.trigger)}</td>
      <td><span class="status ${STATUS_CLASS[r.status] || "idle"}">${esc(r.status)}</span></td>
      <td class="num">${r.found}</td><td class="num">${r.new}</td><td class="num">${r.updated}</td><td class="num">${r.filtered}</td>
      <td class="wrap">${esc(detail)}${r.message ? `<br><small>${esc(r.message)}</small>` : ""}</td></tr>`;
  }).join("");
  $("#runs-table").innerHTML = `<thead><tr><th>Start</th><th>Auslöser</th><th>Status</th><th class="num">Gefunden</th><th class="num">Neu</th><th class="num">Geändert</th><th class="num">Aussortiert</th><th>Details</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="8">Noch keine Läufe.</td></tr>'}</tbody>`;
}

// -------------------------------------------------------------------- rules
const RULE_TYPES = {
  below_reference: (r) => `Volle Punkte bei ${Math.round(r.full_at * 100)} % unter dem Vergleichswert, 0 Punkte auf Marktniveau.`,
  linear: (r) => {
    const f = (v) => (r.percent_points ? `${v > 0 ? "+" : ""}${fmtNum(v)} %` : r.percent ? `${Math.round(v * 100)} %` : pct(v));
    return `0 Punkte bei ${f(r.zero_at)}, volle Punkte ab ${f(r.full_at)}.`;
  },
  boolean: () => "Volle Punkte, wenn zutreffend.",
  keywords: (r) => `Signalwörter in Titel und Beschreibung, volle Punkte ab ${r.full_at} Signalpunkten.`,
};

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
      <span class="tune-label">${esc(f.label)}</span>
      <span class="tune-input"><input type="number" inputmode="decimal" name="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"
        value="${fmtField(f, b.werte[f.key])}"><em>${esc(f.unit)}</em></span>
      <span class="tune-help">${esc(f.help)}</span>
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
      ${p.fest ? "" : `<button type="button" class="preset-del" data-name="${esc(p.name)}" aria-label="Filter löschen" title="Filter löschen">×</button>`}
    </span>`).join("");
  $("#tuner-state").textContent = b.aktiv ? `Aktiv: ${b.aktiv}` : "Eigene Werte (nicht gespeichert)";
  $("#tuner-state").classList.toggle("on", !!b.aktiv);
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
  $("#tuner-preview").innerHTML = `<b>Beispiel:</b> Wohnung für ${fmtEur(price)} mit ${area} m² →
    ${fmtEur(neg)} nach Verhandlung → Zins ${fmtEur(zins)} + Tilgung ${fmtEur(tilg)} = Bankrate ${fmtEur(rate)} + Rücklage ${fmtEur(res)} =
    <b>${fmtEur(rate + res)} pro Monat</b>. Mit Mietausfallwagnis müssen ${fmtEur(need)} Kaltmiete rein (≈ ${fmtNum(need / area)} € je m²).`;
}

let tunerTimer;
function bindTuner() {
  if (CLOUD) {            // online nur ansehen
    $("#tuner").classList.add("readonly");
    $("#tuner .tuner-head p").textContent = "Mit diesen Werten wird gerade gerechnet. Ändern lassen sie sich am Mac.";
    return;
  }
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
  renderKpis();
  state.bewertung = r;
  const s = r.stats;
  toast(`${msg}: Rechnung geht bei ${s.top} auf, ${s.near} knapp dran`);
  await renderTuner();
}

async function renderRules(skipTuner = false) {
  if (!skipTuner) renderTuner();
  const cfg = await api("/api/config");
  state.config = cfg;
  $("#market-table").innerHTML = `<thead><tr><th>Ort</th><th>Objektgruppe</th><th class="num">Ø €/m²</th><th class="num">Spanne</th><th class="num">Trend 1 J.</th><th>Quelle</th></tr></thead><tbody>${
    cfg.market.map((m) => `<tr><td>${esc(m.city)}</td><td>${esc(m.property_group === "wohnung" ? "Wohnungen" : "Häuser")}</td><td class="num">${fmtEur(m.price_sqm)}</td>
      <td class="num">${fmtEur(m.price_low)} – ${fmtEur(m.price_high)}</td><td class="num">${m.trend_1y == null ? "–" : `${m.trend_1y > 0 ? "+" : ""}${fmtNum(m.trend_1y)} %`}</td><td>${esc(m.source)}</td></tr>`).join("")
    || '<tr><td colspan="6">Noch keine Marktdaten – kommen mit dem ersten Immowelt-Abruf.</td></tr>'}</tbody>`;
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
    return `<div class="profile"><div class="rule-head"><b>${esc(p.name || p.id)}</b><span>${p.active === false ? "pausiert" : "aktiv"}</span></div>
      <p class="kpi-hint" style="margin:4px 0 0">${esc(fl)}${(f.exclude_keywords || []).length ? ` · ohne: ${esc(f.exclude_keywords.join(", "))}` : ""}</p><ul>${urls}</ul></div>`;
  }).join("") + '<p class="kpi-hint">Suchprofile werden in <code>config/searches.yaml</code> gepflegt.</p>';
}

// ------------------------------------------------------------------- status
function renderStatus() {
  const st = state.status;
  if (!st) return;
  const pill = $("#run-pill");
  const btn = $("#btn-run");
  btn.disabled = !CLOUD && st.running;
  if (!CLOUD) btn.querySelector("span").textContent = st.running ? "Suche läuft …" : "Jetzt suchen";
  const lr = st.last_run;
  let dot = "", text = "Noch kein Suchlauf";
  if (st.running) { dot = "busy"; text = "Portale werden abgefragt"; }
  else if (lr) {
    dot = lr.status === "ok" ? "" : lr.status === "teilweise" ? "warn" : "err";
    text = `Letzter Lauf ${ago(lr.finished_at || lr.started_at)}`;
  }
  if (CLOUD) {
    const mac = macState();
    pill.innerHTML = `<span class="dot ${mac.on ? "" : "warn"}"></span><span>${mac.on ? "Mac ist an, alles aktuell" : `Mac ist aus, Stand ${ago(mac.last)}`}</span>`;
  } else pill.innerHTML = `<span class="dot ${dot}"></span><span>${esc(text)}${st.next_run && !st.running ? ` · nächster ${ago(st.next_run)}` : ""}</span>`;
  const blocked = st.sources.filter((s) => s.last && ["blockiert", "fehler"].includes(s.last.status)).length;
  $("#sidebar-status").innerHTML = `
    <div class="row"><span>Portale aktiv</span><b>${st.sources.filter((s) => s.last?.status === "ok").length} / ${st.sources.length}</b></div>
    <div class="row"><span>Probleme</span><b>${blocked}</b></div>
    <div class="row"><span>Nächster Lauf</span><b>${st.next_run ? fmtDate(st.next_run).split(", ")[1] || fmtDate(st.next_run) : "–"}</b></div>
    ${CLOUD ? `<div class="row"><span>Angemeldet: ${esc(person())}</span><button class="link" id="logout">Abmelden</button></div>` : ""}`;
  if (CLOUD) $("#logout").onclick = logout;
}

async function refreshStatus() {
  try {
    state.status = await api("/api/status");
    renderStatus();
    if (state.view === "quellen") renderSources();
    if (state.wasRunning && !state.status.running) {
      toast("Suchlauf abgeschlossen");
      refreshStats();
      if (VIEWS[state.view].section === "angebote") loadListings(true);
      if (state.view === "quellen") loadRuns();
    }
    state.wasRunning = state.status.running;
  } catch (_) { /* Server kurz weg – nächster Versuch */ }
}

async function refreshStats() {
  state.stats = await api("/api/stats");
  renderKpis();
}

// --------------------------------------------------------------------- init
function bindToolbar() {
  const f = state.filters;
  let t;
  $("#f-q").addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { f.q = e.target.value.trim(); loadListings(true); }, 250); });
  const bindSel = (id, key) => $(id).addEventListener("change", (e) => { f[key] = e.target.value; loadListings(true); });
  bindSel("#f-type", "property_type");
  bindSel("#f-source", "source");
  bindSel("#f-sort", "sort");
  const bindNum = (id, key) => $(id).addEventListener("input", (e) => { clearTimeout(t); t = setTimeout(() => { f[key] = e.target.value; loadListings(true); }, 400); });
  bindNum("#f-pmax", "price_max");
  bindNum("#f-amin", "area_min");
  const bindChip = (id, key) => $(id).addEventListener("click", (e) => { f[key] = !f[key]; e.currentTarget.setAttribute("aria-pressed", f[key]); loadListings(true); });
  bindChip("#f-top", "only_top");
  bindChip("#f-new", "only_new");
  $("#btn-more").addEventListener("click", () => { state.offset += state.pageSize; loadListings(false); });
}

function bindList() {
  $("#list").addEventListener("click", async (e) => {
    const card = e.target.closest(".card");
    if (!card) return;
    const uid = card.dataset.uid;
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "open") return;
    e.preventDefault();
    if (act === "fav") {
      const it = state.items.find((x) => x.uid === uid);
      const next = it?.user_status === "favorit" ? "neu" : "favorit";
      await setUserStatus(uid, next);
      if (state.view === "favoriten" && next !== "favorit") card.remove();
      else card.outerHTML = cardHtml(state.items.find((x) => x.uid === uid));
    } else if (act === "hide") {
      await setUserStatus(uid, "verworfen");
      card.remove();
    } else {
      openDrawer(uid);
    }
  });
  $("#list").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.classList.contains("card")) openDrawer(e.target.dataset.uid);
  });
}

async function init() {
  state.config = await api("/api/config");
  $("#f-type").insertAdjacentHTML("beforeend", Object.entries(state.config.property_types).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(""));
  $("#f-source").insertAdjacentHTML("beforeend", Object.entries(state.config.sources).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join(""));
  bindToolbar();
  bindList();
  bindTuner();
  initPost({ openDrawer, closeDrawer, refreshStats, setView });
  if (CLOUD) $('.nav-item[data-view="online"]').remove();
  else { online = await import("./online.js"); online.initOnline(); }
  $$(".nav-item").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  $("#drawer-backdrop").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !closeViewer()) closeDrawer(); });
  if (CLOUD) {
    // Gesucht wird am Mac, jeden Morgen; der Knopf holt nur den neuesten Stand
    $("#btn-run span").textContent = "Neu laden";
    $("#btn-run").addEventListener("click", async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try { await refresh(); await showLatest(); toast("Neuester Stand geladen"); } catch (err) { problem(err); }
      btn.disabled = false;
    });
  } else $("#btn-run").addEventListener("click", async () => {
    const r = await api("/api/runs", { method: "POST" });
    toast(r.started ? "Suchlauf gestartet – das dauert ein paar Minuten" : r.message);
    state.wasRunning = true;
    refreshStatus();
  });
  await Promise.all([refreshStatus(), refreshStats()]);
  const initial = location.hash.slice(1);
  setView(VIEWS[initial] && !(CLOUD && initial === "online") ? initial : "angebote");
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
  if (state.view === "anfragen" && !isWriting()) await loadInquiries();
  if (state.view === "unterlagen") await loadDocuments();
}

// Am Mac: neue Antworten und Änderungen aus dem Online-Dashboard erscheinen von selbst
async function watchLocal() {
  if (document.hidden || !["anfragen", "unterlagen"].includes(state.view)) return;
  try { await refreshStats(); if (state.view === "unterlagen") await loadDocuments(); else if (!isWriting()) await loadInquiries(); } catch (_) { /* nächster Versuch folgt */ }
}

// Fehlgeschlagene Klicks melden; Bilder, die es beim Portal nicht mehr gibt, einfach weglassen
window.addEventListener("unhandledrejection", (e) => problem(e.reason));
document.addEventListener("error", (e) => { if (e.target.tagName === "IMG" && e.target.closest(".thumb, .gallery")) e.target.remove(); }, true);

init().catch((e) => {
  if (e instanceof NeedLogin) showLogin(e.message);
  else $("#list").innerHTML = `<div class="empty"><h3>Konnte nicht laden</h3>${esc(e.message)}</div>`;
});
