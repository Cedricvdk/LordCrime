#!/usr/bin/env node
// =====================================================================
//  TURF playtest bot — plays the real game in headless Chromium through
//  real mouse clicks and key presses, and saves screenshots + a log.
//  Meant for UX review: what does a player actually SEE at each moment?
//
//    node tools/playtest.js [--out=DIR] [--nights=6] [--seed=42]
//                           [--diff=normal] [--w=1366] [--h=768] [--fresh]
//                           [--profile=grabber|newbie|builder] [--every]
//  --every   also screenshot the start of every night (catches HQ falls, era cards)
//  --touch   play like a phone: touch-enabled mobile context, taps only (no keyboard,
//            no right-click): tap a block, tap a target twice, tap panel buttons
//
//  Profiles (how the bot plays — different people, different screens):
//    grabber  hires on the front line, attacks anything >= 55%
//    newbie   timid: only attacks >= 80%, hires one goon at a time
//    builder  economy first: builds rackets inside its turf
//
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
};
const PROF_NAME = arg('profile', 'grabber'), PROF = PROFILES[PROF_NAME] || PROFILES.grabber;
const INDEX = 'file://' + path.resolve(__dirname, '..', 'index.html') + '?seed=' + SEED; // the start card's main button plays ?seed=

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  fs.readdirSync(OUT).filter(f => f.endsWith('.png')).forEach(f => fs.unlinkSync(path.join(OUT, f)));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, hasTouch: TOUCH, isMobile: TOUCH });
  const log = { profile: PROF_NAME, seed: SEED, difficulty: DIFF, viewport: [W, H], touch: TOUCH, errors: [], nights: [], shots: [] };
  page.on('pageerror', e => log.errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') log.errors.push(m.text()); });
  let n = 0;
  const shot = async (name, note) => {
    const f = `${String(++n).padStart(2, '0')}-${name}.png`;
    await page.waitForTimeout(350);
    await page.screenshot({ path: path.join(OUT, f) });
    log.shots.push({ file: f, note: note || '' });
  };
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
  const plan = () => page.evaluate(() => {
    const S = TurfUI.state, out = [];
    Engine.owned(S, 0).forEach(t => {
      if (Engine.fresh(t) <= 0) return;
      Engine.targetsFrom(S, 0, t.id).forEach(to => {
        const n = Engine.fresh(t), pv = Engine.previewMove(S, 0, t.id, to, n);
        if (pv.ok && pv.kind !== 'move') out.push({ from: t.id, to, winP: pv.winP, kind: pv.kind });
      });
    });
    return out.sort((a, b) => b.winP - a.winP)[0] || null;
  });
  const snapshot = () => page.evaluate(() => {
    const S = TurfUI.state, p = S.players[0];
    return { night: S.night, cash: p.cash, blocks: Engine.owned(S, 0).length, points: p.points, event: S.event, nextEvent: S.nextEvent, over: S.over,
      rivals: S.players.slice(1).map(q => ({ name: q.name, blocks: Engine.owned(S, q.id).length, points: q.points })) };
  });

  for (let night = 1; night <= NIGHTS; night++) {
    // wait for our turn (AI nights run between), clearing era / game-over cards
    for (let i = 0; i < 400; i++) {
      if (await overlayOpen()) { await shot('overlay-n' + night, 'a card popped up'); await press('#ovGo'); await page.waitForTimeout(300); }
      if (await page.evaluate(() => TurfUI.myTurn || TurfUI.state.over)) break;
      if (await page.isVisible('#skipBtn')) await press('#skipBtn').catch(() => {});
      await page.waitForTimeout(150);
    }
    if (await page.evaluate(() => TurfUI.state.over)) break;
    await page.waitForTimeout(900); // era cards open ~0.7 s after the rivals finish
    if (await overlayOpen()) { await shot('overlay-n' + night, 'a card popped up'); await press('#ovGo'); await page.waitForTimeout(300); }
    if (arg('every', false)) await shot('start-n' + night, 'start of night ' + night);
    const acts = [];
    const st0 = await snapshot();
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
      const a = await plan();
      if (!a || a.winP < PROF.minWin) break;
      await clickTile(a.from, 'left');
      if (night === 1 && k === 0) await shot('selected', 'own block selected: targets glow, send panel shows');
      await hoverTile(a.to);
      if (night === 1 && k === 0) await shot('hover-target', 'hovering a target: the odds tooltip');
      await clickTile(a.to, moveBtn);
      acts.push(`${a.kind} ${a.from}->${a.to} @${Math.round(a.winP * 100)}%`);
      await page.waitForTimeout(250);
      if (night === 1 && k === 0) await shot('after-fight', 'right after the first fight');
    }
    // spend leftover cash on goons at a frontline block
    const st = await snapshot();
    if (st.cash >= 6) { const id = await page.evaluate(() => TurfUI.sel); if (id >= 0) { await hire(false); acts.push('hire'); } }
    if (night <= 3 || night === NIGHTS) await shot('end-of-night' + night, 'before pressing End Night');
    log.nights.push({ ...(await snapshot()), actions: acts });
    await deselect();
    await endNight();
    await page.waitForTimeout(300);
    if (night === 1) await shot('rivals-moving', 'rivals take their turns');
  }
  await page.waitForTimeout(500);
  await shot('final', 'where the game stands at the end of the run');
  fs.writeFileSync(path.join(OUT, 'log.json'), JSON.stringify(log, null, 2));
  console.log(`playtest: ${log.nights.length} nights, ${log.shots.length} screenshots, ${log.errors.length} console errors -> ${OUT}`);
  console.log(`map: ${log.svgBox.w}x${log.svgBox.h}${log.svgBox.rotated ? ' (rotated)' : ''}, blocks by night: ${log.nights.map(x => x.blocks).join(' ')}`);
  if (log.errors.length) console.log('errors:', log.errors.slice(0, 5));
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
