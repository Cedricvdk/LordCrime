// =====================================================================
//  TURF AI v4 — heuristic bot bosses for the district-graph city.
//  Every call scores the obvious options on the current board and returns ONE action:
//    AI.planNext(state, pid) -> {type:'recruit'|'move'|'build'|'bribe'|'end', ...}
//    AI.apply(state, action) -> engine result
//  Attacks are chosen on expected value with Engine.fightOdds. Personalities differ in
//  STRATEGY: what a block is worth to them, what they build, and how they guard.
// =====================================================================
(function (root) {
  const Engine = (typeof module !== 'undefined' && module.exports) ? require('./engine.js') : root.Engine;

  // Strategy table ($-ish units; 1 point is worth `point` dollars).
  //  minP/comfort: lowest odds it attacks at / odds it tops up to    turf: value per block (turf rank)
  //  income: weight of block income (income rank)   hq: appetite for rival HQs   hit: bonus for hurting rivals
  //  contract: appetite for contracts/docks/precincts   build: appetite per business kind
  //  garrison: how hard it guards   risk: fear of being hit back   heat: heat aversion
  //  leader: multiplier vs the points leader   bribeRaid: bribes once raid chance reaches this
  const PERSONALITIES = {
    aggressive: { minP: 0.58, comfort: 0.80, turf: 5.5, income: 0.8, hq: 1.2, hit: 3, contract: 0.8,
      build: { racket: 0.5, safehouse: 0.4, front: 0.7 }, garrison: 0.8, risk: 0.3, heat: 0.7, leader: 1.5, bribeRaid: 0.24 },
    greedy:     { minP: 0.54, comfort: 0.80, turf: 5, income: 1.6, hq: 0.8, hit: 2, contract: 1.0,
      build: { racket: 1.6, safehouse: 1.0, front: 1.3 }, garrison: 1.0, risk: 0.5, heat: 1.0, leader: 1.3, bribeRaid: 0.16 },
    cautious:   { minP: 0.54, comfort: 0.82, turf: 5, income: 1.1, hq: 0.9, hit: 2, contract: 1.6,
      build: { racket: 0.8, safehouse: 1.4, front: 1.2 }, garrison: 1.2, risk: 0.5, heat: 1.1, leader: 1.4, bribeRaid: 0.2 },
    turtle:     { minP: 0.95, comfort: 0.99, turf: 2, income: 1.0, hq: 0.2, hit: 0, contract: 0.5,     // sim-only baseline
      build: { racket: 1.0, safehouse: 2.0, front: 1.0 }, garrison: 3, risk: 2, heat: 3, leader: 1, bribeRaid: 0.08 },
  };
  // Difficulty (state.difficulty, or players[i].difficulty per seat; default 'normal').
  const DIFFICULTY = {
    easy:   { skip: 0.35, noise: 0.6, leader: false, bribeRaid: -0.08, garrison: 0.7, minP: 0.05, builds: false, cashBonus: 0 },
    normal: { skip: 0,    noise: 0,   leader: true,  bribeRaid: 0,     garrison: 1,   minP: 0,    builds: true,  cashBonus: 0 },
    hard:   { skip: 0,    noise: 0,   leader: true,  bribeRaid: 0,     garrison: 1,   minP: 0,    builds: true,  cashBonus: 4 }, // round 6: 3 -> 4 keeps --test's hard check under 20% without heat
  };
  const POINT = 10;                // $ value of one point
  const MAX_ACTIONS = 60;          // hard cap per turn -> always ends
  const counters = new WeakMap();  // state -> {key, n}

  function settings(s, pid) {
    const pl = s.players[pid], ev = Engine.curEvent(s);
    const D = DIFFICULTY[pl.difficulty || s.difficulty] || DIFFICULTY.normal;
    const B = PERSONALITIES[pl.ai] || PERSONALITIES.greedy;
    const P = Object.assign({}, B, { build: Object.assign({}, B.build) });
    P.garrison *= D.garrison; P.bribeRaid += D.bribeRaid; P.minP += D.minP;
    if (!D.leader) P.leader = 1;
    if (ev.attackBonus) { P.minP -= 0.05; P.hit += 1; }               // gang war: strike
    if (ev.heatMult) { P.minP += 0.04; P.heat *= 1.2; }               // crackdown: lie low, keep moving
    // era clock: the last two nights of an era are a turf push
    const left = s.cfg.eras.nights - ((s.night - 1) % s.cfg.eras.nights);
    if (left <= 2) { P.turf *= 1.6; P.minP -= 0.03; }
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
    if (tt.heatDecay) v += (ctx.me.heat >= 4 ? 8 : 3) * P.contract;              // precinct: cool down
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

  function raidLoss(s, pid) {
    const cost = s.cfg.economy.recruitCost;
    const goons = Engine.raidStackTiles(s, pid).reduce((a, t) => a + Math.ceil(t.goons / 2), 0) * cost;
    const rk = Engine.raidRacketTiles(s, pid).reduce((a, t) => a + s.cfg.business.racket.cost * 0.7, 0);
    return goons + rk;
  }
  function heatCost(s, pid, add, P, ctx) {
    const h = s.cfg.heat, p = ctx.me;
    const canBribe = p.bribes < h.bribesPerNight && p.cash >= Engine.bribeCost(s) + 4;
    const room = Math.max(0, h.max - p.heat);
    // a bribe wipes heat, so tonight's heat is cheap while one is still available
    const perPoint = canBribe ? 0.3 : h.raidChancePerHeat * ctx.raidLoss;
    return (Math.min(add, room) * perPoint + add * 0.3) * P.heat;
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
      const d = s.tiles[X], bonus = Engine.defBonus(s, d);
      const value = tileValue(s, pid, X, P, ctx);
      const threat = threatOf(s, X, pid, false);
      const heatRaw = (d.owner === -1 ? s.cfg.heat.takeNeutral : Engine.isHQ(s, d) ? s.cfg.heat.hitHQ : s.cfg.heat.hitRival) + (s.cfg.tiles[d.type].takeHeat || 0);
      const heat = Math.round(heatRaw * (ev.heatMult || 1));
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
            - lost * cost * (P.goon || 1) - heatCost(s, pid, heat, P, ctx) - recruit * rc * 0.1;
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
  function defend(s, pid, P, ctx, spend) {
    let best = null;
    for (const t of ctx.mine) {
      const isHQ = ctx.me.hq === t.id, threat = isHQ ? ctx.hqThreat : threatOf(s, t.id, pid, true);
      if (!threat) continue;
      const rc = Engine.recruitCostAt(s, t);
      if (spend < rc) continue;
      const v = isHQ ? 60 : incomeOfTile(s, t) * 3 + (t.biz ? 8 : 0) + (t.id === s.contract ? 20 : 0) + cutLoss(s, pid, t.id);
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
      if (inc && !exposed && deep) consider(t, 'racket', inc * (B.racket.incomeMult - 1) * left * keepP * (1 - ctx.raidP * 0.5));
      if (B.front) consider(t, 'front', (B.front.income * left + B.front.heatDecay * left * 0.2) * keepP + (ctx.me.heat >= 5 ? 3 : 0));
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

  function wantBribe(s, pid, P, ctx) {
    const p = ctx.me, h = s.cfg.heat;
    if (p.heat <= 0 || p.bribes >= h.bribesPerNight || p.cash < Engine.bribeCost(s)) return false;
    let chance = Engine.raidChance(s, p.heat);
    const nx = Engine.eventById(s, s.nextEvent);
    if ((nx.fedsRaid || Engine.curEvent(s).fedsRaid) && s.players.every(q => !q.alive || q.id === pid || q.heat <= p.heat)) chance += 0.5;
    return chance >= P.bribeRaid && chance * Math.max(ctx.raidLoss, 12) * P.heat >= Engine.bribeCost(s) * 0.5;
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
    const ctx = { step: c.n, me, mine, myGoons: mine.reduce((a, t) => a + t.goons, 0), conn: Engine.connectedSet(s, pid), raidLoss: raidLoss(s, pid),
      raidP: Engine.raidChance(s, me.heat), hqDist: Engine.distances(s, me.hq) };
    ctx.hqThreat = hqThreat(s, pid, ctx);
    // gang up on the points leader once they pull ahead
    const lead = Engine.leader(s);
    ctx.lead = lead !== pid && s.players[lead].points + Engine.owned(s, lead).length / 6 >= me.points + mine.length / 6 + 2 ? lead : -1;
    ctx.reserve = (me.heat >= 3 && me.bribes < s.cfg.heat.bribesPerNight ? Engine.bribeCost(s) : 0)
      + (Engine.eventById(s, s.nextEvent).attackBonus ? 6 : 0);
    const spend = me.cash - ctx.reserve;

    // 1. HQ in danger -> guard it first.
    const hq = s.tiles[me.hq];
    const hqLose = Engine.fightOdds(s, ctx.hqThreat, hq.goons, Engine.defBonus(s, hq), 0).winP;
    if (hqLose > 0.2 / P.garrison && me.cash >= Engine.recruitCostAt(s, hq)) return { type: 'recruit', pid, tile: me.hq, n: 1 };

    // 2. A business that pays back fast beats another coin-flip fight.
    const bb = bestBuild(s, pid, P, ctx, spend);
    if (bb && bb.gain > s.cfg.business[bb.action.kind].cost * 2.5) return bb.action;

    // 3. Best +EV attack (or the recruit that enables it).
    const atk = bestAttack(s, pid, P, ctx);
    if (atk) return atk.action;

    // 4. Move idle interior crews toward the front.
    const mv = consolidate(s, pid, P, ctx);
    if (mv) return mv;

    // 5. Guard, build, bank, bribe.
    const df = defend(s, pid, P, ctx, spend);
    if (df) return df;
    if (bb && bb.gain > s.cfg.business[bb.action.kind].cost * 1.3) return bb.action;
    const bk = bank(s, pid, P, ctx, spend);
    if (bk) return bk;
    if (wantBribe(s, pid, P, ctx)) return { type: 'bribe', pid };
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
      case 'bribe': return Engine.bribe(s, a.pid);
      default: return Engine.endTurn(s);
    }
  }

  const AI = { planNext, apply, PERSONALITIES, DIFFICULTY };
  if (typeof module !== 'undefined' && module.exports) module.exports = AI;
  else root.AI = AI;
})(typeof window !== 'undefined' ? window : globalThis);
