// LOCAL TESTING ONLY. Runs the real handlers against an in-memory database with a few sample
// cars, and serves /public. Not used on Vercel. Start with: npm run local  (http://localhost:3000)
import http from "node:http";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { createDb } from "./api/_lib/db.js";
import { createPublicHandlers } from "./api/_lib/handlers.js";
import { createAdminHandlers } from "./api/_lib/admin-handlers.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const pub = join(root, "public");
const port = Number(process.env.PORT) || 3000;

const pg = new PGlite();
await pg.exec(readFileSync(join(root, "schema.sql"), "utf8"));
const db = createDb(async (t, p = []) => (await pg.query(t, p)).rows);
const env = { ADMIN_PASSCODE: process.env.ADMIN_PASSCODE || "admin", SESSION_SECRET: "local-dev-secret" };

for (const [firstName, plate, color, phone] of [
  ["Ahmad", "SBA1234Z", "White", "91234567"], ["Priya", "SKX8821L", "Black", "98765432"],
  ["Sarah", "SLM2290C", "White", "92223344"], ["Kumar", "SJH7743T", "Blue", "96543210"],
]) await db.addCar({ firstName, plate, color, phone });

const handlers = {
  "/api/search": createPublicHandlers({ db, env }).search,
  "/api/cars": createPublicHandlers({ db, env }).register,
  "/api/remove": createPublicHandlers({ db, env }).remove,
  "/api/access": createPublicHandlers({ db, env }).access,
};
const admin = createAdminHandlers({ db, env });
Object.assign(handlers, {
  "/api/admin/login": admin.login, "/api/admin/logout": admin.logout, "/api/admin/cars": admin.cars, "/api/admin/restore": admin.restore,
  "/api/admin/export": admin.exportCsv, "/api/admin/settings": admin.settings,
});

const types = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8" };

http.createServer(async (req, res) => {
  const url = new URL(req.url, "http://localhost");
  const h = handlers[url.pathname];
  if (h) {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString("utf8");
    try { req.body = raw ? JSON.parse(raw) : undefined; } catch { req.body = raw; }
    req.query = Object.fromEntries(url.searchParams);
    try { return await h(req, res); } catch (e) { console.error(e); res.statusCode = 500; return res.end('{"error":"server_error"}'); }
  }
  let p = url.pathname === "/" ? "/index.html" : url.pathname === "/admin" ? "/admin.html" : url.pathname;
  const file = normalize(join(pub, p));
  if (!file.startsWith(pub)) { res.statusCode = 403; return res.end(); }
  try {
    const data = await readFile(file);
    res.setHeader("Content-Type", types[extname(file)] || "application/octet-stream");
    res.end(data);
  } catch { res.statusCode = 404; res.end("Not found"); }
}).listen(port, () => console.log(`HLL Parking (local test) on http://localhost:${port}  admin passcode: ${env.ADMIN_PASSCODE}`));
