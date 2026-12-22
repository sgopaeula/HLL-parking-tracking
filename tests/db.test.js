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
