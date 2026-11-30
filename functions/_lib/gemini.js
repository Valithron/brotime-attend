import { ApiError } from "./http.js";
import { normalizeActivity } from "./db.js";

export const DECISIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/decisions";
export const INTERACTIONS_ENDPOINT = "https://generativelanguage.googleapis.com/v1/interactions";
export const DECISION_MODEL = "gemini-decision-1";
export const ADVISOR_MODEL = "gemini-4-hydrogen";
export const INTERACTIONS_API_REVISION = "2026-05-20";

const STRIKE_LIMIT = 5;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const VALID_DAYS = new Map([
  ["sun", "Sunday"],
  ["sunday", "Sunday"],
  ["mon", "Monday"],
  ["monday", "Monday"]
]);

export function configuredGeminiKey(env) {
  return typeof env?.GEMINI_API_KEY === "string" ? env.GEMINI_API_KEY.trim() : "";
}

export function isGeminiEnabled(env) {
  return configuredGeminiKey(env).length > 0;
}

export function validateForecastInput(body) {
  if (body != null && (typeof body !== "object" || Array.isArray(body))) {
    throw new ApiError(400, "Forecast request must be a JSON object.");
  }
  const rawDay = typeof body?.day === "string" ? body.day.trim().toLowerCase() : "";
  const day = rawDay ? VALID_DAYS.get(rawDay) : "Sunday";
  if (!day) throw new ApiError(400, "Day must be Sunday or Monday.");

  const rawActivity = typeof body?.activity === "string" ? body.activity.trim() : "";
  if (rawActivity.length > 80) throw new ApiError(400, "Activity is too long.");
  const activity = rawActivity ? normalizeActivity(rawActivity) : "";

  let location = typeof body?.location === "string" ? body.location.trim() : "";
  if (location.length > 80) throw new ApiError(400, "Location is too long.");
  if (activity.toLowerCase() === "disc golf" && location.toLowerCase() === "studio") {
    location = "";
  }

  return { day, activity, location };
}

function weekdayOf(iso) {
  const d = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(d.valueOf()) ? "" : WEEKDAYS[d.getUTCDay()];
}

function sessionActivities(session) {
  if (Array.isArray(session?.activities) && session.activities.length) {
    return session.activities
      .map((a) => ({
        activity: normalizeActivity(a.activity || ""),
        game: String(a.game || "").trim(),
        location: String(a.location || "").trim()
      }))
      .filter((a) => a.activity);
  }
  const act = normalizeActivity(session?.activity || "");
  if (!act) return [];
  return [{ activity: act, game: String(session?.game || "").trim(), location: String(session?.location || "").trim() }];
}

function isStudioSession(acts) {
  return acts.some((a) => a.activity.toLowerCase() !== "disc golf" && a.location.toLowerCase() === "studio");
}

function pct(present, total) {
  if (!total) return null;
  return Math.round((present * 100) / total);
}

function fmtStat(rec) {
  if (!rec || !rec.t) return "no history";
  return `${rec.p}/${rec.t} (${pct(rec.p, rec.t)}%)`;
}

function computeLiveStandings(seasons, activeMembers) {
  const liveSeason = (seasons || []).find((s) => !s.closed && !s.imported)
    || (seasons || []).find((s) => !s.closed)
    || null;
  const result = Object.fromEntries(activeMembers.map((m) => [m.id, { strikes: 0, owed: 0, earned: 0, liveNights: 0 }]));
  if (!liveSeason) return result;
  const sorted = [...(liveSeason.sessions || [])].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
  for (const s of sorted) {
    for (const m of activeMembers) {
      const val = s.att && Object.hasOwn(s.att, m.id) ? s.att[m.id] : null;
      if (val === null || val === undefined) continue;
      const entry = result[m.id];
      entry.liveNights++;
      if (!val) {
        entry.strikes++;
        if (entry.strikes >= STRIKE_LIMIT) {
          entry.strikes = 0;
          entry.earned++;
        }
      }
    }
  }
  for (const m of activeMembers) {
    const paidCount = Array.isArray(liveSeason.paid?.[m.id]) ? liveSeason.paid[m.id].length : 0;
    result[m.id].owed = Math.max(0, result[m.id].earned - paidCount);
  }
  return result;
}

export function buildForecastDossier(appState, proposal) {
  const activeMembers = [...(appState?.members || [])]
    .filter((m) => m && m.id && m.name)
    .sort((a, b) => a.name.localeCompare(b.name));
  const seasons = Array.isArray(appState?.seasons) ? appState.seasons : [];
  const allSessions = seasons
    .flatMap((s) => s.sessions || [])
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.id || 0) - (b.id || 0)));

  const liveStandings = computeLiveStandings(seasons, activeMembers);

  const memberStats = Object.fromEntries(activeMembers.map((m) => [m.id, {
    id: m.id,
    name: m.name,
    overall: { p: 0, t: 0 },
    byDay: {},
    byActivity: {},
    byLocation: {},
    studio: { p: 0, t: 0 },
    away: { p: 0, t: 0 },
    recent: [],
    currentRun: 0, // positive = attendance streak, negative = miss streak
    strikes: liveStandings[m.id]?.strikes || 0,
    owed: liveStandings[m.id]?.owed || 0
  }]));

  const groupByDay = {};
  const groupByActivity = {};
  const groupByLocation = {};
  const groupByStudioAway = { Studio: { p: 0, t: 0, full: 0, n: 0 }, Away: { p: 0, t: 0, full: 0, n: 0 } };
  const comboMap = {};
  const coAttend = Object.fromEntries(activeMembers.map((a) => [a.id, Object.fromEntries(activeMembers.map((b) => [b.id, { both: 0, shared: 0 }]))]));

  const bump = (map, key, here) => {
    if (!key) return;
    if (!map[key]) map[key] = { p: 0, t: 0 };
    map[key].t++;
    if (here) map[key].p++;
  };
  const bumpGroup = (map, key, present, known) => {
    if (!key || !known) return;
    if (!map[key]) map[key] = { p: 0, t: 0, full: 0, n: 0 };
    map[key].p += present;
    map[key].t += known;
    map[key].n++;
    if (present === known) map[key].full++;
  };

  let knownSessions = 0;
  let totalFullHouses = 0;

  for (const s of allSessions) {
    const acts = sessionActivities(s);
    const cats = [...new Set(acts.map((a) => a.activity).filter((c) => c && c.toLowerCase() !== "unrecorded" && c.toLowerCase() !== "skipped"))];
    const locs = [...new Set(acts.filter((a) => a.activity.toLowerCase() !== "disc golf").map((a) => a.location).filter(Boolean))];
    const wd = weekdayOf(s.date);
    const isStudio = isStudioSession(acts);
    const hasLocInfo = isStudio || locs.length > 0 || cats.some((c) => c.toLowerCase() === "disc golf");

    let present = 0;
    let known = 0;
    const presentIds = [];

    for (const m of activeMembers) {
      const val = s.att && Object.hasOwn(s.att, m.id) ? s.att[m.id] : null;
      if (val === null || val === undefined) continue;
      const here = !!val;
      const st = memberStats[m.id];
      known++;
      if (here) {
        present++;
        presentIds.push(m.id);
      }
      st.overall.t++;
      if (here) st.overall.p++;
      bump(st.byDay, wd, here);
      for (const c of cats) bump(st.byActivity, c, here);
      for (const l of locs) bump(st.byLocation, l, here);
      if (hasLocInfo) {
        const bucket = isStudio ? st.studio : st.away;
        bucket.t++;
        if (here) bucket.p++;
      }
      st.recent.push(here);
      if (here) st.currentRun = st.currentRun >= 0 ? st.currentRun + 1 : 1;
      else st.currentRun = st.currentRun <= 0 ? st.currentRun - 1 : -1;
    }

    if (!known) continue;
    knownSessions++;
    if (present === known) totalFullHouses++;

    // Co-attendance among active members
    for (const a of activeMembers) {
      const va = s.att && Object.hasOwn(s.att, a.id) ? s.att[a.id] : null;
      if (va === null || va === undefined) continue;
      for (const b of activeMembers) {
        if (a.id === b.id) continue;
        const vb = s.att && Object.hasOwn(s.att, b.id) ? s.att[b.id] : null;
        if (vb === null || vb === undefined) continue;
        coAttend[a.id][b.id].shared++;
        if (va && vb) coAttend[a.id][b.id].both++;
      }
    }

    if (wd === "Sunday" || wd === "Monday") bumpGroup(groupByDay, wd, present, known);
    for (const c of cats) bumpGroup(groupByActivity, c, present, known);
    for (const l of locs) bumpGroup(groupByLocation, l, present, known);
    if (hasLocInfo) bumpGroup(groupByStudioAway, isStudio ? "Studio" : "Away", present, known);

    if (wd === "Sunday" || wd === "Monday") {
      for (const c of cats) {
        const locLabel = c.toLowerCase() === "disc golf" ? "Away (Course)" : (locs[0] || (isStudio ? "Studio" : "Away"));
        const key = `${wd} | ${c} | ${locLabel}`;
        bumpGroup(comboMap, key, present, known);
      }
    }
  }

  const proposedIsStudio = proposal.activity.toLowerCase() === "disc golf"
    ? false
    : (proposal.location ? proposal.location.toLowerCase() === "studio" : null);

  const topSetups = Object.entries(comboMap)
    .filter(([, v]) => v.n >= 2)
    .map(([key, v]) => {
      const [day, activity, location] = key.split(" | ");
      return {
        day,
        activity,
        location: location === "Away (Course)" ? "" : location,
        locationLabel: location,
        nights: v.n,
        turnoutPct: pct(v.p, v.t),
        fullHousePct: pct(v.full, v.n)
      };
    })
    .sort((a, b) => b.fullHousePct - a.fullHousePct || b.turnoutPct - a.turnoutPct || b.nights - a.nights)
    .slice(0, 6);

  const recentNights = allSessions.slice(-5).map((s) => {
    const acts = sessionActivities(s);
    const title = [...new Set(acts.map((a) => a.activity))].join(" + ") || "Unrecorded";
    const loc = acts.find((a) => a.location)?.location || "";
    const presentCount = activeMembers.filter((m) => s.att?.[m.id] === true).length;
    const missedNames = activeMembers.filter((m) => s.att?.[m.id] === false).map((m) => m.name);
    return `${s.date} (${weekdayOf(s.date)}): ${title}${loc ? ` @ ${loc}` : ""} — ${presentCount}/${activeMembers.length}${missedNames.length ? ` (out: ${missedNames.join(", ")})` : " (FULL HOUSE)"}`;
  });

  const membersMeta = activeMembers.map((m) => {
    const st = memberStats[m.id];
    const recent6 = st.recent.slice(-6);
    const recent6Hit = recent6.filter(Boolean).length;
    const streakText = st.currentRun > 0
      ? `${st.currentRun}-night attendance streak`
      : (st.currentRun < 0 ? `${Math.abs(st.currentRun)}-night absence streak` : "no streak");

    const dayStat = st.byDay[proposal.day];
    const altDay = proposal.day === "Sunday" ? "Monday" : "Sunday";
    const altDayStat = st.byDay[altDay];
    const actStat = proposal.activity ? st.byActivity[proposal.activity] : null;
    const locStat = proposal.location ? st.byLocation[proposal.location] : null;
    const venueStat = proposedIsStudio === true ? st.studio : (proposedIsStudio === false ? st.away : null);

    // Find member's lowest-attendance category (with >= 3 nights) for context
    const weakCat = Object.entries(st.byActivity)
      .filter(([, v]) => v.t >= 3)
      .sort((a, b) => (a[1].p / a[1].t) - (b[1].p / b[1].t))[0];
    const strongCat = Object.entries(st.byActivity)
      .filter(([, v]) => v.t >= 3)
      .sort((a, b) => (b[1].p / b[1].t) - (a[1].p / a[1].t))[0];

    return {
      id: m.id,
      name: m.name,
      strikes: st.strikes,
      owed: st.owed,
      overallPct: pct(st.overall.p, st.overall.t),
      recent6Hit,
      recent6Total: recent6.length,
      currentRun: st.currentRun,
      streakText,
      summaryLine: [
        `- ${m.name} (id="${m.id}"): overall ${fmtStat(st.overall)}; live strikes ${st.strikes}/${STRIKE_LIMIT}${st.strikes === STRIKE_LIMIT - 1 ? " (ONE MISS AWAY FROM OWING A BEER — strong deterrence)" : ""}${st.owed ? `, owes ${st.owed} beer(s)` : ""};`,
        `recent ${recent6Hit}/${recent6.length} (${streakText});`,
        `${proposal.day}: ${fmtStat(dayStat)} vs ${altDay}: ${fmtStat(altDayStat)};`,
        `Studio: ${fmtStat(st.studio)} vs Away: ${fmtStat(st.away)};`,
        proposal.activity ? `${proposal.activity}: ${fmtStat(actStat)};` : "",
        proposal.location ? `${proposal.location}: ${fmtStat(locStat)};` : "",
        venueStat ? `proposed venue type (${proposedIsStudio ? "Studio" : "Away"}): ${fmtStat(venueStat)};` : "",
        strongCat ? `strongest category: ${strongCat[0]} ${fmtStat(strongCat[1])};` : "",
        weakCat ? `softest category: ${weakCat[0]} ${fmtStat(weakCat[1])}` : ""
      ].filter(Boolean).join(" ")
    };
  });

  const groupLines = [
    `BroTime Attendance History (${knownSessions} recorded gatherings across all seasons; ${totalFullHouses} full houses, ${pct(totalFullHouses, knownSessions) ?? 0}% full-house rate).`,
    `Active roster (5): ${activeMembers.map((m) => m.name).join(", ")}.`,
    `Rules: Every absence adds 1 live strike (no excuses). At 5 strikes, the member owes the crew a beer and resets to 0. High strikes (3/5 or 4/5) create real beer-deterrence motivation.`,
    "",
    `PROPOSED NEXT GATHERING:`,
    `- Day: ${proposal.day}`,
    `- Activity: ${proposal.activity || "Any (open to best fit)"}`,
    `- Location: ${proposal.activity.toLowerCase() === "disc golf" ? "Away (Disc Golf course)" : (proposal.location || "Any (open to best fit)")}`,
    "",
    `GROUP BENCHMARKS:`,
    `- Sunday: ${groupByDay.Sunday ? `${pct(groupByDay.Sunday.p, groupByDay.Sunday.t)}% avg turnout, ${groupByDay.Sunday.full}/${groupByDay.Sunday.n} full houses` : "no history"}`,
    `- Monday: ${groupByDay.Monday ? `${pct(groupByDay.Monday.p, groupByDay.Monday.t)}% avg turnout, ${groupByDay.Monday.full}/${groupByDay.Monday.n} full houses` : "no history"}`,
    `- Studio: ${groupByStudioAway.Studio.n ? `${pct(groupByStudioAway.Studio.p, groupByStudioAway.Studio.t)}% avg turnout, ${groupByStudioAway.Studio.full}/${groupByStudioAway.Studio.n} full houses` : "no history"}`,
    `- Away: ${groupByStudioAway.Away.n ? `${pct(groupByStudioAway.Away.p, groupByStudioAway.Away.t)}% avg turnout, ${groupByStudioAway.Away.full}/${groupByStudioAway.Away.n} full houses` : "no history"}`,
    proposal.activity && groupByActivity[proposal.activity]
      ? `- ${proposal.activity}: ${pct(groupByActivity[proposal.activity].p, groupByActivity[proposal.activity].t)}% avg turnout, ${groupByActivity[proposal.activity].full}/${groupByActivity[proposal.activity].n} full houses`
      : "",
    proposal.location && groupByLocation[proposal.location]
      ? `- ${proposal.location}: ${pct(groupByLocation[proposal.location].p, groupByLocation[proposal.location].t)}% avg turnout, ${groupByLocation[proposal.location].full}/${groupByLocation[proposal.location].n} full houses`
      : "",
    "",
    `PER-MEMBER PROFILES:`,
    ...membersMeta.map((m) => m.summaryLine),
    "",
    `TOP HISTORICAL FULL-HOUSE SETUPS (min 2 nights):`,
    ...(topSetups.length
      ? topSetups.map((c) => `- ${c.day} · ${c.activity} · ${c.locationLabel}: ${c.fullHousePct}% full houses, ${c.turnoutPct}% avg turnout (${c.nights} nights)`)
      : ["- Not enough multi-night setups yet."]),
    "",
    `MOST RECENT 5 GATHERINGS:`,
    ...(recentNights.length ? recentNights.map((line) => `- ${line}`) : ["- No gatherings recorded yet."])
  ].filter((line) => line !== undefined && line !== null);

  const allowedLocations = [...new Set(Object.keys(groupByLocation))].sort((a, b) => a.localeCompare(b));

  return {
    membersMeta,
    sampleSize: knownSessions,
    allowedLocations,
    dossierText: groupLines.join("\n")
  };
}

function mapGeminiHttpError(status, body, fallback) {
  const detail = body?.error?.message || "";
  if (status === 401 || status === 403) {
    return new ApiError(502, "Gemini API rejected GEMINI_API_KEY. Verify the key in Cloudflare Pages settings.");
  }
  if (status === 429) {
    return new ApiError(429, "Gemini API rate limit reached. Try forecasting again in a moment.");
  }
  if (status >= 400 && status < 500) {
    return new ApiError(502, detail ? `Gemini request failed: ${detail}` : fallback);
  }
  return new ApiError(502, fallback);
}

export async function callGeminiDecisions({ apiKey, dossierText, proposal, membersMeta, fetchImpl = fetch }) {
  const setupLabel = [
    proposal.day,
    proposal.activity || "any activity",
    proposal.activity.toLowerCase() === "disc golf"
      ? "at a Disc Golf course (Away)"
      : (proposal.location ? `at ${proposal.location}` : "at an open location")
  ].join(", ");

  const questions = {};
  for (const m of membersMeta) {
    questions[`attend_${m.id}`] = {
      type: "noul",
      instructions: `Based on ${m.name}'s historical attendance patterns, recent momentum, and live strike count (${m.strikes}/${STRIKE_LIMIT}), will ${m.name} attend this proposed BroTime gathering (${setupLabel})?`,
      criteria: {
        true_description: `${m.name} attends the gathering.`,
        false_description: `${m.name} misses or skips the gathering.`
      }
    };
  }
  questions.full_house = {
    type: "noul",
    instructions: `Considering all 5 active members (${membersMeta.map((m) => m.name).join(", ")}), will all 5 attend this proposed BroTime gathering (${setupLabel}) for a 5/5 full house?`,
    criteria: {
      true_description: "All 5 active members attend.",
      false_description: "At least one active member misses."
    }
  };
  questions.retention_risk = {
    type: "score",
    instructions: `Rate the absence and retention risk for this proposed BroTime gathering (${setupLabel}) across the 5 active members.`,
    criteria: [
      "Low absence risk: strong historical fit across the crew; a full house is likely.",
      "Moderate absence risk: one member shows meaningful friction with the day, activity, or location.",
      "High absence risk: multiple members have weak attendance history or recent absence momentum on this setup."
    ]
  };

  const response = await fetchImpl(DECISIONS_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      model: DECISION_MODEL,
      input: dossierText,
      questions
    })
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data || typeof data.answers !== "object") {
    throw mapGeminiHttpError(response.status, data, "Gemini Decisions API could not score this forecast.");
  }

  const clampProb = (v, fallback = 0.7) => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(0.99, Math.max(0.01, n));
  };

  const memberOdds = membersMeta.map((m) => {
    const ans = data.answers[`attend_${m.id}`];
    const probability = clampProb(ans?.noul, m.overallPct != null ? m.overallPct / 100 : 0.75);
    const confidence = clampProb(ans?.confidence, Math.max(probability, 1 - probability));
    return {
      id: m.id,
      name: m.name,
      probability,
      pct: Math.round(probability * 100),
      confidence: Math.round(confidence * 100) / 100,
      strikes: m.strikes,
      owed: m.owed
    };
  });

  const fullHouseAns = data.answers.full_house;
  const fullHouseProb = clampProb(
    fullHouseAns?.noul,
    memberOdds.reduce((acc, m) => acc * m.probability, 1)
  );
  const riskAns = data.answers.retention_risk;
  const riskScore = Number.isFinite(Number(riskAns?.score)) ? Math.round(Number(riskAns.score) * 100) / 100 : 1;
  const riskLevel = riskScore < 0.65 ? "low" : (riskScore < 1.35 ? "moderate" : "high");

  const expectedHeadcount = Math.round(memberOdds.reduce((sum, m) => sum + m.probability, 0) * 10) / 10;

  return {
    memberOdds,
    fullHousePct: Math.round(fullHouseProb * 100),
    expectedHeadcount,
    riskLevel,
    riskScore
  };
}

export function extractInteractionText(payload) {
  if (!payload || typeof payload !== "object") return "";
  if (typeof payload.output_text === "string" && payload.output_text.trim()) {
    return payload.output_text.trim();
  }
  const steps = Array.isArray(payload.steps) ? payload.steps : [];
  const chunks = [];
  for (let i = steps.length - 1; i >= 0; i--) {
    const step = steps[i];
    if (step?.type !== "model_output") {
      if (chunks.length) break;
      continue;
    }
    const content = Array.isArray(step.content) ? step.content : [];
    const stepText = content
      .filter((block) => block && block.type === "text" && typeof block.text === "string")
      .map((block) => block.text)
      .join("");
    if (stepText) chunks.unshift(stepText);
  }
  return chunks.join("").trim();
}

export async function callGeminiAdvisor({ apiKey, dossierText, proposal, decisions, allowedLocations, fetchImpl = fetch }) {
  const oddsBlock = [
    `CALIBRATED GEMINI DECISIONS FORECAST (from gemini-decision-1):`,
    `- Expected turnout: ${decisions.expectedHeadcount} / ${decisions.memberOdds.length}`,
    `- Full-house probability: ${decisions.fullHousePct}%`,
    `- Retention risk: ${decisions.riskLevel} (score ${decisions.riskScore}/2)`,
    ...decisions.memberOdds.map((m) => `- ${m.name} (id="${m.id}"): ${m.pct}% show-up odds (${m.strikes}/${STRIKE_LIMIT} live strikes)`)
  ].join("\n");

  const schema = {
    type: "object",
    properties: {
      verdict: {
        type: "string",
        description: "One sharp, plain-English sentence summarizing the forecast and biggest retention lever."
      },
      memberNotes: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string", description: "Exact member id from the dossier." },
            factor: { type: "string", description: "Concise 6 to 15 word data-backed reason for this member's odds or strike pressure." }
          },
          required: ["id", "factor"],
          additionalProperties: false
        }
      },
      tweaks: {
        type: "array",
        minItems: 2,
        maxItems: 3,
        items: {
          type: "object",
          properties: {
            title: { type: "string", description: "Short actionable tweak headline (3 to 7 words)." },
            detail: { type: "string", description: "One concrete sentence citing real numbers from the BroTime stats." },
            impact: { type: "string", description: "Short badge like '+0.6 expected', 'Protects Adam', or 'Best 5/5 combo'." },
            day: { type: ["string", "null"], enum: ["Sunday", "Monday", null], description: "Suggested day if this tweak changes the setup, else null." },
            activity: { type: ["string", "null"], description: "Canonical activity name (e.g. Board Games, Video Games, Disc Golf, Poker, Movie Night, Billiards, Juice/Wine Night) or null." },
            location: { type: ["string", "null"], description: "Existing location name (e.g. Studio) or null if unchanged/Disc Golf." }
          },
          required: ["title", "detail", "impact", "day", "activity", "location"],
          additionalProperties: false
        }
      }
    },
    required: ["verdict", "memberNotes", "tweaks"],
    additionalProperties: false
  };

  const response = await fetchImpl(INTERACTIONS_ENDPOINT, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-goog-api-key": apiKey,
      "Api-Revision": INTERACTIONS_API_REVISION
    },
    body: JSON.stringify({
      model: ADVISOR_MODEL,
      store: false,
      system_instruction: [
        "You are BroTime's concise attendance & retention analyst.",
        "Use ONLY facts and numbers from the provided dossier and calibrated Decisions API probabilities.",
        "Never invent statistics or dates. Write in crisp, direct plain English with zero corporate buzzwords and zero emojis.",
        "Focus on actionable scheduling tweaks (day, activity, location, or strike-pressure nudges) that increase full-house retention and discourage absences.",
        `When suggesting a location in a tweak, prefer known locations (${allowedLocations.join(", ") || "Studio"}) or leave null for Disc Golf.`
      ].join(" "),
      input: `${dossierText}\n\n${oddsBlock}\n\nReturn the JSON retention briefing for this proposed ${proposal.day} gathering.`,
      generation_config: {
        thinking_level: "low"
      },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema
      }
    })
  });

  let data = null;
  try {
    data = await response.json();
  } catch {
    data = null;
  }
  if (!response.ok || !data) {
    throw mapGeminiHttpError(response.status, data, "Gemini could not generate retention recommendations.");
  }
  if (data.status && data.status !== "completed") {
    throw new ApiError(502, "Gemini did not finish generating the retention briefing.");
  }

  const rawText = extractInteractionText(data);
  if (!rawText) {
    throw new ApiError(502, "Gemini returned an empty retention briefing.");
  }

  let parsed = null;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ApiError(502, "Gemini returned malformed JSON for the retention briefing.");
  }

  const noteById = new Map();
  if (Array.isArray(parsed.memberNotes)) {
    for (const item of parsed.memberNotes) {
      if (item && typeof item.id === "string" && typeof item.factor === "string") {
        noteById.set(item.id.trim(), item.factor.trim());
      }
    }
  }

  const tweaks = (Array.isArray(parsed.tweaks) ? parsed.tweaks : [])
    .slice(0, 3)
    .map((t) => {
      const day = typeof t?.day === "string" && VALID_DAYS.has(t.day.trim().toLowerCase())
        ? VALID_DAYS.get(t.day.trim().toLowerCase())
        : null;
      const activity = typeof t?.activity === "string" && t.activity.trim()
        ? normalizeActivity(t.activity.trim())
        : null;
      let location = typeof t?.location === "string" && t.location.trim()
        ? t.location.trim()
        : null;
      if (activity && activity.toLowerCase() === "disc golf") location = null;
      return {
        title: String(t?.title || "").trim(),
        detail: String(t?.detail || "").trim(),
        impact: String(t?.impact || "").trim(),
        day,
        activity,
        location
      };
    })
    .filter((t) => t.title && t.detail);

  return {
    verdict: typeof parsed.verdict === "string" ? parsed.verdict.trim() : "",
    noteById,
    tweaks
  };
}

export async function forecastGathering({ appState, proposal, apiKey, fetchImpl = fetch }) {
  const dossier = buildForecastDossier(appState, proposal);
  if (!dossier.membersMeta.length) {
    throw new ApiError(400, "No active members found to forecast.");
  }

  const decisions = await callGeminiDecisions({
    apiKey,
    dossierText: dossier.dossierText,
    proposal,
    membersMeta: dossier.membersMeta,
    fetchImpl
  });

  const advisor = await callGeminiAdvisor({
    apiKey,
    dossierText: dossier.dossierText,
    proposal,
    decisions,
    allowedLocations: dossier.allowedLocations,
    fetchImpl
  });

  const members = decisions.memberOdds
    .map((m) => ({
      ...m,
      tier: m.pct >= 85 ? "strong" : (m.pct >= 65 ? "watch" : "risk"),
      factor: advisor.noteById.get(m.id) || ""
    }))
    .sort((a, b) => a.probability - b.probability || a.name.localeCompare(b.name));

  return {
    ok: true,
    proposal,
    summary: {
      expectedHeadcount: decisions.expectedHeadcount,
      fullHousePct: decisions.fullHousePct,
      riskLevel: decisions.riskLevel,
      riskScore: decisions.riskScore,
      verdict: advisor.verdict,
      sampleSize: dossier.sampleSize
    },
    members,
    tweaks: advisor.tweaks,
    models: {
      decisions: DECISION_MODEL,
      advisor: ADVISOR_MODEL
    }
  };
}
