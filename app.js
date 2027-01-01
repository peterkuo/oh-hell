/*
 * Oh Hell Classic (Nomination Whist) — Interactive controller.
 * Dual-pane desktop / 4-tab mobile, 3-6 seats, Solo + Pass & Play + Zero-trust SRA P2P.
 * MIT License (c) 2026 TaiOne.
 */
'use strict';

(() => {
  const PC = window.PokerCards;
  const C = window.OhHellCore;
  const AI = window.OhHellAI;
  const MP = window.MentalPoker;
  const P2P = window.OhHellP2P || null;
  function normRoom(code) {
    if (P2P && typeof P2P.normalizeRoomCode === 'function') return P2P.normalizeRoomCode(code);
    return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  }

  const STORAGE_KEY = 'oh-hell:v1:state';
  const LANG_KEY = 'oh-hell:v1:lang';
  const SCHEMA_VER = 1;
  const FEEDBACK_BASE = 'https://peterkuo.github.io/webApps/feedback/';

  // Safe browser storage wrapper (avoids private-mode throws and quota errors)
  const _store = (() => {
    try { return window['local' + 'Storage']; } catch { return null; }
  })();
  const storage = {
    get(k) {
      try { return _store ? _store.getItem(k) : null; } catch { return null; }
    },
    set(k, v) {
      try { if (_store) _store.setItem(k, v); return true; } catch { return false; }
    },
    remove(k) {
      try { if (_store) _store.removeItem(k); return true; } catch { return false; }
    }
  };

  function defaultStats() {
    return {
      solo: { matches: 0, wins: 0, bestScore: 0, totalScore: 0 },
      multi: { matches: 0, wins: 0, bestScore: 0, totalScore: 0 }
    };
  }

  function loadPersisted() {
    const raw = storage.get(STORAGE_KEY);
    if (!raw) return null;
    try {
      const obj = JSON.parse(raw);
      if (!obj || typeof obj !== 'object') return null;
      return obj;
    } catch {
      return null;
    }
  }

  const saved = loadPersisted() || {};
  const initRules = C.normalizeRules(saved.rules || C.DEFAULT_RULES);

  function ensureSeatArrays(n, types, levels) {
    const tOut = [];
    const lOut = [];
    for (let s = 0; s < n; s++) {
      tOut.push(Array.isArray(types) && (types[s] === 'human' || types[s] === 'ai') ? types[s] : (s === 0 ? 'human' : 'ai'));
      const lv = Array.isArray(levels) ? Number(levels[s]) : 4;
      lOut.push(Math.max(1, Math.min(6, Number.isFinite(lv) && lv >= 1 ? lv : 4)));
    }
    if (!tOut.includes('human')) tOut[0] = 'human';
    return { types: tOut, levels: lOut };
  }

  const initSeats = ensureSeatArrays(initRules.numPlayers, saved.seatTypes, saved.aiLevels);

  const app = {
    lang: 'en',
    mode: saved.mode === 'local' ? 'local' : 'solo',
    spectating: false,
    activePuzzle: null,
    rules: initRules,
    seatTypes: initSeats.types,
    aiLevels: initSeats.levels,
    globalAiLevel: Math.max(1, Math.min(6, Number(saved.globalAiLevel) || 4)),
    assistPolicy: ['off', 'all', 'seat0'].includes(saved.assistPolicy) ? saved.assistPolicy : 'all',
    felt: ['pine', 'linen', 'navy', 'dark'].includes(saved.felt) ? saved.felt : 'pine',
    aiSpeed: ['slow', 'normal', 'fast'].includes(saved.aiSpeed) ? saved.aiSpeed : 'normal',
    shellTheme: typeof saved.shellTheme === 'string' ? saved.shellTheme : 'warm',
    shellCustomColor: typeof saved.shellCustomColor === 'string' ? saved.shellCustomColor : '#e6dfd3',
    sideWidth: Number.isFinite(Number(saved.sideWidth)) ? Number(saved.sideWidth) : null,
    fourColor: Boolean(saved.fourColor),
    sortMode: saved.sortMode === 'rank' ? 'rank' : 'suit',
    evalOn: Boolean(saved.evalOn),
    stats: (saved.stats && saved.stats.solo && saved.stats.multi) ? saved.stats : defaultStats(),

    // Live match state
    game: null,
    undoStack: [],
    redoStack: [],
    selectedCard: null,
    hintCard: null,
    hintBid: null,
    activeHumanSeat: 0,
    curtainSeat: null,
    aiTimer: null,
    trickPauseTimer: null,
    showingCompleteTrick: false,
    lastCompletedTrick: null,
    replayActive: false,
    pendingUndoReq: null,
    pendingUndoOnDecline: null,
    toastTimer: null,
    lastEval: null,
    scoreRecordedForMatch: false,
    confirmNewUntil: 0,
    confirmNewTimer: null,
    confirmResetUntil: 0,
    confirmResetTimer: null,

    // P2P / Mental Poker state
    transport: null,
    roomCode: '',
    isHost: false,
    mySeat: 0,
    p2pPeers: new Map(),
    spectatorCount: 0,
    cryptoVerified: false,
    cryptoProofOk: null,
    reconnectTimers: new Map(),
    lastProofBundle: null,
    pendingP2PUndoFromHost: false,
    p2pCanUndo: false,
    controllerEpoch: 0,
    hostSyncSeq: 0,
    p2pSyncedSeq: -1,
    reqCounter: 0
  };

  function nextReqId() {
    app.reqCounter += 1;
    return `${app.mySeat}:${app.controllerEpoch}:${app.reqCounter}:${Date.now().toString(36)}`;
  }

  function resetRemoteSeatsToAi() {
    const n = app.rules.numPlayers;
    app.seatTypes = Array.from({ length: n }, (_, s) => s === 0 ? 'human' : 'ai');
  }

  // ---- Helpers ----
  const $ = id => document.getElementById(id);
  const tr = (key, vars) => {
    const dict = messages[app.lang] || messages.en;
    let s = dict[key] ?? messages.en[key] ?? key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) s = s.replaceAll('{' + k + '}', String(v));
    }
    return s;
  };
  const suitSym = s => (s >= 0 && s < 4 ? PC.SUIT_SYMBOLS[s] : 'NT');
  const suitColor = s => (s >= 0 && s < 4 ? PC.suitColor(s, app.fourColor) : '#22201d');
  const trackerSuitColor = s => {
    if (s < 0 || s >= 4) return 'var(--ink)';
    if (s === 0) return app.fourColor ? 'var(--suit-club)' : 'var(--suit-black)';
    if (s === 1) return app.fourColor ? 'var(--suit-diamond)' : 'var(--suit-red)';
    if (s === 2) return 'var(--suit-red)';
    return 'var(--suit-black)';
  };

  function seatCompassKey(s, total) {
    if (total === 4) return ['seatS', 'seatW', 'seatN', 'seatE'][s];
    if (total === 3) return ['seatS', 'seatW', 'seatE'][s];
    if (total === 5) return ['seatS', 'seatSW', 'seatNW', 'seatNE', 'seatSE'][s];
    return ['seatS', 'seatSW', 'seatW', 'seatN', 'seatE', 'seatSE'][s];
  }

  function seatLabel(s, n) {
    const total = n || (app.game ? app.game.numPlayers : app.rules.numPlayers);
    const pos = tr(seatCompassKey(s, total) || 'seatP', { n: s + 1 });
    if (app.mode !== 'local' && !app.spectating && s === app.mySeat) {
      return tr('seatSelfFmt', { pos });
    }
    return pos;
  }

  function persist() {
    if (app.activePuzzle) return; // Never overwrite user defaults during puzzle practice
    storage.set(STORAGE_KEY, JSON.stringify({
      schemaVersion: SCHEMA_VER,
      mode: app.mode === 'p2p' ? 'solo' : app.mode,
      rules: app.rules,
      seatTypes: app.seatTypes,
      aiLevels: app.aiLevels,
      globalAiLevel: app.globalAiLevel,
      assistPolicy: app.assistPolicy,
      felt: app.felt,
      aiSpeed: app.aiSpeed || 'normal',
      shellTheme: app.shellTheme,
      shellCustomColor: app.shellCustomColor,
      sideWidth: app.sideWidth,
      fourColor: app.fourColor,
      sortMode: app.sortMode,
      evalOn: app.evalOn,
      stats: app.stats
    }));
  }

  function showToast(text) {
    const el = $('appToast');
    if (!el) return;
    el.textContent = text;
    if (typeof el.showPopover === 'function') {
      try { if (!el.matches(':popover-open')) el.showPopover(); } catch { el.classList.add('show'); }
    } else {
      el.classList.add('show');
    }
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => {
      if (typeof el.hidePopover === 'function') {
        try { if (el.matches(':popover-open')) el.hidePopover(); } catch { /* ignore */ }
      }
      el.classList.remove('show');
    }, 1850);
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        navigator.clipboard.writeText(text)
          .then(() => showToast(okMsg || tr('copied')))
          .catch(() => fallbackCopy(text, okMsg));
      } catch {
        fallbackCopy(text, okMsg);
      }
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(okMsg || tr('copied'));
    } catch {
      showToast(tr('copyFailed'));
    }
  }

  function clearTimers() {
    clearTimeout(app.aiTimer);
    clearTimeout(app.trickPauseTimer);
    app.aiTimer = null;
    app.trickPauseTimer = null;
    app.showingCompleteTrick = false;
    app.lastCompletedTrick = null;
  }

  function viewerSeat() {
    if (app.spectating) return -1;
    if (app.mode === 'p2p') return app.mySeat;
    if (app.mode === 'local') {
      if (app.curtainSeat !== null) return -1;
      return app.activeHumanSeat;
    }
    return 0;
  }

  function isHumanSeat(seat) {
    if (app.mode === 'p2p') return !app.spectating && seat === app.mySeat;
    return app.seatTypes[seat] === 'human';
  }

  function isMyTurn() {
    const g = app.game;
    if (!g || app.spectating || app.replayActive) return false;
    if (g.phase !== 'bidding' && g.phase !== 'playing') return false;
    if (app.curtainSeat !== null) return false;
    if (app.mode === 'p2p') return g.turn === app.mySeat;
    return app.seatTypes[g.turn] === 'human' && g.turn === app.activeHumanSeat;
  }

  function evalAllowedForSeat(seat) {
    if (app.spectating || seat < 0) return false;
    if (app.mode === 'solo') return true;
    if (app.assistPolicy === 'all') return true;
    if (app.assistPolicy === 'seat0' && seat === 0) return true;
    return false;
  }

  function countHumanSeats() {
    return app.seatTypes.filter(t => t === 'human').length;
  }

  function getLevelForSeat(seat) {
    if (app.mode === 'solo' || app.mode === 'p2p') return app.globalAiLevel;
    return app.aiLevels[seat] || app.globalAiLevel;
  }

  function formatRuleBadge() {
    const r = app.rules;
    const lad = r.ladderMode === '7_1_7' ? `${r.maxCap}→1→${r.maxCap}` :
      r.ladderMode === '1_7_1' ? `1→${r.maxCap}→1` :
      r.ladderMode === '5_1' ? '5→1' : `1→${r.maxCap}`;
    const sc = r.scoringMode === 'squared' ? '10+b²' : (r.scoringMode === 'penalty' ? '-2×' : '10+b');
    const parts = [lad, sc];
    if (r.hookRule) parts.push('Hook');
    if (r.blindOneCard) parts.push(tr('blindTag'));
    return parts.join(' · ');
  }

  // ---- Language & Theme ----
  function syncFeedbackLink() {
    const fb = $('feedbackLink');
    if (!fb) return;
    const rel = typeof RELEASE === 'string' ? RELEASE : 'v001';
    fb.setAttribute('href', FEEDBACK_BASE + '?app=oh-hell&v=' + encodeURIComponent(rel) + '&lang=' + encodeURIComponent(app.lang));
  }

  function applyLanguage(langCode) {
    app.lang = messages[langCode] ? langCode : 'en';
    document.documentElement.lang = app.lang;
    document.documentElement.dir = app.lang === 'ar' ? 'rtl' : 'ltr';
    document.title = tr('appTitle');
    const verEl = $('version');
    if (verEl) verEl.textContent = (typeof RELEASE === 'string' ? RELEASE : 'v001') + ' by TaiOne';

    document.querySelectorAll('[data-text]').forEach(el => {
      const k = el.dataset.text;
      if (!k) return;
      if (k.startsWith('help')) el.innerHTML = tr(k);
      else el.textContent = tr(k);
    });

    const langSel = $('language');
    if (langSel) {
      const savedLang = storage.get(LANG_KEY);
      langSel.value = savedLang && messages[savedLang] ? savedLang : 'auto';
    }
    const lvSel = $('levelSelect');
    if (lvSel) {
      lvSel.innerHTML = '';
      for (let i = 1; i <= 6; i++) {
        const opt = document.createElement('option');
        opt.value = String(i);
        opt.textContent = tr('aiLevel', { n: i });
        lvSel.appendChild(opt);
      }
      lvSel.value = String(app.globalAiLevel);
    }
    const rc = $('resultCloseBtn');
    if (rc) {
      rc.setAttribute('aria-label', tr('close'));
      rc.setAttribute('title', tr('close'));
    }
    const swGroup = $('helpShellSwatches');
    if (swGroup) {
      swGroup.setAttribute('aria-label', tr('shellTheme'));
      const swKeys = { warm: 'shellWarm', parchment: 'shellParchment', moss: 'shellMoss', stone: 'shellStone', pineDark: 'shellPineDark', walnut: 'shellWalnut' };
      swGroup.querySelectorAll('.shell-swatch').forEach(btn => {
        const k = swKeys[btn.dataset.swatch];
        if (k) { btn.setAttribute('aria-label', tr(k)); btn.title = tr(k); }
      });
    }
    const customInp = $('helpShellColor');
    if (customInp) customInp.setAttribute('aria-label', tr('shellCustom'));
    const customWrap = customInp && customInp.closest('.shell-swatch-custom');
    if (customWrap) customWrap.title = tr('shellCustom');
    const resizer = $('paneResizer');
    if (resizer) resizer.setAttribute('aria-label', tr('resizeSidebar'));
    syncFeedbackLink();
    renderAll();
  }

  function initLanguage() {
    const sel = $('language');
    if (sel) {
      sel.innerHTML = '';
      const autoOpt = document.createElement('option');
      autoOpt.value = 'auto';
      autoOpt.textContent = messages.en.auto;
      sel.appendChild(autoOpt);
      for (const [code, dict] of Object.entries(messages)) {
        const opt = document.createElement('option');
        opt.value = code;
        opt.textContent = dict.name;
        sel.appendChild(opt);
      }
    }
    const qLang = new URLSearchParams(location.search).get('lang');
    const stored = storage.get(LANG_KEY);
    const initial = (qLang && messages[qLang])
      ? qLang
      : (stored && messages[stored])
        ? stored
        : detectLanguage(navigator.languages, navigator.language);
    if (sel) {
      sel.value = stored && messages[stored] ? stored : 'auto';
      sel.addEventListener('change', () => {
        if (sel.value === 'auto') {
          storage.remove(LANG_KEY);
          applyLanguage(detectLanguage(navigator.languages, navigator.language));
        } else {
          storage.set(LANG_KEY, sel.value);
          applyLanguage(sel.value);
        }
        const autoEl = sel.querySelector('option[value="auto"]');
        if (autoEl) autoEl.textContent = tr('auto');
      });
    }
    applyLanguage(initial);
    const autoEl = sel?.querySelector('option[value="auto"]');
    if (autoEl) autoEl.textContent = tr('auto');
  }

  const SHELL_PRESETS = {
    warm: { tone: 'light', bg: '#f4f1e8' },
    parchment: { tone: 'light', bg: '#ded8ca' },
    moss: { tone: 'light', bg: '#d1ddd5' },
    stone: { tone: 'light', bg: '#d7dcd9' },
    pineDark: { tone: 'dark', bg: '#17211d' },
    walnut: { tone: 'dark', bg: '#1e1b18' }
  };
  const SHELL_CUSTOM_VARS = ['--bg', '--surface', '--surface-2', '--line', '--ink', '--muted', '--accent', '--accent-ink', '--danger'];
  function parseHexColor(hex) { const m = /^#?([0-9a-f]{6})$/i.exec(String(hex || '').trim()); if (!m) return null; const v = parseInt(m[1], 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
  function rgbToHex(rgb) { return '#' + rgb.map(n => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join(''); }
  function mixRgb(a, b, ratio) { return [a[0] + (b[0] - a[0]) * ratio, a[1] + (b[1] - a[1]) * ratio, a[2] + (b[2] - a[2]) * ratio]; }
  function relLum(rgb) { const f = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); }; return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]); }
  function contrastRatio(a, b) { const l1 = relLum(a), l2 = relLum(b); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); }
  function applyShellTheme() {
    const root = document.documentElement;
    const theme = app.shellTheme || 'warm';
    const customHex = parseHexColor(app.shellCustomColor) ? app.shellCustomColor : '#e6dfd3';
    for (const v of SHELL_CUSTOM_VARS) root.style.removeProperty(v);
    let metaBg = '#f4f1e8';
    if (theme === 'custom') {
      const bg = parseHexColor(customHex);
      const isDark = relLum(bg) < 0.25;
      const white = [255, 255, 255], black = [0, 0, 0];
      const surface = isDark ? mixRgb(bg, white, 0.065) : mixRgb(bg, white, relLum(bg) > 0.78 ? 0.55 : 0.28);
      const surface2 = isDark ? mixRgb(bg, white, 0.13) : mixRgb(bg, black, 0.075);
      const line = isDark ? mixRgb(bg, white, 0.26) : mixRgb(bg, black, 0.18);
      let ink = isDark ? [237, 244, 240] : [22, 24, 21];
      if (contrastRatio(ink, bg) < 7 || contrastRatio(ink, surface) < 7) ink = contrastRatio(white, bg) >= contrastRatio(black, bg) ? white : black;
      const tone = relLum(ink) > 0.5 ? 'dark' : 'light';
      let muted = mixRgb(ink, surface, 0.28);
      if (contrastRatio(muted, surface) < 4.8) muted = mixRgb(ink, surface, 0.16);
      root.dataset.shell = 'custom';
      root.dataset.themeTone = tone;
      root.style.setProperty('--bg', rgbToHex(bg));
      root.style.setProperty('--surface', rgbToHex(surface));
      root.style.setProperty('--surface-2', rgbToHex(surface2));
      root.style.setProperty('--line', rgbToHex(line));
      root.style.setProperty('--ink', rgbToHex(ink));
      root.style.setProperty('--muted', rgbToHex(muted));
      root.style.setProperty('--accent', tone === 'dark' ? '#83d4ad' : '#254a3c');
      root.style.setProperty('--accent-ink', tone === 'dark' ? '#102019' : '#f7f9f8');
      root.style.setProperty('--danger', tone === 'dark' ? '#ff8a80' : '#a8261c');
      metaBg = rgbToHex(bg);
    } else {
      const preset = SHELL_PRESETS[theme] || SHELL_PRESETS.warm;
      root.dataset.shell = SHELL_PRESETS[theme] ? theme : 'warm';
      root.dataset.themeTone = preset.tone;
      metaBg = preset.bg;
    }
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', metaBg);
    const activeKey = theme === 'custom' ? 'custom' : (SHELL_PRESETS[theme] ? theme : 'warm');
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      const on = btn.dataset.swatch === activeKey;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-checked', String(on));
    });
    const customInp = $('helpShellColor');
    if (customInp) customInp.value = customHex;
    const customWrap = customInp && customInp.closest('.shell-swatch-custom');
    if (customWrap) customWrap.classList.toggle('active', activeKey === 'custom');
  }

  function initSidebarResizer() {
    const resizer = $('paneResizer');
    const shell = document.querySelector('.app-shell');
    if (!resizer || !shell) return;
    const DEFAULT_W = 344;
    const clampW = w => {
      const maxW = Math.max(300, Math.min(640, Math.floor(window.innerWidth * 0.5)));
      return { val: Math.max(300, Math.min(maxW, Math.round(w))), maxW };
    };
    const applyW = (w, doPersist) => {
      const { val, maxW } = clampW(w);
      shell.style.setProperty('--side-w', val + 'px');
      resizer.setAttribute('aria-valuemax', String(maxW));
      resizer.setAttribute('aria-valuenow', String(val));
      if (doPersist) { app.sideWidth = val; persist(); }
    };
    applyW(app.sideWidth != null && Number.isFinite(Number(app.sideWidth)) ? Number(app.sideWidth) : DEFAULT_W, false);
    window.addEventListener('resize', () => {
      if (window.innerWidth >= 960) applyW(app.sideWidth != null && Number.isFinite(Number(app.sideWidth)) ? Number(app.sideWidth) : DEFAULT_W, false);
    });
    let dragging = false;
    resizer.addEventListener('pointerdown', e => {
      if (window.innerWidth < 960) return;
      dragging = true;
      document.body.classList.add('resizing-sidebar');
      try { resizer.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      e.preventDefault();
    });
    resizer.addEventListener('pointermove', e => {
      if (!dragging) return;
      const rect = shell.getBoundingClientRect();
      const raw = document.documentElement.dir === 'rtl' ? (e.clientX - rect.left - 8) : (rect.right - e.clientX - 8);
      applyW(raw, false);
    });
    const endDrag = () => {
      if (!dragging) return;
      dragging = false;
      document.body.classList.remove('resizing-sidebar');
      applyW(Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W, true);
    };
    resizer.addEventListener('pointerup', endDrag);
    resizer.addEventListener('pointercancel', endDrag);
    resizer.addEventListener('dblclick', () => applyW(DEFAULT_W, true));
    resizer.addEventListener('keydown', e => {
      const cur = Number(resizer.getAttribute('aria-valuenow')) || DEFAULT_W;
      const step = e.shiftKey ? 32 : 16;
      const rtl = document.documentElement.dir === 'rtl';
      if (e.key === 'ArrowLeft') { e.preventDefault(); applyW(cur + (rtl ? -step : step), true); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); applyW(cur + (rtl ? step : -step), true); }
      else if (e.key === 'Home') { e.preventDefault(); applyW(300, true); }
      else if (e.key === 'End') { e.preventDefault(); applyW(clampW(9999).maxW, true); }
    });
  }

  function applyAppearance() {
    document.documentElement.dataset.felt = app.felt;
    if ($('feltSelect')) $('feltSelect').value = app.felt;
    if ($('helpFeltSelect')) $('helpFeltSelect').value = app.felt;
    if ($('fourColorToggle')) $('fourColorToggle').checked = app.fourColor;
    if ($('helpFourColor')) $('helpFourColor').checked = app.fourColor;
    if ($('helpAiSpeedSelect')) $('helpAiSpeedSelect').value = app.aiSpeed || 'normal';
    applyShellTheme();
  }

  // ---- Turn & Flow Management ----
  function pushUndoSnapshot() {
    if (!app.game) return;
    app.undoStack.push(C.cloneState(app.game));
    if (app.undoStack.length > 200) app.undoStack.shift();
    app.redoStack.length = 0;
  }

  function startNewMatch(opts) {
    const o = opts || {};
    clearTimers();
    app.activePuzzle = null;
    app.replayActive = false;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    app.undoStack.length = 0;
    app.redoStack.length = 0;
    app.curtainSeat = null;
    app.scoreRecordedForMatch = false;
    app.cryptoVerified = false;
    app.cryptoProofOk = null;
    app.lastProofBundle = null;

    if (o.rules) {
      app.rules = C.normalizeRules(o.rules);
      const ns = ensureSeatArrays(app.rules.numPlayers, app.seatTypes, app.aiLevels);
      app.seatTypes = ns.types;
      app.aiLevels = ns.levels;
    }

    if (app.mode === 'p2p' && app.isHost && app.transport) {
      startP2PRound(true);
      return;
    }

    app.game = C.createMatch({ rules: app.rules, dealer: 0, rng: o.rng });
    syncTurnControl();
    renderAll();
    scheduleNextStep();
  }

  function startNextRound() {
    if (!app.game || app.activePuzzle) {
      startNewMatch();
      return;
    }
    if (app.game.phase === 'match_end') {
      startNewMatch();
      return;
    }
    clearTimers();
    app.replayActive = false;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    app.curtainSeat = null;

    if (app.mode === 'p2p' && app.isHost && app.transport) {
      startP2PRound(false);
      return;
    }

    app.game = C.createNextRound(app.game);
    syncTurnControl();
    renderAll();
    scheduleNextStep();
  }

  function syncTurnControl() {
    const g = app.game;
    if (!g) return;
    if (g.phase !== 'bidding' && g.phase !== 'playing') {
      app.curtainSeat = null;
      return;
    }
    if (app.mode === 'local' && countHumanSeats() >= 2 && app.seatTypes[g.turn] === 'human') {
      if (app.activeHumanSeat !== g.turn) {
        app.curtainSeat = g.turn;
      }
    } else if (app.mode === 'local' && app.seatTypes[g.turn] === 'human') {
      app.activeHumanSeat = g.turn;
      app.curtainSeat = null;
    } else if (app.mode === 'solo') {
      app.activeHumanSeat = 0;
      app.curtainSeat = null;
    }
  }

  function recordMatchStatsIfNeeded() {
    const g = app.game;
    if (!g || g.phase !== 'match_end' || app.scoreRecordedForMatch) return;
    if (g.puzzleId || app.activePuzzle || app.spectating) return;
    app.scoreRecordedForMatch = true;
    const bucket = (app.mode === 'solo' && countHumanSeats() === 1) ? app.stats.solo : app.stats.multi;
    const myIdx = app.mode === 'p2p' ? app.mySeat : 0;
    const myScore = g.matchScores[myIdx] || 0;
    const maxScore = Math.max(...g.matchScores);
    bucket.matches += 1;
    if (myScore === maxScore) bucket.wins += 1;
    if (myScore > bucket.bestScore) bucket.bestScore = myScore;
    bucket.totalScore += myScore;
    persist();
  }

  const AI_SPEED_MS = {
    slow:   { play: 1400, pause: 1300 },
    normal: { play: 900,  pause: 1000 },
    fast:   { play: 450,  pause: 900  }
  };
  function currentSpeedTiming() {
    return AI_SPEED_MS[app.aiSpeed] || AI_SPEED_MS.normal;
  }
  function setAiWaitingFlag(waiting) {
    const felt = document.querySelector('.table-felt');
    if (!felt) return;
    if (waiting) felt.dataset.aiWaiting = '1';
    else delete felt.dataset.aiWaiting;
  }
  function flushPendingPacing() {
    if (app.trickPauseTimer && app.trickPauseRun) {
      const fn = app.trickPauseRun;
      clearTimeout(app.trickPauseTimer);
      app.trickPauseTimer = null;
      app.trickPauseRun = null;
      setAiWaitingFlag(false);
      fn();
      return true;
    }
    if (app.aiTimer && app.aiPendingRun) {
      const fn = app.aiPendingRun;
      clearTimeout(app.aiTimer);
      app.aiTimer = null;
      app.aiPendingRun = null;
      setAiWaitingFlag(false);
      fn();
      return true;
    }
    return false;
  }

  function scheduleNextStep() {
    clearTimeout(app.aiTimer);
    app.aiTimer = null;
    app.aiPendingRun = null;
    setAiWaitingFlag(false);
    const g = app.game;
    if (!g || app.replayActive || app.showingCompleteTrick) return;
    if (g.phase === 'round_end' || g.phase === 'match_end') {
      recordMatchStatsIfNeeded();
      if (app.mode === 'p2p' && app.isHost && app.lastProofBundle) {
        verifyCurrentP2PProof();
      }
      renderAll();
      return;
    }
    if (app.mode === 'p2p' && !app.isHost) return;
    if (app.seatTypes[g.turn] === 'ai') {
      const token = {
        seq: g.seq || 0,
        epoch: g.controllerEpoch || 0,
        appEpoch: app.controllerEpoch,
        roundIndex: g.roundIndex,
        trickNo: g.trickNo,
        turn: g.turn,
        phase: g.phase
      };
      const runMove = () => {
        app.aiTimer = null;
        app.aiPendingRun = null;
        setAiWaitingFlag(false);
        runAiTurn(token);
      };
      app.aiPendingRun = runMove;
      setAiWaitingFlag(true);
      app.aiTimer = setTimeout(runMove, currentSpeedTiming().play);
    }
  }

  function runAiTurn(token) {
    const g = app.game;
    if (!g || app.replayActive || app.showingCompleteTrick) return;
    if (token && (
      (g.seq || 0) !== token.seq ||
      (g.controllerEpoch || 0) !== token.epoch ||
      app.controllerEpoch !== token.appEpoch ||
      g.roundIndex !== token.roundIndex ||
      g.trickNo !== token.trickNo ||
      g.turn !== token.turn ||
      g.phase !== token.phase
    )) return;
    if (app.seatTypes[g.turn] !== 'ai') return;
    const s = g.turn;
    const vs = C.createVisibleState(g, s);
    const lv = getLevelForSeat(s);
    if (g.phase === 'bidding') {
      const bid = AI.chooseBid(vs, lv);
      applyBid(s, bid, true);
    } else if (g.phase === 'playing') {
      const card = AI.chooseCard(vs, lv);
      applyPlay(s, card, true);
    }
  }

  function applyBid(seat, bid, fromAiOrNet, meta) {
    const g = app.game;
    if (!g || g.phase !== 'bidding' || g.turn !== seat) return false;
    const forbidden = C.getForbiddenBid(g, seat);
    if (forbidden !== null && bid === forbidden) return false;

    if (app.mode === 'p2p' && !app.isHost && !fromAiOrNet && app.transport) {
      app.transport.sendTo(app.transport.hostPeerId, {
        type: 'action_bid',
        seat,
        bid,
        seq: g.seq || 0,
        roundIndex: g.roundIndex,
        controllerEpoch: g.controllerEpoch || 0,
        reqId: nextReqId()
      });
      return true;
    }

    if (!fromAiOrNet || (app.mode === 'p2p' && app.isHost && meta?.fromPeerHuman)) pushUndoSnapshot();
    const res = C.applyAction(g, {
      type: 'bid',
      seat,
      bid,
      reqId: meta?.reqId,
      seq: meta?.seq,
      controllerEpoch: meta?.controllerEpoch
    });
    if (!res.ok) return false;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;

    if (app.mode === 'p2p' && app.isHost) {
      broadcastStateSync();
    }

    syncTurnControl();
    renderAll();
    scheduleNextStep();
    return true;
  }

  function applyPlay(seat, card, fromAiOrNet, meta) {
    const g = app.game;
    if (!g || g.phase !== 'playing' || g.turn !== seat) return false;
    const legal = C.getLegalCards(g, seat);
    if (!legal.includes(card)) {
      const ls = C.getLeadSuit(g.currentTrick);
      if (ls >= 0) showToast(tr('needLeadMsg', { s: suitSym(ls) }));
      return false;
    }

    if (app.mode === 'p2p' && !app.isHost && !fromAiOrNet && app.transport) {
      app.transport.sendTo(app.transport.hostPeerId, {
        type: 'action_play',
        seat,
        card,
        seq: g.seq || 0,
        roundIndex: g.roundIndex,
        controllerEpoch: g.controllerEpoch || 0,
        reqId: nextReqId()
      });
      app.selectedCard = null;
      return true;
    }

    if (!fromAiOrNet || (app.mode === 'p2p' && app.isHost && meta?.fromPeerHuman)) pushUndoSnapshot();
    const actRes = C.applyAction(g, {
      type: 'play',
      seat,
      card,
      reqId: meta?.reqId,
      seq: meta?.seq,
      controllerEpoch: meta?.controllerEpoch
    });
    if (!actRes.ok) return false;
    const res = actRes.res;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;

    if (app.mode === 'p2p' && app.isHost) {
      broadcastStateSync();
    }

    if (res.trickCompleted && res.trick) {
      app.showingCompleteTrick = true;
      app.lastCompletedTrick = res.trick;
      renderAll();
      clearTimeout(app.trickPauseTimer);
      const pauseToken = {
        seq: g.seq || 0,
        appEpoch: app.controllerEpoch,
        roundIndex: g.roundIndex,
        trickNo: g.trickNo
      };
      const finishPause = () => {
        app.trickPauseTimer = null;
        app.trickPauseRun = null;
        setAiWaitingFlag(false);
        if (
          !app.game ||
          app.controllerEpoch !== pauseToken.appEpoch ||
          (app.game.seq || 0) !== pauseToken.seq ||
          app.game.roundIndex !== pauseToken.roundIndex ||
          app.game.trickNo !== pauseToken.trickNo
        ) return;
        app.showingCompleteTrick = false;
        app.lastCompletedTrick = null;
        syncTurnControl();
        renderAll();
        scheduleNextStep();
      };
      app.trickPauseRun = finishPause;
      setAiWaitingFlag(true);
      app.trickPauseTimer = setTimeout(finishPause, currentSpeedTiming().pause);
    } else {
      syncTurnControl();
      renderAll();
      scheduleNextStep();
    }
    return true;
  }

  // ---- Undo / Forward Constitution ----
  function handleUndo() {
    if (!app.game || app.spectating) return;
    if (app.mode === 'p2p' && app.transport) {
      if (app.isHost) {
        if (app.undoStack.length === 0) {
          showToast(tr('nothingUndo'));
          return;
        }
        if (app.p2pPeers.size === 0) {
          performUndo();
          broadcastStateSync();
          return;
        }
        app.pendingP2PUndoFromHost = true;
        app.transport.broadcast({ type: 'undo_request', fromSeat: app.mySeat });
        showToast(tr('undoRequestTitle'));
        return;
      }
      if (!app.p2pCanUndo) {
        showToast(tr('nothingUndo'));
        return;
      }
      app.transport.sendTo(app.transport.hostPeerId, { type: 'undo_request', fromSeat: app.mySeat });
      showToast(tr('undoRequestTitle'));
      return;
    }
    if (app.undoStack.length === 0) {
      showToast(tr('nothingUndo'));
      return;
    }
    if (app.mode === 'local' && countHumanSeats() >= 2) {
      const other = app.seatTypes.findIndex((t, i) => t === 'human' && i !== app.activeHumanSeat);
      openUndoConsentDialog(other >= 0 ? other : 0, () => performUndo());
      return;
    }
    performUndo();
  }

  function openUndoConsentDialog(responderSeat, onAccept, onDecline) {
    app.pendingUndoReq = onAccept;
    app.pendingUndoOnDecline = onDecline || null;
    const reqName = (app.mode === 'p2p') ? seatLabel(responderSeat) : seatLabel(app.activeHumanSeat);
    $('undoReqDesc').textContent = tr('undoRequestDesc', { name: reqName });
    $('undoReqDialog').showModal();
  }

  function performUndo() {
    if (app.undoStack.length === 0) return;
    clearTimers();
    const prevSeq = app.game ? (app.game.seq || 0) : 0;
    const prevEpoch = app.game ? (app.game.controllerEpoch || 0) : 0;
    app.redoStack.push(C.cloneState(app.game));
    app.game = app.undoStack.pop();
    app.game.seq = prevSeq + 1;
    app.game.controllerEpoch = prevEpoch;
    app.controllerEpoch += 1;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    app.replayActive = false;
    syncTurnControl();
    renderAll();
    showToast(tr('undoDone'));
  }

  function handleForward() {
    if (!app.game || app.spectating) return;
    if (app.redoStack.length === 0) {
      showToast(tr('nothingForward'));
      return;
    }
    clearTimers();
    const prevSeq = app.game ? (app.game.seq || 0) : 0;
    const prevEpoch = app.game ? (app.game.controllerEpoch || 0) : 0;
    app.undoStack.push(C.cloneState(app.game));
    app.game = app.redoStack.pop();
    app.game.seq = prevSeq + 1;
    app.game.controllerEpoch = prevEpoch;
    app.controllerEpoch += 1;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    syncTurnControl();
    renderAll();
    // Resume only at the live end of solo history. Earlier positions stay paused.
    if (app.mode === 'solo' && !app.redoStack.length && !['round_end','match_end'].includes(app.game.phase)) scheduleNextStep();
    showToast(tr('forwardDone'));
  }

  // ---- Zero-Trust Mental Poker (SRA) + P2P ----
  function startP2PRound(isNewMatch) {
    clearTimers();
    app.undoStack.length = 0;
    app.redoStack.length = 0;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    app.replayActive = false;
    const prevSeq = app.game ? (app.game.seq || 0) : 0;
    const prevEpoch = app.game ? (app.game.controllerEpoch || 0) : 0;
    const r = app.rules;
    const n = r.numPlayers;
    const playerIds = Array.from({ length: n }, (_, i) => 'seat' + i);
    const ladder = (isNewMatch || !app.game) ? C.buildLadder(r) : app.game.ladder;
    const roundIndex = (isNewMatch || !app.game) ? 0 : Math.min(ladder.length - 1, app.game.roundIndex + 1);
    const k = ladder[roundIndex];
    const dealer = (isNewMatch || !app.game) ? 0 : C.nextSeat(app.game.dealer, n);
    const scores = (isNewMatch || !app.game) ? new Array(n).fill(0) : app.game.matchScores.slice();

    // Run 257-bit SRA protocol: Mode A private hands + Mode B public trump flip
    const proto = MP.runFullProtocol(playerIds, { deckSize: 52, handSize: k });
    const handsMap = proto.dealHands();
    const hands = playerIds.map(pid => handsMap[pid]);
    const flipped = k * n < 52 ? proto.flipNextPublicCard() : null;
    const trumpCard = flipped ? flipped.card : null;

    const proof = proto.buildProofBundle();
    const verifyRes = MP.verifyProofBundle(proof);
    app.lastProofBundle = proof;
    app.cryptoVerified = true;
    app.cryptoProofOk = verifyRes.ok;

    // Assign game AFTER verification flag is computed
    app.game = C.createRound({
      rules: r,
      ladder,
      roundIndex,
      k,
      dealer,
      matchScores: scores,
      hands,
      trumpCard,
      seq: prevSeq + 1,
      controllerEpoch: isNewMatch ? prevEpoch + 1 : prevEpoch
    });
    app.game.cryptoProofOk = verifyRes.ok;
    app.scoreRecordedForMatch = false;
    app.controllerEpoch += 1;

    broadcastStateSync();
    syncTurnControl();
    renderAll();
    scheduleNextStep();
  }

  function verifyCurrentP2PProof() {
    if (!app.lastProofBundle) return;
    const res = MP.verifyProofBundle(app.lastProofBundle);
    app.cryptoVerified = true;
    app.cryptoProofOk = res.ok;
    if (app.game) app.game.cryptoProofOk = res.ok;
  }

  function makeSanitizedStateFor(seat, isSpectator) {
    const g = app.game;
    if (!g) return null;
    const st = C.sanitizeStateForPlayer(g, isSpectator ? -1 : seat);
    if (!st) return null;
    st.roomCode = app.roomCode;
    st.spectatorCount = app.spectatorCount;
    st.canUndo = !isSpectator && app.undoStack.length > 0;
    return st;
  }

  function broadcastStateSync() {
    if (!app.transport || !app.isHost || !app.game) return;
    const syncSeq = ++app.hostSyncSeq;
    for (const [pid, seat] of app.p2pPeers) {
      app.transport.sendTo(pid, { type: 'state_sync', syncSeq, yourSeat: seat, state: makeSanitizedStateFor(seat, false) });
    }
    app.transport.broadcast({ type: 'state_sync', syncSeq, yourSeat: -1, state: makeSanitizedStateFor(-1, true) }, 'spectator');
  }

  function applyIncomingStateSync(msg) {
    if (!msg || !msg.state || typeof msg.state !== 'object') return;
    if (typeof msg.syncSeq === 'number' && Number.isFinite(msg.syncSeq)) {
      if (msg.syncSeq <= app.p2pSyncedSeq) return;
      app.p2pSyncedSeq = msg.syncSeq;
    }
    const raw = msg.state;
    const rules = C.normalizeRules(raw.rules || C.DEFAULT_RULES);
    const n = rules.numPlayers;
    // Defensive Array.isArray checks for hidden arrays
    const incomingHands = Array.isArray(raw.hands)
      ? raw.hands.map(h => Array.isArray(h) ? h.slice() : [])
      : Array.from({ length: n }, () => []);
    const incomingCounts = Array.isArray(raw.handCounts)
      ? raw.handCounts.slice()
      : incomingHands.map(h => h.length);
    const incomingBids = Array.isArray(raw.bids) ? raw.bids.slice() : new Array(n).fill(null);
    const incomingWon = Array.isArray(raw.tricksWon) ? raw.tricksWon.slice() : new Array(n).fill(0);
    const incomingScores = Array.isArray(raw.matchScores) ? raw.matchScores.slice() : new Array(n).fill(0);
    const incomingStart = Array.isArray(raw.startMatchScores) ? raw.startMatchScores.slice() : incomingScores.slice();

    if (Number.isInteger(msg.yourSeat) && msg.yourSeat >= 0) {
      app.mySeat = msg.yourSeat;
      app.spectating = false;
    } else if (app.spectating) {
      app.mySeat = -1;
    }
    app.rules = rules;
    app.cryptoProofOk = raw.cryptoProofOk;
    app.cryptoVerified = raw.cryptoProofOk !== null && raw.cryptoProofOk !== undefined;
    app.spectatorCount = Number(raw.spectatorCount) || 0;
    app.p2pCanUndo = Boolean(raw.canUndo);
    app.game = {
      rules,
      numPlayers: n,
      ladder: Array.isArray(raw.ladder) ? raw.ladder.slice() : C.buildLadder(rules),
      roundIndex: Number(raw.roundIndex) || 0,
      k: Number(raw.k) || 1,
      dealer: Number(raw.dealer) || 0,
      matchScores: incomingScores,
      startMatchScores: incomingStart,
      hands: incomingHands,
      initialHands: incomingHands.map(h => h.slice()),
      handCounts: incomingCounts,
      trumpCard: raw.trumpCard === undefined ? null : raw.trumpCard,
      trumpSuit: raw.trumpSuit === undefined ? -1 : raw.trumpSuit,
      bids: incomingBids,
      tricksWon: incomingWon,
      trickNo: Number(raw.trickNo) || 1,
      leader: Number(raw.leader) || 0,
      turn: Number(raw.turn) || 0,
      phase: raw.phase || 'bidding',
      currentTrick: Array.isArray(raw.currentTrick) ? raw.currentTrick.slice() : [],
      completedTricks: Array.isArray(raw.completedTricks) ? raw.completedTricks.slice() : [],
      lastRoundScore: Array.isArray(raw.lastRoundScore) ? raw.lastRoundScore.slice() : null,
      finalStandings: Array.isArray(raw.finalStandings) ? raw.finalStandings.slice() : null,
      actionLog: [],
      puzzleId: null,
      cryptoProofOk: raw.cryptoProofOk,
      blindRevealed: Boolean(raw.blindRevealed),
      seq: Number.isInteger(raw.seq) ? raw.seq : 0,
      controllerEpoch: Number.isInteger(raw.controllerEpoch) ? raw.controllerEpoch : 0,
      seenReqIds: []
    };
    renderAll();
  }

  function closeTransport() {
    clearTimers();
    app.pendingUndoReq = null;
    app.pendingUndoOnDecline = null;
    app.pendingP2PUndoFromHost = false;
    app.p2pCanUndo = false;
    app.controllerEpoch += 1;
    for (const [, t] of app.reconnectTimers) clearTimeout(t);
    app.reconnectTimers.clear();
    if (app.transport) {
      app.transport.close();
      app.transport = null;
    }
    app.p2pPeers.clear();
    app.roomCode = '';
    app.isHost = false;
    app.mySeat = 0;
    app.spectating = false;
    app.spectatorCount = 0;
    app.p2pSyncedSeq = -1;
    app.hostSyncSeq = 0;
    app.lastProofBundle = null;
    app.cryptoVerified = false;
    app.cryptoProofOk = null;
  }

  function startP2PSession({ isHost, roomCode, role, transportMode }) {
    if (!P2P) {
      showToast('Online P2P unavailable offline');
      return;
    }
    closeTransport();
    app.mode = 'p2p';
    app.isHost = Boolean(isHost);
    app.spectating = role === 'spectator';
    app.mySeat = isHost ? 0 : (role === 'spectator' ? -1 : 1);
    const sessionRoom = normRoom(roomCode) || P2P.genRoomCode();
    app.roomCode = sessionRoom;

    app.transport = new P2P.PeerTransport({
      mode: transportMode || $('p2pTransportSelect')?.value || 'webrtc',
      roomCode: sessionRoom,
      isHost: app.isHost,
      role: role || 'player',
      onStatus: (status, info) => {
        if (status === 'ready') {
          app.roomCode = info;
          if (app.isHost) {
            showToast(tr('roomCreated', { r: info }));
            startP2PRound(true);
          }
          renderP2PLobby();
        } else if (status === 'rejected' && info === 'spectator_full') {
          showToast(tr('spectatorFull'));
        }
      },
      onPeerJoin: (peerId, peerRole) => {
        if (!app.isHost) return;
        if (peerRole === 'spectator') {
          app.spectatorCount = app.transport.spectatorIds.size;
          app.transport.sendTo(peerId, { type: 'state_sync', syncSeq: ++app.hostSyncSeq, yourSeat: -1, state: makeSanitizedStateFor(-1, true) });
          renderP2PLobby();
          return;
        }
        // Assign first available seat (1..numPlayers-1)
        const taken = new Set(app.p2pPeers.values());
        let seat = -1;
        for (let s = 1; s < app.rules.numPlayers; s++) {
          if (!taken.has(s)) { seat = s; break; }
        }
        if (seat < 0) {
          app.transport.sendTo(peerId, { type: '_rejected', reason: 'room_full' });
          return;
        }
        if (app.reconnectTimers.has(seat)) {
          clearTimeout(app.reconnectTimers.get(seat));
          app.reconnectTimers.delete(seat);
        }
        app.p2pPeers.set(peerId, seat);
        app.seatTypes[seat] = 'human';
        app.controllerEpoch += 1;
        if (app.game) C.bumpControllerEpoch(app.game);
        broadcastStateSync();
        renderAll();
      },
      onPeerLeave: (peerId, reason) => {
        if (!app.isHost) return;
        const seat = app.p2pPeers.get(peerId);
        app.p2pPeers.delete(peerId);
        app.spectatorCount = app.transport ? app.transport.spectatorIds.size : 0;
        if (seat !== undefined) {
          if (app.reconnectTimers.has(seat)) {
            clearTimeout(app.reconnectTimers.get(seat));
            app.reconnectTimers.delete(seat);
          }
          app.controllerEpoch += 1;
          if (reason === 'voluntary') {
            app.seatTypes[seat] = 'ai';
            if (app.game) C.bumpControllerEpoch(app.game);
            showToast(tr('peerHandover'));
            broadcastStateSync();
            scheduleNextStep();
          } else {
            showToast(tr('peerDisconnected'));
            const timer = setTimeout(() => {
              app.reconnectTimers.delete(seat);
              if (!app.isHost || app.mode !== 'p2p' || app.roomCode !== sessionRoom) return;
              app.seatTypes[seat] = 'ai';
              app.controllerEpoch += 1;
              if (app.game) C.bumpControllerEpoch(app.game);
              showToast(tr('peerTimeout'));
              broadcastStateSync();
              renderAll();
              scheduleNextStep();
            }, P2P.RECONNECT_WINDOW_MS);
            app.reconnectTimers.set(seat, timer);
          }
        }
        renderP2PLobby();
      },
      onMessage: (msg, fromPeer) => {
        if (msg.type === 'state_sync') {
          applyIncomingStateSync(msg);
          return;
        }
        if (app.isHost) {
          const senderSeat = app.p2pPeers.get(fromPeer);
          if (msg.type === 'action_bid' && Number.isInteger(senderSeat) && senderSeat === msg.seat) {
            if (msg.roundIndex !== undefined && app.game && msg.roundIndex !== app.game.roundIndex) return;
            applyBid(msg.seat, msg.bid, true, Object.assign({}, msg, { fromPeerHuman: true }));
          } else if (msg.type === 'action_play' && Number.isInteger(senderSeat) && senderSeat === msg.seat) {
            if (msg.roundIndex !== undefined && app.game && msg.roundIndex !== app.game.roundIndex) return;
            applyPlay(msg.seat, msg.card, true, Object.assign({}, msg, { fromPeerHuman: true }));
          } else if (msg.type === 'undo_request' && Number.isInteger(senderSeat)) {
            if (app.undoStack.length === 0) {
              app.transport.sendTo(fromPeer, { type: 'undo_decline', seat: 0 });
              return;
            }
            openUndoConsentDialog(
              senderSeat,
              () => {
                performUndo();
                broadcastStateSync();
              },
              () => {
                if (app.transport) app.transport.sendTo(fromPeer, { type: 'undo_decline', seat: 0 });
              }
            );
          } else if (msg.type === 'undo_accept' && Number.isInteger(senderSeat)) {
            if (app.pendingP2PUndoFromHost && app.undoStack.length > 0) {
              app.pendingP2PUndoFromHost = false;
              performUndo();
              broadcastStateSync();
            }
          } else if (msg.type === 'undo_decline' && Number.isInteger(senderSeat)) {
            app.pendingP2PUndoFromHost = false;
            showToast(tr('undoDeclined'));
          } else if (msg.type === 'handover_to_ai' && Number.isInteger(senderSeat)) {
            app.seatTypes[senderSeat] = 'ai';
            app.controllerEpoch += 1;
            if (app.game) C.bumpControllerEpoch(app.game);
            showToast(tr('peerHandover'));
            broadcastStateSync();
            scheduleNextStep();
          }
        } else if (msg.type === 'undo_request' && !app.spectating) {
          openUndoConsentDialog(
            Number.isInteger(msg.fromSeat) ? msg.fromSeat : 0,
            () => {
              if (app.transport) app.transport.sendTo(app.transport.hostPeerId, { type: 'undo_accept', seat: app.mySeat });
            },
            () => {
              if (app.transport) app.transport.sendTo(app.transport.hostPeerId, { type: 'undo_decline', seat: app.mySeat });
            }
          );
        } else if (msg.type === 'undo_decline' && !app.spectating) {
          showToast(tr('undoDeclined'));
        }
      }
    });
    app.transport.start();
    renderAll();
  }

  // ---- Rendering ----
  function renderCardBackSVG() {
    return PC.renderCardSVG(-1, { faceDown: true });
  }

  function renderTopMeta() {
    const g = app.game;
    if (!g) return;
    $('modeBadge').textContent = app.activePuzzle ? tr('modePuzzle') :
      app.spectating ? tr('modeSpectate') :
      app.mode === 'p2p' ? tr('modeP2P') :
      app.mode === 'local' ? tr('modeLocal') : tr('modeSolo');

    $('roundTag').textContent = tr('roundStatus', { r: g.roundIndex + 1, t: g.ladder.length, k: g.k });
    const tEl = $('trumpTag');
    if (g.trumpSuit >= 0) {
      tEl.textContent = tr('trumpPrefix', { s: suitSym(g.trumpSuit) });
    } else {
      tEl.textContent = tr('trumpNT');
    }

    const { total, count } = C.sumBidsPlaced(g.bids);
    const bsEl = $('bidSumTag');
    bsEl.classList.remove('over', 'under');
    if (count === g.numPlayers) {
      const diff = total - g.k;
      if (diff > 0) { bsEl.textContent = tr('bidSumOver', { b: total, k: g.k, d: diff }); bsEl.classList.add('over'); }
      else if (diff < 0) { bsEl.textContent = tr('bidSumUnder', { b: total, k: g.k, d: diff }); bsEl.classList.add('under'); }
      else { bsEl.textContent = tr('bidSumEven', { b: total, k: g.k }); }
    } else {
      bsEl.textContent = tr('bidSumPending', { b: total, k: g.k });
    }
    $('ruleTag').textContent = formatRuleBadge();

    const cb = $('cryptoBadge');
    if (app.mode === 'p2p') {
      cb.hidden = false;
      cb.textContent = app.cryptoProofOk === true ? tr('cryptoVerifiedOk') :
        app.cryptoProofOk === false ? tr('cryptoVerifiedFail') : tr('cryptoPending');
    } else {
      cb.hidden = true;
    }

    const hb = $('hostAiBadge');
    if (app.mode === 'p2p' && app.seatTypes.includes('ai')) {
      hb.hidden = false;
      hb.textContent = tr('hostAiLabel');
    } else {
      hb.hidden = true;
    }

    $('scoringTag').textContent = g.rules.scoringMode === 'squared' ? '10+bid²' :
      g.rules.scoringMode === 'penalty' ? '10+b / -2×' : '10+bid';
    $('scoreScopeNote').textContent = (app.mode === 'solo' && countHumanSeats() === 1) ? tr('scoreSolo') : tr('scoreMulti');
  }

  function renderSeats() {
    const g = app.game;
    if (!g) return;
    const vs = viewerSeat();
    const blindBid = C.isBlindBiddingRound(g);
    const voids = C.computeVoidSuits(g.completedTricks, g.currentTrick, g.numPlayers);

    // Self seat (seat 0 or viewer)
    const selfSeat = vs >= 0 ? vs : 0;
    const selfBid = g.bids[selfSeat];
    const selfWon = g.tricksWon[selfSeat] || 0;
    $('seat0').classList.toggle('active-turn', (g.phase === 'bidding' || g.phase === 'playing') && g.turn === selfSeat);
    $('seat0Name').textContent = seatLabel(selfSeat);
    $('seat0Role').textContent = isHumanSeat(selfSeat) ? tr('roleHuman') : tr('roleAI') + ' ' + tr('aiLevel', { n: getLevelForSeat(selfSeat) });
    const s0b = $('seat0Bid');
    s0b.textContent = `${selfWon}/${selfBid === null ? '-' : selfBid}`;
    s0b.classList.remove('exact', 'bust');
    if (selfBid !== null) {
      if (selfWon === selfBid && g.phase !== 'bidding') s0b.classList.add('exact');
      else if (selfWon > selfBid) s0b.classList.add('bust');
    }
    $('seat0Score').textContent = `${g.matchScores[selfSeat] || 0}`;
    const s0Badges = $('seat0Badges');
    s0Badges.replaceChildren();
    if (g.dealer === selfSeat) s0Badges.appendChild(makeBadge(tr('dealerBadge'), 'dealer'));
    for (let st = 0; st < 4; st++) {
      if (voids[selfSeat][st]) s0Badges.appendChild(makeBadge('✕' + suitSym(st), 'void'));
    }

    // Opponents zone (all seats except selfSeat)
    const oppZone = $('opponentsZone');
    oppZone.replaceChildren();
    const oppSeats = [];
    for (let off = 1; off < g.numPlayers; off++) oppSeats.push((selfSeat + off) % g.numPlayers);
    oppZone.dataset.count = String(oppSeats.length);

    for (const s of oppSeats) {
      const box = document.createElement('div');
      box.className = 'seat' + ((g.phase === 'bidding' || g.phase === 'playing') && g.turn === s ? ' active-turn' : '');
      const chip = document.createElement('div');
      chip.className = 'seat-chip';
      const nm = document.createElement('span');
      nm.className = 'seat-name';
      nm.textContent = seatLabel(s);
      const rl = document.createElement('span');
      rl.className = 'seat-role';
      rl.textContent = app.seatTypes[s] === 'human' ? tr('roleHuman') : tr('roleAI');
      const bd = document.createElement('span');
      const bVal = g.bids[s];
      const wVal = g.tricksWon[s] || 0;
      bd.className = 'seat-bid' + (bVal !== null && wVal === bVal && g.phase !== 'bidding' ? ' exact' : (bVal !== null && wVal > bVal ? ' bust' : ''));
      bd.dir = 'ltr';
      bd.textContent = `${wVal}/${bVal === null ? '-' : bVal}`;
      const sc = document.createElement('span');
      sc.className = 'seat-score';
      sc.dir = 'ltr';
      sc.textContent = String(g.matchScores[s] || 0);
      chip.append(nm, rl, bd, sc);
      box.appendChild(chip);

      const badges = document.createElement('div');
      badges.className = 'seat-badges';
      if (g.dealer === s) badges.appendChild(makeBadge(tr('dealerBadge'), 'dealer'));
      if (blindBid && g.hands[s]?.[0] >= 0) badges.appendChild(makeBadge(tr('blindTag'), 'blind'));
      for (let st = 0; st < 4; st++) {
        if (voids[s][st]) badges.appendChild(makeBadge('✕' + suitSym(st), 'void'));
      }
      box.appendChild(badges);

      const backs = document.createElement('div');
      backs.className = 'seat-backs';
      if (blindBid && g.hands[s]?.[0] >= 0 && !app.spectating && app.curtainSeat === null) {
        const cardWrap = document.createElement('span');
        cardWrap.className = 'seat-blind-card pcard-wrap';
        cardWrap.innerHTML = PC.renderCardSVG(g.hands[s][0], { fourColor: app.fourColor });
        backs.appendChild(cardWrap);
      } else {
        const cnt = C.handCountOf(g, s);
        const show = Math.min(cnt, 7);
        for (let i = 0; i < show; i++) {
          const sp = document.createElement('span');
          sp.className = 'pcard-mini-back';
          backs.appendChild(sp);
        }
      }
      box.appendChild(backs);
      oppZone.appendChild(box);
    }
  }

  function makeBadge(text, cls) {
    const sp = document.createElement('span');
    sp.className = 's-badge ' + cls;
    sp.textContent = text;
    return sp;
  }

  function renderCenterArena() {
    const g = app.game;
    if (!g) return;
    const tb = $('turnBanner');
    if (app.showingCompleteTrick && app.lastCompletedTrick) {
      tb.textContent = tr('trickWin', { name: seatLabel(app.lastCompletedTrick.winner) });
    } else if (g.phase === 'bidding') {
      tb.textContent = isMyTurn() ? tr('yourTurnBid') : tr('waitingFor', { name: seatLabel(g.turn) });
    } else if (g.phase === 'playing') {
      tb.textContent = isMyTurn() ? tr('yourTurnPlay') : tr('waitingFor', { name: seatLabel(g.turn) });
    } else {
      tb.textContent = g.phase === 'match_end' ? tr('matchComplete') : tr('roundComplete', { r: g.roundIndex + 1, t: g.ladder.length });
    }

    const tcBox = $('trumpCardBox');
    tcBox.replaceChildren();
    if (g.trumpCard !== null && g.trumpCard >= 0) {
      const mini = document.createElement('span');
      mini.className = 'trump-card-mini';
      mini.innerHTML = PC.renderCardSVG(g.trumpCard, { fourColor: app.fourColor });
      const lbl = document.createElement('span');
      lbl.textContent = tr('trumpPrefix', { s: suitSym(g.trumpSuit) });
      tcBox.append(mini, lbl);
    } else {
      tcBox.textContent = tr('trumpNT');
    }

    const arena = $('trickArena');
    arena.replaceChildren();
    const displayPlays = app.showingCompleteTrick && app.lastCompletedTrick
      ? app.lastCompletedTrick.plays
      : g.currentTrick;
    const winSeat = app.showingCompleteTrick && app.lastCompletedTrick
      ? app.lastCompletedTrick.winner
      : (displayPlays.length ? C.getTrickWinner(displayPlays, g.trumpSuit)?.seat : -1);

    if (displayPlays.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'trick-empty-hint';
      empty.textContent = g.phase === 'bidding' ? tr('chooseBid') : '—';
      arena.appendChild(empty);
    } else {
      for (const play of displayPlays) {
        const slot = document.createElement('div');
        slot.className = 'trick-play-slot' + (play.seat === winSeat ? ' winner' : '');
        const card = document.createElement('div');
        card.className = 'trick-play-card pcard-wrap';
        card.innerHTML = PC.renderCardSVG(play.card, { fourColor: app.fourColor });
        const name = document.createElement('span');
        name.className = 'trick-play-label';
        name.textContent = seatLabel(play.seat);
        slot.append(card, name);
        arena.appendChild(slot);
      }
    }

    const cm = $('centerMeta');
    if (g.phase === 'playing' && g.currentTrick.length > 0) {
      const ls = C.getLeadSuit(g.currentTrick);
      cm.textContent = tr('mustFollowSuit') + ': ' + suitSym(ls);
    } else if (g.phase === 'bidding' && C.isBlindBiddingRound(g)) {
      cm.textContent = tr('blindForeheadNote');
    } else {
      cm.textContent = '';
    }

    const pb = $('puzzleBanner');
    if (app.activePuzzle) {
      pb.hidden = false;
      $('puzzleTitle').textContent = tr('puzzleBannerPrefix') + tr(app.activePuzzle.titleKey);
    } else {
      pb.hidden = true;
    }
  }

  function renderBidPanel() {
    const g = app.game;
    const panel = $('bidPanel');
    if (!g || g.phase !== 'bidding' || !isMyTurn() || app.curtainSeat !== null) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;
    const forbidden = C.getForbiddenBid(g, g.turn);
    const sub = $('bidSubInfo');
    if (forbidden !== null) {
      sub.textContent = tr('hookForbiddenNote', { b: forbidden, k: g.k });
    } else if (C.isBlindBiddingRound(g)) {
      sub.textContent = tr('blindForeheadNote');
    } else {
      sub.textContent = '';
    }

    const grid = $('bidButtons');
    grid.replaceChildren();
    const recBid = (app.evalOn && evalAllowedForSeat(g.turn) && app.lastEval?.type === 'bid')
      ? app.lastEval.data.bestBid
      : app.hintBid;

    for (let b = 0; b <= g.k; b++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const banned = forbidden !== null && b === forbidden;
      btn.className = 'bid-btn' + (banned ? ' hook-banned' : '') + (!banned && b === recBid ? ' rec' : '');
      btn.dataset.bid = String(b);
      btn.disabled = banned;
      btn.textContent = String(b);
      if (banned) {
        const sm = document.createElement('small');
        sm.textContent = tr('hookTag');
        btn.appendChild(sm);
      }
      btn.addEventListener('click', () => applyBid(g.turn, b, false));
      grid.appendChild(btn);
    }
  }

  function renderHand() {
    const g = app.game;
    const curtain = $('passCurtain');
    const handEl = $('playerHand');
    handEl.replaceChildren();

    // Always sync #passCurtain BEFORE any early return
    if (app.curtainSeat !== null && app.mode === 'local' && g && (g.phase === 'bidding' || g.phase === 'playing')) {
      curtain.hidden = false;
      $('curtainTitle').textContent = tr('passTitle');
      $('curtainDesc').textContent = tr('passDesc', { name: seatLabel(app.curtainSeat) });
      // Also hide sensitive tracker cells while curtain is up
      $('deckMatrix')?.replaceChildren();
      return;
    }
    curtain.hidden = true;

    if (!g) return;
    const vs = viewerSeat();
    if (vs < 0) return; // Spectator never sees private hands

    if (C.isBlindBiddingRound(g)) {
      const wrap = document.createElement('div');
      wrap.className = 'blind-hand-wrap';
      const back = document.createElement('div');
      back.className = 'blind-hand-card pcard-wrap';
      back.innerHTML = renderCardBackSVG();
      const lbl = document.createElement('span');
      lbl.textContent = tr('blindCardBack');
      wrap.append(back, lbl);
      handEl.appendChild(wrap);
      return;
    }

    const cards = C.sortHand(g.hands[vs] || [], app.sortMode, g.trumpSuit);
    handEl.dataset.count = String(cards.length);
    const legalSet = (g.phase === 'playing' && isMyTurn()) ? new Set(C.getLegalCards(g, vs)) : new Set(cards);
    const hintTarget = app.hintCard !== null ? app.hintCard : (app.evalOn && evalAllowedForSeat(vs) && app.lastEval?.type === 'play' ? app.lastEval.data.bestCard : null);

    for (const c of cards) {
      if (c < 0) {
        const div = document.createElement('div');
        div.className = 'blind-hand-card pcard-wrap';
        div.innerHTML = renderCardBackSVG();
        handEl.appendChild(div);
        continue;
      }
      const btn = document.createElement('button');
      btn.type = 'button';
      const isLegal = legalSet.has(c);
      btn.className = 'card-btn' +
        (app.selectedCard === c ? ' selected' : '') +
        (!isLegal ? ' illegal' : '') +
        (hintTarget === c ? ' hinted' : '');
      btn.dataset.card = String(c);
      btn.setAttribute('aria-label', PC.cardLabel(c));
      btn.innerHTML = PC.renderCardSVG(c, { selected: app.selectedCard === c, hinted: hintTarget === c, fourColor: app.fourColor });
      if (g.trumpSuit >= 0 && PC.suitOf(c) === g.trumpSuit) {
        const pip = document.createElement('span');
        pip.className = 'sp-pip';
        pip.textContent = '★';
        btn.appendChild(pip);
      }
      btn.addEventListener('click', () => {
        if (g.phase !== 'playing' || !isMyTurn()) {
          showToast(tr('waitingFor', { name: seatLabel(g.turn) }));
          return;
        }
        if (!legalSet.has(c)) {
          showToast(tr('needLeadMsg', { s: suitSym(C.getLeadSuit(g.currentTrick)) }));
          return;
        }
        if (app.selectedCard === c) {
          applyPlay(g.turn, c, false);
          return;
        }
        app.selectedCard = c;
        renderHand();
        renderActionButtons();
      });
      handEl.appendChild(btn);
    }
  }

  function renderActionButtons() {
    const g = app.game;
    // Update shared toolbar buttons BEFORE any early return
    const canUndo = ((app.mode === 'p2p' && !app.isHost) ? app.p2pCanUndo : app.undoStack.length > 0) && !app.spectating;
    const canRedo = app.redoStack.length > 0 && !app.spectating;
    for (const id of ['undoBtn', 'mUndoBtn']) if ($(id)) $(id).disabled = !canUndo;
    for (const id of ['redoBtn', 'mRedoBtn']) if ($(id)) $(id).disabled = !canRedo;
    for (const id of ['evalToggleBtn', 'mEvalBtn']) {
      const btn = $(id);
      if (btn) btn.setAttribute('aria-pressed', String(app.evalOn));
    }

    const actionsRow = $('handActions');
    const playBtn = $('actionBtn');
    const hintBtn = $('hintBtn');
    const bidHintBtn = $('bidHintBtn');
    const clearBtn = $('clearSelBtn');
    const sortBtn = $('sortBtn');
    if (sortBtn) sortBtn.textContent = app.sortMode === 'suit' ? tr('sortSuit') : tr('sortRank');

    if (!g) {
      if (actionsRow) actionsRow.hidden = false;
      playBtn.disabled = true;
      hintBtn.disabled = true;
      if (bidHintBtn) bidHintBtn.disabled = true;
      if (clearBtn) clearBtn.disabled = true;
      return;
    }

    const myTurn = isMyTurn();
    if (g.phase === 'round_end' || g.phase === 'match_end') {
      if (actionsRow) actionsRow.hidden = false;
      playBtn.disabled = false;
      playBtn.textContent = g.phase === 'match_end' ? tr('newMatch') : tr('nextRound');
      hintBtn.disabled = true;
      if (bidHintBtn) bidHintBtn.disabled = true;
      if (clearBtn) clearBtn.disabled = true;
      return;
    }

    // Phase-aware action bar: during bidding let #bidPanel own the bottom focus
    const hideForBidding = myTurn && g.phase === 'bidding' && app.curtainSeat === null;
    if (actionsRow) actionsRow.hidden = hideForBidding;

    playBtn.textContent = tr('play');
    playBtn.disabled = !(myTurn && g.phase === 'playing' && app.selectedCard !== null);
    const hintOk = myTurn && (g.phase === 'bidding' || g.phase === 'playing');
    hintBtn.disabled = !hintOk;
    if (bidHintBtn) bidHintBtn.disabled = !(myTurn && g.phase === 'bidding');
    if (clearBtn) clearBtn.disabled = app.selectedCard === null;

    const ph = $('phaseHint');
    if (ph) {
      ph.textContent = app.selectedCard !== null ? PC.cardLabel(app.selectedCard) : '';
    }
  }

  function renderScoreboard() {
    const g = app.game;
    const grid = $('scoreboardGrid');
    grid.replaceChildren();
    if (!g) return;
    const maxScore = Math.max(...g.matchScores);
    for (let s = 0; s < g.numPlayers; s++) {
      const row = document.createElement('div');
      row.className = 'sb-row' + (g.matchScores[s] === maxScore && maxScore > 0 ? ' is-leader' : '');
      const nm = document.createElement('span');
      nm.className = 'sb-name';
      nm.textContent = seatLabel(s);
      const pts = document.createElement('span');
      const v = g.matchScores[s] || 0;
      pts.className = 'sb-pts' + (v < 0 ? ' neg' : '');
      pts.dir = 'ltr';
      pts.textContent = String(v);
      row.append(nm, pts);
      grid.appendChild(row);
    }
    const statsEl = $('scoreStatsLine');
    if (statsEl) {
      const bucket = (app.mode === 'solo' && countHumanSeats() === 1) ? app.stats.solo : app.stats.multi;
      statsEl.textContent = tr('statsSummary', { w: bucket.wins || 0, m: bucket.matches || 0, b: bucket.bestScore || 0 });
    }
  }

  function renderTracker() {
    const g = app.game;
    const dm = $('deckMatrix');
    const vm = $('voidMatrix');
    const bp = $('bidProgressList');
    const banner = $('trackerBidStatus');
    if (!g || app.curtainSeat !== null) {
      dm.replaceChildren();
      vm.replaceChildren();
      bp.replaceChildren();
      banner.textContent = '';
      return;
    }

    const { total, count } = C.sumBidsPlaced(g.bids);
    banner.className = 'tracker-bid-banner';
    if (count === g.numPlayers) {
      const diff = total - g.k;
      if (diff > 0) {
        banner.classList.add('over');
        banner.textContent = tr('trackerStateOver', { d: diff });
      } else if (diff < 0) {
        banner.classList.add('under');
        banner.textContent = tr('trackerStateUnder', { d: diff });
      } else {
        banner.textContent = tr('trackerStateEven', { b: total, k: g.k });
      }
    } else {
      banner.textContent = tr('bidSumPending', { b: total, k: g.k });
    }

    const vs = viewerSeat();
    const blindBid = C.isBlindBiddingRound(g);
    const played = new Set(C.computePlayedCards(g.completedTricks, g.currentTrick));
    const mine = new Set((!blindBid && vs >= 0 && Array.isArray(g.hands[vs])) ? g.hands[vs].filter(c => c >= 0) : []);
    // In blind 1-card bidding, visible opponent cards are known public!
    const oppVisible = new Set();
    if (blindBid && vs >= 0) {
      for (let s = 0; s < g.numPlayers; s++) {
        if (s !== vs && g.hands[s]?.[0] >= 0) oppVisible.add(g.hands[s][0]);
      }
    }
    const lgOpp = $('lgOppItem');
    if (lgOpp) lgOpp.hidden = oppVisible.size === 0;
    const trumpFlip = (g.trumpCard !== null && g.trumpCard >= 0) ? g.trumpCard : -1;
    const hasFlip = trumpFlip >= 0 ? 1 : 0;
    const unseenCount = Math.max(0, 52 - played.size - mine.size - oppVisible.size - (hasFlip && !played.has(trumpFlip) && !mine.has(trumpFlip) && !oppVisible.has(trumpFlip) ? 1 : 0));

    $('trackerSummary').textContent = vs >= 0
      ? tr('trackerStats', { p: played.size, m: mine.size, f: hasFlip, u: unseenCount })
      : tr('trackerStatsPublic', { p: played.size, u: Math.max(0, 52 - played.size - hasFlip) });

    // Order suits with active Trump pinned at the TOP ROW!
    const suitOrder = [3, 2, 1, 0];
    if (g.trumpSuit >= 0) {
      const idx = suitOrder.indexOf(g.trumpSuit);
      if (idx > 0) {
        suitOrder.splice(idx, 1);
        suitOrder.unshift(g.trumpSuit);
      }
    }

    dm.replaceChildren();
    const corner = document.createElement('div');
    corner.className = 'dm-head';
    dm.appendChild(corner);
    const ranksDesc = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
    const faceIdxDesc = [0, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
    for (const rStr of ranksDesc) {
      const hd = document.createElement('div');
      hd.className = 'dm-head';
      hd.textContent = rStr;
      dm.appendChild(hd);
    }

    for (const s of suitOrder) {
      const isTrump = s === g.trumpSuit;
      const sh = document.createElement('div');
      sh.className = 'dm-suit' + (isTrump ? ' trump-row' : '');
      sh.style.color = trackerSuitColor(s);
      sh.textContent = PC.SUIT_SYMBOLS[s];
      dm.appendChild(sh);

      for (let i = 0; i < 13; i++) {
        const cid = PC.makeCard(s, faceIdxDesc[i]);
        const cell = document.createElement('div');
        let cls = 'dm-cell';
        if (isTrump) cls += ' trump-cell';
        if (played.has(cid)) cls += ' played';
        else if (mine.has(cid)) cls += ' mine';
        else if (oppVisible.has(cid)) cls += ' opp-visible';
        else if (cid === trumpFlip) cls += ' trump-flip';
        else cls += ' unseen';
        cell.className = cls;
        cell.textContent = ranksDesc[i] === '10' ? 'T' : ranksDesc[i];
        dm.appendChild(cell);
      }
    }

    // Detected Voids
    const voids = C.computeVoidSuits(g.completedTricks, g.currentTrick, g.numPlayers);
    vm.replaceChildren();
    for (let s = 0; s < g.numPlayers; s++) {
      const card = document.createElement('div');
      card.className = 'void-cell';
      const nm = document.createElement('div');
      nm.className = 'void-name';
      nm.textContent = seatLabel(s);
      const list = document.createElement('div');
      list.className = 'void-suits';
      let any = false;
      for (let st = 0; st < 4; st++) {
        if (voids[s][st]) {
          any = true;
          const tg = document.createElement('span');
          tg.className = 'void-tag';
          tg.style.color = trackerSuitColor(st);
          tg.textContent = PC.SUIT_SYMBOLS[st];
          list.appendChild(tg);
        }
      }
      if (!any) {
        const none = document.createElement('span');
        none.className = 'void-none';
        none.textContent = tr('voidNone');
        list.appendChild(none);
      }
      card.append(nm, list);
      vm.appendChild(card);
    }

    // Bids vs Won Progress Bars
    bp.replaceChildren();
    for (let s = 0; s < g.numPlayers; s++) {
      const row = document.createElement('div');
      row.className = 'bp-row';
      const top = document.createElement('div');
      top.className = 'bp-top';
      const bVal = g.bids[s];
      const wVal = g.tricksWon[s] || 0;
      const pct = bVal === null ? 0 : (bVal === 0 ? (wVal === 0 ? 100 : 100) : Math.min(100, Math.round((wVal / bVal) * 100)));
      const left = document.createElement('span');
      left.textContent = seatLabel(s);
      const right = document.createElement('span');
      right.textContent = `${wVal}/${bVal === null ? '-' : bVal}`;
      top.append(left, right);
      const bar = document.createElement('div');
      bar.className = 'bp-bar';
      const fill = document.createElement('div');
      fill.className = 'bp-fill' + (bVal !== null && wVal === bVal ? ' exact' : (bVal !== null && wVal > bVal ? ' bust' : ''));
      fill.style.width = `${pct}%`;
      bar.appendChild(fill);
      row.append(top, bar);
      bp.appendChild(row);
    }
  }

  function renderMoveLog() {
    const g = app.game;
    const ol = $('moveLog');
    ol.replaceChildren();
    if (!g) return;
    const trickByNo = new Map(g.completedTricks.map(t => [t.trickNo, t]));
    const emittedTricks = new Set();
    const trickPlayCounts = new Map();
    for (const act of g.actionLog) {
      const li = document.createElement('li');
      const sp = document.createElement('span');
      sp.className = 'log-seat';
      sp.textContent = seatLabel(act.seat);
      if (act.type === 'bid') {
        li.append(sp, document.createTextNode(`${tr('evalBidHeader', { b: act.bid })}`));
        ol.appendChild(li);
      } else {
        li.append(sp, document.createTextNode(`${PC.cardLabel(act.card)} (T${act.trickNo})`));
        ol.appendChild(li);
        const cnt = (trickPlayCounts.get(act.trickNo) || 0) + 1;
        trickPlayCounts.set(act.trickNo, cnt);
        const doneTrick = trickByNo.get(act.trickNo);
        if (doneTrick && cnt >= g.numPlayers && !emittedTricks.has(act.trickNo)) {
          emittedTricks.add(act.trickNo);
          const tLi = document.createElement('li');
          tLi.className = 'log-trick';
          tLi.textContent = `T${doneTrick.trickNo}: ${tr('trickWin', { name: seatLabel(doneTrick.winner) })}`;
          ol.appendChild(tLi);
        }
      }
    }
    for (const t of g.completedTricks) {
      if (emittedTricks.has(t.trickNo)) continue;
      const li = document.createElement('li');
      li.className = 'log-trick';
      li.textContent = `T${t.trickNo}: ${tr('trickWin', { name: seatLabel(t.winner) })}`;
      ol.appendChild(li);
    }
    ol.scrollTop = ol.scrollHeight;
  }

  function renderEval() {
    const g = app.game;
    const pill = $('evalStatusTag');
    const body = $('evalBody');
    const mBar = $('mobileEvalBar');
    body.replaceChildren();
    app.lastEval = null;

    if (!app.evalOn) {
      pill.textContent = tr('evalOff');
      pill.classList.remove('on');
      pill.disabled = false;
      pill.setAttribute('aria-pressed', 'false');
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = tr('evalPrompt');
      body.appendChild(p);
      mBar.hidden = true;
      return;
    }

    const vsSeat = viewerSeat();
    if (!evalAllowedForSeat(vsSeat)) {
      pill.textContent = tr('evalLocked');
      pill.classList.remove('on');
      pill.disabled = true;
      pill.setAttribute('aria-pressed', 'false');
      mBar.hidden = true;
      return;
    }

    pill.textContent = tr('evalOn');
    pill.classList.add('on');
    pill.disabled = false;
    pill.setAttribute('aria-pressed', 'true');

    if (!g || (g.phase !== 'bidding' && g.phase !== 'playing') || g.turn !== vsSeat) {
      const p = document.createElement('p');
      p.className = 'eval-empty';
      p.textContent = tr('evalNoAction');
      body.appendChild(p);
      mBar.hidden = true;
      return;
    }

    const vis = C.createVisibleState(g, vsSeat);
    const lv = Math.max(5, app.globalAiLevel);
    if (g.phase === 'bidding') {
      const ev = AI.evaluateBids(vis, lv);
      app.lastEval = { type: 'bid', data: ev };
      const bestOpt = ev.options.find(x => x.bid === ev.bestBid);
      const sum = document.createElement('div');
      sum.className = 'eval-summary';
      sum.innerHTML = `<span>${tr('evalExpTricks', { v: ev.expectedTricks })}</span><span class="eval-rate">${tr('evalRecBid', { b: ev.bestBid, p: bestOpt ? bestOpt.hitPct : 0 })}</span>`;
      body.appendChild(sum);
      mBar.hidden = false;
      mBar.textContent = tr('evalRecBid', { b: ev.bestBid, p: bestOpt ? bestOpt.hitPct : 0 });

      const ul = document.createElement('ul');
      ul.className = 'eval-move-list';
      for (const opt of ev.options) {
        const li = document.createElement('li');
        li.className = 'eval-move-item' + (opt.forbidden ? ' banned' : '');
        const left = document.createElement('span');
        left.className = 'eval-cards-txt';
        left.textContent = opt.forbidden ? `${tr('evalBidHeader', { b: opt.bid })} · ${tr('evalBidForbidden')}` : tr('evalBidHeader', { b: opt.bid });
        const right = document.createElement('span');
        right.className = 'eval-meta';
        right.textContent = opt.forbidden ? '—' : `${tr('evalHitPct', { p: opt.hitPct })} · ${tr('evalEv', { v: opt.ev })}`;
        li.append(left, right);
        if (!opt.forbidden) li.addEventListener('click', () => applyBid(vsSeat, opt.bid, false));
        ul.appendChild(li);
      }
      body.appendChild(ul);
    } else {
      const ev = AI.evaluatePlays(vis, lv);
      app.lastEval = { type: 'play', data: ev };
      const mBadge = document.createElement('div');
      mBadge.className = 'eval-badge-mode ' + ev.mode;
      mBadge.textContent = ev.mode === 'win' ? tr('evalModeWin') : (ev.mode === 'avoid' ? tr('evalModeAvoid') : tr('evalModeBusted'));
      body.appendChild(mBadge);
      mBar.hidden = false;
      mBar.textContent = tr('evalRecPlay', { c: PC.cardLabel(ev.bestCard) });

      const ul = document.createElement('ul');
      ul.className = 'eval-move-list';
      for (const opt of ev.options) {
        const li = document.createElement('li');
        li.className = 'eval-move-item';
        const left = document.createElement('span');
        left.className = 'eval-cards-txt';
        left.textContent = PC.cardLabel(opt.card);
        const right = document.createElement('span');
        right.className = 'eval-meta';
        right.textContent = `${tr('evalHitPct', { p: opt.hitPct })} · ${tr('evalEv', { v: opt.ev })}`;
        li.append(left, right);
        li.addEventListener('click', () => {
          app.selectedCard = opt.card;
          renderHand();
          renderActionButtons();
          applyPlay(vsSeat, opt.card, false);
        });
        ul.appendChild(li);
      }
      body.appendChild(ul);
    }
  }

  function renderResultOverlay() {
    const g = app.game;
    const ov = $('roundResult');
    if (!g || (g.phase !== 'round_end' && g.phase !== 'match_end') || app.replayActive) {
      ov.hidden = true;
      return;
    }
    ov.hidden = false;
    $('resultHeadline').textContent = g.phase === 'match_end'
      ? tr('matchComplete')
      : tr('roundComplete', { r: g.roundIndex + 1, t: g.ladder.length });
    if (g.phase === 'match_end' && g.finalStandings) {
      const winners = g.finalStandings.filter(r => r.isWinner).map(r => seatLabel(r.seat)).join(', ');
      $('resultSub').textContent = tr('winnerLine', { name: winners, s: g.finalStandings[0].total });
    } else if (app.activePuzzle) {
      $('resultSub').textContent = tr('roundSavedNote');
    } else {
      $('resultSub').textContent = '';
    }

    const rc = $('resultCrypto');
    if (app.mode === 'p2p' && app.cryptoVerified) {
      rc.hidden = false;
      rc.textContent = app.cryptoProofOk ? tr('cryptoVerifiedOk') : tr('cryptoVerifiedFail');
    } else {
      rc.hidden = true;
    }

    const sc = $('resultScores');
    sc.replaceChildren();
    if (Array.isArray(g.lastRoundScore)) {
      for (const row of g.lastRoundScore) {
        const div = document.createElement('div');
        div.className = 'rs-row ' + (row.hit ? 'hit' : 'miss');
        const deltaStr = row.hit
          ? tr('hitExact', { d: row.delta })
          : (g.rules.scoringMode === 'penalty' ? tr('missedPenalty', { d: row.delta }) : tr('missedZero'));
        div.innerHTML = `<strong>${seatLabel(row.seat)} · ${row.won}/${row.bid}</strong><span>${deltaStr} → ${row.total}</span>`;
        sc.appendChild(div);
      }
    }

    const sd = $('showdownDetails');
    sd.replaceChildren();
    if (Array.isArray(g.initialHands) && g.initialHands.some(h => h.length > 0 && h[0] >= 0)) {
      for (let s = 0; s < g.numPlayers; s++) {
        const row = document.createElement('div');
        row.className = 'sd-row';
        row.innerHTML = `<strong>${seatLabel(s)}:</strong> ${g.initialHands[s].map(c => c >= 0 ? PC.cardLabel(c) : '?').join(' ')}`;
        sd.appendChild(row);
      }
    }

    $('resultNextBtn').textContent = (g.phase === 'match_end' || app.activePuzzle) ? tr('newMatch') : tr('nextRound');
  }

  function renderP2PLobby() {
    const box = $('p2pLobbyBox');
    if (!box) return;
    box.hidden = app.mode !== 'p2p';
    const info = $('p2pRoomInfo');
    const leaveRow = $('p2pLeaveRow');
    if (app.roomCode) {
      info.hidden = false;
      leaveRow.hidden = false;
      info.textContent = `${tr('roomCreated', { r: app.roomCode })} · ${tr('specCount', { n: app.spectatorCount })}`;
    } else {
      info.hidden = true;
      leaveRow.hidden = true;
    }
  }

  function renderModeSeatsUI(n, draftMode, draftTypes, draftLevels) {
    const box = $('seatConfigBox');
    box.replaceChildren();
    for (let s = 0; s < n; s++) {
      const row = document.createElement('div');
      row.className = 'seat-cfg-row';
      const lbl = document.createElement('span');
      lbl.textContent = seatLabel(s, n);
      const sel = document.createElement('select');
      sel.className = 'ctrl-select';
      sel.dataset.seat = String(s);
      const oH = document.createElement('option'); oH.value = 'human'; oH.textContent = tr('roleHuman');
      const oA = document.createElement('option'); oA.value = 'ai'; oA.textContent = tr('roleAI');
      sel.append(oH, oA);
      sel.value = draftTypes[s] || (s === 0 ? 'human' : 'ai');
      if (draftMode === 'solo' && s === 0) { sel.value = 'human'; sel.disabled = true; }
      sel.addEventListener('change', () => {
        draftTypes[s] = sel.value;
      });
      const lvSel = document.createElement('select');
      lvSel.className = 'ctrl-select';
      for (let i = 1; i <= 6; i++) {
        const o = document.createElement('option'); o.value = String(i); o.textContent = 'L' + i;
        lvSel.appendChild(o);
      }
      lvSel.value = String(draftLevels[s] || 4);
      lvSel.addEventListener('change', () => { draftLevels[s] = Number(lvSel.value); });
      row.append(lbl, sel, lvSel);
      box.appendChild(row);
    }
  }

  function renderAll() {
    applyAppearance();
    renderTopMeta();
    renderEval();
    renderSeats();
    renderCenterArena();
    renderBidPanel();
    renderHand();
    renderActionButtons();
    renderScoreboard();
    renderTracker();
    renderMoveLog();
    renderResultOverlay();
    renderP2PLobby();
  }

  // ---- Tab Switching ----
  function switchMobileTab(tab) {
    document.querySelector('.workspace').dataset.tab = tab;
    document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.tabTarget === tab));
  }
  function switchSideTab(tab) {
    $('paneSide').dataset.sideTab = tab;
    document.querySelectorAll('.side-tab-btn').forEach(b => {
      const active = b.dataset.sideTarget === tab;
      b.classList.toggle('active', active);
      b.setAttribute('aria-selected', String(active));
    });
  }
  function openEvalView() {
    if (window.innerWidth <= 959) switchMobileTab('eval');
    else switchSideTab('eval');
  }

  // ---- Puzzle & Share & IO ----
  function loadPuzzle(id) {
    const pz = C.getPuzzleById(id);
    if (!pz) return false;
    clearTimers();
    closeTransport();
    app.mode = 'solo';
    app.activePuzzle = pz;
    app.replayActive = false;
    app.selectedCard = null;
    app.hintCard = null;
    app.hintBid = null;
    app.undoStack.length = 0;
    app.redoStack.length = 0;
    app.curtainSeat = null;
    app.game = pz.build();
    app.rules = C.normalizeRules(app.game.rules);
    app.seatTypes = ensureSeatArrays(app.rules.numPlayers, ['human', 'ai', 'ai', 'ai', 'ai', 'ai'], app.aiLevels).types;
    app.activeHumanSeat = 0;
    renderAll();
    scheduleNextStep();
    return true;
  }

  function renderPuzzleList() {
    const list = $('puzzleList');
    list.replaceChildren();
    for (const pz of C.PUZZLES) {
      const item = document.createElement('div');
      item.className = 'puzzle-item';
      const h3 = document.createElement('h3');
      h3.textContent = tr(pz.titleKey);
      const p = document.createElement('p');
      p.textContent = tr(pz.descKey);
      const acts = document.createElement('div');
      acts.className = 'puzzle-item-actions';
      const playB = document.createElement('button');
      playB.type = 'button'; playB.className = 'act-btn primary';
      playB.textContent = tr('puzzleLoad');
      playB.addEventListener('click', () => {
        loadPuzzle(pz.id);
        $('puzzleDialog').close();
      });
      const shB = document.createElement('button');
      shB.type = 'button'; shB.className = 'act-btn';
      shB.textContent = tr('puzzleShare');
      shB.addEventListener('click', () => {
        $('puzzleDialog').close();
        openShareDialog(pz.id);
      });
      acts.append(playB, shB);
      item.append(h3, p, acts);
      list.appendChild(item);
    }
  }

  function buildShareUrl(puzzleId) {
    const base = location.origin + location.pathname;
    if (puzzleId) return `${base}?lang=${encodeURIComponent(app.lang)}#puzzle=${encodeURIComponent(puzzleId)}`;
    if (app.mode === 'p2p' && app.roomCode) return `${base}?room=${encodeURIComponent(app.roomCode)}&lang=${encodeURIComponent(app.lang)}`;
    const r = app.rules;
    return `${base}?lang=${encodeURIComponent(app.lang)}#n=${r.numPlayers}&lad=${r.ladderMode}&cap=${r.maxCap}&sc=${r.scoringMode}&hook=${r.hookRule ? 1 : 0}&blind=${r.blindOneCard ? 1 : 0}`;
  }

  function openShareDialog(puzzleId) {
    const targetUrl = buildShareUrl(puzzleId);
    $('shareDesc').textContent = puzzleId ? tr('shareDescPuzzle') :
      (app.mode === 'p2p' && app.roomCode ? tr('shareDescRoom', { r: app.roomCode }) : tr('shareDescMatch'));
    $('shareUrlInput').value = targetUrl;
    const qrBox = $('shareQrBox');
    qrBox.replaceChildren();
    if (typeof window.QrEncode === 'function') {
      try {
        qrBox.innerHTML = window.QrEncode(targetUrl, 'M').toSvg({ pixelSize: 184, margin: 2 });
      } catch {
        qrBox.textContent = targetUrl;
      }
    }
    const nativeBtn = $('shareNativeBtn');
    nativeBtn.hidden = typeof navigator.share !== 'function';
    $('shareDialog').showModal();
  }

  function openIODialog() {
    if (app.game) $('ioTextarea').value = C.encodeRecord(app.game, app.activePuzzle ? 'puzzle' : app.mode);
    $('ioStatus').textContent = '';
    $('ioDialog').showModal();
  }

  function setRulesPreset(presetKey) {
    const preset = C.RULE_PRESETS[presetKey];
    if (!preset) return false;
    const nextRules = Object.assign({}, preset, { numPlayers: app.rules.numPlayers });
    app.rules = C.normalizeRules(nextRules);
    persist();
    startNewMatch({ rules: app.rules });
    return true;
  }

  // ---- Wire Events ----
  function wireEvents() {
    document.querySelectorAll('[data-close]').forEach(btn => {
      btn.addEventListener('click', () => {
        const dlg = $(btn.dataset.close);
        if (dlg && dlg.open) dlg.close();
      });
    });

    $('help').addEventListener('click', () => {
      syncFeedbackLink();
      $('helpDialog').showModal();
    });
    $('shareBtn').addEventListener('click', () => openShareDialog(app.activePuzzle?.id));
    $('resultShareBtn').addEventListener('click', () => openShareDialog(app.activePuzzle?.id));

    $('shareCopyLinkBtn').addEventListener('click', () => copyText($('shareUrlInput').value, tr('copied')));
    $('shareCopyRecordBtn').addEventListener('click', () => {
      if (app.game) copyText(C.encodeRecord(app.game, app.mode), tr('copied'));
    });
    $('shareNativeBtn').addEventListener('click', () => {
      if (typeof navigator.share === 'function') {
        navigator.share({ title: tr('appTitle'), url: $('shareUrlInput').value }).catch(() => {});
      }
    });

    $('levelSelect').addEventListener('change', e => {
      app.globalAiLevel = Math.max(1, Math.min(6, Number(e.target.value) || 4));
      for (let i = 0; i < app.aiLevels.length; i++) app.aiLevels[i] = app.globalAiLevel;
      persist();
      renderAll();
    });

    $('actionBtn').addEventListener('click', () => {
      const g = app.game;
      if (!g) return;
      if (g.phase === 'round_end' || g.phase === 'match_end') {
        startNextRound();
        return;
      }
      if (g.phase === 'playing' && app.selectedCard !== null) {
        applyPlay(g.turn, app.selectedCard, false);
      }
    });

    const handleHint = () => {
      const g = app.game;
      if (!g || !isMyTurn()) { showToast(tr('noHintAvail')); return; }
      if (!evalAllowedForSeat(g.turn)) { showToast(tr('evalLocked')); return; }
      const vis = C.createVisibleState(g, g.turn);
      if (g.phase === 'bidding') {
        const res = AI.evaluateBids(vis, 5);
        app.hintBid = res.bestBid;
        renderBidPanel();
        showToast(tr('hintBidApplied', { b: res.bestBid }));
      } else if (g.phase === 'playing') {
        const res = AI.evaluatePlays(vis, 5);
        app.hintCard = res.bestCard;
        app.selectedCard = res.bestCard;
        renderHand();
        renderActionButtons();
        showToast(tr('hintApplied', { c: PC.cardLabel(res.bestCard) }));
      }
    };
    $('hintBtn').addEventListener('click', handleHint);
    if ($('bidHintBtn')) $('bidHintBtn').addEventListener('click', handleHint);

    $('puzzleHintBtn').addEventListener('click', () => {
      if (app.activePuzzle) showToast(tr(app.activePuzzle.hintKey));
    });

    $('sortBtn').addEventListener('click', () => {
      app.sortMode = app.sortMode === 'suit' ? 'rank' : 'suit';
      persist();
      renderHand();
      renderActionButtons();
    });

    if ($('clearSelBtn')) {
      $('clearSelBtn').addEventListener('click', () => {
        app.selectedCard = null;
        renderHand();
        renderActionButtons();
      });
    }

    for (const id of ['undoBtn', 'mUndoBtn']) $(id).addEventListener('click', handleUndo);
    for (const id of ['redoBtn', 'mRedoBtn']) $(id).addEventListener('click', handleForward);
    const toggleEval = (openPanel) => {
      app.evalOn = !app.evalOn;
      persist();
      renderAll();
      if (app.evalOn && openPanel) openEvalView();
    };
    for (const id of ['evalToggleBtn', 'mEvalBtn']) {
      $(id).addEventListener('click', () => toggleEval(true));
    }
    $('evalStatusTag')?.addEventListener('click', () => toggleEval(false));

    const clearNewConfirm = () => {
      app.confirmNewUntil = 0;
      clearTimeout(app.confirmNewTimer);
      app.confirmNewTimer = null;
      for (const id of ['newRoundBtn', 'mNewBtn']) $(id)?.classList.remove('confirm-armed');
    };
    const requestNewMatch = () => {
      const g = app.game;
      const inProgress = Boolean(g && !app.activePuzzle && g.phase !== 'match_end' && (g.actionLog.length > 0 || g.roundIndex > 0));
      if (inProgress && Date.now() > app.confirmNewUntil) {
        app.confirmNewUntil = Date.now() + 4000;
        for (const id of ['newRoundBtn', 'mNewBtn']) $(id)?.classList.add('confirm-armed');
        showToast(tr('confirmNewMatch'));
        clearTimeout(app.confirmNewTimer);
        app.confirmNewTimer = setTimeout(clearNewConfirm, 4050);
        return;
      }
      clearNewConfirm();
      startNewMatch();
    };
    for (const id of ['newRoundBtn', 'mNewBtn']) $(id).addEventListener('click', requestNewMatch);
    $('resultNextBtn').addEventListener('click', () => startNextRound());
    $('resultCloseBtn')?.addEventListener('click', () => {
      app.replayActive = true;
      renderResultOverlay();
    });
    $('resultReplayBtn').addEventListener('click', () => {
      app.replayActive = true;
      renderResultOverlay();
      if (window.innerWidth <= 959) switchMobileTab('record');
      else switchSideTab('record');
    });

    const clearResetConfirm = () => {
      app.confirmResetUntil = 0;
      clearTimeout(app.confirmResetTimer);
      app.confirmResetTimer = null;
      $('resetScoreBtn')?.classList.remove('confirm-armed');
    };
    $('resetScoreBtn').addEventListener('click', () => {
      if (Date.now() > app.confirmResetUntil) {
        app.confirmResetUntil = Date.now() + 4000;
        $('resetScoreBtn')?.classList.add('confirm-armed');
        showToast(tr('confirmResetScores'));
        clearTimeout(app.confirmResetTimer);
        app.confirmResetTimer = setTimeout(clearResetConfirm, 4050);
        return;
      }
      clearResetConfirm();
      app.stats = defaultStats();
      if (app.game && Array.isArray(app.game.matchScores)) {
        app.game.matchScores = new Array(app.game.numPlayers).fill(0);
        if (Array.isArray(app.game.startMatchScores)) {
          app.game.startMatchScores = new Array(app.game.numPlayers).fill(0);
        }
        if (app.mode === 'p2p' && app.isHost) broadcastStateSync();
      }
      persist();
      showToast(tr('scoreCleared'));
      renderSeats();
      renderScoreboard();
    });

    $('ioBtn').addEventListener('click', openIODialog);
    $('ioCopyBtn').addEventListener('click', () => copyText($('ioTextarea').value, tr('copied')));
    $('ioDownloadBtn').addEventListener('click', () => {
      const blob = new Blob([$('ioTextarea').value], { type: 'text/plain;charset=utf-8' });
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.setAttribute('href', dlUrl);
      a.download = 'oh-hell-record.txt';
      a.click();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
    });
    $('ioImportBtn').addEventListener('click', () => {
      const res = C.decodeRecord($('ioTextarea').value);
      if (!res.ok) {
        $('ioStatus').textContent = tr('recordInvalid', { e: res.error });
        return;
      }
      clearTimers();
      closeTransport();
      app.game = res.state;
      app.rules = C.normalizeRules(res.state.rules);
      app.activePuzzle = res.state.puzzleId ? C.getPuzzleById(res.state.puzzleId) : null;
      app.mode = res.mode === 'local' ? 'local' : 'solo';
      app.seatTypes = ensureSeatArrays(app.rules.numPlayers, app.seatTypes, app.aiLevels).types;
      if (app.mode === 'local' && countHumanSeats() < 2) app.seatTypes[1] = 'human';
      app.undoStack.length = 0;
      app.redoStack.length = 0;
      app.replayActive = false;
      app.scoreRecordedForMatch = res.state.phase === 'match_end';
      $('ioStatus').textContent = tr('recordLoaded');
      syncTurnControl();
      renderAll();
      scheduleNextStep();
      $('ioDialog').close();
      showToast(tr('recordLoaded'));
    });

    $('puzzleBtn').addEventListener('click', () => {
      renderPuzzleList();
      $('puzzleDialog').showModal();
    });

    $('curtainRevealBtn').addEventListener('click', () => {
      if (app.curtainSeat !== null) {
        app.activeHumanSeat = app.curtainSeat;
        app.curtainSeat = null;
        renderAll();
      }
    });

    $('undoAcceptBtn').addEventListener('click', () => {
      $('undoReqDialog').close();
      const fn = app.pendingUndoReq;
      app.pendingUndoReq = null;
      app.pendingUndoOnDecline = null;
      if (fn) fn();
    });
    $('undoDeclineBtn').addEventListener('click', () => {
      $('undoReqDialog').close();
      const fn = app.pendingUndoOnDecline;
      app.pendingUndoReq = null;
      app.pendingUndoOnDecline = null;
      if (fn) fn();
      showToast(tr('undoDeclined'));
    });

    document.querySelectorAll('.tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchMobileTab(btn.dataset.tabTarget));
    });
    document.querySelectorAll('.side-tab-btn').forEach(btn => {
      btn.addEventListener('click', () => switchSideTab(btn.dataset.sideTarget));
    });

    // Mode & Rules Dialog draft state
    let draftMode = app.mode;
    let draftTypes = app.seatTypes.slice();
    let draftLevels = app.aiLevels.slice();

    const syncModeDialog = () => {
      draftMode = app.mode;
      const ensured = ensureSeatArrays(app.rules.numPlayers, app.seatTypes, app.aiLevels);
      draftTypes = ensured.types;
      draftLevels = ensured.levels;
      if (draftMode === 'local' && draftTypes.filter(t => t === 'human').length < 2) {
        draftTypes[1] = 'human';
      }
      document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === draftMode));
      $('playerCountSelect').value = String(app.rules.numPlayers);
      $('assistPolicySelect').value = app.assistPolicy;
      $('rLadderMode').value = app.rules.ladderMode;
      const capVal = [5, 7, 10, 13].includes(app.rules.maxCap) ? app.rules.maxCap : (app.rules.maxCap >= 10 ? 10 : 7);
      $('rMaxCap').value = String(capVal);
      $('rScoringMode').value = app.rules.scoringMode;
      $('rHookRule').checked = app.rules.hookRule;
      $('rBlindOneCard').checked = app.rules.blindOneCard;
      $('p2pLobbyBox').hidden = draftMode !== 'p2p';
      const curPreset = C.detectPreset(app.rules);
      document.querySelectorAll('#presetSegRow .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.preset === curPreset));
      renderModeSeatsUI(app.rules.numPlayers, draftMode, draftTypes, draftLevels);
    };

    for (const id of ['modeBtn', 'mModeBtn']) {
      $(id).addEventListener('click', () => {
        syncModeDialog();
        $('modeDialog').showModal();
      });
    }

    document.querySelectorAll('#modeSegRow .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        draftMode = b.dataset.mode;
        // Switching Solo -> Pass & Play automatically ensures at least 2 human seats!
        if (draftMode === 'local' && draftTypes.filter(t => t === 'human').length < 2) {
          draftTypes[0] = 'human';
          draftTypes[1] = 'human';
        }
        document.querySelectorAll('#modeSegRow .seg-btn').forEach(x => x.classList.toggle('active', x === b));
        $('p2pLobbyBox').hidden = draftMode !== 'p2p';
        renderModeSeatsUI(Number($('playerCountSelect').value), draftMode, draftTypes, draftLevels);
      });
    });

    $('playerCountSelect').addEventListener('change', e => {
      const n = Math.max(3, Math.min(6, Number(e.target.value) || 4));
      const ens = ensureSeatArrays(n, draftTypes, draftLevels);
      draftTypes = ens.types;
      draftLevels = ens.levels;
      if (draftMode === 'local' && draftTypes.filter(t => t === 'human').length < 2) draftTypes[1] = 'human';
      renderModeSeatsUI(n, draftMode, draftTypes, draftLevels);
    });

    document.querySelectorAll('#presetSegRow .seg-btn').forEach(b => {
      b.addEventListener('click', () => {
        const p = C.RULE_PRESETS[b.dataset.preset];
        if (!p) return;
        $('rLadderMode').value = p.ladderMode;
        $('rMaxCap').value = String(p.maxCap);
        $('rScoringMode').value = p.scoringMode;
        $('rHookRule').checked = p.hookRule;
        $('rBlindOneCard').checked = p.blindOneCard;
        document.querySelectorAll('#presetSegRow .seg-btn').forEach(x => x.classList.toggle('active', x === b));
      });
    });

    $('applyModeBtn').addEventListener('click', () => {
      if (draftMode === 'p2p') {
        if (app.mode === 'p2p' && app.roomCode) {
          $('modeDialog').close();
          return;
        }
        $('createRoomBtn').click();
        return;
      }
      const n = Math.max(3, Math.min(6, Number($('playerCountSelect').value) || 4));
      app.mode = draftMode;
      const ens = ensureSeatArrays(n, draftTypes, draftLevels);
      app.seatTypes = ens.types;
      app.aiLevels = ens.levels;
      if (app.mode === 'local' && countHumanSeats() < 2) app.seatTypes[1] = 'human';
      app.assistPolicy = $('assistPolicySelect').value;
      app.rules = C.normalizeRules({
        numPlayers: n,
        ladderMode: $('rLadderMode').value,
        maxCap: Number($('rMaxCap').value),
        scoringMode: $('rScoringMode').value,
        hookRule: $('rHookRule').checked,
        blindOneCard: $('rBlindOneCard').checked
      });
      closeTransport();
      persist();
      startNewMatch({ rules: app.rules });
      $('modeDialog').close();
      showToast(tr('modeApplied'));
    });

    $('createRoomBtn').addEventListener('click', () => {
      const n = Math.max(3, Math.min(6, Number($('playerCountSelect').value) || 4));
      app.rules = C.normalizeRules({
        numPlayers: n,
        ladderMode: $('rLadderMode').value,
        maxCap: Number($('rMaxCap').value),
        scoringMode: $('rScoringMode').value,
        hookRule: $('rHookRule').checked,
        blindOneCard: $('rBlindOneCard').checked
      });
      app.seatTypes = Array.from({ length: n }, (_, i) => i === 0 ? 'human' : 'ai');
      startP2PSession({ isHost: true, role: 'player' });
    });
    $('joinRoomBtn').addEventListener('click', () => {
      const code = normRoom($('joinRoomInput').value);
      if (!code) return;
      startP2PSession({ isHost: false, roomCode: code, role: 'player' });
      $('modeDialog').close();
    });
    $('spectateBtn').addEventListener('click', () => {
      const code = normRoom($('joinRoomInput').value);
      if (!code) return;
      startP2PSession({ isHost: false, roomCode: code, role: 'spectator' });
      $('modeDialog').close();
    });
    $('leaveToAiBtn').addEventListener('click', () => {
      if (app.transport) {
        app.transport.broadcast({ type: 'handover_to_ai', seat: app.mySeat });
        app.transport.leaveVoluntarily();
      }
      closeTransport();
      app.mode = 'solo';
      resetRemoteSeatsToAi();
      startNewMatch();
      $('modeDialog').close();
    });
    $('disconnectBtn').addEventListener('click', () => {
      closeTransport();
      app.mode = 'solo';
      resetRemoteSeatsToAi();
      startNewMatch();
      $('modeDialog').close();
    });

    for (const id of ['feltSelect', 'helpFeltSelect']) {
      $(id).addEventListener('change', e => {
        app.felt = e.target.value;
        persist();
        applyAppearance();
      });
    }
    if ($('helpAiSpeedSelect')) {
      $('helpAiSpeedSelect').addEventListener('change', e => {
        app.aiSpeed = e.target.value;
        persist();
      });
    }
    const feltArea = document.querySelector('.table-felt');
    if (feltArea) {
      feltArea.addEventListener('click', e => {
        if (e.target.closest('button, a, select, input, .player-hand, .round-result')) return;
        flushPendingPacing();
      });
    }
    for (const id of ['fourColorToggle', 'helpFourColor']) {
      $(id).addEventListener('change', e => {
        app.fourColor = e.target.checked;
        persist();
        renderAll();
      });
    }
    document.querySelectorAll('#helpShellSwatches .shell-swatch').forEach(btn => {
      btn.addEventListener('click', () => {
        app.shellTheme = btn.dataset.swatch || 'warm';
        persist();
        applyShellTheme();
      });
    });
    const customShellInp = $('helpShellColor');
    if (customShellInp) {
      customShellInp.addEventListener('input', e => {
        app.shellCustomColor = e.target.value;
        app.shellTheme = 'custom';
        persist();
        applyShellTheme();
      });
    }
    initSidebarResizer();

    document.addEventListener('keydown', e => {
      if (e.key === '?' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        if (document.querySelector('dialog[open]')) return;
        syncFeedbackLink();
        const hd = $('helpDialog');
        if (hd && !hd.open) hd.showModal();
      } else if (e.key === 'Escape') {
        document.querySelectorAll('dialog[open]').forEach(d => d.close());
      }
    });

    $('fatalResetBtn').addEventListener('click', () => {
      storage.remove(STORAGE_KEY);
      storage.remove(LANG_KEY);
      location.replace(location.href);
    });
    $('fatalReloadBtn').addEventListener('click', () => location.replace(location.href));
  }

  // ---- Fatal Error Escape Hatch ----
  function showFatal(err) {
    const ov = $('fatalOverlay');
    if (!ov) return;
    $('fatalMsg').textContent = err && err.message ? err.message : String(err);
    ov.hidden = false;
  }
  window.addEventListener('error', ev => { if (ev.error) showFatal(ev.error); });
  window.addEventListener('unhandledrejection', ev => { if (ev.reason) showFatal(ev.reason); });

  // ---- Deep-link & Hash Parsing ----
  function parseStartupParams() {
    const params = new URLSearchParams(location.search);
    const room = normRoom(params.get('room'));
    if (room && P2P) {
      startP2PSession({ isHost: false, roomCode: room, role: 'player', transportMode: 'webrtc' });
      return true;
    }
    const hash = location.hash ? location.hash.slice(1) : '';
    if (!hash) return false;
    const hp = new URLSearchParams(hash);
    const pzId = hp.get('puzzle');
    if (pzId && C.getPuzzleById(pzId)) {
      loadPuzzle(pzId);
      return true;
    }
    if (hp.has('n') || hp.has('lad') || hp.has('sc')) {
      app.rules = C.normalizeRules({
        numPlayers: hp.get('n') || app.rules.numPlayers,
        ladderMode: hp.get('lad') || app.rules.ladderMode,
        maxCap: Number(hp.get('cap')) || app.rules.maxCap,
        scoringMode: hp.get('sc') || app.rules.scoringMode,
        hookRule: hp.get('hook') !== '0',
        blindOneCard: hp.get('blind') === '1'
      });
      const ens = ensureSeatArrays(app.rules.numPlayers, app.seatTypes, app.aiLevels);
      app.seatTypes = ens.types;
      app.aiLevels = ens.levels;
    }
    return false;
  }

  // ---- Expose minimal test/inspection API & update guard ----
  window.ohHellCanRefresh = () => {
    const g = app.game;
    return !g || g.phase === 'round_end' || g.phase === 'match_end';
  };
  window.OhHellApp = {
    getState() {
      const g = app.game;
      if (!g) return null;
      return {
        mode: app.mode,
        room: app.roomCode,
        phase: g.phase,
        roundIndex: g.roundIndex,
        ladderLength: g.ladder.length,
        k: g.k,
        numPlayers: g.numPlayers,
        trumpSuit: g.trumpSuit,
        trumpCard: g.trumpCard,
        forbiddenBid: C.getForbiddenBid(g, g.turn),
        blindBidding: C.isBlindBiddingRound(g),
        selected: app.selectedCard,
        handCount: C.handCountOf(g, viewerSeat() >= 0 ? viewerSeat() : 0),
        cryptoVerified: app.cryptoVerified,
        cryptoProofOk: app.cryptoProofOk,
        puzzleId: app.activePuzzle?.id || null
      };
    },
    loadPuzzle,
    setRulesPreset,
    startNewMatch,
    startLocalP2P(opts) {
      startP2PSession({
        isHost: Boolean(opts.isHost),
        roomCode: opts.roomCode,
        role: opts.role || 'player',
        transportMode: 'local'
      });
    },
    setMode(m) {
      app.mode = m === 'local' ? 'local' : 'solo';
      if (app.mode === 'local' && countHumanSeats() < 2) app.seatTypes[1] = 'human';
      startNewMatch();
    }
  };

  // ---- Boot ----
  wireEvents();
  initLanguage();
  if (!parseStartupParams()) {
    startNewMatch();
  }
})();
