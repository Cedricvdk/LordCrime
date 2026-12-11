// =====================================================================
//  TURF AI v4 — heuristic bot bosses for the district-graph city.
//  Every call scores the obvious options on the current board and returns ONE action:
//    AI.planNext(state, pid) -> {type:'recruit'|'move'|'build'|'end', ...}
//    AI.apply(state, action) -> engine result
//  Attacks are chosen on expected value with Engine.fightOdds. Personalities differ in
//  STRATEGY: what a block is worth to them, what they build, and how they guard.
// =====================================================================
(function (root) {
  const Engine = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.Engine;

  // Strategy table ($-ish units; 1 point is worth `point` dollars).
  //  minP/comfort: lowest odds it attacks at / odds it tops up to    turf: value per block (turf rank)
  //  income: weight of block income (income rank)   hq: appetite for rival HQs   hit: bonus for hurting rivals
  //  contract: appetite for contracts/docks   build: appetite per business kind
  //  garrison: how hard it guards   risk: fear of being hit back   leader: multiplier vs the points leader
  const PERSONALITIES = {
    aggressive: { minP: 0.58, comfort: 0.80, turf: 5.5, income: 0.8, hq: 1.2, hit: 3, contract: 0.8,
      build: { racket: 0.5, safehouse: 0.4, front: 0.7 }, garrison: 0.8, risk: 0.3, leader: 1.5 },
    // WO-20261211-0907-1 retune (with intents on): greedy hit 2 -> 1.5; cautious turf 5 -> 5.5, income 1.1 -> 1.3,
    // garrison 1.2 -> 1.0. Rotated 300: greedy 32.3 / aggressive 20.3 / cautious 15.0 -> about 29 / 22 / 20.
    greedy:     { minP: 0.54, comfort: 0.80, turf: 5, income: 1.6, hq: 0.8, hit: 1.5, contract: 1.0,
      build: { racket: 1.6, safehouse: 1.0, front: 1.3 }, garrison: 1.0, risk: 0.5, leader: 1.3 },
    cautious:   { minP: 0.54, comfort: 0.82, turf: 5.5, income: 1.3, hq: 0.9, hit: 2, contract: 1.6,
      build: { racket: 0.8, safehouse: 1.4, front: 1.2 }, garrison: 1.0, risk: 0.5, leader: 1.4 },
    turtle:     { minP: 0.95, comfort: 0.99, turf: 2, income: 1.0, hq: 0.2, hit: 0, contract: 0.5,     // sim-only baseline
      build: { racket: 1.0, safehouse: 2.0, front: 1.0 }, garrison: 3, risk: 2, leader: 1 },
  };
  // Difficulty (state.difficulty, or players[i].difficulty per seat; default 'normal').
  const DIFFICULTY = {
    easy:   { skip: 0.35, noise: 0.6, leader: false, garrison: 0.7, minP: 0.05, builds: false, cashBonus: 0 },
    normal: { skip: 0,    noise: 0,   leader: true,  garrison: 1,   minP: 0,    builds: true,  cashBonus: 0 },
    hard:   { skip: 0,    noise: 0,   leader: true,  garrison: 1,   minP: 0,    builds: true,  cashBonus: 5 }, // round 6: 3 -> 4; WO-0809-1: 4 -> 5 (start cash 16 -> 24 diluted the stipend; --test hard was 23%)
  };
  const POINT = 10;                // $ value of one point
  const MAX_ACTIONS = 60;          // hard cap per turn -> always ends
  const counters = new WeakMap();  // state -> {key, n}

  function settings(s, pid) {
    const pl = s.players[pid], ev = Engine.curEvent(s);
    const D = DIFFICULTY[pl.difficulty || s.difficulty] || DIFFICULTY.normal;
    const B = PERSONALITIES[pl.ai] || PERSONALITIES.greedy;
    const P = Object.assign({}, B, { build: Object.assign({}, B.build) });
    P.garrison *= D.garrison; P.minP += D.minP;
    if (!D.leader) P.leader = 1;
    if (ev.attackBonus) { P.minP -= 0.05; P.hit += 1; }               // gang war: strike
    // era clock: the last quarter of an era is a turf push (2 of 8 nights, 1 of 4)
    const left = s.cfg.eras.nights - ((s.night - 1) % s.cfg.eras.nights);
    if (left <= Math.max(1, Math.round(s.cfg.eras.nights / 4))) { P.turf *= 1.6; P.minP -= 0.03; }
    P.eraLeft = left;
    P.D = D;
    return P;
  }
  function hash01(...xs) {         // deterministic noise that never touches the game RNG
    let h = 2166136261;
    for (const x of xs) { h ^= (x | 0) + 0x9e3779b9; h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; }
    return ((h >>> 0) % 100000) / 100000;
  }

  // ---------- board reading ----------
  const incomeOfTile = (s, t) => Engine.tileIncome(s, t, false);
  const nightsLeft = s => Engine.maxNights(s) - s.night + 1;
  const rivalNear = (s, pid, id) => Engine.neighbors(s, id).some(n => { const o = s.tiles[n].owner; return o >= 0 && o !== pid; });

  // Biggest crew one rival could throw at a block next night (adjacent goons [+ recruits]).
  function threatOf(s, tileId, pid, withCash) {
    const by = {};
    for (const n of Engine.neighbors(s, tileId)) {
      const t = s.tiles[n];
      if (t.owner < 0 || t.owner === pid) continue;
      by[t.owner] = (by[t.owner] || 0) + t.goons;
    }
    let best = 0;
    for (const e in by) best = Math.max(best, by[e] + (withCash ? Math.floor(s.players[e].cash / s.cfg.economy.recruitCost) : 0));
    return best;
  }
  // HQ threat looks two steps out (a crew on a roll can chain in).
  function hqThreat(s, pid, ctx) {
    const by = {}, d = ctx.hqDist;
    for (const t of s.tiles) {
      if (t.owner < 0 || t.owner === pid || d[t.id] > 2) continue;
      by[t.owner] = (by[t.owner] || 0) + (d[t.id] === 1 ? t.goons : Math.max(0, t.goons - 2) * 0.6);
    }
    let best = 0;
    for (const e in by) best = Math.max(best, Math.round(by[e] + s.players[e].cash / s.cfg.economy.recruitCost));
    return best;
  }

  // Goons a block keeps home: HQ always; rackets / casinos / contract blocks under threat.
  function hold(s, pid, t, P, ctx) {
    const isHQ = s.players[pid].hq === t.id;
    const precious = isHQ || t.biz === 'racket' || t.type === 'casino' || t.id === s.contract;
    if (!precious) return 0;
    const threat = isHQ ? ctx.hqThreat : threatOf(s, t.id, pid, false);
    const base = isHQ ? Math.max(2, Math.round(ctx.myGoons * 0.3 * P.garrison)) : 0;   // HQ keeps a share of the army
    if (!threat) return base;
    return Math.max(base, 1, Math.ceil((threat - Engine.defBonus(s, t) + (isHQ ? 1 : 0)) * P.garrison));
  }
  const avail = (s, pid, t, P, ctx) => Math.max(0, Math.min(Engine.fresh(t), t.goons - hold(s, pid, t, P, ctx)));

  // Income a boss loses (cut off from its HQ) if it loses this block.
  function cutLoss(s, owner, tileId) {
    const before = Engine.connectedSet(s, owner);
    if (!before.has(tileId)) return 0;
    const hq = s.players[owner].hq;
    if (hq === tileId) return 0;
    const after = new Set([hq]), q = [hq];
    while (q.length) for (const n of Engine.neighbors(s, q.pop())) {
      if (n !== tileId && !after.has(n) && s.tiles[n].owner === owner) { after.add(n); q.push(n); }
    }
    let lost = 0;
    for (const id of before) if (id !== tileId && !after.has(id)) lost += incomeOfTile(s, s.tiles[id]);
    return lost;
  }

  // Strategic value of owning block X.
  function tileValue(s, pid, X, P, ctx) {
    const t = s.tiles[X], tt = s.cfg.tiles[t.type];
    const horizon = Math.max(2, Math.min(6, nightsLeft(s)));
    let v = P.turf + incomeOfTile(s, t) * horizon * P.income;
    if (tt.recruitCost) v += 4 * P.contract;                                      // docks: cheap goons
    const pay = (s.cfg.events.find(e => e.contract) || {}).contract;
    if (pay && X === s.contract) v += (pay.cash + pay.points * POINT) * P.contract;          // paid at dawn
    if (pay && X === s.nextContract) v += (pay.cash + pay.points * POINT) * 0.4 * P.contract;
    if (t.owner >= 0) {
      const rival = s.players[t.owner];
      if (rival.hq === X) {
        const flips = Engine.neighbors(s, X).filter(n => s.tiles[n].owner === t.owner).length;
        v += P.hq * (s.cfg.hqFall.points * POINT + rival.cash * s.cfg.hqFall.cashShare + flips * P.turf * 1.5);
      } else v += P.hit + cutLoss(s, t.owner, X) * 2;
      if (t.biz === 'racket') v += s.cfg.business.racket.loot;
      if (t.biz) v += 4;                                                          // wreck their investment
      if (ctx.lead === t.owner) v *= P.leader;
    }
    if (P.D.noise) v *= 1 - P.D.noise * hash01(s.seed, s.night, pid, X);
    return v;
  }

  // ---------- intents (WO-20261211-0907-1) ----------
  // At dawn each rival names one block next to its turf (js/engine.js calls this through setIntentPicker).
  // The personality is the tell: aggressive -> rival blocks, HQs and the leader; greedy -> the money;
  // cautious -> the marked contract, else whoever crowds its HQ. Uses the game's seeded RNG (s.rand).
  function bestOdds(s, pid, X, cash) {            // rough best odds tonight from one source (+ recruits)
    const d = s.tiles[X], bonus = Engine.defBonus(s, d), atk = Engine.curEvent(s).attackBonus || 0;
    let best = 0;
    for (const id of Engine.neighbors(s, X)) {
      const t = s.tiles[id];
      if (t.owner !== pid) continue;
      const n = Math.max(0, t.goons - 1) + Math.floor(cash / Engine.recruitCostAt(s, t));
      if (n > 0) best = Math.max(best, Engine.fightOdds(s, n, d.goons, bonus, atk).winP);
    }
    return best;
  }
  // opts (WO-20261211-1005-1): {onlyOwners:[pids]} keep only blocks those bosses own; {exclude: pid} drop that
  // owner's blocks; {awayFrom: pid} (WO-20261211-1101-1, the tip-off's rumour) drop blocks that border that boss's
  // blocks (onlyOwners:[-1] keeps open blocks only); {tip:true} a tip-off re-pick: no Easy human filter, no race bonus, and hash noise instead of
  // s.rand (the tip-off must not move the game's RNG, so an undo + re-tip lands on the same block).
  const isHumanSeat = (s, o) => o >= 0 && !PERSONALITIES[s.players[o].ai];   // the player (sim: 'dumb' / null seats)
  function topRival(s, pid) {                       // Engine.leader's order (points, blocks, income) without pid
    let best = -1, key = null;
    for (const p of s.players) {
      if (!p.alive || p.id === pid) continue;
      const k = [p.points, Engine.owned(s, p.id).length, Engine.incomeOf(s, p.id).net];
      if (!key || k[0] > key[0] || (k[0] === key[0] && (k[1] > key[1] || (k[1] === key[1] && k[2] > key[2])))) { best = p.id; key = k; }
    }
    return best;
  }
  function pickIntent(s, pid, opts) {
    opts = opts || {};
    const C = s.cfg.intents || {}, pl = s.players[pid];
    if (!pl.alive || !PERSONALITIES[pl.ai]) return null;   // humans and sim-only policies announce nothing
    const P = settings(s, pid), mine = Engine.owned(s, pid);
    if (!mine.length) return null;
    const me = pl, ctx = { me, mine, conn: Engine.connectedSet(s, pid), hqDist: Engine.distances(s, me.hq) };
    const lead = Engine.leader(s);
    ctx.lead = lead >= 0 && lead !== pid ? lead : -1;
    const T = Object.assign({ rival: 2.2, hq: 2.5, leader: 1.6, top: false, pickP: C.pickP || 0, income: 1, near: 2, threat: 2.2, lineNear: 0, line: 1 },
      (C.tells || {})[pl.ai]);
    if (T.top) ctx.lead = topRival(s, pid);         // Rosa: "the leader" is the strongest OTHER boss, even when she leads
    let cands = [];
    for (const t of mine) for (const n of Engine.neighbors(s, t.id)) {
      const d = s.tiles[n];
      if (d.owner !== pid && Engine.passable(s, d) && !cands.includes(n)) cands.push(n);
    }
    if (opts.onlyOwners) cands = cands.filter(X => opts.onlyOwners.includes(s.tiles[X].owner));
    if (opts.exclude != null) cands = cands.filter(X => s.tiles[X].owner !== opts.exclude);
    if (opts.awayFrom != null) cands = cands.filter(X => s.tiles[X].owner !== opts.awayFrom
      && !Engine.neighbors(s, X).some(n => s.tiles[n].owner === opts.awayFrom));
    if (!cands.length) return null;
    cands.sort((a, b) => a - b);                    // stable order -> same RNG draws everywhere
    const rand = opts.tip ? (() => { let k = 0; return () => hash01(s.seed, s.night, pid, 7177, k++); })() : s.rand;
    // Easy: a rival that borders the human names one of the human's blocks often enough to learn from.
    const human = id => { const o = s.tiles[id].owner; return o >= 0 && !s.players[o].ai; };
    if (!opts.tip && (pl.difficulty || s.difficulty) === 'easy' && cands.some(human) && s.rand() < (C.humanShareEasy || 0)) cands = cands.filter(human);
    // early race (WO-20261211-1005-3): an open block that borders this rival AND the player
    const race = !opts.tip && s.night <= (C.raceNights || 0) && C.raceBonus > 1
      ? X => s.tiles[X].owner < 0 && Engine.neighbors(s, X).some(n => isHumanSeat(s, s.tiles[n].owner)) : () => false;
    const cash = me.cash + Engine.incomeOf(s, pid).net;   // roughly what it will have on its turn
    // a public promise it can't keep is no tell: prefer blocks it can hit at decent odds tonight
    const feasOf = {};
    for (const X of cands) feasOf[X] = bestOdds(s, pid, X, cash);
    const doable = cands.filter(X => feasOf[X] >= (s.tiles[X].owner >= 0 ? T.pickP : C.pickP || 0));
    if (doable.length) cands = doable;
    let best = null;
    for (const X of cands) {
      const d = s.tiles[X], hq = Engine.isHQ(s, d), inc = incomeOfTile(s, d);
      const value = Math.max(1, tileValue(s, pid, X, P, ctx));
      let score = value, reason = d.owner >= 0 ? 'hit' : 'grab';
      if (pl.ai === 'aggressive') {
        if (d.owner >= 0) score *= T.rival;
        if (hq) { score *= T.hq; reason = 'hq'; } else if (d.owner >= 0 && d.owner === ctx.lead) { score *= T.leader; reason = 'leader'; }
      } else if (pl.ai === 'greedy') {
        score = value * 0.3 + (inc + (d.biz === 'racket' ? 4 : 0)) * 8;
        if (inc >= 3 || d.biz === 'racket') { score *= T.income; reason = 'income'; }
      } else if (pl.ai === 'cautious') {
        if (X === s.contract) { score += 200; reason = 'contract'; }
        else if (d.owner >= 0 && ctx.hqDist[X] <= T.near) { score *= T.threat; reason = 'threat'; }
        else if (d.owner < 0 && ctx.hqDist[X] <= T.lineNear && rivalNear(s, pid, X)) { score *= T.line; reason = 'threat'; } // draws a line
      }
      if (race(X)) score *= C.raceBonus;
      const feas = feasOf[X];
      score *= (0.25 + feas) * (0.8 + 0.4 * rand());
      if (!best || score > best.score) best = { score, tile: X, reason };
    }
    return best && { tile: best.tile, reason: best.reason };
  }

  // First-game race (WO-20261211-1204-1, CONFIG.intents.firstGameRace): in a first Easy game (s.novice: the coach
  // still runs, set by js/ui.js; the sim never sets it) on nights 2-3, if no rival names a block of the player or an
  // open block next to the player, ONE rival switches its intent to the best open block it can reach next to the
  // player (else a player block it can take at pickP odds). Deterministic, no RNG draw, so the Daily City is unchanged.
  function firstGameRace(s) {
    const C = s.cfg.intents || {};
    if (!C.firstGameRace || !s.novice || s.difficulty !== 'easy' || s.night < 2 || s.night > 3) return;
    const H = s.players.findIndex(p => p.alive && !p.ai);
    if (H < 0) return;
    const nearH = X => Engine.neighbors(s, X).some(n => s.tiles[n].owner === H);
    const onH = X => s.tiles[X].owner === H || (s.tiles[X].owner < 0 && nearH(X));
    if (Object.values(s.intents).some(it => onH(it.tile))) return;
    let best = null;
    for (const pl of s.players) {
      const it = s.intents[pl.id];
      if (!it || !pl.alive || !PERSONALITIES[pl.ai]) continue;
      const P = settings(s, pl.id), mine = Engine.owned(s, pl.id);
      const ctx = { me: pl, mine, conn: Engine.connectedSet(s, pl.id), hqDist: Engine.distances(s, pl.hq), lead: -1 };
      const cash = pl.cash + Engine.incomeOf(s, pl.id).net;
      for (const t of mine) for (const X of Engine.neighbors(s, t.id)) {
        const d = s.tiles[X];
        if (d.owner === pl.id || !Engine.passable(s, d) || !onH(X)) continue;
        const feas = bestOdds(s, pl.id, X, cash);
        if (feas < (C.pickP || 0)) continue;
        const open = d.owner < 0 ? 1 : 0;
        const score = Math.max(1, tileValue(s, pl.id, X, P, ctx)) * (0.25 + feas);
        if (!best || open > best.open || (open === best.open && (score > best.score || (score === best.score && X < best.tile))))
          best = { pid: pl.id, tile: X, open, score };
      }
    }
    if (!best) return;
    const it = s.intents[best.pid], t = s.tiles[best.tile];
    it.tile = t.id; it.owner = t.owner; it.kind = t.owner < 0 ? 'take' : Engine.isHQ(s, t) ? 'hitHQ' : 'hit';
    it.reason = it.headline = t.owner < 0 ? 'grab' : 'hit'; it.firstGame = true;
  }

  // Tonight's intent first: recruit at the best block next to it, then attack (see CONFIG.intents).
  function pursueIntent(s, pid, P, ctx) {
    const C = s.cfg.intents || {}, it = s.intents && s.intents[pid];
    if (!C.enabled || !it || it.status !== 'open') return null;
    const d = s.tiles[it.tile];
    if (d.owner === pid || !Engine.passable(s, d)) return null;     // got it already / gone: drop it
    const bonus = Engine.defBonus(s, d), atk = Engine.curEvent(s).attackBonus || 0;
    let best = null;
    for (const id of Engine.neighbors(s, d.id)) {
      const src = s.tiles[id];
      if (src.owner !== pid) continue;                                  // no longer adjacent -> nothing here
      // committed: every fresh goon may go, except the HQ's guard
      const a = src.id === ctx.me.hq ? avail(s, pid, src, P, ctx) : Engine.fresh(src), rc = Engine.recruitCostAt(s, src);
      const buyable = Math.floor(Math.max(0, ctx.me.cash - ctx.reserve) / rc);
      let pick = null;
      for (let n = 1; n <= a + buyable; n++) {
        const w = Engine.fightOdds(s, n, d.goons, bonus, atk).winP;
        pick = { n, w, src: src.id, recruit: Math.max(0, n - a) };
        if (w >= C.comfortP) break;
      }
      if (pick && (!best || pick.w > best.w + 1e-9 || (Math.abs(pick.w - best.w) < 1e-9 && pick.recruit < best.recruit))) best = pick;
    }
    if (!best || best.w < C.commitP) return null;
    return best.recruit ? { type: 'recruit', pid, tile: best.src, n: best.recruit }
      : { type: 'move', pid, from: best.src, to: d.id, n: best.n };
  }

  // ---------- the planner ----------
  function bestAttack(s, pid, P, ctx) {
    const cost = s.cfg.economy.recruitCost, ev = Engine.curEvent(s), atkBonus = ev.attackBonus || 0;
    const targets = new Set();
    for (const t of ctx.mine) for (const n of Engine.neighbors(s, t.id)) {
      const d = s.tiles[n];
      if (d.owner !== pid && Engine.passable(s, d)) targets.add(n);
    }
    let best = null;
    for (const X of targets) {
      if (P.D.skip && hash01(s.seed, s.night, pid, X, ctx.step) < P.D.skip) continue;
      if (s.tiles[X].owner >= 0 && s.tiles[X].owner === ctx.spared) continue;   // tipped off: leaves the tipper alone tonight
      if (X === ctx.sparedTile) continue;                                         // ...and drops the race it was tipped off

      const d = s.tiles[X], bonus = Engine.defBonus(s, d);
      const value = tileValue(s, pid, X, P, ctx);
      const threat = threatOf(s, X, pid, false);
      for (const id of Engine.neighbors(s, X)) {
        const src = s.tiles[id];
        if (src.owner !== pid) continue;
        const a = avail(s, pid, src, P, ctx), rc = Engine.recruitCostAt(s, src);
        const buyable = Math.floor(Math.max(0, ctx.me.cash - ctx.reserve) / rc);
        for (let n = 1; n <= a + buyable; n++) {
          const o = Engine.fightOdds(s, n, d.goons, bonus, atkBonus);
          if (o.winP < P.minP) continue;
          const recruit = Math.max(0, n - a);
          const lost = n - o.winP * o.expSurv;                             // E[goons lost]
          const dmg = d.owner >= 0 ? (1 - o.winP) * (d.goons - o.expKeep) * cost * 0.5 : 0;
          const surv = Math.max(1, Math.round(o.expSurv));
          const back = threat ? Engine.fightOdds(s, threat, surv, 0, 0).winP : 0;
          const mom = o.momentumP * Math.min(surv, 3) * cost * 0.5;
          const evv = o.winP * value * (1 - back * P.risk * 0.6) + mom + dmg
            - lost * cost * (P.goon || 1) - recruit * rc * 0.1;
          if (!best || evv > best.ev) {
            best = { ev: evv, action: recruit ? { type: 'recruit', pid, tile: src.id, n: recruit }
              : { type: 'move', pid, from: src.id, to: X, n } };
          }
          if (o.winP >= P.comfort) break;
        }
      }
    }
    return best && best.ev > 0 ? best : null;
  }

  // Push idle interior crews one step toward the frontier.
  function consolidate(s, pid, P, ctx) {
    const dist = new Map(), q = [];
    for (const t of ctx.mine) {
      if (Engine.neighbors(s, t.id).some(n => s.tiles[n].owner !== pid && Engine.passable(s, s.tiles[n]))) { dist.set(t.id, 0); q.push(t.id); }
    }
    while (q.length) {
      const id = q.shift();
      for (const n of Engine.neighbors(s, id)) if (s.tiles[n].owner === pid && !dist.has(n)) { dist.set(n, dist.get(id) + 1); q.push(n); }
    }
    for (const t of ctx.mine) {
      const d = dist.get(t.id), a = avail(s, pid, t, P, ctx);
      if (!d || a < 1) continue;
      const step = Engine.neighbors(s, t.id).find(n => dist.get(n) === d - 1);
      if (step != null) return { type: 'move', pid, from: t.id, to: step, n: a };
    }
    return null;
  }

  // Top up the most valuable block a rival is likely to take next night.
  // Bosses read the paper too: the strongest strike a rival has publicly promised on this block tonight.
  function promised(s, pid, tileId) {
    let best = 0;
    for (const k in (s.intents || {})) {
      const it = s.intents[k];
      if (it.status !== 'open' || it.tile !== tileId || +k === pid) continue;
      let g = 0;
      for (const n of Engine.neighbors(s, tileId)) if (s.tiles[n].owner === +k) g += Math.max(0, s.tiles[n].goons - 1);
      best = Math.max(best, g + Math.floor(s.players[k].cash / s.cfg.economy.recruitCost));
    }
    return best;
  }
  function defend(s, pid, P, ctx, spend) {
    let best = null;
    for (const t of ctx.mine) {
      const isHQ = ctx.me.hq === t.id, called = promised(s, pid, t.id);
      const threat = Math.max(called, isHQ ? ctx.hqThreat : threatOf(s, t.id, pid, true));
      if (!threat) continue;
      const rc = Engine.recruitCostAt(s, t);
      if (spend < rc) continue;
      const v = (isHQ ? 60 : incomeOfTile(s, t) * 3 + (t.biz ? 8 : 0) + (t.id === s.contract ? 20 : 0) + cutLoss(s, pid, t.id)) + (called ? 12 : 0);
      const lose = Engine.fightOdds(s, threat, t.goons, Engine.defBonus(s, t), 0).winP;
      const bar = 0.45 / P.garrison;
      if (lose < bar || v * lose < 6) continue;
      let k = 0;
      while ((k + 1) * rc <= spend && Engine.fightOdds(s, threat, t.goons + k, Engine.defBonus(s, t), 0).winP >= bar) k++;
      if (k && (!best || v * lose > best.v)) best = { v: v * lose, tile: t.id, n: k };
    }
    return best ? { type: 'recruit', pid, tile: best.tile, n: best.n } : null;
  }

  // The best business to open right now: {gain, action}. Gains are $ over the rest of the game.
  function bestBuild(s, pid, P, ctx, spend) {
    if (!P.D.builds) return null;
    // money now is tempo (goons), so future income is discounted to ~60%
    const B = s.cfg.business, left = Math.min(nightsLeft(s), 12) * 0.6;
    let best = null;
    const consider = (t, kind, gain) => {
      gain *= P.build[kind];
      if (spend >= B[kind].cost && gain > B[kind].cost && (!best || gain - B[kind].cost > best.net)) {
        best = { gain, net: gain - B[kind].cost, action: { type: 'build', pid, tile: t.id, kind } };
      }
    };
    for (const t of ctx.mine) {
      if (t.biz || !ctx.conn.has(t.id)) continue;
      const inc = incomeOfTile(s, t), exposed = rivalNear(s, pid, t.id);
      const threat = exposed ? threatOf(s, t.id, pid, false) : 0;
      const keepP = exposed ? 1 - Engine.fightOdds(s, Math.max(1, threat), t.goons, Engine.defBonus(s, t), 0).winP * 0.7 : 1;
      // rackets only deep inside your turf: a racket on the front is a gift of $8 to a rival
      const deep = !Engine.neighbors(s, t.id).some(n => s.tiles[n].owner !== pid && Engine.neighbors(s, n).some(m => { const o = s.tiles[m].owner; return o >= 0 && o !== pid; }));
      if (inc && !exposed && deep) consider(t, 'racket', inc * (B.racket.incomeMult - 1) * left * keepP);
      if (B.front) consider(t, 'front', B.front.income * left * keepP);
      if (B.safehouse && exposed && threat) {
        const v = ctx.me.hq === t.id ? 60 : incomeOfTile(s, t) * 4 + (t.id === s.contract ? 20 : 0) + cutLoss(s, pid, t.id) * 2;
        const now = Engine.fightOdds(s, threat, t.goons, Engine.defBonus(s, t), 0).winP;
        const after = Engine.fightOdds(s, threat, t.goons, Engine.defBonus(s, t) + B.safehouse.defense, 0).winP;
        consider(t, 'safehouse', v * (now - after) * 3);
      }
    }
    return best;
  }

  // Spare cash -> goons on the frontier block facing the juiciest target (docks are cheap).
  function bank(s, pid, P, ctx, spend) {
    let best = null;
    for (const t of ctx.mine) {
      const rc = Engine.recruitCostAt(s, t);
      if (spend < rc) continue;
      for (const n of Engine.neighbors(s, t.id)) {
        const d = s.tiles[n];
        if (d.owner === pid || !Engine.passable(s, d)) continue;
        const need = d.goons + Engine.defBonus(s, d) + 3;               // ~75% odds
        const deficit = need - t.goons;
        const v = tileValue(s, pid, n, P, ctx) / need / rc;
        if (deficit > 0 && (!best || v > best.v)) best = { v, tile: t.id, n: Math.min(deficit, Math.floor(spend / rc)) };
      }
    }
    return best ? { type: 'recruit', pid, tile: best.tile, n: best.n } : null;
  }

  function muscle(s, pid, P, ctx, spend) {
    let best = null;
    for (const t of ctx.mine) {
      const isHQ = ctx.me.hq === t.id, threat = isHQ ? ctx.hqThreat : threatOf(s, t.id, pid, true);
      const front = Engine.neighbors(s, t.id).some(n => s.tiles[n].owner !== pid && Engine.passable(s, s.tiles[n]));
      if (!front && !isHQ) continue;
      const score = (threat - t.goons - Engine.defBonus(s, t)) + (isHQ ? 3 : 0) + (t.biz ? 1 : 0) + 2 / Engine.recruitCostAt(s, t);
      if (!best || score > best.score) best = { score, t };
    }
    if (!best) return { type: 'end', pid };
    const rc = Engine.recruitCostAt(s, best.t);
    return spend >= rc ? { type: 'recruit', pid, tile: best.t.id, n: Math.max(1, Math.floor(spend / rc / 2)) } : { type: 'end', pid };
  }

  function planNext(s, pid) {
    const end = { type: 'end', pid };
    if (s.over || s.current !== pid || !s.players[pid].alive) return end;
    const key = s.night + ':' + pid;
    let c = counters.get(s);
    if (!c || c.key !== key) { c = { key, n: 0 }; counters.set(s, c); }
    if (++c.n > MAX_ACTIONS) return end;

    const P = settings(s, pid), me = s.players[pid];
    const mine = Engine.owned(s, pid);
    const ctx = { step: c.n, me, mine, myGoons: mine.reduce((a, t) => a + t.goons, 0), conn: Engine.connectedSet(s, pid),
      hqDist: Engine.distances(s, me.hq) };
    ctx.hqThreat = hqThreat(s, pid, ctx);
    // gang up on the points leader once they pull ahead
    const lead = Engine.leader(s);
    ctx.lead = lead !== pid && s.players[lead].points + Engine.owned(s, lead).length / 6 >= me.points + mine.length / 6 + 2 ? lead : -1;
    ctx.reserve = (Engine.eventById(s, s.nextEvent).attackBonus ? 6 : 0);
    // WO-20261211-1005-1: a boss the paper tipped off chases the new target and leaves the tipper alone tonight
    const myIt = s.intents && s.intents[pid];
    ctx.spared = myIt && myIt.tipped && myIt.night === s.night ? myIt.tippedBy : -1;
    ctx.sparedTile = ctx.spared >= 0 ? myIt.from : -1;   // WO-20261211-1101-1: a tipped race block stays the tipper's to take
    const spend = me.cash - ctx.reserve;

    // 1. HQ in danger -> guard it first.
    const hq = s.tiles[me.hq];
    const hqLose = Engine.fightOdds(s, ctx.hqThreat, hq.goons, Engine.defBonus(s, hq), 0).winP;
    if (hqLose > 0.2 / P.garrison && me.cash >= Engine.recruitCostAt(s, hq)) return { type: 'recruit', pid, tile: me.hq, n: 1 };

    // 1b. The intent the paper announced this morning (CONFIG.intents.priority 'first').
    const first = (s.cfg.intents || {}).priority !== 'afterBuild';
    if (first) { const ia = pursueIntent(s, pid, P, ctx); if (ia) return ia; }

    // 2. A business that pays back fast beats another coin-flip fight.
    const bb = bestBuild(s, pid, P, ctx, spend);
    if (bb && bb.gain > s.cfg.business[bb.action.kind].cost * 2.5) return bb.action;
    if (!first) { const ia = pursueIntent(s, pid, P, ctx); if (ia) return ia; }

    // 3. Best +EV attack (or the recruit that enables it).
    const atk = bestAttack(s, pid, P, ctx);
    if (atk) return atk.action;

    // 4. Move idle interior crews toward the front.
    const mv = consolidate(s, pid, P, ctx);
    if (mv) return mv;

    // 5. Guard, build, bank.
    const df = defend(s, pid, P, ctx, spend);
    if (df) return df;
    if (bb && bb.gain > s.cfg.business[bb.action.kind].cost * 1.3) return bb.action;
    const bk = bank(s, pid, P, ctx, spend);
    if (bk) return bk;
    // 6. Idle cash is loot for whoever takes your HQ: turn it into muscle where it's needed.
    if (spend >= 15) return muscle(s, pid, P, ctx, spend - 8);
    return end;
  }

  // Hard bosses get a stipend on their first action each turn (here, so planNext stays pure).
  const paid = new WeakMap();
  function apply(s, a) {
    const pl = s.players[a.pid];
    if (pl && s.current === a.pid && !s.over) {
      const key = s.night + ':' + a.pid, bonus = settings(s, a.pid).D.cashBonus;
      if (bonus && paid.get(s) !== key) pl.cash += bonus;
      paid.set(s, key);
    }
    switch (a.type) {
      case 'recruit': return Engine.recruit(s, a.pid, a.tile, a.n);
      case 'move': return Engine.move(s, a.pid, a.from, a.to, a.n);
      case 'build': return Engine.build(s, a.pid, a.tile, a.kind);
      case 'racket': return Engine.build(s, a.pid, a.tile, 'racket');
      default: return Engine.endTurn(s);
    }
  }

  const AI = { planNext, apply, pickIntent, PERSONALITIES, DIFFICULTY };
  if (Engine.setIntentPicker) Engine.setIntentPicker(pickIntent, firstGameRace);
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
