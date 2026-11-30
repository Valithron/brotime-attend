import { ApiError } from "./http.js";

const COOKIE_NAME = "brotime_edit";
const TOKEN_VERSION = "v2";
const TOKEN_PREFIX = "brotime-edit:v2:";
const COOKIE_MAX_AGE = 31536000; // 1 year

const DISCORD_SESSION_COOKIE = "brotime_session";
const DISCORD_SESSION_VERSION = "v1";
const DISCORD_SESSION_PREFIX = "brotime-discord-session:v1:";
const DISCORD_SESSION_MAX_AGE = 7776000; // 90 days

const OAUTH_STATE_COOKIE = "brotime_oauth_state";
const OAUTH_STATE_VERSION = "v1";
const OAUTH_STATE_PREFIX = "brotime-oauth-state:v1:";
const OAUTH_STATE_MAX_AGE = 600; // 10 minutes

const encoder = new TextEncoder();

export function configuredPin(env) {
  return typeof env?.EDIT_PIN === "string" ? env.EDIT_PIN.trim() : "";
}

export function isPinEnabled(env) {
  return configuredPin(env).length > 0;
}

export function configuredDiscordClientId(env) {
  return typeof env?.DISCORD_CLIENT_ID === "string" ? env.DISCORD_CLIENT_ID.trim() : "";
}

export function configuredDiscordClientSecret(env) {
  return typeof env?.DISCORD_CLIENT_SECRET === "string" ? env.DISCORD_CLIENT_SECRET.trim() : "";
}

export function configuredSessionSecret(env) {
  const dedicated = typeof env?.SESSION_SECRET === "string" ? env.SESSION_SECRET.trim() : "";
  if (dedicated) return dedicated;
  return configuredDiscordClientSecret(env);
}

export function allowedDiscordIds(env) {
  const raw = typeof env?.ALLOWED_DISCORD_IDS === "string" ? env.ALLOWED_DISCORD_IDS : "";
  const ids = new Set();
  for (const part of raw.split(/[\s,;]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const candidate = trimmed.includes(":") ? trimmed.slice(trimmed.lastIndexOf(":") + 1).trim() : trimmed;
    if (/^\d{15,22}$/.test(candidate)) ids.add(candidate);
  }
  return ids;
}

export function discordAuthConfigState(env) {
  const clientId = configuredDiscordClientId(env);
  const clientSecret = configuredDiscordClientSecret(env);
  const allowedRaw = typeof env?.ALLOWED_DISCORD_IDS === "string" ? env.ALLOWED_DISCORD_IDS.trim() : "";
  const ids = allowedDiscordIds(env);
  if (!clientId && !clientSecret && !allowedRaw) return "disabled";
  if (clientId && clientSecret && ids.size > 0 && configuredSessionSecret(env)) return "enabled";
  return "misconfigured";
}

export function isDiscordAuthEnabled(env) {
  return discordAuthConfigState(env) !== "disabled";
}

export function discordRedirectUri(request) {
  return `${new URL(request.url).origin}/api/auth/discord/callback`;
}

function toHex(buffer) {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function randomNonceHex() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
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

async function hmacHex(secret, message) {
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, encoder.encode(message));
  return toHex(sig);
}

async function signTokenPayload(nonce, exp, pin) {
  return hmacHex(pin, `${TOKEN_PREFIX}${nonce}:${exp}`);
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

function cookieSecuritySuffix(request) {
  return new URL(request.url).protocol === "https:" ? "; Secure" : "";
}

export async function createEditCookie(request, env, { nowSec = Math.floor(Date.now() / 1000), maxAge = COOKIE_MAX_AGE } = {}) {
  const pin = configuredPin(env);
  const nonce = randomNonceHex();
  const exp = Math.floor(nowSec) + Math.floor(maxAge);
  const sig = await signTokenPayload(nonce, exp, pin);
  return `${COOKIE_NAME}=${TOKEN_VERSION}.${nonce}.${exp}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge)}${cookieSecuritySuffix(request)}`;
}

export function clearEditCookie(request) {
  return `${COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecuritySuffix(request)}`;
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

export async function createOAuthStateCookie(request, env, { nowSec = Math.floor(Date.now() / 1000), maxAge = OAUTH_STATE_MAX_AGE } = {}) {
  const secret = configuredSessionSecret(env);
  const nonce = randomNonceHex();
  const exp = Math.floor(nowSec) + Math.floor(maxAge);
  const sig = await hmacHex(secret, `${OAUTH_STATE_PREFIX}${nonce}:${exp}`);
  const cookie = `${OAUTH_STATE_COOKIE}=${OAUTH_STATE_VERSION}.${nonce}.${exp}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge)}${cookieSecuritySuffix(request)}`;
  return { state: nonce, cookie };
}

export function clearOAuthStateCookie(request) {
  return `${OAUTH_STATE_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecuritySuffix(request)}`;
}

export async function verifyOAuthStateCookie(request, env, providedState, nowSec = Math.floor(Date.now() / 1000)) {
  const secret = configuredSessionSecret(env);
  if (!secret || typeof providedState !== "string" || !/^[a-f0-9]{32}$/.test(providedState)) return false;
  const cookies = parseCookies(request.headers.get("cookie"));
  const raw = cookies[OAUTH_STATE_COOKIE];
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 4) return false;
  const [version, nonce, expRaw, sig] = parts;
  if (version !== OAUTH_STATE_VERSION || !/^[a-f0-9]{32}$/.test(nonce) || !/^\d{9,12}$/.test(expRaw) || !/^[a-f0-9]{64}$/.test(sig)) {
    return false;
  }
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= nowSec) return false;
  const expected = await hmacHex(secret, `${OAUTH_STATE_PREFIX}${nonce}:${exp}`);
  const [sigOk, stateOk] = await Promise.all([
    verifySecret(sig, expected),
    verifySecret(providedState, nonce)
  ]);
  return sigOk && stateOk;
}

export async function createDiscordSessionCookie(request, env, discordId, { nowSec = Math.floor(Date.now() / 1000), maxAge = DISCORD_SESSION_MAX_AGE } = {}) {
  const secret = configuredSessionSecret(env);
  const id = String(discordId || "").trim();
  const nonce = randomNonceHex();
  const exp = Math.floor(nowSec) + Math.floor(maxAge);
  const sig = await hmacHex(secret, `${DISCORD_SESSION_PREFIX}${id}:${nonce}:${exp}`);
  return `${DISCORD_SESSION_COOKIE}=${DISCORD_SESSION_VERSION}.${id}.${nonce}.${exp}.${sig}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge)}${cookieSecuritySuffix(request)}`;
}

export function clearDiscordSessionCookie(request) {
  return `${DISCORD_SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${cookieSecuritySuffix(request)}`;
}

export async function getDiscordSession(request, env, nowSec = Math.floor(Date.now() / 1000)) {
  if (discordAuthConfigState(env) !== "enabled") return null;
  const secret = configuredSessionSecret(env);
  const allowed = allowedDiscordIds(env);
  const cookies = parseCookies(request.headers.get("cookie"));
  const raw = cookies[DISCORD_SESSION_COOKIE];
  if (!raw) return null;
  const parts = raw.split(".");
  if (parts.length !== 5) return null;
  const [version, discordId, nonce, expRaw, sig] = parts;
  if (
    version !== DISCORD_SESSION_VERSION ||
    !/^\d{15,22}$/.test(discordId) ||
    !/^[a-f0-9]{32}$/.test(nonce) ||
    !/^\d{9,12}$/.test(expRaw) ||
    !/^[a-f0-9]{64}$/.test(sig)
  ) {
    return null;
  }
  if (!allowed.has(discordId)) return null;
  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= nowSec) return null;
  const expected = await hmacHex(secret, `${DISCORD_SESSION_PREFIX}${discordId}:${nonce}:${exp}`);
  if (!(await verifySecret(sig, expected))) return null;
  return { discordId };
}

export async function requireDiscordAccess(request, env) {
  const state = discordAuthConfigState(env);
  if (state === "disabled") return null;
  if (state === "misconfigured") {
    throw new ApiError(503, "Discord login is partially configured. Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, and ALLOWED_DISCORD_IDS in Cloudflare Pages.");
  }
  const session = await getDiscordSession(request, env);
  if (!session) {
    const err = new ApiError(401, "Sign in with Discord to access BroTime Attendance.");
    err.authRequired = true;
    throw err;
  }
  return session;
}
