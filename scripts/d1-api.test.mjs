import assert from "node:assert/strict";
import test from "node:test";
import { onRequest } from "../functions/api/[[path]].js";
import { ApiError } from "../functions/_lib/http.js";
import { loadAppState, validDate, validateGathering } from "../functions/_lib/db.js";
import { createEditCookie, hasValidEditSession } from "../functions/_lib/auth.js";

const members = ["s", "a", "j", "n", "i"].map((id) => ({ id }));
const attendance = { s: true, a: false, j: true, n: true, i: false };

class FakeStatement {
  constructor(db, sql) {
    this.db = db;
    this.sql = sql;
    this.values = [];
  }

  bind(...values) {
    this.values = values;
    return this;
  }

  async first() {
    if (this.sql.includes("COUNT(*) AS count FROM seasons")) return { count: 1 };
    if (this.sql.includes("FROM seasons WHERE is_current")) return this.db.currentSeason;
    if (this.sql.includes("FROM gatherings WHERE season_id = ? AND date = ?")) return this.db.duplicate;
    return null;
  }

  async all() {
    if (this.sql.includes("FROM members WHERE is_active")) return { results: members };
    return { results: [] };
  }

  async run() {
    this.db.runs++;
    return { success: true, meta: { changes: 1 } };
  }
}

class FakeDatabase {
  constructor() {
    this.currentSeason = { id: 1, name: String(new Date().getFullYear()) };
    this.duplicate = null;
    this.runs = 0;
    this.batches = [];
  }

  prepare(sql) {
    return new FakeStatement(this, sql);
  }

  async batch(statements) {
    this.batches.push(statements.map((statement) => ({ sql: statement.sql, values: statement.values })));
    return [{ results: [{ id: 23 }], meta: { last_row_id: 23 } }];
  }
}

const env = (DB) => ({ DB });
const sameOriginHeaders = { origin: "https://brotime-attend.pages.dev" };

test("the live state can be read without a login", async () => {
  const rows = [{
    id: 23, season_id: 1, date: "2026-10-23", activity: "Video Games", game: "War Dogs",
    location: "Studio", notes: "Tournament night", member_id: "s", present: 1
  }];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: [{ id: "s", name: "Sterling" }] };
          if (sql.includes("FROM gatherings")) return { results: rows };
          return { results: [] };
        }
      };
    }
  };
  const request = new Request("https://brotime-attend.pages.dev/api/state");
  const response = await onRequest({ request, env: env(db) });
  const state = await response.json();
  assert.equal(response.status, 200);
  assert.equal(state.currentSeasonId, 1);
  assert.equal(state.seasons[0].sessions[0].activity, "Video Games");
  assert.equal(state.seasons[0].sessions[0].game, "War Dogs");
  assert.equal(state.seasons[0].sessions[0].location, "Studio");
});

test("a same-origin visitor can record a video game gathering with its location", async () => {
  const db = new FakeDatabase();
  const request = new Request("https://brotime-attend.pages.dev/api/gatherings", {
    method: "POST",
    headers: { ...sameOriginHeaders, "content-type": "application/json" },
    body: JSON.stringify({
      date: "2026-10-23", activity: "Video Games", game: "War Dogs", location: "Studio",
      notes: "Tournament night", attendance
    })
  });
  const response = await onRequest({ request, env: env(db) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, id: 23, message: "Gathering saved." });
  assert.equal(db.batches.length, 1);
  assert.deepEqual(db.batches[0][0].values, [1, "2026-10-23", "Video Games", "Tournament night", "Wardogs", "Studio", null]);
  assert.equal(db.batches[0].length, 6);
});

test("public writes still reject requests from a different origin", async () => {
  const db = new FakeDatabase();
  const request = new Request("https://brotime-attend.pages.dev/api/gatherings", {
    method: "POST",
    headers: { origin: "https://attacker.example", "content-type": "application/json" },
    body: JSON.stringify({ date: "2026-10-23", activity: "Poker", location: "Studio", attendance })
  });
  const response = await onRequest({ request, env: env(db) });
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "This request must come from the Brotime site." });
  assert.equal(db.batches.length, 0);
});

test("a new year uses a year label instead of a season number", async () => {
  const db = new FakeDatabase();
  const expectedYear = String(Math.max(new Date().getFullYear(), Number(db.currentSeason.name) + 1));
  const request = new Request("https://brotime-attend.pages.dev/api/seasons", { method: "POST", headers: sameOriginHeaders });
  const response = await onRequest({ request, env: env(db) });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, message: expectedYear + " started." });
  assert.equal(db.batches[0][1].values[0], expectedYear);
});

test("gathering validation requires a game for Video Games and a location for every event", () => {
  const memberIds = ["s", "a", "j", "n", "i"];
  const form = {
    date: "2026-10-23", activity: "  Video Games  ", game: "  War Dogs  ", location: "  Studio  ",
    notes: "  weekly game  ", attendance
  };
  assert.equal(validDate("2026-10-23"), true);
  assert.equal(validDate("2026-02-30"), false);
  assert.deepEqual(validateGathering(form, memberIds), {
    date: "2026-10-23", activity: "Video Games", game: "Wardogs", location: "Studio",
    activities: [{ activity: "Video Games", game: "Wardogs", location: "Studio" }],
    notes: "weekly game", attendance
  });
  assert.throws(() => validateGathering({ ...form, date: "2026-02-30" }, memberIds), (error) => error instanceof ApiError && error.status === 400);
  assert.throws(() => validateGathering({ ...form, game: "" }, memberIds), (error) => error instanceof ApiError && error.status === 400);
  assert.throws(() => validateGathering({ ...form, location: "" }, memberIds), (error) => error instanceof ApiError && error.status === 400);
  assert.throws(() => validateGathering({ ...form, activity: "War Dogs" }, memberIds), (error) => error instanceof ApiError && error.status === 400);
  assert.throws(() => validateGathering({ ...form, attendance: { s: true } }, memberIds), (error) => error instanceof ApiError && error.status === 400);
});

test("D1 state loading preserves the event's game and location", async () => {
  const currentMembers = ["s", "a", "j", "n", "i"].map((id, index) => ({ id, name: ["Sterling", "Adam", "Julian", "Nathan", "Isaiah"][index] }));
  const rows = [
    { id: 20, season_id: 1, date: "2026-10-23", activity: "Video Games", game: "War Dogs", location: "Studio", notes: "", member_id: "s", present: 1 },
    { id: 20, season_id: 1, date: "2026-10-23", activity: "Video Games", game: "War Dogs", location: "Studio", notes: "", member_id: "a", present: 0 }
  ];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: currentMembers };
          if (sql.includes("FROM gatherings")) return { results: rows };
          if (sql.includes("FROM beer_payments")) return { results: [{ season_id: 1, member_id: "a", paid_on: "2026-10-24" }] };
          return { results: [] };
        }
      };
    }
  };
  const state = await loadAppState(db);
  assert.equal(state.currentSeasonId, 1);
  assert.equal(state.seasons[0].sessions[0].att.a, false);
  assert.equal(state.seasons[0].sessions[0].att.s, true);
  assert.equal(state.seasons[0].sessions[0].game, "War Dogs");
  assert.equal(state.seasons[0].sessions[0].location, "Studio");
  assert.equal(state.seasons[0].sessions[0].attendanceComplete, false);
  assert.deepEqual(state.seasons[0].paid.a, ["2026-10-24"]);
});

test("D1 state marks a gathering incomplete when an active attendance row is missing", async () => {
  const currentMembers = ["s", "a", "j", "n", "i"].map((id) => ({ id, name: id, is_active: 1 }));
  const rows = currentMembers.slice(0, 4).map((member) => ({
    id: 21, season_id: 1, date: "2026-10-24", activity: "Poker", game: "", location: "Studio", notes: "", member_id: member.id, present: 1
  }));
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("discord_record_metadata")) return { results: [] };
          if (sql.includes("discord_archive_notes")) return { results: [] };
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: currentMembers };
          if (sql.includes("FROM gatherings")) return { results: rows };
          return { results: [] };
        }
      };
    }
  };
  const state = await loadAppState(db);
  assert.equal(state.seasons[0].sessions[0].attendanceComplete, false);
});

test("Discord records keep the historical six-person data separate from active members", async () => {
  const allMembers = [
    { id: "s", name: "Sterling", is_active: 1 },
    { id: "a", name: "Adam", is_active: 1 },
    { id: "j", name: "Julian", is_active: 1 },
    { id: "n", name: "Nathan", is_active: 1 },
    { id: "i", name: "Isaiah", is_active: 1 },
    { id: "john", name: "John", is_active: 0 }
  ];
  const archiveRows = [
    {
      id: 99, year: "2026", date: "2026-04-26", activity: "Board games", game: "Star Realms",
      location: "Sterling's House", event_title: "Star Realms at Sterling's house", event_label: "April 26, star realms at sterling's house",
      source_posted_at: "2026-04-26 21:27", date_confidence: "explicit", source_note: "Last tally in the pasted log.",
      member_id: "john", status: "absent", source_strikes: 3, beer_markers: ""
    },
    {
      id: 99, year: "2026", date: "2026-04-26", activity: "Board games", game: "Star Realms",
      location: "Sterling's House", event_title: "Star Realms at Sterling's house", event_label: "April 26, star realms at sterling's house",
      source_posted_at: "2026-04-26 21:27", date_confidence: "explicit", source_note: "Last tally in the pasted log.",
      member_id: "a", status: "present", source_strikes: 0, beer_markers: ""
    }
  ];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("discord_record_metadata")) return { results: archiveRows };
          if (sql.includes("discord_archive_notes")) return { results: [] };
          if (sql.includes("FROM seasons")) return { results: [
            { id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 },
            { id: 2, name: "2026", closed: 1, imported: 1, is_current: 0 }
          ] };
          if (sql.includes("FROM members")) return { results: allMembers };
          if (sql.includes("FROM gatherings")) return { results: [] };
          return { results: [] };
        }
      };
    }
  };
  const state = await loadAppState(db);
  assert.deepEqual(state.members.map((member) => member.id), ["s", "a", "j", "n", "i"]);
  assert.deepEqual(state.discordMembers.map((member) => member.id), ["a", "n", "john", "j", "s", "i"]);
  assert.equal(state.discordEvents.length, 1);
  assert.equal(state.discordEvents[0].attendance.john.status, "absent");
  assert.equal(state.discordEvents[0].attendance.john.strikes, 3);
  assert.equal(state.discordEvents[0].attendance.a.status, "present");
  assert.equal(state.seasons[0].sessions.length, 0);
});

test("the live tracker still loads before the Discord import migration is run", async () => {
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("discord_record_metadata")) throw new Error("no such table: discord_record_metadata");
          if (sql.includes("discord_archive_notes")) throw new Error("no such table: discord_archive_notes");
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: members.map((member) => ({ ...member, is_active: 1 })) };
          return { results: [] };
        }
      };
    }
  };
  const state = await loadAppState(db);
  assert.equal(state.currentSeasonId, 1);
  assert.equal(state.discordEvents.length, 0);
  assert.equal(state.members.length, 5);
});

test('the lightweight startup request excludes imported gatherings and archive queries', async () => {
  const queries = [];
  const db = { prepare(sql) { queries.push(sql); return { all: async () => ({ results: sql.includes('FROM seasons') && !sql.includes('FROM gatherings') ? [{ id: 1, name: '2026', closed: 0, imported: 0, is_current: 1 }] : [] }) }; } };
  const response = await onRequest({ request: new Request('https://brotime-attend.pages.dev/api/state?scope=live'), env: env(db) });
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.currentSeasonId, 1);
  assert.deepEqual(data.discordEvents, []);
  assert.equal(queries.some(sql => sql.includes('discord_record_metadata')), false);
  assert.equal(queries.some(sql => sql.includes('discord_archive_notes')), false);
  assert.ok(queries.some(sql => sql.includes('WHERE imported = 0')));
});

test('activity details are required and Title Case categories normalize while Mixed Activities omits details', () => {
  const base = { date: '2026-10-23', location: 'Studio', attendance };
  const board = validateGathering({ ...base, activity: 'board games', game: 'Star Realms' }, members.map(m => m.id));
  assert.equal(board.activity, 'Board Games');
  assert.equal(board.game, 'Star Realms');
  const movie = validateGathering({ ...base, activity: 'movie night', game: 'Dune 1' }, members.map(m => m.id));
  assert.equal(movie.activity, 'Movie Night');
  const mixed = validateGathering({ ...base, activity: 'mixed activities', game: 'Star Realms' }, members.map(m => m.id));
  assert.equal(mixed.activity, 'Mixed Activities');
  assert.equal(mixed.game, '');
  assert.throws(() => validateGathering({ ...base, activity: 'Poker', game: '' }, members.map(m => m.id)), (error) => error instanceof ApiError && error.status === 400);
});

test('beer payment accepts a valid local paidOn date and rejects invalid dates', async () => {
  const inserted = [];
  const db = {
    prepare(sql) {
      return {
        bind(...values) {
          this.values = values;
          return this;
        },
        async first() {
          if (sql.includes("FROM members")) return { name: "Adam" };
          if (sql.includes("FROM seasons")) return { id: 1, name: "2026" };
          return null;
        },
        async run() {
          inserted.push({ sql, values: this.values });
          return { success: true, meta: { changes: 1 } };
        }
      };
    }
  };
  const okRes = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/payments", {
      method: "POST",
      headers: { ...sameOriginHeaders, "content-type": "application/json" },
      body: JSON.stringify({ memberId: "a", paidOn: "2026-11-22" })
    }),
    env: env(db)
  });
  assert.equal(okRes.status, 200);
  assert.equal(inserted[0].values[2], "2026-11-22");

  const badRes = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/payments", {
      method: "POST",
      headers: { ...sameOriginHeaders, "content-type": "application/json" },
      body: JSON.stringify({ memberId: "a", paidOn: "2026-02-30" })
    }),
    env: env(db)
  });
  assert.equal(badRes.status, 400);
});

test("when EDIT_PIN is configured, reads stay public while writes require a valid signed session cookie", async () => {
  const db = new FakeDatabase();
  const pinEnv = { DB: db, EDIT_PIN: "7190" };

  // Public state read succeeds and reports pinRequired + unlocked:false
  const stateRes = await onRequest({
    request: new Request("https://brotime719.com/api/state?scope=live"),
    env: pinEnv
  });
  assert.equal(stateRes.status, 200);
  const stateJson = await stateRes.json();
  assert.equal(stateJson.pinRequired, true);
  assert.equal(stateJson.unlocked, false);

  // Write without cookie is rejected with 401
  const blockedRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-28", activity: "Poker", location: "Studio", attendance })
    }),
    env: pinEnv
  });
  assert.equal(blockedRes.status, 401);
  assert.equal(db.batches.length, 0);

  // Wrong PIN is rejected with 401
  const wrongPinRes = await onRequest({
    request: new Request("https://brotime719.com/api/unlock", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ pin: "0000" })
    }),
    env: pinEnv
  });
  assert.equal(wrongPinRes.status, 401);

  // Right PIN sets an HttpOnly Secure cookie
  const unlockRes = await onRequest({
    request: new Request("https://brotime719.com/api/unlock", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ pin: "7190" })
    }),
    env: pinEnv
  });
  assert.equal(unlockRes.status, 200);
  const setCookie = unlockRes.headers.get("set-cookie") || "";
  assert.match(setCookie, /brotime_edit=v2\.[a-f0-9]{32}\.\d{9,12}\.[a-f0-9]{64}/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Secure/i);
  const cookiePair = setCookie.split(";")[0];

  // Subsequent state read reports unlocked:true and write succeeds
  const unlockedState = await (await onRequest({
    request: new Request("https://brotime719.com/api/state?scope=live", { headers: { cookie: cookiePair } }),
    env: pinEnv
  })).json();
  assert.equal(unlockedState.unlocked, true);

  const allowedRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings", {
      method: "POST",
      headers: { origin: "https://brotime719.com", cookie: cookiePair, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-28", activity: "Poker", game: "Texas Hold'em", location: "Studio", attendance })
    }),
    env: pinEnv
  });
  assert.equal(allowedRes.status, 200);

  // Rotating EDIT_PIN invalidates the previous cookie immediately
  const rotatedRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings", {
      method: "POST",
      headers: { origin: "https://brotime719.com", cookie: cookiePair, "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-11-28", activity: "Poker", game: "Texas Hold'em", location: "Studio", attendance })
    }),
    env: { DB: db, EDIT_PIN: "9999" }
  });
  assert.equal(rotatedRes.status, 401);

  // Locking clears the cookie
  const lockRes = await onRequest({
    request: new Request("https://brotime719.com/api/lock", {
      method: "POST",
      headers: { origin: "https://brotime719.com", cookie: cookiePair }
    }),
    env: pinEnv
  });
  assert.equal(lockRes.status, 200);
  assert.match(lockRes.headers.get("set-cookie") || "", /Max-Age=0/i);
});

test("edit cookies enforce expiration on the server and reject stale-year or concurrent overwrites", async () => {
  const pinEnv = { EDIT_PIN: "7190" };
  const req = new Request("https://brotime719.com/api/unlock");
  const cookieHeader = await createEditCookie(req, pinEnv, { nowSec: 1700000000, maxAge: 60 });
  const cookiePair = cookieHeader.split(";")[0];
  const withCookie = new Request("https://brotime719.com/api/state", { headers: { cookie: cookiePair } });
  assert.equal(await hasValidEditSession(withCookie, pinEnv, 1700000030), true);
  assert.equal(await hasValidEditSession(withCookie, pinEnv, 1700000061), false);

  // Stale-year tab save rejected with 409
  const staleSeasonDb = new FakeDatabase();
  staleSeasonDb.currentSeason = { id: 2, name: "2027" };
  const staleRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ date: "2026-12-20", activity: "Poker", game: "Texas Hold'em", location: "Studio", attendance, expectedSeasonId: 1 })
    }),
    env: env(staleSeasonDb)
  });
  assert.equal(staleRes.status, 409);

  // Concurrent edit conflict rejected with 409 when expectedSnapshot differs from current DB row
  const currentRow = { id: 71, date: "2026-10-25", activity: "Video Games", game: "Wardogs", location: "Studio", notes: "updated by someone else" };
  const currentAttRows = [
    { member_id: "s", present: 1 }, { member_id: "a", present: 1 }, { member_id: "j", present: 1 }, { member_id: "n", present: 1 }, { member_id: "i", present: 1 }
  ];
  const conflictDb = {
    prepare(sql) {
      return {
        bind() { return this; },
        async first() {
          if (sql.includes("FROM seasons WHERE is_current")) return { id: 1, name: "2026" };
          if (sql.includes("FROM gatherings WHERE season_id = ? AND date = ?")) return null;
          if (sql.includes("SELECT id, date, activity, notes, game, location FROM gatherings")) return currentRow;
          return null;
        },
        async all() {
          if (sql.includes("FROM members WHERE is_active")) return { results: members };
          if (sql.includes("FROM attendance WHERE gathering_id")) return { results: currentAttRows };
          return { results: [] };
        }
      };
    },
    async batch() { return [{ results: [{ id: 71 }] }]; }
  };
  const conflictRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings/71", {
      method: "PUT",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-10-25", activity: "Video Games", game: "Wardogs", location: "Studio", notes: "my edit", attendance,
        expectedSeasonId: 1,
        expectedSnapshot: { date: "2026-10-25", activity: "Video Games", game: "Wardogs", location: "Studio", notes: "old note", attendance }
      })
    }),
    env: env(conflictDb)
  });
  assert.equal(conflictRes.status, 409);

  const okEditRes = await onRequest({
    request: new Request("https://brotime719.com/api/gatherings/71", {
      method: "PUT",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-10-25", activity: "Video Games", game: "Wardogs", location: "Studio", notes: "my edit", attendance,
        expectedSeasonId: 1,
        expectedSnapshot: { date: "2026-10-25", activity: "Video Games", game: "Wardogs", location: "Studio", notes: "updated by someone else", attendance: { s: true, a: true, j: true, n: true, i: true } }
      })
    }),
    env: env(conflictDb)
  });
  assert.equal(okEditRes.status, 200);
});

test("multi-activity gatherings and disc golf course-only entries validate and persist cleanly", async () => {
  const memberIds = ["s", "a", "j", "n", "i"];
  const discOnly = validateGathering({
    date: "2026-07-27",
    activity: "Disc Golf",
    game: "Aviary",
    location: "",
    attendance
  }, memberIds);
  assert.equal(discOnly.game, "Aviary");
  assert.equal(discOnly.location, "Aviary");
  assert.deepEqual(discOnly.activities, [{ activity: "Disc Golf", game: "Aviary", location: "Aviary" }]);

  const multi = validateGathering({
    date: "2026-08-10",
    activities: [
      { activity: "Disc Golf", game: "Cottonwood", location: "" },
      { activity: "Video Games", game: "Battlefield 6", location: "Studio" }
    ],
    attendance
  }, memberIds);
  assert.equal(multi.activity, "Disc Golf + Video Games");
  assert.equal(multi.activities.length, 2);
  assert.equal(multi.activities[0].location, "Cottonwood");
  assert.equal(multi.activities[1].game, "Battlefield 6");

  const db = new FakeDatabase();
  const res = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/gatherings", {
      method: "POST",
      headers: { ...sameOriginHeaders, "content-type": "application/json" },
      body: JSON.stringify({
        date: "2026-08-10",
        activities: [
          { activity: "Disc Golf", game: "Cottonwood", location: "" },
          { activity: "Board Games", game: "Zombicide", location: "Nathan's House" }
        ],
        attendance
      })
    }),
    env: env(db)
  });
  assert.equal(res.status, 200);
  // 1 gathering insert + 5 attendance inserts + 2 gathering_activities inserts
  assert.equal(db.batches[0].length, 8);
});

test("Pool activity and game values normalize to Billiards in API validation and state loading", async () => {
  const memberIds = members.map((m) => m.id);
  const validated = validateGathering({
    date: "2026-11-15",
    activity: "Pool",
    game: "pool",
    location: "The Crooked Cue",
    attendance
  }, memberIds);
  assert.equal(validated.activity, "Billiards");
  assert.equal(validated.game, "Billiards");
  assert.deepEqual(validated.activities, [{ activity: "Billiards", game: "Billiards", location: "The Crooked Cue" }]);

  const rows = [{
    id: 37, season_id: 1, date: "2025-06-16", activity: "Billiards", game: "Pool",
    location: "The Crooked Cue", notes: "", member_id: "s", present: 1
  }];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2025", closed: 1, imported: 1, is_current: 0 }] };
          if (sql.includes("FROM members")) return { results: [{ id: "s", name: "Sterling", is_active: 1 }] };
          if (sql.includes("FROM gatherings")) return { results: rows };
          return { results: [] };
        }
      };
    }
  };
  const state = await loadAppState(db);
  assert.deepEqual(state.seasons[0].sessions[0].activities, [
    { activity: "Billiards", game: "Billiards", location: "The Crooked Cue" }
  ]);
});

test("POST /api/forecast enforces origin, PIN, and GEMINI_API_KEY configuration, and calls Gemini Decisions + Interactions APIs", async () => {
  const memberList = [
    { id: "s", name: "Sterling", is_active: 1 },
    { id: "a", name: "Adam", is_active: 1 },
    { id: "j", name: "Julian", is_active: 1 },
    { id: "n", name: "Nathan", is_active: 1 },
    { id: "i", name: "Isaiah", is_active: 1 }
  ];
  const attendanceRows = [
    // Sunday full house at Studio (Board Games)
    ...memberList.map((m) => ({
      id: 1, season_id: 1, date: "2026-10-25", activity: "Board Games", game: "Pummel Party",
      location: "Studio", notes: "", member_id: m.id, present: 1
    })),
    // Monday away night where Adam & Nathan missed (giving Adam strikes)
    ...memberList.map((m) => ({
      id: 2, season_id: 1, date: "2026-11-02", activity: "Video Games", game: "Wardogs",
      location: "Adam's House", notes: "", member_id: m.id, present: m.id === "a" || m.id === "n" ? 0 : 1
    })),
    // Three more misses for Adam so Adam reaches 4/5 live strikes
    ...["2026-11-09", "2026-11-16", "2026-11-23"].flatMap((date, idx) =>
      memberList.map((m) => ({
        id: 3 + idx, season_id: 1, date, activity: "Video Games", game: "Wardogs",
        location: "Studio", notes: "", member_id: m.id, present: m.id === "a" ? 0 : 1
      }))
    )
  ];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: memberList };
          if (sql.includes("FROM gatherings")) return { results: attendanceRows };
          return { results: [] };
        }
      };
    }
  };

  // GET /api/state exposes aiEnabled: false without GEMINI_API_KEY and true with it
  const stateNoAi = await (await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/state"),
    env: { DB: db }
  })).json();
  assert.equal(stateNoAi.aiEnabled, false);

  const stateWithAi = await (await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/state"),
    env: { DB: db, GEMINI_API_KEY: "test-key" }
  })).json();
  assert.equal(stateWithAi.aiEnabled, true);

  // Rejects cross-origin
  const crossOrigin = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/forecast", {
      method: "POST",
      headers: { origin: "https://evil.example", "content-type": "application/json" },
      body: JSON.stringify({ day: "Monday" })
    }),
    env: { DB: db, GEMINI_API_KEY: "test-key" }
  });
  assert.equal(crossOrigin.status, 403);

  // Enforces EDIT_PIN when configured
  const locked = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/forecast", {
      method: "POST",
      headers: { ...sameOriginHeaders, "content-type": "application/json" },
      body: JSON.stringify({ day: "Monday" })
    }),
    env: { DB: db, EDIT_PIN: "9999", GEMINI_API_KEY: "test-key" }
  });
  assert.equal(locked.status, 401);

  // Returns clear 503 when GEMINI_API_KEY is not configured
  const missingKey = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/forecast", {
      method: "POST",
      headers: { ...sameOriginHeaders, "content-type": "application/json" },
      body: JSON.stringify({ day: "Monday" })
    }),
    env: { DB: db }
  });
  assert.equal(missingKey.status, 503);

  // End-to-end call with unlocked PIN cookie + mocked Gemini Decisions & Interactions fetch
  const editCookie = await createEditCookie(
    new Request("https://brotime-attend.pages.dev/api/unlock"),
    { EDIT_PIN: "9999" }
  );
  const calls = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, headers: init.headers, body });
    if (url.endsWith("/v1beta/decisions")) {
      return new Response(JSON.stringify({
        answers: {
          attend_a: { type: "noul", noul: 0.62, confidence: 0.62 },
          attend_i: { type: "noul", noul: 0.91, confidence: 0.91 },
          attend_j: { type: "noul", noul: 0.88, confidence: 0.88 },
          attend_n: { type: "noul", noul: 0.74, confidence: 0.74 },
          attend_s: { type: "noul", noul: 0.93, confidence: 0.93 },
          full_house: { type: "noul", noul: 0.41, confidence: 0.59 },
          retention_risk: { type: "score", score: 1.05, confidence: 0.68 }
        },
        usage: { total_input_tokens: 420, total_output_tokens: 0, total_tokens: 420 }
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (url.endsWith("/v1beta/interactions")) {
      return new Response(JSON.stringify({
        id: "int_123",
        status: "completed",
        steps: [{
          type: "model_output",
          content: [{
            type: "text",
            text: JSON.stringify({
              verdict: "Monday puts Adam at risk despite 4/5 beer pressure; Sunday at Studio lifts odds sharply.",
              memberNotes: [
                { id: "a", factor: "Missed last 4 Mondays; at 4/5 strikes so next miss owes a beer." },
                { id: "n", factor: "Skipped the only Monday away night; reliable at Studio." }
              ],
              tweaks: [
                {
                  title: "Switch to Sunday at Studio",
                  detail: "Sunday Board Games at Studio hit a 5/5 full house.",
                  impact: "+0.7 expected",
                  day: "Sunday",
                  activity: "Board Games",
                  location: "Studio"
                },
                {
                  title: "Send Adam a 4/5 strike nudge",
                  detail: "Adam is one absence away from owing a beer.",
                  impact: "Protects Adam",
                  day: "",
                  activity: "",
                  location: ""
                }
              ]
            })
          }]
        }]
      }), { status: 200, headers: { "content-type": "application/json" } });
    }
    throw new Error("Unexpected URL: " + url);
  };

  const okRes = await onRequest({
    request: new Request("https://brotime-attend.pages.dev/api/forecast", {
      method: "POST",
      headers: {
        ...sameOriginHeaders,
        cookie: editCookie.split(";")[0],
        "content-type": "application/json"
      },
      body: JSON.stringify({ day: "Monday", activity: "Disc Golf", location: "Studio" })
    }),
    env: { DB: db, EDIT_PIN: "9999", GEMINI_API_KEY: "test-gemini-key", _geminiFetch: fakeFetch }
  });
  assert.equal(okRes.status, 200);
  const forecast = await okRes.json();

  // Verify exact Gemini API wire contracts
  assert.equal(calls.length, 2);
  assert.equal(calls[0].url, "https://generativelanguage.googleapis.com/v1beta/decisions");
  assert.equal(calls[0].headers["x-goog-api-key"], "test-gemini-key");
  assert.equal(calls[0].body.model, "gemini-decision-1");
  assert.equal(calls[0].body.questions.attend_a.type, "noul");
  assert.match(calls[0].body.questions.attend_a.instructions, /Adam/);
  assert.equal(calls[0].body.questions.retention_risk.type, "score");

  assert.equal(calls[1].url, "https://generativelanguage.googleapis.com/v1beta/interactions");
  assert.equal(calls[1].headers["x-goog-api-key"], "test-gemini-key");
  assert.equal(calls[1].headers["Api-Revision"], "2026-05-20");
  assert.equal(calls[1].body.model, "gemini-4-hydrogen");
  assert.equal(calls[1].body.store, false);
  assert.equal(calls[1].body.generation_config.thinking_level, "low");
  assert.equal(calls[1].body.generation_config.temperature, undefined);
  assert.equal(calls[1].body.response_format.mime_type, "application/json");

  // Disc Golf cleared Studio location automatically
  assert.deepEqual(forecast.proposal, { day: "Monday", activity: "Disc Golf", location: "" });
  assert.equal(forecast.summary.fullHousePct, 41);
  assert.equal(forecast.summary.expectedHeadcount, 4.1);
  assert.equal(forecast.summary.riskLevel, "moderate");
  assert.equal(forecast.summary.sampleSize, 5);
  // Members are sorted lowest probability first so highest risk surfaces first
  assert.equal(forecast.members[0].id, "a");
  assert.equal(forecast.members[0].pct, 62);
  assert.equal(forecast.members[0].strikes, 4);
  assert.equal(forecast.members[0].tier, "risk");
  assert.match(forecast.members[0].factor, /4\/5 strikes/);
  assert.equal(forecast.tweaks.length, 2);
  assert.equal(forecast.tweaks[0].day, "Sunday");
  assert.equal(forecast.tweaks[0].location, "Studio");
});

test("Discord OAuth locks all API routes to allowlisted Discord IDs while preserving EDIT_PIN on writes", async () => {
  const memberList = [
    { id: "s", name: "Sterling", is_active: 1 },
    { id: "a", name: "Adam", is_active: 1 }
  ];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: memberList };
          return { results: [] };
        }
      };
    }
  };

  // Partial Discord configuration fails closed (503)
  const partialRes = await onRequest({
    request: new Request("https://brotime719.com/api/state"),
    env: { DB: db, DISCORD_CLIENT_ID: "cid-123" }
  });
  assert.equal(partialRes.status, 503);

  const discordEnv = {
    DB: db,
    DISCORD_CLIENT_ID: "cid-123",
    DISCORD_CLIENT_SECRET: "csec-xyz",
    SESSION_SECRET: "super-secret-signing-key",
    ALLOWED_DISCORD_IDS: "111111111111111111, sterling:222222222222222222",
    EDIT_PIN: "7190"
  };

  // Unauthenticated visitor is blocked from /api/state and /api/unlock with authRequired: true
  const blockedState = await onRequest({
    request: new Request("https://brotime719.com/api/state"),
    env: discordEnv
  });
  assert.equal(blockedState.status, 401);
  const blockedBody = await blockedState.json();
  assert.equal(blockedBody.authRequired, true);
  assert.equal(blockedBody.authenticated, false);
  assert.equal(blockedBody.seasons, undefined);

  const blockedUnlock = await onRequest({
    request: new Request("https://brotime719.com/api/unlock", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ pin: "7190" })
    }),
    env: discordEnv
  });
  assert.equal(blockedUnlock.status, 401);
  assert.equal((await blockedUnlock.json()).authRequired, true);

  // Step 1: Start Discord OAuth -> 302 to discord.com with state cookie
  const startRes = await onRequest({
    request: new Request("https://brotime719.com/api/auth/discord"),
    env: discordEnv
  });
  assert.equal(startRes.status, 302);
  const redirectUrl = new URL(startRes.headers.get("location"));
  assert.equal(redirectUrl.origin, "https://discord.com");
  assert.equal(redirectUrl.searchParams.get("client_id"), "cid-123");
  assert.equal(redirectUrl.searchParams.get("scope"), "identify");
  assert.equal(redirectUrl.searchParams.get("redirect_uri"), "https://brotime719.com/api/auth/discord/callback");
  const stateNonce = redirectUrl.searchParams.get("state");
  const stateCookie = startRes.headers.get("set-cookie").split(";")[0];

  // Tampered state is rejected
  const badStateRes = await onRequest({
    request: new Request("https://brotime719.com/api/auth/discord/callback?code=abc&state=deadbeef", {
      headers: { cookie: stateCookie }
    }),
    env: discordEnv
  });
  assert.equal(badStateRes.status, 302);
  assert.equal(badStateRes.headers.get("location"), "/?auth=expired");

  // Non-allowlisted Discord user is denied
  const fakeDiscordFetch = (discordUserId) => async (url) => {
    if (url.includes("/oauth2/token")) {
      return new Response(JSON.stringify({ access_token: "tok-123" }), { status: 200 });
    }
    if (url.includes("/users/@me")) {
      return new Response(JSON.stringify({ id: discordUserId, username: "tester" }), { status: 200 });
    }
    throw new Error("Unexpected Discord URL: " + url);
  };

  const deniedRes = await onRequest({
    request: new Request(`https://brotime719.com/api/auth/discord/callback?code=abc&state=${stateNonce}`, {
      headers: { cookie: stateCookie }
    }),
    env: { ...discordEnv, _discordFetch: fakeDiscordFetch("999999999999999999") }
  });
  assert.equal(deniedRes.status, 302);
  assert.equal(deniedRes.headers.get("location"), "/?auth=denied");

  // Allowlisted BroTime user succeeds and receives signed brotime_session cookie
  const okCallback = await onRequest({
    request: new Request(`https://brotime719.com/api/auth/discord/callback?code=abc&state=${stateNonce}`, {
      headers: { cookie: stateCookie }
    }),
    env: { ...discordEnv, _discordFetch: fakeDiscordFetch("222222222222222222") }
  });
  assert.equal(okCallback.status, 302);
  assert.equal(okCallback.headers.get("location"), "/");
  const setCookies = okCallback.headers.getSetCookie();
  const sessionCookie = setCookies.find((c) => c.startsWith("brotime_session=")).split(";")[0];

  // Signed-in BroTime member can read /api/state, and PIN is still required for editing
  const okState = await onRequest({
    request: new Request("https://brotime719.com/api/state", {
      headers: { cookie: sessionCookie }
    }),
    env: discordEnv
  });
  assert.equal(okState.status, 200);
  const stateJson = await okState.json();
  assert.equal(stateJson.authRequired, true);
  assert.equal(stateJson.authenticated, true);
  assert.equal(stateJson.pinRequired, true);
  assert.equal(stateJson.unlocked, false);

  // Removing their ID from ALLOWED_DISCORD_IDS immediately revokes their session
  const revokedState = await onRequest({
    request: new Request("https://brotime719.com/api/state", {
      headers: { cookie: sessionCookie }
    }),
    env: { ...discordEnv, ALLOWED_DISCORD_IDS: "111111111111111111" }
  });
  assert.equal(revokedState.status, 401);

  // Logout clears both session and edit cookies
  const logoutRes = await onRequest({
    request: new Request("https://brotime719.com/api/auth/logout", {
      method: "POST",
      headers: { origin: "https://brotime719.com", cookie: sessionCookie }
    }),
    env: discordEnv
  });
  assert.equal(logoutRes.status, 200);
  const cleared = logoutRes.headers.getSetCookie().join("\n");
  assert.match(cleared, /brotime_session=;/);
  assert.match(cleared, /brotime_edit=;/);
});

test("POST /api/forecast caches identical setups in D1 and enforces the daily Gemini call cap", async () => {
  const memberList = [
    { id: "a", name: "Adam", is_active: 1 },
    { id: "i", name: "Isaiah", is_active: 1 },
    { id: "j", name: "Julian", is_active: 1 },
    { id: "n", name: "Nathan", is_active: 1 },
    { id: "s", name: "Sterling", is_active: 1 }
  ];
  const attendanceRows = memberList.map((m) => ({
    id: 1, season_id: 1, date: "2026-10-25", activity: "Board Games", game: "Pummel Party",
    location: "Studio", notes: "", member_id: m.id, present: 1
  }));
  const cacheRows = new Map();
  const usageRows = new Map();

  const db = {
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...vals) { bound = vals; return stmt; },
        async all() {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: memberList };
          if (sql.includes("FROM gatherings")) return { results: attendanceRows };
          return { results: [] };
        },
        async first() {
          if (sql.includes("FROM forecast_cache")) {
            const entry = cacheRows.get(bound[0]);
            return entry ? { response_json: entry.response_json } : null;
          }
          if (sql.includes("FROM ai_daily_usage")) {
            const count = usageRows.get(bound[0]);
            return count == null ? null : { call_count: count };
          }
          return null;
        },
        async run() {
          if (sql.startsWith("CREATE TABLE")) return { success: true, meta: { changes: 0 } };
          if (sql.includes("INSERT INTO ai_daily_usage")) {
            if (!usageRows.has(bound[0])) usageRows.set(bound[0], 0);
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes("SET call_count = call_count + 1")) {
            const cur = usageRows.get(bound[0]) || 0;
            if (cur < bound[1]) {
              usageRows.set(bound[0], cur + 1);
              return { success: true, meta: { changes: 1 } };
            }
            return { success: true, meta: { changes: 0 } };
          }
          if (sql.includes("SET call_count = MAX(0, call_count - 1)")) {
            const cur = usageRows.get(bound[0]) || 0;
            usageRows.set(bound[0], Math.max(0, cur - 1));
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes("INSERT INTO forecast_cache")) {
            cacheRows.set(bound[0], { state_fingerprint: bound[4], response_json: bound[5] });
            return { success: true, meta: { changes: 1 } };
          }
          if (sql.includes("DELETE FROM forecast_cache")) {
            for (const [k, v] of cacheRows.entries()) {
              if (v.state_fingerprint !== bound[0]) cacheRows.delete(k);
            }
            return { success: true, meta: { changes: 1 } };
          }
          return { success: true, meta: { changes: 1 } };
        }
      };
      return stmt;
    }
  };

  let geminiCalls = 0;
  const fakeFetch = async (url) => {
    geminiCalls++;
    if (url.endsWith("/v1beta/decisions")) {
      return new Response(JSON.stringify({
        answers: {
          attend_a: { type: "noul", noul: 0.9, confidence: 0.9 },
          attend_i: { type: "noul", noul: 0.9, confidence: 0.9 },
          attend_j: { type: "noul", noul: 0.9, confidence: 0.9 },
          attend_n: { type: "noul", noul: 0.9, confidence: 0.9 },
          attend_s: { type: "noul", noul: 0.9, confidence: 0.9 },
          full_house: { type: "noul", noul: 0.72, confidence: 0.72 },
          retention_risk: { type: "score", score: 0.3, confidence: 0.8 }
        }
      }), { status: 200 });
    }
    return new Response(JSON.stringify({
      status: "completed",
      steps: [{
        type: "model_output",
        content: [{
          type: "text",
          text: JSON.stringify({
            verdict: "Strong full-house setup.",
            memberNotes: [],
            tweaks: [
              { title: "Keep Studio", detail: "Studio had 100% turnout.", impact: "Best fit", day: null, activity: null, location: null },
              { title: "Try Board Games", detail: "High attendance.", impact: "Safe pick", day: null, activity: null, location: null }
            ]
          })
        }]
      }]
    }), { status: 200 });
  };

  const runReq = (payload) => onRequest({
    request: new Request("https://brotime719.com/api/forecast", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify(payload)
    }),
    env: { DB: db, GEMINI_API_KEY: "test-key", GEMINI_DAILY_LIMIT: "2", _geminiFetch: fakeFetch }
  });

  // 1st call: cache miss -> calls Gemini (2 HTTP requests: decisions + interactions)
  const r1 = await (await runReq({ day: "Sunday", activity: "Board Games", location: "Studio" })).json();
  assert.equal(r1.cached, false);
  assert.deepEqual(r1.quota, { used: 1, limit: 2, remaining: 1 });
  assert.equal(geminiCalls, 2);

  // 2nd identical call: cache hit -> 0 Gemini calls, quota untouched
  const r2 = await (await runReq({ day: "Sunday", activity: "Board Games", location: "Studio" })).json();
  assert.equal(r2.cached, true);
  assert.deepEqual(r2.quota, { used: 1, limit: 2, remaining: 1 });
  assert.equal(geminiCalls, 2);

  // 3rd call (different setup): uses 2nd and final daily slot
  const r3 = await (await runReq({ day: "Monday", activity: "Poker", location: "Studio" })).json();
  assert.equal(r3.cached, false);
  assert.deepEqual(r3.quota, { used: 2, limit: 2, remaining: 0 });
  assert.equal(geminiCalls, 4);

  // 4th call (new uncached setup): blocked by daily cap (429)
  const r4 = await runReq({ day: "Monday", activity: "Billiards", location: "" });
  assert.equal(r4.status, 429);
  assert.equal(geminiCalls, 4);

  // Previously cached setup STILL works even after hitting daily cap!
  const r5 = await runReq({ day: "Sunday", activity: "Board Games", location: "Studio" });
  assert.equal(r5.status, 200);
  assert.equal((await r5.json()).cached, true);
  assert.equal(geminiCalls, 4);

  // Attendance mutation invalidates fingerprint -> misses cache and hits daily cap
  attendanceRows[0].present = 0;
  const r6 = await runReq({ day: "Sunday", activity: "Board Games", location: "Studio" });
  assert.equal(r6.status, 429);
});

test("POST /api/forecast automatically falls back to gemini-3.5-flash-lite when gemini-4-hydrogen returns 503", async () => {
  const memberList = [
    { id: "a", name: "Adam", is_active: 1 },
    { id: "s", name: "Sterling", is_active: 1 }
  ];
  const db = {
    prepare(sql) {
      return {
        all: async () => {
          if (sql.includes("FROM seasons")) return { results: [{ id: 1, name: "2026", closed: 0, imported: 0, is_current: 1 }] };
          if (sql.includes("FROM members")) return { results: memberList };
          return { results: [] };
        }
      };
    }
  };
  const advisorModelsTried = [];
  const fakeFetch = async (url, init) => {
    const body = JSON.parse(init.body);
    if (url.endsWith("/v1beta/decisions")) {
      return new Response(JSON.stringify({
        answers: {
          attend_a: { type: "noul", noul: 0.8, confidence: 0.8 },
          attend_s: { type: "noul", noul: 0.9, confidence: 0.9 },
          full_house: { type: "noul", noul: 0.72, confidence: 0.72 },
          retention_risk: { type: "score", score: 0.4, confidence: 0.75 }
        }
      }), { status: 200 });
    }
    advisorModelsTried.push(body.model);
    if (body.model === "gemini-4-hydrogen") {
      return new Response(JSON.stringify({
        error: { message: "gemini-4-hydrogen is currently experiencing high demand." }
      }), { status: 503 });
    }
    return new Response(JSON.stringify({
      status: "completed",
      steps: [{
        type: "model_output",
        content: [{
          type: "text",
          text: JSON.stringify({
            verdict: "Fallback model answered cleanly.",
            memberNotes: [],
            tweaks: [
              { title: "Host at Studio", detail: "Studio keeps attendance high.", impact: "Steady", day: "", activity: "", location: "Studio" },
              { title: "Confirm early", detail: "Early check-in cuts misses.", impact: "Low risk", day: "", activity: "", location: "" }
            ]
          })
        }]
      }]
    }), { status: 200 });
  };

  const res = await onRequest({
    request: new Request("https://brotime719.com/api/forecast", {
      method: "POST",
      headers: { origin: "https://brotime719.com", "content-type": "application/json" },
      body: JSON.stringify({ day: "Sunday" })
    }),
    env: { DB: db, GEMINI_API_KEY: "test-key", _geminiFetch: fakeFetch }
  });
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.deepEqual(advisorModelsTried, ["gemini-4-hydrogen", "gemini-3.5-flash-lite"]);
  assert.equal(json.models.advisor, "gemini-3.5-flash-lite");
  assert.equal(json.summary.verdict, "Fallback model answered cleanly.");
});




