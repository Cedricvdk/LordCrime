// =====================================================================
//  TURF ui — rendering + input. Reads Engine, CONFIG, AI (optional), FX.
//  Model: one global game state `S`. Every action -> render() -> FX.handle
//  for each drained engine event. Tile DOM elements are created once and
//  only get their classes/text updated, so CSS transitions work.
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
    howtoKey: 'turf.howto.v3',
    diffKey: 'turf.difficulty',
  };
  const DIFFS = ['easy', 'normal', 'hard'];
  function getDiff() { try { const d = localStorage.getItem(UI_CFG.diffKey); return DIFFS.includes(d) ? d : 'normal'; } catch (e) { return 'normal'; } }
  function setDiff(d) { try { localStorage.setItem(UI_CFG.diffKey, d); } catch (e) { /* ignore */ } }
  let difficulty = getDiff();
  const HUMAN = 0;
  const GLYPH = { tenement: '🏚', shop: '🏪', club: '🎷', casino: '🎰', hq: '🎩', precinct: '🚓', park: '🌳' };
  const $ = id => document.getElementById(id);

  let S = null;                // game state
  let gameToken = 0;           // bumps on new game -> aborts a running AI loop
  let sel = -1;                // selected tile id
  let sendN = null;            // null = all fresh goons
  let hover = -1;              // hovered tile id
  let aiBusy = false, fast = false, spaceHeld = false;
  let logItems = [];
  const tileEls = [];
  let heatPeek = false;         // hovering the heat meter / bribe button
  let undoStack = [];          // snapshots of this night's human actions; cleared by any fight (no re-rolls)
  let nightRecap = null;       // what rivals did while you slept
  const onRoll = new Map();    // tileId -> pid: crews that won big and stay fresh ("on a roll")

  // ---------- helpers ----------
  const me = () => S.players[HUMAN];
  const myTurn = () => S && !S.over && !aiBusy && S.current === HUMAN && me().alive;
  const tileName = t => S.cfg.tiles[t.type].label;
  const cost = () => S.cfg.economy.recruitCost;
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
  // object position: "fought off you", "ran off Mama Rosa"
  const whom = pid => pid === HUMAN ? who(pid).replace('>You<', '>you<') : who(pid);
  const cap = h => h.startsWith('the ') ? 'T' + h.slice(1) : h;
  function who(pid) {
    if (pid < 0) return 'the locals';
    const p = S.players[pid];
    return `<b style="--pc:${p.color}">${pid === HUMAN ? 'You' : p.name}</b>`;
  }
  const defBonus = t => t.owner >= 0 && S.players[t.owner].hq === t.id ? (S.cfg.tiles[t.type].defenseBonus || 0) : 0;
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
      const p = Engine.fightOdds(S, best, t.goons, defBonus(t), atk).winP;
      if (p >= UI_CFG.threatP) out.set(t.id, p);
    });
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
  const sendCount = t => { const f = Engine.fresh(t); return sendN == null ? f : Math.max(1, Math.min(sendN, f)); };

  // ---------- fallback AI (only if js/ai.js is missing) ----------
  const FallbackAI = {
    planNext(s, pid) {
      const p = s.players[pid];
      if (p.cash >= s.cfg.economy.recruitCost) return { type: 'recruit', pid, tile: p.hq, n: Math.floor(p.cash / s.cfg.economy.recruitCost) };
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
      if (a.type === 'racket') return Engine.racket(s, a.pid, a.tile);
      return Engine.endTurn(s);
    },
  };
  const getAI = () => window.AI || FallbackAI;

  // ---------- build DOM once ----------
  const board = $('board');
  const PARTS = ['glyph', 'pips', 'hat', 'count', 'tired', 'threat', 'neon', 'roll', 'odds'];
  function buildBoard() {
    board.innerHTML = ''; tileEls.length = 0;
    S.tiles.forEach(t => {
      const el = document.createElement('div');
      el.className = 'tile';
      el.dataset.id = t.id;
      el.innerHTML = PARTS.map(p => `<span class="${p}"></span>`).join('');
      el.q = {}; PARTS.forEach((p, i) => { el.q[p] = el.children[i]; });
      board.appendChild(el); tileEls[t.id] = el;
    });
  }
  const setText = (el, v) => { v = String(v); if (el.textContent !== v) el.textContent = v; };

  // ---------- render ----------
  function render() {
    if (!S) return;
    renderBoard(); renderTop(); renderNews(); renderTurf(); renderRivals(); renderPanel(); renderTip(); renderHint();
  }

  function renderBoard() {
    const conn = S.players.map(p => Engine.connectedSet(S, p.id));
    const selT = sel >= 0 ? S.tiles[sel] : null;
    const targets = selT && myTurn() ? new Set(Engine.targetsFrom(S, HUMAN, sel)) : new Set();
    board.classList.toggle('ai', aiBusy);
    const threats = threatened();
    // hovering heat / bribe: show exactly what a raid would hit
    const risk = new Set(heatPeek && S && me().alive ? [...Engine.raidStackTiles(S, HUMAN), ...Engine.raidRacketTiles(S, HUMAN)].map(t => t.id) : []);
    const ev = Engine.curEvent(S);
    S.tiles.forEach(t => {
      const el = tileEls[t.id], q = el.q, pass = Engine.passable(S, t);
      const owner = t.owner >= 0 ? S.players[t.owner] : null;
      const isHQ = owner && owner.hq === t.id && t.type === 'hq';
      const cls = ['tile', t.type];
      let odds = '';
      if (!pass) cls.push('blocked');
      if (owner) {
        cls.push('owned');
        el.style.setProperty('--pc', owner.color); el.style.setProperty('--on', inkFor(owner.color));
        if (!conn[t.owner].has(t.id)) cls.push('cut');
        if (t.owner === HUMAN) cls.push('mine');
      }
      if (t.racket) cls.push('racket');
      if (risk.has(t.id)) cls.push('raidrisk');
      // rival HQs: your best pooled odds right now (the first kill usually decides the game)
      if (myTurn() && owner && t.owner !== HUMAN && owner.hq === t.id && t.type === 'hq' && !targets.has(t.id)) {
        const pool = Engine.neighbors(S, t.id).reduce((a, n) => a + (S.tiles[n].owner === HUMAN ? Engine.fresh(S.tiles[n]) : 0), 0);
        if (pool > 0) {
          const o = Engine.fightOdds(S, pool, t.goons, S.cfg.tiles.hq.defenseBonus || 0, ev.attackBonus || 0);
          odds = '🎯' + pct(o.winP); el.style.setProperty('--oc', BANDC[band(o.winP)]);
        }
      }
      if (isHQ) cls.push('hq');
      if (t.id === sel) cls.push('sel');
      if (targets.has(t.id)) {
        const pv = Engine.previewMove(S, HUMAN, sel, t.id, sendCount(selT));
        if (pv.kind === 'move') cls.push('target', 'friend');
        else { const b = band(pv.winP); cls.push('target', b); odds = pct(pv.winP); el.style.setProperty('--oc', BANDC[b]); }
      }
      const rolling = onRoll.get(t.id) === t.owner && t.owner >= 0 && Engine.fresh(t) > 0 && S.current === t.owner;
      if (rolling) cls.push('rolling');
      // keep fx-* classes the FX layer may have added
      el.classList.forEach(c => { if (c.startsWith('fx-')) cls.push(c); });
      const cn = cls.join(' ');
      if (el.className !== cn) el.className = cn;

      setText(q.glyph, GLYPH[t.type] || '');
      setText(q.pips, pass ? pips(t) : '');
      setText(q.hat, isHQ ? '🎩' : '');
      setText(q.count, pass ? t.goons : '');
      setText(q.threat, threats.has(t.id) ? '⚠' : '');
      setText(q.neon, t.racket ? '$' : '');
      setText(q.roll, rolling ? '🔥' : '');
      setText(q.odds, odds);
      q.count.classList.toggle('spent', !!owner && t.goons > 0 && Engine.fresh(t) === 0);
      q.count.classList.toggle('zero', !!owner && t.goons === 0);
      setText(q.tired, owner && t.tired > 0 && Engine.fresh(t) > 0 ? t.tired + '💤' : owner && t.tired > 0 ? '💤' : '');
      el.title = !pass ? tileName(t) + ' — impassable'
        : `${tileName(t)}${t.racket ? ' (RACKET: 2× income, loot for whoever takes it)' : ''} · ${owner ? owner.name : 'neutral'} · ${t.goons} goons${t.tired ? ` (${t.tired} tired)` : ''}`
          + (S.cfg.tiles[t.type].incomeDice ? ' · pays 2d6−2 a night (avg 5)' : '')
          + (owner && !conn[t.owner].has(t.id) ? ' · CUT OFF from HQ: pays nothing' : '')
          + (threats.has(t.id) ? ` · ⚠ a rival wins here ${pct(threats.get(t.id))} of the time` : '');
    });
  }

  function renderTop() {
    const p = me(), h = S.cfg.heat;
    const inc = withEvent(S.nextEvent, () => Engine.incomeOf(S, HUMAN));
    const tilde = hasCasino(HUMAN) ? '~' : '';
    $('night').innerHTML = `Night <b>${Math.min(S.night, S.cfg.victory.maxNights)}</b>/${S.cfg.victory.maxNights}`;
    $('cash').innerHTML = `$<b>${p.cash}</b> <span class="sub">(+${tilde}${inc.net} next night)</span>` +
      (inc.payroll ? ` <span class="sub" style="color:var(--fail)" title="Payroll: every block past ${S.cfg.economy.overheadFrom} costs $${S.cfg.economy.overhead || 1} a night">−$${inc.payroll} payroll</span>` : '');
    $('cash').title = `Cash. Next night your HQ-connected blocks pay about $${inc.net}` + (tilde ? ' (casinos roll 2d6−2 each)' : '') + (evById(S.nextEvent).incomeMult ? ` — ${evById(S.nextEvent).label} included` : '');
    const rc = Engine.raidChance(S, p.heat);
    let segs = '';
    for (let i = 1; i <= h.max; i++) {
      const on = i <= p.heat;
      segs += `<i class="${on ? 'on' : ''}${on && rc >= 0.3 ? ' hot' : ''}"></i>`;
    }
    $('heatMeter').innerHTML = segs;
    $('heatTxt').innerHTML = `${p.heat}/${h.max} · <span class="${rc >= 0.3 ? 'raidhot' : ''}">raid ${pct(rc)}</span>`;
    $('heat').title = `Heat ${p.heat}/${h.max}. When you end your night the cops raid you with ${pct(rc)} chance (${Math.round(h.raidChancePerHeat * 100)}% per heat point) , halve your ${h.raidStacks} biggest crews and shut your ${h.raidRackets || 0} richest rackets (outlined on the board while you hover).\nHeat falls by ${h.decay} each night. Taking a neutral block +${h.takeNeutral}, hitting a rival +${h.hitRival}, hitting an HQ +${h.hitHQ}, next to a precinct +${h.nearPrecinct}.`;
    const bb = $('bribeBtn'), bc = Engine.bribeCost(S), bribed = p.bribes >= h.bribesPerNight;
    const after = Engine.raidChance(S, Math.max(0, p.heat - h.bribeAmount));
    bb.innerHTML = bribed ? 'Bribed ✓' : `Bribe <b>$${bc}</b>${bc > h.bribeCost ? '!' : ''} → ${h.bribeAmount >= h.max ? 'heat 0' : '−' + h.bribeAmount + ' heat'}`;
    bb.title = bribed ? 'One bribe per night — the cops are already paid.' : `B — raid chance ${pct(rc)} → ${pct(after)}${bc > h.bribeCost ? ` (bribes cost double tonight: ${Engine.curEvent(S).label})` : ''}`;
    bb.disabled = !myTurn() || p.heat <= 0 || p.cash < bc || bribed;
    $('undoBtn').disabled = !myTurn() || !undoStack.length;
    const done = S.over || !p.alive;
    $('endBtn').textContent = done ? 'New game ▸' : 'End Night ▸';
    $('endBtn').disabled = !myTurn() && !done;
    // nudge End Night when nothing useful is left
    const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0 && Engine.targetsFrom(S, HUMAN, t.id).length);
    $('endBtn').classList.toggle('nudge', myTurn() && !anyFresh && p.cash < cost());
  }

  function renderNews() {
    const a = Engine.curEvent(S), b = evById(S.nextEvent);
    const html = `<div class="paper"><div class="mast">THE NIGHT EDITION</div>
      <div class="item ${a.id === 'quiet' ? 'quiet' : ''}"><span class="when">TONIGHT</span><b>${a.label}</b><span>${a.text}</span></div>
      <div class="item next ${b.id === 'quiet' ? 'quiet' : ''}"><span class="when">TOMORROW</span><b>${b.label}</b><span>${b.text}</span></div></div>`;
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
    $('turfMark').firstChild.textContent = `${Math.ceil(walk * d)} blocks = win`;
  }

  function renderRivals() {
    $('rivals').innerHTML = S.players.map(p => {
      const n = Engine.owned(S, p.id).length, inc = Engine.incomeOf(S, p.id).net, rc = Engine.raidChance(S, p.heat);
      const acting = aiBusy && S.current === p.id && !S.over;
      return `<div class="boss${p.alive ? '' : ' dead'}${acting ? ' acting' : ''}" style="--pc:${p.color}">
        <span class="chip"></span><span class="name">${p.id === HUMAN ? 'You' : p.name}</span><span class="turf">${n} ▦</span>
        <span class="nums"><span>$<b>${p.cash}</b> +${hasCasino(p.id) ? '~' : ''}${inc}</span><span class="${rc >= 0.3 ? 'hot' : ''}">heat <b>${p.heat}</b> · raid ${pct(rc)}</span>${p.alive ? '' : `<span>whacked n${p.eliminatedNight}</span>`}</span></div>`;
    }).join('');
    $('skipBtn').classList.toggle('hidden', !aiBusy || fast);
  }

  function renderPanel() {
    const panel = $('sendPanel');
    if (sel < 0 || !myTurn()) { panel.classList.add('hidden'); return; }
    const t = S.tiles[sel], f = Engine.fresh(t), c = cost(), cash = me().cash, rk = S.cfg.rackets;
    panel.classList.remove('hidden');
    $('sendTxt').textContent = f ? `send ${sendCount(t)}/${f}` : (t.goons - t.tired <= 1 && t.tired === 0 ? '1 holds the corner' : 'all tired');
    panel.querySelector('[data-a=less]').disabled = !f || sendCount(t) <= 1;
    panel.querySelector('[data-a=more]').disabled = !f || sendCount(t) >= f;
    $('hire1').textContent = `+1 goon $${c}`; $('hire1').disabled = cash < c;
    const n5 = Math.min(5, Math.floor(cash / c));
    $('hire5').textContent = n5 >= 2 && n5 < 5 ? `+${n5} $${n5 * c}` : `+5 $${5 * c}`; $('hire5').disabled = n5 < 2;
    const base = S.cfg.tiles[t.type].income;
    const rb = $('racketBtn');
    rb.textContent = t.racket ? 'Racket running ✓' : base ? `Racket $${rk.cost} → ${rk.incomeMult}× income` : 'No racket here';
    rb.disabled = t.racket || !base || cash < rk.cost;
    rb.title = t.racket ? 'Already a racket. If a rival takes this block, they loot $' + rk.loot + ' and wreck it.'
      : `K — pay $${rk.cost} once: this block pays ${rk.incomeMult}× forever. Risk: a rival who takes it loots $${rk.loot}.`;
    // place diagonally (bottom-right) so the panel never covers an orthogonal target
    const el = tileEls[sel], wrap = $('boardWrap');
    const W = wrap.clientWidth, H = wrap.clientHeight, pw = panel.offsetWidth, ph = panel.offsetHeight;
    let x = el.offsetLeft + el.offsetWidth + 4, y = el.offsetTop + el.offsetHeight + 4;
    if (x + pw > W) x = el.offsetLeft - pw - 4;
    if (y + ph > H) y = el.offsetTop - ph - 4;
    panel.style.left = x + 'px'; panel.style.top = y + 'px';
  }

  function renderTip() {
    const tip = $('tip');
    const selT = sel >= 0 ? S.tiles[sel] : null;
    if (!selT || hover < 0 || hover === sel || !myTurn() || !Engine.targetsFrom(S, HUMAN, sel).includes(hover)) { tip.classList.add('hidden'); return; }
    const d = S.tiles[hover], n = sendCount(selT), f = Engine.fresh(selT);
    const pv = Engine.previewMove(S, HUMAN, sel, hover, n);
    if (!pv.ok) { tip.classList.add('hidden'); return; }
    let html, col;
    if (pv.kind === 'move') {
      col = '#9cc7ff';
      html = `<div class="v">MOVE → ${n}</div><div class="d">${tileName(d)} · reinforce (they arrive tired)</div>`;
    } else {
      const b = band(pv.winP); col = BANDC[b];
      const bonus = pv.power - d.goons;
      const vs = d.owner < 0 ? `vs ${d.goons} local${d.goons === 1 ? '' : 's'}` : `vs ${d.goons} goon${d.goons === 1 ? '' : 's'}${bonus ? ` +${bonus} HQ` : ''}`;
      const verb = pv.kind === 'hitHQ' ? 'WHACK THE BOSS' : pv.kind === 'hit' ? 'HIT' : 'TAKE';
      const keep = pv.survMin === pv.survMax ? `keep ${pv.survMax}` : `keep ${pv.survMin}–${pv.survMax}`;
      const bits = [keep];
      if (pv.momentumP > 0) bits.push(`🔥 ${pct(pv.momentumP)} on a roll`);
      bits.push(`+${pv.heat} heat${pv.nearCops ? ' (near 🚓)' : ''}`);
      if (pv.loot) bits.push(`<span class="loot">+$${pv.loot} loot</span>`);
      const extra = [vs + ' + d6 each'];
      if (pv.atkBonus) extra.push(`+${pv.atkBonus} attack (${Engine.curEvent(S).label})`);
      if (pv.winP < 1) extra.push(`if it fails they keep ~${pv.defenderLeft}, you lose ${n}`);
      // how sending more/less changes the odds
      let ladder = '';
      if (f > 1) {
        const lo = Math.max(1, Math.min(n - 2, f - 4)), hi = Math.min(f, lo + 4);
        for (let k = lo; k <= hi; k++) {
          const p = Engine.previewMove(S, HUMAN, sel, hover, k).winP;
          ladder += `<span class="${k === n ? 'cur' : ''}" style="color:${BANDC[band(p)]}">${k}→${pct(p)}</span>`;
        }
        ladder = `<div class="ladder"><span class="lbl">send</span>${ladder}<span class="lbl">wheel ±</span></div>`;
      }
      html = `<div class="v"><span class="pc">${pct(pv.winP)}</span> WIN <span class="verb">${verb}</span></div>
        <div class="m">${bits.join(' · ')}</div><div class="d">${tileName(d)}${d.racket ? ' 💲racket' : ''} · ${extra.join(' · ')}</div>${ladder}`;
    }
    tip.style.setProperty('--c', col);
    tip.innerHTML = html;
    tip.classList.remove('hidden');
    // place it on the far side of the target (away from the selection), so it
    // never hides the selected block or its other targets
    const el = tileEls[hover], wrap = $('boardWrap');
    const W = wrap.clientWidth, H = wrap.clientHeight, tw = tip.offsetWidth, th = tip.offsetHeight;
    const ex = el.offsetLeft, ey = el.offsetTop, ew = el.offsetWidth, eh = el.offsetHeight;
    const dx = d.x - selT.x, dy = d.y - selT.y;
    let x, y;
    if (dy < 0) { x = ex + ew / 2 - tw / 2; y = ey - th - 6; }
    else if (dy > 0) { x = ex + ew / 2 - tw / 2; y = ey + eh + 6; }
    else if (dx > 0) { x = ex + ew + 6; y = ey + eh / 2 - th / 2; }
    else { x = ex - tw - 6; y = ey + eh / 2 - th / 2; }
    // flip if it would leave the board
    if (y < 0) y = ey + eh + 6; if (y + th > H) y = ey - th - 6;
    if (x < 0 && dx < 0) x = ex + ew + 6; if (x + tw > W && dx > 0) x = ex - tw - 6;
    x = Math.max(0, Math.min(W - tw, x)); y = Math.max(0, Math.min(H - th, y));
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }

  function renderHint() {
    const K = k => `<kbd>${k}</kbd>`;
    let h;
    if (!S) h = '';
    else if (S.over) h = 'Game over. ' + K('N') + ' for a new game.';
    else if (!me().alive) h = 'You got whacked. ' + K('N') + ' for a new game.';
    else if (aiBusy) h = `${S.players[S.current].name} is making moves… hold ${K('Space')} or press Skip to fast-forward`;
    else if (sel < 0) {
      const anyFresh = Engine.owned(S, HUMAN).some(t => Engine.fresh(t) > 0);
      h = anyFresh ? `Click one of your blocks to command its goons · ${K('Space')} ends the night`
                   : `All your goons are tired. Click a block and ${K('R')} to hire, or ${K('Space')} to end the night`;
    } else {
      const t = S.tiles[sel], f = Engine.fresh(t);
      h = f ? `Click a glowing block to send ${sendCount(t)} · wheel / ${K('+')}${K('−')} odds · ${K('R')} hire · ${K('K')} racket · ${K('Shift')}+click switch · ${K('U')} undo`
            : `These goons are tired tonight. ${K('R')} hire ($${cost()}) · ${K('K')} racket · ${K('Esc')} pick another block`;
    }
    if (S && myTurn()) {
      const p = me(), rc = Engine.raidChance(S, p.heat), h2 = S.cfg.heat;
      if (rc >= 0.3) {
        const after = Engine.raidChance(S, Math.max(0, p.heat - h2.bribeAmount));
        const canBribe = p.bribes < h2.bribesPerNight;
        h += `<span class="warn">🚨 ${pct(rc)} raid chance when you end the night${canBribe ? ` — ${K('B')} bribe $${Engine.bribeCost(S)} → ${pct(after)}` : ''}</span>`;
      }
    }
    $('hint').innerHTML = h;
  }

  // ---------- events -> log + fx ----------
  const pick = a => a[Math.floor(Math.random() * a.length)];
  const dieFace = v => v >= 1 && v <= 6 ? '⚀⚁⚂⚃⚄⚅'[v - 1] : String(v);
  function describe(ev) {
    const t = ev.to != null ? S.tiles[ev.to] : null;
    const upset = ev.roll && ((ev.type === 'capture' && ev.roll.winP < 0.5) || (ev.type === 'repelled' && ev.roll.winP >= 0.5));
    const tag = (upset ? ` <span class="upset">UPSET (${pct(ev.roll.winP)})</span>` : '') + (ev.momentum && ev.pid === HUMAN ? ' 🔥 on a roll' : '') + (ev.loot ? ` <span class="loot">+$${ev.loot} loot</span>` : '');
    switch (ev.type) {
      case 'nightStart': { const e = evById(ev.event); return { cls: 'night', html: `— Night ${ev.night} · ${e.label} —` }; }
      case 'capture':
        if (ev.kind === 'hitHQ') return { cls: 'big', html: `${who(ev.pid)} stormed ${poss(ev.prevOwner)} HQ!${tag}` };
        if (ev.prevOwner >= 0) return { cls: upset ? 'big' : '', html: `${who(ev.pid)} ${pick(['muscled into', 'shot up', 'took over'])} ${poss(ev.prevOwner)} ${tileName(t)}${tag}` };
        return { cls: upset || ev.momentum ? '' : 'minor', html: `${who(ev.pid)} ${pick(['moved in on', 'took', 'leaned on'])} the ${tileName(t)}${tag}` };
      case 'repelled': return { cls: upset ? 'big' : '', html: `${cap(who(ev.defender))} ${ev.defender < 0 ? 'ran off' : 'fought off'} ${whom(ev.pid)} at the ${tileName(t)} ${dieFace(ev.roll.a)}vs${dieFace(ev.roll.d)}${tag}` };
      case 'raid': return { cls: 'big', html: `${ev.by === 'feds' ? '🕴 THE FEDS RAID' : '🚨 COPS RAID'} ${who(ev.pid)}! ${ev.hit.reduce((a, h) => a + h.lost, 0)} goons pinched` };
      case 'eliminated': return { cls: 'big', html: `☠ ${who(ev.pid)} ${ev.pid === HUMAN ? 'are' : 'is'} finished. ${who(ev.by)} takes ${ev.flipped.length} blocks${ev.cash ? ` and $${ev.cash}` : ''}` };
      case 'bribe': return { cls: 'minor', html: `${who(ev.pid)} paid off the cops (heat ${ev.heat})` };
      case 'racket': return { html: `${who(ev.pid)} set up a racket at the ${tileName(S.tiles[ev.tile])} 💲` };
      case 'turnStart':
        if (ev.bonus) return { html: `📦 ${who(ev.pid)} ${ev.pid === HUMAN ? 'get' : 'gets'} $${ev.bonus} of hot goods off the docks` };
        return ev.pid === HUMAN && ev.income ? { cls: 'minor', html: `${who(HUMAN)} collected $${ev.income} in protection` } : null;
      case 'gameOver': return { cls: 'big', html: `${who(ev.winner)} ${ev.winner === HUMAN ? 'run' : 'runs'} the city (${ev.reason})` };
    }
    return null;
  }
  function addLog(item) {
    logItems.push(item);
    if (logItems.length > UI_CFG.logLines) logItems = logItems.slice(-UI_CFG.logLines);
    // append only the new line, so older lines don't re-run their slide-in animation
    const log = $('log'), div = document.createElement('div');
    div.className = item.cls || ''; div.innerHTML = item.html;
    log.appendChild(div);
    while (log.children.length > UI_CFG.logLines) log.removeChild(log.firstChild);
  }
  const fxApi = { tileEl: id => tileEls[id], board, get state() { return S; }, get fast() { return fast || spaceHeld; }, evById: id => evById(id) };

  // render first, then let FX react to each event
  function flush() {
    const evs = Engine.drainEvents(S);
    evs.forEach(ev => {
      if (ev.type === 'turnStart') onRoll.forEach((pid, id) => { if (pid === ev.pid) onRoll.delete(id); });
      if (ev.type === 'capture') { onRoll.delete(ev.to); if (ev.momentum) onRoll.set(ev.to, ev.pid); }
    });
    render();
    evs.forEach(ev => {
      if (nightRecap && ev.type === 'capture' && ev.prevOwner === HUMAN) nightRecap.fromYou[ev.pid] = (nightRecap.fromYou[ev.pid] || 0) + 1;
      const d = describe(ev); if (d) addLog(d);
      if (window.FX) FX.handle(ev, fxApi);
    });
    if (S.over || !me().alive) showGameOver();
  }

  // ---------- player actions ----------
  const REASONS = {
    'not enough cash': () => 'Not enough cash.',
    'no heat': () => 'No heat to cool down.',
    'already bribed tonight': () => 'The cops are already paid tonight — one bribe per night.',
    'already a racket': () => 'This block already runs a racket.',
    'nothing to squeeze': () => 'Nothing to squeeze here — the block has no income.',
  };
  const why = r => (REASONS[r] ? REASONS[r]() : r);
  function act(fn) { // snapshot -> engine call -> undo bookkeeping
    if (!myTurn()) return null;
    snapshot();
    const r = fn();
    if (!r.ok) { undoStack.pop(); flashHint(why(r.reason)); }
    flush();
    return r;
  }
  function doRecruit(n) { if (sel >= 0) act(() => Engine.recruit(S, HUMAN, sel, n)); }
  function doBribe() { act(() => Engine.bribe(S, HUMAN)); }
  function doRacket() { if (sel >= 0) act(() => Engine.racket(S, HUMAN, sel)); }
  function doMove(to) {
    const from = sel, t = S.tiles[from];
    snapshot();
    const r = Engine.move(S, HUMAN, from, to, sendCount(t));
    if (!r.ok) { undoStack.pop(); flashHint(why(r.reason)); return; }
    if (r.result.kind !== 'move' || S.over) undoStack = []; // dice were rolled: no take-backs
    if (Engine.fresh(S.tiles[from]) < 1 || S.tiles[from].owner !== HUMAN) select(-1);
    else sendN = null;
    flush();
  }
  function select(id) { sel = id; sendN = null; }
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
      if (!(fast || spaceHeld)) { void banner.offsetWidth; banner.classList.remove('hidden'); } // restart the slide-in
      render();
      if (!(fast || spaceHeld)) await wait(UI_CFG.aiTurnPause);
      let fails = 0;
      for (let i = 0; token === gameToken && !S.over && S.current === pid; i++) {
        let a;
        try { a = i >= UI_CFG.maxAiActions || fails >= 3 ? { type: 'end' } : getAI().planNext(S, pid); }
        catch (e) { console.error('AI.planNext', e); a = { type: 'end' }; }
        if (!a || a.type === 'end') { Engine.endTurn(S); flush(); break; }
        let r;
        try { r = getAI().apply(S, a); } catch (e) { console.error('AI.apply', e); r = { ok: false }; }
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
      if (th) flashHint(`⚠ ${th} of your block${th > 1 ? 's are' : ' is'} under threat — reinforce or strike first`);
    }
    nightRecap = null;
    aiBusy = false; fast = false;
    render();
  }

  // ---------- input ----------
  board.addEventListener('click', e => {
    const el = e.target.closest('.tile'); if (!el || !myTurn()) return;
    const id = +el.dataset.id, t = S.tiles[id];
    if (e.shiftKey && t.owner === HUMAN) { select(id); render(); return; }
    if (sel >= 0 && id !== sel && Engine.targetsFrom(S, HUMAN, sel).includes(id)) { doMove(id); return; }
    if (t.owner === HUMAN) { if (id !== sel) select(id); render(); return; }
    select(-1); render();
  });
  board.addEventListener('dblclick', e => {
    const el = e.target.closest('.tile'); if (!el || !myTurn()) return;
    const id = +el.dataset.id;
    if (S.tiles[id].owner === HUMAN && id === sel) doRecruit(1);
  });
  board.addEventListener('contextmenu', e => { e.preventDefault(); select(-1); render(); });
  board.addEventListener('mouseover', e => {
    const el = e.target.closest('.tile'); const id = el ? +el.dataset.id : -1;
    if (id !== hover) { hover = id; renderTip(); }
  });
  board.addEventListener('mouseleave', () => { hover = -1; renderTip(); });
  $('boardWrap').addEventListener('wheel', e => {
    if (sel < 0 || !myTurn()) return;
    e.preventDefault(); adjustSend(e.deltaY < 0 ? 1 : -1);
  }, { passive: false });
  $('sendPanel').addEventListener('click', e => {
    const a = e.target.closest('button'); if (!a) return;
    ({ less: () => adjustSend(-1), more: () => adjustSend(1), hire1: () => doRecruit(1), hire5: () => doRecruit(5), racket: doRacket })[a.dataset.a]();
  });
  $('bribeBtn').addEventListener('click', doBribe);
  ['heat', 'bribeBtn'].forEach(id => {
    $(id).addEventListener('mouseenter', () => { heatPeek = true; renderBoard(); });
    $(id).addEventListener('mouseleave', () => { heatPeek = false; renderBoard(); });
  });
  $('undoBtn').addEventListener('click', undo);
  $('endBtn').addEventListener('click', endNight);
  $('skipBtn').addEventListener('click', () => { fast = true; $('banner').classList.add('hidden'); render(); });
  $('helpBtn').addEventListener('click', () => showStart(true));

  document.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') $('ovGo') && $('ovGo').click(); return; }
    const overlayOpen = !$('overlay').classList.contains('hidden');
    if (overlayOpen) {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') { e.preventDefault(); const b = $('ovGo'); if (b) b.click(); }
      return;
    }
    const k = e.key.toLowerCase();
    if (e.key === ' ') {
      e.preventDefault();
      if (aiBusy) { spaceHeld = true; $('banner').classList.add('hidden'); return; }
      if (!e.repeat) endNight();
      return;
    }
    if (k === 'escape') { select(-1); render(); }
    else if (k === 'u' || (k === 'z' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); undo(); }
    else if (k === 'r') doRecruit(e.shiftKey ? 5 : 1);
    else if (k === 'k') doRacket();
    else if (k === 'b') doBribe();
    else if (k === '+' || k === '=' || k === 'arrowup' || e.code === 'Equal' || e.code === 'NumpadAdd') { e.preventDefault(); adjustSend(1); }
    else if (k === '-' || k === '_' || k === 'arrowdown' || e.code === 'Minus' || e.code === 'NumpadSubtract') { e.preventDefault(); adjustSend(-1); }
    else if (k === 'h' || k === '?') showStart(true);
    else if (k === 'n' && S && (S.over || !me().alive)) showStart(false);
  });
  document.addEventListener('keyup', e => { if (e.key === ' ') spaceHeld = false; });
  window.addEventListener('resize', () => render());

  // ---------- overlays ----------
  function overlay(html, onGo) {
    $('card').innerHTML = html;
    $('overlay').classList.remove('hidden');
    const go = $('ovGo'); if (go) { go.onclick = onGo; go.focus(); }
  }
  const hideOverlay = () => $('overlay').classList.add('hidden');
  function seenHowto() { try { return localStorage.getItem(UI_CFG.howtoKey) === '1'; } catch (e) { return false; } }
  function markHowto() { try { localStorage.setItem(UI_CFG.howtoKey, '1'); } catch (e) { /* file:// may block storage */ } }

  function renderLegend() {
    const c = S.cfg, T = c.tiles, cas = T.casino.incomeDice;
    $('legend').innerHTML = [
      `🏚 $${T.tenement.income}`, `🏪 $${T.shop.income}`, `🎷 $${T.club.income}`, `🎰 ${cas ? '2d6−2 (~$5)' : '$' + T.casino.income}`,
      `🎩 HQ +${T.hq.defenseBonus || 0} def`, '🚓 precinct', '🌳 park',
      `<i class="neonmark">$</i> racket ${c.rackets.incomeMult}×`, '🔥 on a roll (fresh)',
      '<i class="hatch"></i> cut off: pays $0', '<span style="color:var(--fail)">⚠ rival could take it</span>',
    ].map(s => `<span>${s}</span>`).join('');
  }

  function showStart(help) {
    const c = S ? S.cfg : CONFIG, h = c.heat;
    const howto = `<ul>
      <li><b>Paint the city.</b> Click your block, then a glowing neighbour. Both sides add a die to their goons — the tooltip shows your exact <b style="color:var(--win)">WIN %</b>; scroll to send more and watch it climb. Win big and your crew is <b>🔥 on a roll</b>: it can strike again.</li>
      <li><b>Hold the corner:</b> your last goon on a block never leaves it. <b>Blocks pay nightly</b> if connected to your 🎩 HQ${c.economy.overheadFrom ? ` (past ${c.economy.overheadFrom} blocks, payroll costs $${c.economy.overhead || 1} each)` : ''}. <kbd>R</kbd> hires goons ($${c.economy.recruitCost}). <kbd>K</kbd> runs a <b>racket</b> ($${c.rackets.cost}): ${c.rackets.incomeMult}× income, but whoever takes it loots $${c.rackets.loot}.</li>
      <li><b>Heat = raid chance</b> (${Math.round(h.raidChancePerHeat * 100)}% per point) rolled when you end the night. <kbd>B</kbd> pays off the cops once a night ($${h.bribeCost}${h.bribeAmount >= h.max ? ': heat back to 0' : ''}).</li>
      <li><b>Read the paper.</b> Tonight's and tomorrow's street news change the rules. Take a rival's HQ to wipe them out, or own ${Math.round(c.victory.dominance * 100)}% of the city.</li>
    </ul>`;
    if (help && S && !S.over) {
      overlay(`<h2>How to play</h2>${howto}<div class="row"><button class="btn big" id="ovGo">Back to the streets</button></div>`, () => { markHowto(); hideOverlay(); });
      return;
    }
    const first = !seenHowto();
    overlay(`<h1>TURF</h1><div class="tag">Night falls on the city. Three rival bosses want it. So do you.</div>
      ${first ? howto : `<div class="muted" style="margin-bottom:14px">Press <kbd>H</kbd> any time for the rules.</div>`}
      <div class="row diff"><span class="muted">Rivals:</span>${DIFFS.map(d => `<button class="btn${d === difficulty ? ' on' : ''}" data-diff="${d}">${d[0].toUpperCase() + d.slice(1)}</button>`).join('')}</div>
      <div class="row"><button class="btn big" id="ovGo">New game ▸</button>
      <input id="seedIn" placeholder="seed (optional)" inputmode="numeric"></div>`, () => {
      markHowto();
      const v = $('seedIn').value.trim();
      newGame(v === '' ? null : (parseInt(v, 10) || hashStr(v)));
    });
    document.querySelectorAll('[data-diff]').forEach(b => b.onclick = () => {
      difficulty = b.dataset.diff; setDiff(difficulty);
      document.querySelectorAll('[data-diff]').forEach(x => x.classList.toggle('on', x === b));
    });
  }
  const hashStr = s => [...s].reduce((h, ch) => (Math.imul(h, 31) + ch.charCodeAt(0)) | 0, 7) >>> 0;

  let goShown = false;
  function showGameOver() {
    if (goShown || !$('overlay').classList.contains('hidden')) return;
    goShown = true;
    const st = S.stats[HUMAN], p = me();
    const won = S.over && S.winner === HUMAN;
    const delay = S.winReason === 'last boss standing' || !p.alive ? 2200 : won ? 900 : 600; // let the elimination ripple play
    const title = won ? 'You run this town.' : !p.alive ? `${S.players[p.eliminatedBy].name} whacked you.` : `${S.players[S.winner].name} runs the city.`;
    const whyTxt = ({ 'nightfall': `Dawn after night ${S.cfg.victory.maxNights}: most turf wins.`, 'owns the city': `${Math.round(S.cfg.victory.dominance * 100)}% of the city painted.`, 'last boss standing': 'Last boss standing.' }[S.winReason] || S.winReason);
    const reason = !p.alive ? `Your HQ fell on night ${p.eliminatedNight}.` + (S.over && S.winner !== HUMAN ? ` ${S.players[S.winner].name} went on to win: ${whyTxt}` : '') : whyTxt;
    setTimeout(() => overlay(`<h2 style="color:${won ? 'var(--win)' : 'var(--fail)'}">${title}</h2><div class="tag">${reason}</div>
      <div class="stats"><span>Blocks at the end</span><span>${Engine.owned(S, HUMAN).length}</span><span>Peak turf</span><span>${st.peakTiles}</span>
      <span>Blocks taken</span><span>${st.taken}</span><span>Rival hits</span><span>${st.hits}</span>
      <span>Fights / upsets</span><span>${st.rolls || 0} / ${st.upsets || 0}</span><span>Goons hired</span><span>${st.recruited}</span>
      <span>Rackets / loot grabs</span><span>${st.rackets || 0} / ${st.loots || 0}</span>
      <span>Bribes / raids</span><span>${st.bribes} / ${st.raids}</span><span>Difficulty</span><span>${S.difficulty || 'normal'}</span><span>Seed</span><span>${S.seed}</span></div>
      <div class="row"><button class="btn big" id="ovGo">Play again ▸</button><button class="btn" id="ovSame">Same map</button><button class="btn" id="ovLook">Look at the board</button></div>`,
      () => newGame()), delay);
    setTimeout(() => {
      const same = $('ovSame'), look = $('ovLook');
      if (same) same.onclick = () => newGame(S.seed);
      if (look) look.onclick = hideOverlay;
    }, delay + 50);
  }

  // ---------- game lifecycle ----------
  function newGame(seed) {
    gameToken++; aiBusy = false; fast = false; goShown = false;
    S = Engine.newGame(CONFIG, seed == null ? undefined : seed);
    S.difficulty = difficulty; // read by js/ai.js
    sel = -1; sendN = null; hover = -1; logItems = []; undoStack = []; nightRecap = null; onRoll.clear();
    $('log').innerHTML = ''; $('banner').classList.add('hidden');
    hideOverlay();
    buildBoard(); renderLegend();
    addLog({ cls: 'night', html: `— Night 1 · ${S.difficulty} · seed ${S.seed} —` });
    addLog({ cls: 'minor', html: `${who(HUMAN)} start in the 🎩 top-left. ${window.AI ? '' : '(fallback AI)'}` });
    flush();
    if (S.current !== HUMAN) runAI();
  }

  // debug hook for the console / tests
  window.TurfUI = { get state() { return S; }, newGame, render, UI_CFG, tileEl: id => tileEls[id] };

  // boot: show a board behind the start card
  S = Engine.newGame(CONFIG); S.difficulty = difficulty; buildBoard(); renderLegend(); Engine.drainEvents(S); render();
  showStart(false);
})();
