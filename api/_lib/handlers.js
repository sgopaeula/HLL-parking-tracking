// Public API handlers (search, register, remove, access code). Each factory takes
// { db, env, now } so tests can inject fakes; the files in /api wire up the real ones.
import { validateCar, normalizePlate } from "./validate.js";
import { rateLimit, signToken, verifyToken, checkCode, getCookie, setCookie } from "./security.js";

export const ACCESS_COOKIE = "hll_access";
const ACCESS_TTL_SEC = 12 * 3600;

export function send(res, status, obj) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(obj));
}

// Body may arrive parsed (object), as a JSON string, or missing. Never throws.
export function readBody(req) {
  let b = req.body;
  if (Buffer.isBuffer(b)) b = b.toString("utf8");
  if (typeof b === "string") {
    try { b = JSON.parse(b); } catch { return null; }
  }
  return b && typeof b === "object" && !Array.isArray(b) ? b : null;
}

export function clientIp(req) {
  const fwd = req.headers && req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd) return fwd.split(",")[0].trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

export function createPublicHandlers({ db, env, now = Date.now }) {
  async function accessRequired() {
    return (await db.getSetting("access_code_enabled")) === "true";
  }

  function hasAccessCookie(req) {
    const payload = verifyToken(getCookie(req, ACCESS_COOKIE), env.SESSION_SECRET);
    if (!payload || !payload.startsWith("access:")) return false;
    return Number(payload.slice(7)) > now();
  }

  // Returns true when the request may continue; otherwise it has already replied.
  async function gate(req, res) {
    if ((await accessRequired()) && !hasAccessCookie(req)) {
      send(res, 401, { error: "access_code_required" });
      return false;
    }
    return true;
  }

  const limited = (req, res, name) => {
    if (rateLimit(`${name}:${clientIp(req)}`, 10, 600000, now())) return false;
    send(res, 429, { error: "too_many_attempts" });
    return true;
  };

  return {
    async search(req, res) {
      if (req.method !== "GET") return send(res, 405, { error: "method_not_allowed" });
      if (!(await gate(req, res))) return;
      const raw = req.query && req.query.q;
      const q = typeof raw === "string" ? raw.slice(0, 100) : "";
      const cars = (await db.searchCars(q)).map(({ firstName, plate, color, phone }) => ({ firstName, plate, color, phone }));
      send(res, 200, { cars });
    },

    async register(req, res) {
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      if (limited(req, res, "register")) return;
      if (!(await gate(req, res))) return;
      const v = validateCar(readBody(req));
      if (!v.ok) return send(res, 400, { error: "invalid", errors: v.errors });
      // PDPA: the owner must have agreed in the popup; we record when.
      const b = readBody(req);
      if (!b || b.consent !== true) return send(res, 400, { error: "consent_required" });
      try {
        await db.addCar(v.value, new Date(now()));
      } catch (e) {
        if (e && e.code === "DUPLICATE_PLATE") return send(res, 409, { error: "plate_taken" });
        throw e;
      }
      send(res, 201, { ok: true, plate: v.value.plate });
    },

    async remove(req, res) {
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      if (limited(req, res, "remove")) return;
      if (!(await gate(req, res))) return;
      const b = readBody(req);
      const plate = normalizePlate(b && b.plate);
      if (!plate) return send(res, 400, { error: "plate_required" });
      if (await db.removeCarByPlate(plate)) return send(res, 200, { removed: true });
      send(res, 404, { error: "not_found" });
    },

    async access(req, res) {
      const required = await accessRequired();
      if (req.method === "GET") return send(res, 200, { required, ok: !required || hasAccessCookie(req) });
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      if (limited(req, res, "access")) return;
      if (!required) return send(res, 200, { ok: true });
      const b = readBody(req);
      const hash = await db.getSetting("access_code_hash");
      if (!b || typeof b.code !== "string" || !checkCode(b.code, hash)) return send(res, 401, { error: "wrong_code" });
      const token = signToken(`access:${now() + ACCESS_TTL_SEC * 1000}`, env.SESSION_SECRET);
      setCookie(res, ACCESS_COOKIE, token, { maxAgeSec: ACCESS_TTL_SEC });
      send(res, 200, { ok: true });
    },
  };
}
