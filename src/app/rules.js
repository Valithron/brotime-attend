/* ───────────── 2. RULES (pure) ───────────── */
function sortSessions(list) {
  return [...list].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id));
}

/* Replays a season chronologically. Returns per-member stats, per-gathering rows
   (with each member's outcome) and the running group attendance series. */
function computeSeason(season) {
  const sessions = sortSessions(season.sessions);
  const members = {};
  MEMBERS.forEach((m) => {
    members[m.id] = { id: m.id, name: m.name, initial: m.name[0], attended: 0, missed: 0, strikes: 0, earned: [], cells: [], series: [], streak: 0, best: 0, byActivity: {} };
  });
  const rows = [];
  const groupSeries = [];
  let presentTotal = 0;
  sessions.forEach((s, k) => {
    const outcomes = [];
    let present = 0;
    MEMBERS.forEach((m) => {
      const x = members[m.id];
      const here = !!s.att[m.id];
      let beer = false;
      if (here) {
        x.attended++; present++; x.streak++;
        if (x.streak > x.best) x.best = x.streak;
      } else {
        x.missed++; x.streak = 0; x.strikes++;
        if (x.strikes >= STRIKE_LIMIT) {
          x.strikes = 0; beer = true;
          x.earned.push({ sid: s.id, date: s.date, activity: s.activity });
        }
      }
      if (!x.byActivity[s.activity]) x.byActivity[s.activity] = { p: 0, t: 0 };
      x.byActivity[s.activity].t++;
      if (here) x.byActivity[s.activity].p++;
      x.cells.push({ sid: s.id, here: here, beer: beer, date: s.date, activity: s.activity });
      x.series.push(x.attended / (k + 1));
      outcomes.push({ id: m.id, name: m.name, initial: m.name[0], here: here, beer: beer, strikes: x.strikes });
    });
    presentTotal += present;
    groupSeries.push(presentTotal / (MEMBERS.length * (k + 1)));
    rows.push({ s: s, present: present, outcomes: outcomes });
  });
  return { members: members, rows: rows, count: sessions.length, groupSeries: groupSeries };
}

/* Beer ledger derived from a computed season + the season's payment list. */
function ledgerFor(season, C) {
  const out = {};
  MEMBERS.forEach((m) => {
    const earned = C.members[m.id].earned;
    const paidDates = season.paid[m.id] || [];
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
  const a = form.activity.trim().toLowerCase();
  if (!a) return null;
  return season.sessions.find((x) => x.id !== form.editId && x.date === form.date && x.activity.trim().toLowerCase() === a) || null;
}

const CANONICAL_ACTIVITIES = {
  'video games': 'Video Games',
  'board games': 'Board Games',
  'disc golf': 'Disc Golf',
  'movie night': 'Movie Night',
  'mixed activities': 'Mixed Activities',
  poker: 'Poker'
};

function normalizeActivity(value) {
  const trimmed = String(value || '').trim();
  return CANONICAL_ACTIVITIES[trimmed.toLowerCase()] || trimmed;
}

function normalizeGame(value) {
  const trimmed = String(value || '').trim();
  if (/^war\s*dogs$/i.test(trimmed)) return 'Wardogs';
  return trimmed;
}

function liveSessionsOf(seasons) {
  return (seasons || []).filter((s) => !s.imported).flatMap((s) => s.sessions || []);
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
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };
  DEFAULT_ACTIVITIES.forEach(push);
  liveSessionsOf(seasons).forEach((event) => push(event.activity));
  return out;
}

function liveLocationsFor(seasons) {
  const seen = new Set();
  const presets = [];
  LOCATION_OPTIONS.forEach((name) => {
    const clean = String(name || '').trim();
    if (!clean || clean === 'Other') return;
    seen.add(clean.toLowerCase());
    presets.push(clean);
  });
  const extras = [];
  liveSessionsOf(seasons).forEach((event) => {
    const clean = String(event.location || '').trim();
    if (!clean || clean.toLowerCase() === 'other') return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    extras.push(clean);
  });
  extras.sort((a, b) => a.localeCompare(b));
  return [...presets, ...extras];
}

function liveDetailsFor(seasons, activity) {
  const activityKey = normalizeActivity(activity).toLowerCase();
  if (!activityKey || activityKey === 'mixed activities') return [];
  const seen = new Set();
  const out = [];
  liveSessionsOf(seasons).forEach((event) => {
    if (normalizeActivity(event.activity).toLowerCase() !== activityKey) return;
    const clean = normalizeGame(event.game || '');
    if (!clean || clean.toLowerCase() === 'other') return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  });
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

function detailMetaFor(activity) {
  const key = normalizeActivity(activity).toLowerCase();
  return DETAIL_META[key] || { label: 'Details', choose: 'Choose details', enter: 'Enter details' };
}

function selectedGame(form, seasons) {
  const raw = form.gameChoice === 'Other' ? form.gameOther : form.gameChoice;
  const clean = normalizeGame(raw);
  return seasons ? matchCanonicalOption(liveDetailsFor(seasons, form.activity), clean) : clean;
}

function selectedLocation(form, seasons) {
  const raw = form.locationChoice === 'Other' ? form.locationOther : form.locationChoice;
  const clean = String(raw || '').trim();
  return seasons ? matchCanonicalOption(liveLocationsFor(seasons), clean) : clean;
}

function isFormComplete(form) {
  const activity = normalizeActivity(form.activity);
  const isMixed = activity.toLowerCase() === 'mixed activities';
  return MEMBERS.every((m) => form.att[m.id] !== undefined) && !!form.date && !!activity && !!selectedLocation(form) && (isMixed || !!selectedGame(form));
}
