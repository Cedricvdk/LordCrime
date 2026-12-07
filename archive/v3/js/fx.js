// =====================================================================
//  TURF fx — juice layer. Listens to engine events only.
//  ui.js re-renders the board first, then calls FX.handle(event, ui)
//  for every drained event. `ui` gives access to:
//    ui.tileEl(id)  -> the stable DOM element of a tile
//    ui.board       -> the board element
//    ui.state       -> current game state (read only!)
//    ui.fast        -> true while AI turns are fast-forwarded (skip heavy fx)
//  Visuals use the Web Animations API + css/fx.css. Sound is synthesized
//  with WebAudio (no files), created lazily on the first user gesture.
// =====================================================================
(function (root) {
  'use strict';
  const HUMAN = 0;
  const NEUTRAL = { casino: '#3a3220', _: '#2a3345' }; // matches style.css un-owned tiles
  const reduced = () => root.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = id => document.getElementById(id);

  // ---------------------------------------------------------------- sound
  const SND = { ctx: null, master: null, unlocked: false, last: {}, noise: null, VOL: 0.22, KEY: 'turf.muted' };
  SND.muted = (() => { try { return localStorage.getItem(SND.KEY) === '1'; } catch (e) { return false; } })();

  function audio() {
    if (!SND.unlocked) return null;
    if (!SND.ctx) {
      try {
        SND.ctx = new (root.AudioContext || root.webkitAudioContext)();
        SND.master = SND.ctx.createGain();
        SND.master.gain.value = SND.muted ? 0 : SND.VOL;
        SND.master.connect(SND.ctx.destination);
        const b = SND.ctx.createBuffer(1, SND.ctx.sampleRate, SND.ctx.sampleRate), d = b.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        SND.noise = b;
      } catch (e) { SND.unlocked = false; return null; }
    }
    if (SND.ctx.state === 'suspended') SND.ctx.resume();
    return SND.ctx;
  }
  ['pointerdown', 'keydown'].forEach(t => document.addEventListener(t, () => { SND.unlocked = true; audio(); }, { capture: true }));

  // one enveloped voice: oscillator or filtered noise
  function voice(o) {
    const c = audio(); if (!c) return;
    const t0 = c.currentTime + (o.delay || 0), dur = o.dur, g = c.createGain();
    let src;
    if (o.noise) { src = c.createBufferSource(); src.buffer = SND.noise; }
    else {
      src = c.createOscillator(); src.type = o.type || 'sine';
      src.frequency.setValueAtTime(o.f, t0);
      if (o.to) src.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    }
    let out = src;
    if (o.filter || o.noise) {
      const fl = c.createBiquadFilter(); fl.type = o.ft || 'bandpass'; fl.Q.value = o.q || 1;
      fl.frequency.setValueAtTime(o.filter || 800, t0);
      if (o.fto) fl.frequency.exponentialRampToValueAtTime(o.fto, t0 + dur);
      src.connect(fl); out = fl;
    }
    const a = o.attack || 0.004, v = (o.vol || 0.5) * (o.k || 1);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(v, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    out.connect(g); g.connect(SND.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }
  const SFX = {
    thud:   k => { voice({ f: 120, to: 42, dur: 0.2, vol: 0.9, k }); voice({ noise: 1, filter: 380, ft: 'lowpass', dur: 0.09, vol: 0.5, k }); },
    fail:   k => { voice({ f: 170, to: 70, type: 'square', filter: 900, ft: 'lowpass', dur: 0.22, vol: 0.28, k }); voice({ noise: 1, filter: 1400, q: 1.5, dur: 0.16, vol: 0.6, k }); },
    clink:  k => { voice({ f: 2093, type: 'triangle', dur: 0.1, vol: 0.3, k }); voice({ f: 2794, type: 'triangle', dur: 0.14, vol: 0.22, delay: 0.05, k }); },
    coin:   k => { voice({ f: 520, to: 980, type: 'triangle', dur: 0.08, vol: 0.3, k }); voice({ f: 2349, type: 'triangle', dur: 0.1, vol: 0.18, delay: 0.06, k }); },
    whoosh: k => voice({ noise: 1, filter: 420, fto: 1800, q: 0.8, dur: 0.17, vol: 0.45, k }),
    tick:   k => voice({ f: 1100, dur: 0.035, vol: 0.18, k }),
    siren:  k => { for (let i = 0; i < 3; i++) { voice({ f: 640, type: 'triangle', dur: 0.16, vol: 0.22, delay: i * 0.34, k }); voice({ f: 860, type: 'triangle', dur: 0.16, vol: 0.22, delay: i * 0.34 + 0.17, k }); } },
    dusk:   k => voice({ f: 196, dur: 0.6, vol: 0.12, attack: 0.12, k }),
    stinger: k => {
      [98, 146.8, 116.5, k > 0.9 ? 196 : 0].forEach((f, i) => f && voice({ f, type: 'sawtooth', filter: 700, ft: 'lowpass', fto: 380, dur: 1.2, vol: 0.2, attack: 0.05, delay: i * 0.02, k }));
      SFX.thud(k);
    },
    win:  k => [262, 330, 392, 523].forEach((f, i) => voice({ f, type: 'triangle', dur: 0.35, vol: 0.3, delay: i * 0.11, k })),
    lose: k => voice({ f: 196, to: 82, type: 'sawtooth', filter: 600, ft: 'lowpass', dur: 0.9, vol: 0.25, k }),
  };
  function sfx(name, k) {
    const now = performance.now();
    if (SND.muted || now - (SND.last[name] || 0) < 45) return; // de-dupe bursts
    SND.last[name] = now;
    try { SFX[name](k == null ? 1 : k); } catch (e) { /* audio is optional */ }
  }
  // own actions loud, rivals' quiet, nothing while fast-forwarding
  const play = (name, ev, ui, force) => { if (!ui.fast || force) sfx(name, ev.pid === HUMAN ? 1 : 0.35); };

  function setMuted(m) {
    SND.muted = m;
    try { localStorage.setItem(SND.KEY, m ? '1' : '0'); } catch (e) { /* ignore */ }
    if (SND.master) SND.master.gain.value = m ? 0 : SND.VOL;
    const b = $('fxMute'); if (b) { b.textContent = m ? '🔇' : '🔊'; b.title = (m ? 'Sound off' : 'Sound on') + ' (M)'; }
  }
  function injectMute() {
    if ($('fxMute') || !$('topbar')) return;
    const b = document.createElement('button');
    b.id = 'fxMute'; b.className = 'btn ghost';
    b.addEventListener('click', () => { setMuted(!SND.muted); b.blur(); });
    $('topbar').insertBefore(b, $('helpBtn'));
    setMuted(SND.muted);
  }
  document.addEventListener('keydown', e => {
    if (e.key && e.key.toLowerCase() === 'm' && !/INPUT|TEXTAREA/.test(e.target.tagName) && !e.ctrlKey && !e.metaKey) setMuted(!SND.muted);
  });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', injectMute); else injectMute();

  // -------------------------------------------------------------- visuals
  const colorOf = (s, pid) => pid >= 0 ? s.players[pid].color : null;
  const nameOf = (s, pid) => pid === HUMAN ? 'YOU' : s.players[pid].name.toUpperCase();
  const center = el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; };
  function layer(cls, css) { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, css || {}); document.body.appendChild(d); return d; }
  const anim = (el, kf, opt) => el.animate ? el.animate(kf, Object.assign({ fill: 'both' }, opt)) : { finished: Promise.resolve(), set onfinish(f) { f(); } };
  const kill = (el, a) => { a.onfinish = () => el.remove(); };

  function pulse(el, cls, ms) { // restart a CSS animation class
    if (!el) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    clearTimeout(el['_fx_' + cls]);
    el['_fx_' + cls] = setTimeout(() => el.classList.remove(cls), ms || 600);
  }

  // floating text above an element ("+$3/night", "-2")
  function floater(el, text, color, opt) {
    if (!el) return;
    opt = opt || {};
    const c = center(el), f = layer('fx-float' + (opt.big ? ' big' : ''), { left: c.x + 'px', top: (c.y + (opt.dy || 0)) + 'px', color: color || '#fff' });
    f.textContent = text;
    const rise = reduced() ? 0 : -(opt.rise || 38);
    kill(f, anim(f, [
      { opacity: 0, transform: 'translate(-50%,-50%) scale(.6)' },
      { opacity: 1, transform: 'translate(-50%,-60%) scale(1.1)', offset: 0.18 },
      { opacity: 1, transform: `translate(-50%,calc(-50% + ${rise * 0.6}px)) scale(1)`, offset: 0.7 },
      { opacity: 0, transform: `translate(-50%,calc(-50% + ${rise}px)) scale(1)` },
    ], { duration: opt.ms || 950, delay: opt.delay || 0, easing: 'ease-out' }));
  }

  // a little crew token travelling from one tile to the next
  function token(ui, from, to, color, ms) {
    const a = ui.tileEl(from), b = ui.tileEl(to);
    if (!a || !b || reduced()) return 0;
    const p = center(a), q = center(b), t = layer('fx-token', { left: p.x + 'px', top: p.y + 'px', background: color, width: p.w * 0.28 + 'px', height: p.w * 0.28 + 'px' });
    kill(t, anim(t, [
      { transform: 'translate(-50%,-50%) scale(.6)', opacity: 0.9 },
      { transform: `translate(calc(-50% + ${(q.x - p.x) * 0.5}px),calc(-50% + ${(q.y - p.y) * 0.5 - 8}px)) scale(1)`, opacity: 1 },
      { transform: `translate(calc(-50% + ${q.x - p.x}px),calc(-50% + ${q.y - p.y}px)) scale(.4)`, opacity: 0.2 },
    ], { duration: ms, easing: 'ease-in' }));
    return ms;
  }

  // the old colour peels away towards `dir` (l|r|u|d = side the new colour comes from)
  const WIPE_END = { l: 'inset(0 0 0 100%)', r: 'inset(0 100% 0 0)', u: 'inset(100% 0 0 0)', d: 'inset(0 0 100% 0)' };
  function dirOf(s, from, to) {
    const a = s.tiles[from], b = s.tiles[to], dx = b.x - a.x, dy = b.y - a.y;
    return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'l' : 'r') : (dy >= 0 ? 'u' : 'd');
  }
  function wipe(el, oldColor, dir, delay, ms, newColor) {
    if (!el) return;
    const o = document.createElement('div');
    o.className = 'fx-old'; o.style.background = oldColor;
    if (newColor) o.style.setProperty('--edge', newColor);
    el.insertBefore(o, el.firstChild); // under the glyph/count spans
    const kf = reduced() ? [{ opacity: 1 }, { opacity: 0 }] : [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: WIPE_END[dir] }];
    kill(o, anim(o, kf, { duration: ms, delay, easing: 'cubic-bezier(.55,0,.25,1)' }));
  }
  function punch(el, delay, big) {
    if (!el) return;
    const s = reduced() ? 1 : big ? 1.2 : 1.12;
    anim(el, [
      { transform: 'scale(1)', filter: 'brightness(1)', zIndex: 4 },
      { transform: `scale(${s})`, filter: 'brightness(1.7) saturate(1.3)', zIndex: 4, offset: 0.3 },
      { transform: 'scale(1)', filter: 'brightness(1)', zIndex: 4 },
    ], { duration: big ? 420 : 300, delay, easing: 'ease-out', fill: 'none' });
  }
  function shake(big) { if (!reduced()) pulse($('boardWrap'), big ? 'fx-shake-big' : 'fx-shake', big ? 520 : 320); }

  let bannerEl = null;
  function banner(text, color, big, ms) {
    const wrap = $('boardWrap'); if (!wrap) return;
    if (!bannerEl) { bannerEl = document.createElement('div'); bannerEl.className = 'fx-banner'; }
    wrap.appendChild(bannerEl);
    bannerEl.textContent = text;
    bannerEl.style.setProperty('--pc', color);
    bannerEl.classList.toggle('big', !!big);
    pulse(bannerEl, 'go', ms || 1800);
    bannerEl.style.animationDuration = (ms || 1800) + 'ms';
  }

  function confetti(color) {
    const box = layer('fx-confetti');
    const n = reduced() ? 0 : 70, cols = [color, color, color, '#ffffff', '#f0b83a'];
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i');
      p.style.cssText = `left:${Math.random() * 100}%;background:${cols[i % cols.length]};--dx:${(Math.random() - 0.5) * 160}px;--r:${(Math.random() - 0.5) * 1080}deg;animation-delay:${Math.random() * 0.9}s;animation-duration:${1.8 + Math.random() * 1.4}s;width:${6 + Math.random() * 8}px;height:${6 + Math.random() * 8}px`;
      box.appendChild(p);
    }
    if (!n) { box.classList.add('glow'); box.style.setProperty('--pc', color); }
    setTimeout(() => box.remove(), 4500);
  }

  // income of a tile for "+$N/night" (0 if cut off from the HQ)
  function tileIncome(s, pid, id) {
    try {
      if (root.Engine && !Engine.connectedSet(s, pid).has(id)) return 0;
      if (root.Engine) return Engine.tileIncome(s, s.tiles[id], false);
    } catch (e) { /* ignore */ }
    return s.cfg.tiles[s.tiles[id].type].income || 0;
  }

  // ---- dice moment: "⚄ vs ⚂" pops over the target for ~600-900ms
  const FACE = v => v >= 1 && v <= 6 ? '⚀⚁⚂⚃⚄⚅'[v - 1] : String(v);
  function dice(ui, ev, delay) {
    const el = ui.tileEl(ev.to); if (!el || !ev.roll) return;
    const s = ui.state, r = ev.roll, won = ev.type === 'capture';
    const ac = colorOf(s, ev.pid), dp = won ? ev.prevOwner : ev.defender, dc = colorOf(s, dp) || '#c9d1e0';
    const c = center(el);
    const box = layer('fx-dice' + (won ? ' won' : ' lost'), { left: c.x + 'px', top: (c.y - c.w * 0.62) + 'px' });
    box.innerHTML = `<span class="a" style="color:${ac}">${FACE(r.a)}</span><span class="vs">vs</span><span class="d" style="color:${dc}">${FACE(r.d)}</span>`
      + `<div class="tot"><b style="color:${won ? '#3ee07a' : '#ff4d5a'}">${r.A}</b> vs ${r.D}</div>`;
    const ms = ev.pid === HUMAN || dp === HUMAN ? 900 : 650;
    kill(box, anim(box, [
      { opacity: 0, transform: 'translate(-50%,-50%) scale(.4) rotate(-12deg)' },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1.12) rotate(4deg)', offset: 0.15 },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1) rotate(0)', offset: 0.3 },
      { opacity: 1, transform: 'translate(-50%,-55%) scale(1)', offset: 0.8 },
      { opacity: 0, transform: 'translate(-50%,-70%) scale(.9)' },
    ], { duration: ms, delay: delay || 0, easing: 'ease-out' }));
  }
  const isUpset = ev => ev.roll && (ev.type === 'capture' ? ev.roll.winP < 0.5 : ev.roll.winP >= 0.5);
  function upset(ui, ev, delay) {
    if (!isUpset(ev)) return;
    floater(ui.tileEl(ev.to), `UPSET! ${Math.round(ev.roll.winP * 100)}%`, '#f0b83a', { big: true, delay: delay + 250, ms: 1300, rise: 46, dy: -10 });
    if (ev.pid === HUMAN || ev.defender === HUMAN || ev.prevOwner === HUMAN) shake(false);
  }

  // ---- newspaper headline for the night's street event
  let paperEl = null;
  function paper(ui, ev) {
    const wrap = $('boardWrap'); if (!wrap) return;
    const e = ui.evById ? ui.evById(ev.event) : { id: ev.event, label: ev.event, text: '' };
    const n = ui.evById ? ui.evById(ev.nextEvent) : { label: ev.nextEvent };
    if (!paperEl) { paperEl = document.createElement('div'); paperEl.className = 'fx-paper'; }
    wrap.appendChild(paperEl);
    const quiet = e.id === 'quiet';
    paperEl.classList.toggle('quiet', quiet);
    paperEl.innerHTML = `<div class="mast">THE NIGHT EDITION · NIGHT ${ev.night}</div><div class="head">${quiet ? e.label : e.label.toUpperCase() + '!'}</div><div class="sub">${e.text}</div><div class="next">Tomorrow: ${n.label}</div>`;
    const ms = ui.fast ? 900 : quiet ? 1500 : 2600;
    if (paperEl._a) paperEl._a.cancel();
    paperEl._a = anim(paperEl, reduced() ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }] : [
      { opacity: 0, transform: 'translateX(-50%) rotate(-400deg) scale(.15)' },
      { opacity: 1, transform: 'translateX(-50%) rotate(-3deg) scale(1.05)', offset: 0.2 },
      { opacity: 1, transform: 'translateX(-50%) rotate(-2deg) scale(1)', offset: 0.3 },
      { opacity: 1, transform: 'translateX(-50%) rotate(-2deg) scale(1)', offset: 0.85 },
      { opacity: 0, transform: 'translateX(-50%) translateY(-30px) rotate(-2deg) scale(.95)' },
    ], { duration: ms, easing: 'ease-out' });
    if (!quiet && !ui.fast) sfx('stinger', 0.35);
  }

  // ------------------------------------------------------------- handlers
  const handlers = {
    turnStart(ev, ui) {
      if (ev.pid !== HUMAN) return;
      const s = ui.state;
      banner('YOUR NIGHT', s.players[HUMAN].color, false, 1300);
      if (ev.income > 0) { floater($('cash'), `+$${ev.income}`, 'var(--win)', { delay: 250, dy: 14, rise: 22 }); sfx('clink', 0.8); }
      if (ev.bonus > 0) { floater($('cash'), `📦 +$${ev.bonus}`, '#ffe9a6', { delay: 700, dy: 14, rise: 30 }); sfx('coin'); }
    },
    nightStart(ev, ui) {
      paper(ui, ev);
      if (ui.fast) return;
      pulse(ui.board, 'fx-dusk', 700);
    },
    move(ev, ui) {
      const c = colorOf(ui.state, ev.pid);
      if (ui.fast) return;
      const t = token(ui, ev.from, ev.to, c, 180);
      setTimeout(() => pulse(ui.tileEl(ev.to), 'fx-pop', 350), t);
      play(ev.pid === HUMAN ? 'whoosh' : 'tick', ev, ui);
    },
    capture(ev, ui) {
      const s = ui.state, el = ui.tileEl(ev.to), c = colorOf(s, ev.pid);
      const old = colorOf(s, ev.prevOwner) || NEUTRAL[s.tiles[ev.to].type] || NEUTRAL._;
      if (ui.fast) { wipe(el, old, dirOf(s, ev.from, ev.to), 0, 140); return; }
      const t = token(ui, ev.from, ev.to, c, 170);
      dice(ui, ev, t);
      upset(ui, ev, t);
      if (ev.momentum) { floater(el, '🔥 ON A ROLL', '#ffb347', { delay: t + 450, rise: 34, dy: 16, ms: 1200 }); pulse(el, 'fx-roll', 900); }
      if (ev.loot) { floater(el, `+$${ev.loot} LOOT`, '#7dffb0', { big: true, delay: t + 300, rise: 50, dy: 8, ms: 1300 }); sfx('coin'); }
      wipe(el, old, dirOf(s, ev.from, ev.to), t, 300, c);
      punch(el, t + 120, ev.kind === 'hitHQ');
      setTimeout(() => play(ev.pid === HUMAN ? 'thud' : 'tick', ev, ui), t);
      if (ev.pid === HUMAN) {
        const inc = tileIncome(s, HUMAN, ev.to);
        floater(el, inc ? `+$${inc}/night` : 'cut off', inc ? '#ffe9a6' : '#aab3c5', { delay: t + 700 });
      } else if (ev.prevOwner === HUMAN) {
        floater(el, `-$${s.cfg.tiles[s.tiles[ev.to].type].income}/night`, 'var(--fail)', { delay: t + 120 });
      }
      if (ev.prevOwner === HUMAN || ev.kind === 'hitHQ') shake(false);
    },
    repelled(ev, ui) {
      if (ui.fast) return;
      const el = ui.tileEl(ev.to), t = token(ui, ev.from, ev.to, colorOf(ui.state, ev.pid), 160);
      dice(ui, ev, t);
      upset(ui, ev, t);
      setTimeout(() => {
        pulse(el, reduced() ? 'fx-flash' : 'fx-repel', 420);
        if (ev.pid === HUMAN || ev.defender === HUMAN) floater(el, `-${ev.n}`, 'var(--fail)', { rise: 26 });
        play(ev.pid === HUMAN ? 'fail' : 'tick', ev, ui);
      }, t);
    },
    recruit(ev, ui) {
      if (ui.fast) return;
      const el = ui.tileEl(ev.tile);
      pulse(el, 'fx-pop', 350);
      if (ev.pid !== HUMAN) { play('tick', ev, ui); return; }
      floater(el, '🪙', '#fff', { ms: 420, rise: 14, dy: -10 });
      floater(el, `+${ev.n} 👤  -$${ev.n * ui.state.cfg.economy.recruitCost}`, '#ffe9a6', { delay: 160, rise: 30 });
      sfx('coin');
    },
    racket(ev, ui) {
      if (ui.fast) return;
      const el = ui.tileEl(ev.tile);
      pulse(el, 'fx-neon', 900);
      if (ev.pid === HUMAN) {
        floater(el, `RACKET ${ui.state.cfg.rackets.incomeMult}×`, '#ff8ce6', { big: true, rise: 40 });
        floater($('cash'), `-$${ui.state.cfg.rackets.cost}`, 'var(--fail)', { dy: 14, rise: 22 });
        sfx('coin');
      } else play('tick', ev, ui);
    },
    heat(ev, ui) {
      if (ev.pid === HUMAN && ev.delta > 0) pulse($('heatMeter'), 'fx-heatup', 500);
    },
    bribe(ev, ui) {
      if (ev.pid !== HUMAN) { play('tick', ev, ui); return; }
      const m = $('heatMeter');
      pulse(m, 'fx-cool', 700);
      for (let i = 0; i < 4; i++) floater(m, '$', '#7fd89a', { delay: i * 70, rise: 30 + i * 6, dy: (i % 2 ? -4 : 6), ms: 700 });
      floater($('cash'), `-$${root.Engine ? Engine.bribeCost(ui.state) : ui.state.cfg.heat.bribeCost}`, 'var(--fail)', { dy: 14, rise: 22 });
      sfx('clink');
    },
    raid(ev, ui) {
      const mine = ev.pid === HUMAN;
      if (ui.fast && !mine) return;
      ev.hit.forEach(h => {
        const el = ui.tileEl(h.tile);
        pulse(el, 'fx-siren', 1000);
        floater(el, `-${h.lost}`, 'var(--fail)', { delay: 200, rise: 30 });
      });
      if (mine) { shake(false); banner(ev.by === 'feds' ? '🕴 FEDS RAID 🕴' : '🚨 RAID 🚨', ev.by === 'feds' ? '#6ea8ff' : '#ff2a3a', false, 1400); }
      play('siren', ev, ui, mine);
    },
    eliminated(ev, ui) {
      const s = ui.state, victim = s.players[ev.pid], hq = s.tiles[victim.hq];
      const killerC = colorOf(s, ev.by), mine = ev.by === HUMAN, big = mine || ev.pid === HUMAN;
      const step = ui.fast ? 18 : mine ? 55 : 40;
      ev.flipped.forEach(id => {
        const t = s.tiles[id], d = Math.abs(t.x - hq.x) + Math.abs(t.y - hq.y);
        const delay = d * step + (ui.fast ? 0 : 150), el = ui.tileEl(id);
        wipe(el, victim.color, dirOf(s, victim.hq, id), delay, ui.fast ? 160 : 280, killerC);
        if (!ui.fast) punch(el, delay + 120, false);
      });
      const who = ev.pid === HUMAN ? 'YOU ARE FINISHED' : `${victim.name.toUpperCase()} IS FINISHED`;
      banner(who, killerC, big, big ? 2600 : 1800);
      shake(big);
      if (ev.cash > 0) floater(ui.tileEl(victim.hq), `+$${ev.cash}`, killerC, { big: true, delay: 250, ms: 1400, rise: 50 });
      if (mine) floater(ui.tileEl(victim.hq), `+${ev.flipped.length} blocks`, '#fff', { delay: 550, ms: 1400, rise: 70, dy: 20 });
      sfx('stinger', big ? 1 : 0.5);
    },
    gameOver(ev, ui) {
      const c = colorOf(ui.state, ev.winner) || '#f0b83a';
      confetti(c);
      sfx(ev.winner === HUMAN ? 'win' : 'lose', 0.8);
    },
  };

  const FX = {
    pulse, floater, banner, sfx, setMuted,
    get muted() { return SND.muted; },
    handle(ev, ui) {
      const h = handlers[ev.type];
      if (h) { try { h(ev, ui); } catch (e) { console.error('FX', ev.type, e); } }
    },
    handlers, // exposed so others can extend/replace per event type
  };
  root.FX = FX;
})(window);
