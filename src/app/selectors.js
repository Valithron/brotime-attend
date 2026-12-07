/* ───────────── 5. SELECTORS (pure view-models) ───────────── */
function fmtDate(iso) {
  const d = new Date(iso + 'T12:00:00');
  return {
    wd: d.toLocaleDateString('en-US', { weekday: 'long' }), d: d.getDate(),
    mo: d.toLocaleDateString('en-US', { month: 'short' }),
    month: d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    shortMonth: d.toLocaleDateString('en-US', { month: 'short', year: '2-digit' }),
    when: d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  };
}
function pipsFor(strikes, hit) { return [0, 1, 2, 3, 4].map((i) => ({ cls: hit ? 'hit' : (i < strikes ? 'on' : '') })); }
/* vertical offset of the liquid for n strikes (0 = empty, hidden below the glass) */
function liquidShift(n) { return n <= 0 ? GLASS_INNER + 12 : Math.round((1 - Math.min(n, STRIKE_LIMIT) / STRIKE_LIMIT) * (GLASS_INNER - 8)); }
function liquidClass(strikes) { return strikes === STRIKE_LIMIT - 1 ? 'hot' : ''; }
/* one cell vocabulary everywhere: here | gone (empty seat) | beer | unknown */
function cellCls(c) { return c.unknown ? 'unknown' : (c.here ? 'here' : (c.beer ? 'beer' : 'gone')); }
function outcomeText(c) { return c.unknown ? 'unknown' : (c.here ? 'present' : (c.beer ? 'absent, beer earned' : 'absent')); }
function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

const SHARE_URL = 'https://brotime719.com/';
const SHARE_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* Share dates are date-only values. Format the stored parts directly so the
   recap never crosses a day boundary because of a timezone conversion. */
function shareDate(iso) {
  const parts = String(iso || '').split('-');
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (parts.length !== 3 || !parts[0] || !Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) return '';
  return SHARE_MONTHS[month - 1] + ' ' + day + ', ' + parts[0];
}

function eventForShare(S, id) {
  return S.seasons.flatMap((season) => season.sessions).find((event) => event.id === id) || null;
}

function eventShareView(S, id, _archive, bind) {
  const session = eventForShare(S, id);
  const saved = S.share || {};
  const same = saved.id === id;
  return {
    copyRecap: bind('copyWeeklyRecap', { id }),
    recapLabel: same && saved.status === 'copied' ? 'Copied' : 'Copy event recap',
    recapDisabled: !shareAttendanceComplete(session),
    recapBlocked: !shareAttendanceComplete(session),
    recapFallback: same && saved.status === 'fallback',
    recapText: same ? saved.text || '' : '',
    selectRecap: bind('selectShareFallback')
  };
}

function shareMembers() { return DISPLAY_MEMBERS; }

function shareAttendanceComplete(session) {
  if (!session || session.attendanceComplete === false) return false;
  return MEMBERS.every((member) => session.att && typeof session.att[member.id] === 'boolean');
}

function shareNames(session, present) {
  const attendance = session && session.att ? session.att : {};
  return shareMembers().filter((member) => typeof attendance[member.id] === 'boolean' && attendance[member.id] === present).map((member) => member.name);
}

function shareDebtText(season, session) {
  if (!season || season.imported || season.isAllTime) return 'Beer debt: not tracked';
  const ordered = sortSessions(season.sessions);
  const eventIndex = ordered.findIndex((event) => event.id === session.id);
  if (eventIndex < 0) return 'Beer debt: not tracked';
  const throughEvent = ordered.slice(0, eventIndex + 1);
  const C = computeSeason({ ...season, sessions: throughEvent });
  const paid = Object.fromEntries(MEMBERS.map((member) => [
    member.id,
    (season.paid && season.paid[member.id] || []).filter((date) => date <= session.date)
  ]));
  const ledger = ledgerFor({ paid }, C);
  const owing = shareMembers()
    .map((member) => ({ name: member.name, owed: ledger[member.id].owed }))
    .filter((member) => member.owed > 0)
    .map((member) => member.name + ' owes ' + plural(member.owed, 'beer', 'beers'));
  return 'Beer debt: ' + (owing.length ? owing.join(', ') : 'none');
}

/* BroTime share mug: one attendance-specific head/fill treatment over a fixed
   glass silhouette. Every design has five interior rows; names fill upward. */
function shareMug(session) {
  const present = shareNames(session, true);
  const count = present.length;
  const edges = ['|  \\', '|   |', '|   |', '|__/', '|'];
  const empty = '         ';
  const row = (interior, edge) => '  |' + interior + edge;
  const nameRow = (name) => (' ' + name).padEnd(9, ' ');
  let head = [];
  let contents = [];

  if (count === 5) {
    head = ['      o  °', '   .oOo.oOo.', '  ( o  O  o )', '  |~~~~~~~~~|__'];
    contents = present.map(nameRow);
  } else if (count === 4) {
    head = ['       °', '    .oOo.', '  |~~~~~~~~~|__'];
    contents = [empty, ...present.map(nameRow)];
  } else if (count === 3) {
    head = ['  | .o.o.o. |__'];
    contents = [empty, empty, ...present.map(nameRow)];
  } else if (count === 2) {
    head = ['  |         |__'];
    contents = [empty, empty, '~o~~~~o~~', ...present.map(nameRow)];
  } else if (count === 1) {
    head = ['  |         |__'];
    contents = [empty, empty, empty, '~~~~o~~~~', ...present.map(nameRow)];
  } else {
    head = ['  |         |__'];
    contents = [empty, empty, empty, '   o  °  ', '  .oOo.  '];
  }

  const rows = contents.map((interior, index) => row(interior, edges[index]));
  return [...head, ...rows, "  '========='", '      ' + count + '/' + MEMBERS.length].join('\n');
}

function shareMetadataLine(session) {
  const acts = sessionActivities(session);
  if (acts.length > 1) {
    const sharedLoc = sharedActivityLocation(acts);
    if (sharedLoc) {
      const parts = acts.map((a) => {
        const g = String(a.game || '').trim();
        return g && g.toLowerCase() !== sharedLoc.toLowerCase() && g.toLowerCase() !== a.activity.toLowerCase()
          ? a.activity + ' (' + g + ')'
          : a.activity;
      }).join(' + ');
      return parts + ' · ' + sharedLoc;
    }
    return acts.map((a) => {
      const m = formatActivityMetaItem(a);
      return m ? a.activity + ' (' + m + ')' : a.activity;
    }).join(' + ');
  }
  const rawActivity = String(session.activity || '').trim();
  const rawGame = String(session.game || '').trim();
  const activity = /^pool$/i.test(rawActivity) ? 'Billiards' : rawActivity;
  const game = /^pool$/i.test(rawGame) ? 'Billiards' : rawGame;
  const location = String(session.location || '').trim();
  const showGame = game && game.toLowerCase() !== activity.toLowerCase() ? game : '';
  const meta = showGame && location && showGame.toLowerCase() === location.toLowerCase()
    ? [activity, showGame]
    : [activity, showGame, location];
  return meta.filter(Boolean).join(' · ');
}

function shareMessage(session, season) {
  const metadata = shareMetadataLine(session);
  const absent = shareNames(session, false);
  const lines = ['BroTime · ' + shareDate(session.date)];
  if (metadata) lines.push(metadata);
  lines.push('', '```', shareMug(session), '```', '');
  if (absent.length) lines.push('Out: ' + absent.join(', '), '');
  lines.push(shareDebtText(season, session), '');
  lines.push('<' + SHARE_URL + '>');
  return lines.join('\n');
}

function buildShareContext(S, season) {
  const sessions = sortSessions(season.sessions).filter((session) => !S.today || session.date <= S.today || shareAttendanceComplete(session));
  const session = sessions.length ? sessions[sessions.length - 1] : null;
  const complete = shareAttendanceComplete(session);
  const saved = S.share || {};
  const sameGathering = !!session && saved.id === session.id;
  const status = sameGathering ? (saved.status || 'idle') : 'idle';
  return {
    session: session,
    id: session ? session.id : null,
    hasGathering: !!session,
    complete: complete,
    blocked: !!session && !complete,
    date: session ? shareDate(session.date) : '',
    message: complete ? shareMessage(session, season) : '',
    status: status,
    text: sameGathering ? (saved.text || '') : '',
    error: sameGathering ? (saved.error || '') : '',
    buttonLabel: status === 'copied' ? 'Copied' : 'Copy weekly recap',
    disabled: !complete,
    fallbackVisible: status === 'fallback' && !!saved.text,
    blockedText: session ? 'Complete attendance for ' + shareDate(session.date) + ' before sharing.' : '',
    aria: complete
      ? (status === 'copied' ? 'Copied weekly recap for ' : 'Copy weekly recap for ') + shareDate(session.date)
      : (session ? 'Copy weekly recap unavailable until attendance for ' + shareDate(session.date) + ' is complete' : 'Copy weekly recap unavailable')
  };
}

function buildContext(S) {
  const season = viewedSeason(S);
  const memberList = membersForSeason(season, !!S.showAlumni);
  const C = computeSeason(season, memberList);
  const L = ledgerFor(season, C, memberList);
  const canEdit = canEditNow(S);
  const view = (S.view === 'record' && !canEdit) ? 'board' : S.view;
  const share = buildShareContext(S, season);
  const isHistorical = !!(season.imported || season.isAllTime);

  const mem = memberList.map((m) => {
    const x = C.members[m.id];
    const l = L[m.id];
    const pct = x.knownCount ? Math.round(x.attended * 100 / x.knownCount) : null;
    const pints = [];
    for (let i = 0; i < l.owed; i++) pints.push({ cls: 'owed' });
    for (let i = 0; i < l.fulfilled; i++) pints.push({ cls: 'paid' });
    return { ...x, ...l, pct: pct, pctText: pct == null ? '–' : pct + '%', pints: pints, strikeLabel: isHistorical ? (x.attended + ' of ' + x.knownCount + ' attended') : (x.strikes + ' of ' + STRIKE_LIMIT + ' strikes') };
  });

  const totals = {
    earned: mem.reduce((a, m) => a + m.earned.length, 0),
    fulfilled: mem.reduce((a, m) => a + m.fulfilled, 0)
  };
  totals.owed = totals.earned - totals.fulfilled;

  const liveSeason = currentSeason(S);
  let liveOwed = totals.owed;
  if (liveSeason && liveSeason.id !== season.id) {
    const liveC = computeSeason(liveSeason, DISPLAY_MEMBERS);
    const liveL = ledgerFor(liveSeason, liveC, DISPLAY_MEMBERS);
    liveOwed = DISPLAY_MEMBERS.reduce((sum, m) => sum + liveL[m.id].owed, 0);
  }

  return { S: S, season: season, memberList: memberList, isHistorical: isHistorical, C: C, L: L, canEdit: canEdit, view: view, mem: mem, totals: totals, liveOwed: liveOwed, share: share };
}

function formatSessionNotes(s) {
  const notes = String((s && s.notes) || '');
  if (!notes) return '';
  const hasBilliards = sessionActivities(s).some((a) => a.activity.toLowerCase() === 'billiards');
  if (!hasBilliards) return notes;
  return notes.replace(/\bPool\b/g, 'Billiards').replace(/\bpool\b/g, 'billiards');
}

function sessionRow(ctx, bind, r) {
  const d = fmtDate(r.s.date);
  const open = ctx.S.openId === r.s.id;
  const anyBeer = r.outcomes.some((o) => o.beer);
  const allHere = r.known > 0 && r.present === r.known;
  const orderedOutcomes = [...r.outcomes].sort((a, b) => a.name.localeCompare(b.name));
  const away = orderedOutcomes.filter((o) => !o.here && !o.unknown).map((o) => o.name + (o.beer ? ' (beer earned)' : ''));
  const title = formatSessionTitle(r.s);
  const eventMeta = formatSessionMeta(r.s);
  const notes = formatSessionNotes(r.s);
  return {
    ...eventShareView(ctx.S, r.s.id, false, bind),
    isRow: true, isHead: false, label: '', id: r.s.id, wd: d.wd, d: d.d, mo: d.mo, when: d.when,
    activity: title, eventMeta: eventMeta, hasEventMeta: !!eventMeta, location: r.s.location || '',
    notes: notes, hasNotes: !!notes, allHere: allHere,
    open: open, canEdit: ctx.canEdit, rowCls: open ? 'open' : '', dotCls: anyBeer ? 'beer' : (allHere ? 'full' : ''),
    aria: title + (eventMeta ? ', ' + eventMeta : '') + ', ' + d.wd + ' ' + d.when + ', ' + (allHere ? 'everyone present' : 'absent: ' + (away.join(', ') || 'none')),
    chips: orderedOutcomes.map((o) => ({ initial: o.initial, cls: cellCls(o), tip: o.name + ' ' + outcomeText(o) })),
    effects: orderedOutcomes.filter((o) => !o.here && !o.unknown).map((o) => ({
      id: o.id, name: o.name, beer: o.beer, pips: pipsFor(o.strikes, o.beer),
      showPips: !ctx.isHistorical,
      aria: o.name + (ctx.isHistorical ? ' absent' : (o.beer ? ' reached ' + STRIKE_LIMIT + ' strikes and earned a beer' : ' now at ' + o.strikes + ' of ' + STRIKE_LIMIT + ' strikes'))
    })),
    toggle: bind('toggleGathering', { id: r.s.id }), edit: bind('startEdit', { id: r.s.id }), openBoard: bind('openGathering', { id: r.s.id })
  };
}

const CAT_ICONS = {
  'video games': 'i-cat-vg',
  'board games': 'i-cat-bg',
  'disc golf': 'i-cat-dg',
  'movie night': 'i-cat-mv',
  'poker': 'i-cat-pk',
  'juice/wine night': 'i-cat-jw',
  'billiards': 'i-cat-bl',
  'other': 'i-cat-ot'
};
const PIE_TONES = ['#ede6d8', '#c2b9aa', '#978e80', '#70685d', '#544e46', '#403b35', '#322e29', '#272420'];

function catIconFor(name) {
  const key = String(name || '').trim().toLowerCase();
  return CAT_ICONS[key] || 'i-cat-ot';
}

function buildMemberCatPie(mm) {
  const entries = Object.keys(mm.byActivity)
    .filter((k) => !isUnrecorded(k) && k.toLowerCase() !== 'skipped')
    .map((name) => {
      const rec = mm.byActivity[name];
      const pct = rec.t ? Math.round(rec.p * 100 / rec.t) : 0;
      return { name, p: rec.p, t: rec.t, pct };
    })
    .filter((e) => e.t > 0)
    .sort((a, b) => (b.p - a.p) || (b.t - a.t) || a.name.localeCompare(b.name));

  if (!entries.length) {
    return { hasPie: false, hasSlices: false, totalAtt: '0', slices: [], rows: [] };
  }
  const totalAtt = entries.reduce((sum, e) => sum + e.p, 0);
  const RO = 58;
  const RI = 35;
  const cx = 70;
  const cy = 70;
  let angle = -Math.PI / 2;
  const slices = [];
  const rows = entries.map((e, idx) => {
    const tone = PIE_TONES[Math.min(idx, PIE_TONES.length - 1)];
    const icon = catIconFor(e.name);
    const key = e.name.toLowerCase();
    const share = totalAtt ? Math.round(e.p * 100 / totalAtt) : 0;
    if (e.p > 0 && totalAtt > 0) {
      const frac = e.p / totalAtt;
      const sweep = frac * Math.PI * 2;
      let d = '';
      let popX = 0;
      let popY = 0;
      if (frac >= 0.999) {
        d = 'M' + cx + ' ' + (cy - RO) + 'A' + RO + ' ' + RO + ' 0 1 1 ' + (cx - 0.01) + ' ' + (cy - RO) + 'Z' +
          'M' + cx + ' ' + (cy - RI) + 'A' + RI + ' ' + RI + ' 0 1 0 ' + (cx - 0.01) + ' ' + (cy - RI) + 'Z';
      } else {
        const a1 = angle;
        const a2 = angle + sweep;
        const mid = a1 + sweep / 2;
        popX = Math.cos(mid) * 6;
        popY = Math.sin(mid) * 6;
        const ox1 = (cx + Math.cos(a1) * RO).toFixed(2);
        const oy1 = (cy + Math.sin(a1) * RO).toFixed(2);
        const ox2 = (cx + Math.cos(a2) * RO).toFixed(2);
        const oy2 = (cy + Math.sin(a2) * RO).toFixed(2);
        const ix2 = (cx + Math.cos(a2) * RI).toFixed(2);
        const iy2 = (cy + Math.sin(a2) * RI).toFixed(2);
        const ix1 = (cx + Math.cos(a1) * RI).toFixed(2);
        const iy1 = (cy + Math.sin(a1) * RI).toFixed(2);
        const large = sweep > Math.PI ? 1 : 0;
        d = 'M' + ox1 + ' ' + oy1 +
          'A' + RO + ' ' + RO + ' 0 ' + large + ' 1 ' + ox2 + ' ' + oy2 +
          'L' + ix2 + ' ' + iy2 +
          'A' + RI + ' ' + RI + ' 0 ' + large + ' 0 ' + ix1 + ' ' + iy1 + 'Z';
      }
      angle += sweep;
      slices.push({
        key,
        name: e.name,
        icon,
        d,
        tone,
        popX: popX.toFixed(1) + 'px',
        popY: popY.toFixed(1) + 'px',
        pct: e.pct + '%',
        frac: e.p + '/' + e.t,
        tip: e.name + ': ' + e.p + '/' + e.t + ' (' + e.pct + '% attendance · ' + share + '% of attended nights)'
      });
    }
    return {
      key,
      name: e.name,
      icon,
      tone,
      frac: e.p + '/' + e.t,
      pct: e.pct + '%',
      cls: e.pct === 100 ? 'full' : (e.p === 0 ? 'zero' : ''),
      aria: e.name + ': ' + e.p + ' of ' + e.t + ' attended (' + e.pct + '%)'
    };
  });
  return { hasPie: true, hasSlices: slices.length > 0, totalAtt: String(totalAtt), slices, rows };
}

const GAME_UNIT_ACTIVITIES = new Set(['Video Games', 'Board Games', 'Poker', 'Billiards']);

function unitListNames(session, discOnly) {
  // Other categories also store their detail in game (for example, a movie title).
  return [...new Set(sessionActivities(session)
    .filter((a) => discOnly ? isDiscGolf(a.activity) : GAME_UNIT_ACTIVITIES.has(a.activity))
    .map((a) => discOnly ? (a.game || a.location) : a.game)
    .filter(Boolean))];
}

function buildMemberUnitList(C, mm, bind, { discOnly = false } = {}) {
  const map = {};
  C.rows.forEach((r) => {
    const raw = r.s.att && r.s.att[mm.id];
    if (raw === null || raw === undefined) return;
    const here = !!raw;
    const outcome = r.outcomes.find((o) => o.id === mm.id);
    const beer = !!(outcome && outcome.beer);
    const names = unitListNames(r.s, discOnly);
    names.forEach((g) => {
      if (!map[g]) map[g] = { p: 0, t: 0, items: [] };
      map[g].t++;
      if (here) map[g].p++;
      map[g].items.push({ s: r.s, here, beer });
    });
  });
  const all = Object.keys(map).map((name) => {
    const rec = map[name];
    const pct = rec.t ? Math.round(rec.p * 100 / rec.t) : 0;
    return { name, p: rec.p, t: rec.t, pct, items: rec.items };
  });
  const minN = !discOnly && mm.knownCount > 10 ? 2 : 1;
  const filtered = all.filter((x) => x.t >= minN);
  const chosen = (filtered.length ? filtered : all)
    .sort((a, b) => (b.t - a.t) || (b.pct - a.pct) || a.name.localeCompare(b.name))
    .slice(0, 12);

  return chosen.map((g) => {
    const undefeated = g.p === g.t && g.t > 0;
    return {
      name: g.name,
      frac: g.p + '/' + g.t,
      cls: undefeated ? 'full' : (g.p === 0 ? 'zero' : ''),
      aria: g.name + ': ' + g.p + ' of ' + g.t + ' attended (' + g.pct + '%)',
      tiles: g.items.map((item) => {
        const cls = item.here ? (undefeated ? 'full' : 'high') : (item.beer ? 'beer' : 'miss');
        return {
          sid: item.s.id,
          cls,
          tip: fmtDate(item.s.date).when + ' · ' + g.name + ' · ' + (item.here ? 'present' : (item.beer ? 'absent, beer earned' : 'absent')),
          go: bind('openGathering', { id: item.s.id })
        };
      })
    };
  });
}

function buildMemberLocBars(C, mm) {
  const courseKeys = new Set();
  C.rows.forEach((r) => {
    sessionActivities(r.s).forEach((a) => {
      if (isDiscGolf(a.activity)) {
        const c = String(a.game || a.location || '').trim().toLowerCase();
        if (c) courseKeys.add(c);
      }
    });
  });
  const map = {};
  C.rows.forEach((r) => {
    const raw = r.s.att && r.s.att[mm.id];
    if (raw === null || raw === undefined) return;
    const here = !!raw;
    const locs = [...new Set(
      sessionActivities(r.s)
        .filter((a) => !isDiscGolf(a.activity))
        .map((a) => String(a.location || '').trim())
        .filter((l) => l && !courseKeys.has(l.toLowerCase()))
    )];
    locs.forEach((l) => {
      if (!map[l]) map[l] = { p: 0, t: 0 };
      map[l].t++;
      if (here) map[l].p++;
    });
  });
  const all = Object.keys(map).map((name) => {
    const rec = map[name];
    const pct = rec.t ? Math.round(rec.p * 100 / rec.t) : 0;
    return { name, p: rec.p, t: rec.t, pct };
  });
  const minN = mm.knownCount > 10 ? 2 : 1;
  const filtered = all.filter((x) => x.t >= minN);
  const chosen = (filtered.length ? filtered : all)
    .sort((a, b) => (b.t - a.t) || (b.pct - a.pct) || a.name.localeCompare(b.name))
    .slice(0, 10);
  const maxT = Math.max(1, ...chosen.map((x) => x.t));

  return chosen.map((x) => {
    const totalW = Math.max(8, Math.round((x.t / maxT) * 100));
    const fillW = x.t ? Math.round((x.p / x.t) * 100) : 0;
    return {
      name: x.name,
      frac: x.p + '/' + x.t,
      pct: x.pct + '%',
      totalW: totalW + '%',
      fillW: fillW + '%',
      cls: x.pct === 100 ? 'full' : (x.p === 0 ? 'zero' : ''),
      aria: x.name + ': ' + x.p + ' of ' + x.t + ' attended (' + x.pct + '%)'
    };
  });
}

function buildMemberSunMon(mm) {
  const sun = mm.byWeekday.Sunday || { p: 0, t: 0 };
  const mon = mm.byWeekday.Monday || { p: 0, t: 0 };
  if (!sun.t && !mon.t) return { hasSunMon: false, sun: null, mon: null };
  const sp = sun.t ? Math.round(sun.p * 100 / sun.t) : null;
  const mp = mon.t ? Math.round(mon.p * 100 / mon.t) : null;
  return {
    hasSunMon: true,
    sun: {
      pctText: sp == null ? '–' : sp + '%',
      sub: sun.t ? sun.p + '/' + sun.t : '0 nights',
      aria: 'Sunday: ' + (sp == null ? 'no gatherings' : sp + '%, ' + sun.p + ' of ' + sun.t)
    },
    mon: {
      pctText: mp == null ? '–' : mp + '%',
      sub: mon.t ? mon.p + '/' + mon.t : '0 nights',
      aria: 'Monday: ' + (mp == null ? 'no gatherings' : mp + '%, ' + mon.p + ' of ' + mon.t)
    }
  };
}

function buildBreakdownBars(map, { minCount = 1, maxItems = 12, sortByWeekday = false } = {}) {
  const entries = Object.keys(map).map((k) => ({
    name: k,
    p: map[k].p,
    t: map[k].t,
    v: map[k].t ? Math.round(map[k].p * 100 / map[k].t) : 0
  }));
  const filtered = entries.filter((e) => e.t >= minCount);
  const list = filtered.length ? filtered : entries;
  if (sortByWeekday) {
    list.sort((a, b) => WEEKDAY_ORDER.indexOf(a.name) - WEEKDAY_ORDER.indexOf(b.name));
  } else {
    list.sort((a, b) => b.v - a.v || b.t - a.t || a.name.localeCompare(b.name));
  }
  return list.slice(0, maxItems).map((a) => ({
    name: a.name,
    pct: a.v + '%',
    w: a.v + '%',
    sub: a.p + '/' + a.t,
    aria: a.name + ': ' + a.v + '%, ' + a.p + ' of ' + plural(a.t, 'gathering', 'gatherings')
  }));
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const RACE_COLORS = {
  a: '#e89b3c',
  i: '#f4eee1',
  j: '#69a9d6',
  n: '#e65f45',
  s: '#86b88e',
  john: '#b59cd6'
};

function buildContribMatrix(rows, todayIso, bind) {
  if (!rows.length) return { hasContrib: false, monthTicks: [], years: [] };
  const byYear = new Map();
  rows.forEach((r) => {
    const year = r.s.date.slice(0, 4);
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(r);
  });
  const yearKeys = [...byYear.keys()].sort();
  const refYear = Number(yearKeys[yearKeys.length - 1]) || 2026;
  const refJan1 = Date.UTC(refYear, 0, 1);
  const refDow = new Date(refJan1).getUTCDay();
  const monthTicks = MONTH_SHORT.map((label, m) => {
    const dayIdx = Math.floor((Date.UTC(refYear, m, 1) - refJan1) / 86400000);
    const col = Math.floor((dayIdx + refDow) / 7) + 2;
    return { label, col: Math.min(col, 51) };
  });

  const years = yearKeys.map((yearStr) => {
    const yNum = Number(yearStr);
    const jan1 = Date.UTC(yNum, 0, 1);
    const jan1Dow = new Date(jan1).getUTCDay();
    const weeks = Array.from({ length: 53 }, () => []);
    byYear.get(yearStr).forEach((r) => {
      const [y, m, d] = r.s.date.split('-').map(Number);
      const dayIdx = Math.floor((Date.UTC(y, m - 1, d) - jan1) / 86400000);
      const w = Math.max(0, Math.min(52, Math.floor((dayIdx + jan1Dow) / 7)));
      weeks[w].push(r);
    });
    const cells = weeks.map((bucket, w) => {
      const weekStartMs = jan1 + (w * 7 - jan1Dow) * 86400000;
      const weekEndMs = weekStartMs + 6 * 86400000;
      const outOfYear = weekEndMs < jan1 || weekStartMs > Date.UTC(yNum, 11, 31);
      if (outOfYear && !bucket.length) {
        return { key: yearStr + '-' + w, hasEvent: false, noEvent: true, cls: 'out', tip: '', go: null };
      }
      if (!bucket.length) {
        const wkDate = new Date(Math.max(weekStartMs, jan1)).toISOString().slice(0, 10);
        const isFuture = todayIso && wkDate > todayIso;
        return { key: yearStr + '-' + w, hasEvent: false, noEvent: true, cls: isFuture ? 'future' : 'empty', tip: '', go: null };
      }
      const allSkipped = bucket.every((r) => {
        const acts = sessionActivities(r.s);
        return acts.length > 0 && acts.every((a) => a.activity.toLowerCase() === 'skipped');
      });
      const pSum = bucket.reduce((s, r) => s + r.present, 0);
      const kSum = bucket.reduce((s, r) => s + r.known, 0);
      const pct = kSum ? Math.round(pSum * 100 / kSum) : 0;
      let cls = 'low';
      if (allSkipped) cls = 'skip';
      else if (kSum > 0 && pSum === kSum) cls = 'full';
      else if (pct >= 75) cls = 'high';
      else if (pct >= 50) cls = 'mid';
      const latest = bucket[bucket.length - 1];
      const tip = bucket.map((r) => {
        const title = formatSessionTitle(r.s);
        const meta = formatSessionMeta(r.s);
        return fmtDate(r.s.date).when + ' · ' + title + (meta ? ' (' + meta + ')' : '') + ' · ' + r.present + '/' + r.known;
      }).join(' / ');
      return {
        key: yearStr + '-' + w,
        hasEvent: true,
        noEvent: false,
        cls: cls,
        tip: tip,
        sid: latest.s.id,
        go: bind('openGathering', { id: latest.s.id })
      };
    });
    return { year: yearStr, cells };
  });

  return { hasContrib: years.length > 0, monthTicks, years };
}

function buildSeasonRace(ctx, bind) {
  const rows = ctx.C.rows;
  if (rows.length < 2 || !ctx.mem.length) {
    return { hasRace: false, avgPoints: '', series: [], ends: [], ticks: [], datesAttr: '', startLabel: '', endLabel: '', hasFocus: false };
  }
  const focus = ctx.S.raceFocus || null;
  const W = 360;
  const H = 120;
  const PAD_T = 8;
  const PAD_B = 8;
  const PLOT_H = H - PAD_T - PAD_B;
  const xOf = (i) => (rows.length > 1 ? (i / (rows.length - 1)) * W : W / 2);

  const rawSeries = [];
  let minVal = 1;
  ctx.mem.forEach((m) => {
    let first = -1;
    let last = -1;
    m.cells.forEach((c, i) => {
      if (!c.unknown) {
        if (first === -1) first = i;
        last = i;
      }
    });
    if (first === -1) return;
    const pts = [];
    for (let i = first; i <= last; i++) {
      const v = m.series[i];
      if (v < minVal) minVal = v;
      pts.push({ i, v });
    }
    rawSeries.push({
      id: m.id,
      name: m.name,
      pct: m.pct == null ? 0 : m.pct,
      pctText: m.pctText,
      color: RACE_COLORS[m.id] || '#f4eee1',
      pts
    });
  });

  if (!rawSeries.length) {
    return { hasRace: false, avgPoints: '', series: [], ends: [], ticks: [], datesAttr: '', startLabel: '', endLabel: '', hasFocus: false };
  }

  ctx.C.groupSeries.forEach((v) => { if (v < minVal) minVal = v; });
  const yMin = minVal >= 0.65 ? 0.5 : (minVal >= 0.4 ? 0.25 : 0);
  const yOf = (v) => {
    const clamped = Math.max(yMin, Math.min(1, v));
    return PAD_T + (1 - (clamped - yMin) / (1 - yMin)) * PLOT_H;
  };

  const avgPoints = ctx.C.groupSeries.map((v, i) => xOf(i).toFixed(1) + ',' + yOf(v).toFixed(1)).join(' ');
  const series = rawSeries.map((s) => {
    const focused = focus === s.id;
    const dimmed = !!focus && !focused;
    const points = s.pts.map((p) => xOf(p.i).toFixed(1) + ',' + yOf(p.v).toFixed(1)).join(' ');
    return {
      id: s.id,
      name: s.name,
      color: s.color,
      points: points,
      cls: focused ? 'focus' : (dimmed ? 'dim' : '')
    };
  });

  const minGap = rawSeries.length >= 6 ? 15 : 17;
  const ends = rawSeries.map((s) => {
    const lastV = s.pts[s.pts.length - 1].v;
    return {
      id: s.id,
      name: s.name,
      pct: s.pct,
      pctText: s.pctText,
      color: s.color,
      top: (yOf(lastV) / H) * 100
    };
  }).sort((a, b) => a.top - b.top || b.pct - a.pct || a.name.localeCompare(b.name));

  for (let i = 1; i < ends.length; i++) {
    if (ends[i].top < ends[i - 1].top + minGap) ends[i].top = ends[i - 1].top + minGap;
  }
  if (ends.length && ends[ends.length - 1].top > 93) {
    ends[ends.length - 1].top = 93;
    for (let i = ends.length - 2; i >= 0; i--) {
      if (ends[i].top > ends[i + 1].top - minGap) ends[i].top = ends[i + 1].top - minGap;
    }
  }
  ends.forEach((e) => {
    const focused = focus === e.id;
    const dimmed = !!focus && !focused;
    e.top = Math.max(7, Math.min(93, e.top)).toFixed(1);
    e.focused = focused;
    e.cls = focused ? 'focus' : (dimmed ? 'dim' : '');
    e.aria = e.name + ', ' + e.pctText + ' attendance' + (focused ? ', highlighted' : '');
    e.pick = bind('toggleRaceFocus', { id: e.id });
  });

  const midPct = Math.round(((1 + yMin) / 2) * 100);
  const ticks = [
    { y: PAD_T, label: '100%', top: ((PAD_T / H) * 100).toFixed(1) },
    { y: PAD_T + PLOT_H / 2, label: midPct + '%', top: (((PAD_T + PLOT_H / 2) / H) * 100).toFixed(1) },
    { y: H - PAD_B, label: Math.round(yMin * 100) + '%', top: (((H - PAD_B) / H) * 100).toFixed(1) }
  ];

  return {
    hasRace: true,
    avgPoints,
    series,
    ends,
    ticks,
    hasFocus: !!focus,
    datesAttr: rows.map((r) => fmtDate(r.s.date).when).join('|'),
    startLabel: fmtDate(rows[0].s.date).shortMonth,
    endLabel: fmtDate(rows[rows.length - 1].s.date).shortMonth
  };
}

function memberShortLabels(mem) {
  const counts = {};
  mem.forEach((m) => { const k = m.name[0]; counts[k] = (counts[k] || 0) + 1; });
  return mem.map((m) => (counts[m.name[0]] > 1 ? m.name.slice(0, 2) : m.name[0]));
}

function buildCatMatrix(ctx) {
  const rows = ctx.C.rows;
  const cats = {};
  rows.forEach((r) => {
    if (!r.known) return;
    const acts = sessionActivities(r.s);
    [...new Set(acts.map((a) => a.activity).filter((c) => c && !isUnrecorded(c) && c.toLowerCase() !== 'skipped'))]
      .forEach((c) => {
        if (!cats[c]) cats[c] = { p: 0, k: 0, n: 0 };
        cats[c].p += r.present;
        cats[c].k += r.known;
        cats[c].n++;
      });
  });
  const catNames = Object.keys(cats).sort((a, b) =>
    (cats[b].n - cats[a].n) ||
    ((cats[b].k ? cats[b].p / cats[b].k : 0) - (cats[a].k ? cats[a].p / cats[a].k : 0)) ||
    a.localeCompare(b)
  );
  if (!catNames.length || !ctx.mem.length) {
    return { hasCatMatrix: false, cols: [], rows: [], colStyle: '' };
  }
  const shorts = memberShortLabels(ctx.mem);
  const cols = ctx.mem.map((m, i) => ({ id: m.id, name: m.name, short: shorts[i] }));
  const matrixRows = catNames.map((cat) => {
    const rec = cats[cat];
    const cells = ctx.mem.map((m) => {
      const mr = m.byActivity[cat];
      if (!mr || !mr.t) {
        return { id: m.id, cls: 'empty', val: '', tip: m.name + ' · ' + cat + ' · no data' };
      }
      const v = Math.round(mr.p * 100 / mr.t);
      const cls = v === 100 ? 'full' : (v >= 80 ? 'high' : (v >= 60 ? 'mid' : (v > 0 ? 'low' : 'zero')));
      return {
        id: m.id,
        cls,
        val: String(v),
        tip: m.name + ' · ' + cat + ' · ' + mr.p + '/' + mr.t + ' (' + v + '%)'
      };
    });
    return {
      name: cat,
      icon: catIconFor(cat),
      count: String(rec.n),
      aria: cat + ', ' + plural(rec.n, 'night', 'nights'),
      cells
    };
  });
  return {
    hasCatMatrix: true,
    cols,
    rows: matrixRows,
    colStyle: 'repeat(' + cols.length + ', minmax(0, 1fr))'
  };
}

function buildGroupUnitList(ctx, bind, { discOnly = false } = {}) {
  const rows = ctx.C.rows;
  const map = {};
  rows.forEach((r) => {
    if (!r.known) return;
    const names = unitListNames(r.s, discOnly);
    names.forEach((g) => {
      if (!map[g]) map[g] = { p: 0, k: 0, items: [] };
      map[g].p += r.present;
      map[g].k += r.known;
      map[g].items.push(r);
    });
  });
  const all = Object.keys(map).map((name) => {
    const rec = map[name];
    const pct = rec.k ? Math.round(rec.p * 100 / rec.k) : 0;
    return { name, pct, items: rec.items };
  });
  const minN = !discOnly && rows.length > 10 ? 2 : 1;
  const filtered = all.filter((x) => x.items.length >= minN);
  const chosen = (filtered.length ? filtered : all)
    .sort((a, b) => (b.items.length - a.items.length) || (b.pct - a.pct) || a.name.localeCompare(b.name))
    .slice(0, 12);

  return chosen.map((g) => ({
    name: g.name,
    pct: g.pct + '%',
    isFull: g.pct === 100,
    cls: g.pct === 100 ? 'full' : '',
    aria: g.name + ': ' + g.pct + '% across ' + plural(g.items.length, 'night', 'nights'),
    tiles: g.items.map((r) => {
      const p = r.known ? Math.round(r.present * 100 / r.known) : 0;
      const cls = (r.known > 0 && r.present === r.known) ? 'full' : (p >= 75 ? 'high' : (p >= 50 ? 'mid' : 'low'));
      return {
        sid: r.s.id,
        cls,
        tip: fmtDate(r.s.date).when + ' · ' + g.name + ' · ' + r.present + '/' + r.known,
        go: bind('openGathering', { id: r.s.id })
      };
    })
  }));
}

function buildLocationVisits(ctx) {
  const rows = ctx.C.rows;
  const courseKeys = new Set();
  rows.forEach((r) => {
    sessionActivities(r.s).forEach((a) => {
      if (isDiscGolf(a.activity)) {
        const c = String(a.game || a.location || '').trim().toLowerCase();
        if (c) courseKeys.add(c);
      }
    });
  });
  const map = {};
  rows.forEach((r) => {
    if (!r.known) return;
    const acts = sessionActivities(r.s);
    const locs = [...new Set(
      acts
        .filter((a) => !isDiscGolf(a.activity))
        .map((a) => String(a.location || '').trim())
        .filter((l) => l && !courseKeys.has(l.toLowerCase()))
    )];
    locs.forEach((l) => {
      if (!map[l]) map[l] = { p: 0, k: 0, n: 0 };
      map[l].p += r.present;
      map[l].k += r.known;
      map[l].n++;
    });
  });
  const all = Object.keys(map).map((name) => {
    const rec = map[name];
    const pct = rec.k ? Math.round(rec.p * 100 / rec.k) : 0;
    return { name, n: rec.n, pct };
  });
  const minN = rows.length > 10 ? 2 : 1;
  const filtered = all.filter((x) => x.n >= minN);
  const chosen = (filtered.length ? filtered : all)
    .sort((a, b) => (b.n - a.n) || (b.pct - a.pct) || a.name.localeCompare(b.name))
    .slice(0, 12);
  const maxN = Math.max(1, ...chosen.map((x) => x.n));

  return chosen.map((x) => ({
    name: x.name,
    nText: String(x.n),
    pct: x.pct + '%',
    w: Math.max(6, Math.round((x.n / maxN) * 100)) + '%',
    cls: x.pct >= 90 ? 'full' : (x.pct >= 75 ? 'high' : 'low'),
    aria: x.name + ': ' + plural(x.n, 'visit', 'visits') + ', ' + x.pct + '% average turnout'
  }));
}

function buildCoAttendance(ctx) {
  const rows = ctx.C.rows;
  const mem = ctx.mem;
  if (rows.length < 2 || mem.length < 2) {
    return { hasCo: false, cols: [], rows: [], colStyle: '' };
  }
  const shorts = memberShortLabels(mem);
  const cols = mem.map((m, i) => ({ id: m.id, name: m.name, short: shorts[i] }));
  const gridRows = mem.map((rm, ri) => ({
    id: rm.id,
    name: rm.name,
    short: shorts[ri],
    cells: mem.map((cm) => {
      if (rm.id === cm.id) {
        return { id: cm.id, cls: 'self', val: '·', tip: rm.name };
      }
      let both = 0;
      let tot = 0;
      rows.forEach((r) => {
        const a = r.s.att && r.s.att[rm.id];
        const b = r.s.att && r.s.att[cm.id];
        if (a === null || a === undefined || b === null || b === undefined) return;
        tot++;
        if (a && b) both++;
      });
      if (!tot) return { id: cm.id, cls: 'empty', val: '', tip: rm.name + ' + ' + cm.name + ': no shared nights' };
      const pct = Math.round(both * 100 / tot);
      const cls = pct >= 80 ? 'full' : (pct >= 65 ? 'high' : (pct >= 55 ? 'mid' : 'low'));
      return {
        id: cm.id,
        cls,
        val: String(pct),
        tip: rm.name + ' + ' + cm.name + ': ' + both + ' of ' + tot + ' nights together (' + pct + '%)'
      };
    })
  }));
  return {
    hasCo: true,
    cols,
    rows: gridRows,
    colStyle: 'repeat(' + cols.length + ', minmax(0, 1fr))'
  };
}

function buildSizeHistogram(ctx, bind) {
  const rows = ctx.C.rows;
  if (rows.length < 2) return { hasSizeHist: false, buckets: [] };
  const maxCrew = Math.max(ctx.mem.length, ...rows.map((r) => r.known || 0));
  const bySize = Array.from({ length: maxCrew + 1 }, () => []);
  rows.forEach((r) => {
    if (!r.known) return;
    const n = Math.max(0, Math.min(maxCrew, r.present));
    bySize[n].push(r);
  });
  const start = bySize[0].length > 0 ? 0 : 1;
  const buckets = [];
  for (let size = start; size <= maxCrew; size++) {
    const list = bySize[size];
    const isFull = size === maxCrew;
    const isZero = size === 0;
    const cls = isFull ? 'full' : (size === maxCrew - 1 ? 'high' : (isZero ? 'zero' : 'mid'));
    buckets.push({
      size: String(size),
      count: list.length ? String(list.length) : '',
      cls,
      aria: size + ' of ' + maxCrew + ' present: ' + plural(list.length, 'night', 'nights'),
      dots: list.map((r) => {
        const title = formatSessionTitle(r.s);
        return {
          sid: r.s.id,
          cls,
          tip: fmtDate(r.s.date).when + ' · ' + title + ' · ' + r.present + '/' + r.known,
          go: bind('openGathering', { id: r.s.id })
        };
      })
    });
  }
  return { hasSizeHist: true, buckets };
}

function buildStudioAway(ctx) {
  const rows = ctx.C.rows;
  const mem = ctx.mem;
  if (rows.length < 2 || !mem.length) {
    return { hasStudioAway: false, studioN: 0, awayN: 0, ticks: [], rows: [] };
  }
  let studioN = 0;
  let awayN = 0;
  const byMem = Object.fromEntries(mem.map((m) => [m.id, { sp: 0, st: 0, ap: 0, at: 0 }]));
  rows.forEach((r) => {
    if (!r.known) return;
    const acts = sessionActivities(r.s);
    const hasStudio = acts.some((a) => a.location && a.location.toLowerCase() === 'studio');
    const hasAway = acts.some((a) => a.location && a.location.toLowerCase() !== 'studio');
    if (hasStudio) studioN++;
    if (hasAway) awayN++;
    if (!hasStudio && !hasAway) return;
    mem.forEach((m) => {
      const v = r.s.att && r.s.att[m.id];
      if (v === null || v === undefined) return;
      if (hasStudio) { byMem[m.id].st++; if (v) byMem[m.id].sp++; }
      if (hasAway) { byMem[m.id].at++; if (v) byMem[m.id].ap++; }
    });
  });
  if (!studioN || !awayN) {
    return { hasStudioAway: false, studioN, awayN, ticks: [], rows: [] };
  }
  const raw = mem.map((m) => {
    const rec = byMem[m.id];
    if (!rec.st || !rec.at) return null;
    const sp = Math.round(rec.sp * 100 / rec.st);
    const ap = Math.round(rec.ap * 100 / rec.at);
    return { id: m.id, name: m.name, sp, ap, rec };
  }).filter(Boolean);
  if (!raw.length) {
    return { hasStudioAway: false, studioN, awayN, ticks: [], rows: [] };
  }
  const minPct = Math.min(...raw.flatMap((r) => [r.sp, r.ap]));
  const axisMin = minPct >= 55 ? 50 : (minPct >= 30 ? 25 : 0);
  const span = 100 - axisMin;
  const posOf = (v) => Math.max(0, Math.min(100, ((v - axisMin) / span) * 100));

  const outRows = raw
    .sort((a, b) => (b.sp - a.sp) || (b.ap - a.ap) || a.name.localeCompare(b.name))
    .map((r) => {
      const aPos = posOf(r.ap);
      const sPos = posOf(r.sp);
      const lo = Math.min(aPos, sPos);
      const w = Math.abs(sPos - aPos);
      const dir = r.sp > r.ap ? 'studio' : (r.ap > r.sp ? 'away' : 'tie');
      return {
        id: r.id,
        name: r.name,
        dir,
        awayLeft: aPos.toFixed(1) + '%',
        studioLeft: sPos.toFixed(1) + '%',
        barLeft: lo.toFixed(1) + '%',
        barWidth: w.toFixed(1) + '%',
        awayText: r.ap + '%',
        studioText: r.sp + '%',
        tip: r.name + ': ' + r.ap + '% away (' + r.rec.ap + '/' + r.rec.at + ') vs ' + r.sp + '% at Studio (' + r.rec.sp + '/' + r.rec.st + ')'
      };
    });

  const mid = Math.round((axisMin + 100) / 2);
  const ticks = [
    { label: axisMin + '%', left: '0%' },
    { label: mid + '%', left: '50%' },
    { label: '100%', left: '100%' }
  ];

  return { hasStudioAway: true, studioN, awayN, ticks, rows: outRows };
}

function buildSunMon(ctx) {
  const rows = ctx.C.rows;
  const sun = { p: 0, k: 0, n: 0, full: 0 };
  const mon = { p: 0, k: 0, n: 0, full: 0 };
  rows.forEach((r) => {
    if (!r.known) return;
    const wd = weekdayOf(r.s.date);
    const bucket = wd === 'Sunday' ? sun : (wd === 'Monday' ? mon : null);
    if (!bucket) return;
    bucket.p += r.present;
    bucket.k += r.known;
    bucket.n++;
    if (r.present === r.known) bucket.full++;
  });
  if (!sun.n && !mon.n) {
    return { hasSunMon: false, hasSplit: false, sun: null, mon: null, members: [] };
  }
  const sunPct = sun.k ? Math.round(sun.p * 100 / sun.k) : null;
  const monPct = mon.k ? Math.round(mon.p * 100 / mon.k) : null;
  const hasSplit = sun.n > 0 && mon.n > 0;

  let members = [];
  if (hasSplit) {
    const raw = ctx.mem.map((m) => {
      const ms = m.byWeekday.Sunday || { p: 0, t: 0 };
      const mm = m.byWeekday.Monday || { p: 0, t: 0 };
      if (!ms.t || !mm.t) return null;
      const sp = Math.round(ms.p * 100 / ms.t);
      const mp = Math.round(mm.p * 100 / mm.t);
      return { id: m.id, name: m.name, sp, mp, diff: mp - sp, ms, mm };
    }).filter(Boolean);

    const maxAbs = Math.max(16, ...raw.map((r) => Math.abs(r.diff)));
    members = raw
      .sort((a, b) => a.diff - b.diff || a.name.localeCompare(b.name))
      .map((r) => {
        const abs = Math.abs(r.diff);
        const pctW = abs ? Math.max(8, Math.round((abs / maxAbs) * 100)) + '%' : '0%';
        const side = r.diff < 0 ? 'sun' : (r.diff > 0 ? 'mon' : 'tie');
        const deltaText = side === 'tie' ? '–' : '+' + abs + '%';
        const pref = side === 'sun' ? ('+' + abs + '% Sunday') : (side === 'mon' ? ('+' + abs + '% Monday') : 'even');
        return {
          id: r.id,
          name: r.name,
          side,
          isTie: side === 'tie',
          leftW: side === 'sun' ? pctW : '0%',
          rightW: side === 'mon' ? pctW : '0%',
          deltaText,
          tip: r.name + ': ' + r.sp + '% Sun (' + r.ms.p + '/' + r.ms.t + ') vs ' + r.mp + '% Mon (' + r.mm.p + '/' + r.mm.t + ') · ' + pref
        };
      });
  }

  return {
    hasSunMon: true,
    hasSplit: hasSplit && members.length > 0,
    sun: {
      pctText: sunPct == null ? '–' : sunPct + '%',
      sub: plural(sun.n, 'night', 'nights'),
      aria: 'Sunday: ' + (sunPct == null ? 'no gatherings' : sunPct + '% turnout across ' + plural(sun.n, 'night', 'nights'))
    },
    mon: {
      pctText: monPct == null ? '–' : monPct + '%',
      sub: plural(mon.n, 'night', 'nights'),
      aria: 'Monday: ' + (monPct == null ? 'no gatherings' : monPct + '% turnout across ' + plural(mon.n, 'night', 'nights'))
    },
    members
  };
}

function emptyPlannerView() {
  return {
    days: [], activity: '', activityOptions: [], location: '', locationOptions: [],
    isDiscGolf: false, showLocation: true,
    busy: false, btnLabel: 'Forecast', btnDisabled: false, run: null,
    hasError: false, errorText: '', showSetupNote: false,
    hasResult: false, noResult: true,
    setupSummary: '', quotaText: '', hasQuota: false, sampleSub: '', expectedText: '', fullHouseText: '', fullHouseCls: '',
    riskLabel: '', riskCls: '', verdict: '', hasVerdict: false,
    members: [], hasTweaks: false, tweaks: []
  };
}

function buildPlannerView(ctx, bind) {
  const S = ctx.S;
  const p = S.planner || { day: 'Sunday', activity: '', location: '', busy: false, error: '', result: null };
  const day = p.day === 'Monday' ? 'Monday' : 'Sunday';
  const activity = p.activity || '';
  const disc = isDiscGolf(activity);
  const location = disc ? '' : (p.location || '');

  const locNames = liveLocationsFor(S.seasons);
  if (location && !locNames.some((n) => n.toLowerCase() === location.toLowerCase())) {
    locNames.push(location);
  }

  const res = p.result;
  const summary = res && res.summary ? res.summary : null;
  const proposal = res && res.proposal ? res.proposal : null;
  const setupSummary = proposal
    ? [proposal.day, proposal.activity || 'Any activity', isDiscGolf(proposal.activity) ? 'Disc Golf course' : (proposal.location || 'Any location')].join(' · ')
    : '';
  const quotaParts = [];
  if (res && res.cached) quotaParts.push('Cached');
  if (res && res.quota && Number.isFinite(Number(res.quota.remaining)) && Number.isFinite(Number(res.quota.limit))) {
    quotaParts.push(res.quota.remaining + '/' + res.quota.limit + ' left');
  }
  const quotaText = quotaParts.join(' · ');
  const fullPct = summary ? Number(summary.fullHousePct) || 0 : 0;
  const riskLevel = summary ? String(summary.riskLevel || 'moderate') : 'moderate';
  const riskLabel = riskLevel === 'low' ? 'Low' : (riskLevel === 'high' ? 'High' : 'Moderate');

  const members = res && Array.isArray(res.members)
    ? res.members.map((m) => {
        const pctVal = Math.max(0, Math.min(100, Math.round(Number(m.pct) || 0)));
        const strikes = Number(m.strikes) || 0;
        const tierCls = m.tier === 'strong' ? 'strong' : (m.tier === 'risk' ? 'risk' : 'watch');
        return {
          id: m.id,
          name: m.name,
          initial: String(m.name || '?')[0],
          pctText: pctVal + '%',
          barW: pctVal + '%',
          tierCls,
          hasStrikeWarn: strikes >= 3,
          strikeText: strikes + '/' + STRIKE_LIMIT,
          strikeCls: strikes >= STRIKE_LIMIT - 1 ? 'hot' : 'warm',
          factor: m.factor || '',
          hasFactor: !!m.factor,
          open: bind('openMember', { id: m.id }),
          aria: m.name + ': ' + pctVal + '% predicted attendance' + (strikes ? ', ' + strikes + ' of ' + STRIKE_LIMIT + ' strikes' : '') + (m.factor ? '. ' + m.factor : '')
        };
      })
    : [];

  const tweaks = res && Array.isArray(res.tweaks)
    ? res.tweaks.map((t) => {
        const nextDay = t.day || day;
        const nextAct = t.activity != null ? t.activity : activity;
        const nextLoc = isDiscGolf(nextAct) ? '' : (t.location != null ? t.location : location);
        const changesSetup = !!(t.day || t.activity || t.location) && (
          nextDay !== day ||
          nextAct.toLowerCase() !== activity.toLowerCase() ||
          nextLoc.toLowerCase() !== location.toLowerCase()
        );
        return {
          title: t.title || '',
          detail: t.detail || '',
          impact: t.impact || '',
          hasImpact: !!t.impact,
          canApply: changesSetup,
          applyLabel: 'Try',
          apply: bind('tryPlannerTweak', { day: t.day || null, activity: t.activity != null ? t.activity : null, location: t.location != null ? t.location : null })
        };
      })
    : [];

  return {
    days: [
      { key: 'Sunday', label: 'Sun', cls: day === 'Sunday' ? 'on' : '', on: day === 'Sunday', pick: bind('setPlannerField', { field: 'day', value: 'Sunday' }) },
      { key: 'Monday', label: 'Mon', cls: day === 'Monday' ? 'on' : '', on: day === 'Monday', pick: bind('setPlannerField', { field: 'day', value: 'Monday' }) }
    ],
    activity,
    activityOptions: DEFAULT_ACTIVITIES.map((name) => ({ name })),
    location,
    locationOptions: locNames.map((name) => ({ name })),
    isDiscGolf: disc,
    showLocation: !disc,
    busy: !!p.busy,
    btnLabel: p.busy ? 'Forecasting…' : 'Forecast',
    btnDisabled: !!p.busy,
    run: bind('runForecast'),
    hasError: !!p.error,
    errorText: p.error || '',
    showSetupNote: S.aiEnabled === false && !res && !p.error,
    hasResult: !!res,
    noResult: !res && !p.busy,
    setupSummary,
    quotaText,
    hasQuota: !!quotaText,
    sampleSub: summary && summary.sampleSize ? 'Across ' + plural(summary.sampleSize, 'gathering', 'gatherings') : '',
    expectedText: summary ? Number(summary.expectedHeadcount).toFixed(1) + ' / ' + MEMBERS.length : '',
    fullHouseText: summary ? fullPct + '%' : '',
    fullHouseCls: fullPct >= 65 ? 'full' : (fullPct < 35 ? 'risk' : 'mid'),
    riskLabel,
    riskCls: riskLevel,
    verdict: summary && summary.verdict ? summary.verdict : '',
    hasVerdict: !!(summary && summary.verdict),
    members,
    hasTweaks: tweaks.length > 0,
    tweaks
  };
}

function buildGroupTrends(ctx, bind) {
  const rows = ctx.C.rows;
  let totalPresent = 0;
  let totalKnown = 0;
  let fullHouses = 0;
  let curFullStreak = 0;
  let bestFullStreak = 0;
  const byCategory = {};
  const byGame = {};
  const byLocation = {};
  const byWeekday = {};
  const byCalMonth = Array.from({ length: 12 }, () => ({ p: 0, k: 0, n: 0, years: new Set() }));

  const bump = (map, key, p, k) => {
    if (!key || !k) return;
    if (!map[key]) map[key] = { p: 0, k: 0, n: 0 };
    map[key].p += p;
    map[key].k += k;
    map[key].n++;
  };

  rows.forEach((r) => {
    if (!r.known) return;
    totalPresent += r.present;
    totalKnown += r.known;
    if (r.present === r.known) {
      fullHouses++;
      curFullStreak++;
      if (curFullStreak > bestFullStreak) bestFullStreak = curFullStreak;
    } else {
      curFullStreak = 0;
    }
    const acts = sessionActivities(r.s);
    [...new Set(acts.map((a) => a.activity).filter((c) => c && !isUnrecorded(c)))].forEach((c) => bump(byCategory, c, r.present, r.known));
    [...new Set(acts.map((a) => a.game).filter(Boolean))].forEach((g) => bump(byGame, g, r.present, r.known));
    [...new Set(acts.map((a) => a.location).filter(Boolean))].forEach((l) => bump(byLocation, l, r.present, r.known));
    bump(byWeekday, weekdayOf(r.s.date), r.present, r.known);
    const moIdx = Number(r.s.date.slice(5, 7)) - 1;
    if (moIdx >= 0 && moIdx < 12) {
      byCalMonth[moIdx].p += r.present;
      byCalMonth[moIdx].k += r.known;
      byCalMonth[moIdx].n++;
      byCalMonth[moIdx].years.add(r.s.date.slice(0, 4));
    }
  });

  const avgPct = totalKnown ? Math.round(totalPresent * 100 / totalKnown) : 0;
  const fullPct = rows.length ? Math.round(fullHouses * 100 / rows.length) : 0;

  const formatGroupBars = (map, { minN = 1, maxItems = 12, sortByWeekday = false } = {}) => {
    const list = Object.keys(map).map((k) => ({
      name: k,
      n: map[k].n,
      v: map[k].k ? Math.round(map[k].p * 100 / map[k].k) : 0
    }));
    const filtered = list.filter((x) => x.n >= minN);
    const chosen = filtered.length ? filtered : list;
    if (sortByWeekday) {
      chosen.sort((a, b) => WEEKDAY_ORDER.indexOf(a.name) - WEEKDAY_ORDER.indexOf(b.name));
    } else {
      chosen.sort((a, b) => b.v - a.v || b.n - a.n || a.name.localeCompare(b.name));
    }
    return chosen.slice(0, maxItems).map((a) => ({
      name: a.name,
      pct: a.v + '%',
      w: a.v + '%',
      sub: plural(a.n, 'night', 'nights'),
      aria: a.name + ': ' + a.v + '% average turnout across ' + plural(a.n, 'gathering', 'gatherings')
    }));
  };

  let activeMonthCount = 0;
  const months = byCalMonth.map((rec, idx) => {
    const short = MONTH_SHORT[idx];
    const full = MONTH_FULL[idx];
    if (!rec.n || !rec.k) {
      return {
        short, letter: short[0], hasData: false, pct: '', h: '0%', cls: 'empty',
        sub: '', aria: full + ': no gatherings'
      };
    }
    activeMonthCount++;
    const v = Math.round(rec.p * 100 / rec.k);
    const yrNote = rec.years.size > 1 ? ' across ' + rec.years.size + ' years' : '';
    return {
      short,
      letter: short[0],
      hasData: true,
      pct: v + '%',
      h: v + '%',
      cls: v === 100 ? 'full' : (v >= 75 ? 'high' : 'low'),
      sub: plural(rec.n, 'night', 'nights'),
      aria: full + ': ' + v + '% average turnout · ' + plural(rec.n, 'night', 'nights') + yrNote
    };
  });

  const categories = formatGroupBars(byCategory);
  const games = formatGroupBars(byGame, { minN: rows.length > 10 ? 2 : 1, maxItems: 12 });
  const locations = formatGroupBars(byLocation, { maxItems: 12 });
  const weekdays = formatGroupBars(byWeekday, { sortByWeekday: true });
  const catMatrix = buildCatMatrix(ctx);
  const gameUnits = buildGroupUnitList(ctx, bind, { discOnly: false });
  const discUnits = buildGroupUnitList(ctx, bind, { discOnly: true });
  const locVisits = buildLocationVisits(ctx);
  const coAttend = buildCoAttendance(ctx);
  const sizeHist = buildSizeHistogram(ctx, bind);
  const studioAway = buildStudioAway(ctx);
  const sunMon = buildSunMon(ctx);
  const contrib = buildContribMatrix(rows, ctx.S.today, bind);
  const race = buildSeasonRace(ctx, bind);

  return {
    kpis: [
      { label: 'Gatherings', val: String(rows.length), sub: ctx.season.name },
      { label: 'Avg Turnout', val: rows.length ? avgPct + '%' : '–', sub: totalKnown ? totalPresent + '/' + totalKnown + ' seats' : '' },
      { label: 'Full Houses', val: String(fullHouses), sub: rows.length ? fullPct + '% of nights' : '' },
      { label: 'Full Streak', val: String(bestFullStreak), sub: bestFullStreak === 1 ? 'night best' : 'nights best' }
    ],
    contrib,
    race,
    catMatrix,
    gameUnits, hasGameUnits: gameUnits.length > 0,
    discUnits, hasDiscUnits: discUnits.length > 0,
    locVisits, hasLocVisits: locVisits.length > 0,
    studioAway,
    coAttend,
    sizeHist,
    sunMon,
    avgPct,
    avgLineBottom: avgPct + '%',
    avgLineLabel: avgPct + '% avg',
    weekdays, hasWeekdays: weekdays.length > 0,
    categories, hasCategories: categories.length > 0,
    games, hasGames: games.length > 0,
    locations, hasLocations: locations.length > 0,
    months, hasMonths: activeMonthCount > 1
  };
}

/* Plain-JSON summary of what the screen means. Used by window.tribunal for agents. */
function snapshotOf(ctx) {
  return {
    view: ctx.view, role: 'public', canEdit: ctx.canEdit,
    season: { id: ctx.season.id, name: ctx.season.name, closed: !!ctx.season.closed, gatherings: ctx.C.count },
    totals: { ...ctx.totals },
    members: ctx.mem.map((m) => ({
      id: m.id, name: m.name, strikes: m.strikes, strikeLimit: STRIKE_LIMIT, attended: m.attended, missed: m.missed,
      pct: m.pct, owed: m.owed, settled: m.fulfilled, credit: m.credit, streak: m.streak, best: m.best
    }))
  };
}

const SELECTORS = {
  shell(ctx, bind) {
    const S = ctx.S;
    const keys = [
      { key: 'board', label: 'Board', icon: 'i-board' },
      { key: 'member', label: 'Members', icon: 'i-members' },
      ...(ctx.canEdit ? [{ key: 'record', label: 'Record', icon: 'i-plus', cta: true }] : []),
      { key: 'ledger', label: 'Ledger', icon: 'i-ledger', badge: ctx.liveOwed },
      { key: 'history', label: 'History', icon: 'i-history' }
    ];
    const tabs = keys.map((t) => ({
      key: t.key, label: t.label, icon: t.icon,
      aria: t.badge ? t.label + ', ' + plural(t.badge, 'beer', 'beers') + ' owed' : t.label,
      cls: (ctx.view === t.key ? 'on ' : '') + (t.cta ? 'cta' : ''), current: ctx.view === t.key ? 'page' : 'false',
      hasBadge: !!t.badge, badge: t.badge || 0, go: bind('nav', { view: t.key })
    }));
    const liveSeasons = [...S.seasons].filter((s) => !s.imported).reverse();
    const archivedSeasons = [...S.seasons].filter((s) => s.imported).sort((a, b) => b.name.localeCompare(a.name));
    const totalAllCount = S.seasons.reduce((sum, s) => sum + (s.sessions ? s.sessions.length : 0), 0);
    const seasonList = [...liveSeasons, ...archivedSeasons].map((s) => ({
      key: s.id, name: s.name, count: s.sessions.length,
      aria: s.name + ', ' + plural(s.sessions.length, 'gathering', 'gatherings') + (s.closed ? ', archived' : ''),
      cls: ctx.season.id === s.id ? 'on' : '',
      pick: bind('pickSeason', { id: s.closed ? s.id : null })
    }));
    if (archivedSeasons.length > 0) {
      seasonList.push({
        key: 'all', name: 'All Time', count: totalAllCount,
        aria: 'All Time, ' + plural(totalAllCount, 'gathering', 'gatherings'),
        cls: ctx.season.id === 'all' ? 'on' : '',
        pick: bind('pickSeason', { id: 'all' })
      });
    }
    const showAuthGate = !!S.authRequired && !S.authenticated;
    return {
      showAuthGate,
      showAppShell: !showAuthGate,
      authNotice: S.authNotice || '',
      hasAuthNotice: !!S.authNotice,
      showSignOutOpt: !!S.authRequired && !!S.authenticated,
      signOut: bind('signOut'),
      viewKey: ctx.view, roleKey: 'public', seasonKey: ctx.season.id,
      seasonName: ctx.season.name, viewingClosed: !!ctx.season.closed, seasonCount: ctx.C.count,
      seasonIcon: ctx.season.closed ? 'i-lock' : 'i-cal',
      seasonAria: ctx.season.name + ', ' + plural(ctx.C.count, 'gathering', 'gatherings') + (ctx.season.closed ? ', archived' : '') + ', switch year',
      menuOpen: S.menu !== null, seasonMenuOpen: S.menu === 'season', optionsMenuOpen: S.menu === 'options',
      closeMenu: bind('closeMenu'),
      toggleSeasonMenu: bind('toggleMenu', { menu: 'season' }),
      toggleOptionsMenu: bind('toggleMenu', { menu: 'options' }),
      seasonList: seasonList, canStartSeason: true,
      confirmNew: S.confirmNew, confirmNewOff: !S.confirmNew,
      askNew: bind('askNewSeason'), cancelNew: bind('cancelNewSeason'), startSeason: bind('startSeason'),
      showUnlockOpt: !!S.pinRequired && !S.unlocked,
      showLockOpt: !!S.pinRequired && !!S.unlocked,
      openPinPrompt: bind('openPinModal'),
      lockEditing: bind('lockEditing'),
      pinModalOpen: !!(S.pinModal && S.pinModal.open),
      pinValue: (S.pinModal && S.pinModal.value) || '',
      pinError: (S.pinModal && S.pinModal.error) || '',
      hasPinError: !!(S.pinModal && S.pinModal.error),
      pinBusy: !!(S.pinModal && S.pinModal.busy),
      pinSubmitLabel: (S.pinModal && S.pinModal.busy) ? 'Checking…' : 'Unlock',
      closePinModal: bind('closePinModal'),
      submitPin: bind('submitPin'),
      tabs: tabs,
      isBoard: ctx.view === 'board', isRecord: ctx.view === 'record', isLedger: ctx.view === 'ledger',
      isHistory: ctx.view === 'history', isMember: ctx.view === 'member',
      canEdit: ctx.canEdit, goRecord: bind('nav', { view: 'record' }),
      goLiveSeason: bind('pickSeason', { id: null }),
      hasToast: !!S.toast, toastText: S.toast ? S.toast.text : '', toastPint: !!(S.toast && S.toast.pint)
    };
  },

  board(ctx, bind) {
    const C = ctx.C;
    const S = ctx.S;
    const boardMode = S.boardMode === 'trends' || S.boardMode === 'planner' ? S.boardMode : 'overview';
    const ranked = [...ctx.mem].sort((a, b) => ((b.pct == null ? -1 : b.pct) - (a.pct == null ? -1 : a.pct)) || (a.strikes - b.strikes) || a.name.localeCompare(b.name));
    let rank = 0; let last = -2;
    const seats = ranked.map((m, i) => {
      const p = m.pct == null ? -1 : m.pct;
      if (p !== last) { rank = i + 1; last = p; }
      const owedText = m.owed ? ', ' + plural(m.owed, 'beer', 'beers') + ' owed' : '';
      const paidText = m.fulfilled ? ', ' + m.fulfilled + ' settled' : '';
      const strikes = ctx.isHistorical ? 0 : m.strikes;
      return {
        id: m.id, name: m.name, pctText: m.pctText, strikes: strikes, owed: m.owed, pints: m.pints, strikeLabel: m.strikeLabel,
        rank: C.count ? rank : '', cls: !ctx.isHistorical && m.strikes === STRIKE_LIMIT - 1 ? 'hot' : '',
        shift: liquidShift(strikes), liqCls: liquidClass(strikes),
        aria: m.name + ', ' + m.pctText + ' attendance' + (C.count ? ', rank ' + rank : '') + ', ' + m.strikeLabel + owedText + paidText,
        open: bind('openMember', { id: m.id })
      };
    });
    const visible = C.rows;
    const spanYears = new Set(visible.map((r) => r.s.date.slice(0, 4))).size > 1;
    let prevMonth = '';
    let prevYear = '';
    const cols = visible.map((r) => {
      const d = fmtDate(r.s.date);
      const yr = r.s.date.slice(0, 4);
      const yrChanged = spanYears && yr !== prevYear;
      const mo = yrChanged ? d.mo + " '" + yr.slice(2) : (d.mo !== prevMonth ? d.mo : '');
      prevMonth = d.mo;
      prevYear = yr;
      const title = formatSessionTitle(r.s);
      return { id: r.s.id, d: d.d, mo: mo, n: r.present, fullCls: r.known > 0 && r.present === r.known ? 'full' : '', tip: d.when + ' · ' + title + ' · ' + r.present + ' of ' + r.known + ' present', go: bind('openGathering', { id: r.s.id }) };
    });
    const rows = ctx.mem.map((m) => ({
      id: m.id, name: m.name, initial: m.initial, open: bind('openMember', { id: m.id }),
      cells: m.cells.map((c) => ({
        sid: c.sid, cls: cellCls(c), isGone: !c.here && !c.beer && !c.unknown, isBeer: c.beer, isUnknown: !!c.unknown,
        tip: m.name + ' · ' + fmtDate(c.date).when + ' · ' + c.activity + ' · ' + outcomeText(c),
        go: bind('openGathering', { id: c.sid })
      }))
    }));
    const trends = boardMode === 'trends'
      ? buildGroupTrends(ctx, bind)
      : { kpis: [], contrib: { hasContrib: false, monthTicks: [], years: [] }, race: { hasRace: false, avgPoints: '', series: [], ends: [], ticks: [], datesAttr: '', startLabel: '', endLabel: '', hasFocus: false }, catMatrix: { hasCatMatrix: false, cols: [], rows: [], colStyle: '' }, gameUnits: [], hasGameUnits: false, discUnits: [], hasDiscUnits: false, locVisits: [], hasLocVisits: false, studioAway: { hasStudioAway: false, studioN: 0, awayN: 0, ticks: [], rows: [] }, coAttend: { hasCo: false, cols: [], rows: [], colStyle: '' }, sizeHist: { hasSizeHist: false, buckets: [] }, sunMon: { hasSunMon: false, hasSplit: false, sun: null, mon: null, members: [] }, avgPct: 0, avgLineBottom: '0%', avgLineLabel: '', weekdays: [], categories: [], games: [], locations: [], months: [] };
    const planner = boardMode === 'planner' ? buildPlannerView(ctx, bind) : emptyPlannerView();
    return {
      boardModes: [
        { key: 'overview', label: 'Overview', cls: boardMode === 'overview' ? 'on' : '', on: boardMode === 'overview', pick: bind('setBoardMode', { mode: 'overview' }) },
        { key: 'trends', label: 'Trends', cls: boardMode === 'trends' ? 'on' : '', on: boardMode === 'trends', pick: bind('setBoardMode', { mode: 'trends' }) },
        { key: 'planner', label: 'Planner', cls: boardMode === 'planner' ? 'on' : '', on: boardMode === 'planner', pick: bind('setBoardMode', { mode: 'planner' }) }
      ],
      showBoardOverview: boardMode === 'overview',
      showBoardTrends: boardMode === 'trends',
      showBoardPlanner: boardMode === 'planner',
      isAllTime: !!ctx.season.isAllTime,
      showAlumniToggle: !!ctx.season.isAllTime && boardMode !== 'planner',
      showAlumni: !!S.showAlumni,
      alumniCls: S.showAlumni ? 'on' : '',
      toggleAlumni: bind('toggleAlumni'),
      trends: trends,
      planner: planner,
      seats: seats, matrix: { cols: cols, rows: rows },
      recent: [...C.rows].reverse().slice(0, 5).map((r) => sessionRow(ctx, bind, r)),
      hasSessions: C.count > 0, noSessions: C.count === 0,
      hasShareGathering: !ctx.isHistorical && ctx.share.hasGathering,
      shareDate: ctx.share.date,
      shareDisabled: ctx.share.disabled,
      shareBlocked: ctx.share.blocked,
      shareBlockedText: ctx.share.blockedText,
      shareButtonLabel: ctx.share.buttonLabel,
      shareFallbackVisible: ctx.share.fallbackVisible,
      shareFallbackText: ctx.share.text,
      shareFallbackError: ctx.share.error,
      shareAria: ctx.share.aria,
      copyWeeklyRecap: bind('copyWeeklyRecap'),
      selectShareFallback: bind('selectShareFallback')
    };
  },

  record(ctx, bind, bindChange) {
    const onChange = bindChange || (() => () => {});
    const S = ctx.S;
    const f = S.form;
    const base = strikesBefore(ctx.season, f.date, f.editId);
    const roll = DISPLAY_MEMBERS.map((m) => {
      const v = f.att[m.id];
      const from = base[m.id];
      const absent = v === false;
      const hit = absent && from === STRIKE_LIMIT - 1;
      const state = v === undefined ? 'unset' : (v ? 'present' : 'absent');
      return {
        id: m.id, name: m.name, absent: absent, hit: hit, from: from, to: hit ? 0 : from + 1, state: state,
        cls: v === undefined ? '' : (v ? 'p' : (hit ? 'a x' : 'a')),
        isP: v === true, isA: v === false,
        presentCls: v === true ? 'on-p' : '', absentCls: v === false ? 'on-a' : '',
        shift: liquidShift(from), nextShift: liquidShift(absent ? (hit ? STRIKE_LIMIT : from + 1) : from),
        liqCls: hit ? 'hit' : liquidClass(from), glassCls: hit ? 'over' : '',
        glassLabel: m.name + ' at ' + from + ' of ' + STRIKE_LIMIT + ' strikes' + (absent ? (hit ? '; this absence earns a beer' : '; this absence makes ' + (from + 1)) : ''),
        setP: bind('setAttendance', { id: m.id, value: true }), setA: bind('setAttendance', { id: m.id, value: false })
      };
    });
    const names = liveActivitiesFor(S.seasons);
    const dupS = findDuplicate(ctx.season, f);
    const tally = { p: 0, a: 0, u: 0 };
    MEMBERS.forEach((m) => { const v = f.att[m.id]; if (v === true) tally.p++; else if (v === false) tally.a++; else tally.u++; });
    const isEditing = !!f.editId;
    const activityKey = normalizeActivity(f.activity).toLowerCase();
    const primaryIsDiscGolf = activityKey === 'disc golf';
    const showActivityDetail = !!activityKey && activityKey !== 'mixed activities';
    const detailMeta = detailMetaFor(f.activity);
    const locationOptions = liveLocationsFor(S.seasons).map((name) => ({ name }));
    const detailOptions = liveDetailsFor(S.seasons, f.activity).map((name) => ({ name }));

    const extraRows = (f.extraActivities || []).map((entry, index) => {
      const eKey = normalizeActivity(entry.activity).toLowerCase();
      const eDisc = eKey === 'disc golf';
      const eMeta = detailMetaFor(entry.activity);
      const eShowDetail = !!eKey && eKey !== 'mixed activities';
      return {
        index: index,
        num: index + 2,
        activity: entry.activity,
        gameChoice: entry.gameChoice,
        gameOther: entry.gameOther,
        locationChoice: entry.locationChoice,
        locationOther: entry.locationOther,
        showLocation: !eDisc,
        showDetail: eShowDetail,
        detailLabel: eMeta.label,
        detailPlaceholder: eMeta.choose,
        detailOtherPlaceholder: eMeta.enter,
        isLocationOther: !eDisc && entry.locationChoice === 'Other',
        isDetailOther: eShowDetail && entry.gameChoice === 'Other',
        categoryOptions: names.map((name) => ({ name })),
        locationOptions: locationOptions,
        detailOptions: liveDetailsFor(S.seasons, entry.activity).map((name) => ({ name })),
        setActivity: onChange('setExtraField', { index, field: 'activity' }),
        setLocationChoice: onChange('setExtraField', { index, field: 'locationChoice' }),
        setLocationOther: onChange('setExtraField', { index, field: 'locationOther' }),
        setGameChoice: onChange('setExtraField', { index, field: 'gameChoice' }),
        setGameOther: onChange('setExtraField', { index, field: 'gameOther' }),
        remove: bind('removeExtraActivity', { index })
      };
    });

    return {
      form: f, isEditing: isEditing, recTitle: isEditing ? 'Edit gathering' : 'New gathering',
      locationOptions: locationOptions,
      showPrimaryLocation: !primaryIsDiscGolf,
      showActivityDetail: showActivityDetail, detailOptions: detailOptions,
      detailLabel: detailMeta.label, detailPlaceholder: detailMeta.choose, detailOtherPlaceholder: detailMeta.enter,
      isLocationOther: !primaryIsDiscGolf && f.locationChoice === 'Other',
      isDetailOther: showActivityDetail && f.gameChoice === 'Other',
      extraRows: extraRows,
      canAddExtra: extraRows.length < 3,
      addExtraActivity: bind('addExtraActivity'),
      cancelEdit: bind('cancelEdit'),
      actChips: names.map((a) => {
        const on = activityKey === a.toLowerCase();
        return { name: a, on: on, cls: on ? 'on' : '', pick: bind('setField', { field: 'activity', value: a }) };
      }),
      dup: !!dupS, dupText: dupS ? 'Already recorded for ' + fmtDate(dupS.date).when : '',
      openDup: dupS ? bind('startEdit', { id: dupS.id }) : bind('closeMenu'),
      allPresent: bind('setAllAttendance', { value: true }), allAbsent: bind('setAllAttendance', { value: false }),
      roll: roll, tally: tally, tallyLabel: tally.p + ' present, ' + tally.a + ' absent, ' + tally.u + ' not set',
      marks: roll.map((r) => ({
        initial: r.name[0], cls: r.state === 'present' ? 'here' : (r.hit ? 'beer' : (r.absent ? 'gone' : '')),
        tip: r.name + ': ' + (r.state === 'unset' ? 'not set' : (r.hit ? 'absent, beer earned' : r.state))
      })),
      cantSave: !(isFormComplete(f) && !dupS),
      saveLabel: isEditing ? 'Save changes' : 'Save',
      confirmDel: !!S.confirmDel, delCls: S.confirmDel ? 'arm' : '', delLabel: S.confirmDel ? 'Confirm delete' : 'Delete',
      delClick: bind('deleteGathering'), save: bind('saveGathering')
    };
  },

  ledger(ctx, bind) {
    const S = ctx.S;
    const lf = S.ledgerFilter;
    const t = ctx.totals;
    const log = [];
    ctx.mem.forEach((m) => {
      m.earned.forEach((o, i) => {
        const isPaid = i < m.fulfilled;
        const when = fmtDate(o.date).when;
        const paidDate = isPaid ? fmtDate(m.paidDates[i]).when : '';
        log.push({
          id: m.id, initial: m.initial, name: m.name, date: o.date, when: when, activity: o.activity,
          isPaid: isPaid, status: isPaid ? 'Paid' : 'Owed', cls: isPaid ? 'paid' : 'owed',
          aria: m.name + ', beer earned ' + when + ' at ' + o.activity + (isPaid ? ', settled ' + paidDate : ', owed'),
          paidOn: isPaid, paidDate: paidDate,
          canSettle: ctx.canEdit && i === m.fulfilled,
          canUndo: ctx.canEdit && isPaid && i === m.fulfilled - 1 && m.paidCount === m.fulfilled,
          settle: bind('settleBeer', { id: m.id }), undo: bind('undoBeer', { id: m.id })
        });
      });
    });
    log.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
    const shown = log.filter((o) => lf === 'all' || (lf === 'owed' ? !o.isPaid : o.isPaid));
    const rail = [];
    for (let i = 0; i < t.owed; i++) rail.push({ cls: 'owed' });
    for (let i = 0; i < t.fulfilled; i++) rail.push({ cls: 'paid' });
    if (!rail.length) rail.push({ cls: 'none' });
    return {
      isHistoricalLedger: ctx.isHistorical,
      isLiveLedger: !ctx.isHistorical,
      tabRail: rail,
      tabRailLabel: t.earned ? plural(t.earned, 'beer', 'beers') + ' earned: ' + t.owed + ' owed, ' + t.fulfilled + ' settled' : 'No beers earned yet',
      tabCards: ctx.mem.map((m) => ({
        id: m.id, initial: m.initial, name: m.name, pints: m.pints, owed: m.owed, fulfilled: m.fulfilled, credit: m.credit, hasCredit: m.credit > 0,
        owedLabel: m.name + ' owes ' + plural(m.owed, 'beer', 'beers'),
        creditLabel: plural(m.credit, 'beer', 'beers') + ' of credit',
        cls: m.owed ? 'has' : '', owedCls: m.owed ? 'co' : '', noOwed: m.owed < 1, noPaid: m.paidCount < 1,
        settle: bind('settleBeer', { id: m.id }), undo: bind('undoBeer', { id: m.id })
      })),
      ledgerFilters: [['owed', 'Owed'], ['paid', 'Fulfilled'], ['all', 'All']].map((x) => ({ key: x[0], label: x[1], on: lf === x[0], cls: lf === x[0] ? 'on' : '', pick: bind('filterLedger', { key: x[0] }) })),
      log: shown, logAny: shown.length > 0, logEmpty: shown.length === 0
    };
  },

  history(ctx, bind) {
    const hf = ctx.S.histFilter;
    const rows = [...ctx.C.rows].reverse().filter((r) => hf === 'all' || r.s.att[hf] === false);
    const history = [];
    let month = '';
    rows.forEach((r) => {
      const label = fmtDate(r.s.date).month;
      if (label !== month) {
        month = label;
        history.push({ isHead: true, isRow: false, label: label, chips: [], effects: [], id: 0 });
      }
      history.push(sessionRow(ctx, bind, r));
    });
    const histFilters = [{ key: 'all', label: 'All', aria: 'All gatherings', on: hf === 'all', hasAvatar: false, initial: '', cls: hf === 'all' ? 'on' : '', pick: bind('filterHistory', { id: 'all' }) }]
      .concat(ctx.memberList.map((m) => ({ key: m.id, label: m.name, aria: m.name + ', gatherings missed', on: hf === m.id, hasAvatar: true, initial: m.name[0], cls: hf === m.id ? 'on' : '', pick: bind('filterHistory', { id: m.id }) })));
    return {
      histFilters: histFilters, history: history, historyEmpty: rows.length === 0
    };
  },

  member(ctx, bind) {
    const C = ctx.C;
    const S = ctx.S;
    const mm = ctx.mem.find((x) => x.id === S.memberId) || ctx.mem[0];
    const yOf = (v) => 100 - Math.max(2, Math.min(98, v * 100));
    const pts = (arr) => arr.map((v, i) => (C.count > 1 ? (i / (C.count - 1)) * 300 : 150).toFixed(1) + ',' + yOf(v).toFixed(1)).join(' ');
    const acts = buildBreakdownBars(mm.byActivity, { maxItems: 10 });
    const games = buildBreakdownBars(mm.byGame, { minCount: mm.knownCount > 10 ? 2 : 1, maxItems: 10 });
    const locs = buildBreakdownBars(mm.byLocation, { maxItems: 10 });
    const days = buildBreakdownBars(mm.byWeekday, { sortByWeekday: true });
    const catPie = buildMemberCatPie(mm);
    const gameUnits = buildMemberUnitList(C, mm, bind, { discOnly: false });
    const discUnits = buildMemberUnitList(C, mm, bind, { discOnly: true });
    const locBars = buildMemberLocBars(C, mm);
    const sunMon = buildMemberSunMon(mm);

    const calloutSource = Object.keys(mm.byActivity)
      .filter((k) => k.toLowerCase() !== 'skipped')
      .map((k) => ({
        name: k, p: mm.byActivity[k].p, t: mm.byActivity[k].t,
        v: mm.byActivity[k].t ? Math.round(mm.byActivity[k].p * 100 / mm.byActivity[k].t) : 0
      })).filter((x) => x.t >= (mm.knownCount > 8 ? 2 : 1));
    let calloutText = '';
    if (calloutSource.length >= 2) {
      const sorted = [...calloutSource].sort((a, b) => b.v - a.v || b.t - a.t);
      const top = sorted[0];
      const low = sorted[sorted.length - 1];
      if (top.name !== low.name) {
        calloutText = 'Strongest: ' + top.name + ' (' + top.v + '% · ' + top.p + '/' + top.t + ')  ·  Soft spot: ' + low.name + ' (' + low.v + '% · ' + low.p + '/' + low.t + ')';
      }
    }

    const CIRC = 2 * Math.PI * 42;
    const goTo = (sid) => bind('openGathering', { id: sid });

    /* streaks drawn on the strip: runs of consecutive presence */
    const runs = [];
    let run = null;
    mm.cells.forEach((c, i) => {
      if (c.unknown) return;
      if (c.here) { if (!run) { run = { start: i, len: 0 }; runs.push(run); } run.len++; } else run = null;
    });
    const knownCells = mm.cells.filter((c) => !c.unknown);
    const lastHere = knownCells.length > 0 && knownCells[knownCells.length - 1].here;
    const current = lastHere ? runs[runs.length - 1] : null;
    let best = null;
    runs.forEach((r) => { if (!best || r.len >= best.len) best = r; });
    const inRun = (r, i) => !!r && i >= r.start && i < r.start + r.len;
    const endOf = (r, i) => !!r && i === r.start + r.len - 1;

    const knownIndexed = mm.cells
      .map((c, i) => ({ c, i }))
      .filter((x) => !x.c.unknown);
    const tickCount = knownIndexed.length;
    const tickStroke = 11;
    const clockPaths = { miss: [], here: [], streak: [], beer: [] };
    if (tickCount > 0) {
      const R = 48;
      const step = (Math.PI * 2) / tickCount;
      const gapPx = tickCount <= 12 ? 3.5 : (tickCount <= 40 ? 2.1 : 1.3);
      const gap = tickCount === 1 ? 0.002 : Math.min(step * 0.35, gapPx / R);
      const arcSeg = (idx) => {
        const a1 = -Math.PI / 2 + idx * step + gap / 2;
        const a2 = -Math.PI / 2 + (idx + 1) * step - gap / 2;
        const x1 = (60 + Math.cos(a1) * R).toFixed(2);
        const y1 = (60 + Math.sin(a1) * R).toFixed(2);
        const x2 = (60 + Math.cos(a2) * R).toFixed(2);
        const y2 = (60 + Math.sin(a2) * R).toFixed(2);
        const large = (a2 - a1) > Math.PI ? 1 : 0;
        return 'M' + x1 + ' ' + y1 + 'A' + R + ' ' + R + ' 0 ' + large + ' 1 ' + x2 + ' ' + y2;
      };
      knownIndexed.forEach((item, idx) => {
        const d = arcSeg(idx);
        if (inRun(current, item.i)) {
          clockPaths.streak.push(d);
        } else if (item.c.here) {
          clockPaths.here.push(d);
        } else if (item.c.beer) {
          clockPaths.beer.push(d);
        } else {
          clockPaths.miss.push(d);
        }
      });
    }

    const wingmen = ctx.mem
      .filter((other) => other.id !== mm.id)
      .map((other) => {
        let both = 0;
        let tot = 0;
        C.rows.forEach((r) => {
          const a = r.s.att && r.s.att[mm.id];
          const b = r.s.att && r.s.att[other.id];
          if (a === null || a === undefined || b === null || b === undefined) return;
          tot++;
          if (a && b) both++;
        });
        if (!tot) return null;
        const pct = Math.round(both * 100 / tot);
        return {
          id: other.id,
          name: other.name,
          initial: other.initial,
          pct,
          pctText: pct + '%',
          frac: both + '/' + tot,
          cls: pct >= 80 ? 'high' : '',
          tip: mm.name + ' + ' + other.name + ': ' + both + ' of ' + tot + ' nights together (' + pct + '%)',
          open: bind('openMember', { id: other.id })
        };
      })
      .filter(Boolean)
      .sort((a, b) => (b.pct - a.pct) || a.name.localeCompare(b.name));

    const lastMe = mm.series.length ? mm.series[mm.series.length - 1] : 0;
    const lastAll = C.groupSeries.length ? C.groupSeries[C.groupSeries.length - 1] : 0;
    let topMe = yOf(lastMe); let topAll = yOf(lastAll);
    const GAP = 14;
    if (Math.abs(topMe - topAll) < GAP) {
      const mid = (topMe + topAll) / 2;
      const meAbove = topMe <= topAll;
      topMe = Math.max(4, Math.min(96, mid + (meAbove ? -GAP / 2 : GAP / 2)));
      topAll = Math.max(4, Math.min(96, mid + (meAbove ? GAP / 2 : -GAP / 2)));
    }
    const strikes = ctx.isHistorical ? 0 : mm.strikes;

    return {
      isAllTime: !!ctx.season.isAllTime,
      showAlumni: !!S.showAlumni,
      alumniCls: S.showAlumni ? 'on' : '',
      toggleAlumni: bind('toggleAlumni'),
      switcher: ctx.mem.map((m) => ({ id: m.id, name: m.name, initial: m.initial, on: m.id === mm.id, cls: m.id === mm.id ? 'on' : '', pick: bind('openMember', { id: m.id }) })),
      mv: {
        id: mm.id, name: mm.name, pctText: mm.pctText, strikes: strikes, owed: mm.owed, strikeLabel: mm.strikeLabel, pints: mm.pints,
        pintLabel: ctx.isHistorical ? (mm.attended + ' of ' + mm.knownCount + ' gatherings attended') : (mm.earned.length ? plural(mm.earned.length, 'beer', 'beers') + ' earned: ' + mm.owed + ' owed, ' + mm.fulfilled + ' settled' : 'No beers earned'),
        shift: liquidShift(strikes), liqCls: liquidClass(strikes),
        dash: ((mm.pct || 0) / 100 * CIRC).toFixed(1) + ' ' + CIRC.toFixed(1),
        hasClock: tickCount > 0,
        noClock: tickCount === 0,
        clockStroke: String(tickStroke),
        clockMiss: clockPaths.miss.join(' '),
        clockHere: clockPaths.here.join(' '),
        clockStreak: clockPaths.streak.join(' '),
        clockBeer: clockPaths.beer.join(' '),
        wingmen: wingmen,
        hasWingmen: wingmen.length > 0,
        fraction: mm.knownCount ? mm.attended + '/' + mm.knownCount : '',
        pctLabel: mm.pctText + ' attendance, ' + mm.attended + ' of ' + mm.knownCount + ' gatherings, ' + mm.missed + ' missed',
        hasData: mm.knownCount > 0, noData: mm.knownCount === 0, hasLine: C.count > 1,
        hasCallout: !!calloutText, calloutText: calloutText,
        line: pts(mm.series), avg: pts(C.groupSeries),
        endMe: { top: topMe.toFixed(1), text: Math.round(lastMe * 100) + '%' },
        endAll: { top: topAll.toFixed(1), text: Math.round(lastAll * 100) + '%' },
        trendLabel: 'Attendance over time: ' + mm.name + ' ' + Math.round(lastMe * 100) + '%, group ' + Math.round(lastAll * 100) + '%',
        stripLabel: 'Attendance by gathering. Current streak ' + mm.streak + ', best ' + mm.best,
        cells: mm.cells.map((c, i) => {
          const isCur = inRun(current, i);
          const isBest = inRun(best, i);
          const num = endOf(current, i) ? current.len : (endOf(best, i) ? best.len : null);
          return {
            sid: c.sid, cls: cellCls(c) + (isCur ? ' streak' : '') + (isBest ? ' best' : ''),
            isGone: !c.here && !c.beer && !c.unknown, isBeer: c.beer, isUnknown: !!c.unknown, hasNum: num != null, num: num,
            tip: fmtDate(c.date).when + ' · ' + c.activity + ' · ' + outcomeText(c),
            go: goTo(c.sid)
          };
        }),
        acts: acts, hasActs: acts.length > 0,
        games: games, hasGames: games.length > 0,
        locs: locs, hasLocs: locs.length > 0,
        days: days, hasDays: days.length > 0,
        catPie: catPie,
        gameUnits: gameUnits, hasGameUnits: gameUnits.length > 0,
        discUnits: discUnits, hasDiscUnits: discUnits.length > 0,
        locBars: locBars, hasLocBars: locBars.length > 0,
        sunMon: sunMon,
        hist: [...mm.cells].reverse().map((c) => ({
          sid: c.sid, cls: cellCls(c), isGone: !c.here && !c.beer && !c.unknown, isBeer: c.beer, isUnknown: !!c.unknown, activity: c.activity, when: fmtDate(c.date).when,
          tip: c.activity + ', ' + fmtDate(c.date).when + ', ' + outcomeText(c), go: goTo(c.sid)
        }))
      }
    };
  }
};
