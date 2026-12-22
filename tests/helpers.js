// Test helper: in-memory Postgres (PGlite) loaded with schema.sql.
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { createDb } from "../api/_lib/db.js";

export async function makeTestDb() {
  const pg = new PGlite();
  await pg.exec(readFileSync(new URL("../schema.sql", import.meta.url), "utf8"));
  const query = async (text, params = []) => (await pg.query(text, params)).rows;
  return { db: createDb(query), query };
}

// Drive a (req, res) handler with fakes and collect the response.
export async function call(handler, { method = "GET", body, query = {}, headers = {}, ip = "9.9.9.9" } = {}) {
  const req = { method, body, query, headers: { "x-forwarded-for": ip, ...headers } };
  const out = { status: 200, headers: {}, body: null, raw: "" };
  const res = {
    statusCode: 200,
    setHeader(k, v) { out.headers[k] = v; },
    getHeader(k) { return out.headers[k]; },
    end(s) {
      out.status = this.statusCode;
      out.raw = s ?? "";
      try { out.body = JSON.parse(out.raw); } catch { out.body = out.raw; }
    },
  };
  await handler(req, res);
  return out;
}

// "name=value" pairs from a response's Set-Cookie, ready for a Cookie request header.
export function cookieFrom(out) {
  return [].concat(out.headers["Set-Cookie"] || []).map((c) => c.split(";")[0]).join("; ");
}

export const ENV = { ADMIN_PASSCODE: "letmein", SESSION_SECRET: "test-secret-value" };

export const car = (over = {}) => ({
  firstName: "Ahmad", plate: "SBA1234Z", color: "White", phone: "91234567", ...over,
});
