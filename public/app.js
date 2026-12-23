import { COLORS, hexOf, normPlate, fmtPhone, el, toast, api, NET_MSG, BUSY_MSG } from "/common.js";

const main = document.getElementById("main");
const state = { view: "search", q: "", needCode: false };
let searchSeq = 0;

async function refreshAccess() {
  const r = await api("GET", "/api/access");
  state.needCode = r.status === 200 && r.data.required === true && r.data.ok !== true;
}

function go(view) {
  state.view = view;
  document.querySelectorAll("#nav button").forEach((b) => b.classList.toggle("on", b.dataset.view === view));
  render();
  window.scrollTo(0, 0);
}

function render() {
  main.replaceChildren();
  if (state.needCode) return renderGate();
  if (state.view === "register") return renderRegister();
  if (state.view === "remove") return renderRemove();
  return renderSearch();
}

// The server said a code is needed (e.g. it expired): show the gate again.
function lockedOut() { state.needCode = true; render(); }

function renderGate() {
  const box = el("div", "box");
  box.append(el("h2", null, "Office access code"), el("p", "hint", "Ask the office for the code to continue."));
  const i = el("input", "big"); i.type = "password"; i.placeholder = "Access code"; i.autocomplete = "off"; i.setAttribute("aria-label", "Access code");
  const err = el("div", "err"); err.setAttribute("role", "alert");
  const b = el("button", "btn full", "Enter");
  b.onclick = async () => {
    b.disabled = true; err.textContent = "";
    const r = await api("POST", "/api/access", { code: i.value });
    b.disabled = false;
    if (r.status === 200) { state.needCode = false; render(); return; }
    err.textContent = r.status === 429 ? BUSY_MSG : r.status === 0 ? NET_MSG : "That code isn't right.";
  };
  i.onkeydown = (e) => { if (e.key === "Enter") b.click(); };
  box.append(i, err, b); main.append(box); i.focus();
}

function renderSearch() {
  const box = el("div", "box");
  box.append(el("h2", null, "Who's blocking me?"), el("p", "hint", "Type the plate (or part of it), or a color."));
  const i = el("input", "big"); i.placeholder = "e.g. SBA 1234 or white"; i.value = state.q; i.autocomplete = "off";
  i.autocapitalize = "characters"; i.setAttribute("aria-label", "Plate or color");
  const chips = el("div", "chips");
  const res = el("div", "results"); res.setAttribute("aria-live", "polite");
  let timer;

  const syncChips = () => chips.querySelectorAll(".chip").forEach((c) =>
    c.classList.toggle("on", c.textContent.toLowerCase() === state.q.trim().toLowerCase()));

  COLORS.filter(([n]) => n !== "Other").forEach(([name, hex]) => {
    const c = el("button", "chip"); c.type = "button";
    const d = el("span", "dot"); d.style.background = hex;
    c.append(d, document.createTextNode(name));
    c.onclick = () => { state.q = name; i.value = name; clearTimeout(timer); runSearch(); syncChips(); };
    chips.append(c);
  });

  function message(text, linkText, onLink) {
    res.replaceChildren();
    const e = el("div", "empty", text);
    if (linkText) { const a = el("a", null, linkText); a.tabIndex = 0; a.role = "link"; a.onclick = onLink; a.onkeydown = (ev) => { if (ev.key === "Enter") onLink(); }; e.append(a); }
    res.append(e);
  }

  async function runSearch() {
    const q = state.q;
    if (!normPlate(q)) { message("Start typing to find the owner."); return; }
    const seq = ++searchSeq;
    const r = await api("GET", "/api/search?q=" + encodeURIComponent(q));
    if (seq !== searchSeq) return; // a newer search is already running
    if (r.status === 401) return lockedOut();
    if (r.status !== 200) return message(NET_MSG);
    const cars = r.data.cars || [];
    if (!cars.length) return message("No match. Not registered yet? ", "Register a car", () => go("register"));
    res.replaceChildren();
    cars.forEach((c) => {
      const card = el("div", "car"); const left = el("div");
      left.append(el("span", "plate", c.plate), el("div", "who", c.firstName));
      const meta = el("div", "meta"); const d = el("span", "dot"); d.style.background = hexOf(c.color);
      meta.append(d, document.createTextNode(`${c.color} \u00b7 ${fmtPhone(c.phone)}`)); left.append(meta);
      const call = el("a", "btn call", "\u260E Call"); call.href = "tel:+65" + c.phone;
      call.setAttribute("aria-label", `Call ${c.firstName} on ${fmtPhone(c.phone)}`);
      // WhatsApp opens a chat with a ready-made message (the sender can edit it before sending).
      const wa = el("a", "btn wa", "WhatsApp");
      const msg = `Hi ${c.firstName}, your car ${c.plate} is blocking mine. Could you please move it? Thank you.`;
      wa.href = "https://wa.me/65" + c.phone + "?text=" + encodeURIComponent(msg);
      wa.target = "_blank"; wa.rel = "noopener noreferrer";
      wa.setAttribute("aria-label", `WhatsApp ${c.firstName} on ${fmtPhone(c.phone)}`);
      const actions = el("div", "actions"); actions.append(call, wa);
      card.append(left, actions); res.append(card);
    });
  }

  i.oninput = () => { state.q = i.value; syncChips(); clearTimeout(timer); timer = setTimeout(runSearch, 250); };
  box.append(i, chips); main.append(box, res);
  runSearch(); i.focus();
}

// PDPA consent popup. Resolves true only when the person taps "I agree"; Cancel, Esc and a tap
// outside the box all resolve false.
function askConsent() {
  return new Promise((resolve) => {
    const d = el("dialog", "consent");
    d.setAttribute("aria-labelledby", "consent-title");
    const h = el("h2", null, "Your consent (PDPA)"); h.id = "consent-title";
    const p1 = el("p", null, "By tapping \"I agree\", you consent to HLL Parking collecting, using and displaying the personal data you entered: your first name, car plate number, car color and handphone number.");
    const p2 = el("p", null, "Purpose: so other car owners at the office can contact you when your car is blocking theirs. Your details will be visible to anyone who can open this app.");
    const p3 = el("p", "note", "You can withdraw your consent at any time with \"Remove mine\" (using your car plate), or by asking the admin.");
    const row = el("div", "consent-actions");
    const cancel = el("button", "btn alt", "Cancel"); cancel.type = "button";
    const agree = el("button", "btn", "I agree"); agree.type = "button";
    row.append(cancel, agree);
    d.append(h, p1, p2, p3, row);
    let agreed = false;
    agree.onclick = () => { agreed = true; d.close(); };
    cancel.onclick = () => d.close();
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    d.addEventListener("close", () => { d.remove(); resolve(agreed); });
    document.body.append(d);
    d.showModal();
    agree.focus();
  });
}

function renderRegister() {
  const box = el("div", "box");
  box.append(el("h2", null, "Register my car"), el("p", "hint", "So others can reach you if you block them."));
  const f = {};
  function field(key, label, node) {
    const l = el("label", null, label); l.htmlFor = "f-" + key; node.id = "f-" + key;
    const e = el("div", "err"); e.setAttribute("role", "alert");
    box.append(l, node, e); f[key] = e;
  }
  const name = el("input"); name.placeholder = "First name"; name.maxLength = 40; name.autocomplete = "given-name"; field("firstName", "First name", name);
  const plate = el("input"); plate.placeholder = "SBA 1234 Z"; plate.autocapitalize = "characters"; plate.maxLength = 14; plate.autocomplete = "off"; field("plate", "Car plate", plate);
  const color = el("select"); color.append(new Option("Choose a color", ""));
  COLORS.forEach(([n]) => color.append(new Option(n, n))); field("color", "Car color", color);
  const other = el("input"); other.placeholder = "Which color?"; other.maxLength = 20; other.classList.add("hidden"); other.setAttribute("aria-label", "Other color");
  f.color.before(other);
  color.onchange = () => other.classList.toggle("hidden", color.value !== "Other");
  const phone = el("input"); phone.placeholder = "9123 4567"; phone.type = "tel"; phone.inputMode = "tel"; phone.autocomplete = "tel"; field("phone", "Handphone", phone);
  box.append(el("p", "note", "Your first name, plate, color and handphone can be seen by anyone with this link."));
  const formErr = el("div", "err"); formErr.setAttribute("role", "alert");
  const b = el("button", "btn full", "Register");
  b.onclick = async () => {
    Object.values(f).forEach((e) => (e.textContent = "")); formErr.textContent = "";
    // Ask for PDPA consent once every field is filled in. If a field is blank the server rejects the
    // request anyway (nothing is saved), so those clicks go straight through to show the field errors.
    const filled = name.value.trim() && plate.value.trim() && phone.value.trim() && color.value
      && (color.value !== "Other" || other.value.trim());
    let agreed = false;
    if (filled) { agreed = await askConsent(); if (!agreed) return; }
    b.disabled = true;
    const r = await api("POST", "/api/cars", { firstName: name.value, plate: plate.value, color: color.value, otherColor: other.value, phone: phone.value, consent: agreed });
    b.disabled = false;
    if (r.status === 201) return success(r.data.plate, color.value === "Other" ? other.value.trim() : color.value);
    if (r.status === 401) return lockedOut();
    if (r.status === 400 && r.data.errors) { for (const [k, m] of Object.entries(r.data.errors)) if (f[k]) f[k].textContent = m; return; }
    if (r.status === 409) { f.plate.textContent = "This plate is already registered. If it's yours, use \"Remove mine\" first."; return; }
    if (r.data && r.data.error === "consent_required") { formErr.textContent = "Please agree to the consent notice to register."; return; }
    formErr.textContent = r.status === 429 ? BUSY_MSG : NET_MSG;
  };
  box.append(formErr, b); main.append(box);

  function success(p, col) {
    main.replaceChildren();
    const s = el("div", "box success");
    s.append(el("div", "tick", "\u2714"), el("h2", null, "You're registered"), el("p", "hint", `${p} \u00b7 ${col}`));
    const again = el("button", "btn full", "Find a car"); again.onclick = () => go("search"); s.append(again); main.append(s);
  }
}

function renderRemove() {
  const box = el("div", "box");
  box.append(el("h2", null, "Remove my car"), el("p", "hint", "Leaving, or sold the car? Type your plate to take it off the list."));
  const i = el("input", "big"); i.placeholder = "SBA 1234 Z"; i.autocapitalize = "characters"; i.setAttribute("aria-label", "Your car plate"); i.autocomplete = "off";
  const err = el("div", "err"); err.setAttribute("role", "alert");
  const b = el("button", "btn warn full", "Remove my car");
  b.onclick = async () => {
    err.textContent = "";
    const p = normPlate(i.value);
    if (!p) { err.textContent = "Type your plate."; return; }
    if (!confirm(`Remove ${p} from HLL Parking?`)) return;
    b.disabled = true;
    const r = await api("POST", "/api/remove", { plate: p });
    b.disabled = false;
    if (r.status === 200) { toast(`${p} removed`); i.value = ""; return; }
    if (r.status === 401) return lockedOut();
    err.textContent = r.status === 404 ? "No active entry for that plate." : r.status === 429 ? BUSY_MSG : NET_MSG;
  };
  i.onkeydown = (e) => { if (e.key === "Enter") b.click(); };
  box.append(i, err, b, el("p", "note", "Removed entries are hidden, not erased. The admin can restore one if it was a mistake."));
  main.append(box);
}

document.getElementById("nav").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.view); });
await refreshAccess();
render();
