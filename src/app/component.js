/* ───────────── 6. COMPONENT (thin glue) ───────────── */
class Component extends DCLogic {
  constructor(props) {
    super(props);
    this.state = initialState(false);
    try {
      const saved = JSON.parse(window.localStorage.getItem('brotime-live-v1'));
      if (saved && Array.isArray(saved.seasons) && saved.seasons.length && saved.seasons.every(s => Array.isArray(s.sessions) && s.paid)) {
        this.state.seasons = saved.seasons;
        this.state.dataRefreshing = true;
      }
    } catch (_) { /* Storage can be unavailable in private browsing. */ }
    try {
      const search = typeof window !== 'undefined' && window.location ? window.location.search : '';
      const authCode = search ? new URLSearchParams(search).get('auth') : '';
      if (authCode) {
        const notices = {
          denied: 'That Discord account is not on the BroTime roster.',
          cancelled: 'Discord sign-in was cancelled.',
          expired: 'Sign-in expired. Try signing in with Discord again.',
          error: 'Could not complete Discord sign-in. Try again.'
        };
        this.state.authNotice = notices[authCode] || notices.error;
        if (window.history && typeof window.history.replaceState === 'function') {
          const clean = new URL(window.location.href);
          clean.searchParams.delete('auth');
          window.history.replaceState(null, '', clean.pathname + clean.search + clean.hash);
        }
      }
    } catch (_) { /* Ignore URL parsing errors in non-browser runtimes. */ }
    this.dispatch = this.dispatch.bind(this);
    this.bind = (name, payload) => () => this.dispatch(name, payload);
    this.bindChange = (name, payload) => (e) => this.dispatch(name, { ...(payload || {}), value: e.target.value });
    const field = (name) => (e) => this.dispatch('setField', { field: name, value: e.target.value });
    this.fields = {
      setDate: field('date'), setActivity: field('activity'), setNotes: field('notes'),
      setGameChoice: field('gameChoice'), setGameOther: field('gameOther'),
      setLocationChoice: field('locationChoice'), setLocationOther: field('locationOther'),
      setPlannerActivity: (e) => this.dispatch('setPlannerField', { field: 'activity', value: e.target.value }),
      setPlannerLocation: (e) => this.dispatch('setPlannerField', { field: 'location', value: e.target.value }),
      setPinValue: (e) => this.setState({ pinModal: { ...this.state.pinModal, value: e.target.value, error: '' } }),
      pinKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); this.submitPin(); } },
      refreshData: () => { this.dispatch('closeMenu'); this.loadServerState(); }
    };
  }

  /* Single entry point for every user intent. See ACTIONS above. */
  dispatch(name, payload) {
    if (name === 'copyWeeklyRecap') {
      this.copyWeeklyRecap(payload);
      return;
    }
    if (name === 'selectShareFallback') {
      this.selectShareFallback();
      return;
    }
    if (name === 'openPinModal') {
      this.openPinModal(null);
      return;
    }
    if (name === 'closePinModal') {
      this.closePinModal();
      return;
    }
    if (name === 'submitPin') {
      this.submitPin();
      return;
    }
    if (name === 'lockEditing') {
      this.lockEditing();
      return;
    }
    if (name === 'signOut') {
      this.signOut();
      return;
    }
    const needsUnlock = this.state.pinRequired && !this.state.unlocked && (
      (name === 'nav' && payload && payload.view === 'record') ||
      ['startEdit', 'askNewSeason', 'saveGathering', 'deleteGathering', 'settleBeer', 'undoBeer', 'startSeason', 'runForecast', 'tryPlannerTweak'].includes(name)
    );
    if (needsUnlock) {
      this.openPinModal({ name, payload: payload || {} });
      return;
    }
    if (name === 'tryPlannerTweak') {
      const applied = ACTIONS.applyPlannerTweak(this.state, payload || {});
      if (applied.patch) this.setState(applied.patch);
      this.runForecast(applied.patch ? applied.patch.planner : null);
      return;
    }
    if (name === 'runForecast') {
      this.runForecast();
      return;
    }
    if (['saveGathering', 'deleteGathering', 'settleBeer', 'undoBeer', 'startSeason'].includes(name)) {
      this.persistAction(name, payload || {});
      return;
    }
    const action = ACTIONS[name];
    if (!action) { console.warn('[tribunal] unknown action', name); return; }
    const result = action(this.state, payload || {}) || {};
    if (result.patch) this.setState(result.patch);
    if (result.toast) this.showToast(result.toast.text, !!result.toast.pint);
    if (name === 'openGathering' && payload && payload.id != null) {
      this.scrollToGathering(payload.id);
    }
  }

  scrollToGathering(id) {
    if (id == null || typeof document === 'undefined') return;
    if (this._scrollTimer) clearTimeout(this._scrollTimer);
    let attempts = 0;
    const tryScroll = () => {
      const target = document.querySelector(`[data-view-root="history"] .tl-item[data-gathering="${String(id)}"]`);
      if (target && typeof target.scrollIntoView === 'function') {
        const reduced = typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'center' });
        return;
      }
      if (++attempts < 12) {
        this._scrollTimer = setTimeout(tryScroll, 30);
      }
    };
    this._scrollTimer = setTimeout(tryScroll, 30);
  }

  openPinModal(pending, error = '') {
    this._lastFocus = typeof document !== 'undefined' ? document.activeElement : null;
    this.setState({
      menu: null,
      confirmNew: false,
      pinModal: { open: true, value: '', error: error, busy: false, pending: pending || null }
    });
    setTimeout(() => {
      const input = typeof document !== 'undefined' ? document.querySelector('[data-pin-input]') : null;
      if (input && typeof input.focus === 'function') input.focus();
    }, 0);
  }

  closePinModal() {
    const prev = this._lastFocus;
    this._lastFocus = null;
    this.setState({ pinModal: { open: false, value: '', error: '', busy: false, pending: null } });
    setTimeout(() => {
      if (prev && prev.isConnected && typeof prev.focus === 'function') prev.focus();
    }, 0);
  }

  async submitPin() {
    const modal = this.state.pinModal || {};
    if (modal.busy) return;
    const pin = String(modal.value || '').trim();
    if (!pin) {
      this.setState({ pinModal: { ...modal, error: 'Enter the PIN.' } });
      return;
    }
    this.setState({ pinModal: { ...modal, busy: true, error: '' } });
    try {
      const response = await fetch('/api/unlock', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ pin })
      });
      await this.readApiJson(response, 'Could not verify the PIN.');
      const pending = modal.pending;
      this.setState({
        unlocked: true,
        pinModal: { open: false, value: '', error: '', busy: false, pending: null }
      });
      this.showToast('Editing unlocked.', false);
      if (pending && pending.name) {
        this.dispatch(pending.name, pending.payload || {});
      }
    } catch (error) {
      if (error && error.status === 401 && error.authRequired) {
        this.handleAuthRequired('Your Discord session expired. Sign in again.');
        return;
      }
      this.setState({
        pinModal: { ...modal, busy: false, error: error.message || 'Incorrect PIN.' }
      });
    }
  }

  async lockEditing() {
    this.setState({ menu: null, confirmNew: false });
    try {
      const response = await fetch('/api/lock', { method: 'POST', credentials: 'same-origin' });
      const result = await this.readApiJson(response, 'Could not lock editing.');
      const nextView = this.state.view === 'record' ? 'board' : this.state.view;
      this.setState({ unlocked: !!result.unlocked, view: nextView, confirmDel: false });
      this.showToast(result.message || 'Editing locked.', false);
    } catch (error) {
      if (error && error.status === 401 && error.authRequired) {
        this.handleAuthRequired();
        return;
      }
      this.showToast(error.message || 'Could not lock editing.', false);
    }
  }

  handleAuthRequired(notice) {
    try { window.localStorage.removeItem('brotime-live-v1'); } catch (_) {}
    const curPlanner = this.state.planner || { day: 'Sunday', activity: '', location: '', busy: false, error: '', result: null };
    this.setState({
      authRequired: true,
      authenticated: false,
      authNotice: notice || this.state.authNotice || '',
      unlocked: false,
      dataRefreshing: false,
      syncError: false,
      menu: null,
      confirmNew: false,
      confirmDel: false,
      view: 'board',
      pinModal: { open: false, value: '', error: '', busy: false, pending: null },
      planner: { ...curPlanner, busy: false, error: '', result: null },
      seasons: [emptySeason('cur', String(new Date().getFullYear()))]
    });
  }

  async signOut() {
    this.setState({ menu: null, confirmNew: false });
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch (_) { /* Clear local state regardless of network hiccup. */ }
    this.handleAuthRequired('Signed out.');
  }

  async copyWeeklyRecap(payload) {
    if (this.state.dataRefreshing) { this.showToast('Attendance is updating. Try again shortly.', false); return; }
    const selected = payload && payload.id != null ? eventForShare(this.state, payload.id) : null;
    const selectedSeason = payload && payload.id != null
      ? this.state.seasons.find((season) => season.sessions.some((event) => event.id === payload.id))
      : null;
    const share = payload && payload.id != null ? {
      id: payload.id, complete: shareAttendanceComplete(selected),
      message: shareAttendanceComplete(selected) ? shareMessage(selected, selectedSeason) : '',
      blockedText: 'Complete attendance for this event before sharing.'
    } : buildContext(this.state).share;
    if (!share.complete || !share.message) {
      this.showToast(share.blockedText || 'There is no completed gathering to share.', false);
      return;
    }
    if (this._shareTimer) clearTimeout(this._shareTimer);
    try {
      const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : null;
      if (!clipboard || typeof clipboard.writeText !== 'function') throw new Error('Clipboard API unavailable');
      await clipboard.writeText(share.message);
      this.setState({ share: { status: 'copied', text: '', error: '', id: share.id } });
      this._shareTimer = setTimeout(() => {
        const current = this.state.share || {};
        if (current.id === share.id && current.status === 'copied') this.setState({ share: { status: 'idle', text: '', error: '', id: null } });
      }, 2000);
    } catch (error) {
      this.setState({ share: { status: 'fallback', text: share.message, error: 'Clipboard access was unavailable. Select the message below and copy it manually.', id: share.id } });
    }
  }

  selectShareFallback() {
    const field = document.querySelector('[data-share-fallback]');
    if (field) {
      field.focus();
      field.select();
    }
  }

  showToast(text, pint) {
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this.setState({ toast: { text: text, pint: pint } });
    this._toastTimer = setTimeout(() => this.setState({ toast: null }), 3600);
  }

  /* Agent API + Escape-to-close + PIN modal focus trap. Nothing here mutates state except through dispatch(). */
  componentDidMount() {
    this._onKey = (e) => {
      if (this.state.pinModal && this.state.pinModal.open) {
        if (e.key === 'Escape') {
          this.closePinModal();
          return;
        }
        if (e.key === 'Tab') {
          const card = typeof document !== 'undefined' ? document.querySelector('.modal-card') : null;
          if (!card) return;
          const focusables = Array.from(card.querySelectorAll('input:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])'));
          if (!focusables.length) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          const active = document.activeElement;
          if (e.shiftKey) {
            if (active === first || !card.contains(active)) {
              e.preventDefault();
              last.focus();
            }
          } else if (active === last || !card.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }
      if (e.key === 'Escape' && this.state.menu) this.dispatch('closeMenu');
    };
    document.addEventListener('keydown', this._onKey);

    /* Click-and-drag horizontal scrolling on wide matrices (.mx-scroll, .contrib-scroll) */
    let dragEl = null;
    let dragStartX = 0;
    let dragStartLeft = 0;
    let didDrag = false;
    let swallowClick = false;
    this._onDragDown = (e) => {
      if (e.button !== 0) return;
      const scroller = e.target && typeof e.target.closest === 'function' ? e.target.closest('.mx-scroll, .contrib-scroll') : null;
      if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
      dragEl = scroller;
      dragStartX = e.clientX;
      dragStartLeft = scroller.scrollLeft;
      didDrag = false;
    };
    this._onDragMove = (e) => {
      if (!dragEl) return;
      const dx = e.clientX - dragStartX;
      if (!didDrag && Math.abs(dx) > 6) {
        didDrag = true;
        dragEl.classList.add('dragging');
      }
      if (didDrag) {
        dragEl.scrollLeft = dragStartLeft - dx;
      }
    };
    this._onDragUp = () => {
      if (!dragEl) return;
      if (didDrag) {
        dragEl.classList.remove('dragging');
        swallowClick = true;
        setTimeout(() => { swallowClick = false; }, 0);
      }
      dragEl = null;
      didDrag = false;
    };
    this._onDragClick = (e) => {
      if (swallowClick) {
        swallowClick = false;
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('mousedown', this._onDragDown);
    window.addEventListener('mousemove', this._onDragMove);
    window.addEventListener('mouseup', this._onDragUp);
    document.addEventListener('click', this._onDragClick, true);

    /* Unobtrusive hover / touch date scrubber on the multi-line chart */
    let activePlot = null;
    const hideScrub = () => {
      const scrubs = document.querySelectorAll('[data-race-scrub].on');
      scrubs.forEach((el) => el.classList.remove('on'));
    };
    const updateScrub = (plot, clientX) => {
      const raw = plot.getAttribute('data-race-dates') || '';
      const dates = raw ? raw.split('|') : [];
      if (dates.length < 2) return;
      const rect = plot.getBoundingClientRect();
      if (!rect.width) return;
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      const idx = Math.round(ratio * (dates.length - 1));
      const pct = (idx / (dates.length - 1)) * 100;
      const scrub = plot.querySelector('[data-race-scrub]');
      const tag = plot.querySelector('[data-race-tag]');
      if (!scrub || !tag) return;
      scrub.style.left = pct.toFixed(2) + '%';
      scrub.classList.toggle('align-l', pct < 16);
      scrub.classList.toggle('align-r', pct > 84);
      tag.textContent = dates[idx];
      scrub.classList.add('on');
    };
    this._onRaceMove = (e) => {
      const plot = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-race-plot]') : null;
      if (plot) {
        activePlot = plot;
        updateScrub(plot, e.clientX);
      } else if (activePlot && e.pointerType === 'mouse') {
        activePlot = null;
        hideScrub();
      }
    };
    this._onRaceDown = (e) => {
      const plot = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-race-plot]') : null;
      if (plot) {
        activePlot = plot;
        updateScrub(plot, e.clientX);
      } else {
        activePlot = null;
        hideScrub();
      }
    };
    this._onRaceLeave = () => {
      activePlot = null;
      hideScrub();
      if (hoveredPieWrap) {
        applyPieState(hoveredPieWrap, hoveredPieWrap._pinnedPie || null);
        hoveredPieWrap = null;
      }
    };
    document.addEventListener('pointermove', this._onRaceMove);
    document.addEventListener('pointerdown', this._onRaceDown);
    document.addEventListener('mouseleave', this._onRaceLeave);

    /* Interactive hover & tap spotlighting on Member Category Donut */
    const applyPieState = (wrap, key) => {
      if (!wrap) return;
      const slices = wrap.querySelectorAll('[data-pie-slice]');
      const rows = wrap.querySelectorAll('[data-pie-row]');
      const center = wrap.querySelector('[data-pie-center]');
      const cIcon = wrap.querySelector('[data-pie-c-icon] use');
      const cVal = wrap.querySelector('[data-pie-c-val]');
      const cSub = wrap.querySelector('[data-pie-c-sub]');
      if (!key) {
        slices.forEach((el) => { el.classList.remove('active', 'dim'); });
        rows.forEach((el) => { el.classList.remove('active'); });
        if (center) center.classList.remove('is-active');
        if (cVal) cVal.textContent = wrap.getAttribute('data-pie-total') || '';
        if (cSub) cSub.textContent = 'nights';
        return;
      }
      let metaEl = null;
      rows.forEach((el) => {
        const hit = el.getAttribute('data-pie-row') === key;
        el.classList.toggle('active', hit);
        if (hit) metaEl = el;
      });
      slices.forEach((el) => {
        const hit = el.getAttribute('data-pie-slice') === key;
        el.classList.toggle('active', hit);
        el.classList.toggle('dim', !hit);
        if (hit && !metaEl) metaEl = el.querySelector('[data-pie-cat]');
      });
      if (center && metaEl) {
        const icon = metaEl.getAttribute('data-pie-icon') || 'i-cat-ot';
        if (cIcon) cIcon.setAttribute('href', '#' + icon);
        if (cVal) cVal.textContent = metaEl.getAttribute('data-pie-pct') || '';
        if (cSub) cSub.textContent = metaEl.getAttribute('data-pie-frac') || '';
        center.classList.add('is-active');
      }
    };
    let hoveredPieWrap = null;
    this._onPieOver = (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      const item = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-pie-cat]') : null;
      const wrap = item ? item.closest('[data-pie-wrap]') : null;
      if (wrap && item) {
        hoveredPieWrap = wrap;
        applyPieState(wrap, item.getAttribute('data-pie-cat'));
      } else if (hoveredPieWrap && (!e.target || typeof e.target.closest !== 'function' || !e.target.closest('[data-pie-wrap]'))) {
        applyPieState(hoveredPieWrap, hoveredPieWrap._pinnedPie || null);
        hoveredPieWrap = null;
      }
    };
    this._onPieClick = (e) => {
      const item = e.target && typeof e.target.closest === 'function' ? e.target.closest('[data-pie-cat]') : null;
      const wrap = item ? item.closest('[data-pie-wrap]') : null;
      if (wrap && item) {
        const key = item.getAttribute('data-pie-cat');
        wrap._pinnedPie = wrap._pinnedPie === key ? null : key;
        applyPieState(wrap, wrap._pinnedPie);
        return;
      }
      document.querySelectorAll('[data-pie-wrap]').forEach((w) => {
        if (w._pinnedPie) {
          w._pinnedPie = null;
          applyPieState(w, null);
        }
      });
    };
    document.addEventListener('pointerover', this._onPieOver);
    document.addEventListener('click', this._onPieClick);
    const snap = () => snapshotOf(buildContext(this.state));
    this._api = {
      actions: Object.keys(ACTIONS).concat(['copyWeeklyRecap', 'selectShareFallback', 'openPinModal', 'closePinModal', 'submitPin', 'lockEditing']),
      dispatch: (name, payload) => { this.dispatch(name, payload); return snap(); },
      snapshot: snap,
      state: () => JSON.parse(JSON.stringify(this.state))
    };
    window.tribunal = this._api;
    this.loadServerState().then((ok) => {
      if (ok) this._archiveTimer = setTimeout(() => this.loadServerState(), 0);
    });
  }

  async readApiJson(response, fallbackMessage) {
    let body = null;
    try {
      body = await response.json();
    } catch (_) {
      body = null;
    }
    if (!response.ok || !body || typeof body !== 'object') {
      const fallback = response.status ? `${fallbackMessage} (HTTP ${response.status})` : fallbackMessage;
      const error = new Error((body && body.error) || fallback);
      error.status = response.status;
      error.authRequired = !!(body && body.authRequired);
      throw error;
    }
    return body;
  }

  async loadServerState() {
    const version = this._loadVersion = (this._loadVersion || 0) + 1;
    try {
      const prefetched = window.__brotimeStatePromise;
      window.__brotimeStatePromise = null;
      const data = prefetched ? await prefetched : await (async () => {
        const response = await fetch('/api/state', { credentials: 'same-origin', cache: 'no-store' });
        return this.readApiJson(response, 'Could not load the live tracker.');
      })();
      if (version !== this._loadVersion) return false;
      const existing = this.state;
      try { window.localStorage.setItem('brotime-live-v1', JSON.stringify({ seasons: data.seasons.filter(s => !s.imported) })); } catch (_) {}
      const maxId = Math.max(0, ...data.seasons.flatMap((s) => s.sessions.map((x) => Number(x.id) || 0)));
      this.setState({
        ...existing,
        dataRefreshing: false,
        syncError: false,
        today: isoToday(),
        authRequired: !!data.authRequired,
        authenticated: data.authenticated !== false,
        authNotice: '',
        pinRequired: !!data.pinRequired,
        unlocked: data.unlocked !== false,
        aiEnabled: Object.hasOwn(data, 'aiEnabled') ? !!data.aiEnabled : existing.aiEnabled !== false,
        seasons: data.seasons,
        nextId: maxId
      });
      return true;
    } catch (error) {
      if (version === this._loadVersion && error && error.status === 401 && error.authRequired) {
        this.handleAuthRequired();
        return false;
      }
      if (version === this._loadVersion && this.state.dataRefreshing) {
        this.setState({ syncError: true });
      }
      this.showToast(error.message || 'Could not connect to the live tracker.', false);
      return false;
    }
  }

  async runForecast(override) {
    const cur = override || this.state.planner || { day: 'Sunday', activity: '', location: '', busy: false, error: '', result: null };
    const version = this._forecastVersion = (this._forecastVersion || 0) + 1;
    this.setState({
      planner: { ...cur, busy: true, error: '' }
    });
    try {
      const response = await fetch('/api/forecast', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          day: cur.day || 'Sunday',
          activity: cur.activity || '',
          location: isDiscGolf(cur.activity) ? '' : (cur.location || '')
        })
      });
      const result = await this.readApiJson(response, 'Could not generate a turnout forecast.');
      if (version !== this._forecastVersion) return;
      const latest = this.state.planner || cur;
      this.setState({
        planner: { ...latest, busy: false, error: '', result }
      });
    } catch (error) {
      if (version !== this._forecastVersion) return;
      const latest = this.state.planner || cur;
      if (error && error.status === 401 && error.authRequired) {
        this.handleAuthRequired('Your Discord session expired. Sign in again.');
        return;
      }
      if (error && error.status === 401) {
        this.setState({
          pinRequired: true,
          unlocked: false,
          planner: { ...latest, busy: false, error: '' }
        });
        this.openPinModal({ name: 'runForecast', payload: {} }, error.message || 'Enter the BroTime PIN to continue.');
        return;
      }
      this.setState({
        planner: { ...latest, busy: false, error: error.message || 'Could not generate a turnout forecast.' }
      });
    }
  }

  async persistAction(name, payload) {
    if (this.state.dataRefreshing) { this.showToast("Attendance is updating. Try again shortly.", false); return; }
    const S = this.state;
    if (name === 'deleteGathering' && !S.confirmDel) {
      const arm = ACTIONS.deleteGathering(S, payload || {});
      if (arm.patch) this.setState(arm.patch);
      return;
    }
    if (name === 'saveGathering') {
      if (!isFormComplete(S.form)) return;
      if (findDuplicate(currentSeason(S), S.form)) {
        this.showToast('A gathering with that date and activity already exists.', false);
        return;
      }
    }
    let url = '';
    let method = 'POST';
    let body = null;
    const activeSeason = currentSeason(S);
    const expectedSeasonId = activeSeason && typeof activeSeason.id === 'number' ? activeSeason.id : undefined;
    if (name === 'saveGathering') {
      const f = S.form;
      const activities = formActivities(f, S.seasons);
      const primary = activities[0] || { activity: normalizeActivity(f.activity), game: selectedGame(f, S.seasons), location: selectedLocation(f, S.seasons) };
      const summaryActivity = activities.length > 1 ? activities.map((a) => a.activity).join(' + ') : primary.activity;
      url = f.editId == null ? '/api/gatherings' : '/api/gatherings/' + encodeURIComponent(f.editId);
      method = f.editId == null ? 'POST' : 'PUT';
      body = {
        date: f.date,
        activity: summaryActivity,
        game: primary.game,
        location: primary.location,
        activities: activities,
        notes: f.notes,
        attendance: f.att,
        expectedSeasonId: expectedSeasonId,
        expectedSnapshot: f.editId != null ? f.editSnapshot : undefined
      };
    } else if (name === 'deleteGathering') {
      url = '/api/gatherings/' + encodeURIComponent(S.form.editId) + (expectedSeasonId != null ? '?expectedSeasonId=' + encodeURIComponent(expectedSeasonId) : '');
      method = 'DELETE';
    } else if (name === 'settleBeer') {
      url = '/api/payments';
      body = { memberId: payload.id, paidOn: isoToday(), expectedSeasonId: expectedSeasonId };
    } else if (name === 'undoBeer') {
      url = '/api/payments/reverse';
      body = { memberId: payload.id, expectedSeasonId: expectedSeasonId };
    } else if (name === 'startSeason') {
      url = '/api/seasons';
      body = expectedSeasonId != null ? { expectedSeasonId: expectedSeasonId } : null;
    } else {
      return;
    }
    if (this._mutationPending) return;
    this._mutationPending = true;
    try {
      const response = await fetch(url, {
        method,
        credentials: 'same-origin',
        headers: body ? { 'content-type': 'application/json' } : {},
        body: body ? JSON.stringify(body) : undefined
      });
      const result = await this.readApiJson(response, 'The change could not be saved.');
      const reloaded = await this.loadServerState();
      if (!reloaded) {
        const fallbackPatch = { dataRefreshing: true, syncError: true, confirmDel: false };
        if (name === 'saveGathering' || name === 'deleteGathering') {
          fallbackPatch.view = 'history';
          fallbackPatch.form = blankForm(this.state.today);
        }
        if (name === 'startSeason') {
          fallbackPatch.view = 'board';
          fallbackPatch.viewId = null;
          fallbackPatch.menu = null;
          fallbackPatch.confirmNew = false;
        }
        this.setState(fallbackPatch);
        this.showToast('Saved, but could not refresh live attendance. Tap Refresh before sharing or editing.', false);
        return;
      }
      let toastText = result.message || 'Saved.';
      let toastPint = false;
      if (name === 'saveGathering') {
        const active = currentSeason(this.state);
        if (active) {
          const row = computeSeason(active).rows.find((r) => r.s.id === result.id);
          const beers = row ? row.outcomes.filter((o) => o.beer).map((o) => o.name) : [];
          if (beers.length) {
            toastText = beers.join(', ') + (beers.length > 1 ? ' each earned a beer' : ' earned a beer');
            toastPint = true;
          }
        }
        this.setState({ view: 'history', openId: result.id, histFilter: 'all', confirmDel: false, form: blankForm(this.state.today) });
        if (result.id != null) this.scrollToGathering(result.id);
      }
      if (name === 'deleteGathering') this.setState({ view: 'history', openId: null, confirmDel: false, form: blankForm(this.state.today) });
      if (name === 'startSeason') this.setState({ view: 'board', viewId: null, menu: null, confirmNew: false, form: blankForm(this.state.today) });
      this.showToast(toastText, toastPint);
    } catch (error) {
      if (error && error.status === 401 && error.authRequired) {
        this.handleAuthRequired('Your Discord session expired. Sign in again.');
      } else if (error && error.status === 401) {
        this.setState({ pinRequired: true, unlocked: false });
        this.openPinModal({ name, payload: payload || {} }, error.message || 'Enter the BroTime PIN to continue.');
      } else {
        this.showToast(error.message || 'The change could not be saved.', false);
      }
    } finally {
      this._mutationPending = false;
    }
  }

  componentWillUnmount() {
    if (this._onKey) document.removeEventListener('keydown', this._onKey);
    if (this._onDragDown) document.removeEventListener('mousedown', this._onDragDown);
    if (this._onDragMove) window.removeEventListener('mousemove', this._onDragMove);
    if (this._onDragUp) window.removeEventListener('mouseup', this._onDragUp);
    if (this._onDragClick) document.removeEventListener('click', this._onDragClick, true);
    if (this._onRaceMove) document.removeEventListener('pointermove', this._onRaceMove);
    if (this._onRaceDown) document.removeEventListener('pointerdown', this._onRaceDown);
    if (this._onRaceLeave) document.removeEventListener('mouseleave', this._onRaceLeave);
    if (this._onPieOver) document.removeEventListener('pointerover', this._onPieOver);
    if (this._onPieClick) document.removeEventListener('click', this._onPieClick);
    if (this._toastTimer) clearTimeout(this._toastTimer);
    if (this._shareTimer) clearTimeout(this._shareTimer);
    if (this._archiveTimer) clearTimeout(this._archiveTimer);
    if (this._scrollTimer) clearTimeout(this._scrollTimer);
    this._loadVersion = (this._loadVersion || 0) + 1;
    if (window.tribunal === this._api) delete window.tribunal;
  }

  /* Only the shell and the active view are computed each render. */
  renderVals() {
    const ctx = buildContext(this.state);
    const viewSelector = SELECTORS[ctx.view] || SELECTORS.board;
    return {
      ...SELECTORS.shell(ctx, this.bind, this.bindChange),
      ...viewSelector(ctx, this.bind, this.bindChange),
      ...this.fields,
      dataRefreshing: !!this.state.dataRefreshing,
      syncStatusText: this.state.syncError
        ? 'Showing saved attendance · Offline (use Options → Refresh to retry)'
        : 'Showing saved attendance · Updating…'
    };
  }
}
