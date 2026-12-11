// =====================================================================
//  TURF ui v4 — rendering + input. Reads Engine, CONFIG, AI (optional), FX.
//  The city is an organic district graph (js/citygen.js) drawn as ONE SVG:
//    bg (asphalt) · water · district fills · streets · outlines · labels
//  Every action -> render() -> FX.handle for each drained engine event.
//  SVG elements are created once per game and only get classes/text
//  updated, so CSS transitions/animations work.
// =====================================================================
(function () {
  'use strict';
  const UI_CFG = {
    aiDelay: 250,          // ms between AI actions (Skip / hold Space = 0)
    aiFightDelay: 520,     // ms after an AI fight, so the dice can be read
    aiTurnPause: 350,      // ms pause at the start of each AI turn (banner)
    maxAiActions: 120,     // safety cap per AI turn
    logLines: 14,
    threatP: 0.35,         // ⚠ badge when a rival's pooled crews win at least this often
    howtoKey: 'turf.howto.v4',
    diffKey: 'turf.difficulty',
  };
  const DIFFS = ['easy', 'normal', 'hard'];
  function getDiff() { // a first game (coach not finished) starts on Easy unless the player picked a level
    try { const d = localStorage.getItem(UI_CFG.diffKey); if (DIFFS.includes(d)) return d; return localStorage.getItem('turf.coach.v1') === 'done' ? 'normal' : 'easy'; } catch (e) { return 'normal'; }
  }
  function setDiff(d) { try { localStorage.setItem(UI_CFG.diffKey, d); } catch (e) { /* ignore */ } }
  let difficulty = getDiff();
  // First-game coach: step-by-step prompts for the first nights, then it retires for good.
  const COACH_KEY = 'turf.coach.v1';
  const coachDone = () => { try { return localStorage.getItem(COACH_KEY) === 'done'; } catch (e) { return false; } };
  const retireCoach = () => { coach = null; try { localStorage.setItem(COACH_KEY, 'done'); } catch (e) { /* ignore */ } };
  let coach = null;        // { took, hired, built } while the coach runs
  let pendingEra = null;   // era scoring that happened while AI turns were fast-forwarded
  let notices = [];        // one-off explanations, shown one at a time in the hint bar on your turn
  let noticeAt = 0;        // when the head of the queue was first shown (0 = not yet)
  let reveal = {};         // which systems this game has queued an explanation for (heat, cut, specials)
  function introduce(key, msg) { if (reveal[key]) return; reveal[key] = true; notices.push(msg); }
  // Drop the shown notice once the player has had time to read it (or ended the night with it on screen).
  function ackNotice(force) { if (notices.length && noticeAt && (force || Date.now() - noticeAt > 3500)) { notices.shift(); noticeAt = 0; } }
  const HUMAN = 0;
  const diceText = td => { const [n, d, m] = td.incomeDice; return { roll: `${n}d${d}${m < 0 ? '−' + -m : m > 0 ? '+' + m : ''}`, avg: n * (d + 1) / 2 + m }; };
  const K = k => `<kbd>${k}</kbd>`;
  const GLYPH = { tenement: '🏚', shop: '🏪', club: '🎷', casino: '🎰', docks: '⚓', precinct: '🚓', bridge: '🌉', hq: '🎩', park: '🌳' };
  const BIZ_ICON = { racket: '$', safehouse: '🛡', front: '🏛' };
  const $ = id => document.getElementById(id);
  const SVGNS = 'http://www.w3.org/2000/svg';

  let S = null;                // game state
  let gameToken = 0;           // bumps on new game -> aborts a running AI loop
  let sel = -1;                // selected tile id
  let sendN = null;            // null = all fresh goons
  let hover = -1;              // hovered tile id
  let armed = -1;              // touch: target tapped once (odds shown); a second tap commits
  let touchUI = !!(window.matchMedia && matchMedia('(pointer: coarse)').matches); // last input was a finger/pen
  let aiBusy = false, fast = false, spaceHeld = false;
  let heatPeek = false;        // hovering the heat meter / bribe button
  let undoStack = [];          // snapshots of this night's human actions; cleared by any fight (no re-rolls)
  let nightRecap = null;       // what rivals did while you slept
  const onRoll = new Map();    // tileId -> pid: crews that won big and stay fresh ("on a roll")
  let svg = null;
  const tileEls = [], lblEls = [], olEls = [], ol2Els = [], anchors = [];

  // ---------- helpers ----------
  const me = () => S.players[HUMAN];
  const myTurn = () => S && !S.over && !aiBusy && S.current === HUMAN && me().alive;
  const tileName = t => S.cfg.tiles[t.type].label;
  const hireCost = t => Engine.recruitCostAt(S, t);
  const minHire = () => Math.min(...Engine.owned(S, HUMAN).map(hireCost), S.cfg.economy.recruitCost);
  const pct = p => Math.round(p * 100) + '%';
  const band = p => p >= 0.75 ? 'good' : p >= 0.5 ? 'mid' : 'bad';
  const BANDC = { good: 'var(--win)', mid: 'var(--amber)', bad: 'var(--fail)' };
  const evById = id => S.cfg.events.find(e => e.id === id) || { id, label: id, text: '' };
  // run an engine query as if a different street event were active (pure; restores state)
  function withEvent(id, fn) { const save = S.event; S.event = id; try { return fn(); } finally { S.event = save; } }
  const hasCasino = pid => [...Engine.connectedSet(S, pid)].some(id => S.cfg.tiles[S.tiles[id].type].incomeDice);
  function inkFor(hex) { // readable text colour on a player colour
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#1a1306' : '#ffffff';
  }
  function pips(t) {
    const v = Engine.tileIncome(S, t, false);
    if (v <= 0) return '';
    return S.cfg.tiles[t.type].incomeDice ? '~$' + v : v <= 3 ? '$'.repeat(v) : '$' + v;
  }
  const poss = pid => pid === HUMAN ? who(pid).replace('>You<', '>your<') : who(pid) + "'s";
  const whom = pid => pid === HUMAN ? who(pid).replace('>You<', '>you<') : who(pid);
  const cap = h => h.startsWith('the ') ? 'T' + h.slice(1) : h;
  function who(pid) {
    if (pid < 0) return 'the locals';
    const p = S.players[pid];
    return `<b style="--pc:${p.color}">${pid === HUMAN ? 'You' : p.name}</b>`;
  }
  // "+4 HQ +2 safehouse"
  function bonusText(t) {
    const parts = [];
    if (t.owner >= 0 && Engine.isHQ(S, t)) parts.push(`+${S.cfg.combat.hqBonus} HQ`);
    const b = t.biz && S.cfg.business[t.biz];
    if (b && b.defense && t.owner >= 0) parts.push(`+${b.defense} ${b.label.toLowerCase()}`);
    return parts.join(' ');
  }
  const contractEv = () => { const e = Engine.curEvent(S); return e.contract ? e : null; };
  const eraName = i => S.cfg.eras.names[i] || 'Era ' + (i + 1);
  // Your blocks that one rival could probably take tonight by pooling its adjacent crews.
  function threatened() {
    const out = new Map();
    if (!S || !me().alive) return out;
    const atk = Engine.curEvent(S).attackBonus || 0;
    Engine.owned(S, HUMAN).forEach(t => {
      const pool = {};
      Engine.neighbors(S, t.id).forEach(n => { const o = S.tiles[n]; if (o.owner > 0) pool[o.owner] = (pool[o.owner] || 0) + o.goons; });
      const best = Math.max(0, ...Object.values(pool));
      if (!best) return;
      const p = Engine.fightOdds(S, best, t.goons, Engine.defBonus(S, t), atk).winP;
      if (p >= UI_CFG.threatP) out.set(t.id, p);
    });
    // HQ: look two steps out, like the AI does (a crew on a roll can chain in)
    const hq = S.tiles.find(t => t.owner === HUMAN && Engine.isHQ(S, t));
    if (hq) {
      const by = {}, d1 = new Set(Engine.neighbors(S, hq.id)), d2 = new Set();
      d1.forEach(n => Engine.neighbors(S, n).forEach(m => { if (m !== hq.id && !d1.has(m)) d2.add(m); }));
      d1.forEach(n => { const o = S.tiles[n]; if (o.owner > 0) by[o.owner] = (by[o.owner] || 0) + o.goons; });
      d2.forEach(n => { const o = S.tiles[n]; if (o.owner > 0) by[o.owner] = (by[o.owner] || 0) + Math.max(0, o.goons - 2) * 0.6; });
      let worst = 0, who = -1;
      Object.keys(by).forEach(pid => { by[pid] += Math.floor(S.players[pid].cash / S.cfg.economy.recruitCost) * 0.5; }); // half of what they could hire
      Object.keys(by).forEach(pid => { const p = Engine.fightOdds(S, Math.round(by[pid]), hq.goons, Engine.defBonus(S, hq), atk).winP; if (p > worst) { worst = p; who = +pid; } });
      if (worst >= UI_CFG.threatP) {
        out.set(hq.id, Math.max(worst, out.get(hq.id) || 0));
        introduce('hq', `⚠ ${S.players[who].name} has a ${pct(worst)} shot at your 🎩 HQ. Lose it and you lose half your cash. Keep goons home or hire there (${K('R')}).`);
      }
    }
    return out;
  }
  function snapshot() { undoStack.push(JSON.stringify({ tiles: S.tiles, players: S.players, stats: S.stats })); }
  function undo() {
    if (!myTurn() || !undoStack.length) return;
    const snap = JSON.parse(undoStack.pop());
    S.tiles = snap.tiles; S.players = snap.players; S.stats = snap.stats;
    Engine.drainEvents(S);
    select(-1); addLog({ cls: 'minor', html: '↶ undone' }); render();
  }
  const HQ_KEEP = 3; // once a rival is within two steps, the HQ's default send leaves this many home
  function rivalNearHQ(t) {
    const d1 = Engine.neighbors(S, t.id);
    return d1.some(n => S.tiles[n].owner > 0 || Engine.neighbors(S, n).some(m => S.tiles[m].owner > 0));
  }
  const sendCount = t => { // 0 = the HQ is guarding (scroll up to send anyway)
    const f = Engine.fresh(t);
    if (sendN != null) return Math.max(1, Math.min(sendN, f));
    if (S && Engine.isHQ(S, t) && t.owner === HUMAN && rivalNearHQ(t)) return Math.max(0, Math.min(f, t.goons - HQ_KEEP));
    return f;
  };

  // ---------- fallback AI (only if js/ai.js is missing or broken) ----------
  const FallbackAI = {
    planNext(s, pid) {
      const p = s.players[pid], hq = s.tiles[p.hq], c = hq ? Engine.recruitCostAt(s, hq) : 99;
      if (hq && p.cash >= c) return { type: 'recruit', pid, tile: p.hq, n: Math.floor(p.cash / c) };
      for (const t of Engine.owned(s, pid)) {
        for (const to of Engine.targetsFrom(s, pid, t.id)) {
          const pv = Engine.previewMove(s, pid, t.id, to);
          if (pv.ok && pv.kind !== 'move' && pv.winP >= 0.6) return { type: 'move', pid, from: t.id, to, n: pv.n };
        }
      }
      return { type: 'end', pid };
    },
    apply(s, a) {
      if (a.type === 'recruit') return Engine.recruit(s, a.pid, a.tile, a.n);
      if (a.type === 'move') return Engine.move(s, a.pid, a.from, a.to, a.n);
      if (a.type === 'bribe') return Engine.bribe(s, a.pid);
      if (a.type === 'build') return Engine.build(s, a.pid, a.tile, a.kind);
      if (a.type === 'racket') return Engine.build(s, a.pid, a.tile, 'racket');
      return Engine.endTurn(s);
    },
  };
  let aiBroken = false;
  const getAI = () => (window.AI && !aiBroken ? window.AI : FallbackAI);

  // ---------- build the SVG city once per game ----------
  const board = $('board');
  function mk(tag, attrs, parent) {
    const e = document.createElementNS(SVGNS, tag);
    if (attrs) for (const k in attrs) e.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(e);
    return e;
  }
  // ---- organic warp: every grid vertex is pushed through one smooth, seeded displacement
  // field, so shared edges stay shared but streets curve like an old city. WARP.amp = 0 -> grid.
  const WARP = { amp: 0.26, sub: 3, ph: [0, 0, 0, 0] };
  function seedWarp() { const r = Engine.rng((S.seed ^ 0x5bd1e995) >>> 0); WARP.ph = [0, 1, 2, 3].map(() => r() * 6.283); }
  function warp(x, y) {
    const A = WARP.amp, p = WARP.ph, C = S.map.cols, R = S.map.rows;
    // fade the warp out at the map border so the city keeps a clean frame
    const edge = Math.min(1, x / 1.5, (C - x) / 1.5, y / 1.5, (R - y) / 1.5);
    const dx = A * edge * (Math.sin(y * 0.55 + p[0]) + 0.6 * Math.sin((x + y) * 0.9 + p[1]) + 0.35 * Math.sin(x * 1.7 - y * 0.6 + p[3]));
    const dy = A * edge * (Math.sin(x * 0.5 + p[2]) + 0.6 * Math.sin((x - y) * 0.8 + p[3]) + 0.35 * Math.sin(y * 1.6 + x * 0.7 + p[0]));
    return [x + dx, y + dy];
  }
  const fmt = ([x, y]) => `${x.toFixed(3)} ${y.toFixed(3)}`;
  // a grid edge (x1,y1)->(x2,y2), subdivided and warped, as polyline points (without the start)
  function edgePts(x1, y1, x2, y2) {
    const out = [];
    for (let k = 1; k <= WARP.sub; k++) out.push(warp(x1 + (x2 - x1) * k / WARP.sub, y1 + (y2 - y1) * k / WARP.sub));
    return out;
  }
  const seg = (x1, y1, x2, y2) => `M${fmt(warp(x1, y1))}` + edgePts(x1, y1, x2, y2).map(q => `L${fmt(q)}`).join('');
  const sq = i => {
    const x = i % S.map.cols, y = (i / S.map.cols) | 0;
    const pts = [...edgePts(x, y, x + 1, y), ...edgePts(x + 1, y, x + 1, y + 1), ...edgePts(x + 1, y + 1, x, y + 1), ...edgePts(x, y + 1, x, y)];
    return `M${fmt(warp(x, y))}` + pts.map(q => `L${fmt(q)}`).join('') + 'z';
  };
  // boundary segments of a set of cells (where the neighbouring cell is not in `inSet`)
  function edgesOf(cells, inSet) {
    const C = S.map.cols, R = S.map.rows; let d = '';
    cells.forEach(i => {
      const x = i % C, y = (i / C) | 0;
      if (y === 0 || !inSet((y - 1) * C + x)) d += seg(x, y, x + 1, y);
      if (y === R - 1 || !inSet((y + 1) * C + x)) d += seg(x, y + 1, x + 1, y + 1);
      if (x === 0 || !inSet(i - 1)) d += seg(x, y, x, y + 1);
      if (x === C - 1 || !inSet(i + 1)) d += seg(x + 1, y, x + 1, y + 1);
    });
    return d;
  }
  function buildDefs(defs) {
    defs.innerHTML = `
      <pattern id="pRoofs" patternUnits="userSpaceOnUse" width="1" height="1">
        <rect x=".12" y=".14" width=".3" height=".22" fill="#000" opacity=".16"/>
        <rect x=".55" y=".5" width=".3" height=".32" fill="#000" opacity=".14"/>
        <rect x=".18" y=".58" width=".2" height=".26" fill="#000" opacity=".12"/>
        <rect x=".2" y=".2" width=".05" height=".05" fill="#ffd98a" opacity=".55"/>
        <rect x=".66" y=".58" width=".05" height=".05" fill="#ffd98a" opacity=".45"/>
        <rect x=".74" y=".72" width=".05" height=".05" fill="#ffd98a" opacity=".3"/>
        <rect x=".3" y=".72" width=".04" height=".04" fill="#ffd98a" opacity=".35"/>
      </pattern>
      <pattern id="pHatch" patternUnits="userSpaceOnUse" width=".28" height=".28" patternTransform="rotate(45)">
        <rect width=".12" height=".28" fill="#000" opacity=".55"/>
      </pattern>
      <pattern id="pWaves" patternUnits="userSpaceOnUse" width="1.6" height=".7">
        <path d="M0 .35q.4-.16.8 0t.8 0" fill="none" stroke="#4d86bf" stroke-width=".035" opacity=".55"/>
        <path d="M.4 .05q.2-.08.4 0" fill="none" stroke="#6fa5d8" stroke-width=".025" opacity=".35"/>
      </pattern>
      <pattern id="pPlanks" patternUnits="userSpaceOnUse" width=".22" height="1">
        <rect width=".1" height="1" fill="#000" opacity=".22"/>
      </pattern>
      <filter id="fGlow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation=".09" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>`;
  }
  function buildBoard() {
    board.innerHTML = '';
    tileEls.length = lblEls.length = olEls.length = ol2Els.length = anchors.length = 0;
    const { cols: C, rows: R, cell } = S.map;
    seedWarp();
    svg = mk('svg', { id: 'city', viewBox: `-0.6 -0.6 ${C + 1.2} ${R + 1.2}`, preserveAspectRatio: 'xMidYMid meet' }, board);
    $('boardWrap').style.setProperty('--map-ar', `${C + 1.2} / ${R + 1.2}`); // phone layout sizes the map box from this
    buildDefs(mk('defs', null, svg));
    mk('rect', { class: 'asphalt', x: -0.6, y: -0.6, width: C + 1.2, height: R + 1.2, rx: 0.5 }, svg);
    // water
    const water = []; cell.forEach((v, i) => { if (v === -1) water.push(i); });
    const gW = mk('g', { class: 'water' }, svg);
    const wd = water.map(sq).join('');
    mk('path', { d: wd, class: 'river' }, gW);
    mk('path', { d: wd, class: 'waves' }, gW);
    mk('path', { d: edgesOf(water, i => cell[i] === -1), class: 'bank' }, gW);
    // district fills (click targets)
    const gT = mk('g', { class: 'tiles' }, svg);
    S.tiles.forEach(t => {
      const g = mk('g', { class: 'tile', 'data-id': t.id }, gT);
      const d = t.cells.map(sq).join('');
      mk('path', { d, class: 'body' }, g);
      mk('path', { d, class: 'tex' }, g);
      mk('path', { d, class: 'hatch' }, g);
      tileEls[t.id] = g;
    });
    // streets: every border between different districts / water / map edge
    const C1 = C;
    let sd = '';
    for (let y = 0; y < R; y++) for (let x = 0; x < C1; x++) {
      const a = cell[y * C1 + x];
      if (x + 1 < C1) { const b = cell[y * C1 + x + 1]; if (a !== b && (a >= 0 || b >= 0)) sd += seg(x + 1, y, x + 1, y + 1); }
      if (y + 1 < R) { const b = cell[(y + 1) * C1 + x]; if (a !== b && (a >= 0 || b >= 0)) sd += seg(x, y + 1, x + 1, y + 1); }
      if (a >= 0) { if (x === 0) sd += seg(0, y, 0, y + 1); if (x === C1 - 1) sd += seg(C1, y, C1, y + 1); if (y === 0) sd += seg(x, 0, x + 1, 0); if (y === R - 1) sd += seg(x, R, x + 1, R); }
    }
    const gS = mk('g', { class: 'streets' }, svg);
    mk('path', { d: sd, class: 'street' }, gS);
    mk('path', { d: sd, class: 'marking' }, gS);
    // outlines (status + interaction) and labels
    const gO = mk('g', { class: 'outlines' }, svg), gL = mk('g', { class: 'labels' }, svg);
    S.tiles.forEach(t => {
      const own = new Set(t.cells), e = edgesOf(t.cells, i => own.has(i));
      ol2Els[t.id] = mk('path', { d: e, class: 'ol2' }, gO);
      olEls[t.id] = mk('path', { d: e, class: 'ol' }, gO);
      // anchor: the centroid if it lies inside the district, else the nearest own cell centre
      let ax = t.x, ay = t.y;
      const ci = Math.floor(ay) * C + Math.floor(ax);
      if (cell[ci] !== t.id) {
        let best = Infinity;
        t.cells.forEach(i => { const cx = i % C + 0.5, cy = ((i / C) | 0) + 0.5, d2 = (cx - t.x) ** 2 + (cy - t.y) ** 2; if (d2 < best) { best = d2; ax = cx; ay = cy; } });
      }
      [ax, ay] = warp(ax, ay);
      anchors[t.id] = { x: ax, y: ay };
      const k = t.type === 'park' ? 1 : t.cells.length >= 4 ? 1.35 : t.cells.length >= 3 ? 1.2 : 1; // bigger labels where there is room
      const L = mk('g', { class: 'lbl', transform: `translate(${ax.toFixed(2)} ${ay.toFixed(2)}) scale(${k})` }, gL);
      if (t.type === 'park') {
        L.setAttribute('class', 'lbl park');
        t.cells.forEach(i => { const [wx, wy] = warp(i % C + 0.5, ((i / C) | 0) + 0.5); mk('text', { x: (wx - ax).toFixed(2), y: (wy + 0.18 - ay).toFixed(2), class: 'tree' }, L).textContent = '🌳'; });
        lblEls[t.id] = L; L.q = null; return;
      }
      const top = mk('text', { y: -0.2, class: 'top' }, L);
      L.q = {
        glyph: mk('tspan', { class: 'gl' }, top), pips: mk('tspan', { class: 'pp', dx: 0.04 }, top),
        count: mk('text', { y: 0.27, class: 'count' }, L),
        tired: mk('text', { x: 0.34, y: 0.27, class: 'tired' }, L),
        biz: mk('text', { x: 0.36, y: -0.02, class: 'biz' }, L),
        threat: mk('text', { x: -0.36, y: 0.08, class: 'threat' }, L),
        roll: mk('text', { x: 0.36, y: 0.34, class: 'roll' }, L),
        paper: mk('text', { x: -0.36, y: -0.2, class: 'paperm' }, L),
        oddsBg: mk('rect', { x: -0.3, y: 0.36, width: 0.6, height: 0.26, rx: 0.07, class: 'oddsbg' }, L),
        odds: mk('text', { y: 0.56, class: 'odds' }, L),
      };
      lblEls[t.id] = L;
    });
    // anchor in screen space for FX floaters
    S.tiles.forEach(t => { tileEls[t.id]._anchor = () => screenPoint(t.id); });
    fitBoard();
  }
  function screenPoint(id) {
    const a = anchors[id], m = svg && svg.getScreenCTM();
    if (!a || !m) { const r = tileEls[id].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }
    return { x: m.a * a.x + m.e, y: m.d * a.y + m.f, w: m.a };
  }
  const setText = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };
  const setCls = (el, c) => { if (el.getAttribute('class') !== c) el.setAttribute('class', c); };
  function fitBoard() { /* the SVG scales itself (viewBox + meet); nothing else to do */ }

  // ---------- render ----------
  function render() {
    const heatOn = !!S && S.cfg.heat.enabled !== false;
    if (heatOn && me().heat > 0) introduce('heat', `🔥 Hitting a rival adds heat. The top bar shows your raid chance for when you end the night. ${K('B')} bribes it down.`);
    document.body.classList.toggle('hide-heat', !!S && (!heatOn || !reveal.heat));
    document.body.classList.toggle('hide-build', !!S && S.night < 2);
    if (!S) return;
    renderBoard(); renderTop(); renderNews(); renderTurf(); renderRivals(); renderPanel(); renderTip(); renderHint();
  }

  const SPECIAL_TIPS = {
    docks: t => t.recruitCost ? `⚓ Docks next door. Goons hired there cost $${t.recruitCost}.` : null,
    precinct: t => `🚓 Precinct next door. Own it for −${t.heatDecay} heat a night. Taking it costs +${t.takeHeat} heat.`,
    bridge: () => '🌉 Bridge next door. Bridges are the only way across the river.',
    casino: () => '🎰 Casino next door: the richest block in town, paid on a dice roll each night.',
  };
  function introduceSpecials() {
    if (!S.novice || !myTurn() || notices.length) return;
    for (const t of Engine.owned(S, HUMAN)) for (const n of Engine.neighbors(S, t.id)) {
      const d = S.tiles[n]; if (d.owner === HUMAN || !SPECIAL_TIPS[d.type] || reveal['sp-' + d.type]) continue;
      if (d.type === 'precinct' && !reveal.heat) continue; // heat first, then what cools it
      const tip = SPECIAL_TIPS[d.type](S.cfg.tiles[d.type]); reveal['sp-' + d.type] = true; if (tip) { notices.push(tip); return; }
    }
  }
  function nearSet(steps) { // tiles within `steps` of your turf
    const seen = new Set(Engine.owned(S, HUMAN).map(t => t.id)); let front = [...seen];
    for (let k = 0; k < steps; k++) { const nx = []; front.forEach(id => Engine.neighbors(S, id).forEach(n => { if (!seen.has(n)) { seen.add(n); nx.push(n); } })); front = nx; }
    return seen;
  }
  function renderBoard() {
    introduceSpecials();
    const calm = S.novice && S.night <= S.cfg.eras.nights ? nearSet(2) : null;
    const conn = S.players.map(p => Engine.connectedSet(S, p.id));
    const selT = sel >= 0 ? S.tiles[sel] : null;
    const targets = selT && myTurn() ? new Set(Engine.targetsFrom(S, HUMAN, sel)) : new Set();
    board.classList.toggle('ai', aiBusy);
    board.classList.toggle('mine-turn', myTurn());
    const threats = threatened();
    const fed = fedsForecast();
    const risk = new Set(heatPeek && me().alive ? [...Engine.raidStackTiles(S, HUMAN), ...Engine.raidRacketTiles(S, HUMAN)].map(t => t.id) : []);
    if (fed && fed.tonight) { fed.stacks.forEach(t => risk.add(t.id)); fed.rackets.forEach(t => risk.add(t.id)); }
    const ev = Engine.curEvent(S);
    const contract = ev.contract ? S.contract : -1, nextC = S.nextContract;
    S.tiles.forEach(t => {
      const g = tileEls[t.id], L = lblEls[t.id], q = L.q, pass = Engine.passable(S, t);
      const owner = t.owner >= 0 ? S.players[t.owner] : null;
      const isHQ = !!owner && Engine.isHQ(S, t);
      const cls = ['tile', 't-' + t.type];
      let odds = '', oc = '';
      if (owner) {
        cls.push('owned');
        g.style.setProperty('--pc', owner.color); L.style.setProperty('--pc', owner.color); L.style.setProperty('--on', inkFor(owner.color));
        if (!conn[t.owner].has(t.id)) cls.push('cut');
        if (t.owner === HUMAN) cls.push('mine');
      }
      // rival HQs: your best pooled odds right now
      if (myTurn() && isHQ && t.owner !== HUMAN && !targets.has(t.id)) {
        const pool = Engine.neighbors(S, t.id).reduce((a, n) => a + (S.tiles[n].owner === HUMAN ? Engine.fresh(S.tiles[n]) : 0), 0);
        if (pool > 0) { const o = Engine.fightOdds(S, pool, t.goons, Engine.defBonus(S, t), ev.attackBonus || 0); odds = '🎯' + pct(o.winP); oc = BANDC[band(o.winP)]; }
      }
      let ol = 'ol';
      if (coach && S.night === 1 && !coach.took && sel < 0 && isHQ && t.owner === HUMAN) cls.push('coachme');
      if (t.id === sel) { cls.push('sel'); ol += ' sel'; }
      else if (targets.has(t.id)) {
        const pv = Engine.previewMove(S, HUMAN, sel, t.id, Math.max(1, sendCount(selT)));
        cls.push('target');
        if (pv.kind === 'move') ol += ' target friend';
        else { const b = band(pv.winP); ol += ' target ' + b; odds = pct(pv.winP); oc = BANDC[b]; }
        if (t.id === hover) ol += ' hot';
      } else if (risk.has(t.id)) ol += ' raidrisk' + (fed && fed.tonight && fed.pid === t.owner ? ' feds' : '');
      const rolling = onRoll.get(t.id) === t.owner && t.owner >= 0 && Engine.fresh(t) > 0 && S.current === t.owner;
      let ol2 = 'ol2';
      if (t.id === contract) ol2 += ' contract';
      else if (t.id === nextC) ol2 += ' contract next';
      else if (rolling) ol2 += ' rolling';
      else if (isHQ) ol2 += ' hq' + (t.owner === HUMAN ? ' mine' : '');
      else if (t.biz === 'racket') ol2 += ' neon';
      g.classList.forEach(c => { if (c.startsWith('fx-')) cls.push(c); });
      setCls(g, cls.join(' '));
      setCls(olEls[t.id], ol); setCls(ol2Els[t.id], ol2);
      if (!q) return; // parks: static trees
      const fedHit = fed && fed.tonight && fed.pid === t.owner && risk.has(t.id);
      if (!odds && fedHit) { const st = fed.stacks.some(x => x.id === t.id); odds = st ? `🕴 ${t.goons}→${t.goons - Math.ceil(t.goons / 2)}` : '🕴 SHUT'; oc = '#9cc7ff'; }
      const far = calm && !owner && !calm.has(t.id) && t.id !== hover;
      setCls(L, 'lbl' + (far ? ' far' : '') + (owner ? ' owned' : '') + (t.owner === HUMAN ? ' mine' : '') + (isHQ ? ' hq' : '') + (odds ? ' has-odds' : ''));
      L.style.setProperty('--oc', oc || '#fff');
      setText(q.glyph, isHQ ? '🎩' : GLYPH[t.type] || '');
      setText(q.pips, pass ? pips(t) : '');
      setText(q.count, t.goons);
      q.count.classList.toggle('spent', !!owner && t.goons > 0 && Engine.fresh(t) === 0 && t.tired > 0);
      q.count.classList.toggle('zero', t.goons === 0);
      setText(q.tired, owner && t.tired > 0 ? '💤' : '');
      setText(q.biz, t.biz ? BIZ_ICON[t.biz] : isHQ ? '+' + Engine.defBonus(S, t) : '');
      q.biz.setAttribute('class', 'biz' + (t.biz ? ' ' + t.biz : ''));
      setText(q.threat, threats.has(t.id) ? '⚠' : '');
      setText(q.roll, rolling ? '🔥' : '');
      setText(q.paper, t.id === contract || t.id === nextC ? '📜' : '');
      setText(q.odds, odds);
      if (odds) q.oddsBg.setAttribute('width', 0.14 * odds.length + 0.06), q.oddsBg.setAttribute('x', -(0.14 * odds.length + 0.06) / 2);
      // native tooltip with the full story of the block
      const b = t.biz && S.cfg.business[t.biz], tt = S.cfg.tiles[t.type];
      g.setAttribute('aria-label', tileName(t));
      let title = g.querySelector('title'); if (!title) title = mk('title', null, g);
      setText(title, `${tileName(t)} · ${owner ? owner.name : 'neutral'} · ${t.goons} goon${t.goons === 1 ? '' : 's'}${t.tired ? ` (${t.tired} tired)` : ''}`
        + (b ? `\n${b.label}: ${b.text}` : '')
        + (tt.incomeDice ? `\nPays ${diceText(tt).roll} a night (avg ${diceText(tt).avg})` : '')
        + (tt.recruitCost ? `\nHire here for $${tt.recruitCost}` : '')
        + (tt.heatDecay ? `\nOwner: −${tt.heatDecay} heat a night` : '')
        + (t.type === 'bridge' ? '\nThe only way across the river' : '')
        + (t.id === contract ? '\n📜 Contract tonight' : t.id === nextC ? '\n📜 Contract tomorrow' : '')
        + (owner && !conn[t.owner].has(t.id) ? '\nCut off from HQ: pays nothing' : '')
        + (threats.has(t.id) ? `\n⚠ A rival wins here ${pct(threats.get(t.id))} of the time` : ''));
    });
  }

  function renderTop() {
    const p = me(), h = S.cfg.heat, E = S.cfg.eras;
    const inc = withEvent(S.nextEvent, () => Engine.incomeOf(S, HUMAN));
    const tilde = hasCasino(HUMAN) ? '~' : '';
    const n = Math.min(S.night, Engine.maxNights(S)), era = Engine.eraOf(S, n), inEra = (n - 1) % E.nights + 1;
    $('night').innerHTML = `Era <b>${era + 1}</b> <span class="era">${eraName(era)}</span> · night <b>${inEra}</b>/${E.nights} <span class="dim">(${n}/${Engine.maxNights(S)})</span>`;
    $('night').title = `Era ${era + 1} of ${E.count}: ${eraName(era)}. Each era ends with ★ for turf rank (${E.turf.join('/')}) and income rank (${E.income.join('/')}). Most ★ after night ${Engine.maxNights(S)} wins.`;
    const cut = Engine.owned(S, HUMAN).filter(t => !Engine.connectedSet(S, HUMAN).has(t.id)).reduce((a, t) => a + Engine.tileIncome(S, t), 0);
    if (inc.payroll > 0) introduce('payroll', `Payroll: every block past ${S.cfg.economy.overheadFrom} costs $${S.cfg.economy.overhead} a night.`);
    if (cut > 0) introduce('cut', `Striped blocks are cut off from your 🎩 HQ and pay nothing: −$${cut} a night. Take back the link.`);
    const lost = [inc.payroll ? `$${inc.payroll} payroll` : '', cut > 0 ? `$${cut} cut off` : ''].filter(Boolean);
    $('cash').innerHTML = `$<b>${p.cash}</b> <span class="sub">${tilde ? '≈' : ''}+$${inc.net} next night</span>` +
      (lost.length ? ` <span class="lost">(after ${lost.join(', ')})</span>` : '');
    $('cash').title = `Cash. Next night you get $${inc.net}: what your HQ-connected blocks earn` + (inc.payroll ? `, minus $${inc.payroll} payroll ($${S.cfg.economy.overhead} for every block past ${S.cfg.economy.overheadFrom})` : '') + (cut > 0 ? `. Cut-off blocks would add $${cut} if you reconnect them` : '') + (tilde ? ` (casinos roll ${diceText(S.cfg.tiles.casino).roll} each)` : '') + (evById(S.nextEvent).incomeMult ? `, ${evById(S.nextEvent).label} included` : '');
    const rc = Engine.raidChance(S, p.heat), f = Engine.heatForecast(S, HUMAN);
    let segs = '';
    for (let i = 1; i <= h.max; i++) segs += `<i class="${i <= p.heat ? 'on' : ''}${i <= p.heat && rc >= 0.3 ? ' hot' : ''}"></i>`;
    $('heatMeter').innerHTML = segs;
    $('heatTxt').innerHTML = `<span class="raid ${rc >= 0.2 ? 'raidhot' : ''}">Raid <b>${pct(rc)}</b></span> <span class="dim">heat ${p.heat} · −${f.decay}/night</span>`;
    $('heat').title = `Heat ${p.heat}/${h.max}. Raid chance when you end the night: ${pct(rc)} (${Math.round(h.raidChancePerHeat * 100)}% per heat).\nA raid halves your ${h.raidStacks} biggest crews and shuts your ${h.raidRackets || 0} richest rackets. Hover to see them outlined.\nHeat falls ${f.decay} a night.\nHit a rival +${h.hitRival}, hit an HQ +${h.hitHQ}, take a precinct +${S.cfg.tiles.precinct.takeHeat || 0}, take an empty block +${h.takeNeutral}.`;
    const bb = $('bribeBtn'), bc = Engine.bribeCost(S), bribed = p.bribes >= h.bribesPerNight;
    const after = Engine.raidChance(S, Math.max(0, p.heat - h.bribeAmount));
    bb.innerHTML = bribed ? 'Bribed ✓' : `Bribe $${bc}: raid ${pct(rc)}→${pct(after)}`;
    bb.title = bribed ? 'One bribe a night. The cops are already paid.' : `B: raid chance ${pct(rc)} → ${pct(after)}`;
    bb.disabled = !myTurn() || p.heat <= 0 || p.cash < bc || bribed;
    $('undoBtn').disabled = !myTurn() || !undoStack.length;
    const done = S.over || !p.alive;
    const risky = !done && myTurn() && rc >= 0.2;
    $('endBtn').textContent = done ? 'New game ▸' : risky ? `End Night · raid ${pct(rc)}` : 'End Night ▸';
    $('endBtn').classList.toggle('risky', risky);
    $('endBtn').disabled = !myTurn() && !done;
    const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0 && Engine.targetsFrom(S, HUMAN, t.id).length);
    $('endBtn').classList.toggle('nudge', myTurn() && !anyFresh && p.cash < minHire());
  }

  // The Feds raid the boss with the most blocks at dawn of a Feds night. Known a night ahead.
  function fedsForecast() {
    if (!S || S.over) return null;
    const tonight = !!Engine.curEvent(S).fedsRaid, tomorrow = !!evById(S.nextEvent).fedsRaid;
    if (!tonight && !tomorrow) return null;
    const pid = Engine.fedsTarget(S); if (pid < 0) return null;
    return { pid, tonight, tomorrow, stacks: Engine.raidStackTiles(S, pid), rackets: Engine.raidRacketTiles(S, pid) };
  }
  function renderNews() {
    const a = Engine.curEvent(S), b = evById(S.nextEvent);
    const fedLine = e => { if (!e.fedsRaid) return ''; const t = Engine.fedsTarget(S); return t < 0 ? '' : `<span class="mk">🕴 Right now that's <b>${t === HUMAN ? 'you' : S.players[t].name}</b> (${Engine.owned(S, t).length} blocks)</span>`; };
    const mark = (e, id) => e.fedsRaid ? fedLine(e) : e.contract && id >= 0 ? `<span class="mk">📜 marked: <b>${tileName(S.tiles[id])}</b>${S.tiles[id].owner >= 0 ? ` (${S.players[S.tiles[id].owner].id === HUMAN ? 'yours' : S.players[S.tiles[id].owner].name + "'s"})` : ' (neutral)'}</span>` : '';
    const n = Math.min(S.night, Engine.maxNights(S)), E = S.cfg.eras, left = E.nights - ((n - 1) % E.nights);
    const html = `<div class="paper"><div class="mast">THE NIGHT EDITION <span>· ${left === 1 ? 'ERA ENDS AT DAWN' : `era ends in ${left} nights`}</span></div>
      <div class="item ${a.id === 'quiet' ? 'quiet' : ''}"><span class="when">TONIGHT</span><b>${a.label || 'Quiet night'}</b><span>${a.text || ''} ${mark(a, S.contract)}</span></div>
      <div class="item next ${b.id === 'quiet' ? 'quiet' : ''}"><span class="when">TOMORROW</span><b>${b.label}</b><span>${b.text} ${mark(b, S.nextContract)}</span></div></div>`;
    if ($('news').innerHTML !== html) $('news').innerHTML = html;
  }

  function renderTurf() {
    const walk = Engine.walkableCount(S);
    $('turfSegs').innerHTML = S.players.map(p => {
      const n = Engine.owned(S, p.id).length;
      if (!n) return '';
      return `<div style="width:${(100 * n / walk).toFixed(2)}%;--pc:${p.color};--on:${inkFor(p.color)}" title="${p.name}: ${n}/${walk} blocks">${n}</div>`;
    }).join('');
    const d = S.cfg.victory.dominance;
    $('turfMark').style.left = (100 * d) + '%';
    $('turfMark').firstChild.textContent = `${Math.ceil(walk * d)} blocks = instant win`;
    const lead = Math.max(...S.players.map(p => Engine.owned(S, p.id).length));
    $('turfMark').classList.toggle('hidden', lead < walk * d * 0.65);
  }

  function renderRivals() {
    const st = Engine.eraStandings(S), fed = fedsForecast();
    $('rivals').innerHTML = S.players.map(p => {
      const n = Engine.owned(S, p.id).length, inc = Engine.incomeOf(S, p.id).net, rc = Engine.raidChance(S, p.heat), r = st[p.id];
      const acting = aiBusy && S.current === p.id && !S.over;
      return `<div class="boss${p.alive ? '' : ' dead'}${acting ? ' acting' : ''}" style="--pc:${p.color}">
        <span class="chip"></span><span class="name">${p.id === HUMAN ? 'You' : p.name} <span class="blk" title="Blocks owned">▦ ${n}</span>${fed && fed.pid === p.id ? ` <span class="fedtag" title="The Feds raid the boss with the most blocks ${fed.tonight ? 'at dawn' : 'tomorrow night'}">🕴 ${fed.tonight ? 'Feds at dawn' : 'Feds tomorrow'}</span>` : ''}</span><span class="pts" title="Points so far">★ ${p.points}</span>
        <span class="nums"><span>$<b>${p.cash}</b> · +$${inc}/night</span>${S.cfg.heat.enabled !== false ? `<span class="${rc >= 0.3 ? 'hot' : ''}">heat <b>${p.heat}</b>·${pct(rc)}</span>` : ''}</span>
        ${p.alive ? `<span class="eranow" title="Points this boss would score if the era ended right now">era now: <b>+${r.turfPts}</b> turf <b>+${r.incomePts}</b> income</span>` : `<span class="eranow">out since night ${p.eliminatedNight}</span>`}</div>`;
    }).join('');
    $('skipBtn').classList.toggle('hidden', !aiBusy || fast);
  }

  // ---------- floating panel / tooltip placement ----------
  function relRect(el) {
    const w = $('boardWrap').getBoundingClientRect(), r = el.getBoundingClientRect();
    return { x: r.left - w.left, y: r.top - w.top, w: r.width, h: r.height };
  }
  const overlap = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  // put a w×h box next to `box`, on the side that covers the least of `avoid`
  function placeNear(box, w, h, avoid, prefer) {
    const wrap = $('boardWrap'), W = wrap.clientWidth, H = wrap.clientHeight, g = 8;
    const c = [
      [box.x + box.w + g, box.y + box.h / 2 - h / 2], [box.x - w - g, box.y + box.h / 2 - h / 2],
      [box.x + box.w / 2 - w / 2, box.y + box.h + g], [box.x + box.w / 2 - w / 2, box.y - h - g],
      [box.x + box.w + g, box.y + box.h + g], [box.x - w - g, box.y + box.h + g],
      [box.x + box.w + g, box.y - h - g], [box.x - w - g, box.y - h - g],
    ];
    let best = null, bestS = Infinity;
    c.forEach(([x, y], i) => {
      const cx = Math.max(0, Math.min(W - w, x)), cy = Math.max(0, Math.min(H - h, y)), r = { x: cx, y: cy, w, h };
      let sc = (Math.abs(cx - x) + Math.abs(cy - y)) * 40 + i * (prefer === i ? -50 : 2);
      avoid.forEach(a => { sc += overlap(r, a) * (a.weight || 1); });
      if (sc < bestS) { bestS = sc; best = r; }
    });
    return best;
  }

  function renderPanel() {
    const panel = $('sendPanel');
    if (sel < 0 || !myTurn()) { panel.classList.add('hidden'); return; }
    const t = S.tiles[sel], f = Engine.fresh(t), c = hireCost(t), cash = me().cash;
    panel.classList.remove('hidden');
    $('pTitle').innerHTML = `${Engine.isHQ(S, t) ? '🎩' : GLYPH[t.type] || ''} ${tileName(t)}${t.biz ? ` · ${BIZ_ICON[t.biz]} ${S.cfg.business[t.biz].label}` : ''}`;
    $('sendTxt').textContent = f ? `send ${sendCount(t)}/${f}` : (t.goons <= 1 && t.tired === 0 ? '1 holds the corner' : 'all tired');
    panel.querySelector('[data-a=less]').disabled = !f || sendCount(t) <= 1;
    panel.querySelector('[data-a=more]').disabled = !f || sendCount(t) >= f;
    $('hire1').textContent = `+1 goon $${c}`; $('hire1').disabled = cash < c;
    $('hire1').classList.toggle('cheap', c < S.cfg.economy.recruitCost);
    const n5 = Math.min(5, Math.floor(cash / c));
    $('hire5').textContent = n5 >= 2 && n5 < 5 ? `+${n5} $${n5 * c}` : `+5 $${5 * c}`; $('hire5').disabled = n5 < 2;
    const B = S.cfg.business;
    const SHORT = { racket: k => `${k.incomeMult}× $`, safehouse: k => `+${k.defense} def`, front: k => `−${k.heatDecay} heat +$${k.income}` };
    $('bizRow').innerHTML = Object.keys(B).map(kind => {
      const k = B[kind], can = Engine.canBuild(S, HUMAN, sel, kind), here = t.biz === kind;
      return `<button data-a="build" data-kind="${kind}" class="bizBtn ${kind}${here ? ' here' : ''}" ${can.ok ? '' : 'disabled'} title="${k.key}: ${k.label} $${k.cost}. ${k.text}${can.ok ? '' : ` (${here ? 'already here' : can.reason})`}">`
        + `<span class="ic">${BIZ_ICON[kind]}</span><span class="nm">${k.label}</span><small><b>$${k.cost}</b> ${SHORT[kind] ? SHORT[kind](k) : ''}</small></button>`;
    }).join('');
    const box = relRect(tileEls[sel]);
    const avoid = [box].concat(Engine.targetsFrom(S, HUMAN, sel).map(id => Object.assign(relRect(tileEls[id]), { weight: 3 })));
    const r = placeNear(box, panel.offsetWidth, panel.offsetHeight, avoid);
    panel.style.left = r.x + 'px'; panel.style.top = r.y + 'px';
  }

  function renderTip() {
    const tip = $('tip');
    const selT = sel >= 0 ? S.tiles[sel] : null;
    if (!selT || hover < 0 || hover === sel || !myTurn() || !Engine.targetsFrom(S, HUMAN, sel).includes(hover)) { tip.classList.add('hidden'); return; }
    const d = S.tiles[hover], n = sendCount(selT), f = Engine.fresh(selT);
    if (n < 1) { // HQ guard
      tip.style.setProperty('--c', '#f0b83a');
      tip.innerHTML = `<div class="v">🎩 HQ GUARD</div><div class="m">${HQ_KEEP} goons stay home while a rival is near.</div><div class="d">Scroll up to send some anyway.</div>`;
      tip.classList.remove('hidden');
      const bx = relRect(tileEls[hover]); tip.style.left = (bx.x + bx.w + 8) + 'px'; tip.style.top = bx.y + 'px';
      return;
    }
    const pv = Engine.previewMove(S, HUMAN, sel, hover, n);
    if (!pv.ok) { tip.classList.add('hidden'); return; }
    let html, col;
    const tt = S.cfg.tiles[d.type], perks = [];
    if (tt.recruitCost) perks.push(`⚓ hire here for $${tt.recruitCost}`);
    if (tt.heatDecay) perks.push(`🚓 owning it cools −${tt.heatDecay} heat/night`);
    if (d.type === 'bridge') perks.push('🌉 chokepoint across the river');
    if (pv.contract) { const ce = contractEv(); perks.push(`📜 hold at dawn: +$${ce ? ce.contract.cash : 0} +${ce ? ce.contract.points : 0}★`); }
    if (pv.kind === 'move') {
      col = '#9cc7ff';
      html = `<div class="v">MOVE → ${n}</div><div class="d">${tileName(d)}: they arrive tired${perks.length ? ' · ' + perks.join(' · ') : ''}</div>`;
    } else {
      const b = band(pv.winP); col = BANDC[b];
      const bt = bonusText(d);
      const vs = d.owner < 0 ? `vs ${d.goons} local${d.goons === 1 ? '' : 's'}` : `vs ${d.goons} goon${d.goons === 1 ? '' : 's'}${bt ? ' ' + bt : ''}`;
      const verb = pv.kind === 'hitHQ' ? 'TAKE THE HQ' : pv.kind === 'hit' ? 'HIT' : 'TAKE';
      const keep = pv.survMin === pv.survMax ? `keep ${pv.survMax}` : `keep ${pv.survMin}–${pv.survMax}`;
      const adv = !S.novice || S.night > S.cfg.eras.nights; // first game: keep the tooltip to the essentials until era 2
      const bits = adv ? [keep] : [];
      if (adv && pv.momentumP > 0) bits.push(`🔥 ${pct(pv.momentumP)} on a roll`);
      if (pv.heat > 0) { const hp = me().heat; bits.push(`raid ${pct(Engine.raidChance(S, hp))}→${pct(Engine.raidChance(S, hp + pv.heat))}`); }
      if (pv.loot) bits.push(`<span class="loot">+$${pv.loot} loot</span>`);
      if (pv.kind === 'hitHQ') bits.push(`<span class="loot">+${S.cfg.hqFall.points}★ & half their cash</span>`);
      const extra = [vs + ' + d6 each'];
      if (pv.atkBonus) extra.push(`+${pv.atkBonus} attack (${Engine.curEvent(S).label})`);
      if (pv.winP < 1) extra.push(`if it fails they keep ~${pv.defenderLeft}, you lose ${n}`);
      let ladder = '';
      if (f > 1 && adv) {
        const lo = Math.max(1, Math.min(n - 2, f - 4)), hi = Math.min(f, lo + 4);
        for (let k = lo; k <= hi; k++) {
          const p = Engine.previewMove(S, HUMAN, sel, hover, k).winP;
          ladder += `<span class="${k === n ? 'cur' : ''}" style="color:${BANDC[band(p)]}">${k}→${pct(p)}</span>`;
        }
        ladder = `<div class="ladder"><span class="lbl">send</span>${ladder}<span class="lbl">wheel ±</span></div>`;
      }
      html = `<div class="v"><span class="pc">${pct(pv.winP)}</span> WIN <span class="verb">${verb}</span></div>
        ${bits.length ? `<div class="m">${bits.join(' · ')}</div>` : ''}<div class="d">${tileName(d)}${d.biz ? ' ' + BIZ_ICON[d.biz] + ' ' + S.cfg.business[d.biz].label.toLowerCase() : ''} · ${(adv ? extra : extra.slice(0, 1)).join(' · ')}</div>`
        + (perks.length ? `<div class="d perk">${perks.join(' · ')}</div>` : '') + ladder;
    }
    tip.style.setProperty('--c', col);
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    const box = relRect(tileEls[hover]), sb = relRect(tileEls[sel]);
    const avoid = [Object.assign(box, { weight: 5 }), Object.assign(sb, { weight: 5 })];
    if (!$('sendPanel').classList.contains('hidden')) avoid.push(Object.assign(relRect($('sendPanel')), { weight: 2 }));
    const dx = d.x - selT.x, dy = d.y - selT.y;
    const prefer = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 0 : 1) : (dy > 0 ? 2 : 3);
    const r = placeNear(box, tip.offsetWidth, tip.offsetHeight, avoid, prefer);
    tip.style.left = r.x + 'px'; tip.style.top = r.y + 'px';
  }

  function coachLine() {
    if (!coach || !myTurn()) return null;
    const p = me(), n = S.night;
    const anyMove = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0 && Engine.targetsFrom(S, HUMAN, t.id).length);
    if (n === 1) {
      if (!coach.took && sel < 0) return touchUI ? `① <b>Tap</b> your 🎩 HQ to select it.` : `① <b>Left-click</b> your 🎩 HQ to select it.`;
      if (!coach.took) return touchUI ? `② <b>Tap</b> a glowing block to see your odds, <b>tap again</b> to attack.` : `② <b>Right-click</b> a glowing block to attack it. The % is your chance to win.`;
      if (anyMove) return `③ Keep taking blocks while you have fresh goons.`;
      return `④ Out of fresh goons. Press <b>End Night</b> (${K('Space')}) to get paid.`;
    }
    if (n === 2) return !coach.hired ? `You have $${p.cash}. Select a block and press ${K('R')} to hire a goon: $${S.cfg.economy.recruitCost}.`
      : `📰 Street news (${window.matchMedia && matchMedia('(max-width: 700px)').matches ? 'under the map, tap to open' : 'top right'}) shows tonight's event and tomorrow's.`;
    if (n === 3 && !coach.built) return `Select a block deep in your turf. Press ${K('K')} for a racket: ${S.cfg.business.racket.incomeMult}× income.`;
    return null;
  }
  function renderHint() {
    let h;
    if (!S) h = '';
    else if (S.over) h = 'Game over. ' + K('N') + ' for a new game.';
    else if (!me().alive) h = 'You got whacked. ' + K('N') + ' for a new game.';
    else if (aiBusy) h = `${S.players[S.current].name} is moving. Hold ${K('Space')} or press Skip to fast-forward.`;
    else if (sel < 0) {
      const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0);
      h = anyFresh ? (touchUI ? `Tap one of your blocks. End Night when you're done.` : `Left-click one of your blocks. ${K('Space')} ends the night.`)
                   : `All your goons are tired. Select a block to hire or build, or press ${K('Space')} to end the night.`;
    } else {
      const t = S.tiles[sel], f = Engine.fresh(t);
      h = f ? (touchUI ? `Tap a glowing block twice to send ${sendCount(t)}. − + change how many.` : `Right-click a glowing block to send ${sendCount(t)}. Scroll to change how many. ${K('R')} hires.`)
            : `No fresh goons here. ${K('R')} hires one for $${hireCost(t)}.`;
    }
    if (S && myTurn()) {
      const p = me(), rc = Engine.raidChance(S, p.heat), h2 = S.cfg.heat;
      if (rc >= 0.3 && !coachLine()) {
        const after = Engine.raidChance(S, Math.max(0, p.heat - h2.bribeAmount));
        h += `<span class="warn">🚨 ${pct(rc)} raid chance when you end the night.${p.bribes < h2.bribesPerNight ? ` ${K('B')} bribes it to ${pct(after)} for $${Engine.bribeCost(S)}.` : ''}</span>`;
      }
    }
    const fed = S && myTurn() ? fedsForecast() : null;
    if (fed && fed.tonight && fed.pid === HUMAN) {
      const r = fed.rackets.length, rv = S.players.filter(q => q.alive && q.id !== HUMAN).map(q => Engine.owned(S, q.id).length);
      h = `<span class="warn" style="margin:0">🕴 The Feds raid you at dawn: your ${fed.stacks.length} biggest crews are halved${r ? ` and ${r} racket${r > 1 ? 's' : ''} shut` : ''} (marked 🕴). Spread your goons, or drop below ${Math.max(0, ...rv)} blocks.</span>`;
    }
    let c = coachLine();
    const firstSteps = coach && S.night === 1 && !coach.took;
    if (notices.length && S && myTurn() && !firstSteps) {
      if (!noticeAt) noticeAt = Date.now();
      c = null; h = `<span class="noticeTxt">${notices[0]}</span>`;
    }
    if (c) h = `<span class="coachTxt">${c}</span> <button class="skipTips" id="skipTips">skip tips</button>`;
    $('hint').classList.toggle('coach', !!c || (notices.length > 0 && noticeAt > 0));
    $('hint').innerHTML = h;
  }

  // ---------- events -> log + fx ----------
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const dieFace = v => `<i class="die">${v >= 1 && v <= 6 ? "⚀⚁⚂⚃⚄⚅"[v - 1] : v}</i>`;
  function describe(ev) {
    const t = ev.to != null ? S.tiles[ev.to] : ev.tile != null && ev.tile >= 0 ? S.tiles[ev.tile] : null;
    const upset = ev.roll && ((ev.type === 'capture' && ev.roll.winP < 0.35) || (ev.type === 'repelled' && ev.roll.winP >= 0.65));
    const tag = (upset ? ` <span class="upset">UPSET (${pct(ev.roll.winP)})</span>` : '') + (ev.momentum && ev.pid === HUMAN ? ' 🔥 on a roll' : '') + (ev.loot ? ` <span class="loot">+$${ev.loot} loot</span>` : '');
    switch (ev.type) {
      case 'nightStart': { const e = evById(ev.event); return { cls: 'night', html: `— Night ${ev.night} · Era ${ev.era + 1} · ${e.label} —` }; }
      case 'capture':
        if (ev.kind === 'hitHQ') return { cls: 'big', html: `${who(ev.pid)} stormed ${poss(ev.prevOwner)} HQ${tag}` };
        if (ev.prevOwner >= 0) return { cls: upset ? 'big' : '', html: `${who(ev.pid)} hit ${poss(ev.prevOwner)} ${tileName(t)}${tag}` };
        return { cls: upset || ev.momentum ? '' : 'minor', html: `${who(ev.pid)} took the ${tileName(t)}${tag}` };
      case 'repelled': return { cls: upset ? 'big' : '', html: `${cap(who(ev.defender))} ${ev.defender < 0 ? 'ran off' : 'fought off'} ${whom(ev.pid)} at the ${tileName(t)} ${dieFace(ev.roll.a)}vs${dieFace(ev.roll.d)}${tag}` };
      case 'raid': {
        const g = ev.hit.reduce((a, h) => a + (h.lost || 0), 0), r = ev.hit.filter(h => h.racket).length;
        return { cls: 'big', html: `${ev.by === 'feds' ? '🕴 The Feds raid' : '🚨 Cops raid'} ${who(ev.pid)}: ${g} goons pinched${r ? `, ${r} racket${r > 1 ? 's' : ''} shut` : ''}` };
      }
      case 'hqFall': {
        const nh = ev.newHq >= 0 ? S.tiles[ev.newHq] : null;
        return { cls: 'big', html: `🏚 ${cap(poss(ev.pid))} HQ falls to ${whom(ev.by)}: +$${ev.cash}, +${ev.points}★${ev.flipped.length ? `, ${ev.flipped.length} block${ev.flipped.length === 1 ? "" : "s"} flip` : ""}.${nh ? ` ${ev.pid === HUMAN ? 'You flee' : who(ev.pid) + ' flees'} to the ${tileName(nh)}.` : ''}` };
      }
      case 'eliminated': return { cls: 'big', html: `☠ ${who(ev.pid)} ${ev.pid === HUMAN ? 'are' : 'is'} finished. No blocks left.` };
      case 'bribe': return { cls: 'minor', html: `${who(ev.pid)} paid off the cops (heat ${ev.heat})` };
      case 'build': { const b = S.cfg.business[ev.kind]; return { html: `${who(ev.pid)} opened a ${BIZ_ICON[ev.kind]} ${b.label.toLowerCase()} at the ${tileName(t)}` }; }
      case 'contract':
        return ev.pid >= 0 ? { cls: 'big', html: `📜 ${who(ev.pid)} ${ev.pid === HUMAN ? 'cash' : 'cashes'} the contract on the ${tileName(t)}: <span class="loot">+$${ev.cash} +${ev.points}★</span>` }
                           : { cls: 'minor', html: `📜 Nobody held the ${tileName(t)}. The contract lapses.` };
      case 'era': {
        const st = ev.standings.filter(r => S.players[r.pid].alive || r.total).sort((a, b) => b.total - a.total);
        return { cls: 'era', html: `★ END OF ERA ${ev.era + 1}: ` + st.map(r => `${who(r.pid)} +${r.total}`).join(' · ') };
      }
      case 'turnStart':
        return ev.pid === HUMAN && ev.income ? { cls: 'minor', html: `${who(HUMAN)} collected $${ev.income} in protection${ev.payroll ? ` (after $${ev.payroll} payroll)` : ''}` } : null;
      case 'gameOver': return { cls: 'big', html: `${who(ev.winner)} ${ev.winner === HUMAN ? 'run' : 'runs'} the city (${ev.reason})` };
    }
    return null;
  }
  function addLog(item) {
    const log = $('log'), div = document.createElement('div');
    div.className = item.cls || ''; div.innerHTML = item.html;
    log.appendChild(div);
    while (log.children.length > UI_CFG.logLines) log.removeChild(log.firstChild);
  }
  const fxApi = {
    tileEl: id => tileEls[id], labelEl: id => lblEls[id], point: id => screenPoint(id), board,
    get state() { return S; }, get fast() { return fast || spaceHeld; }, evById: id => evById(id),
  };

  // render first, then let FX react to each event
  function flush() {
    const evs = Engine.drainEvents(S);
    evs.forEach(ev => {
      if (coach && ev.pid === HUMAN) { if (ev.type === 'capture') coach.took++; if (ev.type === 'recruit') coach.hired = true; if (ev.type === 'build') coach.built = true; }
      if (ev.type === 'turnStart') onRoll.forEach((pid, id) => { if (pid === ev.pid) onRoll.delete(id); });
      if (ev.type === 'capture') { onRoll.delete(ev.to); if (ev.momentum) onRoll.set(ev.to, ev.pid); }
    });
    render();
    let era = null;
    evs.forEach(ev => {
      if (nightRecap && ev.type === 'capture' && ev.prevOwner === HUMAN) nightRecap.fromYou[ev.pid] = (nightRecap.fromYou[ev.pid] || 0) + 1;
      const d = describe(ev); if (d) addLog(d);
      if (ev.type === 'raid' && ev.pid === HUMAN) {
        const g = ev.hit.reduce((a, h) => a + (h.lost || 0), 0), r = ev.hit.filter(h => h.racket).length;
        noticeAt = 0; notices.unshift(`🚨 Raided: ${g} goons pinched${r ? `, ${r} racket${r > 1 ? 's' : ''} shut` : ''}. to cut the odds.`);
      }
      if (ev.type === 'nightStart' && coach && ev.night >= 4) retireCoach();
      if (ev.type === 'era') era = ev;
      if (window.FX) FX.handle(ev, fxApi);
    });
    if (S.over || !me().alive) showGameOver();
    else if (era && !(fast || spaceHeld)) showEra(era);
    else if (era) pendingEra = era; // shown when the AI turns finish
  }

  // ---------- player actions ----------
  const REASONS = {
    'not enough cash': () => 'Not enough cash.',
    'no heat': () => 'No heat to cool down.',
    'already bribed tonight': () => 'One bribe a night. The cops are already paid.',
    'nothing to squeeze': () => 'This block has no income to squeeze.',
  };
  const why = r => (REASONS[r] ? REASONS[r]() : r && r.startsWith('already a') ? `One business per block: this is ${r.replace('already ', '')}.` : r);
  function act(fn) { // snapshot -> engine call -> undo bookkeeping
    if (!myTurn()) return null;
    ackNotice();
    snapshot();
    const r = fn();
    if (!r.ok) { undoStack.pop(); flashHint(why(r.reason)); }
    flush();
    return r;
  }
  function doRecruit(n) { if (sel >= 0) act(() => Engine.recruit(S, HUMAN, sel, n)); }
  function doBribe() { if (S.cfg.heat.enabled === false) return; act(() => Engine.bribe(S, HUMAN)); }
  function doBuild(kind) {
    if (sel < 0) return;
    if (S.night < 2) { flashHint('Businesses open from night 2. Tonight: take blocks.'); return; }
    act(() => Engine.build(S, HUMAN, sel, kind));
  }
  function doMove(to) {
    const from = sel, t = S.tiles[from];
    if (sendCount(t) < 1) { flashHint(`Your 🎩 HQ keeps ${HQ_KEEP} goons home while a rival is near. Scroll up to send anyway.`); return; }
    snapshot();
    const r = Engine.move(S, HUMAN, from, to, sendCount(t));
    if (!r.ok) { undoStack.pop(); flashHint(why(r.reason)); return; }
    if (r.result.kind !== 'move' || S.over) undoStack = []; // dice were rolled: no take-backs
    if (Engine.fresh(S.tiles[from]) < 1 || S.tiles[from].owner !== HUMAN) select(-1);
    else sendN = null;
    flush();
  }
  function select(id) { sel = id; sendN = null; armed = -1; }
  function adjustSend(d) {
    if (sel < 0 || !myTurn()) return;
    const t = S.tiles[sel], f = Engine.fresh(t);
    if (!f) return;
    sendN = Math.max(1, Math.min(f, sendCount(t) + d));
    if (sendN === f) sendN = null;
    render();
  }
  let hintTimer = 0;
  function flashHint(msg) {
    clearTimeout(hintTimer);
    hintTimer = setTimeout(renderHint, 2200);
    setTimeout(() => { $('hint').innerHTML = `<span class="warn" style="margin:0">${msg}</span>`; }, 0);
  }

  function endNight() {
    if (S && (S.over || !me().alive) && !aiBusy) { showStart(false); return; }
    if (!myTurn()) return;
    ackNotice(true);
    select(-1); hover = -1; undoStack = [];
    nightRecap = { before: S.players.map(p => Engine.owned(S, p.id).length), fromYou: {} };
    Engine.endTurn(S);
    flush();
    runAI();
  }

  // ---------- AI turns ----------
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function runAI() {
    const token = gameToken;
    aiBusy = true; fast = false; render();
    const banner = $('banner');
    while (S && !S.over && S.current !== HUMAN && token === gameToken && me().alive) {
      const pid = S.current, p = S.players[pid];
      banner.textContent = `${p.name}'s night…`; banner.style.setProperty('--pc', p.color);
      banner.classList.add('hidden');
      if (!(fast || spaceHeld)) { void banner.offsetWidth; banner.classList.remove('hidden'); }
      render();
      if (!(fast || spaceHeld)) await wait(UI_CFG.aiTurnPause);
      let fails = 0;
      for (let i = 0; token === gameToken && !S.over && S.current === pid; i++) {
        let a;
        try { a = i >= UI_CFG.maxAiActions || fails >= 3 ? { type: 'end' } : getAI().planNext(S, pid); }
        catch (e) { console.warn('AI.planNext failed — using fallback AI', e); aiBroken = true; a = FallbackAI.planNext(S, pid); }
        if (!a || a.type === 'end') { Engine.endTurn(S); flush(); break; }
        let r;
        try { r = getAI().apply(S, a); } catch (e) { console.warn('AI.apply failed — using fallback AI', e); aiBroken = true; r = { ok: false }; }
        if (!r || !r.ok) fails++;
        flush();
        const fight = r && r.ok && r.result && r.result.kind !== 'move';
        if (!(fast || spaceHeld) && r && r.ok) await wait(fight ? UI_CFG.aiFightDelay : UI_CFG.aiDelay);
      }
      if (token !== gameToken) return;
      if (fast || spaceHeld) await wait(0); // let the browser paint between turns
    }
    banner.classList.add('hidden');
    if (token !== gameToken) return;
    if (nightRecap && S && !S.over && me().alive) {
      const parts = S.players.filter(p => p.id !== HUMAN && p.alive).map(p => {
        const d = Engine.owned(S, p.id).length - nightRecap.before[p.id], y = nightRecap.fromYou[p.id] || 0;
        return `${who(p.id)} ${d >= 0 ? '+' : ''}${d}${y ? ` <span style="color:var(--fail)">(${y} from you)</span>` : ''}`;
      });
      addLog({ cls: 'recap', html: 'While you slept: ' + parts.join(' · ') });
      const th = threatened().size;
      const hqT = S.tiles.find(t => t.owner === HUMAN && Engine.isHQ(S, t));
      const fed = fedsForecast();
      if (fed && fed.tonight && fed.pid === HUMAN) { /* renderHint shows the Feds warning */ }
      else if (hqT && threatened().has(hqT.id)) flashHint(`⚠ Your 🎩 HQ is under threat (${pct(threatened().get(hqT.id))}). Hire there (${K('R')}) or keep goons home.`);
      else if (th) flashHint(`⚠ ${th} of your blocks ${th > 1 ? 'are' : 'is'} under threat. Reinforce or strike first.`);
    }
    nightRecap = null;
    aiBusy = false; fast = false;
    render();
    if (pendingEra && S && !S.over) { const e = pendingEra; pendingEra = null; showEra(e); }
  }

  // ---------- input ----------
  const tileFromEvent = e => { const g = e.target.closest && e.target.closest('.tile'); return g ? +g.dataset.id : -1; };
  // Mouse: left click selects (your blocks) or deselects; right click on a glowing block moves/attacks.
  // Touch/pen: tap your block to select; tap a glowing block to see the odds, tap it again to commit.
  const setTouch = on => { if (touchUI !== on) { touchUI = on; document.body.classList.toggle('touch', on); if (S) render(); } };
  document.body.classList.toggle('touch', touchUI);
  document.addEventListener('pointerdown', e => setTouch(e.pointerType === 'touch' || e.pointerType === 'pen'), true);
  board.addEventListener('click', e => {
    const id = tileFromEvent(e); if (id < 0 || !myTurn()) { if (myTurn()) { select(-1); render(); } return; }
    const t = S.tiles[id];
    if (touchUI) hover = id;
    if (touchUI && sel >= 0 && id !== sel && Engine.targetsFrom(S, HUMAN, sel).includes(id)) {
      if (armed === id) { armed = -1; doMove(id); return; }
      armed = id; hover = id; render(); return;
    }
    if (touchUI && id === sel) select(-1);
    else if (t.owner === HUMAN && id !== sel) select(id); else if (t.owner !== HUMAN) select(-1);
    render();
  });
  board.addEventListener('contextmenu', e => {
    e.preventDefault();
    const id = tileFromEvent(e); if (!myTurn()) return;
    if (sel >= 0 && id >= 0 && id !== sel && Engine.targetsFrom(S, HUMAN, sel).includes(id)) { doMove(id); return; }
    select(-1); render();
  });
  board.addEventListener('mouseover', e => {
    const id = tileFromEvent(e);
    if (touchUI && armed >= 0 && id !== armed) return; // a finger's emulated hover must not move the odds off the armed target
    if (id !== hover) { hover = id; if (sel >= 0 || (S && S.novice)) { renderBoard(); } renderTip(); }
  });
  board.addEventListener('mouseleave', () => { if (touchUI && armed >= 0) return; hover = -1; renderTip(); });
  // phone layout hooks: the paper ticker opens on tap, the log hides behind a button
  $('news').addEventListener('click', () => $('news').classList.toggle('open'));
  if ($('logBtn')) $('logBtn').addEventListener('click', () => document.body.classList.toggle('show-log'));
  $('boardWrap').addEventListener('wheel', e => {
    if (sel < 0 || !myTurn()) return;
    e.preventDefault(); adjustSend(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  $('sendPanel').addEventListener('click', e => {
    const a = e.target.closest('button'); if (!a || a.disabled) return;
    ({ less: () => adjustSend(-1), more: () => adjustSend(1), hire1: () => doRecruit(1), hire5: () => doRecruit(5), build: () => doBuild(a.dataset.kind) })[a.dataset.a]();
  });
  $('bribeBtn').addEventListener('click', doBribe);
  ['heat', 'bribeBtn'].forEach(id => {
    $(id).addEventListener('mouseenter', () => { heatPeek = true; if (S) renderBoard(); });
    $(id).addEventListener('mouseleave', () => { heatPeek = false; if (S) renderBoard(); });
  });
  $('undoBtn').addEventListener('click', undo);
  $('endBtn').addEventListener('click', endNight);
  $('skipBtn').addEventListener('click', () => { fast = true; $('banner').classList.add('hidden'); render(); });
  $('helpBtn').addEventListener('click', () => showStart(true));
  $('hint').addEventListener('click', e => { if (e.target.id === 'skipTips') { retireCoach(); render(); } });

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') $('ovGo') && $('ovGo').click(); return; }
    const overlayOpen = !$('overlay').classList.contains('hidden');
    if (overlayOpen) {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) { const b = $('ovGo'); if (b) b.click(); } }
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === ' ') {
      e.preventDefault();
      if (aiBusy) { spaceHeld = true; $('banner').classList.add('hidden'); return; }
      if (!e.repeat) endNight();
      return;
    }
    if (e.ctrlKey || e.metaKey) { if (k === 'z') { e.preventDefault(); undo(); } return; }
    const bizKey = S && Object.keys(S.cfg.business).find(kind => S.cfg.business[kind].key.toLowerCase() === k);
    if (k === 'escape') { select(-1); render(); }
    else if (k === 'u') undo();
    else if (k === 'r') doRecruit(e.shiftKey ? 5 : 1);
    else if (bizKey) doBuild(bizKey);
    else if (k === 'b') doBribe();
    else if (k === '+' || k === '=' || k === 'arrowup' || e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); adjustSend(1); }
    else if (k === '-' || k === '_' || k === 'arrowdown' || e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); adjustSend(-1); }
    else if (k === 'h' || k === '?') showStart(true);
    else if (k === 'n' && S && (S.over || !me().alive)) showStart(false);
  });
  document.addEventListener('keyup', e => { if (e.key === ' ') spaceHeld = false; });
  window.addEventListener('resize', () => render());

  // ---------- overlays ----------
  function overlay(html, onGo, cls) {
    $('card').innerHTML = html;
    $('card').className = 'card' + (cls ? ' ' + cls : '');
    $('overlay').classList.remove('hidden');
    const go = $('ovGo'); if (go) { go.onclick = onGo; go.focus(); }
  }
  const hideOverlay = () => $('overlay').classList.add('hidden');
  function seenHowto() { try { return localStorage.getItem(UI_CFG.howtoKey) === '1'; } catch (e) { return false; } }
  function markHowto() { try { localStorage.setItem(UI_CFG.howtoKey, '1'); } catch (e) { /* file:// may block storage */ } }

  function renderLegend() {
    const c = S.cfg, T = c.tiles, B = c.business;
    const inc = k => T[k].incomeDice ? '~$' + diceText(T[k]).avg : '$' + T[k].income;
    $('legend').innerHTML = [
      `🏚 ${inc('tenement')}`, `🏪 ${inc('shop')}`, `🎷 ${inc('club')}`, `🎰 ${inc('casino')} dice`,
      `⚓ docks ${inc('docks')}${T.docks.recruitCost ? ` · hire $${T.docks.recruitCost}` : ''}`, ...(c.map.precincts ? [`🚓 precinct −${T.precinct.heatDecay || 0} heat/night`] : []), '🌉 bridge', '🌳 park (blocked)',
      `🎩 HQ +${c.combat.hqBonus} def`, `<i class="neonmark">$</i> racket`, ...(B.safehouse ? [`🛡 safehouse +${B.safehouse.defense}`] : []), ...(B.front ? ['🏛 front'] : []), '🕴 Feds target',
      '📜 contract', '🔥 on a roll', '<i class="hatch"></i> cut off', '<span style="color:var(--fail)">⚠ threatened</span>',
    ].map(s => `<span>${s}</span>`).join('');
  }

  function showStart(help) {
    const c = S ? S.cfg : CONFIG, h = c.heat, E = c.eras, B = c.business, T = c.tiles;
    const ce = (c.events.find(e => e.contract) || {}).contract || { cash: 0, points: 0 };
    const howto = `<ul>
      <li><b>Take blocks.</b> Left-click your block, then right-click a glowing neighbour. Each side adds a die, and the tooltip shows your <b style="color:var(--win)">WIN %</b>. Scroll to send more goons. Win by ${c.combat.momentumMargin}+ and the crew is <b>🔥 on a roll</b>: it can attack again.</li>
      <li><b>Score in eras.</b> ${E.count} eras of ${E.nights} nights. Each era ends with ★ for turf rank (${E.turf.join('/')}) and income rank (${E.income.join('/')}). A rival HQ is worth +${c.hqFall.points}★. Most ★ wins, or own ${Math.round(c.victory.dominance * 100)}% of the city to win on the spot.</li>
      <li><b>Spend.</b> <kbd>R</kbd> hires a goon ($${c.economy.recruitCost}). <kbd>K</kbd> builds a racket ($${B.racket.cost}): ${B.racket.incomeMult}× income, but whoever takes the block loots $${B.racket.loot}.</li>
      <li><b>Stay connected.</b> Only blocks linked to your HQ pay. Past ${c.economy.overheadFrom} blocks, each one costs $${c.economy.overhead} a night in payroll. 🌉 Bridges are the only way over the river.</li>
      <li><b>The Feds</b> are a street-news event, announced a night ahead. At dawn they raid the boss with the <b>most blocks</b>: the ${h.raidStacks} biggest crews are halved and ${h.raidRackets} rackets shut. Their targets are marked 🕴 on the map.</li>
      <li><b>Read the street news.</b> A 📜 contract pays $${ce.cash} and ${ce.points}★ to whoever holds the marked block at dawn.</li>
    </ul>`;
    if (help && S && !S.over) {
      overlay(`<h2>How to play</h2>${howto}<div class="row"><button class="btn big" id="ovGo">Back to the streets</button><button class="btn ghost" id="tutBtn">📖 Picture guide</button></div>`, () => { markHowto(); hideOverlay(); });
      $('tutBtn').onclick = () => Tutorial.open(c, () => showStart(true));
      return;
    }
    overlay(`<h1>TURF</h1><div class="tag">Night falls on the city. Three rival bosses want it. So do you.</div>
      <ul class="intro">
        <li>Take blocks. Every block linked to your 🎩 HQ pays you each night.</li>
        <li><b>Left-click</b> your block, then <b>right-click</b> a glowing one to attack. The % is your chance to win.</li>
        <li>Most ★ after ${E.count} eras wins. First game? Tips walk you through the first nights.</li>
      </ul>
      <div class="row diff"><span class="muted">Rivals:</span>${DIFFS.map(d => `<button class="btn${d === difficulty ? ' on' : ''}" data-diff="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}<div class="spacer"></div><button class="btn ghost" id="tutBtn" title="An illustrated guide to the rules">📖 How to play</button></div>
      <div class="row"><button class="btn big" id="ovGo">New game ▸</button>
      <input id="seedIn" placeholder="seed (optional)" inputmode="numeric"></div>`, () => {
      markHowto();
      const v = $('seedIn').value.trim();
      newGame(v === '' ? null : (parseInt(v, 10) || hashStr(v)));
    });
    $('tutBtn').onclick = () => { markHowto(); Tutorial.open(c, () => showStart(false)); };
    document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
      difficulty = b.dataset.diff; setDiff(difficulty);
      document.querySelectorAll('[data-diff]').forEach(x => x.classList.toggle('on', x === b));
    });
  }
  const hashStr = s => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7) >>> 0;

  function pointsTable(standings, extraCols) {
    const rows = S.players.map(p => ({ p, r: standings ? standings[p.id] : null }))
      .sort((a, b) => b.p.points - a.p.points || (b.r ? b.r.total : 0) - (a.r ? a.r.total : 0));
    return `<table class="pts"><tr><th></th><th>Boss</th>${standings ? '<th>Turf</th><th>Income</th><th>Era</th>' : ''}${extraCols ? extraCols.head : ''}<th>★ Total</th></tr>`
      + rows.map(({ p, r }, i) => `<tr class="${p.id === HUMAN ? 'me' : ''}${p.alive ? '' : ' dead'}" style="--pc:${p.color}"><td>${i + 1}.</td><td><i class="chip"></i>${p.id === HUMAN ? 'You' : p.name}</td>`
        + (standings ? `<td>${r.turf ?? '—'} <span>+${r.turfPts}</span></td><td>$${r.income ?? '—'} <span>+${r.incomePts}</span></td><td><b>+${r.total}</b></td>` : '')
        + (extraCols ? extraCols.row(p) : '') + `<td class="tot">${p.points}</td></tr>`).join('') + '</table>';
  }
  function showEra(ev) {
    if (!$('overlay').classList.contains('hidden')) return;
    const next = ev.era + 1 < S.cfg.eras.count ? `Next: <b>Era ${ev.era + 2} · ${eraName(ev.era + 1)}</b>. The street news gets rougher.` : '';
    setTimeout(() => {
      if (!$('overlay').classList.contains('hidden') || S.over) return;
      overlay(`<div class="eyebrow">END OF ERA ${ev.era + 1} of ${S.cfg.eras.count}</div><h2>${ev.name}</h2>
        ${pointsTable(ev.standings)}<div class="muted">${next}</div>
        <div class="row"><button class="btn big" id="ovGo">Back to the streets ▸</button></div>`, hideOverlay, 'era');
    }, 700);
  }

  let goShown = false;
  function showGameOver() {
    if (goShown) return;
    goShown = true;
    const st = S.stats[HUMAN], p = me();
    const won = S.over && S.winner === HUMAN;
    const delay = !p.alive ? 2200 : won ? 1100 : 900;
    const title = won ? 'You run this town.' : !p.alive ? `${S.players[p.eliminatedBy] ? S.players[p.eliminatedBy].name : 'The streets'} finished you.` : `${S.players[S.winner].name} runs the city.`;
    const whyTxt = ({ points: `Most ★ after ${S.cfg.eras.count} eras.`, 'owns the city': `Owned ${Math.round(S.cfg.victory.dominance * 100)}% of the city: instant win.`, 'last boss standing': 'Last boss standing.' }[S.winReason] || S.winReason || '');
    const reason = !p.alive ? `You lost your last block on night ${p.eliminatedNight}.` : whyTxt;
    const extra = { head: '<th>Blocks</th><th>HQs taken</th><th>📜</th>', row: q => `<td>${Engine.owned(S, q.id).length}</td><td>${S.stats[q.id].hqTaken || 0}</td><td>${S.stats[q.id].contracts || 0}</td>` };
    setTimeout(() => overlay(`<h2 style="color:${won ? 'var(--win)' : 'var(--fail)'}">${title}</h2><div class="tag">${reason}</div>
      ${pointsTable(null, extra)}
      <div class="stats"><span>Blocks taken / peak turf</span><span>${st.taken} / ${st.peakTiles}</span>
      <span>Fights / upsets</span><span>${st.rolls || 0} / ${st.upsets || 0}</span><span>Goons hired</span><span>${st.recruited}</span>
      <span>Businesses built / rival rackets looted</span><span>${st.builds || 0} / ${st.loots || 0}</span>
      <span>Feds raids on you</span><span>${st.raids}</span><span>Difficulty · seed</span><span>${S.difficulty || 'normal'} · ${S.seed}</span></div>
      <div class="row"><button class="btn big" id="ovGo">Play again ▸</button><button class="btn" id="ovSame">Same city</button><button class="btn" id="ovLook">Look at the map</button></div>`,
      () => newGame(), 'over'), delay);
    setTimeout(() => {
      const same = $('ovSame'), look = $('ovLook');
      if (same) same.onclick = () => newGame(S.seed);
      if (look) look.onclick = hideOverlay;
    }, delay + 50);
  }

  // ---------- game lifecycle ----------
  function newGame(seed) {
    gameToken++; aiBusy = false; fast = false; goShown = false; aiBroken = false;
    S = Engine.newGame(CONFIG, seed == null ? undefined : seed);
    S.difficulty = difficulty; // read by js/ai.js
    sel = -1; sendN = null; hover = -1; undoStack = []; nightRecap = null; onRoll.clear();
    S.novice = !coachDone(); coach = S.novice ? { took: 0, hired: false, built: false } : null; notices = []; noticeAt = 0; reveal = {};
    $('log').innerHTML = ''; $('banner').classList.add('hidden');
    hideOverlay();
    buildBoard(); renderLegend();
    addLog({ cls: 'night', html: `— Night 1 · Era 1 · ${eraName(0)} · ${S.difficulty} · seed ${S.seed} —` });
    addLog({ cls: 'minor', html: `${who(HUMAN)} start at the 🎩 in the north-west. ${window.AI ? '' : '(fallback AI)'}` });
    flush();
    if (S.current !== HUMAN) runAI();
  }

  // debug hook for the console / tests
  window.TurfUI = { get state() { return S; }, get sel() { return sel; }, get myTurn() { return myTurn(); }, get aiBusy() { return aiBusy; }, moveButton: 'right', newGame, render, UI_CFG, tileEl: id => tileEls[id], point: id => screenPoint(id) };

  // boot: show a city behind the start card
  S = Engine.newGame(CONFIG); S.difficulty = difficulty; buildBoard(); renderLegend(); Engine.drainEvents(S); render();
  showStart(false);
})();
