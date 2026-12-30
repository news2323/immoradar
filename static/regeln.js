// Einstellungen „Bewertung“ und „Suche“: womit gerechnet und wonach gesucht wird. Beides gilt für alle, die ImmoRadar benutzen.
// Neue Werte der Rechnung gelten am Mac sofort. Online rechnet der Mac, deshalb gibt es dort „Übernehmen“.
import { $, $$, esc, fmtEur, fmtNum, count, fmtWhen, fmtNext, icon, lineHtml, setHtml, toast, numberOf, names } from "./util.js?v=98885a948b";
import { CLOUD, api, macState } from "./cloud.js?v=98885a948b";
import { showErrors } from "./post.js?v=98885a948b";

let app = {};                           // Funktionen aus app.js
let calc = null, search = null;         // was gilt, zuletzt geladen
let draft = null;                       // Suche: was gerade im Formular steht

const call = (path, method, body) => api(path, { method, body: body && JSON.stringify(body) });
const changedBy = (x) => (x ? `Zuletzt geändert von ${x.person}, ${fmtWhen(x.am)}` : "");
/** Online: Die Änderung ist gespeichert, aber der Mac muss sie noch einrechnen. */
const waiting = () => (macState().on ? "Der Mac rechnet das gerade ein" : "Gilt, sobald der Mac wieder an ist");
function saved() {
  toast(macState().on ? "Gespeichert. Der Mac rechnet neu, das dauert etwa eine Minute." : "Gespeichert. Es gilt, sobald der Mac wieder an ist.", 5000);
  app.follow();
}

// ------------------------------------------------------------------ Bewertung
const fmtField = (f, v) => { const x = Math.round(v * f.scale * 100) / 100; return Number.isInteger(x) && !Number.isInteger(f.step) ? x.toFixed(1) : String(x); };
const inputOf = (f) => $(`#tuner-grid input[name="${f.key}"]`);

/** Was im Formular anders ist als das, was gilt. null: Ein Feld ist leer oder außerhalb der Grenzen. */
function calcChanges() {
  const out = {};
  for (const f of calc.felder) {
    const raw = inputOf(f).value.replace(",", "."), v = Number(raw);
    if (raw === fmtField(f, calc.werte[f.key])) continue;
    if (raw === "" || Number.isNaN(v) || v < f.min - 1e-9 || v > f.max + 1e-9) return null;
    out[f.key] = v / f.scale;
  }
  return out;
}
const calcDirty = () => !!calc && !!$("#tuner-grid input") && Object.keys(calcChanges() || { x: 1 }).length > 0;

/** keep: Was jemand gerade eintippt, bleibt stehen. */
function renderCalc(keep = () => false) {
  setHtml($("#tuner-grid"), calc.felder.map((f) => `<label class="tune" data-key="${f.key}">
      <span class="tune-text"><span class="tune-label">${esc(f.label)}</span><span class="tune-help">${esc(f.help)}</span></span>
      <span class="tune-input"><input type="number" inputmode="decimal" name="${f.key}" min="${f.min}" max="${f.max}" step="${f.step}"><em>${esc(f.unit)}</em></span>
    </label>`).join(""));
  for (const f of calc.felder) {
    const input = inputOf(f), row = input.closest(".tune");
    row.classList.toggle("changed", Math.abs(calc.werte[f.key] - calc.reel[f.key]) > 1e-9);
    if (keep(input, f)) continue;
    input.value = fmtField(f, calc.werte[f.key]);
    row.classList.remove("invalid");
  }
  $("#preset-list").innerHTML = calc.filter.map((p) => `<span class="preset ${calc.aktiv === p.name ? "on" : ""}">
      <button type="button" class="preset-apply" data-name="${esc(p.name)}" aria-pressed="${calc.aktiv === p.name}">${esc(p.name)}</button>
      ${p.fest ? "" : `<button type="button" class="preset-del" data-name="${esc(p.name)}" aria-label="Filter löschen" title="Filter löschen">${icon("close")}</button>`}</span>`).join("");
  renderExample();
  renderCalcState();
}

function renderCalcState(text) {
  const dirty = calcDirty();
  $("#tuner-state").textContent = text || (CLOUD && dirty ? "Noch nicht übernommen" : calc.pending ? waiting() : [!calc.aktiv && "Eigene Werte", changedBy(calc.geaendert)].filter(Boolean).join(". "));
  if (CLOUD) for (const b of $$("#tuner-actions button")) b.disabled = !dirty;
}

function renderExample() {
  const w = { ...calc.werte, ...calcChanges() }, price = 300000, area = 70;
  const neg = price * (1 - w.verhandlung), zins = neg * w.zins / 12, tilg = neg * w.tilgung / 12, rate = zins + tilg, res = area * w.ruecklage_eur_qm_monat, need = (rate + res) / (1 - w.mietausfall);
  $("#tuner-preview").innerHTML = `<b>Beispiel: Wohnung für ${fmtEur(price)} mit ${area}\u00a0m²</b>
    ${lineHtml("Preis nach Verhandlung", fmtEur(neg))}${lineHtml("Zins", `${fmtEur(zins)} / Mon.`)}${lineHtml("Tilgung", `${fmtEur(tilg)} / Mon.`)}${lineHtml("Rücklage", `${fmtEur(res)} / Mon.`)}
    ${lineHtml("Kosten im Monat", fmtEur(rate + res), true)}${lineHtml(`Nötige Kaltmiete<small>mit Mietausfallwagnis, ${fmtNum(need / area)} €/m²</small>`, fmtEur(need), true)}`;
}

/** Schickt nur, was sich geändert hat: So überschreibt niemand, was der andere gerade eingestellt hat. */
async function saveCalc(werte, message) {
  const sent = Object.fromEntries(calc.felder.map((f) => [f.key, inputOf(f).value]));
  try {
    const r = await call("/api/bewertung", "PUT", { werte });
    calc = r;
    renderCalc((input, f) => input === document.activeElement || input.value !== sent[f.key]);
    if (r.pending) saved();
    else { app.setStats(r.stats); toast(`${message}: Rechnung geht bei ${r.stats.top} auf, ${r.stats.near} knapp dran`); }
  } catch (err) { toast(err.message, 5000); renderCalcState(); }
}

function bindCalc() {
  let timer;
  $("#tuner-grid").addEventListener("input", (e) => {
    const vals = calcChanges();
    e.target.closest(".tune")?.classList.toggle("invalid", !vals && !!e.target.value);
    renderExample();
    clearTimeout(timer);
    renderCalcState();
    if (CLOUD || !vals || !Object.keys(vals).length) return;
    renderCalcState("Wird neu bewertet …");
    timer = setTimeout(() => saveCalc(vals, "Neu bewertet"), 700);
  });
  $("#tuner-grid").addEventListener("focusout", () => { if (!CLOUD && !calcDirty()) renderCalc(); });
  $("#tuner").addEventListener("submit", (e) => {          // online: „Übernehmen“, auch mit der Eingabetaste
    e.preventDefault();
    if (!CLOUD || !calcDirty()) return;
    const vals = calcChanges();
    if (vals) { document.activeElement?.blur(); saveCalc(vals); return; }
    const bad = calc.felder.find((f) => { const v = Number(inputOf(f).value.replace(",", ".")); return inputOf(f).value === "" || !(v >= f.min && v <= f.max); });
    toast(`${bad?.label || "Ein Wert"}: Bitte einen Wert zwischen ${bad?.min} und ${bad?.max} eintragen`, 5000);
    if (bad) inputOf(bad).focus();
  });
  $("#tuner-undo").addEventListener("click", () => renderCalc());
  $("#preset-list").addEventListener("click", async (e) => {
    const del = e.target.closest(".preset-del")?.dataset.name, use = e.target.closest(".preset-apply")?.dataset.name;
    if (del) {
      if (!confirm(`Filter „${del}“ löschen? Er verschwindet für euch beide.`)) return;
      calc = await call(`/api/bewertung/filter/${encodeURIComponent(del)}`, "DELETE");
      renderCalc();
      toast("Filter gelöscht");
    } else if (use) saveCalc(calc.filter.find((x) => x.name === use).werte, `Filter „${use}“ aktiv`);
  });
  $("#preset-save").addEventListener("click", async () => {
    const name = $("#preset-name").value.trim(), vals = calcChanges();
    if (!name) { $("#preset-name").focus(); toast("Bitte einen Namen eingeben"); return; }
    if (!vals) { toast("Bitte erst die rot umrandeten Werte berichtigen"); return; }
    try {
      const r = await call("/api/bewertung/filter", "POST", { name, werte: { ...calc.werte, ...vals } });
      $("#preset-name").value = "";
      toast(`Filter „${name}“ gespeichert`);
      if (calcDirty()) { calc.filter = r.filter; return; }          // was noch nicht übernommen ist, bleibt stehen
      calc = r;
      renderCalc();
    } catch (err) { toast(err.message, 5000); }
  });
  $("#preset-name").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $("#preset-save").click(); } });
}

/** „Grundlagen“: die Mietspiegel und was Wohnungen im Schnitt kosten. */
function renderBasics(cfg) {
  const num2 = (v) => v.toFixed(2).replace(".", ","), rents = cfg.rents || [];
  $("#rent-count").textContent = count(rents.length, "Stadt", "Städte");
  $("#market-count").textContent = count(new Set(cfg.market.map((m) => m.city)).size, "Ort", "Orte");
  setHtml($("#market-table"), `<thead><tr><th>Ort</th><th>Objektgruppe</th><th class="num">Ø €/m²</th><th class="num">Spanne</th><th class="num">Trend 1 J.</th><th>Quelle</th></tr></thead><tbody>${
    cfg.market.map((m) => `<tr><td>${esc(m.city)}</td><td>${esc(m.property_group === "wohnung" ? "Wohnungen" : "Häuser")}</td><td class="num">${fmtEur(m.price_sqm)}</td>
      <td class="num">${fmtEur(m.price_low)} – ${fmtEur(m.price_high)}</td><td class="num">${m.trend_1y == null ? "–" : `${m.trend_1y > 0 ? "+" : ""}${fmtNum(m.trend_1y)} %`}</td><td>${esc(m.source)}</td></tr>`).join("")
    || '<tr><td colspan="6">Noch keine Marktdaten. Sie kommen mit dem ersten Abruf von Immowelt.</td></tr>'}</tbody>`);
  setHtml($("#rent-table"), `<thead><tr><th>Stadt</th><th class="num">Baujahr 1965</th><th class="num">Baujahr 1985</th><th class="num">Baujahr 2018</th><th>Gültig ab</th><th>Quelle</th></tr></thead><tbody>${
    rents.map((m) => `<tr><td>${esc(m.city)}</td><td class="num">${num2(m.alt)} €</td><td class="num">${num2(m.mittel)} €</td><td class="num">${num2(m.neu)} €</td>
      <td>${m.gueltig_ab ? new Date(m.gueltig_ab).toLocaleDateString("de-DE") : "–"}</td><td><a href="${esc(m.url)}" target="_blank" rel="noopener">${esc(m.titel)}</a></td></tr>`).join("")}</tbody>`);
}

export async function loadCalc() {
  const [r, cfg] = await Promise.all([api("/api/bewertung"), app.loadConfig(), showErrors($("#tuner-errors"), "bewertung")]);
  renderBasics(cfg);
  if (calcDirty()) { calc.geaendert = r.geaendert; return; }         // Eingaben nicht wegnehmen
  calc = r;
  renderCalc();
}

// ------------------------------------------------------------------ Suche
const NUMBERS = [["preis_ab", "Kaufpreis von (€)"], ["preis_bis", "Kaufpreis bis (€)"], ["flaeche_ab", "Wohnfläche von (m²)"], ["flaeche_bis", "Wohnfläche bis (m²)"], ["preis_bis_mfh", "Mehrfamilienhäuser bis (€)"]];
const isShown = (key) => key !== "preis_bis_mfh" || (draft.arten.includes("mehrfamilienhaus") && draft.arten.length > 1);       // eigene Grenze nur neben anderen Arten
const shownNumber = (x) => (x == null ? "" : x.toLocaleString("de-DE"));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const searchChanges = () => Object.keys(draft).filter((k) => !same(draft[k], search.werte[k]));
const searchDirty = () => !!draft && (searchChanges().length > 0 || $$("#search-form [data-add]").some((x) => x.value.trim()));

const chip = (kind, i, text, more = "") => `<span class="chip"><span>${esc(text)}${more ? `<small>${esc(more)}</small>` : ""}</span><button type="button" data-drop="${kind}" data-i="${i}" aria-label="${esc(text)} entfernen" title="Entfernen">${icon("close")}</button></span>`;
const adder = (kind, label, max) => `<div class="adder"><input data-add="${kind}" type="text" maxlength="${max}" placeholder="${label}" aria-label="${label}" autocomplete="off" autocapitalize="off"><button type="button" class="btn" data-plus="${kind}">Hinzufügen</button></div>`;

const whatHtml = () => `<h3>Was gesucht wird</h3>
    <div class="pills" role="group" aria-label="Objektart">${Object.entries(search.arten).map(([k, label]) => `<button type="button" class="pill ${draft.arten.includes(k) ? "on" : ""}" data-kind="${k}" aria-pressed="${draft.arten.includes(k)}">${esc(label)}</button>`).join("")}</div>
    <div class="fields pairs">${NUMBERS.filter(([key]) => isShown(key)).map(([key, label]) => `<label><span>${label}</span><input name="${key}" type="text" inputmode="numeric" maxlength="12" placeholder="${key === "preis_bis_mfh" ? "wie Kaufpreis bis" : "egal"}" value="${shownNumber(draft[key])}"></label>`).join("")}</div>`;

const whereHtml = () => `<h3>Wo gesucht wird</h3>
    <div class="chips">${draft.orte.map((o, i) => chip("orte", i, o.name, o.kreis && !o.kreis.includes(o.name) ? o.kreis : "")).join("")}</div>
    ${adder("orte", "Ort oder PLZ", 80)}
    <div class="fields pairs"><label><span>Umkreis um jeden Ort (km)</span><input name="umkreis" type="text" inputmode="numeric" maxlength="3" value="${shownNumber(draft.umkreis)}"></label></div>
    ${draft.orte.length > 1 ? `<label class="switch-row"><input type="checkbox" name="dazwischen" ${draft.dazwischen ? "checked" : ""}><span>Auch alles dazwischen<small>Ohne Haken zählen nur die Umkreise um die Orte.</small></span></label>` : ""}`;

const withoutHtml = () => `<h3>Was wegbleibt</h3>
    <p>Angebote mit einem dieser Wörter in Titel oder Beschreibung. Objekte im Ausland und Werbung für Fertighäuser bleiben immer weg.</p>
    <div class="chips">${draft.ohne.map((w, i) => chip("ohne", i, w)).join("") || '<span class="hint">Gerade kein Wort.</span>'}</div>
    ${adder("ohne", "Wort, zum Beispiel Erbbaurecht", 60)}`;

function portalsHtml() {
  const urls = Object.entries(search.adressen || {}).flatMap(([k, list]) => (list || []).map((u) => [names.sources[k] || k, u])), turn = search.reihum;
  return `<h3>Portale</h3>
    <p>Treffer von ImmoScout24 und ImmoMetrica kommen per E-Mail. Was dort gesucht wird, steht im Suchauftrag im Konto beim Portal, nicht hier.</p>
    ${turn?.orte ? `<p>Bei Kleinanzeigen geht die Suche Ort für Ort durch, reihum ${turn.orte} Orte und Stadtteile. Jeder kommt etwa ${turn.tage > 1 ? `alle ${turn.tage} Tage` : "jeden Tag"} dran.</p>` : ""}
    ${search.adressen ? `<details class="fold" ${$("#search-portals details")?.open ? "open" : ""}><summary>${count(urls.length, "Seite wird", "Seiten werden")} durchsucht${icon("chevron")}</summary>
      <ul>${urls.map(([label, u]) => `<li><b>${esc(label)}:</b> <a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(u.replace(/^https:\/\/(www\.)?/, ""))}</a></li>`).join("")}</ul></details>`
    : "<p>Welche Seiten für die neuen Orte durchsucht werden, stellt die nächste Suche zusammen.</p>"}
    ${search.fehlt?.length ? `<p>Dort gibt es keine eigene Seite: ${esc(search.fehlt.map((u) => u.replace(/^https:\/\/(www\.)?/, "")).join(", "))}. Die Umkreise der anderen Orte und Portale gelten trotzdem.</p>` : ""}`;
}

function footHtml() {
  const dirty = searchDirty(), next = app.nextRun();
  const text = dirty ? "Gilt dann für euch beide. Was nicht mehr passt, verschwindet aus der Liste. Gemerktes bleibt."
    : search.pending ? `${waiting()}.` : [changedBy(search.geaendert), `Neue Angebote kommen mit der nächsten Suche${next ? ` ${fmtNext(next, "ab")}` : ""}`].filter(Boolean).join(". ") + ".";
  return `<button class="btn btn-primary" ${dirty ? "" : "disabled"}>Übernehmen</button>
    ${dirty ? '<button type="button" class="btn" data-undo>Verwerfen</button>' : search.angepasst.length ? '<button type="button" class="btn" data-reset-search>Auf die Vorgabe zurücksetzen</button>' : ""}
    <span class="hint">${esc(text)}</span>`;
}

const PARTS = { "search-what": whatHtml, "search-where": whereHtml, "search-without": withoutHtml };
function renderSearch() {
  for (const [id, html] of Object.entries(PARTS)) setHtml($(`#${id}`), html());
  setHtml($("#search-portals"), portalsHtml());
  setHtml($("#search-foot"), footHtml());
}

function useSearch(r) {
  search = r;
  draft = JSON.parse(JSON.stringify(r.werte));
  for (const id of Object.keys(PARTS)) { $(`#${id}`).shownHtml = null; $(`#${id}`).innerHTML = ""; }          // die Felder zeigen wieder, was gilt
  renderSearch();
}

async function searchSaved(r) {
  if (r.pending) { saved(); return; }
  app.setStats(r.stats);
  await app.loadConfig();
  toast(`Übernommen: ${count(r.stats.active, "Angebot passt", "Angebote passen")} jetzt. Neue kommen mit der nächsten Suche.`, 5000);
}

async function sendSearch(method, body) {
  const form = $("#search-form"), button = $("#search-foot .btn-primary");
  form.inert = button.disabled = true;           // solange nichts eintippen, das gleich wieder weg wäre
  button.textContent = "Wird übernommen …";
  try {
    const r = await call("/api/suche", method, body);
    useSearch(r);
    await searchSaved(r);
  } catch (err) { toast(err.message, 6000); $("#search-foot").shownHtml = null; renderSearch(); }
  form.inert = false;
}

/** Ort oder Wort aus dem Feld in die Liste. Rückgabe: Kann es weitergehen? */
function addTyped(kind) {
  const input = $(`#search-form [data-add="${kind}"]`), text = input.value.trim().replace(/\s+/g, " ");
  if (!text) return true;
  if (kind === "orte" && draft.orte.length >= 6) { toast("Mehr als sechs Orte gehen nicht"); return false; }
  if (kind === "ohne" && text.length < 3) { toast("Bitte mindestens drei Buchstaben, sonst fällt zu viel weg"); return false; }
  const known = draft[kind].some((x) => (x.name ?? x).toLowerCase() === text.toLowerCase());
  if (!known) draft[kind].push(kind === "orte" ? search.werte.orte.find((o) => o.name.toLowerCase() === text.toLowerCase()) || { name: text, kreis: null } : text.toLowerCase());
  input.value = "";
  return true;
}

function bindSearch() {
  const form = $("#search-form");
  form.addEventListener("input", (e) => {
    const { name, type, checked, value } = e.target;
    if (name) {
      draft[name] = type === "checkbox" ? checked : value.trim() ? numberOf(value) ?? NaN : null;
      e.target.closest("label").classList.toggle("invalid", Number.isNaN(draft[name]));
    }
    setHtml($("#search-foot"), footHtml());
  });
  form.addEventListener("focusout", (e) => { if (e.target.name && e.target.type === "text" && !Number.isNaN(draft[e.target.name])) e.target.value = shownNumber(draft[e.target.name]); });
  form.addEventListener("keydown", (e) => {
    const kind = e.key === "Enter" && e.target.dataset.add;
    if (!kind) return;
    e.preventDefault();
    if (addTyped(kind)) { renderSearch(); $(`#search-form [data-add="${kind}"]`).focus(); }
  });
  form.addEventListener("click", (e) => {
    const b = e.target.closest("button"), { kind, drop, i, plus } = b?.dataset || {};
    if (kind) {
      const on = draft.arten.includes(kind), next = Object.keys(search.arten).filter((k) => (k === kind ? !on : draft.arten.includes(k)));
      if (!next.length) { toast("Mindestens eine Objektart muss ausgewählt bleiben"); return; }
      draft.arten = next;
    } else if (drop) {
      if (drop === "orte" && draft.orte.length === 1) { toast("Mindestens ein Ort muss stehen bleiben. Trag erst den neuen ein."); return; }
      draft[drop].splice(Number(i), 1);
    } else if (plus) { if (!addTyped(plus)) return; }
    else if (b && "undo" in b.dataset) { useSearch(search); return; }
    else if (b && "resetSearch" in b.dataset) { if (confirm("Die Suche auf die Vorgabe zurücksetzen? Das gilt für euch beide.")) sendSearch("DELETE"); return; }
    else return;
    renderSearch();
  });
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!addTyped("orte") || !addTyped("ohne")) return;           // was noch im Feld steht, zählt mit
    const bad = [...NUMBERS, ["umkreis", "Umkreis"]].find(([k]) => Number.isNaN(draft[k]) || (k === "umkreis" && !(draft[k] >= search.umkreis[0] && draft[k] <= search.umkreis[1])));
    if (bad) { toast(bad[0] === "umkreis" ? `Der Umkreis muss zwischen ${search.umkreis[0]} und ${search.umkreis[1]} km liegen` : `${bad[1]}: Bitte eine Zahl eintragen oder das Feld leer lassen`, 5000); $(`#search-form [name="${bad[0]}"]`).focus(); return; }
    const keys = searchChanges();
    if (keys.length) sendSearch("PUT", { werte: Object.fromEntries(keys.map((k) => [k, k === "orte" ? draft.orte.map((o) => o.name) : draft[k]])) });
    else renderSearch();
  });
}

export async function loadSearch() {
  const [r] = await Promise.all([api("/api/suche"), app.loadConfig(), showErrors($("#search-errors"), "suche", "suchlauf")]);
  if (searchDirty()) { search.geaendert = r.geaendert; return; }           // Eingaben nicht wegnehmen
  if (search && draft && same(r, search)) { renderSearch(); return; }
  useSearch(r);
}

/** Eine Änderung aus einem Link (tun.js), nach dem Ja. Was schiefgeht, zeigt das Fenster, das gefragt hat. */
export async function applySetting(what, werte) {
  const r = await call(`/api/${what}`, "PUT", { werte });
  if (what === "suche") { useSearch(r); await searchSaved(r); return; }
  calc = r;
  renderCalc();
  if (r.pending) saved(); else { app.setStats(r.stats); toast(`Übernommen: Rechnung geht bei ${r.stats.top} auf, ${r.stats.near} knapp dran`, 5000); }
}

export function initRules(functions) {
  app = functions;
  $("#tuner-actions").hidden = !CLOUD;
  if (CLOUD) $("#tuner-report").remove();          // die Morgenmail baut der Mac
  bindCalc();
  bindSearch();
}
