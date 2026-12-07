// =====================================================================
//  TURF tutorial — an illustrated "How to play" sheet, page by page.
//  Opened from the start card (next to the difficulty choice) and from
//  the in-game rules card. Every number is read from CONFIG, so the
//  sheet stays correct when the balance changes.
//
//  Tutorial.open(cfg, onClose) draws into the shared #overlay / #card.
//  Keys: ← → to flip pages, Enter/Space for next, Esc to close.
// =====================================================================
(function (root) {
  'use strict';
  const $ = id => document.getElementById(id);
  const YOU = '#e8b730', RED = '#d8434a', BLUE = '#3f8fd9', GREEN = '#3fae6a', GREY = '#29303f', LINE = '#0a0d14';

  // ---------------------------------------------------------------- tiny SVG kit
  // A "block": a slightly irregular quad (the city is organic), with an icon and a goon count.
  function quad(x, y, w, h, j) {
    const a = j || 0;
    return [[x + a, y], [x + w, y + a], [x + w - a, y + h], [x, y + h - a]].map(p => p.join(',')).join(' ');
  }
  function block(o) {
    const { x, y, w = 90, h = 70, fill = GREY, icon = '', goons, j = 4, glow, hatch, label } = o;
    const cx = x + w / 2, cy = y + h / 2;
    let s = `<polygon points="${quad(x, y, w, h, j)}" fill="${fill}" stroke="${glow || LINE}" stroke-width="${glow ? 4 : 3}" stroke-linejoin="round"${glow ? ' class="tut-glow"' : ''}/>`;
    if (hatch) s += `<polygon points="${quad(x, y, w, h, j)}" fill="url(#tutHatch)"/>`;
    if (icon) s += `<text x="${cx}" y="${cy - (goons !== undefined ? 6 : -8)}" font-size="26" text-anchor="middle" class="tut-emo">${icon}</text>`;
    if (goons !== undefined) {
      s += `<circle cx="${cx}" cy="${cy + 20}" r="13" fill="#0b0e15" stroke="${fill === GREY ? '#8a8f9c' : fill}" stroke-width="2"/>`
        + `<text x="${cx}" y="${cy + 26}" font-size="16" font-weight="900" fill="#fff" text-anchor="middle">${goons}</text>`;
    }
    if (label) s += `<text x="${cx}" y="${y + h + 18}" font-size="13" fill="#8a8f9c" text-anchor="middle">${label}</text>`;
    return s;
  }
  const txt = (x, y, t, o = {}) => `<text x="${x}" y="${y}" font-size="${o.size || 15}" fill="${o.fill || '#e7e0cc'}" text-anchor="${o.anchor || 'middle'}" font-weight="${o.weight || 600}"${o.cls ? ` class="${o.cls}"` : ''}>${t}</text>`;
  const arrow = (x1, y1, x2, y2, c = '#fff') => `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${c}" stroke-width="4" marker-end="url(#tutArrow)" stroke-dasharray="8 5" class="tut-march"/>`;
  function die(x, y, n, c) { // a d6 face
    const P = { 1: [[0, 0]], 2: [[-1, -1], [1, 1]], 3: [[-1, -1], [0, 0], [1, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]] }[n];
    return `<rect x="${x - 17}" y="${y - 17}" width="34" height="34" rx="7" fill="#f4efe0" stroke="${c}" stroke-width="3"/>`
      + P.map(([a, b]) => `<circle cx="${x + a * 9}" cy="${y + b * 9}" r="3.6" fill="#1b1810"/>`).join('');
  }
  function svg(body, h = 200) {
    return `<svg class="tut-pic" viewBox="0 0 560 ${h}" role="img" aria-hidden="true">
      <defs>
        <marker id="tutArrow" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#fff"/></marker>
        <pattern id="tutHatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="8" fill="rgba(0,0,0,.55)"/></pattern>
      </defs>${body}</svg>`;
  }

  // ---------------------------------------------------------------- the pages
  function pages(c) {
    const T = c.tiles, B = c.business, H = c.heat, E = c.eras, K = c.combat;
    const ce = (c.events.find(e => e.contract) || {}).contract || { cash: 0, points: 0 };
    const pct = Math.round(c.victory.dominance * 100);

    // 1. the goal: a little city, four bosses in the corners
    const cols = [[YOU, YOU, GREY, BLUE, BLUE], [YOU, GREY, GREY, GREY, BLUE], [GREEN, GREY, GREY, GREY, RED], [GREEN, GREEN, GREY, RED, RED]];
    const hq = { '0,0': 1, '0,4': 1, '3,0': 1, '3,4': 1 };
    let city = '';
    cols.forEach((row, r) => row.forEach((f, k) => {
      city += block({ x: 30 + k * 102, y: 6 + r * 46, w: 100, h: 44, fill: f, j: (r + k) % 2 ? 5 : 2, icon: hq[r + ',' + k] ? '🎩' : '' });
    }));
    city += txt(81, 225, '▲ that\'s you', { fill: YOU, weight: 800 });

    // 3. a fight
    const fight = block({ x: 30, y: 20, w: 120, h: 90, fill: YOU, icon: '🎩', goons: 6 })
      + arrow(160, 65, 240, 65)
      + block({ x: 250, y: 20, w: 120, h: 90, fill: GREY, icon: '🏪', goons: 1 })
      + `<rect x="390" y="35" width="150" height="60" rx="8" fill="rgba(8,10,15,.96)" stroke="#3ee07a" stroke-width="2"/>`
      + txt(465, 62, 'WIN 92%', { fill: '#3ee07a', size: 22, weight: 900 })
      + txt(465, 84, 'send 5 goons', { fill: '#8a8f9c', size: 13 })
      + txt(90, 150, 'You: 5 sent +', { anchor: 'middle', size: 16 }) + die(170, 145, 3, YOU) + txt(205, 151, '= 8', { size: 18, weight: 900, anchor: 'start' })
      + txt(310, 150, 'Them: 1 local +', { size: 16 }) + die(395, 145, 4, '#8a8f9c') + txt(430, 151, '= 5', { size: 18, weight: 900, anchor: 'start' })
      + txt(280, 190, 'Higher total wins. A tie goes to the defender.', { fill: '#8a8f9c', size: 14 });

    // 4. money: a connected chain pays, a cut-off block doesn't
    const coin = (x, y, v) => `<g class="tut-float"><circle cx="${x}" cy="${y}" r="14" fill="#f0b83a" stroke="#7a5a10" stroke-width="2"/>${txt(x, y + 5, '$' + v, { fill: '#2a1d00', size: 13, weight: 900 })}</g>`;
    const money = block({ x: 20, y: 50, w: 100, h: 80, fill: YOU, icon: '🎩' }) + block({ x: 122, y: 50, w: 100, h: 80, fill: YOU, icon: '🏪' })
      + block({ x: 224, y: 50, w: 100, h: 80, fill: YOU, icon: '🎷' }) + block({ x: 326, y: 50, w: 100, h: 80, fill: RED, icon: '🏚' })
      + block({ x: 428, y: 50, w: 110, h: 80, fill: YOU, icon: '🎰', hatch: true })
      + coin(70, 28, T.hq.income) + coin(172, 28, T.shop.income) + coin(274, 28, T.club.income)
      + txt(483, 30, 'cut off: $0', { fill: '#ff4d5a', weight: 800 })
      + txt(170, 160, 'connected to your 🎩 HQ → pays every night', { fill: '#3ee07a', size: 14 })
      + txt(483, 160, 'a rival is in the way', { fill: '#8a8f9c', size: 13 });

    // 6. special blocks
    const specials = [
      ['🎰', T.casino.label, 'big dice payouts'], ['⚓', T.docks.label, `goons for $${T.docks.recruitCost}`],
      ['🚓', T.precinct.label, `−${T.precinct.heatDecay} heat/night`], ['🌉', T.bridge.label, 'crosses the river'], ['🌳', T.park.label, 'no entry'],
    ].map(([g, n, d], i) => block({ x: 14 + i * 110, y: 14, w: 96, h: 74, icon: g, fill: i === 4 ? '#1c2a1e' : GREY, label: '' })
      + txt(62 + i * 110, 112, n, { weight: 800, size: 15 }) + txt(62 + i * 110, 132, d, { fill: '#8a8f9c', size: 12 })).join('')
      + `<path d="M0,170 C140,150 200,190 300,172 S460,150 560,172 L560,200 L0,200 Z" fill="#163049" opacity=".9"/>`
      + txt(280, 192, '~ the river: cross at a bridge ~', { fill: '#9cc7ef', size: 13 });

    // 7. heat
    const lit = 4;
    let meter = '';
    for (let i = 0; i < H.max; i++) meter += `<rect x="${120 + i * 26}" y="30" width="20" height="38" rx="3" fill="${i < lit ? (i >= 7 ? '#c41d2b' : '#e0552d') : '#232a38'}"/>`;
    const heat = txt(60, 56, '🔥 HEAT', { weight: 900, size: 16, fill: '#ffb347' }) + meter
      + txt(120 + H.max * 26 + 30, 56, `${lit} heat = ${Math.round(lit * H.raidChancePerHeat * 100)}% raid`, { anchor: 'start', size: 15, fill: '#ff4d5a', weight: 800 })
      + (H.takeNeutral ? txt(140, 120, `Take a block +${H.takeNeutral}`, { size: 14 }) : txt(140, 120, 'Grabbing empty blocks: no heat', { size: 14, fill: '#8a8f9c' })) + txt(140, 142, `Hit a rival +${H.hitRival}`, { size: 14 }) + txt(140, 164, `Hit an HQ +${H.hitHQ}`, { size: 14 })
      + arrow(250, 140, 300, 140)
      + txt(430, 112, '🚨 A raid:', { size: 15, weight: 800, fill: '#ff4d5a' })
      + txt(430, 134, `halves your ${H.raidStacks} biggest crews`, { size: 14 }) + txt(430, 156, `and shuts ${H.raidRackets} rackets`, { size: 14 })
      + txt(280, 195, `Heat falls ${H.decay} a night. 🚓 Precincts and a $${H.bribeCost} bribe cool it faster.`, { fill: '#3ee07a', size: 14 });

    // 8. eras and points
    let eras = '';
    for (let i = 0; i < E.count; i++) {
      const x = 20 + i * 180;
      eras += `<rect x="${x}" y="14" width="168" height="44" rx="6" fill="#1d170a" stroke="#5a4620"/>`
        + txt(x + 84, 33, `ERA ${i + 1}`, { fill: '#f0b83a', size: 13, weight: 900 }) + txt(x + 84, 50, `${E.names[i] || ''} · ${E.nights} nights`, { size: 12, fill: '#8a8f9c' });
    }
    const pod = (x, h, place, pts, col) => `<rect x="${x}" y="${180 - h}" width="70" height="${h}" fill="${col}" stroke="${LINE}" stroke-width="2"/>`
      + txt(x + 35, 180 - h + 22, place, { size: 18, weight: 900, fill: '#0b0e15' }) + txt(x + 35, 180 - h - 8, pts + '★', { fill: '#f0b83a', weight: 900, size: 15 });
    const score = eras
      + txt(140, 80, 'Most blocks', { weight: 800 }) + pod(35, 50, '2', E.turf[1], '#8a8f9c') + pod(105, 66, '1', E.turf[0], YOU) + pod(175, 38, '3', E.turf[2], '#8a8f9c')
      + txt(420, 80, 'Most income', { weight: 800 }) + pod(315, 50, '2', E.income[1], '#8a8f9c') + pod(385, 66, '1', E.income[0], YOU) + pod(455, 38, '3', E.income[2], '#8a8f9c')
      + txt(280, 198, 'At the end of every era, the top bosses score ★', { fill: '#8a8f9c', size: 13 });

    return [
      { t: 'Run the city', pic: svg(city, 235),
        p: `You're the <b style="color:${YOU}">yellow</b> boss. Three rivals start in the other corners. Grey blocks belong to no one yet. <b>Take blocks, make money, score the most ★ points</b> by the end of night ${E.nights * E.count}.` },
      { t: 'Blocks and goons', pic: svg(block({ x: 60, y: 20, w: 150, h: 120, fill: YOU, icon: '🎩', goons: c.start.hqGoons, label: 'your HQ' })
          + block({ x: 212, y: 30, w: 120, h: 100, fill: YOU, icon: '🏚', goons: 2, label: 'your block' })
          + block({ x: 350, y: 30, w: 130, h: 100, fill: GREY, icon: '🏪', goons: T.shop.locals, label: 'neutral: locals defend' }), 175),
        p: `The number on a block is its <b>goons</b> (your crew). Your <b>🎩 HQ</b> defends with +${K.hqBonus}. Press <kbd>R</kbd> to hire a goon for $${c.economy.recruitCost}. ${K.keepOne ? 'The last goon on a block always stays to <b>hold the corner</b>.' : ''}` },
      { t: 'Take a block', pic: svg(fight, 200),
        p: `<b>Left-click your block, then right-click a glowing neighbour.</b> You roll goons sent + 🎲, they roll defenders + 🎲. The popup shows your <b style="color:#3ee07a">WIN %</b> before you commit. Scroll to send more. Win by ${K.momentumMargin}+ and your crew is <b>🔥 on a roll</b>: it can attack again.` },
      { t: 'Make money', pic: svg(money, 175),
        p: `Each night, every block <b>connected to your HQ</b> pays you. A block a rival cuts off (striped) pays nothing, so <b>cut your rivals off</b> too. Spend cash on goons and businesses.` },
      { t: 'One business per block',
        pic: `<div class="tut-biz">
          <div><i class="neonmark">$</i><b>Racket</b><span>$${B.racket.cost}</span><em>${B.racket.incomeMult}× income. Whoever takes the block loots $${B.racket.loot}.</em><kbd>${B.racket.key}</kbd></div>
          <div><i>🛡</i><b>Safehouse</b><span>$${B.safehouse.cost}</span><em>+${B.safehouse.defense} defence. Hard to take.</em><kbd>${B.safehouse.key}</kbd></div>
          ${B.front ? `<div><i>🏛</i><b>Front</b><span>$${B.front.cost}</span><em>+$${B.front.income} a night and −${B.front.heatDecay} heat.</em><kbd>${B.front.key}</kbd></div>` : ''}</div>`,
        p: `Select one of your blocks and press a key. Money or muscle: a racket pays double but gets looted when the block falls.` },
      { t: 'Special blocks', pic: svg(specials, 200),
        p: `Casinos pay the most, docks sell cheap goons and a precinct cools your heat. Bridges are <b>chokepoints</b> over the river.` },
      { t: 'Watch your heat', pic: svg(heat, 205),
        p: `Hitting rivals adds heat. When you end the night, the cops raid you with the chance shown up top (${Math.round(H.raidChancePerHeat * 100)}% per heat point). Press <kbd>B</kbd> to <b>bribe</b> once a night: −${H.bribeAmount} heat.` },
      { t: 'Score points', pic: svg(score, 205),
        p: `${E.count} eras of ${E.nights} nights. At each era's end you score for <b>turf</b> and for <b>income</b>, so a rich boss can beat a big one. Extra ★: 📜 contracts (+${ce.points}★ and $${ce.cash}) and taking a rival 🎩 HQ (+${c.hqFall.points}★). <b>Or own ${pct}% of the city and win on the spot.</b>` },
      { t: 'Cheat sheet',
        pic: `<div class="tut-keys">
          <span><kbd>left-click</kbd></span><em>select your block</em>
          <span><kbd>right-click</kbd></span><em>attack or move to a glowing block</em>
          <span><kbd>wheel</kbd> <kbd>+</kbd> <kbd>−</kbd></span><em>send more or fewer goons</em>
          <span><kbd>R</kbd> <kbd>Shift+R</kbd></span><em>hire 1 or 5 goons</em>
          <span><kbd>K</kbd> <kbd>S</kbd></span><em>build a racket or safehouse</em>
          <span><kbd>B</kbd></span><em>bribe the cops (−${H.bribeAmount} heat)</em>
          <span><kbd>U</kbd></span><em>undo (not after a fight)</em>
          <span><kbd>Space</kbd></span><em>end the night</em>
          <span><kbd>H</kbd></span><em>rules, any time</em></div>`,
        p: `<b>Tip:</b> take neutral blocks first, keep your HQ guarded, and read the 📰 street news for tomorrow's event.` },
    ];
  }

  // ---------------------------------------------------------------- the sheet
  let open = null; // { i, list, onClose }

  function draw() {
    const { i, list } = open, pg = list[i], last = i === list.length - 1;
    const card = $('card');
    card.className = 'card tut';
    card.innerHTML = `<div class="eyebrow">HOW TO PLAY · ${i + 1} / ${list.length}</div>
      <h2>${pg.t}</h2>
      <div class="tut-art">${pg.pic}</div>
      <p class="tut-p">${pg.p}</p>
      <div class="tut-dots">${list.map((_, k) => `<button data-k="${k}" class="${k === i ? 'on' : ''}" aria-label="Page ${k + 1}"></button>`).join('')}</div>
      <div class="row">
        <button class="btn ghost" id="tutBack"${i === 0 ? ' disabled' : ''}>◂ Back</button>
        <button class="btn ghost" id="tutClose">Close</button>
        <div class="spacer"></div>
        <button class="btn big" id="ovGo">${last ? 'Got it ▸' : 'Next ▸'}</button>
      </div>`;
    $('overlay').classList.remove('hidden');
    $('ovGo').onclick = () => (last ? close() : go(1));
    $('tutBack').onclick = () => go(-1);
    $('tutClose').onclick = close;
    card.querySelectorAll('.tut-dots button').forEach(b => b.onclick = () => { open.i = +b.dataset.k; draw(); });
    $('ovGo').focus();
  }
  function go(d) { open.i = Math.max(0, Math.min(open.list.length - 1, open.i + d)); draw(); }
  function close() {
    const cb = open && open.onClose;
    open = null;
    $('overlay').classList.add('hidden');
    if (cb) cb();
  }

  // Capture phase, so ui.js's own Escape/Enter handling doesn't also fire.
  document.addEventListener('keydown', e => {
    if (!open) return;
    const k = e.key;
    if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (k === 'Escape') close(); else go(k === 'ArrowRight' ? 1 : -1);
    }
  }, true);

  root.Tutorial = {
    open(cfg, onClose) { open = { i: 0, list: pages(cfg || root.CONFIG), onClose }; draw(); },
    get isOpen() { return !!open; },
  };
})(window);
