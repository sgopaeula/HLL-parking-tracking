import test from "node:test";
import assert from "node:assert/strict";
import { makeTestDb, car } from "./helpers.js";

test("add then search by plate fragment (case/space insensitive) and by color", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  await db.addCar(car({ firstName: "Sarah", plate: "SLM2290C", color: "Black" }));
  assert.deepEqual((await db.searchCars("sba 12")).map((c) => c.plate), ["SBA1234Z"]);
  assert.deepEqual((await db.searchCars("WHITE")).map((c) => c.firstName), ["Ahmad"]);
  const [c] = await db.searchCars("sba1234z");
  assert.deepEqual(
    { firstName: c.firstName, plate: c.plate, color: c.color, phone: c.phone },
    car(),
  );
});

test("empty and wildcard-only searches return nothing", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  for (const q of ["", "   ", "%", "_", "%%", "\\"]) assert.deepEqual(await db.searchCars(q), [], q);
});

test("wildcards inside a color query are literal", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  assert.deepEqual(await db.searchCars("wh%e"), []);
  assert.deepEqual(await db.searchCars("wh_te"), []);
});

test("quotes in the query do not break or inject", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  assert.deepEqual(await db.searchCars("'; DROP TABLE cars; --"), []);
  assert.equal((await db.listAll()).length, 1);
});

test("duplicate active plate throws DUPLICATE_PLATE; concurrent adds yield one winner", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  await assert.rejects(db.addCar(car({ firstName: "Other" })), { code: "DUPLICATE_PLATE" });
  const results = await Promise.allSettled([
    db.addCar(car({ plate: "SKX8821L" })),
    db.addCar(car({ plate: "SKX8821L" })),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal(results.find((r) => r.status === "rejected").reason.code, "DUPLICATE_PLATE");
});

test("remove hides from search, keeps in listAll, and plate can be registered again", async () => {
  const { db } = await makeTestDb();
  await db.addCar(car());
  assert.equal(await db.removeCarByPlate("SBA1234Z"), true);
  assert.equal(await db.removeCarByPlate("SBA1234Z"), false);
  assert.deepEqual(await db.searchCars("sba"), []);
  const all = await db.listAll();
  assert.equal(all.length, 1);
  assert.ok(all[0].removedAt);
  await db.addCar(car({ firstName: "New Owner" }));
  assert.deepEqual((await db.searchCars("sba")).map((c) => c.firstName), ["New Owner"]);
});

test("search caps at 20 and puts an exact plate first", async () => {
  const { db } = await makeTestDb();
  for (let i = 0; i < 25; i++) await db.addCar(car({ plate: `SAA${1000 + i}A` }));
  await db.addCar(car({ plate: "SAA1" }));
  const r = await db.searchCars("saa1");
  assert.equal(r.length, 20);
  assert.equal(r[0].plate, "SAA1");
});

test("updateCar, restoreCar (conflict), hardDeleteCar", async () => {
  const { db } = await makeTestDb();
  const a = await db.addCar(car());
  const upd = await db.updateCar(a.id, { firstName: "Ahmad B", color: "Red" });
  assert.equal(upd.firstName, "Ahmad B");
  assert.equal(upd.color, "Red");
  assert.equal(upd.plate, "SBA1234Z");
  await db.removeCarByPlate("SBA1234Z");
  await db.addCar(car({ firstName: "Second" }));
  await assert.rejects(db.restoreCar(a.id), { code: "DUPLICATE_PLATE" });
  await db.hardDeleteCar(a.id);
  assert.equal((await db.listAll()).length, 1);
});

test("settings round-trip", async () => {
  const { db } = await makeTestDb();
  assert.equal(await db.getSetting("access_code_enabled"), null);
  await db.setSetting("access_code_enabled", "true");
  await db.setSetting("access_code_enabled", "false");
  assert.equal(await db.getSetting("access_code_enabled"), "false");
});

test("addCar stores consentedAt (given time, or now by default)", async () => {
  const { db } = await makeTestDb();
  const when = new Date("2026-12-23T01:02:03.000Z");
  await db.addCar(car({ plate: "SBA1" }), when);
  await db.addCar(car({ plate: "SBA2" }));
  const all = await db.listAll();
  const a = all.find((c) => c.plate === "SBA1");
  const b = all.find((c) => c.plate === "SBA2");
  assert.equal(new Date(a.consentedAt).toISOString(), when.toISOString());
  assert.ok(Math.abs(new Date(b.consentedAt).getTime() - Date.now()) < 5000);
});

test("an existing database without consented_at is upgraded automatically", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const { createDb } = await import("../api/_lib/db.js");
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE cars (id SERIAL PRIMARY KEY, first_name TEXT NOT NULL, plate TEXT NOT NULL, color TEXT NOT NULL,
      phone TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(), removed_at TIMESTAMPTZ);
    CREATE UNIQUE INDEX cars_active_plate_idx ON cars (plate) WHERE removed_at IS NULL;
    CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    INSERT INTO cars (first_name, plate, color, phone) VALUES ('Old', 'OLD1', 'Red', '91110000');`);
  const db = createDb(async (t, p = []) => (await pg.query(t, p)).rows);
  const before = await db.listAll(); // first call must upgrade, not crash
  assert.equal(before[0].consentedAt, null);
  await db.addCar(car({ plate: "NEW1" }));
  const after = await db.listAll();
  assert.equal(after.find((c) => c.plate === "NEW1").consentedAt !== null, true);
  assert.equal((await createDb(async (t, p = []) => (await pg.query(t, p)).rows).listAll()).length, 2); // re-running is harmless
});
