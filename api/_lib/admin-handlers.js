// Admin API handlers. Everything except `login` requires a valid signed admin cookie.
import { validateCar } from "./validate.js";
import { rateLimit, signToken, verifyToken, safeEqual, hashCode, getCookie, setCookie } from "./security.js";
import { send, readBody, clientIp } from "./handlers.js";

export const ADMIN_COOKIE = "hll_admin";
const ADMIN_TTL_SEC = 8 * 3600;

const csvCell = (v) => {
  let s = v === null || v === undefined ? "" : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets running it as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function createAdminHandlers({ db, env, now = Date.now }) {
  function isAdmin(req) {
    const p = verifyToken(getCookie(req, ADMIN_COOKIE), env.SESSION_SECRET);
    return !!p && p.startsWith("admin:") && Number(p.slice(6)) > now();
  }
  // Wrap a handler so it only runs for a logged-in admin.
  const guarded = (fn) => async (req, res) => {
    if (!isAdmin(req)) return send(res, 401, { error: "admin_required" });
    return fn(req, res);
  };
  const idOf = (v) => (/^\d+$/.test(String(v ?? "")) ? Number(v) : null);
  const publicCar = (c) => ({ ...c });

  return {
    async login(req, res) {
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      if (!rateLimit(`admin:${clientIp(req)}`, 10, 600000, now())) return send(res, 429, { error: "too_many_attempts" });
      const b = readBody(req);
      const expected = env.ADMIN_PASSCODE;
      if (!expected || !env.SESSION_SECRET || !b || typeof b.passcode !== "string" || !safeEqual(b.passcode, expected)) {
        return send(res, 401, { error: "wrong_passcode" });
      }
      setCookie(res, ADMIN_COOKIE, signToken(`admin:${now() + ADMIN_TTL_SEC * 1000}`, env.SESSION_SECRET), { maxAgeSec: ADMIN_TTL_SEC });
      send(res, 200, { ok: true });
    },

    async logout(req, res) {
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      setCookie(res, ADMIN_COOKIE, "", { maxAgeSec: 0 });
      send(res, 200, { ok: true });
    },

    cars: guarded(async (req, res) => {
      if (req.method === "GET") {
        return send(res, 200, { cars: (await db.listAll()).map(publicCar) });
      }
      if (req.method === "PATCH") {
        const b = readBody(req) || {};
        const id = idOf(b.id);
        if (id === null) return send(res, 400, { error: "bad_id" });
        const v = validateCar(b); // admin edits send the full set of fields
        if (!v.ok) return send(res, 400, { error: "invalid", errors: v.errors });
        try {
          const car = await db.updateCar(id, v.value);
          return car ? send(res, 200, { car: publicCar(car) }) : send(res, 404, { error: "not_found" });
        } catch (e) {
          if (e && e.code === "DUPLICATE_PLATE") return send(res, 409, { error: "plate_taken" });
          throw e;
        }
      }
      if (req.method === "DELETE") {
        const id = idOf(req.query && req.query.id);
        if (id === null) return send(res, 400, { error: "bad_id" });
        const hard = req.query.hard === "1" || req.query.hard === "true";
        const done = hard ? await db.hardDeleteCar(id) : await db.softRemoveById(id);
        return done ? send(res, 200, { ok: true }) : send(res, 404, { error: "not_found" });
      }
      send(res, 405, { error: "method_not_allowed" });
    }),

    restore: guarded(async (req, res) => {
      if (req.method !== "POST") return send(res, 405, { error: "method_not_allowed" });
      const id = idOf((readBody(req) || {}).id);
      if (id === null) return send(res, 400, { error: "bad_id" });
      try {
        const car = await db.restoreCar(id);
        return car ? send(res, 200, { car: publicCar(car) }) : send(res, 404, { error: "not_found" });
      } catch (e) {
        if (e && e.code === "DUPLICATE_PLATE") return send(res, 409, { error: "plate_taken" });
        throw e;
      }
    }),

    exportCsv: guarded(async (req, res) => {
      if (req.method !== "GET") return send(res, 405, { error: "method_not_allowed" });
      const rows = await db.listAll();
      const lines = ["id,first_name,plate,color,phone,created_at,removed_at,consented_at"].concat(
        rows.map((c) => [c.id, c.firstName, c.plate, c.color, c.phone, c.createdAt, c.removedAt, c.consentedAt].map(csvCell).join(",")),
      );
      res.statusCode = 200;
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", 'attachment; filename="hll-parking.csv"');
      res.setHeader("Cache-Control", "no-store");
      res.end(lines.join("\n") + "\n");
    }),

    settings: guarded(async (req, res) => {
      const current = async () => ({ accessCodeEnabled: (await db.getSetting("access_code_enabled")) === "true" });
      if (req.method === "GET") return send(res, 200, await current());
      if (req.method !== "PUT") return send(res, 405, { error: "method_not_allowed" });
      const b = readBody(req);
      if (!b || typeof b.accessCodeEnabled !== "boolean") return send(res, 400, { error: "invalid" });
      const hasCode = typeof b.accessCode === "string" && b.accessCode.length > 0;
      if (hasCode && b.accessCode.length < 4) return send(res, 400, { error: "code_too_short" });
      if (b.accessCodeEnabled && !hasCode && !(await db.getSetting("access_code_hash"))) {
        return send(res, 400, { error: "code_required" });
      }
      if (hasCode) await db.setSetting("access_code_hash", hashCode(b.accessCode));
      await db.setSetting("access_code_enabled", b.accessCodeEnabled ? "true" : "false");
      send(res, 200, await current());
    }),
  };
}
