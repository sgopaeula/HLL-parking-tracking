import test from "node:test";
import assert from "node:assert/strict";
import { rateLimit, signToken, verifyToken, hashCode, checkCode, getCookie, setCookie, safeEqual } from "../api/_lib/security.js";

test("rateLimit allows 10 then blocks, then allows after the window", () => {
  const k = "ip-a";
  const t0 = 1_000_000;
  for (let i = 0; i < 10; i++) assert.equal(rateLimit(k, 10, 600000, t0 + i), true, `call ${i + 1}`);
  assert.equal(rateLimit(k, 10, 600000, t0 + 11), false);
  assert.equal(rateLimit(k, 10, 600000, t0 + 600001 + 10), true);
});

test("rateLimit keeps separate keys separate", () => {
  for (let i = 0; i < 10; i++) rateLimit("x", 10, 1000, 5000);
  assert.equal(rateLimit("x", 10, 1000, 5001), false);
  assert.equal(rateLimit("y", 10, 1000, 5001), true);
});

test("signToken / verifyToken round trip, tamper and wrong secret fail", () => {
  const t = signToken("admin:123", "s3cret");
  assert.equal(verifyToken(t, "s3cret"), "admin:123");
  assert.equal(verifyToken(t, "other"), null);
  assert.equal(verifyToken(t.slice(0, -2) + "xx", "s3cret"), null);
  assert.equal(verifyToken("garbage", "s3cret"), null);
  assert.equal(verifyToken("", "s3cret"), null);
  assert.equal(verifyToken(undefined, "s3cret"), null);
});

test("hashCode / checkCode", () => {
  const h = hashCode("office-code");
  assert.notEqual(h, "office-code");
  assert.equal(checkCode("office-code", h), true);
  assert.equal(checkCode("office-cod", h), false);
  assert.equal(checkCode("x", "not-a-hash"), false);
  assert.equal(checkCode("x", null), false);
});

test("safeEqual compares strings in constant-time style, tolerates length mismatch", () => {
  assert.equal(safeEqual("abc", "abc"), true);
  assert.equal(safeEqual("abc", "abd"), false);
  assert.equal(safeEqual("abc", "abcd"), false);
  assert.equal(safeEqual(undefined, "abc"), false);
});

test("cookies: parse and set with safe attributes", () => {
  const req = { headers: { cookie: "a=1; admin=tok%3Den; b=2" } };
  assert.equal(getCookie(req, "admin"), "tok=en");
  assert.equal(getCookie(req, "nope"), null);
  assert.equal(getCookie({ headers: {} }, "a"), null);
  const headers = {};
  const res = { setHeader: (k, v) => (headers[k] = v) };
  setCookie(res, "admin", "tok=en", { maxAgeSec: 60 });
  assert.match(headers["Set-Cookie"], /^admin=tok%3Den;/);
  for (const part of ["HttpOnly", "Secure", "SameSite=Lax", "Max-Age=60", "Path=/"]) {
    assert.ok(headers["Set-Cookie"].includes(part), part);
  }
});
