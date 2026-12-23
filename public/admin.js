import { COLORS, el, toast, api, fmtPhone, NET_MSG, BUSY_MSG } from "/common.js";

const main = document.getElementById("main");
const state = { cars: [], accessOn: false, editing: null };

async function start() {
  const r = await api("GET", "/api/admin/cars");
  if (r.status === 200) { state.cars = r.data.cars; await loadSettings(); return renderPanel(); }
  renderLogin(r.status === 0 ? NET_MSG : "");
}

function backLink() {
  const a = el("a", "btn alt small", "\u2190 Back to app"); a.href = "/"; return a;
}

function renderLogin(msg = "") {
  main.replaceChildren();
  const top = el("div", "toolbar"); top.append(backLink());
  const box = el("div", "box");
  box.append(el("h2", null, "Admin"), el("p", "hint", "Enter the admin passcode."));
  const i = el("input", "big"); i.type = "password"; i.placeholder = "Admin passcode"; i.autocomplete = "current-password"; i.setAttribute("aria-label", "Admin passcode");
  const err = el("div", "err", msg); err.setAttribute("role", "alert");
  const b = el("button", "btn full", "Log in");
  b.onclick = async () => {
    err.textContent = ""; b.disabled = true;
    const r = await api("POST", "/api/admin/login", { passcode: i.value });
    b.disabled = false;
    if (r.status === 200) return start();
    err.textContent = r.status === 429 ? BUSY_MSG : r.status === 0 ? NET_MSG : "Wrong passcode.";
  };
  i.onkeydown = (e) => { if (e.key === "Enter") b.click(); };
  box.append(i, err, b); main.append(top, box); i.focus();
}

async function loadSettings() {
  const r = await api("GET", "/api/admin/settings");
  if (r.status === 200) state.accessOn = r.data.accessCodeEnabled;
}

async function reload() {
  const r = await api("GET", "/api/admin/cars");
  if (r.status === 401) return renderLogin("Session expired. Log in again.");
  if (r.status === 200) state.cars = r.data.cars;
  renderPanel();
}

// Run an admin action; on 401 go back to login, otherwise show message and refresh.
async function act(method, path, body, okMsg) {
  const r = await api(method, path, body);
  if (r.status === 401) return renderLogin("Session expired. Log in again.");
  if (r.status === 409) toast("Another active entry already uses that plate.");
  else if (r.status === 400 && r.data.errors) toast(Object.values(r.data.errors)[0]);
  else if (r.status >= 400 || r.status === 0) toast("That didn't work. Please try again.");
  else if (okMsg) toast(okMsg);
  return r;
}

function renderPanel() {
  main.replaceChildren();
  const top = el("div", "toolbar"); top.append(backLink());
  const out = el("button", "btn alt small", "Log out");
  out.onclick = async () => { await api("POST", "/api/admin/logout"); renderLogin(); };
  top.append(out); main.append(top);

  // ---- settings ----
  const set = el("div", "box"); set.append(el("h2", null, "Shared access code"));
  const sw = el("label", "switch"); const cb = el("input"); cb.type = "checkbox"; cb.checked = state.accessOn;
  sw.append(cb, document.createTextNode("Require a shared access code to use the app"));
  const code = el("input"); code.placeholder = state.accessOn ? "New code (leave blank to keep the current one)" : "Access code (4+ characters)";
  code.style.marginTop = "10px"; code.autocomplete = "off"; code.setAttribute("aria-label", "Access code");
  const serr = el("div", "err"); serr.setAttribute("role", "alert");
  const sv = el("button", "btn small", "Save"); 
  sv.onclick = async () => {
    serr.textContent = "";
    const body = { accessCodeEnabled: cb.checked }; if (code.value) body.accessCode = code.value;
    const r = await api("PUT", "/api/admin/settings", body);
    if (r.status === 401) return renderLogin("Session expired. Log in again.");
    if (r.status === 200) { state.accessOn = r.data.accessCodeEnabled; toast(state.accessOn ? "Access code is ON" : "Access code is OFF (open link)"); return renderPanel(); }
    serr.textContent = r.data.error === "code_too_short" || r.data.error === "code_required" ? "Enter an access code of 4 or more characters." : "Couldn't save. Try again.";
  };
  set.append(sw, code, serr, sv, el("p", "note", "Off by default: anyone with the link can search. Turn it on to ask visitors for the office code first."));
  main.append(set);

  // ---- list ----
  const list = el("div", "box"); list.style.marginTop = "14px";
  const h = el("div", "toolbar"); h.append(el("h2", null, `All entries (${state.cars.length})`));
  const ex = el("a", "btn alt small", "Export CSV"); ex.href = "/api/admin/export"; ex.setAttribute("download", "hll-parking.csv"); h.append(ex);
  list.append(h);
  if (!state.cars.length) list.append(el("div", "empty", "No cars registered yet."));

  const wrap = el("div", "scroll"); const t = el("table");
  const head = el("tr"); ["Plate", "Name", "Color", "Phone", "Status", "Consented", ""].forEach((x) => head.append(el("th", null, x))); t.append(head);
  state.cars.forEach((c) => t.append(state.editing === c.id ? editRow(c) : viewRow(c)));
  wrap.append(t); if (state.cars.length) list.append(wrap); main.append(list);
}

function viewRow(c) {
  const gone = !!c.removedAt;
  const tr = el("tr", gone ? "gone" : "");
  tr.append(el("td", null, c.plate), el("td", null, c.firstName), el("td", null, c.color), el("td", null, fmtPhone(c.phone)));
  const st = el("td"); st.append(gone ? el("span", "tag", "Removed") : document.createTextNode("Active")); tr.append(st, el("td", null, fmtConsent(c.consentedAt)));
  const act$ = el("td"); const rb = el("div", "rowbtns");
  const ed = el("button", "btn alt small", "Edit"); ed.onclick = () => { state.editing = c.id; renderPanel(); }; rb.append(ed);
  if (gone) {
    const r = el("button", "btn ok small", "Restore");
    r.onclick = async () => { const x = await act("POST", "/api/admin/restore", { id: c.id }, `${c.plate} restored`); if (x.status !== 401) reload(); };
    rb.append(r);
  } else {
    const r = el("button", "btn warn small", "Remove");
    r.onclick = async () => { const x = await act("DELETE", `/api/admin/cars?id=${c.id}`, undefined, `${c.plate} removed`); if (x.status !== 401) reload(); };
    rb.append(r);
  }
  const dl = el("button", "btn warn small", "Delete forever");
  dl.onclick = async () => {
    if (!confirm(`Permanently delete ${c.plate} (${c.firstName})? This can't be undone.`)) return;
    const x = await act("DELETE", `/api/admin/cars?id=${c.id}&hard=1`, undefined, `${c.plate} deleted`); if (x.status !== 401) reload();
  };
  rb.append(dl); act$.append(rb); tr.append(act$);
  return tr;
}

function editRow(c) {
  const tr = el("tr");
  const inp = (v, w) => { const i = el("input"); i.value = v; i.style.minWidth = w; i.style.minHeight = "40px"; return i; };
  const plate = inp(c.plate, "110px"), name = inp(c.firstName, "100px"), phone = inp(c.phone, "100px");
  const isStd = COLORS.some(([n]) => n === c.color && n !== "Other");
  const color = el("select"); color.style.minHeight = "40px";
  COLORS.forEach(([n]) => color.append(new Option(n, n))); color.value = isStd ? c.color : "Other";
  const other = inp(isStd ? "" : c.color, "90px"); other.placeholder = "Which color?"; other.classList.toggle("hidden", isStd);
  color.onchange = () => other.classList.toggle("hidden", color.value !== "Other");
  const cc = el("td"); cc.append(color, other);
  tr.replaceChildren(wrapTd(plate), wrapTd(name), cc, wrapTd(phone), el("td", null, c.removedAt ? "Removed" : "Active"), el("td", null, fmtConsent(c.consentedAt)));
  const act$ = el("td"); const rb = el("div", "rowbtns");
  const save = el("button", "btn small", "Save");
  save.onclick = async () => {
    const x = await act("PATCH", "/api/admin/cars", { id: c.id, firstName: name.value, plate: plate.value, color: color.value, otherColor: other.value, phone: phone.value }, "Saved");
    if (x.status === 200) { state.editing = null; reload(); }
  };
  const cancel = el("button", "btn alt small", "Cancel"); cancel.onclick = () => { state.editing = null; renderPanel(); };
  rb.append(save, cancel); act$.append(rb); tr.append(act$);
  return tr;
}
function fmtConsent(v) {
  if (!v) return "\u2014";
  const d = new Date(v);
  return isNaN(d) ? "\u2014" : d.toLocaleString("en-SG", { dateStyle: "medium", timeStyle: "short" });
}
function wrapTd(node) { const td = el("td"); td.append(node); return td; }

await start();
