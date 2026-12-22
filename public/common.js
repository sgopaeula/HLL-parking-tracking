// Helpers shared by the public page and the admin page. All user text goes in via textContent.
export const COLORS = [
  ["White", "#ffffff"], ["Black", "#1a1a1a"], ["Silver", "#c0c4cc"], ["Red", "#d32f2f"],
  ["Blue", "#1e56c8"], ["Green", "#2e7d32"], ["Yellow", "#f2c500"], ["Orange", "#ef7d00"],
  ["Brown", "#7a4b2a"], ["Beige", "#d8c8a4"], ["Other", "#b085f5"],
];

export const hexOf = (c) => (COLORS.find((x) => x[0].toLowerCase() === String(c).toLowerCase()) || [0, "#b085f5"])[1];
export const normPlate = (s) => String(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
export const fmtPhone = (p) => (/^\d{8}$/.test(p) ? `${p.slice(0, 4)} ${p.slice(4)}` : String(p));

export function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

let toastTimer;
export function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove("show"), 2400);
}

// Returns { status, data }. status 0 means the network failed.
export async function api(method, path, body) {
  try {
    const r = await fetch(path, {
      method,
      headers: body === undefined ? {} : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
    });
    let data = {};
    try { data = await r.json(); } catch { /* non-JSON reply */ }
    return { status: r.status, data };
  } catch {
    return { status: 0, data: {} };
  }
}

export const NET_MSG = "Can't reach the server. Check your connection and try again.";
export const BUSY_MSG = "Too many attempts. Please wait a few minutes and try again.";
