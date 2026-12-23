import test from "node:test";
import assert from "node:assert/strict";
import { makeTestDb, call, cookieFrom, ENV, car } from "./helpers.js";
import { createAdminHandlers } from "../api/_lib/admin-handlers.js";
import { createPublicHandlers } from "../api/_lib/handlers.js";

let n = 0;
const ip = () => `10.1.0.${++n}`;

async function setup(env = ENV) {
  const { db } = await makeTestDb();
  const a = createAdminHandlers({ db, env, now: () => Date.now() });
  const pub = createPublicHandlers({ db, env, now: () => Date.now() });
  return { db, a, pub };
}
async function login(a) {
  const r = await call(a.login, { method: "POST", body: { passcode: ENV.ADMIN_PASSCODE }, ip: ip() });
  assert.equal(r.status, 200);
  return { cookie: cookieFrom(r) };
}

test("every admin route is 401 without a cookie and with a tampered one", async () => {
  const { a } = await setup();
  const routes = [
    [a.cars, "GET"], [a.cars, "PATCH"], [a.cars, "DELETE"], [a.restore, "POST"], [a.exportCsv, "GET"],
    [a.settings, "GET"], [a.settings, "PUT"],
  ];
  for (const [h, method] of routes) {
    assert.equal((await call(h, { method, ip: ip() })).status, 401, `${method} no cookie`);
    assert.equal((await call(h, { method, headers: { cookie: "hll_admin=forged.value" }, ip: ip() })).status, 401, `${method} forged`);
  }
});

test("login: right passcode sets cookie; wrong 401; unset env never logs in; 11th try 429", async () => {
  const { a } = await setup();
  assert.equal((await call(a.login, { method: "POST", body: { passcode: "nope" }, ip: ip() })).status, 401);
  assert.equal((await call(a.login, { method: "POST", body: { passcode: ENV.ADMIN_PASSCODE }, ip: ip() })).status, 200);
  const { a: a2 } = await setup({ ADMIN_PASSCODE: "", SESSION_SECRET: "x" });
  assert.equal((await call(a2.login, { method: "POST", body: { passcode: "" }, ip: ip() })).status, 401);
  const same = ip();
  let last;
  for (let i = 0; i < 11; i++) last = await call(a.login, { method: "POST", body: { passcode: "bad" }, ip: same });
  assert.equal(last.status, 429);
});

test("logout clears the admin cookie", async () => {
  const { a } = await setup();
  const out = await call(a.logout, { method: "POST", ip: ip() });
  assert.equal(out.status, 200);
  assert.match(out.headers["Set-Cookie"], /^hll_admin=;/);
  assert.match(out.headers["Set-Cookie"], /Max-Age=0/);
});

test("an access-code cookie is not an admin cookie", async () => {
  const { db, a, pub } = await setup();
  await db.setSetting("access_code_enabled", "true");
  const { hashCode } = await import("../api/_lib/security.js");
  await db.setSetting("access_code_hash", hashCode("office"));
  const acc = cookieFrom(await call(pub.access, { method: "POST", body: { code: "office" }, ip: ip() }));
  assert.equal((await call(a.cars, { headers: { cookie: acc }, ip: ip() })).status, 401);
});

test("list shows removed entries too; PATCH edits with validation; plate conflict 409", async () => {
  const { db, a } = await setup();
  const { cookie } = await login(a);
  const one = await db.addCar(car());
  const two = await db.addCar(car({ plate: "SKX8821L", firstName: "Priya" }));
  await db.removeCarByPlate("SKX8821L");
  const list = (await call(a.cars, { headers: { cookie }, ip: ip() })).body.cars;
  assert.equal(list.length, 2);
  assert.ok(list.find((c) => c.plate === "SKX8821L").removedAt);

  const edit = await call(a.cars, { method: "PATCH", headers: { cookie }, ip: ip(),
    body: { id: one.id, firstName: "Ahmad B", plate: "sba 1234 z", color: "Red", phone: "81234567" } });
  assert.equal(edit.status, 200);
  assert.equal(edit.body.car.firstName, "Ahmad B");
  assert.equal(edit.body.car.phone, "81234567");

  const bad = await call(a.cars, { method: "PATCH", headers: { cookie }, ip: ip(),
    body: { id: one.id, firstName: "X", plate: "SBA1", color: "Red", phone: "123" } });
  assert.equal(bad.status, 400);

  await db.addCar(car({ plate: "SGP5566A" }));
  const clash = await call(a.cars, { method: "PATCH", headers: { cookie }, ip: ip(),
    body: { id: one.id, firstName: "Ahmad B", plate: "SGP5566A", color: "Red", phone: "81234567" } });
  assert.equal(clash.status, 409);
  void two;
});

test("DELETE soft-removes by default and hard-deletes with hard=1", async () => {
  const { db, a } = await setup();
  const { cookie } = await login(a);
  const c = await db.addCar(car());
  assert.equal((await call(a.cars, { method: "DELETE", query: { id: String(c.id) }, headers: { cookie }, ip: ip() })).status, 200);
  assert.equal((await db.listAll()).length, 1);
  assert.ok((await db.listAll())[0].removedAt);
  assert.equal((await call(a.cars, { method: "DELETE", query: { id: String(c.id), hard: "1" }, headers: { cookie }, ip: ip() })).status, 200);
  assert.equal((await db.listAll()).length, 0);
  assert.equal((await call(a.cars, { method: "DELETE", query: { id: "abc" }, headers: { cookie }, ip: ip() })).status, 400);
});

test("restore works, and conflicts (409) when another active entry has the plate", async () => {
  const { db, a } = await setup();
  const { cookie } = await login(a);
  const c = await db.addCar(car());
  await db.removeCarByPlate("SBA1234Z");
  assert.equal((await call(a.restore, { method: "POST", body: { id: c.id }, headers: { cookie }, ip: ip() })).status, 200);
  await db.removeCarByPlate("SBA1234Z");
  await db.addCar(car({ firstName: "Second" }));
  assert.equal((await call(a.restore, { method: "POST", body: { id: c.id }, headers: { cookie }, ip: ip() })).status, 409);
});

test("CSV export neutralizes spreadsheet formulas and quotes commas/quotes", async () => {
  const { db, a } = await setup();
  const { cookie } = await login(a);
  await db.addCar(car({ firstName: "=1+1" }));
  await db.addCar(car({ plate: "SKX8821L", firstName: 'Lee, "JJ"' }));
  const r = await call(a.exportCsv, { headers: { cookie }, ip: ip() });
  assert.equal(r.status, 200);
  assert.match(r.headers["Content-Type"], /text\/csv/);
  assert.ok(r.raw.startsWith("id,first_name,plate,color,phone,created_at,removed_at,consented_at\n"));
  assert.ok(r.raw.includes("'=1+1"));
  assert.ok(r.raw.includes('"Lee, ""JJ"""'));
});

test("settings: never echo code/hash; enabling needs 4+ chars; on gates search, off opens it", async () => {
  const { a, pub } = await setup();
  const { cookie } = await login(a);
  const get = await call(a.settings, { headers: { cookie }, ip: ip() });
  assert.deepEqual(get.body, { accessCodeEnabled: false });

  const short = await call(a.settings, { method: "PUT", body: { accessCodeEnabled: true, accessCode: "ab" }, headers: { cookie }, ip: ip() });
  assert.equal(short.status, 400);
  const none = await call(a.settings, { method: "PUT", body: { accessCodeEnabled: true }, headers: { cookie }, ip: ip() });
  assert.equal(none.status, 400);

  const on = await call(a.settings, { method: "PUT", body: { accessCodeEnabled: true, accessCode: "office1" }, headers: { cookie }, ip: ip() });
  assert.equal(on.status, 200);
  assert.deepEqual(on.body, { accessCodeEnabled: true });
  assert.ok(!on.raw.includes("office1"));
  assert.equal((await call(pub.search, { query: { q: "a" }, ip: ip() })).status, 401);

  const off = await call(a.settings, { method: "PUT", body: { accessCodeEnabled: false }, headers: { cookie }, ip: ip() });
  assert.deepEqual(off.body, { accessCodeEnabled: false });
  assert.equal((await call(pub.search, { query: { q: "a" }, ip: ip() })).status, 200);

  // switching back on without retyping the code reuses the saved one
  const again = await call(a.settings, { method: "PUT", body: { accessCodeEnabled: true }, headers: { cookie }, ip: ip() });
  assert.equal(again.status, 200);
});

test("admin list and CSV include when each entry consented", async () => {
  const { db, a } = await setup();
  const { cookie } = await login(a);
  const when = new Date("2026-12-23T01:02:03.000Z");
  await db.addCar(car(), when);
  const list = (await call(a.cars, { headers: { cookie }, ip: ip() })).body.cars;
  assert.equal(new Date(list[0].consentedAt).toISOString(), when.toISOString());
  const csv = (await call(a.exportCsv, { headers: { cookie }, ip: ip() })).raw;
  assert.ok(csv.includes("2026-12-23T01:02:03.000Z"));
});
