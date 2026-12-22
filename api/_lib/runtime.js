// Builds the real handlers (Neon database + environment variables) once per server instance.
import { neon } from "@neondatabase/serverless";
import { createDb } from "./db.js";
import { createPublicHandlers, send } from "./handlers.js";
import { createAdminHandlers } from "./admin-handlers.js";

let cached;

export function getHandlers() {
  if (!cached) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    const sql = neon(url);
    const db = createDb((text, params) => sql.query(text, params));
    const env = { ADMIN_PASSCODE: process.env.ADMIN_PASSCODE, SESSION_SECRET: process.env.SESSION_SECRET };
    cached = { ...createPublicHandlers({ db, env }), admin: createAdminHandlers({ db, env }) };
  }
  return cached;
}

// Wrap a handler picker so unexpected errors become a clean 500 (and never leak details).
export function route(pick) {
  return async (req, res) => {
    try {
      await pick(getHandlers())(req, res);
    } catch (err) {
      console.error(err);
      if (!res.writableEnded) send(res, 500, { error: "server_error" });
    }
  };
}
