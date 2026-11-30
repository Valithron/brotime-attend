import { ApiError, json, readJson, requireSameOrigin } from "../_lib/http.js";
import { currentSeason, loadAppState, validDate, validateGathering } from "../_lib/db.js";
import {
  allowedDiscordIds,
  clearDiscordSessionCookie,
  clearEditCookie,
  clearOAuthStateCookie,
  configuredDiscordClientId,
  configuredDiscordClientSecret,
  configuredPin,
  createDiscordSessionCookie,
  createEditCookie,
  createOAuthStateCookie,
  discordAuthConfigState,
  discordRedirectUri,
  hasValidEditSession,
  isDiscordAuthEnabled,
  isPinEnabled,
  requireDiscordAccess,
  requireEditAccess,
  verifyOAuthStateCookie,
  verifySecret
} from "../_lib/auth.js";
import {
  configuredDailyForecastLimit,
  configuredGeminiKey,
  forecastGatheringWithGuard,
  isGeminiEnabled,
  validateForecastInput
} from "../_lib/gemini.js";

function redirectWithCookies(location, cookies = []) {
  const headers = new Headers({ location, "cache-control": "no-store" });
  for (const cookie of cookies) {
    if (cookie) headers.append("set-cookie", cookie);
  }
  return new Response(null, { status: 302, headers });
}

async function startDiscordLogin(request, env) {
  const state = discordAuthConfigState(env);
  if (state === "disabled") return redirectWithCookies("/");
  if (state === "misconfigured") {
    throw new ApiError(503, "Discord login is partially configured. Set DISCORD_CLIENT_ID, DISCORD_CLIENT_SECRET, and ALLOWED_DISCORD_IDS in Cloudflare Pages.");
  }
  const { state: nonce, cookie } = await createOAuthStateCookie(request, env);
  const authUrl = new URL("https://discord.com/oauth2/authorize");
  authUrl.searchParams.set("client_id", configuredDiscordClientId(env));
  authUrl.searchParams.set("response_type", "code");
  authUrl.searchParams.set("redirect_uri", discordRedirectUri(request));
  authUrl.searchParams.set("scope", "identify");
  authUrl.searchParams.set("state", nonce);
  return redirectWithCookies(authUrl.toString(), [cookie]);
}

async function finishDiscordLogin(request, env) {
  const clearState = clearOAuthStateCookie(request);
  if (discordAuthConfigState(env) !== "enabled") {
    return redirectWithCookies("/?auth=error", [clearState]);
  }
  const url = new URL(request.url);
  if (url.searchParams.get("error")) {
    return redirectWithCookies("/?auth=cancelled", [clearState]);
  }
  const code = (url.searchParams.get("code") || "").trim();
  const state = (url.searchParams.get("state") || "").trim();
  if (!code || !(await verifyOAuthStateCookie(request, env, state))) {
    return redirectWithCookies("/?auth=expired", [clearState]);
  }

  const fetchImpl = typeof env?._discordFetch === "function" ? env._discordFetch : (u, i) => fetch(u, i);
  try {
    const tokenBody = new URLSearchParams({
      client_id: configuredDiscordClientId(env),
      client_secret: configuredDiscordClientSecret(env),
      grant_type: "authorization_code",
      code,
      redirect_uri: discordRedirectUri(request)
    });
    const tokenRes = await fetchImpl("https://discord.com/api/v10/oauth2/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: tokenBody.toString()
    });
    const tokenData = await tokenRes.json().catch(() => null);
    if (!tokenRes.ok || !tokenData?.access_token) {
      return redirectWithCookies("/?auth=error", [clearState]);
    }

    const userRes = await fetchImpl("https://discord.com/api/v10/users/@me", {
      headers: { authorization: `Bearer ${tokenData.access_token}` }
    });
    const userData = await userRes.json().catch(() => null);
    const discordId = userData?.id ? String(userData.id).trim() : "";
    if (!userRes.ok || !/^\d{15,22}$/.test(discordId)) {
      return redirectWithCookies("/?auth=error", [clearState]);
    }

    if (!allowedDiscordIds(env).has(discordId)) {
      return redirectWithCookies("/?auth=denied", [clearState, clearDiscordSessionCookie(request), clearEditCookie(request)]);
    }

    const sessionCookie = await createDiscordSessionCookie(request, env, discordId);
    return redirectWithCookies("/", [clearState, sessionCookie]);
  } catch (err) {
    console.error("Discord OAuth callback error", err);
    return redirectWithCookies("/?auth=error", [clearState]);
  }
}

async function logoutDiscord(request) {
  requireSameOrigin(request);
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store"
  });
  headers.append("set-cookie", clearDiscordSessionCookie(request));
  headers.append("set-cookie", clearEditCookie(request));
  return new Response(JSON.stringify({ ok: true, message: "Signed out." }), { status: 200, headers });
}

async function unlockEditing(request, env) {
  requireSameOrigin(request);
  await requireDiscordAccess(request, env);
  if (!isPinEnabled(env)) {
    return json({ ok: true, pinRequired: false, unlocked: true, message: "Editing is already open." });
  }
  const body = await readJson(request);
  const provided = typeof body?.pin === "string" ? body.pin.trim() : "";
  if (!provided) throw new ApiError(400, "Enter the PIN.");
  const valid = await verifySecret(provided, configuredPin(env));
  if (!valid) throw new ApiError(401, "Incorrect PIN.");
  const cookie = await createEditCookie(request, env);
  return json({ ok: true, pinRequired: true, unlocked: true, message: "Editing unlocked." }, 200, { "set-cookie": cookie });
}

async function lockEditing(request, env) {
  requireSameOrigin(request);
  await requireDiscordAccess(request, env);
  return json(
    { ok: true, pinRequired: isPinEnabled(env), unlocked: !isPinEnabled(env), message: "Editing locked." },
    200,
    { "set-cookie": clearEditCookie(request) }
  );
}

function assertExpectedSeason(season, expectedSeasonId) {
  if (expectedSeasonId == null || expectedSeasonId === "") return;
  if (Number(expectedSeasonId) !== Number(season.id)) {
    throw new ApiError(409, "The active year changed in another tab. Refresh the tracker first.");
  }
}

function normalizeSnapshot(raw, memberIds) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const att = raw.attendance && typeof raw.attendance === "object" ? raw.attendance : {};
  const acts = Array.isArray(raw.activities) && raw.activities.length
    ? raw.activities.map((a) => [String(a.activity || "").trim().toLowerCase(), String(a.game || "").trim(), String(a.location || "").trim()])
    : [[String(raw.activity || "").trim().toLowerCase(), String(raw.game || "").trim(), String(raw.location || "").trim()]];
  return JSON.stringify([
    String(raw.date || ""),
    String(raw.activity || "").trim().toLowerCase(),
    String(raw.game || "").trim(),
    String(raw.location || "").trim(),
    String(raw.notes || "").trim(),
    acts,
    memberIds.map((id) => !!att[id])
  ]);
}

async function writeGathering(request, env, existingId = null) {
  requireSameOrigin(request);
  const discordSession = await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  const actorDiscordId = discordSession?.discordId || null;
  const body = await readJson(request);
  const memberRows = await env.DB.prepare("SELECT id FROM members WHERE is_active = 1 ORDER BY sort_order").all();
  const memberIds = (memberRows.results || []).map((row) => row.id);
  const gathering = validateGathering(body, memberIds);
  const season = await currentSeason(env.DB);
  assertExpectedSeason(season, body.expectedSeasonId);
  const duplicate = await env.DB.prepare(
    "SELECT id FROM gatherings WHERE season_id = ? AND date = ? AND activity = ? COLLATE NOCASE AND id != COALESCE(?, -1) LIMIT 1"
  ).bind(season.id, gathering.date, gathering.activity, existingId).first();
  if (duplicate) throw new ApiError(409, "A gathering with that date and activity already exists.");

  let statements;
  if (existingId == null) {
    statements = [env.DB.prepare(
      "INSERT INTO gatherings (season_id, date, activity, notes, game, location, created_by_discord_id) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id"
    ).bind(season.id, gathering.date, gathering.activity, gathering.notes, gathering.game, gathering.location, actorDiscordId)];
    for (const memberId of memberIds) {
      statements.push(env.DB.prepare(
        "INSERT INTO attendance (gathering_id, member_id, present, recorded_by_discord_id) SELECT id, ?, ?, ? FROM gatherings WHERE season_id = ? AND date = ? AND activity = ? COLLATE NOCASE ON CONFLICT (gathering_id, member_id) DO UPDATE SET present = excluded.present, recorded_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), recorded_by_discord_id = excluded.recorded_by_discord_id"
      ).bind(memberId, gathering.attendance[memberId] ? 1 : 0, actorDiscordId, season.id, gathering.date, gathering.activity));
    }
    if (gathering.activities.length > 1) {
      gathering.activities.forEach((entry, idx) => {
        statements.push(env.DB.prepare(
          "INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) SELECT id, ?, ?, ?, ? FROM gatherings WHERE season_id = ? AND date = ? AND activity = ? COLLATE NOCASE"
        ).bind(idx, entry.activity, entry.game, entry.location, season.id, gathering.date, gathering.activity));
      });
    }
  } else {
    const exists = await env.DB.prepare("SELECT id, date, activity, notes, game, location FROM gatherings WHERE id = ? AND season_id = ? LIMIT 1").bind(existingId, season.id).first();
    if (!exists) throw new ApiError(404, "Gathering not found in the current season.");
    if (body.expectedSnapshot) {
      const currentAttRows = await env.DB.prepare("SELECT member_id, present FROM attendance WHERE gathering_id = ?").bind(existingId).all();
      let currentActRows = [];
      try {
        const res = await env.DB.prepare("SELECT activity, game, location FROM gathering_activities WHERE gathering_id = ? ORDER BY sort_order, id").bind(existingId).all();
        currentActRows = res.results || [];
      } catch (_) { /* table optional in older unit mocks */ }
      const currentAtt = Object.fromEntries(memberIds.map((id) => [id, false]));
      for (const row of currentAttRows.results || []) {
        if (Object.hasOwn(currentAtt, row.member_id)) currentAtt[row.member_id] = !!row.present;
      }
      const actualSnap = normalizeSnapshot({ ...exists, activities: currentActRows.length ? currentActRows : undefined, attendance: currentAtt }, memberIds);
      const expectedSnap = normalizeSnapshot(body.expectedSnapshot, memberIds);
      if (expectedSnap && actualSnap !== expectedSnap) {
        throw new ApiError(409, "Someone else updated this gathering while you were editing. Refresh before saving.");
      }
    }
    statements = [env.DB.prepare(
      "UPDATE gatherings SET date = ?, activity = ?, notes = ?, game = ?, location = ? WHERE id = ? AND season_id = ?"
    ).bind(gathering.date, gathering.activity, gathering.notes, gathering.game, gathering.location, existingId, season.id)];
    for (const memberId of memberIds) {
      statements.push(env.DB.prepare(
        "INSERT INTO attendance (gathering_id, member_id, present, recorded_by_discord_id) VALUES (?, ?, ?, ?) ON CONFLICT (gathering_id, member_id) DO UPDATE SET present = excluded.present, recorded_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), recorded_by_discord_id = excluded.recorded_by_discord_id"
      ).bind(existingId, memberId, gathering.attendance[memberId] ? 1 : 0, actorDiscordId));
    }
    statements.push(env.DB.prepare("DELETE FROM gathering_activities WHERE gathering_id = ?").bind(existingId));
    if (gathering.activities.length > 1) {
      gathering.activities.forEach((entry, idx) => {
        statements.push(env.DB.prepare(
          "INSERT INTO gathering_activities (gathering_id, sort_order, activity, game, location) VALUES (?, ?, ?, ?, ?)"
        ).bind(existingId, idx, entry.activity, entry.game, entry.location));
      });
    }
  }
  const results = await env.DB.batch(statements);
  let id = existingId;
  if (id == null) id = results[0]?.results?.[0]?.id || results[0]?.meta?.last_row_id;
  if (!id) {
    const row = await env.DB.prepare("SELECT id FROM gatherings WHERE season_id = ? AND date = ? AND activity = ? COLLATE NOCASE LIMIT 1").bind(season.id, gathering.date, gathering.activity).first();
    id = row?.id;
  }
  if (!id) throw new ApiError(500, "Gathering was saved but could not be reloaded.");
  return json({ ok: true, id, message: existingId == null ? "Gathering saved." : "Changes saved." });
}

function mountainToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Denver" }).format(new Date());
}

function mountainYear() {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Denver", year: "numeric" }).format(new Date()));
}

async function createSeason(request, env) {
  requireSameOrigin(request);
  await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  let body = null;
  if ((request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    body = await readJson(request);
  }
  const season = await currentSeason(env.DB);
  assertExpectedSeason(season, body?.expectedSeasonId);
  const activeYear = Number(season.name);
  const currentYear = mountainYear();
  const name = String(Math.max(currentYear, Number.isInteger(activeYear) ? activeYear + 1 : currentYear));
  await env.DB.batch([
    env.DB.prepare("UPDATE seasons SET closed = 1, is_current = 0, closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ? AND is_current = 1").bind(season.id),
    env.DB.prepare("INSERT INTO seasons (name, closed, imported, is_current) VALUES (?, 0, 0, 1)").bind(name)
  ]);
  return json({ ok: true, message: name + " started." });
}

async function createPayment(request, env) {
  requireSameOrigin(request);
  const discordSession = await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  const body = await readJson(request);
  const memberId = typeof body?.memberId === "string" ? body.memberId : "";
  if (!memberId) throw new ApiError(400, "Member is required.");
  const paidOn = body?.paidOn == null || body.paidOn === "" ? mountainToday() : body.paidOn;
  if (!validDate(paidOn)) throw new ApiError(400, "Payment date must be a valid YYYY-MM-DD date.");
  const member = await env.DB.prepare("SELECT name FROM members WHERE id = ? AND is_active = 1 LIMIT 1").bind(memberId).first();
  if (!member) throw new ApiError(404, "Active member not found.");
  const season = await currentSeason(env.DB);
  assertExpectedSeason(season, body?.expectedSeasonId);
  await env.DB.prepare("INSERT INTO beer_payments (season_id, member_id, paid_on, recorded_by_discord_id) VALUES (?, ?, ?, ?)").bind(season.id, memberId, paidOn, discordSession?.discordId || null).run();
  return json({ ok: true, message: member.name + " settled a beer." });
}

async function reversePayment(request, env) {
  requireSameOrigin(request);
  const discordSession = await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  const body = await readJson(request);
  const memberId = typeof body?.memberId === "string" ? body.memberId : "";
  if (!memberId) throw new ApiError(400, "Member is required.");
  const season = await currentSeason(env.DB);
  assertExpectedSeason(season, body?.expectedSeasonId);
  const payment = await env.DB.prepare("SELECT id FROM beer_payments WHERE season_id = ? AND member_id = ? AND reversed_at IS NULL ORDER BY paid_on DESC, id DESC LIMIT 1").bind(season.id, memberId).first();
  if (!payment) throw new ApiError(404, "There is no payment to undo.");
  await env.DB.prepare("UPDATE beer_payments SET reversed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), reversed_by_discord_id = ? WHERE id = ? AND reversed_at IS NULL").bind(discordSession?.discordId || null, payment.id).run();
  const member = await env.DB.prepare("SELECT name FROM members WHERE id = ? LIMIT 1").bind(memberId).first();
  return json({ ok: true, message: "Payment reversed for " + (member?.name || "member") + "." });
}

async function deleteGathering(request, env, existingId) {
  requireSameOrigin(request);
  await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  if (!/^\d+$/.test(existingId)) throw new ApiError(400, "Gathering id is invalid.");
  const season = await currentSeason(env.DB);
  assertExpectedSeason(season, new URL(request.url).searchParams.get("expectedSeasonId"));
  const result = await env.DB.prepare("DELETE FROM gatherings WHERE id = ? AND season_id = ?").bind(Number(existingId), season.id).run();
  if (!result.meta?.changes) throw new ApiError(404, "Gathering not found in the current season.");
  return json({ ok: true, message: "Gathering deleted." });
}

async function forecastTurnout(request, env) {
  requireSameOrigin(request);
  await requireDiscordAccess(request, env);
  await requireEditAccess(request, env);
  const apiKey = configuredGeminiKey(env);
  if (!apiKey) {
    throw new ApiError(503, "Add GEMINI_API_KEY in Cloudflare Pages settings to enable the Turnout Forecaster.");
  }
  const body = await readJson(request);
  const proposal = validateForecastInput(body);
  const appState = await loadAppState(env.DB);
  const fetchImpl = typeof env._geminiFetch === "function" ? env._geminiFetch : (u, i) => fetch(u, i);
  const result = await forecastGatheringWithGuard({
    db: env.DB,
    appState,
    proposal,
    apiKey,
    todayIso: mountainToday(),
    dailyLimit: configuredDailyForecastLimit(env),
    fetchImpl
  });
  return json(result);
}

async function handle(request, env) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "") || "/";
  if (path === "/api/auth/discord" && request.method === "GET") return startDiscordLogin(request, env);
  if (path === "/api/auth/discord/callback" && request.method === "GET") return finishDiscordLogin(request, env);
  if (path === "/api/auth/logout" && request.method === "POST") return logoutDiscord(request);
  if (!env.DB) throw new ApiError(503, "Database binding DB is not available.");
  if (path === "/api/state" && request.method === "GET") {
    await requireDiscordAccess(request, env);
    const [state, unlocked] = await Promise.all([
      loadAppState(env.DB, { liveOnly: url.searchParams.get("scope") === "live" }),
      hasValidEditSession(request, env)
    ]);
    return json(
      {
        ...state,
        authRequired: isDiscordAuthEnabled(env),
        authenticated: true,
        pinRequired: isPinEnabled(env),
        unlocked,
        aiEnabled: isGeminiEnabled(env)
      },
      200,
      { vary: "Cookie" }
    );
  }
  if (!path.startsWith("/api/")) throw new ApiError(404, "Route not found.");
  if (path === "/api/unlock" && request.method === "POST") return unlockEditing(request, env);
  if (path === "/api/lock" && request.method === "POST") return lockEditing(request, env);
  if (path === "/api/forecast" && request.method === "POST") return forecastTurnout(request, env);
  if (path === "/api/gatherings" && request.method === "POST") return writeGathering(request, env);
  const gatheringMatch = path.match(/^\/api\/gatherings\/([^/]+)$/);
  if (gatheringMatch && request.method === "PUT") {
    if (!/^\d+$/.test(gatheringMatch[1])) throw new ApiError(400, "Gathering id is invalid.");
    return writeGathering(request, env, Number(gatheringMatch[1]));
  }
  if (gatheringMatch && request.method === "DELETE") return deleteGathering(request, env, gatheringMatch[1]);
  if (path === "/api/payments" && request.method === "POST") return createPayment(request, env);
  if (path === "/api/payments/reverse" && request.method === "POST") return reversePayment(request, env);
  if (path === "/api/seasons" && request.method === "POST") return createSeason(request, env);
  throw new ApiError(404, "Route not found.");
}

export async function onRequest({ request, env }) {
  try {
    return await handle(request, env);
  } catch (error) {
    if (error instanceof ApiError) {
      const payload = error.authRequired
        ? { error: error.message, authRequired: true, authenticated: false }
        : { error: error.message };
      return json(payload, error.status, error.authRequired ? { vary: "Cookie" } : {});
    }
    const message = String(error?.message || "");
    if (/UNIQUE constraint failed|FOREIGN KEY constraint failed|CHECK constraint failed/i.test(message)) {
      return json({ error: "The change conflicts with existing data or violates a data rule." }, 409);
    }
    if (/no such column:.*\b(game|location)\b/i.test(message)) {
      return json({ error: "Database migration 0002 is required before using the updated tracker." }, 503);
    }
    console.error("Brotime API error", error);
    return json({ error: "The server could not complete that request." }, 500);
  }
}
