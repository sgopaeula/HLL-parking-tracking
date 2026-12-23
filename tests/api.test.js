import test from "node:test";
import assert from "node:assert/strict";
import { makeTestDb, call, cookieFrom, ENV, car } from "./helpers.js";
import { createPublicHandlers } from "../api/_lib/handlers.js";
import { hashCode } from "../api/_lib/security.js";

async function setup() {
  const { db } = await makeTestDb();
  const h = createPublicHandlers({ db, env: ENV, now: () => Date.now() });
  return { db, h };
}
const body = (over = {}) => ({ firstName: "Ahmad", plate: "SBA 1234 Z", color: "White", phone: "+65 9123 4567", consent: true, ...over });
let n = 0;
const ip = () => `10.0.0.${++n}`; // each test gets its own IP so rate limits never collide

test("register then search returns the car, without internal fields", async () => {
  const { h } = await setup();
  const addr = ip();
  const r = await call(h.register, { method: "POST", body: body(), ip: addr });
  assert.equal(r.status, 201);
  const s = await call(h.search, { query: { q: "sba-12" }, ip: addr });
  assert.equal(s.status, 200);
  assert.deepEqual(s.body.cars, [{ firstName: "Ahmad", plate: "SBA1234Z", color: "White", phone: "91234567" }]);
});

test("register: invalid phone -> 400 with errors.phone; non-POST -> 405", async () => {
  const { h } = await setup();
  const r = await call(h.register, { method: "POST", body: body({ phone: "71234567" }), ip: ip() });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.phone);
  assert.equal((await call(h.register, { method: "GET", ip: ip() })).status, 405);
});

test("register: body as a JSON string or garbage does not crash", async () => {
  const { h } = await setup();
  const ok = await call(h.register, { method: "POST", body: JSON.stringify(body()), ip: ip() });
  assert.equal(ok.status, 201);
  assert.equal((await call(h.register, { method: "POST", body: "{nope", ip: ip() })).status, 400);
  assert.equal((await call(h.register, { method: "POST", body: undefined, ip: ip() })).status, 400);
});

test("register: same plate in another format conflicts (409), also when sent together", async () => {
  const { h } = await setup();
  const a = ip();
  await call(h.register, { method: "POST", body: body(), ip: a });
  const dup = await call(h.register, { method: "POST", body: body({ plate: "sba1234z" }), ip: a });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error, "plate_taken");
  const both = await Promise.all([
    call(h.register, { method: "POST", body: body({ plate: "SKX8821L" }), ip: ip() }),
    call(h.register, { method: "POST", body: body({ plate: "skx 8821 l" }), ip: ip() }),
  ]);
  assert.deepEqual(both.map((r) => r.status).sort(), [201, 409]);
});

test("search: empty query -> no cars; first name with HTML is returned verbatim as text", async () => {
  const { h } = await setup();
  const a = ip();
  const xss = "<img src=x onerror=alert(1)>";
  await call(h.register, { method: "POST", body: body({ firstName: xss }), ip: a });
  assert.deepEqual((await call(h.search, { query: { q: "" }, ip: a })).body, { cars: [] });
  assert.deepEqual((await call(h.search, { query: {}, ip: a })).body, { cars: [] });
  assert.equal((await call(h.search, { query: { q: "sba" }, ip: a })).body.cars[0].firstName, xss);
});

test("search: huge or odd queries are safe", async () => {
  const { h } = await setup();
  for (const q of ["%", "_", "x".repeat(5000), "'; DROP TABLE cars;--", ["a", "b"]]) {
    const r = await call(h.search, { query: { q }, ip: ip() });
    assert.equal(r.status, 200);
    assert.ok(Array.isArray(r.body.cars));
  }
});

test("remove: by plate in any format; second time 404; re-register works", async () => {
  const { h } = await setup();
  const a = ip();
  await call(h.register, { method: "POST", body: body(), ip: a });
  assert.equal((await call(h.remove, { method: "POST", body: { plate: "sba 1234-z" }, ip: a })).body.removed, true);
  assert.equal((await call(h.remove, { method: "POST", body: { plate: "SBA1234Z" }, ip: a })).status, 404);
  assert.equal((await call(h.register, { method: "POST", body: body(), ip: a })).status, 201);
});

test("remove: empty plate -> 400", async () => {
  const { h } = await setup();
  assert.equal((await call(h.remove, { method: "POST", body: { plate: " " }, ip: ip() })).status, 400);
});

test("rate limit: the 11th wrong access code from one IP gets 429", async () => {
  const { db, h } = await setup();
  await db.setSetting("access_code_enabled", "true");
  await db.setSetting("access_code_hash", hashCode("office"));
  const a = ip();
  let last;
  for (let i = 0; i < 11; i++) last = await call(h.access, { method: "POST", body: { code: "wrong" }, ip: a });
  assert.equal(last.status, 429);
});

test("access code ON: search/register/remove are 401 and leak no car data until the code is entered", async () => {
  const { db, h } = await setup();
  const a = ip();
  await call(h.register, { method: "POST", body: body(), ip: a });
  await db.setSetting("access_code_enabled", "true");
  await db.setSetting("access_code_hash", hashCode("office"));

  const blocked = await call(h.search, { query: { q: "sba" }, ip: a });
  assert.equal(blocked.status, 401);
  assert.equal(blocked.body.error, "access_code_required");
  assert.ok(!blocked.raw.includes("SBA1234Z"));
  assert.ok(!blocked.raw.includes("91234567"));
  assert.equal((await call(h.register, { method: "POST", body: body({ plate: "SKX8821L" }), ip: a })).status, 401);
  assert.equal((await call(h.remove, { method: "POST", body: { plate: "SBA1234Z" }, ip: a })).status, 401);

  assert.equal((await call(h.access, { method: "POST", body: { code: "nope" }, ip: a })).status, 401);
  const ok = await call(h.access, { method: "POST", body: { code: "office" }, ip: a });
  assert.equal(ok.status, 200);
  const cookie = cookieFrom(ok);
  const pass = await call(h.search, { query: { q: "sba" }, headers: { cookie }, ip: a });
  assert.equal(pass.status, 200);
  assert.equal(pass.body.cars.length, 1);
});

test("access code: a forged or expired cookie does not pass", async () => {
  const { db, h } = await setup();
  await db.setSetting("access_code_enabled", "true");
  await db.setSetting("access_code_hash", hashCode("office"));
  const forged = await call(h.search, { query: { q: "a" }, headers: { cookie: "hll_access=abc.def" }, ip: ip() });
  assert.equal(forged.status, 401);
  // expired: log in "13 hours ago", then ask "now"
  const past = Date.now() - 13 * 3600 * 1000;
  const old = createPublicHandlers({ db, env: ENV, now: () => past });
  const cookie = cookieFrom(await call(old.access, { method: "POST", body: { code: "office" }, ip: ip() }));
  assert.equal((await call(h.search, { query: { q: "a" }, headers: { cookie }, ip: ip() })).status, 401);
});

test("access endpoint when code is OFF returns 200 (nothing to enter)", async () => {
  const { h } = await setup();
  assert.equal((await call(h.access, { method: "POST", body: { code: "x" }, ip: ip() })).status, 200);
});

test("GET /api/status-style info: access handler GET reports whether a code is required", async () => {
  const { db, h } = await setup();
  assert.deepEqual((await call(h.access, { method: "GET", ip: ip() })).body, { required: false, ok: true });
  await db.setSetting("access_code_enabled", "true");
  await db.setSetting("access_code_hash", hashCode("office"));
  assert.deepEqual((await call(h.access, { method: "GET", ip: ip() })).body, { required: true, ok: false });
});

test("register without consent is refused and nothing is saved", async () => {
  const { db, h } = await setup();
  for (const consent of [undefined, false, "true", 1, null]) {
    const r = await call(h.register, { method: "POST", body: body({ consent }), ip: ip() });
    assert.equal(r.status, 400, `consent=${String(consent)}`);
    assert.equal(r.body.error, "consent_required");
  }
  assert.equal((await db.listAll()).length, 0);
});

test("register with consent stores the consent time (now)", async () => {
  const { db, h } = await setup();
  const before = Date.now();
  assert.equal((await call(h.register, { method: "POST", body: body(), ip: ip() })).status, 201);
  const [row] = await db.listAll();
  const at = new Date(row.consentedAt).getTime();
  assert.ok(at >= before - 1000 && at <= Date.now() + 1000, "consentedAt is about now");
});

test("field errors are reported before the consent check", async () => {
  const { h } = await setup();
  const r = await call(h.register, { method: "POST", body: body({ phone: "1", consent: false }), ip: ip() });
  assert.equal(r.status, 400);
  assert.ok(r.body.errors.phone);
});
