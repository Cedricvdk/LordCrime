// =====================================================================
//  TURF engine — pure rules, no DOM. Works in the browser (window.Engine)
//  and in node (require). Every mutation pushes events to state.events,
//  which the UI / FX layer drains. Actions return {ok, reason?}.
// =====================================================================
(function (root) {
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
  function pickWeighted(r, table) {
    const entries = Object.entries(table).filter(([, v]) => v.weight > 0);
    const total = entries.reduce((s, [, v]) => s + v.weight, 0);
    let x = r() * total;
    for (const [k, v] of entries) { if ((x -= v.weight) < 0) return k; }
    return entries[entries.length - 1][0];
  }

  // ---------- map ----------
  function generateMap(cfg, r) {
    const { width: W, height: H } = cfg.map;
    const qw = W / 2, qh = H / 2;
    const [hx, hy] = cfg.map.hqPos;
    for (let attempt = 0; attempt < 200; attempt++) {
      const quad = [];
      for (let y = 0; y < qh; y++) {
        quad.push([]);
        for (let x = 0; x < qw; x++) quad[y].push(pickWeighted(r, cfg.tiles));
      }
      quad[hy][hx] = 'hq';
      quad[qh - 1][qw - 1] = 'casino';
      const free = [];
      for (let y = 0; y < qh; y++) for (let x = 0; x < qw; x++) {
        if (quad[y][x] === 'hq' || quad[y][x] === 'casino') continue;
        if (Math.abs(x - hx) + Math.abs(y - hy) <= 1) continue; // keep HQ breathing room
        free.push([x, y]);
      }
      const take = (type, n) => {
        for (let i = 0; i < n && free.length; i++) {
          const [x, y] = free.splice(Math.floor(r() * free.length), 1)[0];
          quad[y][x] = type;
        }
      };
      take('precinct', cfg.map.precinctsPerQuadrant);
      take('park', cfg.map.parksPerQuadrant);

      // mirror into full grid
      const grid = [];
      for (let y = 0; y < H; y++) {
        grid.push([]);
        for (let x = 0; x < W; x++) {
          const qx = x < qw ? x : W - 1 - x;
          const qy = y < qh ? y : H - 1 - y;
          grid[y].push(quad[qy][qx]);
        }
      }
      if (connected(grid, cfg)) return grid;
    }
    throw new Error('map generation failed');
  }
  function connected(grid, cfg) {
    const H = grid.length, W = grid[0].length;
    let start = null, count = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++)
      if (cfg.tiles[grid[y][x]].passable) { count++; if (!start) start = [x, y]; }
    const seen = new Set([start.join()]);
    const q = [start];
    while (q.length) {
      const [x, y] = q.pop();
      for (const [dx, dy] of DIRS) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        if (!cfg.tiles[grid[ny][nx]].passable || seen.has(nx + ',' + ny)) continue;
        seen.add(nx + ',' + ny); q.push([nx, ny]);
      }
    }
    return seen.size === count;
  }
  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  // ---------- game ----------
  function newGame(cfg, seed) {
    KEEP1 = cfg.combat.keepOne ? 1 : 0;
    seed = seed == null ? (Math.random() * 1e9) | 0 : seed;
    const r = rng(seed);
    const grid = generateMap(cfg, r);
    const W = cfg.map.width, H = cfg.map.height;
    const tiles = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const type = grid[y][x];
      tiles.push({ id: y * W + x, x, y, type, owner: -1, goons: cfg.tiles[type].locals || 0, tired: 0, racket: false });
    }
    const corners = [[0, 0], [1, 1], [0, 1], [1, 0]]; // TL, BR, BL, TR -> opponents diagonal
    const players = cfg.players.map((p, i) => ({
      id: i, name: p.name, color: p.color, ai: p.ai,
      cash: cfg.start.cash, heat: 0, alive: true, hq: -1, eliminatedBy: -1, eliminatedNight: 0, bribes: 0,
    }));
    players.forEach((p, i) => {
      const [cx, cy] = corners[i];
      const [hx, hy] = cfg.map.hqPos;
      const x = cx ? W - 1 - hx : hx, y = cy ? H - 1 - hy : hy;
      const t = tiles[y * W + x];
      t.owner = i; t.goons = cfg.start.hqGoons; p.hq = t.id;
    });
    // unused HQ slots (fewer than 4 players) become tenements
    tiles.forEach(t => { if (t.type === 'hq' && t.owner === -1) { t.type = 'tenement'; t.goons = cfg.tiles.tenement.locals; } });

    const s = {
      cfg, seed, rand: r, W, H, tiles, players,
      night: 1, current: 0, over: false, winner: -1, winReason: '',
      event: 'quiet', nextEvent: 'quiet',
      events: [], stats: players.map(() => ({ hits: 0, taken: 0, raids: 0, bribes: 0, recruited: 0, peakTiles: 1, rolls: 0, upsets: 0, loots: 0, rackets: 0 })),
    };
    s.nextEvent = drawEvent(s);
    startTurn(s);
    return s;
  }

  // ---------- helpers ----------
  const tile = (s, id) => s.tiles[id];
  function neighbors(s, id) {
    const t = s.tiles[id], out = [];
    for (const [dx, dy] of DIRS) {
      const nx = t.x + dx, ny = t.y + dy;
      if (nx < 0 || ny < 0 || nx >= s.W || ny >= s.H) continue;
      out.push(ny * s.W + nx);
    }
    return out;
  }
  const passable = (s, t) => s.cfg.tiles[t.type].passable;
  const owned = (s, pid) => s.tiles.filter(t => t.owner === pid);
  // "Hold the corner": with combat.keepOne the last goon on a block never leaves it.
  // (module-level so fresh(t) keeps its one-argument signature for ui/ai)
  let KEEP1 = 0;
  const fresh = t => Math.max(0, Math.min(t.goons - t.tired, t.goons - KEEP1));

  function connectedSet(s, pid) {
    const p = s.players[pid];
    const set = new Set();
    if (!p.alive) return set;
    const q = [p.hq]; set.add(p.hq);
    while (q.length) {
      const id = q.pop();
      for (const n of neighbors(s, id)) {
        if (!set.has(n) && s.tiles[n].owner === pid) { set.add(n); q.push(n); }
      }
    }
    return set;
  }

  // One block's income. roll=true -> actually roll dice tiles (casinos); otherwise the average.
  function tileIncome(s, t, roll) {
    const tt = s.cfg.tiles[t.type];
    let v = tt.income;
    if (roll && tt.incomeDice) {
      const [n, sides, plus] = tt.incomeDice;
      v = plus; for (let i = 0; i < n; i++) v += 1 + Math.floor(s.rand() * sides);
      v = Math.max(0, v);
    }
    return t.racket ? v * s.cfg.rackets.incomeMult : v;
  }
  function incomeOf(s, pid, roll) {
    const cfg = s.cfg, ev = curEvent(s);
    const pay = cfg.economy.connectedOnly ? [...connectedSet(s, pid)].map(id => s.tiles[id]) : owned(s, pid);
    let gross = pay.reduce((sum, t) => sum + tileIncome(s, t, roll), 0);
    if (ev.incomeMult) gross = Math.floor(gross * ev.incomeMult);
    // Payroll: every block past overheadFrom costs overhead $ a night (anti-snowball)
    const n = owned(s, pid).length, e = cfg.economy;
    const payroll = e.overheadFrom ? Math.max(0, n - e.overheadFrom) * (e.overhead || 1) : 0;
    gross = Math.max(0, gross - payroll);
    const goons = owned(s, pid).reduce((sum, t) => sum + t.goons, 0);
    const upkeep = Math.floor(goons * cfg.economy.upkeepPerGoon);
    return { gross, upkeep, payroll, net: gross - upkeep, paying: pay.length };
  }

  function heatForecast(s, pid) {
    const h = s.cfg.heat;
    const p = s.players[pid];
    return { size: 0, aura: 0, decay: h.decay, delta: -h.decay, raidChance: raidChance(s, p.heat) };
  }

  const raidChance = (s, heat) => Math.max(0, Math.min(1, Math.min(heat, s.cfg.heat.max) * s.cfg.heat.raidChancePerHeat));
  const curEvent = s => s.cfg.events.find(e => e.id === s.event) || {};
  function drawEvent(s) {
    const tbl = {}; s.cfg.events.forEach(e => { tbl[e.id] = e; });
    return pickWeighted(s.rand, tbl);
  }
  const bribeCost = s => Math.round(s.cfg.heat.bribeCost * (curEvent(s).bribeMult || 1));

  function emit(s, type, data) { s.events.push(Object.assign({ type, night: s.night }, data)); }

  // ---------- turn flow ----------
  function startTurn(s) {
    const pid = s.current, p = s.players[pid];
    s.tiles.forEach(t => { if (t.owner === pid) t.tired = 0; });
    p.bribes = 0;
    const inc = incomeOf(s, pid, true);
    let bonus = 0;
    const ev = curEvent(s);
    if (ev.underdogCash) {
      const alive = s.players.filter(q => q.alive);
      const min = Math.min(...alive.map(q => owned(s, q.id).length));
      if (owned(s, pid).length === min) bonus = ev.underdogCash;
    }
    p.cash = Math.max(0, p.cash + inc.net + bonus);
    emit(s, 'turnStart', { pid, income: inc.net, bonus, cash: p.cash });
  }

  function endTurn(s) {
    if (s.over) return { ok: false, reason: 'game over' };
    const pid = s.current, p = s.players[pid], h = s.cfg.heat;
    // heat: roll for a raid on the heat you end your night with, then the nightly change
    const chance = raidChance(s, p.heat);
    if (chance > 0 && s.rand() < chance) raid(s, pid);
    const f = heatForecast(s, pid);
    p.heat = Math.max(0, Math.min(h.max, p.heat + f.delta));
    emit(s, 'turnEnd', { pid, heat: p.heat });

    // next alive player
    let next = pid;
    do {
      next = (next + 1) % s.players.length;
      if (next === 0) s.night++;
    } while (!s.players[next].alive);
    if (next <= pid) {
      // dawn: the Feds strike, then tomorrow's street event takes over
      if (curEvent(s).fedsRaid) {
        const hot = s.players.filter(q => q.alive && q.heat > 0).sort((a, b) => b.heat - a.heat)[0];
        if (hot) raid(s, hot.id, 'feds');
      }
      if (s.night > s.cfg.victory.maxNights) { finish(s, mostTurf(s), 'nightfall'); return { ok: true }; }
      s.event = s.nextEvent; s.nextEvent = drawEvent(s);
    }
    s.current = next;
    if (next <= pid) emit(s, 'nightStart', { night: s.night, event: s.event, nextEvent: s.nextEvent });
    startTurn(s);
    return { ok: true };
  }

  // What a raid would hit right now (UI shows it, AI prices it).
  function raidStackTiles(s, pid) { return owned(s, pid).sort((a, b) => b.goons - a.goons).slice(0, s.cfg.heat.raidStacks).filter(t => t.goons > 0); }
  function raidRacketTiles(s, pid) {
    return owned(s, pid).filter(t => t.racket).sort((a, b) => tileIncome(s, b) - tileIncome(s, a)).slice(0, s.cfg.heat.raidRackets || 0);
  }
  function raid(s, pid, by) {
    const h = s.cfg.heat, p = s.players[pid];
    const stacks = owned(s, pid).sort((a, b) => b.goons - a.goons).slice(0, h.raidStacks);
    const hit = [];
    stacks.forEach(t => {
      const lost = Math.ceil(t.goons / 2);
      if (lost > 0) { t.goons -= lost; t.tired = Math.min(t.tired, t.goons); hit.push({ tile: t.id, lost }); }
    });
    // ...and the cops shut down your richest rackets
    raidRacketTiles(s, pid).forEach(t => { t.racket = false; hit.push({ tile: t.id, lost: 0, racket: true }); });
    p.heat = h.raidResetTo;
    s.stats[pid].raids++;
    emit(s, 'raid', { pid, hit, by: by || 'cops' });
  }

  function addHeat(s, pid, n) {
    const p = s.players[pid];
    // n is final: previewMove already applied the event's heatMult (applying it here
    // as well made a crackdown quadruple heat instead of doubling it).
    p.heat = Math.min(s.cfg.heat.max, p.heat + n);
    emit(s, 'heat', { pid, delta: n, heat: p.heat });
  }

  // ---------- actions ----------
  function recruit(s, pid, tileId, n = 1) {
    const t = s.tiles[tileId], p = s.players[pid], cost = s.cfg.economy.recruitCost;
    if (s.over || pid !== s.current) return { ok: false, reason: 'not your turn' };
    if (!t || t.owner !== pid) return { ok: false, reason: 'not your turf' };
    n = Math.min(n, Math.floor(p.cash / cost));
    if (n < 1) return { ok: false, reason: 'not enough cash' };
    p.cash -= n * cost; t.goons += n;
    s.stats[pid].recruited += n;
    emit(s, 'recruit', { pid, tile: tileId, n, cash: p.cash });
    return { ok: true, n };
  }

  function bribe(s, pid) {
    const p = s.players[pid], h = s.cfg.heat;
    if (s.over || pid !== s.current) return { ok: false, reason: 'not your turn' };
    if (p.heat <= 0) return { ok: false, reason: 'no heat' };
    if (p.bribes >= h.bribesPerNight) return { ok: false, reason: 'already bribed tonight' };
    const cost = bribeCost(s);
    if (p.cash < cost) return { ok: false, reason: 'not enough cash' };
    p.cash -= cost; p.heat = Math.max(0, p.heat - h.bribeAmount);
    p.bribes++; s.stats[pid].bribes++;
    emit(s, 'bribe', { pid, heat: p.heat, cash: p.cash });
    return { ok: true };
  }

  function racket(s, pid, tileId) {
    const t = s.tiles[tileId], p = s.players[pid], r = s.cfg.rackets;
    if (s.over || pid !== s.current) return { ok: false, reason: 'not your turn' };
    if (!t || t.owner !== pid) return { ok: false, reason: 'not your turf' };
    if (t.racket) return { ok: false, reason: 'already a racket' };
    if (!s.cfg.tiles[t.type].income) return { ok: false, reason: 'nothing to squeeze' };
    if (p.cash < r.cost) return { ok: false, reason: 'not enough cash' };
    p.cash -= r.cost; t.racket = true; s.stats[pid].rackets++;
    emit(s, 'racket', { pid, tile: tileId, cash: p.cash });
    return { ok: true };
  }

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
    if (d.owner === pid) return { ok: true, kind: 'move', n, win: true, winP: 1, survivors: n, heat: 0 };
    const bonus = d.owner >= 0 ? (s.cfg.tiles[d.type].defenseBonus || 0) : 0;
    const power = d.goons + bonus;
    const isHQ = d.owner >= 0 && s.players[d.owner].hq === toId;
    const h = s.cfg.heat, ev = curEvent(s);
    const nearCops = neighbors(s, toId).some(id => s.tiles[id].type === 'precinct');
    const heatRaw = (d.owner === -1 ? h.takeNeutral : isHQ ? h.hitHQ : h.hitRival) + (nearCops ? h.nearPrecinct : 0);
    const heat = Math.min(h.max, Math.round(heatRaw * (ev.heatMult || 1)));
    const kind = d.owner === -1 ? 'take' : isHQ ? 'hitHQ' : 'hit';
    const atkBonus = ev.attackBonus || 0;
    const o = fightOdds(s, n, d.goons, bonus, atkBonus);
    return {
      ok: true, kind, n, power, heat, atkBonus, nearCops,
      winP: o.winP, win: o.winP >= 0.5,
      survivors: Math.round(o.expSurv), survMin: o.survMin, survMax: o.survMax, momentumP: o.momentumP,
      defenderLeft: Math.round(o.expKeep), loot: d.racket ? s.cfg.rackets.loot : 0,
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
    if (pv.heat) addHeat(s, pid, pv.heat);
    const die = s.cfg.combat.die;
    const ra = 1 + Math.floor(s.rand() * die), rd = 1 + Math.floor(s.rand() * die);
    const A = n + ra + pv.atkBonus, Dv = pv.power + rd, margin = A - Dv;
    const roll = { a: ra, d: rd, A, D: Dv, winP: pv.winP };
    s.stats[pid].rolls++;
    if (margin > 0) {
      const survivors = Math.min(n, margin);
      const momentum = margin >= s.cfg.combat.momentumMargin;
      let loot = 0;
      if (d.racket && prevOwner >= 0) { loot = s.cfg.rackets.loot; s.players[pid].cash += loot; d.racket = false; s.stats[pid].loots++; }
      d.owner = pid; d.goons = survivors; d.tired = momentum ? 0 : survivors;
      s.stats[pid].taken++;
      if (prevOwner >= 0) s.stats[pid].hits++;
      if (pv.winP < 0.5) s.stats[pid].upsets++;
      emit(s, 'capture', { pid, from: fromId, to: toId, n, prevOwner, survivors, kind: pv.kind, roll, momentum, loot });
      if (pv.kind === 'hitHQ') eliminate(s, prevOwner, pid);
    } else {
      d.goons = Math.min(d.goons, -margin);
      if (pv.winP >= 0.5 && prevOwner >= 0) s.stats[prevOwner].upsets++;
      emit(s, 'repelled', { pid, from: fromId, to: toId, n, defender: prevOwner, defenderLeft: d.goons, roll });
    }
    const n2 = owned(s, pid).length;
    if (n2 > s.stats[pid].peakTiles) s.stats[pid].peakTiles = n2;
    checkWin(s);
    return { ok: true, result: pv };
  }

  function eliminate(s, victim, killer) {
    const e = s.cfg.elimination, v = s.players[victim], k = s.players[killer];
    v.alive = false; v.eliminatedBy = killer; v.eliminatedNight = s.night;
    const flipped = [];
    s.tiles.forEach(t => {
      if (t.owner !== victim) return;
      if (e.tilesGoTo === 'captor') {
        t.owner = killer; t.goons = Math.max(KEEP1, Math.floor(t.goons * e.goonsKept)); t.tired = t.goons;
      } else {
        t.owner = -1; t.goons = s.cfg.tiles[t.type].locals || 0; t.tired = 0;
      }
      flipped.push(t.id);
    });
    // the conquered HQ becomes a normal (bonus-less) block of the killer
    const hq = s.tiles[v.hq]; hq.type = 'club';
    let cash = 0;
    if (e.takeCash) { cash = v.cash; k.cash += cash; v.cash = 0; }
    emit(s, 'eliminated', { pid: victim, by: killer, flipped, cash });
  }

  function walkableCount(s) { return s.tiles.filter(t => passable(s, t)).length; }
  function mostTurf(s) {
    let best = -1, bestN = -1, bestInc = -1;
    s.players.forEach(p => {
      if (!p.alive) return;
      const n = owned(s, p.id).length, inc = incomeOf(s, p.id).net;
      if (n > bestN || (n === bestN && inc > bestInc)) { best = p.id; bestN = n; bestInc = inc; }
    });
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
    emit(s, 'gameOver', { winner: pid, reason });
  }

  // Legal move targets from a tile (for UI highlighting and AI).
  function targetsFrom(s, pid, fromId) {
    const a = s.tiles[fromId];
    if (!a || a.owner !== pid || fresh(a) < 1) return [];
    return neighbors(s, fromId).filter(id => passable(s, s.tiles[id]));
  }

  const Engine = {
    newGame, endTurn, recruit, bribe, racket, move, previewMove, fightOdds, tileIncome,
    curEvent, raidChance, bribeCost, raidStackTiles, raidRacketTiles,
    neighbors, owned, fresh, incomeOf, heatForecast, connectedSet, targetsFrom,
    walkableCount, mostTurf, passable, rng,
    drainEvents: s => s.events.splice(0, s.events.length),
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = Engine;
  else root.Engine = Engine;
})(typeof window !== 'undefined' ? window : globalThis);
