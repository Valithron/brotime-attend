import { ApiError } from "./http.js";

const COOKIE_NAME = "brotime_edit";
const TOKEN_VERSION = "v2";
const TOKEN_PREFIX = "brotime-edit:v2:";
const COOKIE_MAX_AGE = 31536000; // 1 year

const encoder = new TextEncoder();

export function configuredPin(env) {
  return typeof env?.EDIT_PIN === "string" ? env.EDIT_PIN.trim() : "";
}

export function isPinEnabled(env) {
  return configuredPin(env).length > 0;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  if (typeof crypto?.subtle?.timingSafeEqual === "function") {
    return crypto.subtle.timingSafeEqual(a, b);
  }
  const va = new Uint8Array(a);
  const vb = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < va.length; i++) diff |= va[i] ^ vb[i];
  return diff === 0;
}

export async function verifySecret(provided, expected) {
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(String(provided || ""))),
    crypto.subtle.digest("SHA-256", encoder.encode(String(expected || "")))
  ]);
  return timingSafeEqualBytes(providedHash, expectedHash);
}

async function signTokenPayload(nonce, exp, pin) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(pin),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(`${TOKEN_PREFIX}${nonce}:${exp}`));
  return toHex(sig);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 1) continue;
    const name = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[name] = val;
  }
  return out;
}

export async function createEditCookie(request, env, { nowSec = Math.floor(Date.now() / 1000), maxAge = COOKIE_MAX_AGE } = {}) {
  const pin = configuredPin(env);
  const nonceBytes = new Uint8Array(16);
  crypto.getRandomValues(nonceBytes);
  const nonce = toHex(nonceBytes);
  const exp = Math.floor(nowSec) + Math.floor(maxAge);
  const sig = await signTokenPayload(nonce, exp, pin);
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=${TOKEN_VERSION}.${nonce}.${exp}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge)}${secure}`;
}

export function clearEditCookie(request) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function hasValidEditSession(request, env, nowSec = Math.floor(Date.now() / 1000)) {
  const pin = configuredPin(env);
  if (!pin) return true;
  const cookies = parseCookies(request.headers.get("cookie"));
  const raw = cookies[COOKIE_NAME];
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 4) return false;
  const [version, nonce, expRaw, sig] = parts;
  if (version !== TOKEN_VERSION || !/^[a-f0-9]{32}$/.test(nonce) || !/^\d{9,12}$/.test(expRaw) || !/^[a-f0-9]{64}$/.test(sig)) {
    return false;
  }
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= nowSec) return false;
  const expected = await signTokenPayload(nonce, exp, pin);
  return verifySecret(sig, expected);
}

export async function requireEditAccess(request, env) {
  if (!isPinEnabled(env)) return;
  if (!(await hasValidEditSession(request, env))) {
    throw new ApiError(401, "Enter the BroTime PIN to make changes.");
  }
}
