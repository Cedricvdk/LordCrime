// =====================================================================
//  TURF city generator: organic districts grown on a fine cell grid,
//  a river with a few bridges, and HQs placed by a fairness check
//  (instead of mirroring). Pure data, no DOM. Node: require, browser: CityGen.
//
//  Output: { cols, rows, cell: Int16Array (district id, -1 water),
//            districts: [{id, cells, x, y, type}], adj: [[ids]], hqs: [4 ids] }
//  CityGen.nameDistricts(cfg, districts, r) adds a unique d.name to each district (engine calls it).
// =====================================================================
(function (root) {
  const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function generate(cfg, r) {
    let best = null;
    for (let attempt = 0; attempt < cfg.map.attempts; attempt++) {
      const m = tryOnce(cfg, r);
      if (!m) continue;
      if (!best || m.unfair < best.unfair) best = m;
      if (m.unfair <= cfg.map.fairness) return m;
    }
    if (!best) throw new Error('city generation failed');
    return best;
  }

  function tryOnce(cfg, r) {
    const M = cfg.map, C = M.cols, R = M.rows, N = C * R;
    const ri = n => Math.floor(r() * n);
    const cell = new Int16Array(N).fill(-2); // -2 unassigned land, -1 water
    const idx = (x, y) => y * C + x;

    // ---- river: left -> right, wandering inside the middle band, 4-connected ----
    const bridgesAt = new Set();
    if (M.river) {
      let y = Math.floor(R * (0.4 + r() * 0.2));
      const lo = Math.floor(R * 0.3), hi = Math.ceil(R * 0.7) - 1;
      const path = [];
      for (let x = 0; x < C; x++) {
        cell[idx(x, y)] = -1; path.push([x, y]);
        const ny = Math.max(lo, Math.min(hi, y + (r() < 0.45 ? (r() < 0.5 ? -1 : 1) : 0)));
        if (ny !== y && x + 1 < C) cell[idx(x + 1, y)] = -1; // keep the bank watertight
        y = ny;
      }
      // bridges at spread-out columns (single cells, never on a river bend)
      const nb = M.bridges, used = [];
      for (let b = 0; b < nb; b++) {
        const want = Math.round((b + 0.5) * C / nb);
        for (let k = 0; k < C; k++) {
          const x = Math.min(C - 2, Math.max(1, want + (k % 2 ? -1 : 1) * Math.ceil(k / 2)));
          const [, py] = path[x];
          const straight = cell[idx(x, py - 1)] !== -1 && cell[idx(x, py + 1)] !== -1;
          if (straight && !used.includes(x)) { used.push(x); bridgesAt.add(idx(x, py)); break; }
        }
      }
      bridgesAt.forEach(i => { cell[i] = -2; });
    }

    // ---- grow districts from seeds ----
    const districts = [];
    const sizes = M.blockSizes;
    const land = []; for (let i = 0; i < N; i++) if (cell[i] === -2 && !bridgesAt.has(i)) land.push(i);
    const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const nSeeds = Math.round(land.length / avg);
    const newDistrict = (i, target) => { const d = { id: districts.length, cells: [i], target }; districts.push(d); cell[i] = d.id; return d; };
    bridgesAt.forEach(i => { const d = newDistrict(i, 1); d.bridge = true; });
    for (let tries = 0; districts.length - bridgesAt.size < nSeeds && tries < nSeeds * 20; tries++) {
      const i = land[ri(land.length)];
      if (cell[i] !== -2) continue;
      const x = i % C, y = (i / C) | 0;
      let crowded = false;
      for (let dy = -1; dy <= 1 && !crowded; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < C && ny < R && cell[idx(nx, ny)] >= 0) { crowded = true; break; }
      }
      if (!crowded) newDistrict(i, sizes[ri(sizes.length)]);
    }
    const frontier = d => {
      const out = [];
      d.cells.forEach(i => {
        const x = i % C, y = (i / C) | 0;
        for (const [dx, dy] of D4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= C || ny >= R) continue;
          const j = idx(nx, ny);
          if (cell[j] === -2 && !bridgesAt.has(j)) out.push(j);
        }
      });
      return out;
    };
    let active = districts.filter(d => !d.bridge);
    while (active.length) {
      const d = active[ri(active.length)];
      const f = d.cells.length < d.target ? frontier(d) : [];
      if (!f.length) { active = active.filter(a => a !== d); continue; }
      const j = f[ri(f.length)]; cell[j] = d.id; d.cells.push(j);
    }
    // leftovers join their smallest neighbouring district (or found a new one)
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < N; i++) {
        if (cell[i] !== -2) continue;
        const x = i % C, y = (i / C) | 0;
        let bestD = null;
        for (const [dx, dy] of D4) {
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= C || ny >= R) continue;
          const id = cell[idx(nx, ny)];
          if (id >= 0 && !districts[id].bridge && (!bestD || districts[id].cells.length < bestD.cells.length)) bestD = districts[id];
        }
        if (bestD && (bestD.cells.length < 7 || pass === 2)) { cell[i] = bestD.id; bestD.cells.push(i); }
        else if (pass === 2) newDistrict(i, 1);
        else if (!bestD) newDistrict(i, 1);
      }
    }

    // ---- adjacency + centroids ----
    const adjSets = districts.map(() => new Set());
    for (let y = 0; y < R; y++) for (let x = 0; x < C; x++) {
      const a = cell[idx(x, y)]; if (a < 0) continue;
      if (x + 1 < C) { const b = cell[idx(x + 1, y)]; if (b >= 0 && b !== a) { adjSets[a].add(b); adjSets[b].add(a); } }
      if (y + 1 < R) { const b = cell[idx(x, y + 1)]; if (b >= 0 && b !== a) { adjSets[a].add(b); adjSets[b].add(a); } }
    }
    const adj = adjSets.map(s => [...s]);
    districts.forEach(d => {
      let sx = 0, sy = 0; d.cells.forEach(i => { sx += i % C; sy += (i / C) | 0; });
      d.x = sx / d.cells.length + 0.5; d.y = sy / d.cells.length + 0.5;
    });
    const dist2 = (d, px, py) => (d.x - px) ** 2 + (d.y - py) ** 2;
    const bfs = (from, ok) => {
      const dist = new Array(districts.length).fill(Infinity); dist[from] = 0; const q = [from];
      while (q.length) { const a = q.shift(); for (const b of adj[a]) if (dist[b] === Infinity && ok(b)) { dist[b] = dist[a] + 1; q.push(b); } }
      return dist;
    };

    // ---- types ----
    districts.forEach(d => { d.type = d.bridge ? 'bridge' : null; });
    const free = () => districts.filter(d => !d.type);
    const nearest = (px, py, pool) => pool.slice().sort((a, b) => dist2(a, px, py) - dist2(b, px, py));
    // HQs near the four corners (TL, BR, BL, TR -> human 0 sits top-left, opponents diagonal)
    const ix = M.hqInset;
    const anchors = [[C * ix, R * ix], [C * (1 - ix), R * (1 - ix)], [C * ix, R * (1 - ix)], [C * (1 - ix), R * ix]];
    const hqs = anchors.map(([ax, ay]) => {
      const d = nearest(ax, ay, free().filter(f => f.cells.length >= 2))[0];
      d.type = 'hq'; return d.id;
    });
    // casinos in the heart of town
    nearest(C / 2, R / 2, free()).slice(0, M.casinos).forEach(d => { d.type = 'casino'; });
    // parks: impassable greenery (not next to an HQ)
    const parkPool = free().filter(d => !adj[d.id].some(n => districts[n].type === 'hq'));
    for (let k = 0; k < M.parks && parkPool.length; k++) parkPool.splice(ri(parkPool.length), 1)[0].type = 'park';
    const walk = b => districts[b].type !== 'park';
    const hqDist = hqs.map(h => bfs(h, walk));
    // docks: contested prizes halfway between neighbouring bosses (early contact)
    [[0, 3], [3, 1], [1, 2], [2, 0]].forEach(([a, b]) => {
      const pick = free().filter(d => Math.abs(hqDist[a][d.id] - hqDist[b][d.id]) <= 1)
        .sort((p, q) => (hqDist[a][p.id] + hqDist[b][p.id]) - (hqDist[a][q.id] + hqDist[b][q.id]))[0];
      if (pick) pick.type = 'docks';
    });
    // the rest: richer blocks toward the centre
    const maxR = Math.hypot(C / 2, R / 2);
    free().forEach(d => {
      const c = 1 - Math.hypot(d.x - C / 2, d.y - R / 2) / maxR; // 0 edge .. 1 centre
      const w = { tenement: 6 * (1.3 - c), shop: 3, club: 0.4 + 2.2 * c };
      let x = r() * (w.tenement + w.shop + w.club);
      d.type = (x -= w.tenement) < 0 ? 'tenement' : (x -= w.shop) < 0 ? 'shop' : 'club';
    });

    // ---- validity + fairness ----
    const walkable = districts.filter(d => walk(d.id)).map(d => d.id);
    const reach = bfs(walkable[0], walk);
    if (walkable.some(id => reach[id] === Infinity)) return null;
    const income = d => (cfg.tiles[d.type] || {}).income || 0;
    const scoreOf = dist => districts.reduce((sum, d) => {
      const k = dist[d.id];
      return k > 0 && k <= M.fairRadius && d.type !== 'hq' ? sum + (income(d) + 1) / (k + 1) : sum;
    }, 0);
    let score = hqDist.map(scoreOf);
    // compensation: upgrade plain blocks near the weakest HQ until values are close
    const UP = { tenement: 'shop', shop: 'club' };
    for (let k = 0; k < 24 && Math.max(...score) / Math.min(...score) - 1 > M.fairness * 0.6; k++) {
      const w = score.indexOf(Math.min(...score));
      const pool = districts.filter(d => UP[d.type] && hqDist[w][d.id] >= 2 && hqDist[w][d.id] <= M.fairRadius
        && hqDist.every((o, j) => j === w || o[d.id] > hqDist[w][d.id]));
      if (!pool.length) break;
      const d = pool[ri(pool.length)]; d.type = UP[d.type];
      score = hqDist.map(scoreOf);
    }
    const casinoD = hqDist.map(dist => Math.min(...districts.filter(d => d.type === 'casino').map(d => dist[d.id])));
    const rivalD = hqDist.map((dist, i) => Math.min(...hqs.filter((h, j) => j !== i).map(h => dist[h])));
    const spread = a => Math.max(...a) - Math.min(...a);
    if (Math.min(...rivalD) < M.minHqDistance) return null;
    const unfair = Math.max(...score) / Math.min(...score) - 1 + 0.08 * spread(casinoD) + 0.08 * spread(rivalD);

    districts.forEach(d => { delete d.target; delete d.bridge; });
    return { cols: C, rows: R, cell, districts, adj, hqs, unfair };
  }

  // WO-20261211-1005-3: give every district a unique display name from cfg.names[type] (see js/config.js).
  // r is a seeded RNG (js/engine.js passes one derived from the game seed, so the main RNG stream and the
  // balance are untouched and the Daily City reads the same for everyone). Mutates d.name; returns districts.
  function nameDistricts(cfg, districts, r) {
    const used = new Set(), lists = {}, STEM = /\{n\}/;
    const numbered = stem => {                       // "Pier {n}" -> "Pier 9" (unused number)
      for (let k = 0; k < 60; k++) { const nm = stem.replace(STEM, String(2 + Math.floor(r() * (20 + k * 2)))); if (!used.has(nm)) return nm; }
      for (let n = 2; ; n++) { const nm = stem.replace(STEM, String(n)); if (!used.has(nm)) return nm; }
    };
    const fallback = { tenement: 'Block {n}', shop: 'Shops {n}', club: 'Club {n}', casino: 'Casino {n}', docks: 'Pier {n}',
      bridge: 'Bridge {n}', hq: 'House {n}', park: 'Park {n}' };
    for (const d of districts) {
      const type = d.type;
      if (!lists[type]) {
        const src = ((cfg.names || {})[type] || []).slice();
        for (let i = src.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [src[i], src[j]] = [src[j], src[i]]; }
        lists[type] = { queue: src, stems: src.filter(x => STEM.test(x)) };
      }
      const L = lists[type];
      let name = null;
      while (L.queue.length && !name) { const x = L.queue.shift(); const nm = STEM.test(x) ? numbered(x) : x; if (!used.has(nm)) name = nm; }
      if (!name) name = numbered(L.stems.length ? L.stems[Math.floor(r() * L.stems.length)] : (fallback[type] || 'Block {n}'));
      used.add(name); d.name = name;
    }
    return districts;
  }

  const CityGen = { generate, nameDistricts };
  if (typeof module !== 'undefined' && module.exports) module.exports = CityGen;
  else root.CityGen = CityGen;
})(typeof window !== 'undefined' ? window : globalThis);
