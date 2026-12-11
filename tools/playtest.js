#!/usr/bin/env node
// =====================================================================
//  TURF playtest bot — plays the real game in headless Chromium through
//  real mouse clicks and key presses, and saves screenshots + a log.
//  Meant for UX review: what does a player actually SEE at each moment?
//
//    node tools/playtest.js [--out=DIR] [--nights=6] [--seed=42]
//                           [--diff=normal] [--w=1366] [--h=768] [--fresh]
//                           [--profile=grabber|newbie|builder|reader] [--every] [--noskip]
//  --every   also screenshot the start of every night (catches HQ falls, era cards)
//  --noskip  watch the rivals' nights at normal speed (default for reader) so rivalMs means something
//  --touch   play like a phone: touch-enabled mobile context, taps only (no keyboard,
//            no right-click): tap a block, tap a target twice, tap panel buttons
//
//  Profiles (how the bot plays — different people, different screens):
//    grabber  hires on the front line, attacks anything >= 55%
//    newbie   timid: only attacks >= 80%, hires one goon at a time
//    builder  economy first: builds rackets inside its turf
//    reader   reads the paper: tips off when it can, stacks goons on any of its blocks a rival names,
//             never draws goons out of a named block, attacks only >= 70%
//
//  Always screenshotted when they show up: a CALLED IT / SCARED OFF stamp and an HQ-falls banner
//  (with a check for elements past the viewport edge). log.json also has rivalMs (how long each
//  night's rival phase took, skipped or not) and intents (who, block, outcome) per night.
//
//  --nights=12 plays a full match: when the game ends the bot stops on the end card and saves NN-endcard.png
//  (log.endCard: title, result line, whether it is on screen). Each night in log.json carries tipOffer: the
//  rows of Engine.tipOffOptions(S, 0) as given, plus rivalName and block (display name). The reader tips through
//  the visible Tip off button (on a phone: tap the paper ticker open first); the engine is a logged fallback
//  (tipOffs[].via 'engine-fallback' + why).
//  --fresh   wipe localStorage first (a true first-time player)
//  Output: DIR/NN-name.png screenshots and DIR/log.json (per-night state,
//  console errors, what the bot did). Default DIR: /tmp/turf-playtest.
//  Needs Playwright with Chromium (preinstalled in the cloud sandbox).
// =====================================================================
'use strict';
const path = require('path'), fs = require('fs');
const { chromium } = require('playwright');

const arg = (k, d) => { const a = process.argv.find(x => x.startsWith('--' + k + '=')); return a ? a.split('=')[1] : (process.argv.includes('--' + k) ? true : d); };
const OUT = path.resolve(arg('out', '/tmp/turf-playtest'));
const NIGHTS = +arg('nights', 6), SEED = arg('seed', '42'), DIFF = arg('diff', null); // no --diff: keep what the start card preselects (Easy on a first game)
const W = +arg('w', 1366), H = +arg('h', 768), TOUCH = !!arg('touch', false);
const PROFILES = {
  grabber: { minWin: 0.55, hireBig: 20, hireMin: 8, build: null },
  newbie:  { minWin: 0.80, hireBig: 999, hireMin: 10, build: null },
  builder: { minWin: 0.65, hireBig: 30, hireMin: 14, build: ['k'] },
  reader:  { minWin: 0.70, hireBig: 15, hireMin: 3, build: null, reader: true, noskip: true },
};
const PROF_NAME = arg('profile', 'grabber'), PROF = PROFILES[PROF_NAME] || PROFILES.grabber;
const NOSKIP = !!arg('noskip', false) || !!PROF.noskip;
const INDEX = 'file://' + path.resolve(__dirname, '..', 'index.html') + '?seed=' + SEED; // the start card's main button plays ?seed=

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.readdirSync(OUT).filter(f => f.endsWith('.png')).forEach(f => fs.unlinkSync(path.join(OUT, f)));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, hasTouch: TOUCH, isMobile: TOUCH });
  const log = { profile: PROF_NAME, seed: SEED, difficulty: DIFF, viewport: [W, H], touch: TOUCH, skip: !NOSKIP, errors: [], nights: [], shots: [], rivalMs: [], intents: [], tipOffs: [] };
  // in-page watcher (every page load): times each rival phase, keeps each night's intents with their final status,
  // and queues the payoff moments (stamp, HQ-falls banner) so the loop below can screenshot them while they show
  await page.addInitScript(() => {
    const W = window.__pt = { rival: [], intents: [], moments: [], t0: 0, its: null, seenEl: new WeakSet() };
    const nameOf = (S, id) => { const t = S.tiles[id]; if (!t) return '?'; return t.name || ((S.cfg.tiles[t.type] || {}).label || t.type) + ' #' + id; };
    const keep = (S, its) => Object.keys(its).forEach(k => { const it = its[k]; W.intents.push({ night: it.night != null ? it.night : W.itsNight, who: (S.players[it.pid] || {}).name, pid: it.pid, block: nameOf(S, it.tile), tile: it.tile, kind: it.kind, owner: it.owner, status: it.status, tipped: it.tipped ? it.from : undefined }); });
    W.flush = () => { const S = window.TurfUI.state; if (W.its && W.itsS === S) keep(S, W.its); W.its = null; };
    setInterval(() => {
      const U = window.TurfUI, S = U && U.state; if (!S) return;
      if (U.aiBusy && !W.t0) { W.t0 = performance.now(); W.night = S.night; }
      if (!U.aiBusy && W.t0) { W.rival.push({ night: W.night, ms: Math.round(performance.now() - W.t0) }); W.t0 = 0; }
      if (S.intents !== W.its) { if (W.its && W.itsS === S) keep(S, W.its); W.its = S.intents; W.itsS = S; W.itsNight = S.night; }
      document.querySelectorAll('.fx-stamp, .fx-banner.go').forEach(el => {
        if (W.seenEl.has(el) && !el.classList.contains('fx-banner')) return;
        const txt = el.innerText.replace(/\s+/g, ' ').trim();
        if (+getComputedStyle(el).opacity < 0.6) return;
        if (el.classList.contains('fx-banner')) { if (!/HQ FALLS|FINISHED/.test(txt) || W.lastBanner === txt + S.night) return; W.lastBanner = txt + S.night; }
        W.seenEl.add(el); W.moments.push({ kind: el.classList.contains('fx-stamp') ? 'stamp' : 'banner', text: txt, night: S.night });
      });
    }, 30);
  });
  // visible elements past the left/right edge of the viewport (SVG innards skipped: the map clips itself)
  const offscreen = () => page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => {
    if (el.ownerSVGElement) return false;
    const cs = getComputedStyle(el); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity < 0.1) return false;
    if (el.closest('.hidden, .fx-confetti')) return false;
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) return false;
    let L = r.left, R = r.right; // what an overflow-clipping ancestor leaves visible
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p); if (ps.overflowX === 'visible') continue;
      const pr = p.getBoundingClientRect(); L = Math.max(L, pr.left); R = Math.min(R, pr.right);
    }
    return R > L && (L < -1 || R > innerWidth + 1);
  }).map(el => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) + ' ' + Math.round(el.getBoundingClientRect().left) + '..' + Math.round(el.getBoundingClientRect().right)));
  const moments = async () => {
    const m = await page.evaluate(() => window.__pt ? window.__pt.moments.splice(0) : []);
    for (const x of m) {
      const name = x.kind === 'stamp' ? x.text.replace(/^THE NIGHT EDITION /i, '').split(' ').slice(0, 2).join('-').toLowerCase().replace(/[^a-z-]/g, '') : 'hq-falls';
      const f = `${String(++n).padStart(2, '0')}-${name}-n${x.night}.png`;
      await page.screenshot({ path: path.join(OUT, f) });
      const off = await offscreen();
      log.shots.push({ file: f, note: x.text, offscreen: off });
      log.moments = (log.moments || []).concat([{ ...x, file: f, offscreen: off.length }]);
    }
  };
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()); });
  let n = 0;
  const shot = async (name, note) => {
    const f = `${String(++n).padStart(2, '0')}-${name}.png`;
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, f) });
    log.shots.push({ file: f, note: note || '' });
  };
  const endCardOpen = () => page.evaluate(() => !document.getElementById('overlay').classList.contains('hidden') && document.getElementById('card').classList.contains('over'));
  const overlayOpen = () => page.evaluate(() => !document.getElementById('overlay').classList.contains('hidden'));
  // --touch: every input is a tap on the screen; otherwise mouse clicks and keys
  const tapAt = async (x, y) => { await page.touchscreen.tap(x, y); await page.waitForTimeout(60); };
  const tapSel = async css => {
    const el = await page.$(css); if (!el || !(await el.isVisible())) return false;
    const b = await el.boundingBox(); if (!b) return false;
    await tapAt(b.x + b.width / 2, b.y + b.height / 2); return true;
  };
  const press = sel => TOUCH ? tapSel(sel) : page.click(sel);
  const hire = big => TOUCH ? tapSel(big ? '#hire5' : '#hire1') : page.keyboard.press(big ? 'Shift+R' : 'r');
  const build = kind => TOUCH ? tapSel(`#bizRow [data-kind="${kind === 'k' ? 'racket' : kind}"]`) : page.keyboard.press(kind);
  const endNight = () => TOUCH ? tapSel('#endBtn') : page.keyboard.press('Space');
  const deselect = async () => {
    if (!TOUCH) return page.keyboard.press('Escape');
    const id = await page.evaluate(() => TurfUI.sel);
    if (id >= 0) { const p = await page.evaluate(i => TurfUI.point(i), id); await tapAt(p.x, p.y); } // tapping your selected block lets go of it
  };

  if (arg('fresh', false)) { await page.goto(INDEX); await page.evaluate(() => localStorage.clear()); }
  await page.goto(INDEX);
  await page.waitForTimeout(500);
  await shot('start', 'start card, as a first-time player sees it');

  // difficulty + seed, then start
  if (DIFF) { const diffBtn = await page.$(`[data-diff="${DIFF}"]`); if (diffBtn) await diffBtn.click(); }
  await press('#ovGo');
  await page.waitForTimeout(600);
  await shot('night1', 'first look at the board, nothing selected');
  log.svgBox = await page.evaluate(() => { const r = document.getElementById('city').getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), rotated: !!TurfUI.rotated }; });

  const moveBtn = await page.evaluate(() => (window.TurfUI && TurfUI.moveButton) || 'left');
  let armed = -1; // touch: the target the bot already tapped once
  const clickTile = async (id, button) => {
    const p = await page.evaluate(i => TurfUI.point(i), id);
    if (TOUCH) { // touch: tap your block to select (a tap on the selected one lets go); tap a target once for the odds, again to commit
      if (button === moveBtn && button !== 'left' && await page.evaluate(i => TurfUI.state.tiles[i].owner === 0, id)) { await tapAt(p.x, p.y); armed = -1; return; } // your own block: one tap moves
      if (button === moveBtn && button !== 'left') { if (armed !== id) { await tapAt(p.x, p.y); await page.waitForTimeout(120); } await tapAt(p.x, p.y); armed = -1; return; }
      if (await page.evaluate(() => TurfUI.sel) !== id) await tapAt(p.x, p.y);
      armed = -1; return;
    }
    await page.mouse.move(p.x, p.y);
    await page.waitForTimeout(60);
    await page.mouse.click(p.x, p.y, { button: button || 'left' });
  };
  const hoverTile = async id => { const p = await page.evaluate(i => TurfUI.point(i), id); if (TOUCH) { await tapAt(p.x, p.y); armed = id; } else await page.mouse.move(p.x, p.y); }; // touch: the first tap on a target shows the odds

  // pick this night's attacks: best odds first, only decent ones
  const plan = (keep = []) => page.evaluate(keep => {
    const S = TurfUI.state, out = [];
    Engine.owned(S, 0).forEach(t => {
      if (Engine.fresh(t) <= 0 || keep.includes(t.id)) return;
      Engine.targetsFrom(S, 0, t.id).forEach(to => {
        const n = Engine.fresh(t), pv = Engine.previewMove(S, 0, t.id, to, n);
        if (pv.ok && pv.kind !== 'move') out.push({ from: t.id, to, winP: pv.winP, kind: pv.kind });
      });
    });
    return out.sort((a, b) => b.winP - a.winP)[0] || null;
  }, keep);
  // the blocks of ours the paper names tonight (open intents)
  const named = () => page.evaluate(() => { const S = TurfUI.state; return Object.values(S.intents || {}).filter(it => it.status === 'open' && S.tiles[it.tile].owner === 0).map(it => it.tile); });
  const snapshot = () => page.evaluate(() => {
    const S = TurfUI.state, p = S.players[0];
    return { night: S.night, cash: p.cash, blocks: Engine.owned(S, 0).length, points: p.points, event: S.event, nextEvent: S.nextEvent, over: S.over,
      rivals: S.players.slice(1).map(q => ({ name: q.name, blocks: Engine.owned(S, q.id).length, points: q.points })) };
  });

  for (let night = 1; night <= NIGHTS; night++) {
    // wait for our turn (AI nights run between), clearing era / game-over cards
    for (let i = 0; i < 400; i++) {
      if (await endCardOpen()) break;
      if (await overlayOpen()) { await shot('overlay-n' + night, 'a card popped up'); await press('#ovGo'); await page.waitForTimeout(300); }
      if (await page.evaluate(() => TurfUI.myTurn || TurfUI.state.over)) break;
      await moments();
      if (!NOSKIP && await page.isVisible('#skipBtn')) await press('#skipBtn').catch(() => {});
      await page.waitForTimeout(NOSKIP ? 60 : 150);
    }
    if (await page.evaluate(() => TurfUI.state.over)) break;
    for (let i = 0; i < 9; i++) { await moments(); await page.waitForTimeout(100); } // era cards open ~0.7 s after the rivals finish
    if (await overlayOpen() && !(await endCardOpen())) { await shot('overlay-n' + night, 'a card popped up'); await press('#ovGo'); await page.waitForTimeout(300); }
    if (await page.evaluate(() => TurfUI.state.over)) break;
    if (arg('every', false)) await shot('start-n' + night, 'start of night ' + night);
    const acts = [];
    const st0 = await snapshot();
    const hint = await page.evaluate(() => { const h = document.getElementById('hint'); return h ? h.innerText.trim() : ''; }); // the coach / hint line at the start of the night, for key-name greps
    // what the paper offers tonight, straight from the engine (all its fields, plus the block's display name)
    const tipOffer = await page.evaluate(() => { const S = TurfUI.state; if (typeof Engine.tipOffOptions !== 'function') return null;
      return [].concat(Engine.tipOffOptions(S, 0) || []).map(o => ({ ...o, rival: o.rival, rivalName: (S.players[o.rival] || {}).name, block: o.tile != null && S.tiles[o.tile] ? (S.tiles[o.tile].name || '#' + o.tile) : undefined })); }) || [];
    let keep = [];
    if (PROF.reader) {
      // 1. tip off the paper through the visible Tip off button (WO-20261211-1101-5). On a phone the paper sits behind
      //    the one-line #news ticker: tap it open, tap the button, tap the masthead to fold it again.
      //    The engine call is only a fallback, logged as via:'engine-fallback' with the reason the button failed.
      const want = tipOffer.find(o => o.ok);
      if (want) {
        const tipsDone = () => page.evaluate(() => TurfUI.state.stats[0].tipOffs || 0), t0 = await tipsDone();
        const sel = `#news .tipBtn[data-rival="${want.rival}"]:not([disabled]):visible`; // :visible skips the hidden ticker copy (WO-20261211-1204-4)
        let why = null, opened = false;
        if (!(await page.isVisible(sel)) && await page.isVisible('#news .ticker:visible')) { await press('#news .ticker'); opened = true; await page.waitForTimeout(250); }
        if (!(await page.isVisible(sel))) why = (await page.$('#news .tipBtn')) ? 'tip button not visible' : 'no tip button in the paper';
        else {
          if (TOUCH) { if (!(await tapSel(sel))) why = 'tap on tip button missed'; } else await page.click(sel);
          await page.waitForTimeout(300);
          if (!why && await tipsDone() <= t0) why = 'button pressed but no tip-off registered';
        }
        if (!why) {
          const r = await page.evaluate(rv => { const S = TurfUI.state, it = S.intents[rv]; return { rival: S.players[rv].name, tile: it && it.from, to: it && it.tile }; }, want.rival);
          log.tipOffs.push({ night, via: opened ? 'ticker+button' : 'button', ok: true, ...r });
          acts.push(`tip-off (${opened ? 'ticker+' : ''}button) ${r.rival} ${r.tile} -> ${r.to}`);
          if (!log.shots.some(x => x.file.includes('tipoff'))) await shot('tipoff', 'after tipping off the paper (button)');
        } else {
          const r = await page.evaluate(rv => { const S = TurfUI.state, res = Engine.tipOff(S, 0, rv); TurfUI.render(); return { ok: !!(res && res.ok), rival: S.players[rv].name, tile: res && res.from, to: res && res.tile, res: res && res.reason }; }, want.rival);
          log.tipOffs.push({ night, via: 'engine-fallback', why, ...r });
          acts.push(`tip-off ENGINE-FALLBACK (${why})`);
        }
        if (await page.evaluate(() => document.getElementById('news').classList.contains('open')) && await page.isVisible('#news .mast')) { await press('#news .mast'); await page.waitForTimeout(150); }
      }
      // 2. stack goons on every block of ours the paper names: walk fresh goons in from next door (one tap on a phone), then hire there
      keep = await named();
      for (const id of keep) {
        const srcs = await page.evaluate(([id, keep]) => { const S = TurfUI.state; return Engine.neighbors(S, id).filter(n => { const t = S.tiles[n]; return t.owner === 0 && Engine.fresh(t) > 0 && !keep.includes(n) && !Engine.isHQ(S, t); }); }, [id, keep]);
        for (const from of srcs) {
          const g0 = await page.evaluate(i => TurfUI.state.tiles[i].goons, id);
          await clickTile(from, 'left'); await clickTile(id, moveBtn); await page.waitForTimeout(200);
          const g1 = await page.evaluate(i => TurfUI.state.tiles[i].goons, id);
          acts.push(`reinforce ${from}->${id} ${g1 > g0 ? '+' + (g1 - g0) : 'FAILED'}`);
          if (g1 <= g0) log.ownMoveFailed = (log.ownMoveFailed || 0) + 1;
          await deselect();
        }
        await clickTile(id, 'left');
        for (let k = 0; k < 6; k++) { const c = (await snapshot()).cash; if (c >= PROF.hireBig) await hire(true); else if (c >= PROF.hireMin) await hire(false); else break; await page.waitForTimeout(80); }
        acts.push('stack at ' + id);
        if (!log.shots.some(x => x.file.includes('stacked'))) await shot('stacked', 'goons stacked on a block the paper names');
        await deselect();
      }
    }
    // builder: put a business on an interior block (no enemy next door)
    if (PROF.build) {
      const inner = await page.evaluate(() => {
        const S = TurfUI.state;
        const t = Engine.owned(S, 0).find(t => !t.biz && !Engine.isHQ(S, t) && Engine.neighbors(S, t.id).every(n => S.tiles[n].owner === 0 || S.tiles[n].owner < 0 && !Engine.passable(S, S.tiles[n])));
        return t ? t.id : null;
      });
      if (inner != null && st0.cash >= 12) {
        await clickTile(inner, 'left');
        await build(PROF.build[night % PROF.build.length]);
        acts.push('build at ' + inner);
        if (!log.shots.some(x => x.file.includes('built'))) await shot('built', 'after building a business');
        await deselect();
      }
    }
    // hire with spare cash on the frontline block facing the softest target
    const front = await page.evaluate(() => {
      const S = TurfUI.state; let best = null;
      Engine.owned(S, 0).forEach(t => Engine.neighbors(S, t.id).forEach(to => {
        const d = S.tiles[to]; if (d.owner === 0 || !Engine.passable(S, d)) return;
        const v = d.goons + Engine.defBonus(S, d) - (d.owner < 0 ? 1 : 0);
        if (!best || v < best.v) best = { id: t.id, v };
      }));
      return best && best.id;
    });
    if (front != null) {
      await clickTile(front, 'left');
      for (let k = 0; k < 8; k++) {
        const c = (await snapshot()).cash;
        if (c >= PROF.hireBig) await hire(true); else if (c >= PROF.hireMin) await hire(false); else break;
        await page.waitForTimeout(80);
      }
      acts.push('hire at ' + front);
      if (night === 2) await shot('hired', 'after hiring goons on a frontline block');
      await deselect();
    }
    for (let k = 0; k < 6; k++) {
      const a = await plan(keep);
      if (!a || a.winP < PROF.minWin) break;
      await clickTile(a.from, 'left');
      if (night === 1 && k === 0) await shot('selected', 'own block selected: targets glow, send panel shows');
      await hoverTile(a.to);
      if (night === 1 && k === 0) await shot('hover-target', 'hovering a target: the odds tooltip');
      await clickTile(a.to, moveBtn);
      acts.push(`${a.kind} ${a.from}->${a.to} @${Math.round(a.winP * 100)}%`);
      await page.waitForTimeout(250);
      await moments();
      if (night === 1 && k === 0) await shot('after-fight', 'right after the first fight');
    }
    // spend leftover cash on goons at a frontline block
    const st = await snapshot();
    if (st.cash >= 6) { const id = await page.evaluate(() => TurfUI.sel); if (id >= 0) { await hire(false); acts.push('hire'); } }
    if (night <= 3 || night === NIGHTS) await shot('end-of-night' + night, 'before pressing End Night');
    log.nights.push({ ...(await snapshot()), hint, tipOffer, actions: acts });
    await deselect();
    await endNight();
    await page.waitForTimeout(300);
    if (night === 1) await shot('rivals-moving', 'rivals take their turns');
  }
  for (let i = 0; i < 600 && await page.evaluate(() => TurfUI.aiBusy); i++) { await moments(); if (!NOSKIP && await page.isVisible('#skipBtn')) await press('#skipBtn').catch(() => {}); await page.waitForTimeout(100); } // let the last rival phase finish
  await moments();
  // game over: wait for the end card (it opens 0.9-2.2 s after the last move) and keep it as NN-endcard.png
  if (await page.evaluate(() => TurfUI.state.over)) {
    for (let i = 0; i < 60 && !(await endCardOpen()); i++) { await moments(); await page.waitForTimeout(100); }
    if (await endCardOpen()) {
      await page.waitForTimeout(400); // let the card's entrance animation settle
      log.endCard = await page.evaluate(() => { const c = document.getElementById('card'), r = c.querySelector('.result span'), h = c.querySelector('h2');
        return { title: h ? h.innerText.trim() : '', result: r ? r.innerText.trim() : '', resultVisible: !!(r && r.getBoundingClientRect().height && r.getBoundingClientRect().bottom <= innerHeight && r.getBoundingClientRect().top >= 0) }; });
      await shot('endcard', 'the end card: ' + log.endCard.result);
      log.endCard.file = log.shots[log.shots.length - 1].file; log.endCard.offscreen = await offscreen();
    } else log.endCard = { missing: true };
  } else await shot('final', 'where the game stands at the end of the run');
  const pt = await page.evaluate(() => { const W = window.__pt; W.flush(); return { rival: W.rival, intents: W.intents }; });
  log.rivalMs = pt.rival; log.intents = pt.intents;
  fs.writeFileSync(path.join(OUT, 'log.json'), JSON.stringify(log, null, 2));
  console.log(`playtest: ${log.nights.length} nights, ${log.shots.length} screenshots, ${log.errors.length} console errors -> ${OUT}`);
  console.log(`map: ${log.svgBox.w}x${log.svgBox.h}${log.svgBox.rotated ? ' (rotated)' : ''}, blocks by night: ${log.nights.map(x => x.blocks).join(' ')}`);
  if (log.rivalMs.length) console.log(`rivalMs by night: ${log.rivalMs.map(r => r.ms).join(' ')}${NOSKIP ? '' : ' (skipped)'}, max ${Math.max(...log.rivalMs.map(r => r.ms))}`);
  const st = {}; log.intents.forEach(i => { const k = (i.owner === 0 ? 'on you ' : '') + i.status; st[k] = (st[k] || 0) + 1; });
  console.log(`intents: ${log.intents.length} (${Object.entries(st).map(([k, v]) => v + ' ' + k).join(', ')}), moments: ${(log.moments || []).map(m => m.text.slice(0, 40) + (m.offscreen ? ` [${m.offscreen} OFFSCREEN]` : '')).join(' | ') || 'none'}${log.tipOffMissing ? ', tip-off: not in the engine yet' : ''}${log.ownMoveFailed ? `, ${log.ownMoveFailed} own-block moves FAILED` : ''}`);
  const fb = log.tipOffs.filter(t => t.via === 'engine-fallback').length;
  console.log(`tip-offs: ${log.tipOffs.length} (${log.tipOffs.map(t => t.via).join(', ') || 'none'})${fb ? `, ${fb} ENGINE-FALLBACK` : ''}; offers by night: ${log.nights.map(x => x.tipOffer.filter(o => o.ok).length + '/' + x.tipOffer.length).join(' ')}`);
  if (log.endCard) console.log(log.endCard.missing ? 'end card: game over but NO end card showed' : `end card: ${log.endCard.file} "${log.endCard.title}" | ${log.endCard.result}${log.endCard.resultVisible ? '' : ' (result line NOT fully on screen)'}`);
  if (log.errors.length) console.log('errors:', log.errors.slice(0, 5));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
