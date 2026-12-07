#!/usr/bin/env node
// TURF balance sim: bot-vs-bot games, headless.
//   node tools/sim.js [games=200] [seed] [--p0=greedy|aggressive|cautious|turtle|dumb] [--all=cautious]
//                     [--seats=aggressive,greedy,cautious,greedy] [--difficulty=easy|normal|hard] [--d0=normal]
//                     [--override=heat.max=12,economy.recruitCost=4]
//   node tools/sim.js [games] --test     difficulty check: normal seat 0 vs 3 easy (> 32% wins), vs 3 hard (< 20%)
// 'dumb' = the design critic's naive human-like policy: grab the best income-per-cost block at even-ish odds.
const path = require('path');
const Engine = require(path.join(__dirname, '../js/engine.js'));
const AI = require(path.join(__dirname, '../js/ai.js'));
const BASE = require(path.join(__dirname, '../js/config.js'));

const args = process.argv.slice(2), flags = {}, pos = [];
for (const a of args) { const m = a.match(/^--([^=]+)(?:=(.*))?$/); if (m) flags[m[1]] = m[2] == null ? true : m[2]; else pos.push(a); }
const GAMES = +(pos[0] || 200), SEED0 = pos[1] != null ? +pos[1] : 12345;

const cfg = JSON.parse(JSON.stringify(BASE));
if (flags.override) for (const kv of flags.override.split(',')) {
  const [k, v] = kv.split('='), keys = k.split('.');
  let o = cfg; for (const kk of keys.slice(0, -1)) o = o[kk];
  o[keys[keys.length - 1]] = isNaN(+v) ? (v === 'true' ? true : v === 'false' ? false : v) : +v;
}
const seats = cfg.players.map(p => p.ai || 'greedy');
seats[0] = flags.p0 || 'greedy';
if (flags.all) seats.fill(flags.all);
if (flags.seats) flags.seats.split(',').forEach((p, i) => { seats[i] = p; });
cfg.players.forEach((p, i) => { p.ai = seats[i]; });
const N = cfg.players.length, checkNights = [5, 10, 15, 20, 25];

// Critic's dumb policy (from m2.js): best income/cost target it can "need = power+1", HQ keeps 2.
function dumbTurn(s, pid, onMove) {
  const p = s.players[pid], cost = cfg.economy.recruitCost;
  const cands = () => {
    const out = [];
    for (const t of Engine.owned(s, pid)) {
      let f = Engine.fresh(t); if (t.id === p.hq) f = Math.max(0, Math.min(f, t.goons - 2));
      for (const x of Engine.neighbors(s, t.id)) {
        const d = s.tiles[x]; if (d.owner === pid || !Engine.passable(s, d)) continue;
        const pw = d.goons + (d.owner >= 0 ? (cfg.tiles[d.type].defenseBonus || 0) : 0);
        const isHQ = d.owner >= 0 && s.players[d.owner].hq === x;
        const val = cfg.tiles[d.type].income * (d.owner >= 0 ? 2 : 1) + (isHQ ? 200 : 0), heat = d.owner < 0 ? 1 : isHQ ? 3 : 2;
        out.push({ from: t.id, to: x, f, need: pw + 1, score: val / (pw * cost + heat * 1.5 + 0.5) });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  };
  for (let k = 0; k < 60 && !s.over; k++) {
    if (p.heat >= 8 && p.bribes < cfg.heat.bribesPerNight && p.cash >= Engine.bribeCost(s)) { Engine.bribe(s, pid); continue; }
    const c = cands(), buy = Math.floor(p.cash / cost);
    const feas = c.find(o => o.f >= o.need);
    if (feas) { onMove(feas.from, feas.to); Engine.move(s, pid, feas.from, feas.to, feas.need); continue; }
    const aff = c.find(o => o.f + buy >= o.need);
    if (aff) { Engine.recruit(s, pid, aff.from, aff.need - aff.f); continue; }
    if (p.cash >= cost) Engine.recruit(s, pid, p.hq, Math.floor(p.cash / cost));
    break;
  }
  if (!s.over) Engine.endTurn(s);
}

function run(diffs) {
  const R = {
    wins: Array(N).fill(0), reasons: {}, lengths: [], nightfall: 0, firstElim: [],
    turfAt: checkNights.map(() => []), actsPerTurn: [], maxActs: 0, persWins: {}, persSeats: {},
    st: {}, cap0: Array(27).fill(0), alive0: Array(27).fill(0), gpb: [0, 0, 0], rivalHits: 0, rivalHits0: 0,
    evCap: {}, evN: {}, attacks: 0, below75: 0, upsets: 0, lead10: 0, lead10Wins: 0, t0: Date.now(),
  };
  for (let g = 0; g < GAMES; g++) {
    const s = Engine.newGame(cfg, SEED0 + g * 7919);
    s.players.forEach((p, i) => { p.difficulty = diffs[i]; });
    let acts = 0, lastNight = 0, guard = 0, lead10 = -1;
    const rec = checkNights.map(() => false), turf = id => Engine.owned(s, id).length;
    const lead = () => Math.max(...s.players.map(p => p.alive ? turf(p.id) : 0));
    const onMove = (from, to) => { const d = s.tiles[to]; if (d.owner >= 0 && d.owner !== s.current) { R.rivalHits++; if (!d.goons) R.rivalHits0++; } };
    const drain = () => Engine.drainEvents(s).forEach(e => {
      if (!e.roll) return;
      R.attacks++; if (e.roll.winP < 0.75) R.below75++;
      if ((e.type === 'capture') !== (e.roll.winP >= 0.5)) R.upsets++;
      if (e.type === 'capture' && e.pid === 0 && e.night <= 26) R.cap0[e.night]++;
      if (e.type === 'capture') R.evCap[s.event] = (R.evCap[s.event] || 0) + 1;
    });
    while (!s.over && guard++ < 100000) {
      if (s.night !== lastNight) {
        lastNight = s.night;
        const i = checkNights.indexOf(s.night - 1);   // snapshot at end of night k
        if (i >= 0) { R.turfAt[i].push(lead()); rec[i] = true; }
        if (s.night === 11) { const t = s.players.map(p => (p.alive ? turf(p.id) : -1)); lead10 = t.indexOf(Math.max(...t)); }
        if (s.players[0].alive) R.alive0[s.night]++;
        R.evN[s.event] = (R.evN[s.event] || 0) + s.players.filter(p => p.alive).length;
        for (const t of s.tiles) if (t.owner >= 0) { R.gpb[0] += t.goons; R.gpb[1]++; if (t.goons <= 1) R.gpb[2]++; }
      }
      if (seats[s.current] === 'dumb') { dumbTurn(s, s.current, onMove); drain(); acts = 0; continue; }
      const a = AI.planNext(s, s.current);
      if (a.type === 'move') onMove(a.from, a.to);
      AI.apply(s, a);
      drain();
      if (a.type === 'end') { R.actsPerTurn.push(acts); R.maxActs = Math.max(R.maxActs, acts); acts = 0; } else acts++;
    }
    for (let i = 0; i < checkNights.length; i++) if (!rec[i]) R.turfAt[i].push(lead());   // ended early: final turf
    R.wins[s.winner]++;
    R.reasons[s.winReason] = (R.reasons[s.winReason] || 0) + 1;
    if (s.winReason === 'nightfall') R.nightfall++;
    R.lengths.push(Math.min(s.night, cfg.victory.maxNights));
    const elim = s.players.filter(p => !p.alive).map(p => p.eliminatedNight);
    if (elim.length) R.firstElim.push(Math.min(...elim));
    s.stats.forEach(st => { for (const k in st) R.st[k] = (R.st[k] || 0) + st[k]; });
    seats.forEach((p, i) => { R.persSeats[p] = (R.persSeats[p] || 0) + 1; if (s.winner === i) R.persWins[p] = (R.persWins[p] || 0) + 1; });
    if (lead10 >= 0) { R.lead10++; if (lead10 === s.winner) R.lead10Wins++; }
  }
  return R;
}

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const med = a => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const pct = x => (100 * x / GAMES).toFixed(1) + '%';
const f1 = x => (isNaN(x) ? '-' : x.toFixed(1));
const share = (a, b) => (b ? (100 * a / b).toFixed(0) + '%' : '-');

function report(R, diffs) {
  const PN = GAMES * N, walk = Engine.walkableCount(Engine.newGame(cfg, SEED0)), per = k => ((R.st[k] || 0) / PN).toFixed(2);
  const capRate = (a, b) => { let c = 0, n = 0; for (let i = a; i <= b; i++) { c += R.cap0[i]; n += R.alive0[i]; } return f1(c / n); };
  console.log(`TURF sim: ${GAMES} games, seed ${SEED0}, seats [${seats.map((p, i) => p + '/' + diffs[i]).join(', ')}]${flags.override ? ', override ' + flags.override : ''} (${((Date.now() - R.t0) / 1000).toFixed(1)}s)`);
  console.log('win rate per seat:   ' + R.wins.map((w, i) => `#${i} ${seats[i]} ${pct(w)}`).join(' | '));
  console.log('win rate per pers.:  ' + Object.keys(R.persSeats).map(p => `${p} ${(100 * (R.persWins[p] || 0) / R.persSeats[p]).toFixed(1)}% of ${R.persSeats[p]}`).join(' | '));
  console.log('win reasons:         ' + Object.entries(R.reasons).map(([k, v]) => `${k} ${pct(v)}`).join(' | '));
  console.log(`game length nights:  avg ${f1(avg(R.lengths))}, median ${med(R.lengths)}   nightfall ${pct(R.nightfall)}`);
  console.log(`first elimination:   avg night ${f1(avg(R.firstElim))}, median ${med(R.firstElim)}, in ${pct(R.firstElim.length)} of games`);
  console.log(`per player per game: raids ${per('raids')}, bribes ${per('bribes')}, hits ${per('hits')}, taken ${per('taken')}, loots ${per('loots')}, rackets ${per('rackets')}`);
  console.log(`seat 0 captures/night: night 1 ${capRate(1, 1)}, nights 2-10 ${capRate(2, 10)}, nights 3-15 ${capRate(3, 15)}`);
  console.log(`board:               goons per owned block ${(R.gpb[0] / R.gpb[1]).toFixed(2)}, blocks with 0-1 goons ${share(R.gpb[2], R.gpb[1])}, rival hits on 0-goon blocks ${share(R.rivalHits0, R.rivalHits)}`);
  console.log(`dice:                attacks below 75% odds ${share(R.below75, R.attacks)}, upsets ${share(R.upsets, R.attacks)}, night-10 leader wins ${share(R.lead10Wins, R.lead10)}`);
  console.log('leader turf @night:  ' + checkNights.map((n, i) => `${n}:${f1(avg(R.turfAt[i]))}`).join('  ') + `   (walkable ${walk}, win at ${Math.ceil(walk * cfg.victory.dominance)})`);
  console.log('captures/boss/night by event: ' + Object.keys(R.evN).map(k => `${k} ${f1((R.evCap[k] || 0) / R.evN[k])}`).join('  '));
  console.log(`actions per AI turn: avg ${f1(avg(R.actsPerTurn))}, max ${R.maxActs}`);
}

if (flags.test) {
  let ok = true;
  for (const [others, cmp] of [['easy', '>'], ['hard', '<']]) {
    const diffs = cfg.players.map((p, i) => (i === 0 ? 'normal' : others));
    const R = run(diffs), w = 100 * R.wins[0] / GAMES;
    const pass = cmp === '>' ? w > 32 : w < 20;      // "clearly" = 7+ points off the fair 25%
    ok = ok && pass;
    console.log(`${pass ? 'PASS' : 'FAIL'}  normal seat 0 vs 3x ${others}: wins ${w.toFixed(1)}% (want ${cmp === '>' ? '> 32' : '< 20'}%)`);
  }
  process.exit(ok ? 0 : 1);
} else {
  const diffs = cfg.players.map((p, i) => (i === 0 && flags.d0) || flags.difficulty || 'normal');
  report(run(diffs), diffs);
}
