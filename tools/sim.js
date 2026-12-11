#!/usr/bin/env node
// TURF v4 balance sim: bot-vs-bot games, headless.
//   node tools/sim.js [games=200] [seed] [--p0=greedy|aggressive|cautious|turtle|dumb] [--all=cautious]
//                     [--seats=aggressive,greedy,cautious,greedy] [--rotate] [--difficulty=easy|normal|hard] [--d0=normal]
//                     [--override=economy.overheadFrom=12,eras.income=5/3/1/0]
//   --rotate   rotate the line-up one seat per game, so every personality plays every seat
//   --human0   seat 0 is a human slot (ai:null, played by the default AI): rivals race / name it like the player
//   --test     difficulty check: normal seat 0 vs 3 easy (> 32% wins), vs 3 hard (< 20%)
// 'dumb' = the design critic's naive policy: grab the best income-per-cost block at even-ish odds.
const path = require('path');
const Engine = require(path.join(__dirname, '../js/engine.js'));
const AI = require(path.join(__dirname, '../js/ai.js'));
const BASE = require(path.join(__dirname, '../js/config.js'));

const args = process.argv.slice(2), flags = {}, pos = [];
for (const a of args) { const m = a.match(/^--([^=]+)(?:=(.*))?$/); if (m) flags[m[1]] = m[2] == null ? true : m[2]; else pos.push(a); }
const GAMES = +(pos[0] || 200), SEED0 = flags.seed != null ? +flags.seed : pos[1] != null ? +pos[1] : 12345;

const cfg = JSON.parse(JSON.stringify(BASE));
if (flags.override) for (const kv of flags.override.split(',')) {
  const [k, v] = kv.split('='), keys = k.split('.');
  let o = cfg; for (const kk of keys.slice(0, -1)) o = o[kk];
  o[keys[keys.length - 1]] = v.includes('/') ? v.split('/').map(Number)            // arrays: eras.income=5/3/1/0
    : isNaN(+v) ? (v === 'true' ? true : v === 'false' ? false : v) : +v;
}
const lineup = cfg.players.map(p => p.ai || 'greedy');
lineup[0] = flags.p0 || 'greedy';
if (flags.all) lineup.fill(flags.all);
if (flags.seats) flags.seats.split(',').forEach((p, i) => { lineup[i] = p; });
const N = cfg.players.length;

// WO-20261211-1005-1: dumb tips the paper off whenever a strike is aimed at its HQ or its highest-income block
// and it can afford it (turn off with --override=intents.tipCost=999); WO-20261211-1101-1: also a race (a rival
// heading for an open block next to it) while it holds at most 6 blocks.
function dumbTip(s, pid) {
  const mine = Engine.owned(s, pid);
  if (!mine.length) return;
  const top = Math.max(...mine.map(t => Engine.tileIncome(s, t, false)));
  const ok = Engine.tipOffOptions(s, pid).filter(o => o.ok);
  const opt = ok.find(o => !o.race && (o.tile === s.players[pid].hq || Engine.tileIncome(s, s.tiles[o.tile], false) >= top))
    || (mine.length <= 6 && ok.find(o => o.race));       // WO-20261211-1101-1: and a race while it is small
  if (opt) Engine.tipOff(s, pid, opt.rival);
}
// Critic's dumb policy: best income/cost target it can hit with power+1, HQ keeps 2, never builds.
function dumbTurn(s, pid, count) {
  const p = s.players[pid];
  dumbTip(s, pid);
  const cands = () => {
    const out = [];
    for (const t of Engine.owned(s, pid)) {
      let f = Engine.fresh(t); if (t.id === p.hq) f = Math.max(0, Math.min(f, t.goons - 2));
      for (const x of Engine.neighbors(s, t.id)) {
        const d = s.tiles[x]; if (d.owner === pid || !Engine.passable(s, d)) continue;
        const pw = d.goons + Engine.defBonus(s, d), hq = Engine.isHQ(s, d);
        const val = cfg.tiles[d.type].income * (d.owner >= 0 ? 2 : 1) + (hq ? 200 : 0) + 0.5, risk = d.owner < 0 ? 1 : hq ? 3 : 2;
        out.push({ from: t.id, to: x, f, need: pw + 1, rc: Engine.recruitCostAt(s, t), score: val / (pw * 3 + risk * 1.5 + 0.5) });
      }
    }
    return out.sort((a, b) => b.score - a.score);
  };
  for (let k = 0; k < 60 && !s.over; k++) {
    const c = cands();
    const feas = c.find(o => o.f >= o.need);
    if (feas) { Engine.move(s, pid, feas.from, feas.to, feas.need); count(); continue; }
    const aff = c.find(o => o.f + Math.floor(p.cash / o.rc) >= o.need);
    if (aff) { Engine.recruit(s, pid, aff.from, aff.need - aff.f); count(); continue; }
    if (p.cash >= cfg.economy.recruitCost) { Engine.recruit(s, pid, p.hq, Math.floor(p.cash / cfg.economy.recruitCost)); count(); }
    break;
  }
  if (!s.over) Engine.endTurn(s);
}

const MAXN = cfg.eras.nights * cfg.eras.count, LATE = Math.round(MAXN * 2 / 3);
const BUCKETS = [[1, 2], [3, 4], [5, 8], [9, 16], [17, 24]].filter(([a]) => a <= MAXN).map(([a, z]) => [a, Math.min(z, MAXN)]);
function run(diffs) {
  const R = {
    wins: Array(N).fill(0), reasons: {}, lengths: [], persWins: {}, persSeats: {}, st: {}, builds: {},
    contact: [], capR: BUCKETS.map(() => [0, 0]), winPts: [], margin: [], notEra1: 0, era1: 0,
    contracts: 0, era1Contract: 0, intents: 0, intentRes: {}, intentKinds: {}, persWhy: {}, firstOn0: [], tipped: 0, tipDone: 0, tipFail: 0, firstTip0: [], tipWhy: {}, tipRows: 0, tipModes: {}, hqFalls: 0, elims: 0, acts: [], dumbActs: [], paintAfter16: 0, t0: Date.now(),
  };
  for (let g = 0; g < GAMES; g++) {
    const rot = flags.rotate ? g % N : 0;
    const seats = lineup.map((_, i) => lineup[(i + rot) % N]);
    const c = JSON.parse(JSON.stringify(cfg)); c.players.forEach((p, i) => { p.ai = seats[i]; });
    if (flags.human0) c.players[0].ai = null;          // seat 0 = a human slot (rivals race it, Easy names it); played by the AI
    const s = Engine.newGame(c, SEED0 + g * 7919);
    s.players.forEach((p, i) => { p.difficulty = diffs[i]; });
    let acts = 0, guard = 0, contact = 0, era1Lead = -1, e1c = 0;
    const drain = () => Engine.drainEvents(s).forEach(e => {
      if (e.type === 'capture') { const b = BUCKETS.findIndex(([a, z]) => e.night >= a && e.night <= z); if (b >= 0) { R.capR[b][1]++; if (e.prevOwner >= 0) R.capR[b][0]++; } }
      if (e.type === 'build') R.builds[e.kind] = (R.builds[e.kind] || 0) + 1;
      if (e.type === 'contract' && e.pid >= 0) R.contracts++;
      if (e.type === 'hqFall') R.hqFalls++;
      if (e.type === 'nightStart' && e.era === 0 && e.contract >= 0) e1c = 1;
      if (e.type === 'eliminated') R.elims++;
      if (e.type === 'intent' && e.tipped) { R.tipped++; const m = e.mode || 'redirect'; R.tipModes[m] = (R.tipModes[m] || 0) + 1; }
      else if (e.type === 'intent') {
        R.intents++; R.intentKinds[e.reason] = (R.intentKinds[e.reason] || 0) + 1;
        const w = R.persWhy[seats[e.pid]] = R.persWhy[seats[e.pid]] || { n: 0 }; w.n++; w[e.reason] = (w[e.reason] || 0) + 1;
      }
      if (e.type === 'intentResult') { R.intentRes[e.status] = (R.intentRes[e.status] || 0) + 1; if (e.tipped) { if (e.status === 'done') R.tipDone++; else R.tipFail++; } }
      if (e.type === 'era' && e.era === 0) { const st = e.standings.filter(x => x.turf != null); era1Lead = st.sort((a, b) => b.turf - a.turf)[0].pid; }
    });
    const touching = () => s.tiles.some(t => t.owner >= 0 && Engine.neighbors(s, t.id).some(n => s.tiles[n].owner >= 0 && s.tiles[n].owner !== t.owner));
    let seenNight = 0, first0 = 0, seen0 = 0, firstTip = 0;
    // WO-20261211-1101-1: at seat 0's dawn, every strike or race on seat 0 and what Engine.tipOffOptions says about it
    const tipDawn = () => {
      const rows = Engine.tipOffOptions(s, 0), byRival = {};
      rows.forEach(o => { byRival[o.rival] = o; });
      for (const it of Object.values(s.intents)) {
        if (it.pid === 0 || it.status !== 'open') continue;
        const t = s.tiles[it.tile];
        if (!(t.owner === 0 || (t.owner < 0 && Engine.neighbors(s, t.id).some(n => s.tiles[n].owner === 0)))) continue;
        const o = byRival[it.pid], why = !o ? 'race not tippable' : o.ok ? 'legal (' + (o.mode || 'redirect') + ')' : o.reason;
        R.tipRows++; R.tipWhy[why] = (R.tipWhy[why] || 0) + 1;
      }
      if (!firstTip && rows.some(o => o.ok)) firstTip = s.night;
    };
    // first night seat 0 is named (an intent on its block) or raced (an intent on an open block bordering it), seen at dawn
    const on0 = () => Object.values(s.intents).some(it => { const t = s.tiles[it.tile]; if (it.pid === 0) return false;
      return t.owner === 0 || (t.owner < 0 && Engine.neighbors(s, t.id).some(n => s.tiles[n].owner === 0)); });
    while (!s.over && guard++ < 100000) {
      if (s.night !== seenNight) { seenNight = s.night; if (!first0 && s.players[0].alive && on0()) first0 = s.night; }
      if (!contact && touching()) contact = s.night;
      if (s.current === 0 && seen0 !== s.night && s.players[0].alive && !s.over) { seen0 = s.night; tipDawn(); }
      if (seats[s.current] === 'dumb') { let k = 0; dumbTurn(s, s.current, () => k++); R.dumbActs.push(k); drain(); continue; }
      const a = AI.planNext(s, s.current);
      AI.apply(s, a);
      drain();
      if (a.type === 'end') { R.acts.push(acts); acts = 0; } else acts++;
    }
    R.contact.push(contact || MAXN + 1);
    R.firstOn0.push(first0 || MAXN + 1);
    R.firstTip0.push(firstTip || MAXN + 1);
    R.era1Contract += e1c;
    R.wins[s.winner]++;
    R.reasons[s.winReason] = (R.reasons[s.winReason] || 0) + 1;
    R.lengths.push(Math.min(s.night, Engine.maxNights(s)));
    if (s.winReason === 'owns the city' && s.night > LATE) R.paintAfter16++;
    const pts = s.players.map(p => p.points).sort((a, b) => b - a);
    R.winPts.push(s.players[s.winner].points); R.margin.push(s.players[s.winner].points - (pts[0] === s.players[s.winner].points ? pts[1] : pts[0]));
    if (era1Lead >= 0) { R.era1++; if (era1Lead !== s.winner) R.notEra1++; }
    s.stats.forEach(st => { for (const k in st) R.st[k] = (R.st[k] || 0) + st[k]; });
    seats.forEach((p, i) => { R.persSeats[p] = (R.persSeats[p] || 0) + 1; if (s.winner === i) R.persWins[p] = (R.persWins[p] || 0) + 1; });
  }
  return R;
}

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN;
const med = a => { if (!a.length) return NaN; const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const pct = x => (100 * x / GAMES).toFixed(1) + '%';
const f1 = x => (isNaN(x) ? '-' : x.toFixed(1));
const share = (a, b) => (b ? (100 * a / b).toFixed(0) + '%' : '-');

function report(R, diffs) {
  const PN = GAMES * N, per = k => ((R.st[k] || 0) / PN).toFixed(2);
  console.log(`TURF v4 sim: ${GAMES} games, seed ${SEED0}, seats [${lineup.map((p, i) => p + '/' + diffs[i]).join(', ')}]${flags.rotate ? ' rotated' : ''}${flags.override ? ', override ' + flags.override : ''} (${((Date.now() - R.t0) / 1000).toFixed(1)}s)`);
  console.log('win rate per seat:   ' + R.wins.map((w, i) => `#${i} ${flags.rotate ? '' : lineup[i] + ' '}${pct(w)}`).join(' | '));
  console.log('win rate per pers.:  ' + Object.keys(R.persSeats).map(p => `${p} ${(100 * (R.persWins[p] || 0) / R.persSeats[p]).toFixed(1)}% of ${R.persSeats[p]}`).join(' | '));
  console.log('win reasons:         ' + Object.entries(R.reasons).map(([k, v]) => `${k} ${pct(v)}`).join(' | ') + `   (painted after night ${LATE}: ${pct(R.paintAfter16)})`);
  console.log(`game length nights:  avg ${f1(avg(R.lengths))}, median ${med(R.lengths)}   points: winner avg ${f1(avg(R.winPts))}, lead over 2nd avg ${f1(avg(R.margin))}`);
  console.log(`first rival contact: median night ${med(R.contact)}, avg ${f1(avg(R.contact))}   rival share of captures by nights ` + BUCKETS.map(([a, z], i) => `${a}-${z}:${share(R.capR[i][0], R.capR[i][1])}`).join(' '));
  console.log(`per player per game: hits ${per('hits')}, taken ${per('taken')}, loots ${per('loots')}, contracts ${per('contracts')}, HQs taken ${per('hqTaken')}`);
  console.log('builds per player:   ' + Object.entries(R.builds).map(([k, v]) => `${k} ${(v / PN).toFixed(2)}`).join(', ') + `   per game: contracts paid ${(R.contracts / GAMES).toFixed(1)}, HQ falls ${(R.hqFalls / GAMES).toFixed(1)}, eliminations ${(R.elims / GAMES).toFixed(2)}`);
  console.log(`winner was not the era-1 turf leader: ${share(R.notEra1, R.era1)}   games with a contract in era 1: ${pct(R.era1Contract)}`);
  const IR = R.intentRes, att = (IR.done || 0) + (IR.failed || 0);
  console.log(`intents: ${(R.intents / GAMES).toFixed(1)} per game   attempted ${share(att, R.intents)}   succeeded ${share(IR.done || 0, R.intents)} (${share(IR.done || 0, att)} of attempts)   dropped ${share(IR.dropped || 0, R.intents)}   why: ` + Object.entries(R.intentKinds).map(([k, v]) => `${k} ${share(v, R.intents)}`).join(' '));
  console.log('intent why per pers.: ' + Object.entries(R.persWhy).map(([p, w]) => p + ' ' + Object.keys(w).filter(k => k !== 'n').sort()
    .map(k => `${k} ${share(w[k], w.n)}`).join(' ')).join(' | '));
  const W = R.persWhy, sig = (p, ks) => W[p] ? share(ks.reduce((a, k) => a + (W[p][k] || 0), 0), W[p].n) : '-';
  console.log(`personality tells:   aggressive hq+leader ${sig('aggressive', ['hq', 'leader'])} (want >= 50%) | greedy income ${sig('greedy', ['income'])} (>= 55%) | cautious threat+contract ${sig('cautious', ['threat', 'contract'])} (>= 50%)`);
  const f0 = [...R.firstOn0].sort((a, b) => a - b), q = x => f0[Math.floor(f0.length * x)];
  console.log(`seat 0 first named or raced: median night ${med(R.firstOn0)} (p25 ${q(0.25)}, p75 ${q(0.75)}), by night 2 in ${pct(R.firstOn0.filter(n => n <= 2).length)} of games   (night ${MAXN + 1} = never)`);
  const ft = [...R.firstTip0].sort((a, b) => a - b), fq = x => ft[Math.floor(ft.length * x)];
  console.log(`seat 0 first legal tip: median night ${med(R.firstTip0)} (p25 ${fq(0.25)}, p75 ${fq(0.75)}), never in ${pct(R.firstTip0.filter(n => n > MAXN).length)}   ` +
    `at dawn, of ${R.tipRows} strikes+races on seat 0: ` + Object.entries(R.tipWhy).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${share(v, R.tipRows)}`).join(' | '));
  if (R.tipped || (R.st.tipOffs || 0)) console.log(`tip-offs: ${(R.tipped / GAMES).toFixed(2)} per game (` + Object.entries(R.tipModes).map(([k, v]) => `${k} ${share(v, R.tipped)}`).join(' ') + `)   tipped strikes that hit their new target ${share(R.tipDone, R.tipped)} (failed/dropped ${share(R.tipFail, R.tipped)})   called it (strikes on a boss that held) ${per('calledIt')} per player`);
  console.log(`actions per AI turn: avg ${f1(avg(R.acts))}, max ${Math.max(0, ...R.acts)}` + (R.dumbActs.length ? `   per dumb (human-like) turn: avg ${f1(avg(R.dumbActs))}` : ''));
}

if (flags.test) {
  let ok = true;
  for (const [others, cmp] of [['easy', '>'], ['hard', '<']]) {
    const R = run(cfg.players.map((p, i) => (i === 0 ? 'normal' : others))), w = 100 * R.wins[0] / GAMES;
    const pass = cmp === '>' ? w > 32 : w < 20;
    ok = ok && pass;
    console.log(`${pass ? 'PASS' : 'FAIL'}  normal seat 0 vs 3x ${others}: wins ${w.toFixed(1)}% (want ${cmp === '>' ? '> 32' : '< 20'}%)`);
  }
  process.exit(ok ? 0 : 1);
} else {
  const diffs = cfg.players.map((p, i) => (i === 0 && flags.d0) || flags.difficulty || 'normal');
  report(run(diffs), diffs);
}
