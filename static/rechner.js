// Finanzierungsrechner: aus Kaufpreis, Nebenkosten, Eigenkapital und Zinsbindung wird die monatliche Rate.
// Als eigene Seite und in jedem Angebot. Gerechnet wird nur im Browser, die Eingaben bleiben auf diesem Gerät.
import { $, $$, count, fmtEur, icon, lineHtml, setHtml } from "./util.js?v=c463cf6e69";
import { api } from "./cloud.js?v=c463cf6e69";

const TERMS = [5, 10, 15, 20, 25, 30];
/** Zins je Zinsbindung, Abstand zu 10 Jahren in Prozentpunkten (Dr. Klein, 28.12.2026). 25 Jahre steht dort nicht, der Wert liegt zwischen 20 und 30. */
const EXTRA = { 5: 0.06, 10: 0, 15: 0.17, 20: 0.25, 25: 0.38, 30: 0.5 };
/** Nebenkosten in Prozent vom Kaufpreis, eher vorsichtig angesetzt. base ist der Zins bei 10 Jahren; er und die Tilgung kommen aus der Bewertung. */
const START = { price: 300000, equity: 0, years: 10, base: 4.5, repay: 2, tax: 3.5, notary: 1.5, registry: 0.5, broker: 3.57, asked: false };
const PER_OFFER = ["price", "tax", "broker"];           // hängt am Angebot und wird dort nicht für alle gemerkt
const MAX = { price: 1e8, equity: 1e8, rate: 20, repay: 50, tax: 10, notary: 10, registry: 10, broker: 10 };

let app = {}, own = {}, start = START;                  // own: was jemand selbst eingetragen hat
try { own = JSON.parse(localStorage.getItem("immo_rechner") || "{}"); } catch (_) { /* egal */ }
const cents = (x) => Math.round(x * 100) / 100;
const de = (x) => x.toLocaleString("de-DE", { maximumFractionDigits: 2 });

async function loadStart() {
  const w = (await api("/api/bewertung")).werte;
  start = { ...START, base: cents(w.zins * 100), repay: cents(w.tilgung * 100) };
}

function keep(values) {
  for (const [key, x] of Object.entries(values)) if (x === start[key]) delete own[key]; else own[key] = x;
  try { localStorage.setItem("immo_rechner", JSON.stringify(own)); } catch (_) { /* egal */ }
}

// ------------------------------------------------------------------ Rechnen
/** Jeden Monat die gleiche Rate, bis nichts mehr offen ist oder die Zeit um ist. */
function pay(loan, month, q, limit) {
  let rest = loan, interest = 0, n = 0;
  for (; rest > 0.005 && n < limit; n++) {
    const part = rest * q;
    interest += part;
    rest = Math.max(0, rest + part - month);
  }
  return { rest, interest, n };
}

export function finance(v) {
  const rate = Math.max(0, cents(v.base + EXTRA[v.years])), share = v.tax + v.notary + v.registry + v.broker;
  const costs = (v.price * share) / 100, total = v.price + costs, loan = Math.max(0, total - v.equity);
  const q = rate / 1200, month = (loan * (rate + v.repay)) / 1200;
  return { rate, share, costs, total, loan, month, interest: loan * q, end: pay(loan, month, q, v.years * 12), all: pay(loan, month, q, 1200) };
}

// ------------------------------------------------------------------ Eingaben
const FIELDS = {
  price: ["Kaufpreis", ""],
  tax: ["Grunderwerbsteuer", "Bayern 3,5\u00a0%, Baden-Württemberg 5\u00a0%"],
  notary: ["Notar", "Kaufvertrag und Grundschuld"],
  registry: ["Grundbuch", "Eintragung von Eigentum und Grundschuld"],
  broker: ["Makler", "Euer Anteil, 0 ohne Provision"],
  equity: ["Eigenkapital", "So viel Geld setzt ihr selbst ein"],
  rate: ["Zinssatz", "Pro Jahr, am besten aus dem Angebot der Bank"],
  repay: ["Tilgung", "So viel wird im ersten Jahr abbezahlt"],
};
const COSTS = ["tax", "notary", "registry", "broker"], money = (key) => key === "price" || key === "equity";
const valueOf = (v, key) => (key === "rate" ? finance(v).rate : v[key]);
const textOf = (v, key) => (key === "equity" && !v.equity ? "" : de(valueOf(v, key)));

/** „300.000“ und „4,5“ verstehen. Leer heißt: wieder der Startwert. null: keine brauchbare Zahl. */
function read(key, text, first) {
  if (!text.trim()) return valueOf(first, key);
  const x = Number(money(key) ? text.replace(/[\s.€]/g, "").replace(",", ".") : text.replace(/[\s%]/g, "").replace(",", "."));
  return Number.isFinite(x) && x >= 0 && x <= MAX[key] ? x : null;
}

const fieldHtml = (v, key, help = FIELDS[key][1]) => `<label class="tune"><span class="tune-text"><span class="tune-label">${FIELDS[key][0]}</span>${help ? `<span class="tune-help">${help}</span>` : ""}</span>
  <span class="tune-input"><input name="${key}" class="${money(key) ? "money" : ""}" inputmode="decimal" autocomplete="off" value="${textOf(v, key)}" placeholder="${key === "equity" ? "0" : ""}"><em ${COSTS.includes(key) ? `data-note="${key}"` : 'class="unit"'}>${money(key) ? "€" : "%"}</em></span></label>`;
const termsHtml = () => `<div class="tune terms"><span class="tune-text"><span class="tune-label">Zinsbindung</span><span class="tune-help">So viele Jahre bleibt der Zins fest</span></span>
  <span class="segments" role="group" aria-label="Zinsbindung in Jahren">${TERMS.map((y) => `<button type="button" class="seg" data-years="${y}" aria-label="${y} Jahre">${y}</button>`).join("")}</span></div>`;
const loanHtml = (v) => fieldHtml(v, "equity") + termsHtml() + fieldHtml(v, "rate") + fieldHtml(v, "repay");

// ------------------------------------------------------------------ Ergebnis
const span = (n) => [Math.floor(n / 12) && count(Math.floor(n / 12), "Jahr", "Jahren"), n % 12 && count(n % 12, "Monat", "Monaten")].filter(Boolean).join(", ");

function resultHtml(v, f, it) {
  const qc = it?.quickcheck, left = qc?.rent_net == null ? null : qc.rent_net - qc.reserve_month - f.month;
  const split = f.loan ? `Anfangs ${fmtEur(f.interest)} Zins und ${fmtEur(f.month - f.interest)} Tilgung` : "Das Eigenkapital reicht, es ist kein Darlehen nötig";
  return `<div class="finance-rate"><span>Rate im Monat</span><b>${fmtEur(f.month)}</b><small>${split}</small></div>
    <div class="finance-lines">
      ${it ? "" : lineHtml("Kaufpreis", fmtEur(v.price)) + lineHtml(`Nebenkosten (${de(f.share)} %)`, fmtEur(f.costs))}
      ${lineHtml("Gesamtkosten", fmtEur(f.total), true)}
      ${it ? "" : lineHtml("Eigenkapital", v.equity ? `− ${fmtEur(v.equity)}` : fmtEur(0))}
      ${lineHtml(`Darlehen${f.loan && v.price ? `<small>${Math.round((f.loan / v.price) * 100)} % vom Kaufpreis</small>` : ""}`, fmtEur(f.loan), true)}
      ${f.loan ? `${lineHtml(`Restschuld nach ${v.years} Jahren`, fmtEur(f.end.rest))}
      ${lineHtml("Bis dahin gezahlte Zinsen", fmtEur(f.end.interest))}
      ${lineHtml("Abbezahlt nach<small>wenn der Zins gleich bleibt</small>", f.all.rest <= 0.005 ? span(f.all.n) : v.repay ? "über 100 Jahren" : "ohne Tilgung nie")}` : ""}
      ${left == null ? "" : `${lineHtml("Miete nach Ausfallwagnis", fmtEur(qc.rent_net))}
      ${lineHtml("Rate und Rücklage", `− ${fmtEur(f.month + qc.reserve_month)}`)}
      <div class="line strong ${left < 0 ? "minus" : "plus"}"><span>${left < 0 ? "Fehlt im Monat" : "Bleibt im Monat"}</span><b>${fmtEur(Math.abs(left))}</b></div>`}
      ${v.equity < f.costs ? `<p class="hint">Üblich ist, mindestens die Nebenkosten von ${fmtEur(f.costs)} selbst zu zahlen.</p>` : ""}
    </div>`;
}

const compareHtml = (v) => `<thead><tr><th>Zinsbindung</th><th class="num">Zinssatz</th><th class="num">Rate im Monat</th><th class="num">Restschuld danach</th><th class="num">Gezahlte Zinsen</th></tr></thead><tbody>${TERMS.map((years) => {
  const f = finance({ ...v, years });
  return `<tr class="${years === v.years ? "on" : ""}" data-years="${years}"><td>${years} Jahre</td><td class="num">${de(f.rate)} %</td><td class="num">${fmtEur(f.month)}</td><td class="num">${fmtEur(f.end.rest)}</td><td class="num">${fmtEur(f.end.interest)}</td></tr>`;
}).join("")}</tbody>`;

/** Verdrahtet Eingaben und Ergebnis. first: womit gerechnet wird, solange niemand etwas einträgt. it: das Angebot, falls es eins gibt. */
function connect(box, v, first, it) {
  const show = (typing) => {
    const f = finance(v);
    setHtml($(".finance-out", box), resultHtml(v, f, it));
    COSTS.forEach((key) => { $(`[data-note=${key}]`, box).textContent = `% = ${fmtEur((v.price * v[key]) / 100)}`; });
    $$("input", box).forEach((el) => { if (el !== typing) { el.value = textOf(v, el.name); el.closest(".tune").classList.remove("invalid"); } });
    $$(".seg[data-years]", box).forEach((b) => { b.classList.toggle("on", +b.dataset.years === v.years); b.setAttribute("aria-pressed", +b.dataset.years === v.years); });
    $$("[data-price]", box).forEach((b) => { b.classList.toggle("on", +b.dataset.price === v.price); b.setAttribute("aria-pressed", +b.dataset.price === v.price); });
    if ($("[data-costs]", box)) $("[data-costs]", box).textContent = fmtEur(f.costs);
    if ($("table", box)) setHtml($("table", box), compareHtml(v));
  };
  const change = (values, typing) => {
    Object.assign(v, values);
    keep(it ? Object.fromEntries(Object.entries(values).filter(([key]) => !PER_OFFER.includes(key))) : values);
    show(typing);
  };
  box.oninput = ({ target: el }) => {
    const x = read(el.name, el.value, { ...first, years: v.years });
    el.closest(".tune").classList.toggle("invalid", x == null);
    if (x != null) change(el.name === "rate" ? { base: cents(x - EXTRA[v.years]) } : { [el.name]: x }, el);        // der eingegebene Zins gilt für die gewählte Zinsbindung, die anderen wandern mit
  };
  box.onchange = () => show();                                   // fertig getippt: schön schreiben
  box.onkeydown = (e) => { if (e.key === "Enter" && e.target.name) e.target.blur(); };
  let picked = null;
  box.onclick = (e) => {
    const years = e.target.closest("[data-years]")?.dataset.years, price = e.target.closest("[data-price]");
    if (years) change({ years: +years });
    if (e.target.name && e.target !== picked) e.target.select();   // erster Klick markiert alles, zum Überschreiben
    picked = e.target;
    if (price) change({ price: +price.dataset.price, asked: "asked" in price.dataset });
    if (e.target.closest("[data-reset]")) { own = {}; keep({}); showCalculator(); }
    if (e.target.closest("[data-full]")) { keep({ price: v.price, tax: v.tax, broker: v.broker }); app.closeDrawer(); app.setView("rechner"); }
  };
  show();
}

// ------------------------------------------------------------------ Seite „Rechner“
export async function showCalculator() {
  await loadStart();
  const box = $("#finance-page"), v = { ...start, ...own };
  box.innerHTML = `<div class="finance">
      <div class="finance-in">
        <div class="head"><h2>Kauf</h2></div>${fieldHtml(v, "price")}${COSTS.map((key) => fieldHtml(v, key)).join("")}
        <div class="head"><h2>Finanzierung</h2></div>${loanHtml(v)}
        <button type="button" class="link" data-reset>Startwerte wiederherstellen</button>
      </div>
      <div class="finance-out calm"></div>
    </div>
    <div class="head"><h2>Zinsbindungen im Vergleich</h2></div>
    <div class="table-wrap"><table class="table pick"></table></div>
    <p class="hint">Zinssatz und Tilgung starten mit den Werten aus eurer Bewertung (${de(start.base)} % und ${de(start.repay)} %). Für andere Zinsbindungen kommt der übliche Abstand dazu, Stand 28.12.2026 laut <a href="https://www.drklein.de/aktuelle-bauzinsen.html" target="_blank" rel="noopener noreferrer">Dr. Klein</a>, für 25 Jahre geschätzt. Wenn ihr den Zinssatz eurer Bank eintragt, rechnen die anderen Zeilen damit weiter. Notar, Grundbuch und Makler sind übliche Höchstwerte.</p>`;
  connect(box, v, start);
}

// ------------------------------------------------------------------ Finanzierung im Angebot
const inBW = (it) => /Heidenheim|Ostalb|Alb-Donau/.test(it.county || "") || it.municipality === "Ulm";        // sonst liegt alles in Bayern

export async function financePanel(it) {
  const box = $("#finance");
  if (!it.price) { box.hidden = true; return; }
  await loadStart();
  if (box !== $("#finance")) return;                             // inzwischen weitergeblättert
  const qc = it.quickcheck, less = qc?.price_negotiated, free = it.commission_free || it.seller_type === "privat";
  const first = { ...start, tax: inBW(it) ? 5 : START.tax, broker: free ? 0 : START.broker };
  const v = { ...first, ...own, tax: first.tax, broker: first.broker };
  first.price = v.price = less && !v.asked ? less : it.price;
  const brokerHelp = it.commission_free ? "Laut Inserat ohne Provision" : free ? "Privat angeboten, also ohne Makler" : FIELDS.broker[1];
  box.innerHTML = `<h3>Finanzierung<button type="button" class="link" data-full>Im Rechner öffnen</button></h3>
    <div class="finance slim">
      <div class="finance-in">
        ${less && less !== it.price ? `<div class="segments wide" role="group" aria-label="Welcher Preis"><button type="button" class="seg" data-price="${less}">Nach Verhandlung</button><button type="button" class="seg" data-price="${it.price}" data-asked>Angebotspreis</button></div>` : ""}
        ${fieldHtml(v, "price")}
        <details class="fold tune-fold"><summary><span>Nebenkosten${icon("chevron")}</span><b data-costs></b></summary>${fieldHtml(v, "tax", inBW(it) ? "Baden-Württemberg" : "Bayern")}${fieldHtml(v, "notary")}${fieldHtml(v, "registry")}${fieldHtml(v, "broker", brokerHelp)}</details>
        ${loanHtml(v)}
      </div>
      <div class="finance-out"></div>
    </div>`;
  connect(box, v, first, it);
}

/** Werte von Claude in den Rechner legen, als hätte sie jemand eingetragen. */
export async function fillCalculator({ rate, ...values }) {
  await loadStart();
  const years = values.years || own.years || start.years;
  keep({ ...values, ...(rate == null ? {} : { base: cents(rate - EXTRA[years]) }) });
}

export function initCalculator(callbacks) {
  app = callbacks;
}
