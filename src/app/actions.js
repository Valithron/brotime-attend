/* ───────────── 4. ACTIONS (the only state transitions) ───────────── */
function currentSeason(S) { return S.seasons.find((s) => !s.closed && !s.imported) || S.seasons.find((s) => !s.closed) || S.seasons[S.seasons.length - 1]; }
function viewedSeason(S) {
  if (S.viewId === 'all') {
    return {
      id: 'all',
      name: 'All Time',
      closed: true,
      imported: true,
      isAllTime: true,
      sessions: sortSessions(S.seasons.flatMap((s) => s.sessions || [])),
      paid: {}
    };
  }
  return S.viewId != null ? (S.seasons.find((s) => s.id === S.viewId) || currentSeason(S)) : currentSeason(S);
}
function canEditNow(S) { return !S.dataRefreshing && !viewedSeason(S).closed; }
function mapCurrent(S, fn) { const id = currentSeason(S).id; return S.seasons.map((s) => (s.id === id ? fn(s) : s)); }
function memberName(id) { return (ALL_MEMBERS.find((m) => m.id === id) || { name: id }).name; }

function applyActivityField(entry, field, value, seasons) {
  if (field === 'activity' && /^war\s*dogs$/i.test(String(value).trim())) {
    const existing = liveDetailsFor(seasons, 'Video Games');
    const hasWardogs = existing.some((name) => name.toLowerCase() === 'wardogs');
    return { ...entry, activity: 'Video Games', gameChoice: hasWardogs ? 'Wardogs' : 'Other', gameOther: hasWardogs ? '' : 'Wardogs' };
  }
  if (field === 'activity' && String(value).trim().toLowerCase() !== String(entry.activity || '').trim().toLowerCase()) {
    const canonical = normalizeActivity(value);
    const next = { ...entry, activity: canonical, gameChoice: '', gameOther: '' };
    if (isDiscGolf(canonical) || isDiscGolf(entry.activity)) {
      next.locationChoice = '';
      next.locationOther = '';
    }
    return next;
  }
  if (field === 'locationChoice' && value !== 'Other') {
    return { ...entry, locationChoice: value, locationOther: '' };
  }
  if (field === 'gameChoice' && value !== 'Other') {
    return { ...entry, gameChoice: value, gameOther: '' };
  }
  return { ...entry, [field]: value };
}

function toFormActivity(item, seasons) {
  const activity = normalizeActivity(item.activity);
  const detailOptions = liveDetailsFor(seasons, activity);
  const cleanGame = normalizeGame(item.game || (isDiscGolf(activity) ? item.location : '') || '');
  const matchedGame = cleanGame ? detailOptions.find((opt) => opt.toLowerCase() === cleanGame.toLowerCase()) : '';
  const locOptions = liveLocationsFor(seasons);
  const cleanLoc = isDiscGolf(activity) ? '' : String(item.location || '').trim();
  const matchedLoc = cleanLoc ? locOptions.find((opt) => opt.toLowerCase() === cleanLoc.toLowerCase()) : '';
  return {
    activity,
    gameChoice: cleanGame ? (matchedGame || 'Other') : '',
    gameOther: cleanGame && !matchedGame ? cleanGame : '',
    locationChoice: cleanLoc ? (matchedLoc || 'Other') : '',
    locationOther: cleanLoc && !matchedLoc ? cleanLoc : ''
  };
}

const ACTIONS = {
  nav: (S, p) => {
    if (p.view === 'record' && S.view !== 'record') return { patch: { view: 'record', menu: null, confirmDel: false, form: blankForm(S.today) } };
    return { patch: { view: p.view, menu: null, confirmDel: false } };
  },
  setBoardMode: (S, p) => ({ patch: { boardMode: p.mode === 'trends' || p.mode === 'planner' ? p.mode : 'overview', raceFocus: null } }),
  setPlannerField: (S, p) => {
    const cur = S.planner || { day: 'Sunday', activity: '', location: '', busy: false, error: '', result: null };
    const next = { ...cur, [p.field]: p.value, error: '' };
    if (p.field === 'activity' && isDiscGolf(p.value)) next.location = '';
    return { patch: { planner: next } };
  },
  applyPlannerTweak: (S, p) => {
    const cur = S.planner || { day: 'Sunday', activity: '', location: '', busy: false, error: '', result: null };
    const day = p.day || cur.day || 'Sunday';
    const activity = p.activity != null ? normalizeActivity(p.activity) : cur.activity;
    const location = isDiscGolf(activity) ? '' : (p.location != null ? p.location : cur.location);
    return { patch: { planner: { ...cur, day, activity, location, error: '' } } };
  },
  toggleRaceFocus: (S, p) => ({ patch: { raceFocus: S.raceFocus === p.id ? null : p.id } }),
  toggleAlumni: (S) => ({ patch: { showAlumni: !S.showAlumni, raceFocus: null } }),
  toggleMenu: (S, p) => ({ patch: { menu: S.menu === p.menu ? null : p.menu, confirmNew: false } }),
  closeMenu: () => ({ patch: { menu: null, confirmNew: false } }),
  pickSeason: (S, p) => ({ patch: { viewId: p.id, menu: null, confirmNew: false, openId: null, raceFocus: null } }),
  askNewSeason: () => ({ patch: { confirmNew: true } }),
  cancelNewSeason: () => ({ patch: { confirmNew: false } }),
  startSeason: (S) => {
    const seasons = S.seasons.map((s) => (s.closed ? s : { ...s, closed: true }));
    const activeYear = Number(currentSeason(S).name);
    const year = String(Math.max(new Date().getFullYear(), Number.isInteger(activeYear) ? activeYear + 1 : new Date().getFullYear()));
    seasons.push(emptySeason('s' + (S.nextId + 1), year));
    return { patch: { seasons: seasons, nextId: S.nextId + 1, viewId: null, view: 'board', menu: null, confirmNew: false, form: blankForm(S.today) }, toast: { text: year + ' started' } };
  },
  openMember: (S, p) => ({ patch: { view: 'member', memberId: p.id, menu: null } }),
  openGathering: (S, p) => ({ patch: { view: 'history', openId: p.id, histFilter: 'all' } }),
  toggleGathering: (S, p) => ({ patch: { openId: S.openId === p.id ? null : p.id } }),
  filterHistory: (S, p) => ({ patch: { histFilter: S.histFilter === p.id ? 'all' : p.id } }),
  filterLedger: (S, p) => ({ patch: { ledgerFilter: p.key } }),

  setField: (S, p) => ({ patch: { form: applyActivityField(S.form, p.field, p.value, S.seasons) } }),
  addExtraActivity: (S) => {
    const extras = Array.isArray(S.form.extraActivities) ? S.form.extraActivities : [];
    if (extras.length >= 3) return {};
    return { patch: { form: { ...S.form, extraActivities: [...extras, blankActivity()] } } };
  },
  removeExtraActivity: (S, p) => {
    const extras = (S.form.extraActivities || []).filter((_, i) => i !== p.index);
    return { patch: { form: { ...S.form, extraActivities: extras } } };
  },
  setExtraField: (S, p) => {
    const extras = (S.form.extraActivities || []).map((item, i) => (
      i === p.index ? applyActivityField(item, p.field, p.value, S.seasons) : item
    ));
    return { patch: { form: { ...S.form, extraActivities: extras } } };
  },
  setAttendance: (S, p) => ({ patch: { form: { ...S.form, att: { ...S.form.att, [p.id]: p.value } } } }),
  setAllAttendance: (S, p) => {
    const att = {};
    MEMBERS.forEach((m) => { att[m.id] = p.value; });
    return { patch: { form: { ...S.form, att: att } } };
  },
  startEdit: (S, p) => {
    const s = currentSeason(S).sessions.find((x) => x.id === p.id);
    if (!s) return {};
    const acts = sessionActivities(s);
    const primary = acts[0] ? toFormActivity(acts[0], S.seasons) : blankActivity();
    const extraActivities = acts.slice(1).map((a) => toFormActivity(a, S.seasons));
    return { patch: { view: 'record', confirmDel: false, form: {
      editId: s.id, date: s.date,
      ...primary,
      extraActivities,
      notes: s.notes || '', att: { ...s.att },
      editSnapshot: { date: s.date, activity: s.activity, game: s.game || '', location: s.location || '', activities: acts, notes: s.notes || '', attendance: { ...s.att } }
    } } };
  },
  cancelEdit: (S) => ({ patch: { view: 'history', confirmDel: false, form: blankForm(S.today) } }),

  saveGathering: (S) => {
    const f = S.form;
    if (!isFormComplete(f) || findDuplicate(currentSeason(S), f)) return {};
    const id = f.editId || S.nextId + 1;
    const activities = formActivities(f, S.seasons);
    const primary = activities[0];
    const summaryActivity = activities.length > 1 ? activities.map((a) => a.activity).join(' + ') : primary.activity;
    const session = {
      id: id, date: f.date, activity: summaryActivity, game: primary.game, location: primary.location,
      activities, notes: f.notes.trim(), att: { ...f.att }, attendanceComplete: true
    };
    const seasons = mapCurrent(S, (s) => ({ ...s, sessions: f.editId ? s.sessions.map((x) => (x.id === id ? session : x)) : [...s.sessions, session] }));
    const C = computeSeason(seasons.find((s) => !s.closed));
    const row = C.rows.find((r) => r.s.id === id);
    const beers = row ? row.outcomes.filter((o) => o.beer).map((o) => o.name) : [];
    const text = beers.length ? beers.join(', ') + (beers.length > 1 ? ' each earned a beer' : ' earned a beer') : (f.editId ? 'Changes saved' : 'Gathering saved');
    return {
      patch: { seasons: seasons, nextId: f.editId ? S.nextId : S.nextId + 1, view: 'history', openId: id, histFilter: 'all', confirmDel: false, form: blankForm(S.today) },
      toast: { text: text, pint: beers.length > 0 }
    };
  },
  deleteGathering: (S) => {
    if (!S.confirmDel) return { patch: { confirmDel: true } };
    const id = S.form.editId;
    const seasons = mapCurrent(S, (s) => ({ ...s, sessions: s.sessions.filter((x) => x.id !== id) }));
    return { patch: { seasons: seasons, view: 'history', openId: null, confirmDel: false, form: blankForm(S.today) }, toast: { text: 'Gathering deleted' } };
  },

  settleBeer: (S, p) => ({
    patch: { seasons: mapCurrent(S, (s) => ({ ...s, paid: { ...s.paid, [p.id]: [...(s.paid[p.id] || []), S.today] } })) },
    toast: { text: memberName(p.id) + ' settled a beer' }
  }),
  undoBeer: (S, p) => ({
    patch: { seasons: mapCurrent(S, (s) => ({ ...s, paid: { ...s.paid, [p.id]: (s.paid[p.id] || []).slice(0, -1) } })) },
    toast: { text: 'Payment reversed for ' + memberName(p.id) }
  })
};
