// =====================================================================
//  TURF AI — heuristic bot bosses. No search trees: every call scores the
//  obvious options on the current board and returns ONE action.
//    AI.planNext(state, pid) -> {type:'recruit'|'move'|'racket'|'bribe'|'end', ...}
//    AI.apply(state, action) -> engine result
//  Combat uses dice; Engine.fightOdds gives exact odds, so bots play expected value:
//    EV = winP x gain - E[goons lost] - heat cost - chance of being hit back
// =====================================================================
(function (root) {
  const Engine = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.Engine;

  // Personality weights (rough "$" units; a goon is worth recruitCost).
  //  minP: lowest odds it will attack at       comfort: odds it tries to reach by sending extra goons
  //  income/casino: how much block income matters   hit: bonus for hurting a rival
  //  cut: value of cutting rival turf off its HQ    heat: aversion to heat / raids
  //  goon: aversion to losing goons                 garrison: how hard it guards valuable blocks
  //  leader: multiplier vs the turf leader          racket: appetite for rackets
  //  risk: aversion to blocks that will be hit back  bribeRaid: bribes once raid chance reaches this
  const PERSONALITIES = {
    aggressive: { minP: 0.55, comfort: 0.80, income: 1.0, casino: 1.2, hit: 3,   cut: 1.0, heat: 0.7, goon: 0.8, garrison: 0.8, leader: 1.5, racket: 0.7, risk: 0.3, bribeRaid: 0.32 },
    greedy:     { minP: 0.58, comfort: 0.80, income: 1.5, casino: 2.0, hit: 2.5, cut: 1.3, heat: 0.9, goon: 0.85, garrison: 0.9, leader: 1.3, racket: 1.0, risk: 0.3, bribeRaid: 0.24 },
    cautious:   { minP: 0.62, comfort: 0.85, income: 1.2, casino: 1.3, hit: 2.5, cut: 0.8, heat: 1.1, goon: 0.9,  garrison: 1.2, leader: 1.4, racket: 1.0, risk: 0.4, bribeRaid: 0.16 },
    turtle:     { minP: 0.95, comfort: 0.99, income: 1.0, casino: 1.0, hit: 0,   cut: 0,   heat: 3,   goon: 1.5, garrison: 3,   leader: 1,   racket: 1.0, risk: 2,   bribeRaid: 0.16 }, // sim-only baseline
  };
  // Difficulty (state.difficulty, or players[i].difficulty per seat; default 'normal').
  //  skip: chance to pass on a good attack   noise: random error in target values
  //  leader: gangs up on the turf leader     bribeRaid: extra (wasteful) early bribing
  //  cut: sees region-cutting value          cashBonus: $ slipped to the boss at the start of each turn
  const DIFFICULTY = {
    easy:   { skip: 0.35, noise: 0.6, leader: false, bribeRaid: -0.16, cut: 0, garrison: 0.7, minP: 0.05, cashBonus: 0 },
    normal: { skip: 0,    noise: 0,   leader: true,  bribeRaid: 0,     cut: 1, garrison: 1,   minP: 0,    cashBonus: 0 },
    hard:   { skip: 0,    noise: 0,   leader: true,  bribeRaid: 0,     cut: 1, garrison: 1,   minP: 0,    cashBonus: 3 },
  };
  function settings(s, pid) {
    const pl = s.players[pid], ev = Engine.curEvent(s);
    const D = DIFFICULTY[pl.difficulty || s.difficulty] || DIFFICULTY.normal;
    const P = Object.assign({}, PERSONALITIES[pl.ai] || PERSONALITIES.greedy);
    P.cut *= D.cut; P.garrison *= D.garrison; P.bribeRaid += D.bribeRaid; P.minP += D.minP;
    if (!D.leader) P.leader = 1;
    // street events: strike in a gang war, lie low in a crackdown
    if (ev.attackBonus) { P.minP -= 0.05; P.hit += 1; }
    if (ev.heatMult) { P.minP += 0.04; P.heat *= 1.2; }   // lie low, but keep moving
    P.D = D;
    return P;
  }
  // Deterministic pseudo-random in [0,1) that never touches the game's RNG.
  function hash01(...xs) {
    let h = 2166136261;
    for (const x of xs) { h ^= (x | 0) + 0x9e3779b9; h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; }
    return ((h >>> 0) % 100000) / 100000;
  }
  const MAX_ACTIONS = 60;          // hard cap per turn -> always ends
  const counters = new WeakMap();  // state -> {key, n}
  const nextEv = s => s.cfg.events.find(e => e.id === s.nextEvent) || {};

  // ---------- board reading ----------
  // Biggest crew one rival could throw at this tile next turn (adjacent goons [+ recruits]).
  function enemyThreat(s, tileId, pid, withCash = true) {
    const cost = s.cfg.economy.recruitCost, by = {};
    for (const n of Engine.neighbors(s, tileId)) {
      const t = s.tiles[n];
      if (t.owner < 0 || t.owner === pid) continue;
      by[t.owner] = (by[t.owner] || 0) + t.goons;
    }
    let best = 0;
    for (const e in by) best = Math.max(best, by[e] + (withCash ? Math.floor((s.players[e].cash + nextIncome(s, +e)) / cost) : 0));
    return best;
  }
  // HQ threat looks two steps out: a crew that wins by 3+ stays fresh and can chain into the HQ.
  function hqThreat(s, pid) {
    const hq = s.tiles[s.players[pid].hq], cost = s.cfg.economy.recruitCost, by = {};
    for (const t of s.tiles) {
      if (t.owner < 0 || t.owner === pid) continue;
      const d = Math.abs(t.x - hq.x) + Math.abs(t.y - hq.y);
      if (d > 2) continue;
      by[t.owner] = (by[t.owner] || 0) + (d === 1 ? t.goons : Math.max(0, t.goons - 2) * 0.7);
    }
    let best = 0;
    for (const e in by) best = Math.max(best, Math.round(by[e] + (s.players[e].cash + nextIncome(s, +e)) / cost));
    return best;
  }
  let incCache = { s: null, k: -1, map: {} };      // rival income, cached per action
  function nextIncome(s, pid) {
    const k = s.events.length + s.night * 1e6 + s.current * 1e4;
    if (incCache.s !== s || incCache.k !== k) incCache = { s, k, map: {} };
    if (!(pid in incCache.map)) incCache.map[pid] = Engine.incomeOf(s, pid).net;
    return incCache.map[pid];
  }
  const bonusOf = (s, t) => (t.owner >= 0 ? (s.cfg.tiles[t.type].defenseBonus || 0) : 0);
  const incomeOfTile = (s, t) => Engine.tileIncome(s, t, false);

  // Goons a block should keep at home: HQ always, plus rackets / casinos / clubs under threat.
  function hold(s, pid, t, P) {
    const isHQ = s.players[pid].hq === t.id;
    const precious = isHQ || t.racket || t.type === 'casino' || t.type === 'club';
    const threat = isHQ ? hqThreat(s, pid) : enemyThreat(s, t.id, pid, false);
    if (!threat) return isHQ ? 1 : 0;
    if (!precious) return 0;                               // plain blocks: crews keep rolling (fill() plugs gaps later)
    return Math.max(1, Math.ceil((threat - bonusOf(s, t) + (isHQ ? 1 : 0)) * P.garrison));
  }
  function avail(s, pid, t, P) { return Math.max(0, Math.min(Engine.fresh(t), t.goons - hold(s, pid, t, P))); }

  // Income a rival loses (cut off from its HQ) if it loses this tile.
  function cutLoss(s, owner, tileId) {
    const before = Engine.connectedSet(s, owner);
    if (!before.has(tileId)) return 0;
    const hq = s.players[owner].hq;
    let lost = 0;
    if (hq === tileId) { for (const id of before) lost += incomeOfTile(s, s.tiles[id]); return lost; }
    const after = new Set([hq]), q = [hq];              // flood fill that skips tileId
    while (q.length) for (const n of Engine.neighbors(s, q.pop())) {
      if (n !== tileId && !after.has(n) && s.tiles[n].owner === owner) { after.add(n); q.push(n); }
    }
    for (const id of before) if (id !== tileId && !after.has(id)) lost += incomeOfTile(s, s.tiles[id]);
    return lost;
  }

  function leaderOf(s) {
    let best = -1, n = -1;
    s.players.forEach(p => { if (p.alive) { const k = Engine.owned(s, p.id).length; if (k > n) { n = k; best = p.id; } } });
    return { pid: best, tiles: n };
  }

  // Strategic value of owning tile X (before costs).
  function tileValue(s, pid, X, P, ctx) {
    const t = s.tiles[X], inc = incomeOfTile(s, t);
    const horizon = Math.max(2, Math.min(6, s.cfg.victory.maxNights - s.night + 1));
    let v = 3 + inc * horizon * P.income * (t.type === 'casino' ? P.casino : 1);
    const mine = Engine.neighbors(s, X).filter(n => s.tiles[n].owner === pid);
    if (mine.some(n => ctx.conn.has(n)) && mine.some(n => !ctx.conn.has(n))) {   // re-links my cut-off blocks
      v += ctx.mine.filter(o => !ctx.conn.has(o.id)).reduce((a, o) => a + incomeOfTile(s, o), 0) * 2;
    }
    if (t.owner >= 0) {
      const rival = s.players[t.owner];
      if (rival.hq === X) v += 40 + Engine.owned(s, t.owner).length * 4 + rival.cash;   // elimination swing
      else v += 2 + P.hit + cutLoss(s, t.owner, X) * 2 * P.cut;
      if (t.racket) v += s.cfg.rackets.loot * 1.5;                                     // loot + wreck it
      if (ctx.lead.pid === t.owner && ctx.lead.tiles >= Math.max(8, ctx.myTiles * 1.15)) v *= P.leader;
    }
    if (P.D.noise) v *= 1 - P.D.noise * hash01(s.seed, s.night, pid, X);
    return v;
  }

  // Expected goons lost if the top 3 crews get halved.
  function raidLoss(s, pid) {
    const h = s.cfg.heat, top = Engine.owned(s, pid).map(t => t.goons).sort((a, b) => b - a).slice(0, h.raidStacks);
    const rackets = Engine.raidRacketTiles(s, pid).length * s.cfg.rackets.cost;
    return top.reduce((a, g) => a + Math.ceil(g / 2), 0) * s.cfg.economy.recruitCost + rackets;
  }
  // $ cost of adding heat: higher raid chance tonight, unless tonight's bribe can still soak it.
  function heatCost(s, pid, add, P, ctx) {
    const h = s.cfg.heat, p = s.players[pid];
    const perPoint = h.raidChancePerHeat * ctx.raidLoss;
    const canBribe = p.bribes < h.bribesPerNight && p.cash >= Engine.bribeCost(s) + 4;
    const room = Math.max(0, h.max - p.heat);
    const c = Math.min(add, room) * (canBribe ? Math.min(perPoint, Engine.bribeCost(s) / h.bribeAmount) : perPoint);
    return (c + add * 0.5) * P.heat;
  }

  // ---------- the planner ----------
  function bestAttack(s, pid, P, ctx) {
    const cost = s.cfg.economy.recruitCost, p = s.players[pid], ev = Engine.curEvent(s);
    const atkBonus = ev.attackBonus || 0;
    const buyable = Math.floor(Math.max(0, p.cash - ctx.reserve) / cost);
    const targets = new Set();
    for (const t of ctx.mine) for (const n of Engine.neighbors(s, t.id)) {
      const d = s.tiles[n];
      if (d.owner !== pid && Engine.passable(s, d)) targets.add(n);
    }
    let best = null;
    for (const X of targets) {
      if (P.D.skip && hash01(s.seed, s.night, pid, X, ctx.step) < P.D.skip) continue;
      const d = s.tiles[X], bonus = bonusOf(s, d);
      const srcs = Engine.neighbors(s, X).filter(n => s.tiles[n].owner === pid).map(id => s.tiles[id]);
      const value = tileValue(s, pid, X, P, ctx);
      const threat = enemyThreat(s, X, pid, false);
      const pv0 = Engine.previewMove(s, pid, srcs[0].id, X, Math.max(1, Engine.fresh(srcs[0])));
      const heat = pv0.ok ? pv0.heat : 1;
      for (const src of srcs) {
        const a = avail(s, pid, src, P);
        for (let n = 1; n <= a + buyable; n++) {
          const o = Engine.fightOdds(s, n, d.goons, bonus, atkBonus);
          if (o.winP < P.minP) continue;
          const recruit = Math.max(0, n - a);
          const lost = n - o.winP * o.expSurv;                       // E[goons lost]
          const dmg = d.owner >= 0 ? (1 - o.winP) * (d.goons - o.expKeep) * cost * 0.5 : 0;
          const surv = Math.max(1, Math.round(o.expSurv));
          const back = threat ? Engine.fightOdds(s, threat, surv, 0, 0).winP : 0;   // hit back next night
          const mom = o.momentumP * Math.min(surv, 3) * cost * 0.5;              // fresh crew to roll on
          const ev = o.winP * value * (1 - back * P.risk * 0.6) + mom + dmg
            - lost * cost * P.goon - heatCost(s, pid, heat, P, ctx) - recruit * cost * 0.1;
          if (!best || ev > best.ev) {
            best = { ev, X, winP: o.winP, action: recruit
              ? { type: 'recruit', pid, tile: src.id, n: recruit }
              : { type: 'move', pid, from: src.id, to: X, n } };
          }
          if (o.winP >= P.comfort) break;                            // more goons: diminishing returns
        }
      }
    }
    return best && best.ev > 0 ? best : null;
  }

  function consolidate(s, pid, P, ctx) {
    // BFS distance from frontier blocks through my own turf; push idle interior crews outward.
    const dist = new Map(), q = [];
    for (const t of ctx.mine) {
      if (Engine.neighbors(s, t.id).some(n => s.tiles[n].owner !== pid && Engine.passable(s, s.tiles[n]))) { dist.set(t.id, 0); q.push(t.id); }
    }
    while (q.length) {
      const id = q.shift();
      for (const n of Engine.neighbors(s, id)) if (s.tiles[n].owner === pid && !dist.has(n)) { dist.set(n, dist.get(id) + 1); q.push(n); }
    }
    for (const t of ctx.mine) {
      const d = dist.get(t.id), a = avail(s, pid, t, P);
      if (!d || a < 1) continue;
      const step = Engine.neighbors(s, t.id).find(n => dist.get(n) === d - 1);
      if (step != null) return { type: 'move', pid, from: t.id, to: step, n: a };
    }
    return null;
  }

  // Top up the most valuable block a rival is likely to take next night.
  function defend(s, pid, P, ctx, spendable) {
    const cost = s.cfg.economy.recruitCost, p = s.players[pid];
    if (spendable < cost) return null;
    let best = null;
    for (const t of ctx.mine) {
      const threat = enemyThreat(s, t.id, pid);
      if (!threat) continue;
      const isHQ = p.hq === t.id;
      const v = isHQ ? 200 : incomeOfTile(s, t) * 3 + (t.racket ? s.cfg.rackets.loot : 0) + cutLoss(s, pid, t.id);
      const lose = Engine.fightOdds(s, threat, t.goons, bonusOf(s, t), 0).winP;
      if (lose < 0.45 / P.garrison || v * lose < 6) continue;
      let k = 0;
      while (k * cost < spendable && Engine.fightOdds(s, threat, t.goons + k, bonusOf(s, t), 0).winP >= 0.45 / P.garrison) k++;
      if (k && (!best || v * lose > best.v)) best = { v: v * lose, tile: t.id, n: k };
    }
    return best ? { type: 'recruit', pid, tile: best.tile, n: best.n } : null;
  }

  // Never leave a block empty in front of a rival: one goon makes a 1-goon raid a coin flip.
  function fill(s, pid, P, ctx, spendable) {
    if (spendable < s.cfg.economy.recruitCost) return null;
    let best = null;
    for (const t of ctx.mine) {
      if (t.goons > 0 || !enemyThreat(s, t.id, pid, false)) continue;
      const v = incomeOfTile(s, t) + cutLoss(s, pid, t.id);
      if (!best || v > best.v) best = { v, tile: t.id };
    }
    return best ? { type: 'recruit', pid, tile: best.tile, n: 1 } : null;
  }

  // Rackets on safe, connected blocks that pay back well before the game ends.
  function buildRacket(s, pid, P, ctx, spendable) {
    const r = s.cfg.rackets;
    if (spendable < r.cost) return null;
    let best = null;
    for (const t of ctx.mine) {
      if (t.racket || !ctx.conn.has(t.id)) continue;
      const inc = incomeOfTile(s, t);
      if (!inc || enemyThreat(s, t.id, pid, false) > t.goons) continue;      // will be looted
      const exposed = Engine.neighbors(s, t.id).some(n => s.tiles[n].owner >= 0 && s.tiles[n].owner !== pid);
      const nights = s.cfg.victory.maxNights - s.night;
      const gain = inc * (r.incomeMult - 1) * Math.min(nights, 10) * P.racket * (exposed ? 0.4 : 1);
      if (gain > r.cost * 1.3 && (!best || gain > best.gain)) best = { gain, tile: t.id };
    }
    return best ? { gain: best.gain, action: { type: 'racket', pid, tile: best.tile } } : null;
  }

  // Spare cash -> goons on the frontier block facing the juiciest target.
  function bank(s, pid, P, ctx, spendable) {
    const cost = s.cfg.economy.recruitCost;
    if (spendable < cost) return null;
    let best = null;
    for (const t of ctx.mine) for (const n of Engine.neighbors(s, t.id)) {
      const d = s.tiles[n];
      if (d.owner === pid || !Engine.passable(s, d)) continue;
      const need = d.goons + bonusOf(s, d) + 3;           // ~75% odds with one die each
      const deficit = need - t.goons;
      const v = tileValue(s, pid, n, P, ctx) / need;
      if (deficit > 0 && (!best || v > best.v)) best = { v, tile: t.id, deficit };
    }
    return best ? { type: 'recruit', pid, tile: best.tile, n: Math.min(best.deficit, Math.floor(spendable / cost)) } : null;
  }

  function wantBribe(s, pid, P, ctx) {
    const p = s.players[pid], h = s.cfg.heat, nx = nextEv(s);
    if (p.heat <= 0 || p.bribes >= h.bribesPerNight || p.cash < Engine.bribeCost(s)) return false;
    let chance = Engine.raidChance(s, p.heat);
    if (nx.fedsRaid || Engine.curEvent(s).fedsRaid) {                   // feds hit whoever is hottest
      if (s.players.every(q => !q.alive || q.id === pid || q.heat <= p.heat)) chance += 0.5;
    }
    // a raid also resets the HQ garrison math (HQ is usually a top-3 stack), so value it at least a few goons
    const loss = Math.max(ctx.raidLoss, 4 * s.cfg.economy.recruitCost);
    return chance >= P.bribeRaid * (Engine.curEvent(s).bribeMult || 1) && Math.min(chance, h.bribeAmount * h.raidChancePerHeat) * loss * P.heat >= Engine.bribeCost(s) * 0.5;
  }

  function planNext(s, pid) {
    const end = { type: 'end', pid };
    if (s.over || s.current !== pid || !s.players[pid].alive) return end;
    const key = s.night + ':' + pid;
    let c = counters.get(s);
    if (!c || c.key !== key) { c = { key, n: 0 }; counters.set(s, c); }
    if (++c.n > MAX_ACTIONS) return end;

    const P = settings(s, pid);
    const p = s.players[pid], cost = s.cfg.economy.recruitCost;
    const mine = Engine.owned(s, pid);
    const ctx = { step: c.n, mine, myTiles: mine.length, conn: Engine.connectedSet(s, pid), lead: leaderOf(s), raidLoss: raidLoss(s, pid) };
    // keep bribe money if we're hot; save for tomorrow's gang war
    ctx.reserve = (p.heat >= 4 && p.bribes < s.cfg.heat.bribesPerNight ? Engine.bribeCost(s) : 0) + (nextEv(s).attackBonus ? cost * 2 : 0);

    // 1. HQ in danger -> recruit there first.
    const hq = s.tiles[p.hq];
    const hqLose = Engine.fightOdds(s, hqThreat(s, pid), hq.goons, bonusOf(s, hq), 0).winP;
    if (hqLose > 0.2 / P.garrison && p.cash >= cost) return { type: 'recruit', pid, tile: p.hq, n: 1 };

    // 1b. Plug empty blocks facing a rival (cheap; stops free grabs).
    const fl = fill(s, pid, P, ctx, p.cash - ctx.reserve);
    if (fl) return fl;

    // 1c. A racket that pays for itself fast beats another 60% scrap.
    const rk = buildRacket(s, pid, P, ctx, p.cash - ctx.reserve);
    if (rk && rk.gain > s.cfg.rackets.cost * 2.5) return rk.action;

    // 2. Best +EV attack (or the recruit that enables it).
    const atk = bestAttack(s, pid, P, ctx);
    if (atk) return atk.action;

    // 3. Move idle interior crews toward the front.
    const mv = consolidate(s, pid, P, ctx);
    if (mv) return mv;

    // 4. Bribe when the raid odds (or the Feds) justify it.
    if (wantBribe(s, pid, P, ctx)) return { type: 'bribe', pid };

    // 5. Guard valuable blocks, build rackets, then bank toward tomorrow's hits.
    const spend = p.cash - ctx.reserve;
    return defend(s, pid, P, ctx, spend) || fill(s, pid, P, ctx, spend) || (buildRacket(s, pid, P, ctx, spend) || {}).action || bank(s, pid, P, ctx, spend) || end;
  }

  // Hard bosses get a small stipend on their first action each turn. Applied here, not in
  // planNext, so planNext stays pure. Works as long as the caller uses AI.apply.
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
      case 'racket': return Engine.racket(s, a.pid, a.tile);
      case 'bribe': return Engine.bribe(s, a.pid);
      default: return Engine.endTurn(s);
    }
  }

  const AI = { planNext, apply, PERSONALITIES, DIFFICULTY };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
