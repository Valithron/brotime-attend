import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appFiles = ["config.js", "rules.js", "data.js", "actions.js", "selectors.js", "component.js"];

function makeContext(overrides = {}) {
  class DCLogic {
    setState(patch) { this.state = { ...this.state, ...patch }; }
  }
  const context = {
    console, Date, Intl, Math, Number, String, Object, Array, Set, JSON, URL, URLSearchParams,
    setTimeout, clearTimeout, DCLogic,
    navigator: { clipboard: { writeText: async () => {} } },
    document: { querySelector: () => null },
    window: {},
    ...overrides
  };
  const source = appFiles.map((file) => fs.readFileSync(path.join(root, "src", "app", file), "utf8")).join("\n\n");
  vm.createContext(context);
  vm.runInContext(source + "\nthis.ComponentForTest = Component; this.SelectorsForTest = SELECTORS; this.sessionRowForTest = sessionRow;", context);
  return context;
}

const ids = ["a", "i", "j", "n", "s"];
const names = ["Adam", "Isaiah", "Julian", "Nathan", "Sterling"];

function session(count, date = "2026-10-18", extra = {}) {
  const att = Object.fromEntries(ids.map((id, index) => [id, index < count]));
  return { id: 1, date, activity: "Gaming", game: "WARDOGS", location: "Discord", notes: "", att, attendanceComplete: true, ...extra };
}

function shareFor(context, sessions, paid = {}) {
  return context.buildShareContext({ today: "2026-10-24", share: { status: "idle", text: "", error: "", id: null } }, { sessions, paid });
}

test("the attendance mug uses the matching art, five interior rows, and bottom-up names at every level", () => {
  const context = makeContext();
  const expected = [
    [0, ["  |         |__", "  |         |  \\", "  |         |   |", "  |         |   |", "  |   o  °  |__/", "  |  .oOo.  |", "  '========='", "      0/5"]],
    [1, ["  |         |__", "  |         |  \\", "  |         |   |", "  |         |   |", "  |~~~~o~~~~|__/", "  | Adam    |", "  '========='", "      1/5"]],
    [2, ["  |         |__", "  |         |  \\", "  |         |   |", "  |~o~~~~o~~|   |", "  | Adam    |__/", "  | Isaiah  |", "  '========='", "      2/5"]],
    [3, ["  | .o.o.o. |__", "  |         |  \\", "  |         |   |", "  | Adam    |   |", "  | Isaiah  |__/", "  | Julian  |", "  '========='", "      3/5"]],
    [4, ["       °", "    .oOo.", "  |~~~~~~~~~|__", "  |         |  \\", "  | Adam    |   |", "  | Isaiah  |   |", "  | Julian  |__/", "  | Nathan  |", "  '========='", "      4/5"]],
    [5, ["      o  °", "   .oOo.oOo.", "  ( o  O  o )", "  |~~~~~~~~~|__", "  | Adam    |  \\", "  | Isaiah  |   |", "  | Julian  |   |", "  | Nathan  |__/", "  | Sterling|", "  '========='", "      5/5"]]
  ];

  for (const [count, expectedMug] of expected) {
    const share = shareFor(context, [session(count)]);
    assert.equal(share.complete, true);
    const message = share.message;
    assert.match(message, /^BroTime · Oct 18, 2026\nGaming · WARDOGS · Discord\n\n```/);
    const mug = message.split("```")[1].split("\n").slice(1, -1);
    assert.deepEqual(mug, expectedMug, `${count}/5 art`);

    const bodyRows = mug.slice(-7, -2);
    assert.equal(bodyRows.length, 5, `${count}/5 has five body rows`);
    assert.deepEqual(bodyRows.map((line) => line.slice(3, 12).trim()).filter((inside) => names.includes(inside)), names.slice(0, count));
    assert.ok(message.endsWith("<https://brotime719.com/>"));
    assert.match(message, /\nBeer debt: none\n/);
    assert.doesNotMatch(message, /John/);
    if (count < 5) assert.match(message, new RegExp(`Out: ${names.slice(count).join(", ")}`));
    else assert.doesNotMatch(message, /\nOut:/);
  }
});

test("people-facing views use one alphabetical member order", () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.today = "2026-10-24";
  state.seasons = [
    { id: 2, name: "2025", closed: true, imported: true, sessions: [session(5, "2025-01-01", { id: 20, att: { a: true, i: true, j: true, john: true, n: true, s: true } })], paid: {} },
    { id: 1, name: "2026", closed: false, imported: false, sessions: [session(5)], paid: { s: [], a: [], j: [], n: [], i: [] } }
  ];
  const ctx = context.buildContext(state);
  const bind = () => () => {};
  const expected = ["Adam", "Isaiah", "Julian", "Nathan", "Sterling"];

  assert.deepEqual(Array.from(ctx.mem, (m) => m.name), expected);
  assert.deepEqual(Array.from(context.SelectorsForTest.record(ctx, bind).roll, (m) => m.name), expected);
  assert.deepEqual(Array.from(context.SelectorsForTest.history(ctx, bind).histFilters.slice(1), (m) => m.label), expected);
  assert.deepEqual(Array.from(context.sessionRowForTest(ctx, bind, ctx.C.rows[0]).chips, (m) => m.initial), ["A", "I", "J", "N", "S"]);

  state.viewId = 2;
  const histCtx = context.buildContext(state);
  assert.deepEqual(Array.from(context.SelectorsForTest.history(histCtx, bind).histFilters.slice(1), (m) => m.label), ["Adam", "Isaiah", "John", "Julian", "Nathan", "Sterling"]);
});

test("the recap uses saved date and metadata, ignores future gatherings, and blocks incomplete attendance", () => {
  const context = makeContext();
  const past = session(5);
  const future = session(0, "2026-10-25", { id: 2, attendanceComplete: false, att: { a: undefined, i: undefined, j: undefined, n: undefined, s: undefined } });
  const latest = shareFor(context, [past, future]);
  assert.equal(latest.id, past.id);
  assert.equal(latest.date, "Oct 18, 2026");

  const futureComplete = session(3, "2026-10-25", { id: 4 });
  assert.equal(shareFor(context, [past, futureComplete]).id, futureComplete.id);

  const incomplete = session(4, "2026-10-20", { id: 3, attendanceComplete: false, att: { a: true, i: true, j: true, n: true, s: undefined } });
  const blocked = shareFor(context, [past, incomplete]);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.message, "");
  assert.match(blocked.blockedText, /Complete attendance for Oct 20, 2026/);

  const minimal = shareFor(context, [session(2, "2026-10-18", { activity: "Poker", game: "", location: "" })]);
  assert.equal(minimal.message.split("\n")[1], "Poker");
  assert.equal(context.shareDate("2026-10-18"), "Oct 18, 2026");

  const example = session(5, "2026-10-18", { att: { a: true, i: true, j: false, n: true, s: true } });
  assert.equal(shareFor(context, [example]).message, [
    "BroTime · Oct 18, 2026",
    "Gaming · WARDOGS · Discord",
    "",
    "```",
    "       °",
    "    .oOo.",
    "  |~~~~~~~~~|__",
    "  |         |  \\",
    "  | Adam    |   |",
    "  | Isaiah  |   |",
    "  | Nathan  |__/",
    "  | Sterling|",
    "  '========='",
    "      4/5",
    "```",
    "",
    "Out: Julian",
    "",
    "Beer debt: none",
    "",
    "<https://brotime719.com/>"
  ].join("\n"));
});

test("shared history events show beer debt as of that event date", async () => {
  let copied = "";
  const context = makeContext({ navigator: { clipboard: { writeText: async (text) => { copied = text; } } } });
  const dates = ["2026-09-01", "2026-09-08", "2026-09-15", "2026-09-22", "2026-09-29"];
  const sessions = dates.map((date, index) => session(5, date, {
    id: index + 1,
    att: { a: false, i: true, j: true, n: true, s: true }
  }));
  sessions.push(session(5, "2026-10-06", { id: 6 }));
  const season = {
    id: "cur", name: "2026", closed: false, imported: false, sessions,
    paid: { a: ["2026-10-06"], i: [], j: [], n: [], s: [] }
  };
  const component = new context.ComponentForTest({});
  component.state = { ...context.initialState(false), seasons: [season], today: "2026-10-24" };

  await component.copyWeeklyRecap({ id: 5 });
  assert.match(copied, /Beer debt: Adam owes 1 beer/);
  await component.copyWeeklyRecap({ id: 6 });
  assert.match(copied, /Beer debt: none/);
  clearTimeout(component._shareTimer);
  clearTimeout(component._toastTimer);
});

test("clipboard success changes the button state and failure exposes the exact message", async () => {
  let copied = "";
  const timers = [];
  const context = makeContext({
    navigator: { clipboard: { writeText: async (text) => { copied = text; } } },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {}
  });
  const state = {
    ...context.initialState(false),
    today: "2026-10-24",
    seasons: [{ id: 1, name: "2026", closed: false, imported: false, sessions: [session(4)], paid: { s: [], a: [], j: [], n: [], i: [] } }]
  };
  const component = new context.ComponentForTest({});
  component.state = state;
  await component.copyWeeklyRecap();
  assert.equal(component.state.share.status, "copied");
  assert.equal(copied, context.buildContext(state).share.message);
  assert.equal(timers[0].ms, 2000);
  timers[0].fn();
  assert.equal(component.state.share.status, "idle");

  context.navigator.clipboard.writeText = async () => { throw new Error("forced failure"); };
  await component.copyWeeklyRecap();
  assert.equal(component.state.share.status, "fallback");
  assert.equal(component.state.share.text, copied);
  assert.match(component.state.share.error, /Select the message/);

  let focused = false;
  let selected = false;
  context.document.querySelector = () => ({ focus: () => { focused = true; }, select: () => { selected = true; } });
  component.selectShareFallback();
  assert.equal(focused, true);
  assert.equal(selected, true);
});

test("the fallback field is bound as a selectable exact-message value", () => {
  const template = fs.readFileSync(path.join(root, "src", "template.html"), "utf8");
  assert.match(template, /<textarea[^>]+data-share-fallback[^>]+value="\{\{shareFallbackText\}\}"/);
});

test('sharing a History event selects its saved results and blocks incomplete attendance', async () => {
  let copied;
  const context = makeContext({ navigator: { clipboard: { writeText: async text => { copied = text; } } } });
  const component = new context.ComponentForTest({});
  const old = session(2, '2026-09-06', { id: 10, game: 'Minecraft', location: "Adam's House" });
  const incomplete = session(4, '2025-01-01', { id: 11, attendanceComplete: false, att: { a: undefined, i: true, j: true, n: true, s: true } });
  component.state.seasons[0].sessions = [old, session(5)];
  component.state.seasons.unshift({ id: 2, name: '2025', closed: true, imported: true, sessions: [incomplete], paid: {} });
  await component.copyWeeklyRecap({ id: 10 });
  assert.match(copied, /^BroTime · Sep 6, 2026\nGaming · Minecraft · Adam's House/);
  assert.match(copied, /2\/5/);
  context.navigator.clipboard.writeText = async () => { throw Error('denied'); };
  await component.copyWeeklyRecap({ id: 10 });
  assert.equal(component.state.share.text, copied);
  assert.equal(context.shareAttendanceComplete(context.eventForShare(component.state, 11)), false);
  clearTimeout(component._shareTimer);
  clearTimeout(component._toastTimer);
});

test('saved attendance renders immediately, then fresh server results replace it before sharing', async () => {
  let stored;
  let copied = '';
  const season = { id: 1, name: '2026', closed: false, imported: false, sessions: [session(2)], paid: { s: [], a: [], j: [], n: [], i: [] } };
  const fresh = { seasons: [{ ...season, sessions: [session(5)] }] };
  const context = makeContext({
    window: { localStorage: { getItem: () => JSON.stringify({ seasons: [season] }), setItem: (_, text) => { stored = text; } } },
    fetch: async () => ({ ok: true, json: async () => fresh }),
    navigator: { clipboard: { writeText: async text => { copied = text; } } }
  });
  const component = new context.ComponentForTest({});
  assert.equal(component.state.seasons[0].sessions[0].att.j, false);
  assert.equal(component.state.dataRefreshing, true);
  await component.copyWeeklyRecap();
  assert.equal(copied, '');
  await component.loadServerState();
  assert.equal(component.state.dataRefreshing, false);
  await component.copyWeeklyRecap();
  assert.match(copied, /5\/5/);
  assert.equal(JSON.parse(stored).seasons[0].sessions[0].att.j, true);
  clearTimeout(component._shareTimer);
  clearTimeout(component._toastTimer);
});

test('dropdowns grow from cleaned history, separate disc golf courses from locations, and support multi-activity nights', () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.seasons = [
    {
      id: 1, name: '2026', closed: false, imported: false,
      sessions: [
        session(5, '2026-10-25', { id: 1, activity: 'Board Games', game: 'Pummel Party', location: "Adam's House" }),
        session(5, '2026-11-01', { id: 2, activity: 'Video Games', game: 'Wardogs', location: 'Studio' })
      ],
      paid: { s: [], a: [], j: [], n: [], i: [] }
    },
    {
      id: 2, name: '2025', closed: true, imported: true,
      sessions: [
        session(5, '2025-07-27', { id: 43, activity: 'Disc Golf', game: 'Aviary', location: 'Aviary' }),
        session(5, '2025-08-10', {
          id: 45, activity: 'Disc Golf + Video Games', game: 'Cottonwood', location: 'Cottonwood',
          activities: [
            { activity: 'Disc Golf', game: 'Cottonwood', location: 'Cottonwood' },
            { activity: 'Video Games', game: 'Battlefield 6', location: '' }
          ]
        }),
        session(5, '2025-12-29', { id: 15, activity: 'Other', game: 'Krampus', location: "Oliver Parents' House" })
      ],
      paid: {}
    }
  ];

  // Disc Golf hides regular Location dropdown and shows courses sorted by most recent first
  state.form.activity = 'Disc Golf';
  let view = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.equal(view.showPrimaryLocation, false);
  assert.equal(view.detailLabel, 'Course');
  assert.deepEqual(Array.from(view.detailOptions, item => item.name), ['Cottonwood', 'Aviary']);

  // Regular Location dropdown includes presets sorted by recency, excludes Disc Golf courses,
  // and promotes custom venues only after 2+ visits
  state.seasons[1].sessions.push(
    session(5, '2025-11-01', { id: 90, activity: 'Billiards', game: 'Pool', location: 'One-Off Bar' }),
    session(5, '2025-11-05', { id: 91, activity: 'Billiards', game: 'Pool', location: 'Repeat Bar' }),
    session(5, '2025-11-12', { id: 92, activity: 'Billiards', game: 'Pool', location: 'Repeat Bar' })
  );
  state.form.activity = 'Video Games';
  view = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.equal(view.showPrimaryLocation, true);
  const locNames = Array.from(view.locationOptions, item => item.name);
  assert.ok(locNames.includes("Oliver Parents' House"));
  assert.ok(locNames.includes('Repeat Bar'));
  assert.ok(!locNames.includes('One-Off Bar'));
  assert.ok(!locNames.includes('Aviary'));
  assert.ok(!locNames.includes('Cottonwood'));
  assert.equal(locNames[0], 'Studio'); // Nov 1 2026 most recent
  assert.deepEqual(Array.from(view.detailOptions, item => item.name), ['Wardogs', 'Battlefield 6']);

  // Disc Golf recap does not repeat course twice ("Disc Golf · Aviary", not "Aviary · Aviary")
  const discMsg = context.shareMessage(session(5, '2026-07-27', { activity: 'Disc Golf', game: 'Aviary', location: 'Aviary' }), state.seasons[0]);
  assert.equal(discMsg.split('\n')[1], 'Disc Golf · Aviary');

  // Multi-activity recap lists both activities clearly and consolidates a shared location
  const multiMsg = context.shareMessage(state.seasons[1].sessions[1], state.seasons[0]);
  assert.equal(multiMsg.split('\n')[1], 'Disc Golf (Cottonwood) + Video Games (Battlefield 6)');

  const sameLocEvent = session(5, '2026-03-16', {
    activity: 'Juice/Wine Night + Board Games', game: 'Juice', location: "Adam's House",
    activities: [
      { activity: 'Juice/Wine Night', game: 'Juice', location: "Adam's House" },
      { activity: 'Board Games', game: 'Pummel Party', location: "Adam's House" }
    ]
  });
  assert.equal(context.formatSessionMeta(sameLocEvent), "Juice + Pummel Party · Adam's House");
  assert.equal(context.shareMessage(sameLocEvent, state.seasons[0]).split('\n')[1], "Juice/Wine Night (Juice) + Board Games (Pummel Party) · Adam's House");

  const oneBlankDetail = session(5, '2024-10-06', {
    activity: 'Other + Board Games', game: 'Fire Pit & Hot Dogs', location: "Adam's House",
    activities: [
      { activity: 'Other', game: 'Fire Pit & Hot Dogs', location: "Adam's House" },
      { activity: 'Board Games', game: '', location: "Adam's House" }
    ]
  });
  assert.equal(context.formatSessionMeta(oneBlankDetail), "Fire Pit & Hot Dogs · Adam's House");

  // Picking Other on Disc Golf requires course name before Save
  state.form.activity = 'Disc Golf';
  state.form.gameChoice = 'Other';
  state.form.gameOther = '';
  state.form.att = { a: true, i: true, j: true, n: true, s: true };
  view = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.equal(view.cantSave, true);
  state.form.gameOther = 'Rampart';
  view = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.equal(view.cantSave, false);
});

test('Year switcher supports historical years with John, All Time with alumni toggle, Trends, and expanded Member stats', () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.seasons = [
    {
      id: 1, name: '2026', closed: false, imported: false,
      sessions: [
        session(5, '2026-10-25', { id: 71, activity: 'Video Games', game: 'Wardogs', location: 'Studio', att: { a: true, i: true, j: true, n: true, s: true } })
      ],
      paid: { s: [], a: [], j: [], n: [], i: [] }
    },
    {
      id: 3, name: '2025', closed: true, imported: true,
      sessions: [
        {
          id: 45, date: '2025-08-10', activity: 'Disc Golf + Video Games', game: 'Cottonwood', location: 'Cottonwood',
          activities: [
            { activity: 'Disc Golf', game: 'Cottonwood', location: 'Cottonwood' },
            { activity: 'Video Games', game: 'Battlefield 6', location: 'Studio' }
          ],
          notes: '', att: { a: true, i: true, j: true, n: false, s: true, john: false }, attendanceComplete: true
        },
        {
          id: 46, date: '2025-08-11', activity: 'Board Games', game: 'Zombicide', location: "Nathan's House",
          notes: '', att: { a: true, i: null, j: true, n: true, s: true, john: true }, attendanceComplete: false
        }
      ],
      paid: {}
    }
  ];

  // Live 2026 shows 5 active members only
  let ctx = context.buildContext(state);
  assert.equal(ctx.mem.length, 5);
  const shell = context.SelectorsForTest.shell(ctx, () => () => {});
  assert.deepEqual(Array.from(shell.seasonList, s => s.name), ['2026', '2025', 'All Time']);

  // 2025 shows John by default (6 members) and skips unknown attendance in denominator for Isaiah
  state.viewId = 3;
  ctx = context.buildContext(state);
  assert.equal(ctx.mem.length, 6);
  const isaiah2025 = ctx.mem.find(m => m.id === 'i');
  assert.equal(isaiah2025.knownCount, 1);
  assert.equal(isaiah2025.pct, 100);

  // All Time defaults to current 5, and Show alumni toggle adds John
  state.viewId = 'all';
  state.showAlumni = false;
  state.boardMode = 'trends';
  ctx = context.buildContext(state);
  assert.equal(ctx.mem.length, 5);
  const board = context.SelectorsForTest.board(ctx, () => () => {});
  assert.equal(board.trends.kpis[0].val, '3');
  assert.ok(board.trends.categories.some(c => c.name === 'Disc Golf'));
  assert.ok(board.trends.categories.some(c => c.name === 'Video Games'));
  assert.ok(board.trends.weekdays.some(d => d.name === 'Sunday'));
  assert.ok(board.trends.weekdays.some(d => d.name === 'Monday'));

  // Weekly Contribution Matrix stacks 2025 & 2026 in All Time with 53 slots each
  assert.equal(board.trends.contrib.hasContrib, true);
  assert.deepEqual(Array.from(board.trends.contrib.years, y => y.year), ['2025', '2026']);
  assert.equal(board.trends.contrib.years[0].cells.length, 53);
  assert.ok(board.trends.contrib.years[1].cells.some(c => c.hasEvent && c.cls === 'full'));

  // Season Race plots 5 active members by default, exposes dates for scrubbing, and supports spotlighting
  assert.equal(board.trends.race.hasRace, true);
  assert.equal(board.trends.race.series.length, 5);
  assert.equal(board.trends.race.datesAttr.split('|').length, 3);
  state.raceFocus = 'a';
  const focusedBoard = context.SelectorsForTest.board(context.buildContext(state), () => () => {});
  assert.equal(focusedBoard.trends.race.series.find(s => s.id === 'a').cls, 'focus');
  assert.equal(focusedBoard.trends.race.series.find(s => s.id === 's').cls, 'dim');
  state.raceFocus = null;

  // Monthly Turnout builds 12 calendar-month columns (Jan-Dec)
  assert.equal(board.trends.months.length, 12);
  assert.equal(board.trends.months[7].short, 'Aug');
  assert.equal(board.trends.months[7].hasData, true);
  assert.equal(board.trends.months[9].short, 'Oct');
  assert.equal(board.trends.months[9].cls, 'full');
  assert.equal(board.trends.months[0].hasData, false);

  // Sunday vs Monday Head-to-Head computes both day totals and per-member preference sweep
  assert.equal(board.trends.sunMon.hasSunMon, true);
  assert.equal(board.trends.sunMon.hasSplit, true);
  assert.equal(board.trends.sunMon.sun.sub, '2 nights');
  assert.equal(board.trends.sunMon.mon.sub, '1 night');
  assert.equal(board.trends.sunMon.members.find(m => m.id === 'n').side, 'mon');
  assert.equal(board.trends.sunMon.members.find(m => m.id === 'a').side, 'tie');

  // Category x Member tile grid, separated Games & Disc Golf units, non-course Locations, Co-Attendance, and Headcount histogram
  assert.equal(board.trends.catMatrix.hasCatMatrix, true);
  assert.equal(board.trends.catMatrix.cols.length, 5);
  assert.equal(board.trends.catMatrix.rows[0].name, 'Video Games');
  assert.equal(board.trends.catMatrix.rows[0].icon, 'i-cat-vg');
  assert.equal(board.trends.hasGameUnits, true);
  assert.ok(!board.trends.gameUnits.some(g => g.name === 'Cottonwood'));
  assert.equal(board.trends.hasDiscUnits, true);
  assert.ok(board.trends.discUnits.some(g => g.name === 'Cottonwood'));
  assert.equal(board.trends.hasLocVisits, true);
  assert.equal(board.trends.locVisits[0].name, 'Studio');
  assert.ok(!board.trends.locVisits.some(l => l.name === 'Cottonwood'));
  assert.equal(board.trends.coAttend.hasCo, true);
  assert.equal(board.trends.coAttend.rows.length, 5);
  assert.equal(board.trends.sizeHist.hasSizeHist, true);
  assert.ok(board.trends.sizeHist.buckets.some(b => b.size === '5' && b.count === '1'));
  assert.equal(board.trends.studioAway.hasStudioAway, true);
  assert.equal(board.trends.studioAway.rows.length, 5);
  assert.equal(board.trends.studioAway.rows.find(r => r.id === 'a').studioText, '100%');

  state.showAlumni = true;
  ctx = context.buildContext(state);
  assert.equal(ctx.mem.length, 6);
  const alumniBoard = context.SelectorsForTest.board(ctx, () => () => {});
  assert.equal(alumniBoard.trends.race.series.length, 6);
  // John's line stops at his last known 2025 gathering (2 points, not 3)
  assert.equal(alumniBoard.trends.race.series.find(s => s.id === 'john').points.split(' ').length, 2);

  // Member breakdown includes Category, Game, Location, Day of Week, Radial Season Clock, and Most Often With
  state.memberId = 'n';
  const memberView = context.SelectorsForTest.member(ctx, () => () => {});
  assert.ok(memberView.mv.hasActs);
  assert.ok(memberView.mv.hasGames);
  assert.ok(memberView.mv.hasLocs);
  assert.ok(memberView.mv.hasDays);
  assert.equal(memberView.mv.hasClock, true);
  assert.ok(memberView.mv.clockStreak.startsWith('M'));
  assert.ok(memberView.mv.clockMiss.startsWith('M'));
  assert.equal(memberView.mv.hasWingmen, true);
  assert.equal(memberView.mv.wingmen.length, 5);
  assert.equal(memberView.mv.catPie.hasPie, true);
  assert.ok(memberView.mv.catPie.slices.length >= 2);
  assert.ok(memberView.mv.catPie.rows.every(r => r.icon && r.icon.startsWith('i-cat-')));
  assert.equal(memberView.mv.hasGameUnits, true);
  assert.ok(!memberView.mv.gameUnits.some(g => g.name === 'Cottonwood'));
  assert.equal(memberView.mv.hasDiscUnits, true);
  assert.ok(memberView.mv.discUnits.some(g => g.name === 'Cottonwood'));
  assert.equal(memberView.mv.hasLocBars, true);
  assert.ok(!memberView.mv.locBars.some(l => l.name === 'Cottonwood'));
  assert.equal(memberView.mv.sunMon.hasSunMon, true);
});

test('Unrecorded is excluded from Category stats while Skipped stays visible and both stay off Record chips', () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.seasons = [
    {
      id: 1, name: '2026', closed: false, imported: false,
      sessions: [
        session(5, '2026-10-25', { id: 1, activity: 'Video Games', game: 'Wardogs', location: 'Studio' })
      ],
      paid: { s: [], a: [], j: [], n: [], i: [] }
    },
    {
      id: 3, name: '2025', closed: true, imported: true,
      sessions: [
        session(5, '2025-01-06', { id: 16, activity: 'Unrecorded', game: '', location: '' }),
        session(0, '2025-10-12', { id: 54, activity: 'Skipped', game: '', location: '' }),
        session(4, '2025-11-10', { id: 58, activity: 'Board Games', game: 'Star Realms', location: 'Studio' })
      ],
      paid: {}
    }
  ];

  // Record chips exclude Unrecorded and Skipped
  const recView = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.ok(!recView.actChips.some(c => c.name === 'Unrecorded'));
  assert.ok(!recView.actChips.some(c => c.name === 'Skipped'));

  // All Time Trends & Member category stats exclude Unrecorded but keep Skipped visible
  state.viewId = 'all';
  state.boardMode = 'trends';
  const ctx = context.buildContext(state);
  const board = context.SelectorsForTest.board(ctx, () => () => {});
  assert.equal(board.trends.kpis[0].val, '4');
  assert.ok(!board.trends.categories.some(c => c.name === 'Unrecorded'));
  assert.ok(board.trends.categories.some(c => c.name === 'Skipped'));

  state.memberId = 's';
  const memView = context.SelectorsForTest.member(ctx, () => () => {});
  assert.ok(!memView.mv.acts.some(a => a.name === 'Unrecorded'));
  assert.ok(memView.mv.acts.some(a => a.name === 'Skipped'));
  assert.doesNotMatch(memView.mv.calloutText, /Skipped/);
});

test('selectedGame handles Other write-in, strikesBefore orders same-day edits, and beer-earned toast fires on save', async () => {
  const context = makeContext();
  assert.equal(context.selectedGame({ gameChoice: 'Other', gameOther: 'Helldivers' }), 'Helldivers');
  assert.equal(context.selectedGame({ gameChoice: 'Other', gameOther: 'War Dogs' }), 'Wardogs');
  assert.equal(context.selectedGame({ gameChoice: 'Other', gameOther: '' }), '');

  const sameDaySeason = {
    sessions: [
      session(5, '2026-10-18', { id: 10, att: { a: false, i: true, j: true, n: true, s: true } }),
      session(5, '2026-10-18', { id: 11, activity: 'Poker', att: { a: false, i: true, j: true, n: true, s: true } })
    ],
    paid: {}
  };
  assert.equal(context.strikesBefore(sameDaySeason, '2026-10-18', 10).a, 0);
  assert.equal(context.strikesBefore(sameDaySeason, '2026-10-18', 11).a, 1);

  const prior = ['2026-09-01', '2026-09-08', '2026-09-15', '2026-09-22'].map((date, idx) =>
    session(5, date, { id: idx + 1, att: { a: false, i: true, j: true, n: true, s: true } })
  );
  const fifth = session(5, '2026-09-29', { id: 5, att: { a: false, i: true, j: true, n: true, s: true } });
  const fresh = { seasons: [{ id: 1, name: '2026', closed: false, imported: false, sessions: [...prior, fifth], paid: { s: [], a: [], j: [], n: [], i: [] } }] };
  const liveCtx = makeContext({
    fetch: async (url) => url === '/api/state'
      ? ({ ok: true, json: async () => fresh })
      : ({ ok: true, json: async () => ({ ok: true, id: 5, message: 'Gathering saved.' }) })
  });
  const component = new liveCtx.ComponentForTest({});
  component.state = {
    ...liveCtx.initialState(false),
    seasons: [{ id: 1, name: '2026', closed: false, imported: false, sessions: prior, paid: { s: [], a: [], j: [], n: [], i: [] } }],
    form: { editId: null, date: '2026-09-29', activity: 'Poker', gameChoice: 'Other', gameOther: "Texas Hold'em", locationChoice: 'Studio', locationOther: '', notes: '', att: fifth.att }
  };
  await component.persistAction('saveGathering', {});
  assert.equal(component.state.toast.text, 'Adam earned a beer');
  assert.equal(component.state.toast.pint, true);
  clearTimeout(component._toastTimer);

  const template = fs.readFileSync(path.join(root, 'src', 'template.html'), 'utf8');
  assert.doesNotMatch(template, /\{\{r\.confidence\}\}\s*·\s*Discord post/);
});

test('Wardogs normalizes to one word and locked editing opens the PIN modal then resumes the action', async () => {
  const context = makeContext({
    fetch: async (url, init) => {
      if (url === '/api/unlock') {
        const body = JSON.parse(init.body);
        if (body.pin === '7190') return { ok: true, json: async () => ({ ok: true, unlocked: true }) };
        return { ok: false, status: 401, json: async () => ({ error: 'Incorrect PIN.' }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    }
  });
  assert.equal(context.selectedGame({ gameChoice: 'War Dogs' }), 'Wardogs');
  assert.equal(context.selectedGame({ gameChoice: '  war   dogs ' }), 'Wardogs');
  assert.equal(context.selectedGame({ gameChoice: 'wardogs' }), 'Wardogs');

  const component = new context.ComponentForTest({});
  component.state = { ...context.initialState(false), pinRequired: true, unlocked: false };

  // Tapping Record while locked opens the PIN modal and remembers the pending view
  component.dispatch('nav', { view: 'record' });
  assert.equal(component.state.view, 'board');
  assert.equal(component.state.pinModal.open, true);

  // Wrong PIN keeps modal open with error
  component.state.pinModal.value = '1111';
  await component.submitPin();
  assert.equal(component.state.unlocked, false);
  assert.equal(component.state.pinModal.error, 'Incorrect PIN.');

  // Correct PIN unlocks, closes modal, and opens Record automatically
  component.state.pinModal.value = '7190';
  await component.submitPin();
  assert.equal(component.state.unlocked, true);
  assert.equal(component.state.pinModal.open, false);
  assert.equal(component.state.view, 'record');
  clearTimeout(component._toastTimer);
});

test('failed post-save reload locks stale edits/recaps and accessible button names match visible labels', async () => {
  let copied = '';
  const context = makeContext({
    fetch: async (url) => url === '/api/state'
      ? { ok: false, status: 503, json: async () => ({ error: 'offline' }) }
      : { ok: true, json: async () => ({ ok: true, id: 5, message: 'Gathering saved.' }) },
    navigator: { clipboard: { writeText: async (text) => { copied = text; } } }
  });
  const component = new context.ComponentForTest({});
  component.state = {
    ...context.initialState(false),
    seasons: [{ id: 1, name: '2026', closed: false, imported: false, sessions: [session(4)], paid: { s: [], a: [], j: [], n: [], i: [] } }],
    form: { editId: null, date: '2026-10-25', activity: 'Poker', gameChoice: 'Other', gameOther: "Texas Hold'em", locationChoice: 'Studio', locationOther: '', notes: '', att: { a: true, i: true, j: true, n: true, s: true } }
  };
  await component.persistAction('saveGathering', {});
  assert.equal(component.state.dataRefreshing, true);
  assert.equal(component.state.syncError, true);
  await component.copyWeeklyRecap();
  assert.equal(copied, '');
  clearTimeout(component._toastTimer);

  // Label-in-name check on board seats, season switcher, history filters, and copied recap button
  const state = {
    ...context.initialState(false),
    today: '2026-10-24',
    share: { status: 'copied', text: '', error: '', id: 1 },
    seasons: [{ id: 1, name: '2026', closed: false, imported: false, sessions: [session(4)], paid: { s: [], a: [], j: [], n: [], i: [] } }]
  };
  const ctx = context.buildContext(state);
  const bind = () => () => {};
  const shell = context.SelectorsForTest.shell(ctx, bind);
  const board = context.SelectorsForTest.board(ctx, bind);
  const history = context.SelectorsForTest.history(ctx, bind);
  assert.ok(shell.seasonAria.startsWith('2026'));
  assert.ok(board.shareAria.startsWith('Copied'));
  assert.ok(board.seats[0].aria.startsWith(board.seats[0].name));
  assert.ok(history.histFilters[1].aria.startsWith(history.histFilters[1].label));
});

test('openGathering switches to History, expands the card, and scrolls it into view', async () => {
  let scrolled = null;
  let queried = '';
  const context = makeContext({
    document: {
      querySelector(selector) {
        queried = selector;
        return { scrollIntoView(opts) { scrolled = opts; } };
      }
    }
  });
  const component = new context.ComponentForTest({});
  component.dispatch('openGathering', { id: 42 });
  assert.equal(component.state.view, 'history');
  assert.equal(component.state.openId, 42);
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(queried, '[data-view-root="history"] .tl-item[data-gathering="42"]');
  assert.equal(scrolled.behavior, 'smooth');
  assert.equal(scrolled.block, 'center');
  clearTimeout(component._scrollTimer);
});

test('board tile matrix shows all gatherings beyond 24 and labels year changes', () => {
  const context = makeContext();
  const state = context.initialState(false);
  const sessions2025 = Array.from({ length: 26 }, (_, i) => {
    const d = new Date(Date.UTC(2025, 0, 5 + i * 7)).toISOString().slice(0, 10);
    return session(5, d, { id: i + 1 });
  });
  state.seasons = [
    { id: 2, name: '2025', closed: true, imported: true, sessions: sessions2025, paid: {} },
    { id: 1, name: '2026', closed: false, imported: false, sessions: [session(5, '2026-10-25', { id: 100 })], paid: { s: [], a: [], j: [], n: [], i: [] } }
  ];
  state.viewId = 'all';
  const board = context.SelectorsForTest.board(context.buildContext(state), () => () => {});
  assert.equal(board.matrix.cols.length, 27);
  assert.equal(board.matrix.rows[0].cells.length, 27);
  assert.equal(board.matrix.cols[0].mo, "Jan '25");
  assert.equal(board.matrix.cols[26].mo, "Oct '26");
});

test('Pool normalizes to Billiards across History, Trends, Members, Record form, and recaps', () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.today = '2026-11-29';
  state.seasons = [
    {
      id: 2, name: '2025', closed: true, imported: true,
      sessions: [
        session(5, '2024-10-27', {
          id: 6, activity: 'Billiards', game: 'Pool', location: "Rac'm",
          notes: "Pool at Rac'm (low turnout; only Adam showed up)."
        }),
        session(5, '2025-06-16', {
          id: 37, activity: 'Pool', game: 'Pool', location: 'The Crooked Cue',
          notes: 'June 16, Billiards.'
        })
      ],
      paid: {}
    },
    { id: 1, name: '2026', closed: false, imported: false, sessions: [], paid: { s: [], a: [], j: [], n: [], i: [] } }
  ];

  // Record form includes Billiards with Billiards detail metadata and normalized dropdown options
  state.form.activity = 'Billiards';
  const rec = context.SelectorsForTest.record(context.buildContext(state), () => () => {});
  assert.ok(rec.actChips.some((c) => c.name === 'Billiards'));
  assert.equal(rec.detailLabel, 'Billiards game');
  assert.deepEqual(Array.from(rec.detailOptions, (o) => o.name), ['Billiards']);
  assert.equal(context.selectedGame({ gameChoice: 'Other', gameOther: 'Pool' }), 'Billiards');

  // History shows Billiards with non-redundant location meta and normalized notes
  state.viewId = 'all';
  state.boardMode = 'trends';
  const ctx = context.buildContext(state);
  const hist = context.SelectorsForTest.history(ctx, () => () => {});
  const rows = hist.history.filter((x) => x.isRow);
  const racm = rows.find((r) => r.id === 6);
  const cue = rows.find((r) => r.id === 37);
  assert.equal(racm.activity, 'Billiards');
  assert.equal(racm.eventMeta, "Rac'm");
  assert.equal(racm.notes, "Billiards at Rac'm (low turnout; only Adam showed up).");
  assert.equal(cue.activity, 'Billiards');
  assert.equal(cue.eventMeta, 'The Crooked Cue');

  // Trends and Members Games panels use Billiards, never Pool
  const board = context.SelectorsForTest.board(ctx, () => () => {});
  assert.deepEqual(Array.from(board.trends.gameUnits, (g) => g.name), ['Billiards']);
  const member = context.SelectorsForTest.member(ctx, () => () => {});
  assert.deepEqual(Array.from(member.mv.gameUnits, (g) => g.name), ['Billiards']);

  // Recap shows Billiards · The Crooked Cue without Pool or duplicated Billiards
  const recap = context.shareMessage(state.seasons[0].sessions[1], state.seasons[0]);
  assert.equal(recap.split('\n')[1], 'Billiards · The Crooked Cue');
});

test('Games tiles count game activities, not movie titles or courses', () => {
  const context = makeContext();
  const state = context.initialState(false);
  state.today = '2026-12-07';
  state.boardMode = 'trends';
  state.memberId = 's';
  state.seasons = [{
    id: 1, name: '2026', closed: false, imported: false, paid: {},
    sessions: [
      session(4, '2026-11-15', { id: 1, activity: 'Movie Night', game: 'Dune 1' }),
      session(5, '2026-11-22', { id: 2, activity: 'Disc Golf', game: '', location: 'Aviary' }),
      session(5, '2026-11-29', { id: 3, activities: [
        { activity: 'Video Games', game: 'Wardogs' },
        { activity: 'Board Games', game: 'Pummel Party' },
        { activity: 'Movie Night', game: 'Dune 2' }
      ] }),
      session(5, '2026-12-06', { id: 4, activity: 'Board Games', game: 'Dune 1' })
    ]
  }];
  const ctx = context.buildContext(state);
  const bind = () => () => {};
  const { mv } = context.SelectorsForTest.member(ctx, bind);
  const { trends } = context.SelectorsForTest.board(ctx, bind);
  const tilesByName = (units) => Object.fromEntries(Array.from(units,
    (g) => [g.name, Array.from(g.tiles, (t) => t.sid)]));
  const expectedGames = { 'Dune 1': [4], 'Pummel Party': [3], Wardogs: [3] };

  assert.deepEqual(tilesByName(mv.gameUnits), expectedGames);
  assert.deepEqual(tilesByName(trends.gameUnits), expectedGames);
  assert.equal(mv.gameUnits.find((g) => g.name === 'Dune 1').frac, '1/1');
  assert.equal(mv.catPie.rows.find((r) => r.name === 'Movie Night').frac, '1/2');
  assert.deepEqual(tilesByName(mv.discUnits), { Aviary: [2] });
  assert.deepEqual(tilesByName(trends.discUnits), { Aviary: [2] });
});

test('Full-House Planner clears location for Disc Golf, gates behind PIN, renders forecast odds, and applies tweaks', async () => {
  const forecastPayloads = [];
  const context = makeContext({
    fetch: async (url, init) => {
      if (url === '/api/unlock') {
        return { ok: true, json: async () => ({ ok: true, unlocked: true }) };
      }
      if (url === '/api/forecast') {
        const body = JSON.parse(init.body);
        forecastPayloads.push(body);
        return {
          ok: true,
          json: async () => ({
            ok: true,
            proposal: body,
            summary: {
              expectedHeadcount: body.day === 'Sunday' ? 4.6 : 3.9,
              fullHousePct: body.day === 'Sunday' ? 72 : 34,
              riskLevel: body.day === 'Sunday' ? 'low' : 'high',
              riskScore: body.day === 'Sunday' ? 0.35 : 1.5,
              verdict: body.day === 'Sunday' ? 'Sunday at Studio is your highest full-house setup.' : 'Monday creates friction for Adam.',
              sampleSize: 73
            },
            members: [
              { id: 'a', name: 'Adam', probability: 0.58, pct: 58, confidence: 0.58, strikes: 4, owed: 0, tier: 'risk', factor: 'At 4/5 strikes; skips Mondays often.' },
              { id: 's', name: 'Sterling', probability: 0.94, pct: 94, confidence: 0.94, strikes: 0, owed: 0, tier: 'strong', factor: 'Consistent on all nights.' }
            ],
            tweaks: [
              { title: 'Move to Sunday at Studio', detail: 'Sunday Studio nights hit 90%+ turnout.', impact: '+0.7 expected', day: 'Sunday', activity: 'Board Games', location: 'Studio' },
              { title: 'Remind Adam of 4/5 strikes', detail: 'One miss earns a beer.', impact: 'Protects Adam', day: null, activity: null, location: null }
            ]
          })
        };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    }
  });

  const component = new context.ComponentForTest({});
  component.state = {
    ...context.initialState(true),
    boardMode: 'planner',
    pinRequired: true,
    unlocked: false
  };

  // Disc Golf hides location selector and clears stored location
  component.dispatch('setPlannerField', { field: 'location', value: 'Studio' });
  assert.equal(component.state.planner.location, 'Studio');
  component.dispatch('setPlannerField', { field: 'activity', value: 'Disc Golf' });
  assert.equal(component.state.planner.location, '');
  let view = component.renderVals();
  assert.deepEqual(Array.from(view.boardModes, (m) => m.key), ['overview', 'trends', 'planner']);
  assert.equal(view.showBoardPlanner, true);
  assert.equal(view.showBoardTrends, false);
  assert.equal(view.showAlumniToggle, false);
  assert.equal(view.planner.isDiscGolf, true);
  assert.equal(view.planner.showLocation, false);

  // Switch to Monday + Board Games and trigger forecast while locked -> opens PIN modal
  component.dispatch('setPlannerField', { field: 'day', value: 'Monday' });
  component.dispatch('setPlannerField', { field: 'activity', value: 'Board Games' });
  component.dispatch('runForecast');
  assert.equal(component.state.pinModal.open, true);
  assert.equal(forecastPayloads.length, 0);

  // Unlocking via PIN resumes the forecast automatically
  component.state.pinModal.value = '7190';
  await component.submitPin();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(forecastPayloads.length, 1);
  assert.deepEqual(forecastPayloads[0], { day: 'Monday', activity: 'Board Games', location: '' });

  view = component.renderVals();
  assert.equal(view.planner.hasResult, true);
  assert.equal(view.planner.expectedText, '3.9 / 5');
  assert.equal(view.planner.fullHouseText, '34%');
  assert.equal(view.planner.fullHouseCls, 'risk');
  assert.equal(view.planner.riskLabel, 'High');
  assert.equal(view.planner.members[0].id, 'a');
  assert.equal(view.planner.members[0].hasStrikeWarn, true);
  assert.equal(view.planner.members[0].strikeCls, 'hot');
  assert.equal(view.planner.tweaks[0].canApply, true);
  assert.equal(view.planner.tweaks[0].applyLabel, 'Try');
  assert.equal(view.planner.tweaks[1].canApply, false);

  // Clicking "Try" applies tweak fields and immediately re-forecasts
  component.dispatch('tryPlannerTweak', { day: 'Sunday', activity: 'Board Games', location: 'Studio' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(forecastPayloads.length, 2);
  assert.deepEqual(forecastPayloads[1], { day: 'Sunday', activity: 'Board Games', location: 'Studio' });
  view = component.renderVals();
  assert.equal(view.planner.expectedText, '4.6 / 5');
  assert.equal(view.planner.fullHouseCls, 'full');
  assert.equal(view.planner.riskLabel, 'Low');
  clearTimeout(component._toastTimer);
});

test('Discord auth gate clears cached attendance on 401, supports sign-out, and shows planner cache quota', async () => {
  const storage = new Map([['brotime-live-v1', JSON.stringify({ seasons: [{ id: 1, name: '2026', closed: false, imported: false, sessions: [session(5)], paid: {} }] })]]);
  let loggedOut = false;
  const context = makeContext({
    window: {
      localStorage: {
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, v),
        removeItem: (k) => storage.delete(k)
      },
      location: { href: 'https://brotime719.com/?auth=denied', search: '?auth=denied' },
      history: { replaceState: () => {} }
    },
    fetch: async (url) => {
      if (url === '/api/state') {
        return { ok: false, status: 401, json: async () => ({ error: 'Sign in with Discord.', authRequired: true, authenticated: false }) };
      }
      if (url === '/api/auth/logout') {
        loggedOut = true;
        return { ok: true, json: async () => ({ ok: true, message: 'Signed out.' }) };
      }
      return { ok: true, json: async () => ({ ok: true }) };
    }
  });

  const component = new context.ComponentForTest({});
  assert.equal(component.state.authNotice, 'That Discord account is not on the BroTime roster.');
  const ok = await component.loadServerState();
  assert.equal(ok, false);
  assert.equal(storage.has('brotime-live-v1'), false);

  let view = component.renderVals();
  assert.equal(view.showAuthGate, true);
  assert.equal(view.showAppShell, false);
  assert.equal(view.hasAuthNotice, true);
  assert.equal(view.showSignOutOpt, false);

  // Authenticated state exposes Sign out in Options and planner cache/quota label
  component.setState({
    authRequired: true,
    authenticated: true,
    boardMode: 'planner',
    planner: {
      day: 'Sunday',
      activity: 'Board Games',
      location: 'Studio',
      busy: false,
      error: '',
      result: {
        proposal: { day: 'Sunday', activity: 'Board Games', location: 'Studio' },
        summary: { expectedHeadcount: 4.5, fullHousePct: 70, riskLevel: 'low', verdict: 'Strong setup.', sampleSize: 73 },
        members: [],
        tweaks: [],
        cached: true,
        quota: { used: 3, limit: 20, remaining: 17 }
      }
    }
  });
  view = component.renderVals();
  assert.equal(view.showAuthGate, false);
  assert.equal(view.showAppShell, true);
  assert.equal(view.showSignOutOpt, true);
  assert.equal(view.planner.hasQuota, true);
  assert.equal(view.planner.quotaText, 'Cached · 17/20 left');

  await component.signOut();
  assert.equal(loggedOut, true);
  view = component.renderVals();
  assert.equal(view.showAuthGate, true);
  assert.equal(view.authNotice, 'Signed out.');
});



