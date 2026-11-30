import { ApiError } from "./http.js";

const CANONICAL_ACTIVITIES = {
  "video games": "Video Games",
  "board games": "Board Games",
  "disc golf": "Disc Golf",
  "movie night": "Movie Night",
  "mixed activities": "Mixed Activities",
  poker: "Poker",
  "juice/wine night": "Juice/Wine Night",
  billiards: "Billiards",
  pool: "Billiards",
  other: "Other"
};

export function normalizeActivity(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  return CANONICAL_ACTIVITIES[trimmed.toLowerCase()] || trimmed;
}

export function normalizeGame(value) {
  const trimmed = typeof value === "string" ? value.trim() : "";
  if (/^war\s*dogs$/i.test(trimmed)) return "Wardogs";
  if (/^pool$/i.test(trimmed)) return "Billiards";
  return trimmed;
}

export async function loadAppState(db, { liveOnly = false } = {}) {
  const [seasonRows, memberRows, attendanceRows, paymentRows, activityRows, discordRows, discordNoteRows] = await Promise.all([
    db.prepare("SELECT id, name, closed, imported, is_current FROM seasons" + (liveOnly ? " WHERE imported = 0" : "") + " ORDER BY id").all(),
    db.prepare("SELECT id, name, is_active FROM members ORDER BY sort_order").all(),
    db.prepare("SELECT g.id, g.season_id, g.date, g.activity, g.notes, g.game, g.location, a.member_id, a.present FROM gatherings g LEFT JOIN attendance a ON a.gathering_id = g.id" + (liveOnly ? " WHERE g.season_id IN (SELECT id FROM seasons WHERE imported = 0)" : "") + " ORDER BY g.date, g.id, a.member_id").all(),
    db.prepare("SELECT season_id, member_id, paid_on FROM beer_payments WHERE reversed_at IS NULL ORDER BY paid_on, id").all(),
    loadGatheringActivities(db, liveOnly),
    liveOnly ? Promise.resolve([]) : loadDiscordRecords(db),
    liveOnly ? Promise.resolve([]) : loadDiscordNotes(db)
  ]);

  const allMembers = memberRows.results || [];
  const members = allMembers.filter((member) => member.is_active == null || Number(member.is_active) !== 0);
  const allMemberIds = allMembers.map((member) => member.id);
  const activeMemberIds = members.map((member) => member.id);

  const activitiesByGathering = new Map();
  for (const row of activityRows) {
    let list = activitiesByGathering.get(row.gathering_id);
    if (!list) {
      list = [];
      activitiesByGathering.set(row.gathering_id, list);
    }
    list.push({
      activity: normalizeActivity(row.activity),
      game: normalizeGame(row.game || ""),
      location: String(row.location || "").trim()
    });
  }

  const seasons = new Map((seasonRows.results || []).map((row) => {
    const imported = !!row.imported;
    const seasonMembers = imported ? allMemberIds : activeMemberIds;
    return [row.id, {
      id: row.id,
      name: row.name,
      closed: !!row.closed,
      imported,
      memberIds: seasonMembers,
      sessions: [],
      paid: Object.fromEntries(seasonMembers.map((id) => [id, []]))
    }];
  }));

  const gatherings = new Map();
  for (const row of attendanceRows.results || []) {
    const season = seasons.get(row.season_id);
    if (!season) continue;
    let gathering = gatherings.get(row.id);
    if (!gathering) {
      const explicitActivities = activitiesByGathering.get(row.id);
      const activities = explicitActivities && explicitActivities.length
        ? explicitActivities
        : [{ activity: normalizeActivity(row.activity), game: normalizeGame(row.game || ""), location: String(row.location || "").trim() }];
      const initialAtt = Object.fromEntries(season.memberIds.map((id) => [id, season.imported ? null : false]));
      gathering = {
        id: row.id,
        seasonId: row.season_id,
        imported: season.imported,
        seenMembers: new Set(),
        session: {
          id: row.id,
          date: row.date,
          activity: row.activity,
          game: row.game || "",
          location: row.location || "",
          notes: row.notes || "",
          activities,
          att: initialAtt
        }
      };
      gatherings.set(row.id, gathering);
      season.sessions.push(gathering.session);
    }
    if (row.member_id && Object.hasOwn(gathering.session.att, row.member_id)) {
      gathering.seenMembers.add(row.member_id);
      gathering.session.att[row.member_id] = !!row.present;
    }
  }

  const discordEvents = new Map();
  for (const row of discordRows) {
    let event = discordEvents.get(row.id);
    if (!event) {
      const explicitActivities = activitiesByGathering.get(row.id);
      const activities = explicitActivities && explicitActivities.length
        ? explicitActivities
        : [{ activity: normalizeActivity(row.activity), game: normalizeGame(row.game || ""), location: String(row.location || "").trim() }];
      event = {
        id: row.id,
        year: row.year,
        date: row.date,
        activity: row.activity,
        game: row.game || "",
        location: row.location || "",
        notes: row.notes || "",
        activities,
        title: row.event_title,
        eventLabel: row.event_label || "",
        sourcePostedAt: row.source_posted_at || "",
        dateConfidence: row.date_confidence,
        sourceNote: row.source_note || "",
        attendance: {}
      };
      discordEvents.set(row.id, event);
    }
    if (row.member_id) {
      event.attendance[row.member_id] = {
        status: row.status,
        strikes: row.source_strikes == null ? null : Number(row.source_strikes),
        beerMarkers: row.beer_markers || ""
      };
      const gathering = gatherings.get(row.id);
      if (gathering && gathering.imported && Object.hasOwn(gathering.session.att, row.member_id)) {
        if (row.status === "present") {
          gathering.seenMembers.add(row.member_id);
          gathering.session.att[row.member_id] = true;
        } else if (row.status === "absent") {
          gathering.seenMembers.add(row.member_id);
          gathering.session.att[row.member_id] = false;
        } else {
          gathering.session.att[row.member_id] = null;
        }
      }
    }
  }

  for (const gathering of gatherings.values()) {
    const season = seasons.get(gathering.seasonId);
    const expectedIds = season ? season.memberIds : activeMemberIds;
    gathering.session.attendanceComplete = expectedIds.every((id) => gathering.seenMembers.has(id));
  }

  for (const row of paymentRows.results || []) {
    const season = seasons.get(row.season_id);
    if (season && season.paid[row.member_id]) season.paid[row.member_id].push(row.paid_on);
  }
  for (const season of seasons.values()) season.sessions.sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  const discordNotes = new Map();
  for (const row of discordNoteRows) {
    let note = discordNotes.get(row.id);
    if (!note) {
      note = { id: row.id, date: row.note_date, type: row.note_type, text: row.body, sourcePostedAt: row.source_posted_at || "", tallies: {} };
      discordNotes.set(row.id, note);
    }
    if (row.member_id) {
      note.tallies[row.member_id] = {
        strikes: Number(row.source_strikes),
        beerMarkers: row.beer_markers || ""
      };
    }
  }

  return {
    seasons: [...seasons.values()],
    members,
    discordMembers: allMembers.map(({ id, name }) => ({ id, name })).sort((a, b) => {
      const order = { a: 0, n: 1, john: 2, j: 3, s: 4, i: 5 };
      return (order[a.id] ?? 99) - (order[b.id] ?? 99);
    }),
    discordEvents: [...discordEvents.values()],
    discordNotes: [...discordNotes.values()],
    currentSeasonId: ((seasonRows.results || []).find((row) => row.is_current) || {}).id || null
  };
}

async function loadGatheringActivities(db, liveOnly) {
  try {
    const result = await db.prepare(
      "SELECT ga.gathering_id, ga.sort_order, ga.activity, ga.game, ga.location FROM gathering_activities ga" +
      (liveOnly ? " JOIN gatherings g ON g.id = ga.gathering_id WHERE g.season_id IN (SELECT id FROM seasons WHERE imported = 0)" : "") +
      " ORDER BY ga.gathering_id, ga.sort_order, ga.id"
    ).all();
    return result.results || [];
  } catch (error) {
    if (/no such table: gathering_activities/i.test(String(error?.message || error))) return [];
    throw error;
  }
}

async function loadDiscordRecords(db) {
  try {
    const result = await db.prepare(
      "SELECT g.id, s.name AS year, g.date, g.activity, g.notes, g.game, g.location, m.event_title, m.event_label, m.source_posted_at, m.date_confidence, m.source_note, a.member_id, a.status, a.source_strikes, a.beer_markers FROM seasons s JOIN gatherings g ON g.season_id = s.id JOIN discord_record_metadata m ON m.gathering_id = g.id LEFT JOIN discord_attendance a ON a.gathering_id = g.id WHERE s.imported = 1 ORDER BY g.date, g.id, a.member_id"
    ).all();
    return result.results || [];
  } catch (error) {
    if (/no such table: discord_(record_metadata|attendance)/i.test(String(error?.message || error))) return [];
    throw error;
  }
}

async function loadDiscordNotes(db) {
  try {
    const result = await db.prepare(
      "SELECT n.id, n.note_date, n.note_type, n.body, n.source_posted_at, t.member_id, t.source_strikes, t.beer_markers FROM discord_archive_notes n LEFT JOIN discord_archive_note_tallies t ON t.note_id = n.id ORDER BY n.note_date, n.id, t.member_id"
    ).all();
    return result.results || [];
  } catch (error) {
    if (/no such table: discord_archive_(notes|note_tallies)/i.test(String(error?.message || error))) return [];
    throw error;
  }
}

export async function currentSeason(db) {
  const season = await db.prepare("SELECT id, name FROM seasons WHERE is_current = 1 AND imported = 0 AND closed = 0 LIMIT 1").first();
  if (!season) throw new ApiError(409, "There is no open season.");
  return season;
}

export function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function validateActivityEntry(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new ApiError(400, "Activity details are required.");
  }
  const activity = normalizeActivity(item.activity);
  let game = normalizeGame(item.game);
  let location = typeof item.location === "string" ? item.location.trim() : "";
  if (!activity || activity.length > 120) throw new ApiError(400, "Activity must be between 1 and 120 characters.");
  if (/^war\s*dogs$/i.test(activity)) throw new ApiError(400, "Choose Video Games as the category and Wardogs as the game.");
  const lower = activity.toLowerCase();
  if (lower === "disc golf") {
    const course = game || location;
    if (!course || course.length > 120) throw new ApiError(400, "Choose the disc golf course for this gathering.");
    game = course;
    location = course;
  } else {
    if (!location || location.length > 120) throw new ApiError(400, "Choose a location up to 120 characters long.");
    const isMixed = lower === "mixed activities";
    if (!isMixed && !game) {
      throw new ApiError(400, lower === "video games"
        ? "Choose the video game for this gathering."
        : "Choose the specific activity or details for this gathering.");
    }
    if (isMixed) game = "";
  }
  if (game.length > 120) throw new ApiError(400, "Details must be 120 characters or fewer.");
  return { activity, game, location };
}

export function validateGathering(body, memberIds) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new ApiError(400, "Gathering data is required.");
  const date = body.date;
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (!validDate(date)) throw new ApiError(400, "Choose a valid gathering date.");
  if (notes.length > 500) throw new ApiError(400, "Notes must be 500 characters or fewer.");

  const rawActivities = Array.isArray(body.activities) && body.activities.length
    ? body.activities
    : [{ activity: body.activity, game: body.game, location: body.location }];
  if (rawActivities.length > 4) throw new ApiError(400, "You can record up to 4 activities per gathering.");
  const activities = rawActivities.map(validateActivityEntry);

  const primary = activities[0];
  const summaryActivity = activities.length === 1
    ? primary.activity
    : activities.map((a) => a.activity).join(" + ").slice(0, 120);

  if (!body.attendance || typeof body.attendance !== "object" || Array.isArray(body.attendance)) {
    throw new ApiError(400, "Attendance for every active member is required.");
  }
  const attendance = {};
  for (const id of memberIds) {
    if (typeof body.attendance[id] !== "boolean") throw new ApiError(400, "Attendance for every active member is required.");
    attendance[id] = body.attendance[id];
  }
  if (Object.keys(body.attendance).length !== memberIds.length) {
    throw new ApiError(400, "Attendance data contains an unknown member.");
  }
  return {
    date,
    activity: summaryActivity,
    game: primary.game,
    location: primary.location,
    activities,
    notes,
    attendance
  };
}
