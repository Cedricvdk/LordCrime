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
    aiDelay: 120,          // ms between AI actions (Skip / hold Space = 0)
    aiFightDelay: 280,     // ms after an AI fight, so the dice can be read
    aiTurnPause: 200,      // ms pause at the start of each AI turn (banner)
    aiTurnCap: 3000,       // ms: after this a rival's turn fast-forwards, except fights on your blocks and its announced strike
    aiNightCap: 3400,      // ms: the same for all the rivals' turns together, so a night stays a quick montage
    aiShowReserve: 700,    // ms of that cap kept for fights on your blocks / announced strikes; past cap - aiCapSlack even those rush,
    aiCapSlack: 250,       // so the whole rival phase ends inside aiNightCap (WO-20261211-1005-6: it ran to 4.2 s)
    maxAiActions: 120,     // safety cap per AI turn
    logLines: 14,
    threatP: 0.35,         // ⚠ badge when a rival's pooled crews win at least this often
    howtoKey: 'turf.howto.v4',
    diffKey: 'turf.difficulty',
    bestKey: 'turf.daily.best',   // { seed, place, points }: your best finish on today's city
  };
  // Daily City: everyone gets the same city on the same UTC day. ?seed=N opens a shared city.
  const todaySeed = () => { const d = new Date(); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); };
  const URL_SEED = (() => { try { const v = new URLSearchParams(location.search).get('seed'); return v && /^\d{1,9}$/.test(v) ? +v : null; } catch (e) { return null; } })();
  const cityLink = seed => location.href.split(/[?#]/)[0] + '?seed=' + seed;
  const ordinal = n => ['', '1st', '2nd', '3rd'][n] || n + 'th';
  function getBest() { try { const b = JSON.parse(localStorage.getItem(UI_CFG.bestKey)); return b && b.seed === todaySeed() ? b : null; } catch (e) { return null; } }
  function saveBest(place, points) {
    const b = getBest();
    if (b && (b.place < place || (b.place === place && b.points >= points))) return;
    try { localStorage.setItem(UI_CFG.bestKey, JSON.stringify({ seed: todaySeed(), place, points })); } catch (e) { /* ignore */ }
  }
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
  let reveal = {};         // which systems this game has queued an explanation for (payroll, cut, specials)
  function introduce(key, msg) { if (reveal[key]) return; reveal[key] = true; notices.push(msg); }
  // Drop the shown notice once the player has had time to read it (or ended the night with it on screen).
  function ackNotice(force) { if (notices.length && noticeAt && (force || Date.now() - noticeAt > 3500)) { notices.shift(); noticeAt = 0; } }
  const HUMAN = 0;
  const diceText = td => { const [n, d, m] = td.incomeDice; return { roll: `${n}d${d}${m < 0 ? '−' + -m : m > 0 ? '+' + m : ''}`, avg: n * (d + 1) / 2 + m }; };
  const K = k => `<kbd>${k}</kbd>`;
  const GLYPH = { tenement: '🏚', shop: '🏪', club: '🎷', casino: '🎰', docks: '⚓', bridge: '🌉', hq: '🎩', park: '🌳' };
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
  let aiBusy = false, fast = false, spaceHeld = false, rush = false; // rush: this AI action is past the turn cap (fx go fast)
  let undoStack = [];          // snapshots of this night's human actions; cleared by any fight (no re-rolls)
  let nightRecap = null;       // what rivals did while you slept
  const onRoll = new Map();    // tileId -> pid: crews that won big and stay fresh ("on a roll")
  let svg = null, mapG = null, rotated = null; // rotated: map turned 90° for portrait phones (see fitBoard)
  const upEls = []; // labels kept upright when the map turns
  const tileEls = [], lblEls = [], olEls = [], ol2Els = [], anchors = [];

  // ---------- helpers ----------
  const me = () => S.players[HUMAN];
  const myTurn = () => S && !S.over && !aiBusy && S.current === HUMAN && me().alive;
  // Block names (WO-20261211-1005-3): tile.name carries its own article ("the Velvet Room", "Pier 9").
  // tileName: as written, for mid-sentence. bare: without "the", after a possessive ("your Velvet Room").
  // Name: capitalised, to open a sentence or a title. typeOf: the type label, for tooltips ("nightclub").
  const tileName = t => t.name || 'the ' + S.cfg.tiles[t.type].label;
  const bare = t => tileName(t).replace(/^the /i, '');
  const Name = t => { const n = tileName(t); return n.charAt(0).toUpperCase() + n.slice(1); };
  const typeOf = t => S.cfg.tiles[t.type].label.toLowerCase();
  const short = p => p.name.replace(/^(the|mama|ma)\s+/i, '').split(' ')[0]; // "Mama Rosa" -> "Rosa", "The Deacon" -> "Deacon"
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
  // ---- rival intents (WO-20261211-0907-2): each living rival's announced target (S.intents, js/engine.js header)
  // Living rivals' open intents, the ones aimed at you first.
  function openIntents() {
    if (!S || !S.intents) return [];
    return Object.values(S.intents).filter(it => it.status === 'open' && S.players[it.pid] && S.players[it.pid].alive)
      .sort((a, b) => (S.tiles[b.tile].owner === HUMAN) - (S.tiles[a.tile].owner === HUMAN) || a.pid - b.pid);
  }
  const myIntent = () => openIntents().find(it => S.tiles[it.tile].owner === HUMAN) || null;
  // The paper's headline for an intent: CONFIG.intents.headlines[intent.headline] with {boss} {block} {owner}
  // filled in (plain text). The ONLY place the templates are read, so copy lives in config alone.
  // An upper-case placeholder ({BLOCK}) gets an upper-case value.
  function headlineFor(it) {
    const H = (S.cfg.intents && S.cfg.intents.headlines) || {}, t = S.tiles[it.tile];
    // Each boss speaks in its personality's voice (headlines[ai][slot]); the reason tables are the fallback.
    const voice = H[S.players[it.pid].ai], slot = it.tipped ? (it.mode === 'rumour' ? 'rumour' : 'tipped') : it.kind === 'hitHQ' ? 'hitHQ' : t.owner === HUMAN ? 'you' : it.kind;
    let tpl = (voice && voice[slot]) || H[it.headline] || H[it.reason] || '{boss} is moving on {block}';
    // Pick a variant from night and block, not s.rand: same text for everyone on the Daily City, sims untouched.
    if (Array.isArray(tpl)) tpl = tpl[(it.night + it.tile) % tpl.length] || '';
    const owner = t.owner === HUMAN ? 'you' : t.owner >= 0 ? S.players[t.owner].name : 'nobody';
    const val = { boss: S.players[it.pid].name, block: tileName(t), owner };
    const out = tpl.replace(/\{(boss|block|owner)\}/gi, (m, k) => { const v = val[k.toLowerCase()]; return m === m.toUpperCase() ? v.toUpperCase() : v; })
      .replace(/\byou's\b/g, 'your').replace(/\bYOU'S\b/g, 'YOUR')
      .replace(/\b(the|your) the /gi, '$1 ').replace(/'s the /gi, "'s "); // old templates with "the {block}" / "{owner}'s {block}"
    return out.charAt(0).toUpperCase() + out.slice(1);
  }
  const esc = v => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const bordersMe = id => Engine.neighbors(S, id).some(n => S.tiles[n].owner === HUMAN);
  // A headline as HTML with the block's name underlined (it is the bit that points at the map).
  function hlHTML(it) {
    const h = headlineFor(it), t = S.tiles[it.tile], nm = bare(t), i = h.toLowerCase().indexOf(nm.toLowerCase());
    if (i < 0) return esc(h) + ` · <u>${esc(Name(t))}</u>`;
    return esc(h.slice(0, i)) + `<u>${esc(h.slice(i, i + nm.length))}</u>` + esc(h.slice(i + nm.length));
  }
  // First legal tip-off (WO-20261211-1101-2): the first night the paper offers a tip you can pay for, the coach
  // line names it (intents.tipCopy coachStrike / coachRace) and that Tip off button pulses twice. Once per browser.
  const TIP_KEY = 'turf.tiphint.v1';
  let tipCoach = null; // { night, rival } while tonight's tip lesson runs
  const tipFill = (tpl, o) => tpl.replace(/\{(boss|block|cost)\}/g, (m, k) => k === 'cost' ? o.cost
    : k === 'boss' ? `<b>${esc(short(S.players[o.rival]))}</b>` : `<b class="ilink" data-tile="${o.tile}">${esc(o.race ? tileName(S.tiles[o.tile]) : 'your ' + bare(S.tiles[o.tile]))}</b>`);
  const tipCopy = () => (S.cfg.intents && S.cfg.intents.tipCopy) || {};
  function tipLesson() { // -> the offer to teach tonight, or null
    if (!S || !myTurn() || !Engine.tipOffOptions) return null;
    if (tipCoach && tipCoach.night !== S.night) return null; // one night only
    if (!tipCoach) {
      if (reveal.tip) return null;
      try { if (localStorage.getItem(TIP_KEY)) { reveal.tip = true; return null; } } catch (e) { /* ignore */ }
    }
    const ok = Engine.tipOffOptions(S, HUMAN).filter(o => o.ok).sort((a, b) => a.race - b.race); // a strike on you first
    const o = (tipCoach && ok.find(o => o.rival === tipCoach.rival)) || ok[0];
    if (!o) return null;
    if (!tipCoach) { tipCoach = { night: S.night, rival: o.rival }; reveal.tip = true; try { localStorage.setItem(TIP_KEY, '1'); } catch (e) { /* ignore */ } }
    tipCoach.rival = o.rival;
    return o;
  }
  function tipCoachLine() {
    const o = tipLesson(); if (!o) return null;
    const T = tipCopy(), tpl = o.race ? T.coachRace : T.coachStrike;
    return tpl ? '📞 ' + tipFill(tpl, o) : null;
  }
  // WO-20261211-1204-2: after your tip-off lands, tonight's coach line is the result ("<Boss> took the bait: off to <block>.")
  function baitLine() {
    if (!S || !myTurn() || me().tipNight !== S.night) return null;
    const it = openIntents().find(it => it.tipped && it.tippedBy === HUMAN); if (!it) return null;
    const t = S.tiles[it.tile], tpl = tipCopy().coachBait || '{boss} took the bait: off to {block}.';
    const blk = t.owner >= 0 ? `${S.players[t.owner].name}'s ${bare(t)}` : tileName(t);
    return '📞 ' + esc(tpl).replace(/\{(boss|block)\}/g, (m, k) => k === 'boss' ? `<b>${esc(short(S.players[it.pid]))}</b>` : `<b class="ilink" data-tile="${t.id}">${esc(blk)}</b>`);
  }
  const ownerTag = t => t.owner === HUMAN ? 'yours' : t.owner >= 0 ? S.players[t.owner].name + "'s" : 'open';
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
        introduce('hq', `⚠ ${S.players[who].name} has a ${pct(worst)} shot at your 🎩 HQ. Lose it and you lose half your cash. Keep goons home or hire there${touchUI ? '' : ` (${K('R')})`}.`);
      }
    }
    return out;
  }
  function snapshot() { undoStack.push(JSON.stringify({ tiles: S.tiles, players: S.players, stats: S.stats, intents: S.intents })); } // intents: a tip-off rolls back too
  function undo() {
    if (!myTurn() || !undoStack.length) return;
    const snap = JSON.parse(undoStack.pop());
    S.tiles = snap.tiles; S.players = snap.players; S.stats = snap.stats; if (snap.intents) S.intents = snap.intents;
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
    svg = mk('svg', { id: 'city', preserveAspectRatio: 'xMidYMid meet' }, board);
    buildDefs(mk('defs', null, svg));
    // everything drawn in map coordinates goes into mapG: orient() rotates this one group on portrait phones
    mapG = mk('g', { class: 'map' }, svg); upEls.length = 0; rotated = null;
    mk('rect', { class: 'asphalt', x: -0.6, y: -0.6, width: C + 1.2, height: R + 1.2, rx: 0.5 }, mapG);
    // water
    const water = []; cell.forEach((v, i) => { if (v === -1) water.push(i); });
    const gW = mk('g', { class: 'water' }, mapG);
    const wd = water.map(sq).join('');
    mk('path', { d: wd, class: 'river' }, gW);
    mk('path', { d: wd, class: 'waves' }, gW);
    mk('path', { d: edgesOf(water, i => cell[i] === -1), class: 'bank' }, gW);
    // district fills (click targets)
    const gT = mk('g', { class: 'tiles' }, mapG);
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
    const gS = mk('g', { class: 'streets' }, mapG);
    mk('path', { d: sd, class: 'street' }, gS);
    mk('path', { d: sd, class: 'marking' }, gS);
    // outlines (status + interaction) and labels
    const gO = mk('g', { class: 'outlines' }, mapG);
    intG = mk('g', { class: 'intents' }, mapG); intEls = {}; pinEls = {}; // rival intent arrows: under the labels
    const gL = mk('g', { class: 'labels' }, mapG);
    intTopG = null; // the tipped (swung) arrow draws over the labels: created after them (WO-20261211-1101-3)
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
      anchors[t.id].k = k;
      if (t.type === 'park') { // each tree stands upright on its own cell
        const L = mk('g', { class: 'lbl park' }, gL);
        t.cells.forEach(i => { const [wx, wy] = warp(i % C + 0.5, ((i / C) | 0) + 0.5); upright(mk('text', { y: 0.18, class: 'tree' }, L), wx, wy); });
        lblEls[t.id] = L; L.q = null; return;
      }
      const L = upright(mk('g', { class: 'lbl' }, gL), ax, ay, k);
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
    intTopG = mk('g', { class: 'intents' }, mapG); // the swung arrow of your tip-off: over the labels
    pinG = mk('g', { class: 'ipins' }, mapG); // newspaper pins on intent targets: over the labels
    // anchor in screen space for FX floaters
    S.tiles.forEach(t => { tileEls[t.id]._anchor = () => screenPoint(t.id); });
    fitBoard();
  }
  // ---- rival intents on the map (WO-20261211-0907-3): a curved arrow in the rival's colour from its
  // nearest block to the target, and a newspaper pin on the target. Elements are made once per rival /
  // target and only updated; arrows aimed at you are thicker and pulse slowly (css/style.css .iarrow).
  let intG = null, intTopG = null, pinG = null, intEls = {}, pinEls = {};
  const TIP_MIN_PX = 44; // the swung arrow is never shorter than this on screen (WO-20261211-1101-3)
  const mapPx = () => { const p = mapToScreen(0, 0); return p && p.w > 0 ? p.w : 0; }; // screen px per map unit
  function intentSource(it) {
    const nb = Engine.neighbors(S, it.tile).map(n => S.tiles[n]).filter(t => t.owner === it.pid);
    if (nb.length) return nb.reduce((a, t) => t.goons > a.goons ? t : a).id; // the block next door it will strike from
    const b = anchors[it.tile]; let best = -1, bd = Infinity;
    S.tiles.forEach(t => { if (t.owner !== it.pid) return; const a = anchors[t.id], d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2; if (d < bd) { bd = d; best = t.id; } });
    return best;
  }
  // minL (map units, optional): trim less, or start behind the source, so the drawn arrow is at least this long
  function arrowPath(a, b, you, bend, minL) {
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
    let s0 = Math.min(0.4, L * 0.25), e0 = Math.min(0.42, L * 0.3);
    if (minL && L - s0 - e0 < minL) {
      if (L - minL >= 0.24) { const k = (L - minL) / (s0 + e0); s0 *= k; e0 *= k; } // shorter trims are enough
      else { e0 = Math.min(e0, 0.12); s0 = L - minL - e0; } // a neighbour too close: the tail starts behind the source
    }
    const sx = a.x + ux * s0, sy = a.y + uy * s0, ex = b.x - ux * e0, ey = b.y - uy * e0;
    const cx = (sx + ex) / 2 - uy * L * 0.24 * bend, cy = (sy + ey) / 2 + ux * L * 0.24 * bend;
    let tx = ex - cx, ty = ey - cy; const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const h = you ? 0.3 : 0.22, w = h * 0.62, bx = ex - tx * h, by = ey - ty * h; // the shaft stops inside the head
    const f = v => v.toFixed(3);
    return {
      line: `M${f(sx)} ${f(sy)}Q${f(cx)} ${f(cy)} ${f(bx + tx * h * 0.3)} ${f(by + ty * h * 0.3)}`,
      head: `M${f(ex)} ${f(ey)}L${f(bx - ty * w)} ${f(by + tx * w)}L${f(bx + tx * h * 0.25)} ${f(by + ty * h * 0.25)}L${f(bx + ty * w)} ${f(by - tx * w)}z`,
    };
  }
  function renderIntents() {
    if (!intG) return;
    const live = {}, pins = {};
    const ppu = mapPx();
    openIntents().forEach(it => {
      const src = intentSource(it); if (src < 0 || !anchors[it.tile]) return;
      const you = S.tiles[it.tile].owner === HUMAN, p = S.players[it.pid];
      live[it.pid] = 1;
      let e = intEls[it.pid];
      if (!e) {
        const g = mk('g', { class: 'iarrow' }, intG);
        e = intEls[it.pid] = { g, sig: '', case: mk('path', { class: 'case' }, g), line: mk('path', { class: 'line' }, g), head: mk('path', { class: 'head' }, g) };
      }
      const host = it.tipped && intTopG ? intTopG : intG; if (e.g.parentNode !== host) host.appendChild(e.g);
      const minL = it.tipped && ppu ? TIP_MIN_PX / ppu : 0;
      const sig = `${src}>${it.tile}${you ? '!' : ''}${minL ? '~' + minL.toFixed(2) : ''}`;
      if (e.sig !== sig) {
        e.sig = sig;
        const d = arrowPath(anchors[src], anchors[it.tile], you, it.pid % 2 ? 1 : -1, minL);
        e.case.setAttribute('d', d.line); e.line.setAttribute('d', d.line); e.head.setAttribute('d', d.head);
        e.g.style.setProperty('--pc', p.color);
      }
      setCls(e.g, 'iarrow' + (you ? ' you' : ''));
      if (!pins[it.tile]) pins[it.tile] = { color: p.color, you, tipped: !!it.tipped };
      else if (it.tipped) pins[it.tile].tipped = true;
    });
    Object.keys(intEls).forEach(pid => {
      const e = intEls[pid];
      if (!live[pid]) setCls(e.g, 'iarrow off');
      if (e.ghost && (!live[pid] || e.sig !== e.ghostSig)) { e.ghost.remove(); e.ghost = null; } // tip-off ghost: gone once the strike resolves
    });
    Object.keys(pins).forEach(id => {
      let e = pinEls[id];
      if (!e) {
        const a = anchors[id], g = upright(mk('g', { class: 'ipin' }, pinG), a.x, a.y);
        // a drawn newspaper clipping: rival-coloured edge, masthead bar and two lines of type
        const P = mk('g', { transform: `translate(${(0.5 * (a.k || 1)).toFixed(2)} ${(-0.42 * (a.k || 1)).toFixed(2)}) rotate(-10)` }, g); // clear of the label's top line
        e = pinEls[id] = { g, ring: mk('rect', { x: -0.2, y: -0.15, width: 0.4, height: 0.3, rx: 0.03, class: 'pp' }, P) };
        mk('path', { d: 'M-.14 -.07h.28', class: 'pm' }, P); mk('path', { d: 'M-.14 .02h.12M.03 .02h.11M-.14 .08h.12M.03 .08h.07', class: 'pt' }, P);
        mk('circle', { cx: 0, cy: -0.17, r: 0.05, class: 'pk' }, P); // the pin
      }
      e.g.style.setProperty('--pc', pins[id].color);
      if (pins[id].tipped && !e.tip) { // a red rubber stamp across the clipping: you sent this one here (WO-20261211-1005-4)
        const k = anchors[id].k || 1, T = mk('g', { class: 'ptip', transform: `translate(${(0.5 * k).toFixed(2)} ${(-0.42 * k).toFixed(2)}) rotate(-24)` }, e.g);
        mk('rect', { x: -0.25, y: -0.085, width: 0.5, height: 0.17, rx: 0.02 }, T);
        mk('text', { x: 0, y: 0.045, 'text-anchor': 'middle' }, T).textContent = 'TIPPED';
        e.tip = T;
      }
      setCls(e.g, 'ipin' + (pins[id].you ? ' you' : '') + (pins[id].tipped ? ' tipped' : ''));
    });
    Object.keys(pinEls).forEach(id => { if (!pins[id]) setCls(pinEls[id].g, 'ipin off'); });
    setCls(intG, 'intents' + (sel >= 0 && myTurn() ? ' quiet' : ''));
    if (intTopG) setCls(intTopG, 'intents top' + (sel >= 0 && myTurn() ? ' quiet' : ''));
  }
  // Tip-off (WO-20261211-1005-4): swing rival pid's arrow from its old target `from` to its current one in ~ms.
  // render() has already drawn the new arrow; this replays the move, then leaves exactly what render() drew.
  // A faint ghost of the old arrow stays a moment so you see where it pointed. Returns false if there is nothing to swing.
  function swingIntent(pid, from, ms) {
    const e = intEls[pid], it = S.intents && S.intents[pid];
    if (!e || !it || it.status !== 'open' || !anchors[from] || !anchors[it.tile]) return false;
    const s1 = intentSource(it), s0 = intentSource({ pid, tile: from }); if (s1 < 0) return false;
    const A0 = anchors[s0 >= 0 ? s0 : s1], A1 = anchors[s1], B0 = anchors[from], B1 = anchors[it.tile];
    const you = S.tiles[it.tile].owner === HUMAN, bend = pid % 2 ? 1 : -1, sig = e.sig, ppu = mapPx(), minL = it.tipped && ppu ? TIP_MIN_PX / ppu : 0;
    // the ghost of the old arrow stays (dashed, with a cross where it used to land) until this strike resolves
    if (e.ghost) e.ghost.remove();
    const ghost = e.ghost = mk('g', { class: 'ghost' }, intG), g0 = arrowPath(A0, B0, true, bend), m = g0.head.match(/^M([-\d.]+) ([-\d.]+)/);
    mk('path', { d: g0.line, class: 'gc' }, ghost); mk('path', { d: g0.line, class: 'gl' }, ghost);
    if (m) { const x = +m[1], y = +m[2], r = 0.1, d = `M${x - r} ${y - r}L${x + r} ${y + r}M${x - r} ${y + r}L${x + r} ${y - r}`; mk('path', { class: 'gc x', d }, ghost); mk('path', { class: 'x', d }, ghost); }
    intG.insertBefore(ghost, intG.firstChild); e.ghostSig = sig;
    ghost.style.setProperty('--pc', S.players[pid].color);
    const end = () => { const d = arrowPath(A1, B1, you, bend, minL); e.case.setAttribute('d', d.line); e.line.setAttribute('d', d.line); e.head.setAttribute('d', d.head); };
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) { end(); return true; }
    const t0 = performance.now(), L = (a, b, k) => a + (b - a) * k;
    const back = k => { const c = 1.9; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); }; // overshoot, then settle: a swing
    const step = now => {
      if (e.sig !== sig) return; // the board moved on: render() owns the arrow again
      const k = Math.min(1, (now - t0) / ms), q = back(k);
      if (k >= 1) { end(); return; }
      const a = { x: L(A0.x, A1.x, q), y: L(A0.y, A1.y, q) }, b = { x: L(B0.x, B1.x, q), y: L(B0.y, B1.y, q) };
      const d = arrowPath(a, b, you, bend, minL);
      e.case.setAttribute('d', d.line); e.line.setAttribute('d', d.line); e.head.setAttribute('d', d.head);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
    return true;
  }
  // screen points along rival pid's drawn arrow (its final shape), for FX to keep stamps off it (WO-20261211-1101-3)
  function intentLine(pid) {
    const e = intEls[pid], it = S.intents && S.intents[pid];
    if (!e || !it || it.status !== 'open') return null;
    const src = intentSource(it); if (src < 0 || !anchors[it.tile]) return null;
    const ppu = mapPx(), d = arrowPath(anchors[src], anchors[it.tile], S.tiles[it.tile].owner === HUMAN, pid % 2 ? 1 : -1, it.tipped && ppu ? TIP_MIN_PX / ppu : 0);
    const n = d.line.match(/-?[\d.]+/g).map(Number), head = d.head.match(/-?[\d.]+/g).map(Number), pts = [];
    for (let i = 0; i <= 12; i++) { // the quadratic M sx sy Q cx cy ex ey
      const k = i / 12, j = 1 - k;
      pts.push(mapToScreen(j * j * n[0] + 2 * j * k * n[2] + k * k * n[4], j * j * n[1] + 2 * j * k * n[3] + k * k * n[5]));
    }
    for (let i = 0; i < head.length; i += 2) pts.push(mapToScreen(head[i], head[i + 1]));
    const pin = mapToScreen(anchors[it.tile].x, anchors[it.tile].y);
    return { pts: pts.filter(Boolean), from: pts[0], to: mapToScreen(head[0], head[1]), target: pin, map: mapG.getBoundingClientRect() };
  }
  // map coordinates (x, y) -> page pixels; follows the portrait rotation because it reads mapG's own CTM
  function mapToScreen(x, y) {
    const m = mapG && mapG.getScreenCTM(); if (!m) return null;
    return { x: m.a * x + m.c * y + m.e, y: m.b * x + m.d * y + m.f, w: Math.hypot(m.a, m.b) };
  }
  function screenPoint(id) {
    const a = anchors[id], p = a && mapToScreen(a.x, a.y);
    if (!p) { const r = tileEls[id].getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }
    return p;
  }
  const setText = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };
  const setCls = (el, c) => { if (el.getAttribute('class') !== c) el.setAttribute('class', c); };
  // ---- portrait phones: the map is turned 90° so the city fills a tall screen (WO-20261211-0907-4).
  // The ONLY place the rotation lives: svg viewBox + one transform on mapG, plus upright() for text.
  // Draw map things into mapG (TurfUI.mapLayer) in plain map coordinates and they rotate for free;
  // wrap text/emoji with upright(el, x, y, k) so it stays readable; use TurfUI.point / mapToScreen for page pixels.
  const ROT_MQ = window.matchMedia ? matchMedia('(max-width: 700px) and (orientation: portrait)') : null;
  function upright(el, x, y, k) {
    const u = { el, x, y, k: k || 1 };
    if (upEls.length > 400) { const live = upEls.filter(v => v.el.isConnected); upEls.length = 0; upEls.push(...live); } // drop removed labels
    upEls.push(u); el._up = u; placeUp(u); return el;
  }
  function placeUp(u) {
    u.el.setAttribute('transform', `translate(${u.x.toFixed(2)} ${u.y.toFixed(2)})${rotated ? ' rotate(-90)' : ''}${u.k !== 1 ? ` scale(${u.k})` : ''}`);
  }
  function fitBoard() { // cheap: only touches the DOM when the orientation flips
    if (!svg) return;
    const C = S.map.cols, R = S.map.rows, rot = !!(ROT_MQ && ROT_MQ.matches) && C > R;
    if (rot === rotated) return;
    rotated = rot;
    const w = (rot ? R : C) + 1.2, h = (rot ? C : R) + 1.2;
    svg.setAttribute('viewBox', `-0.6 -0.6 ${w} ${h}`);
    if (rot) mapG.setAttribute('transform', `translate(${R} 0) rotate(90)`); else mapG.removeAttribute('transform'); // (x,y) -> (R - y, x)
    document.body.classList.toggle('map-rot', rot);
    $('boardWrap').style.setProperty('--map-ar', `${w} / ${h}`);
    upEls.forEach(placeUp);
  }

  // ---------- render ----------
  function render() {
    document.body.classList.toggle('hide-build', !!S && S.night < 2);
    if (!S) return;
    fitBoard();
    renderBoard(); renderTop(); renderNews(); renderTurf(); renderRivals(); renderPanel(); renderTip(); renderHint();
  }

  const SPECIAL_TIPS = {
    docks: t => t.recruitCost ? `⚓ Docks next door. Goons hired there cost $${t.recruitCost}.` : null,
    bridge: () => '🌉 Bridge next door. Bridges are the only way across the river.',
    casino: () => '🎰 Casino next door: the richest block in town, paid on a dice roll each night.',
  };
  function introduceSpecials() {
    if (!S.novice || !myTurn() || notices.length) return;
    for (const t of Engine.owned(S, HUMAN)) for (const n of Engine.neighbors(S, t.id)) {
      const d = S.tiles[n]; if (d.owner === HUMAN || !SPECIAL_TIPS[d.type] || reveal['sp-' + d.type]) continue;
      const tip = SPECIAL_TIPS[d.type](S.cfg.tiles[d.type]); reveal['sp-' + d.type] = true; if (tip) { notices.push(tip); return; }
    }
  }
  function nearSet(steps) { // tiles within `steps` of your turf
    const seen = new Set(Engine.owned(S, HUMAN).map(t => t.id)); let front = [...seen];
    for (let k = 0; k < steps; k++) { const nx = []; front.forEach(id => Engine.neighbors(S, id).forEach(n => { if (!seen.has(n)) { seen.add(n); nx.push(n); } })); front = nx; }
    return seen;
  }
  // Pulse one block (an intent's target) so a line in the paper can point at the map. Reusable:
  // TurfUI.pulseTile(id) starts it, TurfUI.pulseTile(-1) stops it, pulseTile(id, ms) stops by itself.
  let pulseId = -1, pulseTimer = 0, coachPulse = -1;
  function pulseTile(id, ms) {
    clearTimeout(pulseTimer);
    if (id == null || isNaN(id)) id = -1;
    if (ms && id >= 0) pulseTimer = setTimeout(() => { if (pulseId === id) { pulseId = -1; if (S) renderBoard(); } }, ms);
    if (pulseId === id) return;
    pulseId = id; if (S && tileEls.length) renderBoard();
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
      const pulsing = t.id === pulseId || t.id === coachPulse;
      if (pulsing) cls.push('ipulse');
      if (t.id === sel) { cls.push('sel'); ol += ' sel'; }
      else if (targets.has(t.id)) {
        const pv = Engine.previewMove(S, HUMAN, sel, t.id, Math.max(1, sendCount(selT)));
        cls.push('target');
        if (pv.kind === 'move') ol += ' target friend';
        else { const b = band(pv.winP); ol += ' target ' + b; odds = pct(pv.winP); oc = BANDC[b]; }
        if (t.id === hover) ol += ' hot';
      }
      if (pulsing && t.id !== sel && !targets.has(t.id)) ol += ' ipulse';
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
      const far = calm && !owner && !calm.has(t.id) && t.id !== hover;
      setCls(L, 'lbl' + (pulsing ? ' ipulse' : far ? ' far' : '') + (owner ? ' owned' : '') + (t.owner === HUMAN ? ' mine' : '') + (isHQ ? ' hq' : '') + (odds ? ' has-odds' : '')
        + (targets.has(t.id) || t.id === hover ? ' lit' : ''));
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
      g.setAttribute('aria-label', `${Name(t)} (${typeOf(t)})`);
      let title = g.querySelector('title'); if (!title) title = mk('title', null, g);
      setText(title, `${Name(t)} · ${typeOf(t)} · ${owner ? owner.name : 'neutral'} · ${t.goons} goon${t.goons === 1 ? '' : 's'}${t.tired ? ` (${t.tired} tired)` : ''}`
        + (b ? `\n${b.label}: ${b.text}` : '')
        + (tt.incomeDice ? `\nPays ${diceText(tt).roll} a night (avg ${diceText(tt).avg})` : '')
        + (tt.recruitCost ? `\nHire here for $${tt.recruitCost}` : '')
        + (t.type === 'bridge' ? '\nThe only way across the river' : '')
        + (t.id === contract ? '\n📜 Contract tonight' : t.id === nextC ? '\n📜 Contract tomorrow' : '')
        + (owner && !conn[t.owner].has(t.id) ? '\nCut off from HQ: pays nothing' : '')
        + (threats.has(t.id) ? `\n⚠ A rival wins here ${pct(threats.get(t.id))} of the time` : ''));
    });
    renderIntents();
  }

  function renderTop() {
    const p = me(), E = S.cfg.eras;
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
    $('undoBtn').disabled = !myTurn() || !undoStack.length;
    const done = S.over || !p.alive;
    $('endBtn').textContent = done ? 'New game ▸' : 'End Night ▸';
    $('endBtn').disabled = !myTurn() && !done;
    const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0 && Engine.targetsFrom(S, HUMAN, t.id).length);
    $('endBtn').classList.toggle('nudge', myTurn() && !anyFresh && p.cash < minHire());
  }

  function renderNews() {
    const a = Engine.curEvent(S), b = evById(S.nextEvent);
    const mark = (e, id) => e.contract && id >= 0 ? `<span class="mk">📜 marked: <b>${tileName(S.tiles[id])}</b>${S.tiles[id].owner >= 0 ? ` (${S.players[S.tiles[id].owner].id === HUMAN ? 'yours' : S.players[S.tiles[id].owner].name + "'s"})` : ' (neutral)'}</span>` : '';
    const n = Math.min(S.night, Engine.maxNights(S)), E = S.cfg.eras, left = E.nights - ((n - 1) % E.nights);
    // Lead story (WO-20261211-1005-2): strikes on you first, each with a tip-off button; then the rest, one
    // headline each in the boss's colour; open blocks that don't border you fold into one grey "Elsewhere" line.
    const ins = openIntents(), onMe = ins.filter(it => S.tiles[it.tile].owner === HUMAN);
    const far = ins.filter(it => !it.tipped && S.tiles[it.tile].owner < 0 && !bordersMe(it.tile)); // your tip-off stays on top (WO-20261211-1204-2)
    const rest = ins.filter(it => !onMe.includes(it) && !far.includes(it))
      .sort((x, y) => !!y.tipped - !!x.tipped || (S.tiles[y.tile].owner < 0) - (S.tiles[x.tile].owner < 0)); // your tip-off, then races next to you
    const tips = myTurn() && Engine.tipOffOptions ? Engine.tipOffOptions(S, HUMAN) : [];
    const lesson = tipLesson(), T = tipCopy(); // the first legal tip-off: its button pulses twice
    const tipBtn = it => {
      const o = tips.find(o => o.rival === it.pid); if (!o) return '';
      const to = o.ok && o.to != null ? S.tiles[o.to] : null;
      const title = o.ok ? `Pay the paper $${o.cost}: ${short(S.players[it.pid])} goes for ${to ? (to.owner >= 0 ? S.players[to.owner].name + "'s " + bare(to) : tileName(to)) : 'someone else'} instead` : o.reason;
      const label = o.ok ? (T.button || 'Tip off · ${cost}').replace('{cost}', o.cost) : 'Tip off · ' + esc(o.reason);
      return `<button class="tipBtn${o.ok && lesson && lesson.rival === it.pid ? ' pulse' : ''}" data-rival="${it.pid}"${o.ok ? '' : ' disabled'} title="${esc(title)}">${label}</button>`;
    };
    const line = it => { const t = S.tiles[it.tile], p = S.players[it.pid], you = t.owner === HUMAN;
      return `<div class="intent${you ? ' you' : ''}${it.tipped ? ' tipped' : ''}" data-tile="${t.id}" style="--pc:${p.color}" title="${esc(Name(t))} · ${typeOf(t)} · ${ownerTag(t)}">`
        + `<i class="chip"></i><span class="hl">${hlHTML(it)}</span>${tipBtn(it)}</div>`; }; // tipBtn: '' unless a strike or race on you
    const elsewhere = far.length ? `<div class="else">Elsewhere: ${far.map(it => `<span data-tile="${it.tile}" style="--pc:${S.players[it.pid].color}">${esc(short(S.players[it.pid]))} → ${esc(bare(S.tiles[it.tile]))}</span>`).join(' · ')}</div>` : '';
    const lead = ins.length ? `<div class="lead"><div class="kick" title="The rivals move after you: this is what they do next">TONIGHT ON THE STREET</div>${onMe.concat(rest).map(line).join('')}${elsewhere}</div>` : '';
    // phone ticker: a strike on you, else a race for a block next to you, else the street event
    const race = rest.find(it => S.tiles[it.tile].owner < 0), top = onMe[0] || race;
    // WO-20261211-1101-2: a strike or race you can tip carries its own Tip off button, tappable without opening the paper
    const tOk = top && tips.find(o => o.rival === top.pid && o.ok);
    const tLine = tOk && (tOk.race ? T.tickerRace : T.tickerStrike);
    const tTxt = tLine ? esc(tLine).replace(/\{(boss|block)\}/g, (m, k) => k === 'boss' ? esc(short(S.players[top.pid])) : `<u>${esc(tOk.race ? tileName(S.tiles[top.tile]) : 'your ' + bare(S.tiles[top.tile]))}</u>`) : top ? hlHTML(top) : '';
    const tick = top ? `<span class="when">📰</span><span style="--pc:${S.players[top.pid].color}" class="hl">${tTxt}</span>${onMe[0] || tOk ? '' : ' <span class="cue dim">· next to you</span>'}${tOk ? ' ' + tipBtn(top) : ''}`
      : `<span class="when">TOMORROW</span><b>${b.label}</b> ${b.text}`;
    const html = `<div class="paper"><div class="mast">THE NIGHT EDITION <span>· ${left === 1 ? 'ERA ENDS AT DAWN' : `era ends in ${left} nights`}</span></div>
      <div class="ticker${onMe.length ? ' you' : ''}${top && tOk ? ' hasTip' : ''}" data-tile="${top ? top.tile : ''}">${tick}</div>${lead}
      <div class="item ${a.id === 'quiet' ? 'quiet' : ''}"><span class="when">TONIGHT</span><b>${a.label || 'Quiet night'}</b><span>${a.text || ''} ${mark(a, S.contract)}</span></div>
      <div class="item next ${b.id === 'quiet' ? 'quiet' : ''}"><span class="when">TOMORROW</span><b>${b.label}</b><span>${b.text} ${mark(b, S.nextContract)}</span></div></div>`;
    if (newsHTML !== html) { newsHTML = html; $('news').innerHTML = html; } // compare the source: innerHTML re-serialises
  }
  let newsHTML = '';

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
    const st = Engine.eraStandings(S);
    $('rivals').innerHTML = S.players.map(p => {
      const n = Engine.owned(S, p.id).length, inc = Engine.incomeOf(S, p.id).net, r = st[p.id];
      const acting = aiBusy && S.current === p.id && !S.over;
      return `<div class="boss${p.alive ? '' : ' dead'}${acting ? ' acting' : ''}" style="--pc:${p.color}">
        <span class="chip"></span><span class="name">${p.id === HUMAN ? 'You' : `<span class="full">${esc(p.name)}</span><span class="sn">${esc(short(p))}</span>`} <span class="blk" title="Blocks owned">▦ ${n}</span></span><span class="pts" title="Points so far">★ ${p.points}</span>
        <span class="nums"><span>$<b>${p.cash}</b> · +$${inc}/night</span></span>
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
    $('pTitle').innerHTML = `${Engine.isHQ(S, t) ? '🎩' : GLYPH[t.type] || ''} ${Name(t)}${t.biz ? ` · ${BIZ_ICON[t.biz]} ${S.cfg.business[t.biz].label}` : ''}`;
    $('sendTxt').textContent = f ? `send ${sendCount(t)}/${f}` : (t.goons <= 1 && t.tired === 0 ? '1 holds the corner' : 'all tired');
    panel.querySelector('[data-a=less]').disabled = !f || sendCount(t) <= 1;
    panel.querySelector('[data-a=more]').disabled = !f || sendCount(t) >= f;
    $('hire1').textContent = `+1 goon $${c}`; $('hire1').disabled = cash < c;
    $('hire1').classList.toggle('cheap', c < S.cfg.economy.recruitCost);
    const n5 = Math.min(5, Math.floor(cash / c));
    $('hire5').textContent = n5 >= 2 && n5 < 5 ? `+${n5} $${n5 * c}` : `+5 $${5 * c}`; $('hire5').disabled = n5 < 2;
    const B = S.cfg.business;
    const SHORT = { racket: k => `${k.incomeMult}× $`, safehouse: k => `+${k.defense} def`, front: k => `+$${k.income}` };
    $('bizRow').innerHTML = Object.keys(B).map(kind => {
      const k = B[kind], can = Engine.canBuild(S, HUMAN, sel, kind), here = t.biz === kind;
      return `<button data-a="build" data-kind="${kind}" class="bizBtn ${kind}${here ? ' here' : ''}" ${can.ok ? '' : 'disabled'} title="${k.key}: ${k.label} $${k.cost}. ${k.text}${can.ok ? '' : ` (${here ? 'already here' : can.reason})`}">`
        + `<span class="ic">${BIZ_ICON[kind]}</span><span class="nm">${k.label}</span><small><b>$${k.cost}</b> ${SHORT[kind] ? SHORT[kind](k) : ''}</small></button>`;
    }).join('');
    const box = relRect(tileEls[sel]);
    const avoid = [box].concat(Engine.targetsFrom(S, HUMAN, sel).map(id => Object.assign(relRect(tileEls[id]), { weight: 3 })));
    const r = placeNear(box, panel.offsetWidth, panel.offsetHeight, avoid);
    panel.style.left = r.x + 'px'; panel.style.top = r.y + 'px';
    // phones: the panel docks to the map's bottom edge (css), above the hint, paper and standings strip, so they stay
    // in view; it flips to the top edge when your block sits in the lower half of the map
    if (window.matchMedia && matchMedia('(max-width: 700px)').matches) {
      const up = box.y + box.h / 2 > $('boardWrap').clientHeight / 2;
      panel.style.top = up ? '4px' : 'auto'; panel.style.bottom = up ? 'auto' : '4px';
    } else panel.style.bottom = '';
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
    if (d.type === 'bridge') perks.push('🌉 chokepoint across the river');
    if (pv.contract) { const ce = contractEv(); perks.push(`📜 hold at dawn: +$${ce ? ce.contract.cash : 0} +${ce ? ce.contract.points : 0}★`); }
    if (pv.kind === 'move') {
      col = '#9cc7ff';
      html = `<div class="v">MOVE → ${n}</div><div class="d">${Name(d)}: they arrive tired${perks.length ? ' · ' + perks.join(' · ') : ''}</div>`;
    } else {
      const b = band(pv.winP); col = BANDC[b];
      const bt = bonusText(d);
      const vs = d.owner < 0 ? `vs ${d.goons} local${d.goons === 1 ? '' : 's'}` : `vs ${d.goons} goon${d.goons === 1 ? '' : 's'}${bt ? ' ' + bt : ''}`;
      const verb = pv.kind === 'hitHQ' ? 'TAKE THE HQ' : pv.kind === 'hit' ? 'HIT' : 'TAKE';
      const keep = pv.survMin === pv.survMax ? `keep ${pv.survMax}` : `keep ${pv.survMin}–${pv.survMax}`;
      const adv = !S.novice || S.night > S.cfg.eras.nights; // first game: keep the tooltip to the essentials until era 2
      const bits = adv ? [keep] : [];
      if (adv && pv.momentumP > 0) bits.push(`🔥 ${pct(pv.momentumP)} on a roll`);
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
        ${bits.length ? `<div class="m">${bits.join(' · ')}</div>` : ''}<div class="d">${Name(d)}${d.biz ? ' ' + BIZ_ICON[d.biz] + ' ' + S.cfg.business[d.biz].label.toLowerCase() : ''} · ${(adv ? extra : extra.slice(0, 1)).join(' · ')}</div>`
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
      if (!coach.took && sel < 0) return touchUI ? `① <b>Tap</b> your 🎩 HQ to select it.` : `① <b>Select</b> your 🎩 HQ: left-click it.`;
      if (!coach.took) return touchUI ? `② <b>Tap</b> a glowing block for your odds. <b>Tap again</b> to hit it.` : `② <b>Hit</b> a glowing block: right-click it. The % is your chance to win.`;
      if (anyMove) return `③ Keep taking blocks while you have fresh goons.`;
      return touchUI ? `④ Out of fresh goons. Tap <b>End Night</b> to get paid.` : `④ Out of fresh goons. Press <b>End Night</b> (${K('Space')}) to get paid.`;
    }
    if (n === 2) { // teach the paper (WO-20261211-1005-2): only ever name a block you own or border
      const on = myIntent(), race = !on && openIntents().find(it => S.tiles[it.tile].owner < 0 && bordersMe(it.tile));
      const it = on || race;
      if (!it) { const T = tipCopy(); return '📰 ' + esc(T.none || "Nobody is coming for you tonight. Rivals' plans are in the paper."); }
      const t = S.tiles[it.tile], boss = `<b>${esc(short(S.players[it.pid]))}</b>`;
      if (on) return `📰 ${boss} hits <b class="ilink" data-tile="${t.id}">your ${esc(bare(t))}</b> tonight. Stack goons there or tip off the paper.`;
      return `📰 ${boss}'s after <b class="ilink" data-tile="${t.id}">${esc(tileName(t))}</b>, next to you. Take it first.`;
    }
    if (n === 3 && !coach.built) return touchUI ? `Tap a block deep in your turf, then tap <b>Racket</b>: ${S.cfg.business.racket.incomeMult}× income.` : `Select a block deep in your turf. Press ${K('K')} for a racket: ${S.cfg.business.racket.incomeMult}× income.`;
    return null;
  }
  function renderHint() {
    let h;
    if (!S) h = '';
    else if (S.over) h = 'Game over.' + (touchUI ? '' : ' ' + K('N') + ' for a new game.');
    else if (!me().alive) h = 'You got whacked.' + (touchUI ? '' : ' ' + K('N') + ' for a new game.');
    else if (aiBusy) h = touchUI ? `${S.players[S.current].name} is moving. Tap Skip to fast-forward.` : `${S.players[S.current].name} is moving. Hold ${K('Space')} or press Skip to fast-forward.`;
    else if (sel < 0) {
      const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0);
      h = anyFresh ? (touchUI ? `Tap one of your blocks. End Night when you're done.` : `Left-click one of your blocks. ${K('Space')} ends the night.`)
                   : touchUI ? `All your goons are tired. Tap a block to hire or build, or tap End Night.` : `All your goons are tired. Select a block to hire or build, or press ${K('Space')} to end the night.`;
    } else {
      const t = S.tiles[sel], f = Engine.fresh(t);
      h = f ? (touchUI ? `Tap a glowing block twice to send ${sendCount(t)}. − + change how many.` : `Right-click a glowing block to send ${sendCount(t)}. Scroll to change how many. ${K('R')} hires.`)
            : touchUI ? `No fresh goons here. Tap +1 goon to hire one for $${hireCost(t)}.` : `No fresh goons here. ${K('R')} hires one for $${hireCost(t)}.`;
    }
    const tc = tipCoachLine();
    let c = baitLine() || tc || coachLine();
    const cp = c && /data-tile="(\d+)"/.exec(c), cpId = cp ? +cp[1] : -1;
    if (cpId !== coachPulse) { coachPulse = cpId; if (S && tileEls.length) renderBoard(); }
    const firstSteps = coach && S.night === 1 && !coach.took;
    if (notices.length && S && myTurn() && !firstSteps && !tc) {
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
        if (ev.prevOwner >= 0) return { cls: upset ? 'big' : '', html: `${who(ev.pid)} hit ${poss(ev.prevOwner)} ${bare(t)}${tag}` };
        return { cls: upset || ev.momentum ? '' : 'minor', html: `${who(ev.pid)} took ${tileName(t)}${tag}` };
      case 'repelled': return { cls: upset ? 'big' : '', html: `${cap(who(ev.defender))} ${ev.defender < 0 ? 'ran off' : 'fought off'} ${whom(ev.pid)} at ${tileName(t)} ${dieFace(ev.roll.a)}vs${dieFace(ev.roll.d)}${tag}` };
      case 'hqFall': {
        const nh = ev.newHq >= 0 ? S.tiles[ev.newHq] : null;
        return { cls: 'big', html: `🏚 ${cap(poss(ev.pid))} HQ falls to ${whom(ev.by)}: +$${ev.cash}, +${ev.points}★${ev.flipped.length ? `, ${ev.flipped.length} block${ev.flipped.length === 1 ? "" : "s"} flip` : ""}.${nh ? ` ${ev.pid === HUMAN ? 'You flee' : who(ev.pid) + ' flees'} to ${tileName(nh)}.` : ''}` };
      }
      case 'intent': {
        if (!ev.tipped) return null;
        const to = ev.owner >= 0 ? `${poss(ev.owner)} ${bare(t)}` : tileName(t);
        return { cls: 'big', html: `📞 ${who(ev.by)} tipped off the paper: ${who(ev.pid)} goes for ${to} instead` };
      }
      case 'intentResult': // a strike you redirected landed on another boss (WO-20261211-1005-4)
        if (ev.status !== 'done' || ev.tippedBy !== HUMAN || ev.defender === HUMAN || ev.pid === HUMAN) return null;
        return { cls: 'big', html: `📞 Your tip paid off: ${who(ev.pid)} hit ${ev.defender >= 0 ? poss(ev.defender) + ' ' + bare(t) : tileName(t)}` };
      case 'eliminated': return { cls: 'big', html: `☠ ${who(ev.pid)} ${ev.pid === HUMAN ? 'are' : 'is'} finished. No blocks left.` };
      case 'build': { const b = S.cfg.business[ev.kind]; return { html: `${who(ev.pid)} opened a ${BIZ_ICON[ev.kind]} ${b.label.toLowerCase()} at ${tileName(t)}` }; }
      case 'contract':
        return ev.pid >= 0 ? { cls: 'big', html: `📜 ${who(ev.pid)} ${ev.pid === HUMAN ? 'cash' : 'cashes'} the contract on ${tileName(t)}: <span class="loot">+$${ev.cash} +${ev.points}★</span>` }
                           : { cls: 'minor', html: `📜 Nobody held ${tileName(t)}. The contract lapses.` };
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
    tileEl: id => tileEls[id], labelEl: id => lblEls[id], point: id => screenPoint(id), mapToScreen, board, swingIntent, intentLine,
    get state() { return S; }, get fast() { return fast || spaceHeld || rush; }, evById: id => evById(id),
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
  // Tip off the paper (WO-20261211-1005-1/2): the rival's strike on you swings onto another boss. Undoable.
  function doTip(rival) {
    const r = act(() => Engine.tipOff(S, HUMAN, rival)); if (!r || !r.ok) return;
    if (notices.length && notices[0].startsWith('📞')) { notices.shift(); noticeAt = 0; renderHint(); } // the how-to is done
    pulseTile(r.tile, 2500);
  }
  function doRecruit(n) { if (sel >= 0) act(() => Engine.recruit(S, HUMAN, sel, n)); }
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
    const night0 = Date.now();
    const banner = $('banner');
    while (S && !S.over && S.current !== HUMAN && token === gameToken && me().alive) {
      const pid = S.current, p = S.players[pid];
      banner.textContent = `${p.name}'s night…`; banner.style.setProperty('--pc', p.color);
      banner.classList.add('hidden');
      if (!(fast || spaceHeld)) { void banner.offsetWidth; banner.classList.remove('hidden'); }
      render();
      if (!(fast || spaceHeld) && Date.now() - night0 < UI_CFG.aiNightCap) await wait(UI_CFG.aiTurnPause);
      let fails = 0; const t0 = Date.now();
      for (let i = 0; token === gameToken && !S.over && S.current === pid && me().alive; i++) {
        let a;
        try { a = i >= UI_CFG.maxAiActions || fails >= 3 ? { type: 'end' } : getAI().planNext(S, pid); }
        catch (e) { console.warn('AI.planNext failed — using fallback AI', e); aiBroken = true; a = FallbackAI.planNext(S, pid); }
        if (!a || a.type === 'end') { Engine.endTurn(S); flush(); break; }
        // past the cap: fast-forward, but a fight on your block or the rival's announced strike plays at normal speed
        const it = S.intents && S.intents[pid], to = a.type === 'move' && a.to != null ? S.tiles[a.to] : null;
        const shown = !!to && (to.owner === HUMAN || !!(it && it.status === 'open' && it.tile === to.id));
        const late = Date.now() - night0;
        rush = (Date.now() - t0 > UI_CFG.aiTurnCap || late > UI_CFG.aiNightCap - UI_CFG.aiShowReserve) && !shown || late > UI_CFG.aiNightCap - UI_CFG.aiCapSlack;
        let r;
        try { r = getAI().apply(S, a); } catch (e) { console.warn('AI.apply failed — using fallback AI', e); aiBroken = true; r = { ok: false }; }
        if (!r || !r.ok) fails++;
        flush();
        // pace by what there is to see: a hit on someone's block or the announced strike gets time to read the dice,
        // a grab of a neutral block a beat, hiring half a beat
        const kind = r && r.ok && r.result && r.result.kind, fight = !!kind && kind !== 'move';
        const ms = rush ? 0 : fight && (kind !== 'take' || shown) ? UI_CFG.aiFightDelay : a.type === 'move' || fight ? UI_CFG.aiDelay : UI_CFG.aiDelay / 2;
        if (!(fast || spaceHeld) && r && r.ok) await wait(Math.min(ms, Math.max(0, UI_CFG.aiNightCap - UI_CFG.aiCapSlack - (Date.now() - night0))));
        rush = false;
      }
      rush = false;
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
      const hqIt = hqT && openIntents().find(it => it.tile === hqT.id), onYou = myIntent();
      if (hqIt) flashHint(`⚠ The paper says ${S.players[hqIt.pid].name} is coming for your 🎩 HQ tonight. Hire there${touchUI ? '' : ` (${K('R')})`} or keep goons home.`);
      else if (onYou) flashHint(`⚠ The paper says ${S.players[onYou.pid].name} is coming for your ${bare(S.tiles[onYou.tile])} tonight. Stack goons there, hit first or tip off the paper.`);
      else if (hqT && threatened().has(hqT.id)) flashHint(`⚠ Your 🎩 HQ is under threat (${pct(threatened().get(hqT.id))}). Hire there${touchUI ? '' : ` (${K('R')})`} or keep goons home.`);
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
      if (armed === id || t.owner === HUMAN) { armed = -1; doMove(id); return; } // your own block: no odds to read, one tap moves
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
    if (id !== hover) {
      if (lblEls[hover]) lblEls[hover].classList.remove('lit'); // neutral labels light up under the pointer
      hover = id; if (lblEls[id]) lblEls[id].classList.add('lit');
      if (sel >= 0 || (S && S.novice)) { renderBoard(); } renderTip();
    }
  });
  board.addEventListener('mouseleave', () => { if (touchUI && armed >= 0) return; if (lblEls[hover]) lblEls[hover].classList.remove('lit'); hover = -1; renderTip(); });
  // phone layout hooks: the paper ticker opens on tap, the log hides behind a button
  const intentTile = e => { const l = e.target.closest && e.target.closest('[data-tile]'); return l && l.dataset.tile !== '' ? +l.dataset.tile : -1; };
  $('news').addEventListener('click', e => {
    const tb = e.target.closest && e.target.closest('.tipBtn');
    if (tb) { if (!tb.disabled) doTip(+tb.dataset.rival); return; }
    const id = intentTile(e), open = $('news').classList.contains('open');
    if (id >= 0 && (open || !matchMedia('(max-width: 700px)').matches)) { pulseTile(id, 2500); return; } // tap a line: pulse its block
    $('news').classList.toggle('open');
    if (id >= 0) pulseTile(id, 2500); // the phone ticker opens the paper and points at the block
  });
  $('news').addEventListener('mouseover', e => { if (!touchUI) { const id = intentTile(e); if (id >= 0) pulseTile(id); } });
  $('news').addEventListener('mouseout', e => { if (!touchUI && intentTile(e) >= 0 && !(e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest('[data-tile]'))) pulseTile(-1); });
  $('hint').addEventListener('mouseover', e => { const id = intentTile(e); if (id >= 0) pulseTile(id, 2500); });
  if ($('logBtn')) $('logBtn').addEventListener('click', () => document.body.classList.toggle('show-log'));
  $('boardWrap').addEventListener('wheel', e => {
    if (sel < 0 || !myTurn()) return;
    e.preventDefault(); adjustSend(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  $('sendPanel').addEventListener('click', e => {
    const a = e.target.closest('button'); if (!a || a.disabled) return;
    ({ less: () => adjustSend(-1), more: () => adjustSend(1), hire1: () => doRecruit(1), hire5: () => doRecruit(5), build: () => doBuild(a.dataset.kind) })[a.dataset.a]();
  });
  $('undoBtn').addEventListener('click', undo);
  $('endBtn').addEventListener('click', endNight);
  $('skipBtn').addEventListener('click', () => { fast = true; $('banner').classList.add('hidden'); render(); });
  $('helpBtn').addEventListener('click', () => showStart(true));
  $('hint').addEventListener('click', e => { if (e.target.id === 'skipTips') { retireCoach(); if (tipCoach) tipCoach.night = -1; render(); } });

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
      `⚓ docks ${inc('docks')}${T.docks.recruitCost ? ` · hire $${T.docks.recruitCost}` : ''}`, '🌉 bridge', '🌳 park (blocked)',
      `🎩 HQ +${c.combat.hqBonus} def`, `<i class="neonmark">$</i> racket`, ...(B.safehouse ? [`🛡 safehouse +${B.safehouse.defense}`] : []), ...(B.front ? ['🏛 front'] : []),
      '📜 contract', '🔥 on a roll', '<i class="hatch"></i> cut off', '<span style="color:var(--fail)">⚠ threatened</span>',
    ].map(s => `<span>${s}</span>`).join('');
  }

  function showStart(help) {
    const c = S ? S.cfg : CONFIG, E = c.eras, B = c.business, T = c.tiles;
    const ce = (c.events.find(e => e.contract) || {}).contract || { cash: 0, points: 0 };
    const howto = `<ul>
      <li><b>Take blocks.</b> Select your block, then hit a glowing neighbour (right-click, or tap it twice). Each side adds a die, and the tooltip shows your <b style="color:var(--win)">WIN %</b>. Scroll to send more goons. Win by ${c.combat.momentumMargin}+ and the crew is <b>🔥 on a roll</b>: it can attack again.</li>
      <li><b>Score in eras.</b> ${E.count} eras of ${E.nights} nights. Each era ends with ★ for turf rank (${E.turf.join('/')}) and income rank (${E.income.join('/')}). A rival HQ is worth +${c.hqFall.points}★. Most ★ wins, or own ${Math.round(c.victory.dominance * 100)}% of the city to win on the spot.</li>
      <li><b>Spend.</b> ${touchUI ? '<b>+1 goon</b>' : '<kbd>R</kbd>'} hires a goon ($${c.economy.recruitCost}). ${touchUI ? '<b>Racket</b>' : '<kbd>K</kbd>'} builds a racket ($${B.racket.cost}): ${B.racket.incomeMult}× income, but whoever takes the block loots $${B.racket.loot}.</li>
      <li><b>Stay connected.</b> Only blocks linked to your HQ pay. Past ${c.economy.overheadFrom} blocks, each one costs $${c.economy.overhead} a night in payroll. 🌉 Bridges are the only way over the river.</li>
      <li><b>Read the paper.</b> It names the block each rival goes for tonight, before you move. Once a night, <b>Tip off</b> ($${c.intents ? c.intents.tipCost : 6}) sends a rival who's coming for you, or racing you to a block, somewhere else. A 📜 contract pays $${ce.cash} and ${ce.points}★ to whoever holds the marked block at dawn.</li>
    </ul>`;
    if (help && S && !S.over) {
      overlay(`<h2>How to play</h2>${howto}<div class="row"><button class="btn big" id="ovGo">Back to the streets</button><button class="btn ghost" id="tutBtn">📖 Picture guide</button></div>`, () => { markHowto(); hideOverlay(); });
      $('tutBtn').onclick = () => Tutorial.open(c, () => showStart(true));
      return;
    }
    const best = getBest();
    overlay(`<h1>TURF</h1><div class="tag">A mob war in 10 minutes. Tomorrow's paper is already out.</div>
      <ul class="intro">
        <li>Take blocks. Every block linked to your 🎩 HQ pays you each night.</li>
        <li><b>Select</b> your block, then <b>hit</b> a glowing one. The % is your chance to win.</li>
        <li><b>Read the paper.</b> Pay it $${c.intents ? c.intents.tipCost : 6} and a rival hits someone else.</li>
        <li>${E.count * E.nights} nights in ${E.count} eras. Most ★ wins. Tips guide your first game.</li>
      </ul>
      <div class="row diff"><span class="muted">Rivals:</span>${DIFFS.map(d => `<button class="btn${d === difficulty ? ' on' : ''}" data-diff="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}<div class="spacer"></div><button class="btn ghost" id="tutBtn" title="An illustrated guide to the rules">📖 How to play</button></div>
      <div class="row start">${URL_SEED != null ? `<button class="btn big" id="ovGo">City ${URL_SEED} ▸</button><button class="btn" id="ovToday">Today's city</button>` : `<button class="btn big" id="ovGo">Today's city ▸</button>`}<button class="btn" id="ovNew" title="A random city">New city</button></div>
      ${best ? `<div class="muted best">Your best today: <b>${ordinal(best.place)}</b> · ${best.points}★</div>` : ''}`, () => {
      markHowto();
      newGame(URL_SEED != null ? URL_SEED : todaySeed());
    });
    if ($('ovToday')) $('ovToday').onclick = () => { markHowto(); newGame(todaySeed()); };
    $('ovNew').onclick = () => { markHowto(); newGame(null); };
    $('tutBtn').onclick = () => { markHowto(); Tutorial.open(c, () => showStart(false)); };
    document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
      difficulty = b.dataset.diff; setDiff(difficulty);
      document.querySelectorAll('[data-diff]').forEach(x => x.classList.toggle('on', x === b));
    });
  }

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

  let goShown = false, lastResult = '';
  function copyText(t) { // clipboard API where allowed (https), else the old textarea trick (file://)
    const old = () => { const a = document.createElement('textarea'); a.value = t; a.style.position = 'fixed'; a.style.opacity = '0'; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* ignore */ } a.remove(); return ok; };
    if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(t).then(() => true, () => old());
    return Promise.resolve(old());
  }
  function showGameOver() {
    if (goShown) return;
    goShown = true;
    const st = S.stats[HUMAN], p = me();
    const won = S.over && S.winner === HUMAN;
    const delay = !p.alive ? 2200 : won ? 1100 : 900;
    const title = won ? 'You run this town.' : !p.alive ? `${S.players[p.eliminatedBy] ? S.players[p.eliminatedBy].name : 'The streets'} finished you.` : `${S.players[S.winner].name} runs the city.`;
    const whyTxt = ({ points: `Most ★ after ${S.cfg.eras.count} eras.`, 'owns the city': `Owned ${Math.round(S.cfg.victory.dominance * 100)}% of the city: instant win.`, 'last boss standing': 'Last boss standing.' }[S.winReason] || S.winReason || '');
    // Rank with the engine's tiebreak (points, then blocks, then net income), so a lost tie isn't "1st".
    const rankKey = q => [q.points, Engine.owned(S, q.id).length, Engine.incomeOf(S, q.id).net];
    const ahead = (a, b) => { const x = rankKey(a), y = rankKey(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
    const place = 1 + S.players.filter(q => q.id !== HUMAN && q.alive && ahead(q, p) > 0).length;
    const top = S.players.filter(q => q.alive).sort((a, b) => ahead(b, a));
    const [ta, tb] = top, tied = S.winReason === 'points' && tb && ta.points === tb.points;
    const tieTxt = !tied ? '' : rankKey(ta)[1] !== rankKey(tb)[1]
      ? ` Tied on ${ta.points}★, won on blocks (${rankKey(ta)[1]} to ${rankKey(tb)[1]}).`
      : ` Tied on ${ta.points}★ and blocks, won on income.`;
    const reason = !p.alive ? `You lost your last block on night ${p.eliminatedNight}.` : whyTxt + tieTxt;
    const result = `TURF · city ${S.seed} · ${p.alive ? ordinal(place) : `out on night ${p.eliminatedNight}`} · ${p.points}★`
      + (st.calledIt ? ` · beat ${st.calledIt} strike${st.calledIt === 1 ? '' : 's'}` : '')
      + (st.tipOffs ? ` · ${st.tipOffs} tip-off${st.tipOffs === 1 ? '' : 's'}` : '');
    if (S.seed === todaySeed() && p.alive) saveBest(place, p.points);
    lastResult = result + '\n' + cityLink(S.seed);
    const extra = { head: '<th>Blocks</th><th>HQs taken</th><th>📜</th>', row: q => `<td>${Engine.owned(S, q.id).length}</td><td>${S.stats[q.id].hqTaken || 0}</td><td>${S.stats[q.id].contracts || 0}</td>` };
    setTimeout(() => overlay(`<h2 style="color:${won ? 'var(--win)' : 'var(--fail)'}">${title}</h2><div class="tag">${reason}</div>
      ${pointsTable(null, extra)}
      <div class="stats"><span>Blocks taken / peak turf</span><span>${st.taken} / ${st.peakTiles}</span>
      <span>Fights / upsets</span><span>${st.rolls || 0} / ${st.upsets || 0}</span><span>Goons hired</span><span>${st.recruited}</span>
      <span>Businesses built / rival rackets looted</span><span>${st.builds || 0} / ${st.loots || 0}</span>
      <span>Difficulty · city</span><span>${S.difficulty || 'normal'} · ${S.seed}</span></div>
      <div class="result"><span>${result}</span><button class="btn" id="ovCopy">📋 Copy result</button></div>
      <div class="row"><button class="btn big" id="ovGo">Play again ▸</button><button class="btn" id="ovSame">Same city</button><button class="btn" id="ovLook">Look at the map</button></div>`,
      () => newGame(), 'over'), delay);
    setTimeout(() => {
      const same = $('ovSame'), look = $('ovLook');
      if (same) same.onclick = () => newGame(S.seed);
      if (look) look.onclick = hideOverlay;
      const cp = $('ovCopy'); if (cp) cp.onclick = () => copyText(lastResult).then(ok => { cp.textContent = ok ? 'Copied ✓' : 'Copy failed'; console.info('TURF result copied:', lastResult); });
    }, delay + 50);
  }

  // ---------- game lifecycle ----------
  function newGame(seed) {
    gameToken++; aiBusy = false; fast = false; goShown = false; aiBroken = false;
    S = Engine.newGame(CONFIG, seed == null ? undefined : seed, { difficulty }); // difficulty before night 1's intents (read by js/ai.js)
    sel = -1; sendN = null; hover = -1; undoStack = []; nightRecap = null; onRoll.clear();
    S.novice = !coachDone(); coach = S.novice ? { took: 0, hired: false, built: false } : null; notices = []; noticeAt = 0; reveal = {}; tipCoach = null;
    $('log').innerHTML = ''; $('banner').classList.add('hidden');
    hideOverlay();
    buildBoard(); renderLegend();
    addLog({ cls: 'night', html: `— Night 1 · Era 1 · ${eraName(0)} · ${S.difficulty} · city ${S.seed} —` });
    addLog({ cls: 'minor', html: `${who(HUMAN)} start at the 🎩 in the north-west. ${window.AI ? '' : '(fallback AI)'}` });
    flush();
    if (S.current !== HUMAN) runAI();
  }

  // debug hook for the console / tests
  window.TurfUI = { get state() { return S; }, get sel() { return sel; }, get myTurn() { return myTurn(); }, get aiBusy() { return aiBusy; }, moveButton: 'right', newGame, get result() { return lastResult; }, render, UI_CFG, tileEl: id => tileEls[id], point: id => screenPoint(id),
    get mapLayer() { return mapG; }, get rotated() { return !!rotated; }, mapToScreen, upright, pulseTile, headlineFor, openIntents };

  // boot: show a city behind the start card
  S = Engine.newGame(CONFIG, URL_SEED != null ? URL_SEED : todaySeed(), { difficulty }); buildBoard(); renderLegend(); Engine.drainEvents(S); render();
  showStart(false);
})();
