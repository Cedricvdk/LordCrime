// =====================================================================
//  TURF engine v4 — pure rules, no DOM. Works in the browser (window.Engine)
//  and in node (require). Every mutation pushes events to state.events,
//  which the UI / FX layer drains. Actions return {ok, reason?}.
//
//  The city is a graph of districts ("tiles") from js/citygen.js:
//  tile = {id, cells, x, y, type, name, owner, goons, tired, biz}
//
//  RIVAL INTENTS (WO-20261211-0907-1) — what the UI can read:
//    s.intents = { [pid]: intent }  one entry per living AI boss (the human, ai:null, has none).
//    intent = {
//      pid,        // the rival who announced it
//      tile,       // target tile id (s.tiles[tile]); always adjacent to the rival's turf when announced
//      kind,       // 'take' (neutral block) | 'hit' (rival block) | 'hitHQ' (a boss's HQ)
//      owner,      // owner of the target when announced (-1 neutral; 0 = the human seat in the game)
//      reason,     // why the rival wants it: 'hq'|'leader'|'hit'|'income'|'contract'|'threat'|'grab'
//      headline,   // key into CONFIG.intents.headlines (template with {boss} {block} {owner})
//      night,      // the night it is FOR (= s.night after dawn)
//      status,     // 'open' -> 'done' (the rival's strike took it) | 'failed' (strike repelled; ONE shot) | 'dropped' (never attacked)
//      attempts,   // 0 or 1: the announced strike is a single attack
//    }
//  Timing: intents are picked at dawn, right after tomorrow's event is drawn, and before anyone moves
//  (night 1's in newGame). The human (seat 0) moves first, so every intent shown during the human's
//  turn is one the rival will carry out later THAT SAME night: "the next thing they do".
//  Events: 'intent' {pid, tile, kind, owner, reason, headline} once per rival at dawn;
//          'capture' / 'repelled' carry intent:true when the attack was on the attacker's intent;
//          'intentResult' {pid, tile, status:'done'|'failed'|'dropped', defender, attempts} when it resolves
//          ('done' at the capture, 'failed' at the repel, 'dropped' at the end of the rival's turn). A 'failed' result with
//          defender === 0 is "the human held" (fx: CALLED IT stamp).
//
//  TIP-OFF (WO-20261211-1005-1, widened by WO-20261211-1101-1): once a night, pay CONFIG.intents.tipCost to turn a
//  rival's open intent that is a STRIKE on one of YOUR blocks, or a RACE (an open block that borders one of your
//  blocks), onto a new target (the AI picker re-picks; deterministic, it never draws from s.rand, so
//  tip -> undo -> tip gives the same target and no dice move). Target, in order:
//    mode 'redirect': a block of ANOTHER live boss that rival can reach (the original tip-off);
//    mode 'rumour':   else an OPEN block that rival can reach that does not border you (it "chases a rumour");
//    else illegal: 'nobody else in reach'.
//  Either way the tipped rival leaves you alone tonight (no attacks on your blocks, and it won't take the raced block).
//    Engine.tipOffOptions(s, pid) -> [{rival, tile, ok, cost, race, to?, mode?, reason?}]  one row per open strike or
//        race on pid; race:true = the intent is on an open block next to pid. ok:false rows carry the reason to grey
//        the button out: 'already tipped tonight' | 'need $6' | 'nobody else in reach' | 'not your turn'.
//        ok:true rows carry `to` (the block it would swing to) and mode:'redirect'|'rumour'.
//    Engine.tipOff(s, pid, rivalPid) -> {ok:true, tile, from, cost, mode, race} | {ok:false, reason}
//        Effects: cash -= cost, players[pid].tipNight = s.night, stats[pid].tipOffs++, and the intent is rewritten
//        in place: {tile, kind, owner, reason, headline, tipped:true, tippedBy:pid, from:<old tile>, mode, race}
//        with headline 'tipped' (redirect) or 'rumour' (reason 'rumour', kind 'take', owner -1).
//        Event 'intent' {pid:rival, tile, kind, owner, reason, headline, tipped:true, from, by:pid, cost, cash, mode, race}.
//    Undo: no dice are rolled. Snapshot/restore s.intents together with s.players and s.stats and it rolls back.
//  'intentResult' also carries tipped / tippedBy (tip paid off: status 'done' with tippedBy === 0), and
//  status 'dropped' with defender === 0 is "the rival backed off you" (SCARED OFF).
//  stats[pid].calledIt counts strikes named at pid that failed or were dropped; stats[pid].tipOffs counts tip-offs.
//  BLOCK NAMES (WO-20261211-1005-3): tile.name is the one display name ("the Velvet Room", "Pier 9"): unique per
//  city, seeded, article included. The type label (cfg.tiles[type].label) is for tooltips.
//
//  The picker lives in js/ai.js (AI.pickIntent), registered here with Engine.setIntentPicker; it uses
//  the game's seeded RNG (s.rand), so the same city + the same moves give the same intents for everyone.
// =====================================================================
(function (root) {
  const CityGen = (typeof module !== 'undefined' && module.exports) ? require('./citygen.js') : root.CityGen;

  // ---------- seeded RNG ----------
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ---------- intents (see the header) ----------
  let INTENT_PICKER = null;           // (s, pid) -> {tile, reason} | null ; set by js/ai.js
  let INTENT_POST = null;             // (s) -> void: may rewrite s.intents before they are announced (WO-20261211-1204-1)
  function setIntentPicker(fn, post) { INTENT_PICKER = fn; INTENT_POST = post || null; }
  function pickIntents(s) {
    s.intents = {};
    const C = s.cfg.intents;
    if (!C || !C.enabled || !INTENT_PICKER) return;
    for (const p of s.players) {
      if (!p.alive || !p.ai) continue;
      const pick = INTENT_PICKER(s, p.id);
      if (!pick || pick.tile == null || pick.tile < 0) continue;
      const t = s.tiles[pick.tile];
      const kind = t.owner < 0 ? 'take' : isHQ(s, t) ? 'hitHQ' : 'hit';
      const headline = pick.headline || pick.reason || kind;
      const it = { pid: p.id, tile: t.id, kind, owner: t.owner, reason: pick.reason || kind, headline,
        night: s.night, status: 'open', attempts: 0 };
      s.intents[p.id] = it;
    }
    if (INTENT_POST) INTENT_POST(s);
    for (const p of s.players) {
      const it = s.intents[p.id];
      if (it) emit(s, 'intent', { pid: p.id, tile: it.tile, kind: it.kind, owner: it.owner, reason: it.reason, headline: it.headline });
    }
  }
  function resolveIntent(s, pid, status) {
    const it = s.intents && s.intents[pid];
    if (!it || it.status !== 'open') return;
    it.status = status;
    const defender = s.tiles[it.tile].owner;
    if (defender >= 0 && defender === it.owner) s.stats[defender].calledIt++;   // the named boss held (failed or dropped)
    emit(s, 'intentResult', { pid, tile: it.tile, status, defender, attempts: it.attempts, tipped: !!it.tipped, tippedBy: it.tipped ? it.tippedBy : -1 });
  }

  // ---------- tip-off (WO-20261211-1005-1; see the header) ----------
  // Why pid can't tip rivalPid off right now (null = legal). Fills out.to with the block the rival would hit instead.
  function tipOffCheck(s, pid, rivalPid, out) {
    const C = s.cfg.intents || {}, p = s.players[pid], it = s.intents && s.intents[rivalPid];
    if (s.over || pid !== s.current || !p || !p.alive) return 'not your turn';
    if (!it || it.status !== 'open' || !s.players[rivalPid].alive) return 'no strike to turn';
    const t0 = s.tiles[it.tile], race = t0.owner < 0 && neighbors(s, t0.id).some(n => s.tiles[n].owner === pid);
    if (t0.owner !== pid && !race) return 'not aimed at you';
    if (p.tipNight === s.night) return 'already tipped tonight';
    const cost = C.tipCost == null ? 6 : C.tipCost;
    if (p.cash < cost) return 'need $' + cost;
    const others = s.players.filter(q => q.alive && q.id !== pid && q.id !== rivalPid).map(q => q.id);
    // 1st choice: a block of another live boss the rival can reach (a redirect); else an open block it can reach that
    // doesn't border pid (a rumour, WO-20261211-1101-1); else the tip is illegal.
    let pick = others.length && INTENT_PICKER ? INTENT_PICKER(s, rivalPid, { onlyOwners: others, tip: true }) : null, mode = 'redirect';
    if (!pick || pick.tile == null || pick.tile < 0) {
      pick = INTENT_PICKER ? INTENT_PICKER(s, rivalPid, { onlyOwners: [-1], awayFrom: pid, tip: true }) : null; mode = 'rumour';
    }
    if (!pick || pick.tile == null || pick.tile < 0) return 'nobody else in reach';
    if (out) { out.to = pick.tile; out.reason = mode === 'rumour' ? 'rumour' : pick.reason; out.cost = cost; out.mode = mode; out.race = race; }
    return null;
  }
  // Every open rival strike on pid's blocks or race next to them, legal or not, for the paper's buttons and the bots:
  //   [{rival, tile, ok, reason?, cost, race, to?, mode?}]   reason: 'already tipped tonight' | 'need $6' | 'nobody else in reach' | ...
  function tipOffOptions(s, pid) {
    const C = s.cfg.intents || {}, cost = C.tipCost == null ? 6 : C.tipCost, out = [];
    for (const k in (s.intents || {})) {
      const it = s.intents[k];
      const t = s.tiles[it.tile];
      if (it.status !== 'open' || it.pid === pid || !s.players[it.pid].alive) continue;
      const race = t.owner < 0 && neighbors(s, t.id).some(n => s.tiles[n].owner === pid);
      if (t.owner !== pid && !race) continue;
      const o = {}, why = tipOffCheck(s, pid, it.pid, o);
      out.push(why ? { rival: it.pid, tile: it.tile, ok: false, reason: why, cost, race }
        : { rival: it.pid, tile: it.tile, ok: true, cost, to: o.to, mode: o.mode, race });
    }
    return out.sort((a, b) => a.rival - b.rival);
  }
  function tipOff(s, pid, rivalPid) {
    const o = {}, why = tipOffCheck(s, pid, rivalPid, o);
    if (why) return { ok: false, reason: why };
    const p = s.players[pid], it = s.intents[rivalPid], t = s.tiles[o.to], from = it.tile;
    p.cash -= o.cost; p.tipNight = s.night; s.stats[pid].tipOffs++;
    const kind = t.owner < 0 ? 'take' : isHQ(s, t) ? 'hitHQ' : 'hit';
    const headline = o.mode === 'rumour' ? 'rumour' : 'tipped';
    Object.assign(it, { tile: t.id, kind, owner: t.owner, reason: o.reason || kind, headline, tipped: true, tippedBy: pid, from, mode: o.mode, race: o.race });
    emit(s, 'intent', { pid: rivalPid, tile: t.id, kind, owner: t.owner, reason: it.reason, headline, tipped: true, from, by: pid, cost: o.cost, cash: p.cash, mode: o.mode, race: o.race });
    return { ok: true, tile: t.id, from, cost: o.cost, mode: o.mode, race: o.race };
  }

  // ---------- game ----------
  function newGame(cfg, seed, opts) { // opts.difficulty: set BEFORE night 1's intents are picked (js/ai.js reads s.difficulty)
    KEEP1 = cfg.combat.keepOne ? 1 : 0;
    seed = seed == null ? (Math.random() * 1e9) | 0 : seed;
    const r = rng(seed);
    const city = CityGen.generate(cfg, r);
    const tiles = city.districts.map(d => ({
      id: d.id, cells: d.cells, x: d.x, y: d.y, type: d.type,
      owner: -1, goons: cfg.tiles[d.type].locals || 0, tired: 0, biz: null,
    }));
    const players = cfg.players.map((p, i) => ({
      id: i, name: p.name, color: p.color, ai: p.ai,
      cash: cfg.start.cash + ((cfg.start.seatCash || [])[i] || 0), alive: true, hq: city.hqs[i], points: 0,
      eliminatedBy: -1, eliminatedNight: 0, tipNight: 0,
    }));
    players.forEach(p => { const t = tiles[p.hq]; t.owner = p.id; t.goons = cfg.start.hqGoons; });
    // unused HQ slots (fewer than 4 players) become tenements
    city.hqs.slice(players.length).forEach(id => { tiles[id].type = 'tenement'; tiles[id].goons = cfg.tiles.tenement.locals; });
    // unique block names (WO-20261211-1005-3) from their own seeded stream: the main RNG (dice, intents) is untouched
    if (CityGen.nameDistricts) CityGen.nameDistricts(cfg, tiles, rng((seed ^ 0x6e616d65) >>> 0));

    const s = {
      cfg, seed, rand: r, tiles, players,
      map: { cols: city.cols, rows: city.rows, cell: Array.from(city.cell) },
      adj: city.adj,
      night: 1, current: 0, over: false, winner: -1, winReason: '',
      era: 0, event: 'quiet', nextEvent: 'quiet', contract: -1, nextContract: -1, intents: {},
      events: [], stats: players.map(() => ({ hits: 0, taken: 0, recruited: 0, peakTiles: 1,
        rolls: 0, upsets: 0, loots: 0, rackets: 0, builds: 0, hqTaken: 0, contracts: 0, tipOffs: 0, calledIt: 0 })),
    };
    if (opts && opts.difficulty) s.difficulty = opts.difficulty;
    drawNext(s);
    pickIntents(s);
    startTurn(s);
    return s;
  }

  // ---------- helpers ----------
  const neighbors = (s, id) => s.adj[id];
  const passable = (s, t) => s.cfg.tiles[t.type].passable;
  const owned = (s, pid) => s.tiles.filter(t => t.owner === pid);
  // "Hold the corner": with combat.keepOne the last goon on a block never leaves it.
  // (module-level so fresh(t) keeps its one-argument signature for ui/ai)
  let KEEP1 = 0;
  const fresh = t => Math.max(0, Math.min(t.goons - t.tired, t.goons - KEEP1));
  const isHQ = (s, t) => t.owner >= 0 && s.players[t.owner].hq === t.id;
  const biz = (s, t) => (t.biz ? s.cfg.business[t.biz] : null);

  function defBonus(s, t) {
    if (t.owner < 0) return 0;
    return (isHQ(s, t) ? s.cfg.combat.hqBonus : 0) + ((biz(s, t) || {}).defense || 0);
  }
  function recruitCostAt(s, t) { return s.cfg.tiles[t.type].recruitCost || s.cfg.economy.recruitCost; }

  function connectedSet(s, pid) {
    const p = s.players[pid];
    const set = new Set();
    if (!p.alive || p.hq < 0) return set;
    const q = [p.hq]; set.add(p.hq);
    while (q.length) {
      const id = q.pop();
      for (const n of neighbors(s, id)) {
        if (!set.has(n) && s.tiles[n].owner === pid) { set.add(n); q.push(n); }
      }
    }
    return set;
  }
  function distances(s, from) {
    const dist = new Array(s.tiles.length).fill(Infinity); dist[from] = 0; const q = [from];
    while (q.length) { const a = q.shift(); for (const b of s.adj[a]) if (dist[b] === Infinity && passable(s, s.tiles[b])) { dist[b] = dist[a] + 1; q.push(b); } }
    return dist;
  }

  // One block's income. roll=true -> actually roll dice tiles (casinos); otherwise the average.
  function tileIncome(s, t, roll) {
    const tt = s.cfg.tiles[t.type], b = biz(s, t);
    let v = tt.income;
    if (roll && tt.incomeDice) {
      const [n, sides, plus] = tt.incomeDice;
      v = plus; for (let i = 0; i < n; i++) v += 1 + Math.floor(s.rand() * sides);
      v = Math.max(0, v);
    }
    if (b && b.incomeMult) v *= b.incomeMult;
    if (b && b.income) v += b.income;
    return v;
  }
  function incomeOf(s, pid, roll) {
    const cfg = s.cfg, ev = curEvent(s);
    const pay = cfg.economy.connectedOnly ? [...connectedSet(s, pid)].map(id => s.tiles[id]) : owned(s, pid);
    let gross = pay.reduce((sum, t) => sum + tileIncome(s, t, roll), 0);
    if (ev.incomeMult) gross = Math.floor(gross * ev.incomeMult);
    // Payroll: every block past overheadFrom costs overhead $ a night (anti-snowball)
    const n = owned(s, pid).length, e = cfg.economy; // all blocks count: paying-only payroll was tried (round 5) and let seat 1 snowball again (41%)
    const payroll = e.overheadFrom ? Math.max(0, n - e.overheadFrom) * (e.overhead || 1) : 0;
    const net = Math.max(0, gross - payroll);
    return { gross, payroll, net, paying: pay.length };
  }

  const eventById = (s, id) => s.cfg.events.find(e => e.id === id) || {};
  const curEvent = s => eventById(s, s.event);
  const eraOf = (s, night) => Math.min(s.cfg.eras.count - 1, Math.floor((night - 1) / s.cfg.eras.nights));
  const maxNights = s => s.cfg.eras.nights * s.cfg.eras.count;

  // Draw tomorrow's event (era-weighted) and, for contracts, the marked block.
  function drawNext(s) {
    const era = eraOf(s, s.night + 1);
    const list = s.cfg.events.map(e => ({ e, w: Array.isArray(e.weight) ? e.weight[era] : e.weight })).filter(x => x.w > 0);
    let x = s.rand() * list.reduce((a, b) => a + b.w, 0);
    let pick = list[list.length - 1].e;
    for (const it of list) { if ((x -= it.w) < 0) { pick = it.e; break; } }
    s.nextEvent = pick.id;
    s.nextContract = pick.contract ? pickContract(s) : -1;
  }
  // A contract marks a valuable non-HQ block that sits between bosses (contested).
  function pickContract(s) {
    const alive = s.players.filter(p => p.alive && p.hq >= 0);
    const dists = alive.map(p => distances(s, p.hq));
    const cand = s.tiles.filter(t => passable(s, t) && !isHQ(s, t)).map(t => {
      const d = dists.map(dd => dd[t.id]).sort((a, b) => a - b);
      return { t, score: (d[1] - d[0]) + 0.3 * d[0] + s.rand() * 1.5 }; // close to two bosses, not deep inside one
    }).sort((a, b) => a.score - b.score);
    return cand.length ? cand[0].t.id : -1;
  }

  function emit(s, type, data) { s.events.push(Object.assign({ type, night: s.night }, data)); }

  // ---------- turn flow ----------
  function startTurn(s) {
    const pid = s.current, p = s.players[pid];
    s.tiles.forEach(t => { if (t.owner === pid) t.tired = 0; });
    const inc = incomeOf(s, pid, true);
    p.cash += inc.net;
    emit(s, 'turnStart', { pid, income: inc.net, payroll: inc.payroll, cash: p.cash });
  }

  function endTurn(s) {
    if (s.over) return { ok: false, reason: 'game over' };
    const pid = s.current;
    const it = s.intents[pid];
    if (it && it.status === 'open') resolveIntent(s, pid, 'dropped');
    emit(s, 'turnEnd', { pid });

    // next alive player in tonight's order; past the last one, dawn breaks and a new night starts
    const seq = s.players.map((_, i) => i);
    let next = seq.slice(pid + 1).find(q => s.players[q].alive);
    if (next === undefined) {
      s.night++;
      dawn(s);
      if (s.over) return { ok: true };
      next = seq.find(q => s.players[q].alive);
    }
    s.current = next;
    startTurn(s);
    return { ok: true };
  }

  // Between nights: contract payout, era scoring, then tomorrow's news.
  function dawn(s) {
    const ev = curEvent(s), done = s.night - 1; // the night that just ended
    if (ev.contract && s.contract >= 0) {
      const t = s.tiles[s.contract];
      if (t.owner >= 0) {
        const p = s.players[t.owner];
        p.cash += ev.contract.cash; p.points += ev.contract.points; s.stats[p.id].contracts++;
        emit(s, 'contract', { pid: p.id, tile: t.id, cash: ev.contract.cash, points: ev.contract.points });
      } else emit(s, 'contract', { pid: -1, tile: t.id, cash: 0, points: 0 });
    }
    if (done % s.cfg.eras.nights === 0) scoreEra(s, Math.floor(done / s.cfg.eras.nights) - 1);
    if (done >= maxNights(s)) { finish(s, leader(s), 'points'); return; }
    s.era = eraOf(s, s.night);
    s.event = s.nextEvent; s.contract = s.nextContract;
    drawNext(s);
    pickIntents(s);
    emit(s, 'nightStart', { night: s.night, era: s.era, event: s.event, nextEvent: s.nextEvent, contract: s.contract, intents: s.intents });
  }

  // Rank bosses on turf and on income; ties share the better rank.
  function rankScore(s, values, table) {
    const out = values.map(() => 0);
    values.forEach((v, i) => {
      if (v == null) return;
      const better = values.filter(w => w != null && w > v).length;
      out[i] = table[better] || 0;
    });
    return out;
  }
  function eraStandings(s) {
    const E = s.cfg.eras;
    const turf = s.players.map(p => (p.alive ? owned(s, p.id).length : null));
    const inc = s.players.map(p => (p.alive ? incomeOf(s, p.id).net : null));
    const tp = rankScore(s, turf, E.turf), ip = rankScore(s, inc, E.income);
    return s.players.map((p, i) => ({ pid: i, turf: turf[i], income: inc[i], turfPts: tp[i], incomePts: ip[i], total: tp[i] + ip[i] }));
  }
  function scoreEra(s, era) {
    const st = eraStandings(s);
    st.forEach(r => { s.players[r.pid].points += r.total; });
    emit(s, 'era', { era, name: s.cfg.eras.names[era], standings: st, points: s.players.map(p => p.points) });
  }
  function leader(s) {
    let best = -1, key = null;
    s.players.forEach(p => {
      if (!p.alive) return;
      const k = [p.points, owned(s, p.id).length, incomeOf(s, p.id).net];
      if (!key || k[0] > key[0] || (k[0] === key[0] && (k[1] > key[1] || (k[1] === key[1] && k[2] > key[2])))) { best = p.id; key = k; }
    });
    return best;
  }

  // ---------- actions ----------
  const notMine = (s, pid, t) => (s.over || pid !== s.current) ? 'not your turn' : (!t || t.owner !== pid) ? 'not your turf' : null;

  function recruit(s, pid, tileId, n = 1) {
    const t = s.tiles[tileId], p = s.players[pid];
    const why = notMine(s, pid, t); if (why) return { ok: false, reason: why };
    const cost = recruitCostAt(s, t);
    n = Math.min(n, Math.floor(p.cash / cost));
    if (n < 1) return { ok: false, reason: 'not enough cash' };
    p.cash -= n * cost; t.goons += n;
    s.stats[pid].recruited += n;
    emit(s, 'recruit', { pid, tile: tileId, n, cost: n * cost, cash: p.cash });
    return { ok: true, n };
  }

  // Put a business on a block you own: racket | safehouse | front (one per block).
  function canBuild(s, pid, tileId, kind) {
    const t = s.tiles[tileId], p = s.players[pid], b = s.cfg.business[kind];
    const why = notMine(s, pid, t); if (why) return { ok: false, reason: why };
    if (!b) return { ok: false, reason: 'unknown business' };
    if (t.biz) return { ok: false, reason: 'already a ' + s.cfg.business[t.biz].label.toLowerCase() };
    if (kind === 'racket' && !s.cfg.tiles[t.type].income) return { ok: false, reason: 'nothing to squeeze' };
    if (p.cash < b.cost) return { ok: false, reason: 'not enough cash' };
    return { ok: true, cost: b.cost };
  }
  function build(s, pid, tileId, kind) {
    const c = canBuild(s, pid, tileId, kind); if (!c.ok) return c;
    const t = s.tiles[tileId], p = s.players[pid];
    p.cash -= c.cost; t.biz = kind; s.stats[pid].builds++;
    if (kind === 'racket') s.stats[pid].rackets++;
    emit(s, 'build', { pid, tile: tileId, kind, cash: p.cash });
    if (kind === 'racket') emit(s, 'racket', { pid, tile: tileId, cash: p.cash }); // (old fx hook)
    return { ok: true };
  }
  const racket = (s, pid, tileId) => build(s, pid, tileId, 'racket');

  // Exact odds of one fight: both sides roll one die (attacker gets +atkBonus).
  function fightOdds(s, n, goons, bonus, atkBonus) {
    const D = s.cfg.combat.die, mm = s.cfg.combat.momentumMargin;
    let win = 0, surv = 0, mom = 0, keep = 0, sMin = Infinity, sMax = 0;
    for (let a = 1; a <= D; a++) for (let d = 1; d <= D; d++) {
      const m = (n + a + atkBonus) - (goons + bonus + d);
      if (m > 0) { const v = Math.min(n, m); win++; surv += v; sMin = Math.min(sMin, v); sMax = Math.max(sMax, v); if (m >= mm) mom++; }
      else keep += Math.min(goons, -m);
    }
    const tot = D * D, lose = tot - win;
    return { winP: win / tot, expSurv: win ? surv / win : 0, survMin: win ? sMin : 0, survMax: sMax, momentumP: mom / tot, expKeep: lose ? keep / lose : goons };
  }

  // Pure outcome prediction — the UI shows this before you commit.
  function previewMove(s, pid, fromId, toId, n) {
    const a = s.tiles[fromId], d = s.tiles[toId];
    if (s.over || pid !== s.current) return { ok: false, reason: 'not your turn' };
    if (!a || !d || a.owner !== pid) return { ok: false, reason: 'not your turf' };
    if (!neighbors(s, fromId).includes(toId)) return { ok: false, reason: 'not adjacent' };
    if (!passable(s, d)) return { ok: false, reason: 'blocked' };
    if (n == null) n = fresh(a);
    if (n < 1 || n > fresh(a)) return { ok: false, reason: 'no fresh goons' };
    if (d.owner === pid) return { ok: true, kind: 'move', n, win: true, winP: 1, survivors: n };
    const bonus = defBonus(s, d);
    const power = d.goons + bonus;
    const hq = isHQ(s, d);
    const ev = curEvent(s);
    const kind = d.owner === -1 ? 'take' : hq ? 'hitHQ' : 'hit';
    const atkBonus = ev.attackBonus || 0;
    const o = fightOdds(s, n, d.goons, bonus, atkBonus);
    return {
      ok: true, kind, n, power, bonus, atkBonus,
      winP: o.winP, win: o.winP >= 0.5,
      survivors: Math.round(o.expSurv), survMin: o.survMin, survMax: o.survMax, momentumP: o.momentumP,
      defenderLeft: Math.round(o.expKeep),
      loot: d.biz === 'racket' && d.owner >= 0 ? s.cfg.business.racket.loot : 0,
      contract: toId === s.contract,
    };
  }

  function move(s, pid, fromId, toId, n) {
    const pv = previewMove(s, pid, fromId, toId, n);
    if (!pv.ok) return pv;
    const a = s.tiles[fromId], d = s.tiles[toId];
    n = pv.n;
    a.goons -= n;
    if (pv.kind === 'move') {
      d.goons += n; d.tired += n;
      emit(s, 'move', { pid, from: fromId, to: toId, n });
      return { ok: true, result: pv };
    }
    const prevOwner = d.owner;
    const die = s.cfg.combat.die;
    const ra = 1 + Math.floor(s.rand() * die), rd = 1 + Math.floor(s.rand() * die);
    const A = n + ra + pv.atkBonus, Dv = pv.power + rd, margin = A - Dv;
    const roll = { a: ra, d: rd, A, D: Dv, winP: pv.winP };
    s.stats[pid].rolls++;
    const it = s.intents[pid], intent = !!(it && it.status === 'open' && it.tile === toId);
    if (intent) it.attempts++;
    if (margin > 0) {
      const survivors = Math.min(n, margin);
      const momentum = margin >= s.cfg.combat.momentumMargin;
      let loot = 0;
      if (pv.loot) { loot = pv.loot; s.players[pid].cash += loot; s.stats[pid].loots++; }
      if (prevOwner >= 0) d.biz = null; // businesses are wrecked when a rival takes the block
      d.owner = pid; d.goons = survivors; d.tired = momentum ? 0 : survivors;
      s.stats[pid].taken++;
      if (prevOwner >= 0) s.stats[pid].hits++;
      if (pv.winP < 0.5) s.stats[pid].upsets++;
      emit(s, 'capture', { pid, from: fromId, to: toId, n, prevOwner, survivors, kind: pv.kind, roll, momentum, loot, intent });
      if (intent) { it.status = 'done'; emit(s, 'intentResult', { pid, tile: toId, status: 'done', defender: prevOwner, attempts: it.attempts, tipped: !!it.tipped, tippedBy: it.tipped ? it.tippedBy : -1 }); }
      if (pv.kind === 'hitHQ') hqFalls(s, prevOwner, pid, toId);
      else if (prevOwner >= 0 && !owned(s, prevOwner).length) eliminate(s, prevOwner, pid);
    } else {
      d.goons = Math.min(d.goons, -margin);
      if (pv.winP >= 0.5 && prevOwner >= 0) s.stats[prevOwner].upsets++;
      emit(s, 'repelled', { pid, from: fromId, to: toId, n, defender: prevOwner, defenderLeft: d.goons, roll, intent });
      if (intent) resolveIntent(s, pid, 'failed');   // the announced strike is one shot
    }
    const n2 = owned(s, pid).length;
    if (n2 > s.stats[pid].peakTiles) s.stats[pid].peakTiles = n2;
    checkWin(s);
    return { ok: true, result: pv };
  }

  // A boss's HQ falls: the attacker loots, the HQ's surroundings flip, the boss flees.
  function hqFalls(s, victim, killer, hqId) {
    const F = s.cfg.hqFall, v = s.players[victim], k = s.players[killer];
    const cash = Math.floor(v.cash * F.cashShare);
    v.cash -= cash; k.cash += cash; k.points += F.points; s.stats[killer].hqTaken++;
    // flip the victim's blocks near the old HQ
    const dist = distances(s, hqId), flipped = [];
    s.tiles.forEach(t => {
      if (t.owner !== victim || dist[t.id] > F.flipRadius) return;
      t.owner = killer; t.goons = Math.max(KEEP1, Math.floor(t.goons * F.goonsKept)); t.tired = t.goons; t.biz = null;
      flipped.push(t.id);
    });
    s.tiles[hqId].type = 'club'; // the old mansion becomes a nightclub
    const left = owned(s, victim);
    if (!left.length) { emit(s, 'hqFall', { pid: victim, by: killer, flipped, cash, points: F.points, newHq: -1 }); eliminate(s, victim, killer); return; }
    // flee to the strongest remaining block
    const refuge = left.sort((a, b) => b.goons - a.goons || tileIncome(s, b) - tileIncome(s, a))[0];
    v.hq = refuge.id;
    emit(s, 'hqFall', { pid: victim, by: killer, flipped, cash, points: F.points, newHq: refuge.id });
  }

  function eliminate(s, victim, killer) {
    const v = s.players[victim];
    v.alive = false; v.eliminatedBy = killer; v.eliminatedNight = s.night; v.hq = -1;
    if (s.intents[victim]) delete s.intents[victim];
    s.tiles.forEach(t => { if (t.owner === victim) { t.owner = -1; t.goons = Math.max(1, t.goons); t.biz = null; } });
    emit(s, 'eliminated', { pid: victim, by: killer, flipped: [], cash: 0 });
  }

  function walkableCount(s) { return s.tiles.filter(t => passable(s, t)).length; }
  function mostTurf(s) {
    let best = -1, bestN = -1;
    s.players.forEach(p => { if (p.alive) { const n = owned(s, p.id).length; if (n > bestN) { best = p.id; bestN = n; } } });
    return best;
  }
  function checkWin(s) {
    if (s.over) return;
    const alive = s.players.filter(p => p.alive);
    if (alive.length === 1) return finish(s, alive[0].id, 'last boss standing');
    const need = Math.ceil(walkableCount(s) * s.cfg.victory.dominance);
    for (const p of alive) if (owned(s, p.id).length >= need) return finish(s, p.id, 'owns the city');
  }
  function finish(s, pid, reason) {
    s.over = true; s.winner = pid; s.winReason = reason;
    emit(s, 'gameOver', { winner: pid, reason, points: s.players.map(p => p.points) });
  }

  // Legal move targets from a tile (for UI highlighting and AI).
  function targetsFrom(s, pid, fromId) {
    const a = s.tiles[fromId];
    if (!a || a.owner !== pid || fresh(a) < 1) return [];
    return neighbors(s, fromId).filter(id => passable(s, s.tiles[id]));
  }

  const Engine = {
    newGame, endTurn, recruit, build, canBuild, racket, move, previewMove, fightOdds, tileIncome,
    curEvent, eventById, defBonus, recruitCostAt, isHQ,
    neighbors, owned, fresh, incomeOf, connectedSet, targetsFrom, distances,
    walkableCount, mostTurf, leader, eraStandings, eraOf, maxNights, passable, rng, setIntentPicker,
    tipOff, tipOffOptions,
    drainEvents: s => s.events.splice(0, s.events.length),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
