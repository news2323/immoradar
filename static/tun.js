// Was Claude im eigenen Konto vorschlägt, kommt als Link zurück (#tu/…, siehe uebergabe.js). Zeigen geht sofort, ändern erst nach einem Ja.
// Dazu „Angebot hinzufügen“, das sich auf demselben Weg ausfüllen lässt. Einen Link zum Senden gibt es nicht.
import { $, esc, fmtEur, placeOf, toast, numberOf } from "./util.js?v=c463cf6e69";
import { api, macState } from "./cloud.js?v=c463cf6e69";
import { letterFor } from "./post.js?v=c463cf6e69";

let app = {};                       // Funktionen aus app.js
const yesNo = (x) => ({ ja: true, nein: false }[String(x || "").trim().toLowerCase()] ?? null);
const later = (text) => `${text} ${macState().on ? "Das dauert ein paar Minuten." : "Das passiert, sobald der Mac wieder an ist."}`;

/** Ein kleines Fenster. run bekommt das Formular; geht etwas schief, steht es im Fenster. */
function dialog({ title, body, yes, run, wide = false }) {
  $("dialog")?.remove();
  const el = Object.assign(document.createElement("dialog"), { className: wide ? "dialog wide" : "dialog" });
  el.innerHTML = `<form novalidate autocomplete="off"><h2>${esc(title)}</h2>${body}<p class="dialog-err" role="alert" hidden></p>
    <div class="actions"><button type="button" class="btn" data-no>Abbrechen</button><button class="btn btn-primary">${esc(yes)}</button></div></form>`;
  document.body.append(el);
  const err = $(".dialog-err", el), button = $(".btn-primary", el);
  el.addEventListener("close", () => el.remove());
  el.addEventListener("click", (e) => { if (e.target === el || e.target.closest("[data-no]")) el.close(); });
  $("form", el).addEventListener("submit", async (e) => {
    e.preventDefault();
    button.disabled = true;
    err.hidden = true;
    try { await run(e.target); el.close(); } catch (x) { err.textContent = x.message; err.hidden = false; button.disabled = false; }
  });
  el.showModal();
}

// ------------------------------------------------------------------ Angebot hinzufügen
const FIELDS = [["url", "Link zum Inserat", "full", "link"], ["title", "Titel", "full", "titel"], ["price", "Kaufpreis in €", "third", "preis"], ["living_area", "Wohnfläche in m²", "third", "flaeche"], ["rooms", "Zimmer", "third", "zimmer"],
  ["zip", "PLZ", "third", "plz"], ["city", "Ort", "most", "ort"], ["rent_monthly", "Kaltmiete in €", "third", "kaltmiete"], ["hausgeld", "Hausgeld in €", "third", "hausgeld"], ["year_built", "Baujahr", "third", "baujahr"], ["units", "Wohnungen im Haus", "third", "wohnungen"]];
const KINDS = { wohnung: "Wohnung", mehrfamilienhaus: "Mehrfamilienhaus", haus: "Haus" };
const TEXTS = ["url", "title", "zip", "city"];

/** first: Werte aus einem Link, sonst ist alles leer. */
export function addOffer(first = new URLSearchParams()) {
  const let_ = yesNo(first.get("vermietet"));
  const field = ([key, label, cls, name]) => `<label class="${cls}"><span>${label}</span><input name="${key}" value="${esc(first.get(name) || "")}" ${TEXTS.includes(key) ? "" : 'inputmode="decimal"'} maxlength="${key === "url" ? 500 : key === "zip" ? 5 : 200}"></label>`;
  dialog({
    title: "Angebot hinzufügen", wide: true, yes: "Hinzufügen",
    body: `<p>Bei einem Link von Kleinanzeigen liest der Mac den Rest selbst. Sonst braucht es Kaufpreis, Wohnfläche und Ort.</p>
      <div class="fields">${FIELDS.map(field).join("")}
        <label class="third"><span>Objektart</span><select name="kind"><option value="">aus dem Titel</option>${Object.entries(KINDS).map(([k, label]) => `<option value="${k}" ${first.get("art") === k ? "selected" : ""}>${label}</option>`).join("")}</select></label>
        <label class="third"><span>Vermietet</span><select name="rented"><option value="">weiß nicht</option><option value="ja" ${let_ === true ? "selected" : ""}>ja</option><option value="nein" ${let_ === false ? "selected" : ""}>nein</option></select></label></div>
      <label class="switch-row"><input type="checkbox" name="gemerkt" ${yesNo(first.get("merken")) === false ? "" : "checked"}><span>Gleich auf die Merkliste</span></label>`,
    run: async (form) => {
      const angaben = {};
      for (const [key, label] of FIELDS) {
        const text = form[key].value.trim(), x = TEXTS.includes(key) ? text : numberOf(text);
        if (text && x == null) { form[key].focus(); throw new Error(`${label}: Bitte eine Zahl eintragen`); }
        if (text) angaben[key] = x;
      }
      if (form.rented.value) angaben.rented = form.rented.value === "ja";
      if (form.kind.value) angaben.property_type = form.kind.value;
      const readable = /^https:\/\/(www\.|m\.)?kleinanzeigen\.de\/s-anzeige\//.test(angaben.url || "");
      if (!readable && !(angaben.price && angaben.living_area && (angaben.city || angaben.zip))) throw new Error("Es fehlt noch etwas: Kaufpreis, Wohnfläche und Ort oder PLZ müssen dabei sein");
      const r = await api("/api/listings", { method: "POST", body: JSON.stringify({ angaben, gemerkt: form.gemerkt.checked }) });
      if (r.ausstehend) toast(later("Wird eingetragen."), 5000); else { toast(r.gab_es_schon ? "Das Angebot gibt es schon" : "Eingetragen und durchgerechnet"); app.added(r.uid); }
    },
  });
}

// ------------------------------------------------------------------ Änderungen an einem Angebot
const HINT = '<p class="hint">Der Vorschlag kommt aus einem Link, zum Beispiel aus deinem Gespräch mit Claude.</p>';
/** Je Zeile: was, neuer Wert, bisheriger Wert */
const linesHtml = (rows) => rows.map(([label, now, before]) => `<div class="line"><span>${esc(label)}</span><b>${esc(now)}${before && before !== now ? `<small>bisher ${esc(before)}</small>` : ""}</b></div>`).join("");
const exact = (x) => `${x.toLocaleString("de-DE", Number.isInteger(x) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
const OWN = { kaltmiete: ["rent_monthly", "Kaltmiete", exact], hausgeld: ["hausgeld", "Hausgeld", exact], baujahr: ["year_built", "Baujahr", String],
  flaeche: ["living_area", "Wohnfläche", (x) => `${x.toLocaleString("de-DE")} m²`], wohnungen: ["units", "Wohnungen", String] };
const STATES = { neu: "Neu", kontaktiert: "Kontaktiert", besichtigt: "Besichtigt", verworfen: "Verworfen" };

/** Je Link: was gefragt wird und was nach dem Ja geschieht. */
const CHANGES = {
  merken(p, it) {
    const on = yesNo(p.get("an")) !== false;
    if (on === !!it.gemerkt) throw new Error(on ? "Steht schon auf der Merkliste" : "Steht nicht auf der Merkliste");
    return { title: on ? "Auf die Merkliste setzen?" : "Von der Merkliste nehmen?", run: () => app.mark(it, { gemerkt: on }) };
  },
  stand(p, it) {
    const to = p.get("stand");
    if (!Object.hasOwn(STATES, to || "")) throw new Error("Diesen Stand gibt es nicht");
    if (to === it.user_status) throw new Error(`Der Stand ist schon „${STATES[to]}“`);
    return { title: `Stand auf „${STATES[to]}“ ändern?`, more: to === "verworfen" ? `<p>Das Angebot verschwindet dann aus der Liste${it.gemerkt ? " und von der Merkliste" : ""}.</p>` : "", run: () => app.mark(it, { user_status: to }) };
  },
  notiz(p, it) {
    const text = (p.get("text") || "").trim().slice(0, 5000);
    if (!text) throw new Error("In dem Link steht keine Notiz");
    return { title: "Notiz hinzufügen?", more: `<p class="quote">${esc(text)}</p>`, run: () => app.note(it, [it.notes?.trimEnd(), text].filter(Boolean).join("\n")) };
  },
  async entwurf(p, it) {
    if (it.auction_at) throw new Error("Bei einer Zwangsversteigerung gibt es keinen Anbieter, dem man schreiben kann");
    const words = (p.get("text") || "").trim().slice(0, 19000);
    if (!words) throw new Error("In dem Link steht kein Text");
    const { title, text, replaces, lost, run } = await letterFor(it, words);
    return { title, run, more: `<p class="quote">${esc(text)}</p><p>${[replaces && `Er ersetzt den Entwurf von ${esc(replaces)}.`, lost && "Was du dort getippt und nicht gespeichert hast, geht verloren.", "Gesendet wird damit noch nichts."].filter(Boolean).join(" ")}</p>` };
  },
  werte(p, it) {
    const own = {}, rows = [];
    for (const [name, [key, label, show]] of Object.entries(OWN)) {
      if (!p.get(name)) continue;
      own[key] = numberOf(p.get(name));
      if (own[key] == null) throw new Error(`${label}: „${p.get(name)}“ ist keine Zahl`);
      if (key === "living_area" && it.living_area && it.own_values?.living_area == null) throw new Error("Die Wohnfläche steht im Inserat und lässt sich nicht ändern");
      rows.push([label, show(own[key]), it[key] == null ? "" : show(it[key])]);
    }
    const rented = yesNo(p.get("vermietet"));
    if (rented != null) { own.rented = rented; rows.push(["Vermietet", rented ? "ja" : "nein", it.rented == null ? "" : it.rented ? "ja" : "nein"]); }
    if (!rows.length) throw new Error("In dem Link stehen keine Werte");
    return { title: "Diese Werte eintragen?", more: `${linesHtml(rows)}<p>Sie gelten dann statt der Angabe im Inserat, und die Rechnung ändert sich.</p>`, run: () => app.saveOwn(it, own) };
  },
};

// ------------------------------------------------------------------ Einstellungen, sie gelten für alle
const CALC = { verhandlung: "verhandlung", zins: "zins", tilgung: "tilgung", ruecklage: "ruecklage_eur_qm_monat", mietausfall: "mietausfall",
  mietspiegel: "mietspiegel_anpassung", baujahr: "baujahr_unbekannt", knapp: "knapp_dran_ab", mindestpreis: "min_preis_qm_plausibel" };
const SEARCH = { preis_ab: ["Kaufpreis von", "€"], preis_bis: ["Kaufpreis bis", "€"], preis_bis_mfh: ["Mehrfamilienhäuser bis", "€"], flaeche_ab: ["Wohnfläche von", "m²"], flaeche_bis: ["Wohnfläche bis", "m²"], umkreis: ["Umkreis", "km"] };
const list = (text) => (text || "").split(",").map((x) => x.trim()).filter(Boolean);
const signedNumber = (text) => { const x = numberOf(text.trim().replace(/^[-−]/, "")); return x != null && /^\s*[-−]/.test(text) ? -x : x; };

const SETTINGS = {
  async bewertung(p) {
    const b = await api("/api/bewertung"), werte = {}, rows = [];
    for (const [name, key] of Object.entries(CALC)) {
      if (!p.get(name)) continue;
      const f = b.felder.find((x) => x.key === key), x = signedNumber(p.get(name)), show = (v) => `${v.toLocaleString("de-DE", { maximumFractionDigits: 2, useGrouping: key !== "baujahr_unbekannt" })} ${f.unit}`.trim(), now = Math.round(b.werte[key] * f.scale * 100) / 100;
      if (x == null || x < f.min || x > f.max) throw new Error(`${f.label}: Bitte einen Wert zwischen ${f.min} und ${f.max}`);
      if (x === now) continue;
      werte[key] = x / f.scale;
      rows.push([f.label, show(x), show(now)]);
    }
    return { title: "Bewertung für euch beide ändern?", rows, werte, note: "Danach werden alle Angebote neu gerechnet." };
  },
  async suche(p) {
    const s = await api("/api/suche"), werte = {}, rows = [], was = s.werte;
    for (const [name, [label, unit]] of Object.entries(SEARCH)) {
      if (!p.get(name)) continue;
      const x = numberOf(p.get(name)), show = (v) => (v == null ? (name === "preis_bis_mfh" ? "wie andere Angebote" : "egal") : `${v.toLocaleString("de-DE")} ${unit}`), next = name === "umkreis" ? x : x || null;
      if (x == null || (name === "umkreis" && (x < s.umkreis[0] || x > s.umkreis[1]))) throw new Error(name === "umkreis" ? `Der Umkreis muss zwischen ${s.umkreis[0]} und ${s.umkreis[1]} km liegen` : `${label}: „${p.get(name)}“ ist keine Zahl`);
      if (next === was[name]) continue;
      werte[name] = next;
      rows.push([label, show(next), show(was[name])]);
    }
    const kinds = list(p.get("arten")).filter((k) => Object.hasOwn(s.arten, k)), between = yesNo(p.get("dazwischen")), shown = (keys) => keys.map((k) => s.arten[k]).join(", ");
    if (kinds.length && kinds.join() !== was.arten.join()) { werte.arten = kinds; rows.push(["Gesucht werden", shown(kinds), shown(was.arten)]); }
    if (between != null && between !== was.dazwischen) { werte.dazwischen = between; rows.push(["Auch alles dazwischen", between ? "ja" : "nein", was.dazwischen ? "ja" : "nein"]); }
    for (const [key, name, label] of [["orte", "ort", "Ort"], ["ohne", "ohne", "Ausschlusswort"]]) {
      const have = was[key].map((x) => x.name ?? x), known = (text) => have.find((x) => x.toLowerCase() === text.toLowerCase());
      const more = list(p.get(`${name}_dazu`)).filter((x) => !known(x)), less = list(p.get(`${name}_weg`)).map(known).filter(Boolean);
      if (!more.length && !less.length) continue;
      werte[key] = [...have.filter((x) => !less.includes(x)), ...more];
      rows.push(...more.map((x) => [`${label} dazu`, x]), ...less.map((x) => [`${label} weg`, x]));
    }
    return { title: "Suche für euch beide ändern?", rows, werte, note: "Was nicht mehr passt, verschwindet aus der Liste, Gemerktes bleibt. Neue Angebote kommen mit der nächsten Suche." };
  },
};

async function askSetting(what, p) {
  const { title, rows, werte, note } = await SETTINGS[what](p);
  if (!rows.length) throw new Error("Das ist schon so eingestellt");
  dialog({ title, yes: "Ja", body: `${linesHtml(rows)}<p>${note}</p>${HINT}`, run: async () => { await app.saveSetting(what, werte); } });
}

// ------------------------------------------------------------------ Links
const PAGES = { unterlagen: "showObject", anfragen: "showInquiry" };
const some = (values) => Object.fromEntries(Object.entries(values).filter(([, x]) => x != null && x !== ""));

const SHOWS = {
  async zeigen(p) {
    const it = await offer(p);
    app[PAGES[p.get("seite")] || "openDrawer"](it.uid);
  },
  suchen(p) {
    const rented = yesNo(p.get("vermietet"));
    app.showFiltered(some({ q: p.get("text"), price_max: numberOf(p.get("preis_bis")), area_min: numberOf(p.get("flaeche_ab")), property_type: ["wohnung", "haus", "mehrfamilienhaus"].find((x) => x === p.get("art")), ...(yesNo(p.get("versteigerung")) ? { group: "auction", sort: "termin" } : {}), rented: rented == null ? null : String(rented) }));
  },
  rechner(p) {
    const years = numberOf(p.get("jahre"));
    app.fillCalculator(some({ price: numberOf(p.get("preis")), equity: numberOf(p.get("eigenkapital")), years: [5, 10, 15, 20, 25, 30].includes(years) ? years : null, rate: numberOf(p.get("zins")), repay: numberOf(p.get("tilgung")) }));
  },
  neu: addOffer,
};

const offer = (p) => api(`/api/listings/${encodeURIComponent(p.get("angebot") || "?")}/detail`);

/** „#tu/merken?angebot=…“ */
export async function openLink(hash) {
  const [, what, query] = /^#tu\/(\w+)\??(.*)$/.exec(hash) || [], p = new URLSearchParams(query);
  try {
    if (Object.hasOwn(SHOWS, what || "")) { await SHOWS[what](p); return; }
    if (Object.hasOwn(SETTINGS, what || "")) { await askSetting(what, p); return; }
    if (!Object.hasOwn(CHANGES, what || "")) throw new Error("Diesen Link kennt ImmoRadar nicht");
    const it = await offer(p), { title, more = "", run } = await CHANGES[what](p, it);
    dialog({ title, yes: "Ja", body: `<p><b>${esc(placeOf(it))}, ${fmtEur(it.price)}</b><br>${esc(it.title)}</p>${more}${HINT}`, run });
  } catch (e) { toast(e.message, 5000); }
}

export function initLinks(functions) {
  app = functions;
}
