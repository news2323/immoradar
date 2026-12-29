// Einstellungen „Anfragen“: die Angaben, die unter jeder Anfrage stehen, und am Mac der Helfer für Kontaktformulare.
import { $, esc, ago, setHtml, toast, wakeHelper } from "./util.js?v=05837727a1";
import { CLOUD, api, macState } from "./cloud.js?v=05837727a1";
import { showErrors } from "./post.js?v=05837727a1";

let info = null, timer = null, visible = () => true, follow = () => {};
const call = (path, method, body) => api(path, { method, body: JSON.stringify(body || {}) });
const RUNNING = ["wartet", "laeuft", "sendet"];

export async function loadSend(isVisible) {
  visible = isVisible || visible;
  clearTimeout(timer);
  [info] = await Promise.all([api("/api/versand"), showErrors($("#send-errors"), "kontakt")]);
  render();
  if (CLOUD) return;
  // Solange eingerichtet oder geprobt wird, öfter nachsehen
  const soon = !info.helfer.verbunden || [...RUNNING, "braucht_dich"].includes(info.probe?.stand);
  timer = setTimeout(() => { if (visible()) loadSend().catch(() => {}); }, soon ? 2500 : 20e3);
}

const steps = () => `<ol>
    <li>Öffne in Chrome die Adresse <code>chrome://extensions</code> <button class="btn small" data-copy="chrome://extensions">Kopieren</button></li>
    <li>Schalte dort oben rechts den <b>Entwicklermodus</b> ein und lass ihn an.</li>
    <li>Klicke auf <b>Entpackte Erweiterung laden</b> und wähle im Ordner „${esc(info.helfer.ordner)}“ den Ordner <b>helfer</b> aus. <button class="btn small" data-folder>Im Finder zeigen</button></li></ol>`;

function helperHtml() {
  const h = info.helfer, p = info.probe, busy = RUNNING.includes(p?.stand);
  const [cls, text] = h.verbunden ? ["ok", "Verbunden"] : h.eingerichtet ? ["warn", `Meldet sich nicht, zuletzt ${ago(h.zuletzt)}`] : ["", "Noch nicht eingerichtet"];
  const probe = busy ? ["busy", "Probelauf läuft …"] : !p ? null : p.stand === "gesendet" ? ["ok", `Probelauf hat geklappt, ${ago(p.am)}`] : [p.stand === "braucht_dich" ? "warn" : "err", `Probelauf: ${p.note || "hat nicht geklappt"}`];
  return `<div class="block-head"><h3>Helfer für Kontaktformulare</h3><span class="status ${cls}">${esc(text)}</span></div>
    <p>Viele Inserate nennen keine E-Mail-Adresse, nur ein Formular. Der Helfer ist eine kleine Erweiterung für dein Chrome: Er öffnet das Inserat und trägt Text und Angaben ein. Auf Senden klickst immer du. Ohne ihn kopierst du den Text von Hand.</p>
    ${h.verbunden ? `${probe ? `<p><span class="status wrap ${probe[0]}">${esc(probe[1])}</span></p>` : ""}
      <div class="actions wrap"><button class="btn" data-probe ${busy ? "disabled" : ""}>Probelauf starten</button><span class="hint">Füllt ein Übungsformular auf diesem Mac aus. Es geht an niemanden.</span></div>`
    : h.eingerichtet ? `<p>Er arbeitet nur, solange Chrome offen ist. Hilft das nicht, sieh unter <code>chrome://extensions</code> nach, ob er und der Entwicklermodus eingeschaltet sind.</p>
      <details class="fold" ${$("#send-helper details")?.open ? "open" : ""}><summary>Neu einrichten</summary>${steps()}</details>`
    : `${steps()}<p>Danach steht hier von selbst „Verbunden“.</p>`}`;
}

const field = (key, label, cls, more = "") => `<label class="${cls}"><span>${label}</span><input name="${key}" value="${esc(info.kontakt[key])}" ${more}></label>`;
function contactHtml() {
  const k = info.kontakt, gaps = info.portale.filter((p) => p.fehlt.length).map((p) => `${p.label}: ${p.fehlt.join(", ")}`);
  return `<div class="block-head"><h3>Wer anfragt</h3>${info.pending ? `<span class="status busy">${macState().on ? "Wird gespeichert" : "Gilt, sobald der Mac wieder an ist"}</span>` : ""}</div>
    <p>Name und Telefon stehen unter jeder Anfrage, egal wer von euch sie sendet. Der Helfer füllt damit auch die Kontaktformulare aus, die Anschrift trägt er nur ein, wenn ein Formular danach fragt.</p>
    ${gaps.length ? `<p>Für die Formulare fehlt noch bei ${esc(gaps.join("; "))}.</p>` : ""}
    <form class="fields" autocomplete="off">
      <label class="third"><span>Anrede</span><select name="anrede">${[["", "Keine Angabe"], ["frau", "Frau"], ["herr", "Herr"], ["divers", "Divers"]].map(([v, l]) => `<option value="${v}" ${k.anrede === v ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      ${field("vorname", "Vorname", "third", "required")}${field("nachname", "Nachname", "third", "required")}
      ${field("strasse", "Straße und Hausnummer", "half")}${field("plz", "PLZ", "narrow", 'inputmode="numeric" maxlength="5"')}${field("ort", "Ort", "third town")}
      ${field("telefon", "Telefon", "half", 'type="tel"')}
      <div class="full actions wrap"><button class="btn btn-primary">Speichern</button><span class="hint">Antworten gehen an ${esc(info.email)}, dort liest ImmoRadar sie ein.</span></div>
    </form>`;
}

function render() {
  const box = $("#send-box");
  if (!$("#send-contact")) box.innerHTML = ["send-contact", ...(CLOUD ? [] : ["send-helper"])].map((id) => `<section class="calm block" id="${id}"></section>`).join("");
  if (!CLOUD) setHtml($("#send-helper"), helperHtml());
  const form = $("#send-contact form");
  if (!form || !(form.dataset.changed || form.contains(document.activeElement))) setHtml($("#send-contact"), contactHtml());      // Eingaben nicht wegnehmen
}

export function initSend(app) {
  follow = app.follow;
  const box = $("#send-box");
  box.addEventListener("input", (e) => { const form = e.target.closest("form"); if (form) form.dataset.changed = "1"; });
  box.addEventListener("submit", async (e) => {
    e.preventDefault();
    const form = e.target;
    try {
      const values = Object.fromEntries(new FormData(form));
      document.activeElement?.blur();
      delete form.dataset.changed;
      const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v.trim() !== (info.kontakt[k] || "")));
      if (!Object.keys(changed).length) { toast("Es hat sich nichts geändert"); return; }
      info = await call("/api/versand", "PUT", { kontakt: changed });
      render();
      follow();
      toast(!info.pending ? "Angaben gespeichert" : macState().on ? "Angaben gespeichert. In etwa einer Minute stehen sie unter den Entwürfen." : "Angaben gespeichert. Sie gelten, sobald der Mac wieder an ist.", 4000);
    } catch (err) { form.dataset.changed = "1"; toast(err.message, 6000); }
  });
  box.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    try {
      if (b.dataset.copy) { await navigator.clipboard.writeText(b.dataset.copy); toast("Kopiert. In Chrome oben in die Adresszeile einfügen."); }
      if ("folder" in b.dataset) await call("/api/versand/ordner", "POST");
      if ("probe" in b.dataset) { b.disabled = true; info = await call("/api/versand/probelauf", "POST"); wakeHelper(info.helfer.kennung); render(); loadSend().catch(() => {}); }
    } catch (err) { toast(err.message, 6000); b.disabled = false; }
  });
}
