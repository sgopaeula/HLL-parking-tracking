// Rate limiting, signed tokens, code hashing and cookies. Uses only node:crypto.
import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

// ---- rate limiting (in memory per server instance: best effort on serverless) ----
const hits = new Map();

export function rateLimit(key, limit = 10, windowMs = 600000, now = Date.now()) {
  const recent = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) {
    hits.set(key, recent);
    return false;
  }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

// ---- comparisons ----
export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ha = createHmac("sha256", "cmp").update(a).digest();
  const hb = createHmac("sha256", "cmp").update(b).digest();
  return timingSafeEqual(ha, hb) && a.length === b.length;
}

// ---- signed tokens: "<payload-b64url>.<sig-b64url>" ----
const b64 = (s) => Buffer.from(s, "utf8").toString("base64url");
const sig = (data, secret) => createHmac("sha256", secret).update(data).digest("base64url");

export function signToken(payload, secret) {
  const p = b64(payload);
  return `${p}.${sig(p, secret)}`;
}

export function verifyToken(token, secret) {
  if (typeof token !== "string" || !secret) return null;
  const [p, s, ...rest] = token.split(".");
  if (!p || !s || rest.length) return null;
  if (!safeEqual(s, sig(p, secret))) return null;
  try {
    return Buffer.from(p, "base64url").toString("utf8");
  } catch {
    return null;
  }
}

// ---- code hashing (scrypt): "salt:hash" in hex ----
export function hashCode(code) {
  const salt = randomBytes(16);
  return `${salt.toString("hex")}:${scryptSync(String(code), salt, 32).toString("hex")}`;
}

export function checkCode(code, stored) {
  if (typeof stored !== "string" || !stored.includes(":")) return false;
  const [saltHex, hashHex] = stored.split(":");
  try {
    const expected = Buffer.from(hashHex, "hex");
    const actual = scryptSync(String(code), Buffer.from(saltHex, "hex"), expected.length || 32);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

// ---- cookies ----
export function getCookie(req, name) {
  const header = req && req.headers && req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) {
      try {
        return decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

export function setCookie(res, name, value, { maxAgeSec }) {
  const c = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Lax`;
  const prev = res.getHeader ? res.getHeader("Set-Cookie") : undefined;
  res.setHeader("Set-Cookie", prev ? [].concat(prev, c) : c);
}
