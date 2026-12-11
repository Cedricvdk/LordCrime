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
  const NEUTRAL = { shop: '#29303f', club: '#2b2638', casino: '#45361a', docks: '#1a3238', bridge: '#3d362d', _: '#222937' }; // style.css neutral fills
  let lastHQHit = -1; // tile of the last HQ capture (hqFall follows it)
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
    stamp: k => { // rubber stamp on newsprint: a hard thump, a paper slap, a little bell
      voice({ f: 95, to: 38, dur: 0.16, vol: 0.95, k });
      voice({ noise: 1, filter: 900, ft: 'lowpass', dur: 0.07, vol: 0.8, k });
      voice({ noise: 1, filter: 3200, q: 0.7, dur: 0.05, vol: 0.35, delay: 0.015, k });
      voice({ f: 1568, type: 'triangle', dur: 0.4, vol: 0.16, delay: 0.14, k });
      voice({ f: 2349, type: 'triangle', dur: 0.3, vol: 0.08, delay: 0.14, k });
    },
    // tip-off: a few typewriter keys, the carriage return and its bell (WO-20261211-1005-4)
    typewriter: k => {
      [0, 0.07, 0.12, 0.2, 0.26].forEach((d, i) => {
        voice({ noise: 1, filter: 2600 + i * 180, q: 2.2, dur: 0.03, vol: 0.55, delay: d, k });
        voice({ f: 180, to: 90, dur: 0.035, vol: 0.35, delay: d, k });
      });
      voice({ noise: 1, filter: 900, fto: 2200, q: 0.9, dur: 0.14, vol: 0.35, delay: 0.34, k }); // carriage slides
      voice({ f: 2637, type: 'triangle', dur: 0.5, vol: 0.2, delay: 0.47, k });
      voice({ f: 3951, type: 'sine', dur: 0.3, vol: 0.06, delay: 0.47, k });
    },
    // SCARED OFF: a muted horn that falls away, the sound of somebody thinking better of it
    backoff: k => {
      [[392, 370], [330, 311], [262, 196]].forEach(([f, to], i) => voice({ f, to, type: 'sawtooth', filter: 1300, ft: 'lowpass', fto: 500, dur: i === 2 ? 0.55 : 0.16, vol: 0.2, attack: 0.02, delay: i * 0.17, k }));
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
  // SVG districts can be L-shaped: use the label anchor the UI provides, else the bounding box
  const center = el => {
    if (el && el._anchor) { const p = el._anchor(); if (p) return p; }
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
  };
  function layer(cls, css) { const d = document.createElement('div'); d.className = cls; Object.assign(d.style, css || {}); document.body.appendChild(d); return d; }
  const anim = (el, kf, opt) => el.animate ? el.animate(kf, Object.assign({ fill: 'both' }, opt)) : { finished: Promise.resolve(), set onfinish(f) { f(); } };
  const kill = (el, a) => { a.onfinish = () => el.remove(); };
  // keep a centred (translate -50%) layer inside the screen: on a phone a block at the edge pushed it off (WO-20261211-1005-6)
  const inView = el => { const h = el.offsetWidth * 0.56 + 6, x = parseFloat(el.style.left); if (x === x) el.style.left = Math.max(h, Math.min(innerWidth - h, x)) + 'px'; };

  function pulse(el, cls, ms) { // restart a CSS animation class
    if (!el) return;
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
    clearTimeout(el['_fx_' + cls]);
    el['_fx_' + cls] = setTimeout(() => el.classList.remove(cls), ms || 600);
  }

  // ---- one newsprint overlay at a time (WO-20261211-1101-3): the night paper, banners (HQ falls, finished)
  // and stamps (CALLED IT, SCARED OFF, TIPPED) wait their turn, ~900 ms each. A tap or click skips to the next.
  // An item is { ms, at (earliest start, performance.now()), show(ms) -> { rect, stop } | null }.
  const OV = { list: [], cur: null, timer: 0, MS: 900, GAP: 90 };
  function overlay(item) { item.at = item.at || 0; OV.list.push(item); pumpOv(); }
  function pumpOv() {
    if (OV.cur) return;
    clearTimeout(OV.timer);
    const next = OV.list[0];
    if (!next) { document.body.classList.remove('fx-ov-on'); return; }
    const now = performance.now();
    if (next.at > now) { OV.timer = setTimeout(pumpOv, next.at - now); return; }
    OV.list.shift();
    const ms = OV.list.length >= 2 ? Math.round(next.ms * 0.7) : next.ms; // a backlog plays a little faster
    let h = null;
    try { h = next.show(ms); } catch (e) { console.error('FX overlay', e); }
    if (!h) { pumpOv(); return; }
    OV.cur = { h, t0: now };
    document.body.classList.add('fx-ov-on');
    document.querySelectorAll('.fx-float').forEach(dodge);
    OV.timer = setTimeout(() => endOv(false), ms + OV.GAP);
  }
  function endOv(skip) {
    const c = OV.cur; if (!c) return;
    clearTimeout(OV.timer); OV.cur = null;
    if (skip) try { c.h.stop(); } catch (e) { /* already gone */ }
    pumpOv();
  }
  // skip: any tap or click once the overlay has been readable for a moment (not in its first 400 ms: the stamp has to land first)
  document.addEventListener('pointerdown', () => { if (OV.cur && performance.now() - OV.cur.t0 > 400) endOv(true); }, true);
  // screen rect of the active overlay (layout box, so the stamp's slam-in scale doesn't inflate it)
  const ovRect = () => { const c = OV.cur; return c && c.h.rect ? c.h.rect() : null; };
  const boxRect = (x, y, w, h, m) => ({ left: x - w / 2 - m, right: x + w / 2 + m, top: y - h / 2 - m, bottom: y + h / 2 + m });
  const hits = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  // a float text keeps clear of the active overlay: it moves above or below it, whichever is nearer
  function dodge(f) {
    const r = ovRect(); if (!r || !f.isConnected || f._dodged) return;
    const x = parseFloat(f.style.left), y = parseFloat(f.style.top), w = f.offsetWidth, h = f.offsetHeight, rise = f._rise || 0;
    const span = { left: x - w / 2, right: x + w / 2, top: y - h / 2 + Math.min(0, rise), bottom: y + h / 2 + Math.max(0, rise) };
    if (!hits(span, r)) return;
    const up = r.top - 6 - h / 2 - Math.max(0, rise), down = r.bottom + 6 + h / 2 - Math.min(0, rise);
    const ny = up > h && (y - up <= down - y || down > innerHeight - h) ? up : down;
    f.style.top = ny + 'px'; f._dodged = true;
  }

  // floating text above an element ("+$3/night", "-2")
  function floater(el, text, color, opt) {
    if (!el) return;
    opt = opt || {};
    const c = center(el), f = layer('fx-float' + (opt.big ? ' big' : ''), { left: c.x + 'px', top: (c.y + (opt.dy || 0)) + 'px', color: color || '#fff' });
    f.textContent = text; inView(f);
    const rise = reduced() ? 0 : -(opt.rise || 38);
    f._rise = rise; dodge(f);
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

  // the old colour slides out of the district, away from the attacker (SVG: clipped clone of .body)
  function dirOf(s, from, to) {
    const a = s.tiles[from], b = s.tiles[to], dx = b.x - a.x, dy = b.y - a.y;
    return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'l' : 'r') : (dy >= 0 ? 'u' : 'd');
  }
  let clipN = 0;
  function wipe(el, oldColor, dir, delay, ms, newColor) {
    const body = el && el.querySelector && el.querySelector('.body');
    if (!body) return;
    const NS = 'http://www.w3.org/2000/svg', svg = el.ownerSVGElement;
    const o = body.cloneNode(false);
    o.setAttribute('class', 'fx-old'); o.style.fill = oldColor; o.style.transition = 'none';
    if (newColor) { o.style.stroke = newColor; o.style.strokeWidth = '.06'; }
    el.insertBefore(o, body.nextSibling);
    let bb; try { bb = body.getBBox(); } catch (e) { bb = null; }
    if (!bb || reduced() || !svg) { kill(o, anim(o, [{ opacity: 1 }, { opacity: 0 }], { duration: ms, delay })); return; }
    const id = 'fxclip' + (++clipN), cp = document.createElementNS(NS, 'clipPath'), r = document.createElementNS(NS, 'rect');
    cp.id = id; r.setAttribute('x', bb.x); r.setAttribute('y', bb.y); r.setAttribute('width', bb.width); r.setAttribute('height', bb.height);
    cp.appendChild(r); (svg.querySelector('defs') || svg).appendChild(cp);
    o.setAttribute('clip-path', `url(#${id})`);
    const off = { l: [bb.width, 0], r: [-bb.width, 0], u: [0, bb.height], d: [0, -bb.height] }[dir] || [0, 0];
    const a = anim(r, [{ transform: 'translate(0px,0px)' }, { transform: `translate(${off[0]}px,${off[1]}px)` }], { duration: ms, delay, easing: 'cubic-bezier(.55,0,.25,1)' });
    a.onfinish = () => { o.remove(); cp.remove(); };
  }
  function punch(el, delay, big) {
    if (!el) return;
    const s = reduced() ? 1 : big ? 1.2 : 1.12;
    const par = el.parentNode; // SVG has no z-index: lift the district above its neighbours
    setTimeout(() => { if (el.parentNode === par) par.appendChild(el); }, delay || 0);
    anim(el, [
      { transform: 'scale(1)', filter: 'brightness(1)' },
      { transform: `scale(${s})`, filter: 'brightness(1.7) saturate(1.3)', offset: 0.3 },
      { transform: 'scale(1)', filter: 'brightness(1)' },
    ], { duration: big ? 420 : 300, delay, easing: 'ease-out', fill: 'none' });
  }
  function shake(big) { if (!reduced()) pulse($('boardWrap'), big ? 'fx-shake-big' : 'fx-shake', big ? 520 : 320); }

  let bannerEl = null;
  function banner(text, color, big, ms, delay) {
    overlay({ ms: ms || OV.MS, at: performance.now() + (delay || 0), show(ms) {
      const wrap = $('boardWrap'); if (!wrap) return null;
      if (!bannerEl) { bannerEl = document.createElement('div'); bannerEl.className = 'fx-banner'; }
      wrap.appendChild(bannerEl);
      bannerEl.textContent = text;
      bannerEl.style.setProperty('--pc', color);
      bannerEl.classList.toggle('big', !!big);
      bannerEl.style.animationDuration = ms + 'ms';
      pulse(bannerEl, 'go', ms);
      return { rect: () => bannerEl.getBoundingClientRect(), stop: () => { clearTimeout(bannerEl._fx_go); bannerEl.classList.remove('go'); } };
    } });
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
    inView(box);
    const ms = ev.pid === HUMAN || dp === HUMAN ? 900 : 650;
    kill(box, anim(box, [
      { opacity: 0, transform: 'translate(-50%,-50%) scale(.4) rotate(-12deg)' },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1.12) rotate(4deg)', offset: 0.15 },
      { opacity: 1, transform: 'translate(-50%,-50%) scale(1) rotate(0)', offset: 0.3 },
      { opacity: 1, transform: 'translate(-50%,-55%) scale(1)', offset: 0.8 },
      { opacity: 0, transform: 'translate(-50%,-70%) scale(.9)' },
    ], { duration: ms, delay: delay || 0, easing: 'ease-out' }));
  }
  const isUpset = ev => ev.roll && (ev.type === 'capture' ? ev.roll.winP < 0.35 : ev.roll.winP >= 0.65); // real long shots only
  function upset(ui, ev, delay) {
    if (!isUpset(ev)) return;
    floater(ui.tileEl(ev.to), `UPSET! ${Math.round(ev.roll.winP * 100)}%`, '#f0b83a', { big: true, delay: delay + 250, ms: 1300, rise: 46, dy: -10 });
    if (ev.pid === HUMAN || ev.defender === HUMAN || ev.prevOwner === HUMAN) shake(false);
  }

  // ---- newspaper headline for the night's street event
  let paperEl = null;
  function paper(ui, ev) {
    const e0 = ui.evById ? ui.evById(ev.event) : { id: ev.event }, plain = e0 && e0.id === 'quiet' && ev.contract < 0;
    overlay({ ms: ui.fast ? 700 : plain ? OV.MS : 1100, show: ms => showPaper(ui, ev, ms) });
  }
  function showPaper(ui, ev, ms) {
    const wrap = $('boardWrap'); if (!wrap) return null;
    const e = ui.evById ? ui.evById(ev.event) : { id: ev.event, label: ev.event, text: '' };
    const n = ui.evById ? ui.evById(ev.nextEvent) : { label: ev.nextEvent };
    if (!paperEl) { paperEl = document.createElement('div'); paperEl.className = 'fx-paper'; }
    wrap.appendChild(paperEl);
    const quiet = e.id === 'quiet';
    paperEl.classList.toggle('quiet', quiet && ev.contract < 0);
    const s = ui.state, en = s && s.cfg.eras, firstOfEra = !!(en && ev.night > 1 && (ev.night - 1) % en.nights === 0);
    const eraLine = firstOfEra ? `<div class="era">A NEW ERA: ${String(en.names[ev.era] || '').toUpperCase()}</div>` : '';
    const ct = ev.contract >= 0 ? `<div class="next">📜 Contract on the marked block. Hold it at dawn.</div>` : '';
    paperEl.innerHTML = eraLine + `<div class="mast">THE NIGHT EDITION · NIGHT ${ev.night}</div><div class="head">${quiet ? e.label : e.label.toUpperCase()}</div><div class="sub">${e.text}</div>${ct}<div class="next">Tomorrow: ${n.label}</div>`;
    if (paperEl._a) paperEl._a.cancel();
    paperEl._a = anim(paperEl, reduced() ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }] : [
      { opacity: 0, transform: 'translateX(-50%) rotate(-400deg) scale(.15)' },
      { opacity: 1, transform: 'translateX(-50%) rotate(-3deg) scale(1.05)', offset: 0.2 },
      { opacity: 1, transform: 'translateX(-50%) rotate(-2deg) scale(1)', offset: 0.3 },
      { opacity: 1, transform: 'translateX(-50%) rotate(-2deg) scale(1)', offset: 0.85 },
      { opacity: 0, transform: 'translateX(-50%) translateY(-30px) rotate(-2deg) scale(.95)' },
    ], { duration: ms, easing: 'ease-out' });
    if (!quiet && !ui.fast) sfx('stinger', 0.35);
    const el = paperEl;
    return {
      rect: () => { const w = wrap.getBoundingClientRect(); return boxRect(w.left + el.offsetLeft, w.top + el.offsetTop + el.offsetHeight / 2, el.offsetWidth, el.offsetHeight, 4); },
      stop: () => el._a && el._a.finish(), // finish, not cancel: it ends hidden and centred
    };
  }

  // ---- newsprint stamps over a block: CALLED IT (WO-20261211-0907-3), SCARED OFF and TIPPED (WO-20261211-1005-4)
  const blockName = (s, t) => t && (t.name || (s.cfg.tiles[t.type] && 'the ' + s.cfg.tiles[t.type].label)) || 'the block';
  // o.place(box) may move the stamp after it is built (TIPPED keeps clear of the arrow); o.delay = earliest start
  function newsStamp(ui, tile, color, title, by, o) {
    o = o || {};
    const delay = o.delay != null ? o.delay : ui.fast ? 100 : 520;
    overlay({ ms: o.ms || (ui.fast ? 700 : OV.MS), at: performance.now() + delay, show: ms => showStamp(ui, tile, color, title, by, o, ms) });
  }
  function showStamp(ui, tile, color, title, by, o, ms) {
    const el = ui.tileEl(tile); if (!el) return null;
    const c = ui.point ? ui.point(tile) : center(el);
    const x = Math.max(110, Math.min(innerWidth - 110, c.x)), y = Math.max(60, Math.min(innerHeight - 60, c.y + c.w * (o.small ? 0.55 : -0.3)));
    const box = layer('fx-stamp' + (o.cls ? ' ' + o.cls : ''), { left: x + 'px', top: y + 'px' });
    box.style.setProperty('--pc', color);
    box.innerHTML = (o.small ? '' : '<div class="kick">THE NIGHT EDITION</div>') + `<b>${title}</b>` + (by ? `<div class="by"><i></i>${by}</div>` : '');
    inView(box);
    if (o.place) o.place(box);
    const delay = 0, rot = o.rot || -7, R = `translate(-50%,-50%) rotate(${rot}deg)`;
    kill(box, anim(box, reduced() ? [{ opacity: 0, transform: R }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.85 }, { opacity: 0, transform: R }] : [
      { opacity: 0, transform: `translate(-50%,-50%) rotate(${rot - 9}deg) scale(2.6)` },
      { opacity: 1, transform: `translate(-50%,-50%) rotate(${rot + 1}deg) scale(.94)`, offset: 0.09 },
      { opacity: 1, transform: `translate(-50%,-50%) rotate(${rot}deg) scale(1.03)`, offset: 0.14 },
      { opacity: 1, transform: R, offset: 0.2 },
      { opacity: 1, transform: R, offset: 0.86 },
      { opacity: 0, transform: `translate(-50%,-62%) rotate(${rot}deg) scale(.96)` },
    ], { duration: ms, delay, easing: 'ease-out' }));
    setTimeout(() => { sfx('stamp', o.small ? 0.6 : 1); if (o.sting) setTimeout(() => sfx(o.sting), 160); if (!reduced()) pulse(el, 'fx-pop', 400); }, delay + ms * 0.08);
    return { rect: () => boxRect(parseFloat(box.style.left), parseFloat(box.style.top), box.offsetWidth, box.offsetHeight, 6), stop: () => box.remove() };
  }
  // TIPPED goes beside the new target, on the side away from the arrow, inside the map, off the arrow (WO-20261211-1101-3)
  function placeOffArrow(ui, pid, box) {
    const ln = ui.intentLine && ui.intentLine(pid); if (!ln || !ln.to || !ln.from) return;
    const w = box.offsetWidth, h = box.offsetHeight, T = ln.to;
    const br = ln.map || (ui.board && ui.board.getBoundingClientRect ? ui.board.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight });
    const L = Math.max(0, br.left) + 4, R = Math.min(innerWidth, br.right) - 4, Tp = Math.max(0, br.top) + 4, B = Math.min(innerHeight, br.bottom) - 4;
    let ux = T.x - ln.from.x, uy = T.y - ln.from.y; const n = Math.hypot(ux, uy) || 1; ux /= n; uy /= n;
    const pin = ln.target, pad = Math.max(10, (T.w || 40) * 0.12);
    const dirs = [[ux, uy], [(ux - uy) * 0.71, (uy + ux) * 0.71], [(ux + uy) * 0.71, (uy - ux) * 0.71], [-uy, ux], [uy, -ux], [-ux, -uy]];
    let best = null;
    dirs.forEach(([dx, dy], i) => {
      const reach = Math.abs(dx) * w / 2 + Math.abs(dy) * h / 2 + pad;
      const x = Math.max(L + w / 2, Math.min(R - w / 2, T.x + dx * reach)), y = Math.max(Tp + h / 2, Math.min(B - h / 2, T.y + dy * reach));
      const r = boxRect(x, y, w * 1.06, h * 1.1, 3); // the stamp is turned a little
      const onArrow = ln.pts.filter(p => p.x > r.left && p.x < r.right && p.y > r.top && p.y < r.bottom).length;
      const score = onArrow * 100 + (pin && pin.x > r.left && pin.x < r.right && pin.y > r.top && pin.y < r.bottom ? 5 : 0) + i;
      if (!best || score < best.score) best = { x, y, score };
    });
    if (best) { box.style.left = best.x + 'px'; box.style.top = best.y + 'px'; }
  }
  // a rival's announced strike on you failed
  function calledIt(ui, ev) {
    const s = ui.state, p = s.players[ev.pid];
    newsStamp(ui, ev.tile, p.color, 'CALLED IT', `${p.name} turned back at ${blockName(s, s.tiles[ev.tile])}`);
  }
  // a rival named your block and then never came
  function scaredOff(ui, ev) {
    const s = ui.state, p = s.players[ev.pid];
    newsStamp(ui, ev.tile, p.color, 'SCARED OFF', `${p.name} backed off ${blockName(s, s.tiles[ev.tile])}`, { cls: 'scared', rot: 5, sting: 'backoff' });
  }

  // ------------------------------------------------------------- handlers
  const handlers = {
    turnStart(ev, ui) {
      if (ev.pid !== HUMAN) return;
      const s = ui.state;
      if (s.night <= 1) banner('YOUR NIGHT', s.players[HUMAN].color, false, OV.MS); // only the first time: after that it just covers the board
      if (ev.income > 0) { floater($('cash'), `+$${ev.income}`, 'var(--win)', { delay: 250, dy: 30, rise: 14 }); sfx('clink', 0.8); }
      if (ev.bonus > 0) { floater($('cash'), `📦 +$${ev.bonus}`, '#ffe9a6', { delay: 700, dy: 30, rise: 14 }); sfx('coin'); }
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
      setTimeout(() => pulse(ui.labelEl ? ui.labelEl(ev.to) : ui.tileEl(ev.to), 'fx-pop', 350), t);
      play(ev.pid === HUMAN ? 'whoosh' : 'tick', ev, ui);
    },
    capture(ev, ui) {
      const s = ui.state, el = ui.tileEl(ev.to), c = colorOf(s, ev.pid);
      const old = colorOf(s, ev.prevOwner) || NEUTRAL[s.tiles[ev.to].type] || NEUTRAL._;
      if (ev.kind === 'hitHQ') lastHQHit = ev.to;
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
        const inc = (s.cfg.tiles[s.tiles[ev.to].type] || {}).income || 0;
        if (inc) floater(el, `-$${inc}/night`, 'var(--fail)', { delay: t + 120 });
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
      pulse(ui.labelEl ? ui.labelEl(ev.tile) : el, 'fx-pop', 350);
      if (ev.pid !== HUMAN) { play('tick', ev, ui); return; }
      floater(el, '🪙', '#fff', { ms: 420, rise: 14, dy: -10 });
      floater(el, `+${ev.n} 👤  -$${ev.cost != null ? ev.cost : ev.n * ui.state.cfg.economy.recruitCost}`, '#ffe9a6', { delay: 160, rise: 30 });
      sfx('coin');
    },
    build(ev, ui) {
      if (ui.fast) return;
      const el = ui.tileEl(ev.tile), B = (ui.state.cfg.business || {})[ev.kind] || {};
      pulse(el, ev.kind === 'racket' ? 'fx-neon' : 'fx-pop', 900);
      if (ev.pid === HUMAN) {
        const txt = ev.kind === 'racket' ? `RACKET ${B.incomeMult}×` : ev.kind === 'safehouse' ? `🛡 SAFEHOUSE +${B.defense}` : `🏛 FRONT +$${B.income}`;
        floater(el, txt, ev.kind === 'racket' ? '#ff8ce6' : '#cfe3ff', { big: true, rise: 40 });
        floater($('cash'), `-$${B.cost}`, 'var(--fail)', { dy: 30, rise: 14 });
        sfx('coin');
      } else play('tick', ev, ui);
    },
    contract(ev, ui) {
      if (ev.tile == null || ev.tile < 0) return;
      const el = ui.tileEl(ev.tile);
      if (ev.pid < 0) { if (!ui.fast) floater(el, '📜 unclaimed', '#aab3c5', { rise: 26 }); return; }
      const c = colorOf(ui.state, ev.pid), mine = ev.pid === HUMAN;
      if (ui.fast && !mine) return;
      floater(el, `📜 +$${ev.cash} +${ev.points}★`, mine ? '#ffe08a' : c, { big: mine, rise: 44, ms: 1300 });
      pulse(el, 'fx-pop', 500);
      if (mine) sfx('coin');
    },
    // tip-off: the arrow swings from your block to the new mark (ui.js draws it), a typewriter, TIPPED on the pin
    intent(ev, ui) {
      if (!ev.tipped || ev.by !== HUMAN) return;
      const ms = ui.fast ? 250 : 520;
      if (ui.swingIntent) ui.swingIntent(ev.pid, ev.from, ms);
      sfx('typewriter');
      newsStamp(ui, ev.tile, ui.state.players[HUMAN].color, 'TIPPED', '', { cls: 'small', small: true, delay: ms + 80, rot: -12, place: box => placeOffArrow(ui, ev.pid, box) });
    },
    intentResult(ev, ui) {
      if (ev.pid === HUMAN) return;
      if (ev.status === 'failed' && ev.defender === HUMAN) calledIt(ui, ev);
      else if (ev.status === 'dropped' && ev.defender === HUMAN) scaredOff(ui, ev);
      else if (ev.status === 'done' && ev.tippedBy === HUMAN && ev.defender !== HUMAN) {
        // your tip landed on another boss: the block flashes in YOUR colour for a beat (the capture wipe runs first)
        const el = ui.tileEl(ev.tile), me = ui.state.players[HUMAN].color, d = ui.fast ? 120 : 650;
        if (!el) return;
        el.style.setProperty('--tc', me);
        setTimeout(() => {
          pulse(el, 'fx-tipflash', 1000);
          floater(el, '📞 TIP PAID OFF', me, { big: !ui.fast, rise: 40, ms: 1500 });
          sfx('clink'); sfx('coin');
        }, d);
      }
    },
    era(ev, ui) {
      // the era card (ui.js) carries this moment; a banner on top of it was one overlay too many
      sfx('stinger', 0.7);
    },
    hqFall(ev, ui) {
      const s = ui.state, victim = s.players[ev.pid], killerC = colorOf(s, ev.by) || '#f0b83a';
      const from = lastHQHit >= 0 ? lastHQHit : (ev.flipped.length ? ev.flipped[0] : -1);
      const mine = ev.by === HUMAN, me = ev.pid === HUMAN, big = mine || me, step = ui.fast ? 30 : 110;
      if (from >= 0) {
        const dist = root.Engine && Engine.distances ? Engine.distances(s, from) : null;
        ev.flipped.forEach(id => {
          if (id === from) return;
          const d = dist ? (dist[id] || 1) : 1, delay = d * step + (ui.fast ? 0 : 250), el = ui.tileEl(id);
          wipe(el, victim.color, dirOf(s, from, id), delay, ui.fast ? 160 : 320, killerC);
          if (!ui.fast) punch(el, delay + 120, false);
        });
      }
      const pron = /^Mama|^Ma |Rosa|Lady|Madam/i.test(victim.name) ? 'SHE' : 'HE';
      const flee = ev.newHq >= 0 ? (me ? ' — YOU FLEE' : ` — ${pron} FLEES`) : '';
      banner(me ? 'YOUR HQ FALLS' + flee : `${victim.name.toUpperCase()}'S HQ FALLS${flee}`, killerC, big, ui.fast ? 700 : big ? 1100 : OV.MS);
      if (ev.newHq >= 0 && !ui.fast) setTimeout(() => { const n = ui.tileEl(ev.newHq); pulse(n, 'fx-pop', 600); floater(n, '🎩 flees here', victim.color, { rise: 30, ms: 1400 }); }, 900);
      shake(big);
      sfx('stinger', big ? 1 : 0.5);
      lastHQHit = -1;
    },
    eliminated(ev, ui) {
      const s = ui.state, victim = s.players[ev.pid], killerC = colorOf(s, ev.by) || '#f0b83a';
      const big = ev.by === HUMAN || ev.pid === HUMAN;
      banner(ev.pid === HUMAN ? 'YOU ARE FINISHED' : `${victim.name.toUpperCase()} IS FINISHED`, killerC, big, ui.fast ? 700 : big ? 1100 : OV.MS, ui.fast ? 0 : 1400);
      if (!ui.fast) sfx('lose', big ? 0.8 : 0.3);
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
