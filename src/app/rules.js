/* ───────────── 2. RULES (pure) ───────────── */
const CANONICAL_ACTIVITIES = {
  'video games': 'Video Games',
  'board games': 'Board Games',
  'disc golf': 'Disc Golf',
  'movie night': 'Movie Night',
  'mixed activities': 'Mixed Activities',
  poker: 'Poker',
  'juice/wine night': 'Juice/Wine Night',
  billiards: 'Billiards',
  pool: 'Billiards',
  other: 'Other'
};

const WEEKDAY_ORDER = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function sortSessions(list) {
  return [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
}

function normalizeActivity(value) {
  const trimmed = String(value || '').trim();
  return CANONICAL_ACTIVITIES[trimmed.toLowerCase()] || trimmed;
}

function normalizeGame(value) {
  const trimmed = String(value || '').trim();
  if (/^war\s*dogs$/i.test(trimmed)) return 'Wardogs';
  if (/^pool$/i.test(trimmed)) return 'Billiards';
  return trimmed;
}

function isDiscGolf(activity) {
  return normalizeActivity(activity).toLowerCase() === 'disc golf';
}

function isUnrecorded(activity) {
  return normalizeActivity(activity).toLowerCase() === 'unrecorded';
}

function sessionActivities(s) {
  if (s && Array.isArray(s.activities) && s.activities.length) {
    return s.activities.map((a) => {
      const activity = normalizeActivity(a.activity);
      const game = normalizeGame(a.game || '');
      const location = String(a.location || '').trim();
      if (isDiscGolf(activity)) {
        const course = game || location;
        return { activity, game: course, location: course };
      }
      return { activity, game, location };
    }).filter((a) => a.activity);
  }
  const activity = normalizeActivity(s && s.activity || '');
  const game = normalizeGame(s && s.game || '');
  const location = String(s && s.location || '').trim();
  if (!activity) return [];
  if (isDiscGolf(activity)) {
    const course = game || location;
    return [{ activity, game: course, location: course }];
  }
  return [{ activity, game, location }];
}

function formatActivityMetaItem(item) {
  const activity = String(item.activity || '').trim();
  const game = String(item.game || '').trim();
  const location = String(item.location || '').trim();
  const showGame = game && game.toLowerCase() !== activity.toLowerCase() ? game : '';
  if (showGame && location && showGame.toLowerCase() === location.toLowerCase()) return showGame;
  return [showGame, location].filter(Boolean).join(' · ');
}

function formatSessionTitle(s) {
  const acts = sessionActivities(s);
  if (!acts.length) return String(s && s.activity || '');
  const unique = [...new Set(acts.map((a) => a.activity))];
  return unique.join(' + ');
}

function sharedActivityLocation(acts) {
  const locs = acts.map((a) => String(a.location || '').trim()).filter(Boolean);
  if (locs.length < 2) return '';
  const first = locs[0].toLowerCase();
  return locs.every((l) => l.toLowerCase() === first) ? locs[0] : '';
}

function formatSessionMeta(s) {
  const acts = sessionActivities(s);
  if (!acts.length) return '';
  if (acts.length === 1) return formatActivityMetaItem(acts[0]);
  const sharedLoc = sharedActivityLocation(acts);
  if (sharedLoc) {
    const details = [...new Set(acts
      .map((a) => {
        const g = String(a.game || '').trim();
        return g && g.toLowerCase() !== String(a.activity || '').trim().toLowerCase() ? g : '';
      })
      .filter(Boolean))];
    const dedupedDetails = details.filter((d) => d.toLowerCase() !== sharedLoc.toLowerCase());
    if (!dedupedDetails.length) return sharedLoc;
    return dedupedDetails.join(' + ') + ' · ' + sharedLoc;
  }
  return acts.map((a) => formatActivityMetaItem(a)).filter(Boolean).join(' + ');
}

function membersForSeason(season, showAlumni) {
  if (season && season.isAllTime) return showAlumni ? ALL_DISPLAY_MEMBERS : DISPLAY_MEMBERS;
  if (season && (season.imported || (Array.isArray(season.memberIds) && season.memberIds.includes('john')))) {
    return ALL_DISPLAY_MEMBERS;
  }
  return DISPLAY_MEMBERS;
}

function weekdayOf(iso) {
  const d = new Date(iso + 'T12:00:00');
  return Number.isNaN(d.valueOf()) ? '' : WEEKDAY_ORDER[d.getDay()];
}

/* Replays a season chronologically. Returns per-member stats, per-gathering rows
   (with each member's outcome) and the running group attendance series. */
function computeSeason(season, memberList) {
  const list = memberList && memberList.length ? memberList : MEMBERS;
  const sessions = sortSessions(season.sessions || []);
  const historical = !!(season.imported || season.isAllTime);
  const members = {};
  list.forEach((m) => {
    members[m.id] = {
      id: m.id, name: m.name, initial: m.name[0], alumni: !!m.alumni,
      attended: 0, missed: 0, knownCount: 0, strikes: 0, earned: [], cells: [], series: [],
      streak: 0, best: 0, byActivity: {}, byGame: {}, byLocation: {}, byWeekday: {}
    };
  });
  const rows = [];
  const groupSeries = [];
  let presentTotal = 0;
  let knownTotal = 0;

  sessions.forEach((s) => {
    const acts = sessionActivities(s);
    const cats = [...new Set(acts.map((a) => a.activity).filter(Boolean))];
    const games = [...new Set(acts.map((a) => a.game).filter(Boolean))];
    const locs = [...new Set(acts.map((a) => a.location).filter(Boolean))];
    const wd = weekdayOf(s.date);
    const outcomes = [];
    let present = 0;
    let known = 0;

    list.forEach((m) => {
      const x = members[m.id];
      const hasVal = s.att && Object.hasOwn(s.att, m.id);
      const raw = hasVal ? s.att[m.id] : undefined;
      const isUnknown = raw === null || raw === undefined;
      let beer = false;

      if (isUnknown) {
        x.cells.push({ sid: s.id, here: false, unknown: true, beer: false, date: s.date, activity: formatSessionTitle(s) });
        x.series.push(x.knownCount ? x.attended / x.knownCount : 0);
        outcomes.push({ id: m.id, name: m.name, initial: m.name[0], here: false, unknown: true, beer: false, strikes: x.strikes });
        return;
      }

      const here = !!raw;
      x.knownCount++;
      known++;
      if (here) {
        x.attended++;
        present++;
        x.streak++;
        if (x.streak > x.best) x.best = x.streak;
      } else {
        x.missed++;
        x.streak = 0;
        if (!historical) {
          x.strikes++;
          if (x.strikes >= STRIKE_LIMIT) {
            x.strikes = 0;
            beer = true;
            x.earned.push({ sid: s.id, date: s.date, activity: formatSessionTitle(s) });
          }
        }
      }

      const bump = (map, key) => {
        if (!key) return;
        if (!map[key]) map[key] = { p: 0, t: 0 };
        map[key].t++;
        if (here) map[key].p++;
      };
      cats.filter((c) => !isUnrecorded(c)).forEach((c) => bump(x.byActivity, c));
      games.forEach((g) => bump(x.byGame, g));
      locs.forEach((l) => bump(x.byLocation, l));
      bump(x.byWeekday, wd);

      x.cells.push({ sid: s.id, here: here, unknown: false, beer: beer, date: s.date, activity: formatSessionTitle(s) });
      x.series.push(x.attended / x.knownCount);
      outcomes.push({ id: m.id, name: m.name, initial: m.name[0], here: here, unknown: false, beer: beer, strikes: x.strikes });
    });

    presentTotal += present;
    knownTotal += known;
    groupSeries.push(knownTotal ? presentTotal / knownTotal : 0);
    rows.push({ s: s, present: present, known: known, outcomes: outcomes });
  });
  return { members: members, rows: rows, count: sessions.length, groupSeries: groupSeries };
}

/* Beer ledger derived from a computed season + the season's payment list. */
function ledgerFor(season, C, memberList) {
  const list = memberList && memberList.length ? memberList : MEMBERS;
  const historical = !!(season.imported || season.isAllTime);
  const out = {};
  list.forEach((m) => {
    const earned = C.members[m.id] ? C.members[m.id].earned : [];
    const paidDates = (season.paid && season.paid[m.id]) || [];
    if (historical) {
      out[m.id] = { earnedCount: 0, fulfilled: 0, owed: 0, paidCount: 0, credit: 0, paidDates: [] };
      return;
    }
    const fulfilled = Math.min(paidDates.length, earned.length);
    out[m.id] = {
      earnedCount: earned.length, fulfilled: fulfilled, owed: earned.length - fulfilled,
      paidCount: paidDates.length, credit: paidDates.length - fulfilled, paidDates: paidDates
    };
  });
  return out;
}

function strikesBefore(season, date, excludeId) {
  const sessions = season.sessions.filter((x) => {
    if (x.id === excludeId) return false;
    if (x.date < date) return true;
    if (x.date > date) return false;
    return excludeId == null ? true : x.id < excludeId;
  });
  const C = computeSeason({ sessions: sessions, paid: {} });
  const out = {};
  MEMBERS.forEach((m) => { out[m.id] = C.members[m.id].strikes; });
  return out;
}

function findDuplicate(season, form) {
  const acts = formActivities(form);
  const summary = acts.length > 1 ? acts.map((a) => a.activity).join(' + ') : (acts[0] ? acts[0].activity : normalizeActivity(form.activity));
  const a = summary.trim().toLowerCase();
  if (!a) return null;
  return season.sessions.find((x) => x.id !== form.editId && x.date === form.date && x.activity.trim().toLowerCase() === a) || null;
}

function allSessionsOf(seasons) {
  return (seasons || []).flatMap((s) => s.sessions || []);
}

function allDatedActivityEntriesOf(seasons) {
  return allSessionsOf(seasons).flatMap((event) =>
    sessionActivities(event).map((entry) => ({ ...entry, date: String(event.date || ''), id: Number(event.id) || 0 }))
  );
}

function allActivityEntriesOf(seasons) {
  return allSessionsOf(seasons).flatMap((event) => sessionActivities(event));
}

function sortByRecency(statsMap) {
  return [...statsMap.values()]
    .sort((a, b) => b.lastDate.localeCompare(a.lastDate) || (b.lastId - a.lastId) || (a.presetOrder - b.presetOrder) || a.name.localeCompare(b.name))
    .map((item) => item.name);
}

function matchCanonicalOption(options, value) {
  const trimmed = String(value || '').trim();
  if (!trimmed) return '';
  const key = trimmed.toLowerCase();
  const hit = options.find((opt) => opt.toLowerCase() === key);
  return hit || trimmed;
}

function liveActivitiesFor(seasons) {
  const seen = new Set();
  const out = [];
  const push = (name) => {
    const clean = normalizeActivity(name);
    const low = clean.toLowerCase();
    if (!clean || low === 'mixed activities' || low === 'unrecorded' || low === 'skipped' || clean.includes(' + ')) return;
    if (seen.has(low)) return;
    seen.add(low);
    out.push(clean);
  };
  DEFAULT_ACTIVITIES.forEach(push);
  allActivityEntriesOf(seasons).forEach((entry) => push(entry.activity));
  return out;
}

function discGolfCoursesFor(seasons) {
  const stats = new Map();
  allDatedActivityEntriesOf(seasons).forEach((entry) => {
    if (!isDiscGolf(entry.activity)) return;
    const course = String(entry.game || entry.location || '').trim();
    if (!course || course.toLowerCase() === 'other') return;
    const key = course.toLowerCase();
    const rec = stats.get(key) || { name: course, count: 0, lastDate: '', lastId: 0, presetOrder: 999 };
    rec.count++;
    if (entry.date > rec.lastDate || (entry.date === rec.lastDate && entry.id > rec.lastId)) {
      rec.lastDate = entry.date;
      rec.lastId = entry.id;
    }
    stats.set(key, rec);
  });
  return sortByRecency(stats);
}

function allNonDiscLocationsMap(seasons) {
  const stats = new Map();
  LOCATION_OPTIONS.forEach((name, index) => {
    const clean = String(name || '').trim();
    if (!clean || clean === 'Other') return;
    stats.set(clean.toLowerCase(), { name: clean, preset: true, presetOrder: index, count: 0, lastDate: '', lastId: 0 });
  });
  const courseKeys = new Set(discGolfCoursesFor(seasons).map((c) => c.toLowerCase()));
  allSessionsOf(seasons).forEach((event) => {
    const seenInEvent = new Set();
    const date = String(event.date || '');
    const id = Number(event.id) || 0;
    sessionActivities(event).forEach((entry) => {
      if (isDiscGolf(entry.activity)) return;
      const clean = String(entry.location || '').trim();
      const key = clean.toLowerCase();
      if (!clean || key === 'other' || courseKeys.has(key) || seenInEvent.has(key)) return;
      seenInEvent.add(key);
      const rec = stats.get(key) || { name: clean, preset: false, presetOrder: 999, count: 0, lastDate: '', lastId: 0 };
      rec.count++;
      if (date > rec.lastDate || (date === rec.lastDate && id > rec.lastId)) {
        rec.lastDate = date;
        rec.lastId = id;
      }
      stats.set(key, rec);
    });
  });
  return stats;
}

function liveLocationsFor(seasons) {
  const stats = allNonDiscLocationsMap(seasons);
  const eligible = new Map();
  stats.forEach((rec, key) => {
    if (rec.preset || rec.count >= 2) eligible.set(key, rec);
  });
  return sortByRecency(eligible);
}

function liveDetailsFor(seasons, activity) {
  const activityKey = normalizeActivity(activity).toLowerCase();
  if (!activityKey || activityKey === 'mixed activities') return [];
  if (activityKey === 'disc golf') return discGolfCoursesFor(seasons);
  const stats = new Map();
  allDatedActivityEntriesOf(seasons).forEach((entry) => {
    if (normalizeActivity(entry.activity).toLowerCase() !== activityKey) return;
    const clean = normalizeGame(entry.game || '');
    if (!clean || clean.toLowerCase() === 'other') return;
    const key = clean.toLowerCase();
    const rec = stats.get(key) || { name: clean, count: 0, lastDate: '', lastId: 0, presetOrder: 999 };
    rec.count++;
    if (entry.date > rec.lastDate || (entry.date === rec.lastDate && entry.id > rec.lastId)) {
      rec.lastDate = entry.date;
      rec.lastId = entry.id;
    }
    stats.set(key, rec);
  });
  return sortByRecency(stats);
}

function detailMetaFor(activity) {
  const key = normalizeActivity(activity).toLowerCase();
  return DETAIL_META[key] || { label: 'Details', choose: 'Choose details', enter: 'Enter details' };
}

function selectedEntryGame(entry, seasons) {
  const raw = entry.gameChoice === 'Other' ? entry.gameOther : entry.gameChoice;
  const clean = normalizeGame(raw);
  return seasons ? matchCanonicalOption(liveDetailsFor(seasons, entry.activity), clean) : clean;
}

function selectedEntryLocation(entry, seasons) {
  if (isDiscGolf(entry.activity)) return selectedEntryGame(entry, seasons);
  const raw = entry.locationChoice === 'Other' ? entry.locationOther : entry.locationChoice;
  const clean = String(raw || '').trim();
  if (!seasons) return clean;
  const known = [...allNonDiscLocationsMap(seasons).values()].map((r) => r.name);
  return matchCanonicalOption(known, clean);
}

function selectedGame(form, seasons) {
  return selectedEntryGame(form, seasons);
}

function selectedLocation(form, seasons) {
  return selectedEntryLocation(form, seasons);
}

function formActivities(form, seasons) {
  const items = [form].concat(Array.isArray(form.extraActivities) ? form.extraActivities : []);
  return items.map((entry) => {
    const activity = normalizeActivity(entry.activity);
    if (isDiscGolf(activity)) {
      const course = selectedEntryGame(entry, seasons) || selectedEntryLocation(entry, seasons);
      return { activity, game: course, location: course };
    }
    const isMixed = activity.toLowerCase() === 'mixed activities';
    return {
      activity,
      game: isMixed ? '' : selectedEntryGame(entry, seasons),
      location: selectedEntryLocation(entry, seasons)
    };
  });
}

function isActivityEntryComplete(entry) {
  const activity = normalizeActivity(entry.activity);
  if (!activity) return false;
  if (isDiscGolf(activity)) return !!(selectedEntryGame(entry) || selectedEntryLocation(entry));
  const isMixed = activity.toLowerCase() === 'mixed activities';
  return !!selectedEntryLocation(entry) && (isMixed || !!selectedEntryGame(entry));
}

function isFormComplete(form) {
  const entries = [form].concat(Array.isArray(form.extraActivities) ? form.extraActivities : []);
  return MEMBERS.every((m) => form.att[m.id] !== undefined) && !!form.date && entries.every(isActivityEntryComplete);
}
