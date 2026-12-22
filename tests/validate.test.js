import test from "node:test";
import assert from "node:assert/strict";
import {
  normalizePlate, isValidPlate, parsePhone, formatPhone, validateCar, escapeLike, COLORS,
} from "../api/_lib/validate.js";

test("normalizePlate strips spaces/dashes and uppercases", () => {
  assert.equal(normalizePlate("sba-1234 z"), "SBA1234Z");
  assert.equal(normalizePlate("  SBA 1234 Z "), "SBA1234Z");
});

test("isValidPlate wants 2-10 letters/digits", () => {
  assert.equal(isValidPlate("SBA1234Z"), true);
  assert.equal(isValidPlate("A"), false);
  assert.equal(isValidPlate("ABCDEFGHIJK"), false);
  assert.equal(isValidPlate("SBA!234"), false);
});

test("parsePhone accepts SG handphones in common formats", () => {
  assert.equal(parsePhone("+65 9123 4567"), "91234567");
  assert.equal(parsePhone("9123-4567"), "91234567");
  assert.equal(parsePhone("81234567"), "81234567");
});

test("parsePhone rejects other numbers", () => {
  assert.equal(parsePhone("71234567"), null);
  assert.equal(parsePhone("1234"), null);
  assert.equal(parsePhone("912345678"), null);
  assert.equal(parsePhone(""), null);
  assert.equal(parsePhone(undefined), null);
});

test("formatPhone groups 4+4", () => {
  assert.equal(formatPhone("91234567"), "9123 4567");
});

test("validateCar returns normalized value when ok", () => {
  const r = validateCar({ firstName: " Ahmad ", plate: "sba 1234 z", color: "White", phone: "+65 9123 4567" });
  assert.deepEqual(r, { ok: true, value: { firstName: "Ahmad", plate: "SBA1234Z", color: "White", phone: "91234567" } });
});

test("validateCar flags each bad field", () => {
  const r = validateCar({ firstName: "12345", plate: "!", color: "", phone: "1" });
  assert.equal(r.ok, false);
  assert.deepEqual(Object.keys(r.errors).sort(), ["color", "firstName", "phone", "plate"]);
});

test("validateCar rejects a 41-char first name and accepts 40", () => {
  const base = { plate: "SBA1", color: "Red", phone: "91234567" };
  assert.equal(validateCar({ ...base, firstName: "a".repeat(41) }).ok, false);
  assert.equal(validateCar({ ...base, firstName: "a".repeat(40) }).ok, true);
});

test("validateCar: Other color is free text up to 20 chars", () => {
  const base = { firstName: "Bo", plate: "SBA1", phone: "91234567" };
  assert.equal(validateCar({ ...base, color: "Other", otherColor: "Teal" }).value.color, "Teal");
  assert.equal(validateCar({ ...base, color: "Other", otherColor: "" }).ok, false);
  assert.equal(validateCar({ ...base, color: "Other", otherColor: "x".repeat(21) }).ok, false);
  assert.equal(validateCar({ ...base, color: "Plaid" }).ok, false);
});

test("validateCar tolerates non-object and non-string input", () => {
  assert.equal(validateCar(null).ok, false);
  assert.equal(validateCar({ firstName: 5, plate: {}, color: [], phone: 91234567 }).ok, false);
});

test("COLORS has no Grey and ends with Other", () => {
  assert.equal(COLORS.includes("Grey"), false);
  assert.equal(COLORS.at(-1), "Other");
});

test("escapeLike escapes backslash, percent, underscore", () => {
  assert.equal(escapeLike("50%_x\\"), "50\\%\\_x\\\\");
});
