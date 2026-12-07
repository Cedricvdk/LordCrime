// =====================================================================
//  TURF — all tunable numbers live here. Change a value, reload, play.
//  The balance sim (node tools/sim.js) reads this same file.
// =====================================================================
(function (root) {
  const CONFIG = {
    map: {
      cols: 26, rows: 18,          // fine cell grid; districts are grown on it
      blockSizes: [1, 2, 2, 3, 3, 3, 4, 4, 5, 6], // cells per district (random pick)
      river: true, bridges: 3,     // a river splits the city; bridges are chokepoints
      casinos: 3,                  // the richest districts nearest the centre
      parks: 6,                    // impassable districts
      precincts: 3,                // capturable: owning one cools your heat
      hqInset: 0.28,               // HQs sit this far in from each corner
      minHqDistance: 5,            // steps between neighbouring HQs (at least)
      fairRadius: 4,               // fairness check: value of blocks within this many steps of each HQ
      fairness: 0.12,              // accept a city when HQ values differ by at most ~12%
      attempts: 60,
    },

    // District types. income = $ per night for the owner. locals = neutral defenders.
    tiles: {
      tenement: { label: 'Tenements', income: 1, locals: 1, passable: true },
      shop:     { label: 'Shops',     income: 2, locals: 1, passable: true },
      club:     { label: 'Nightclub', income: 3, locals: 3, passable: true },
      casino:   { label: 'Casino',    income: 5, locals: 4, passable: true, incomeDice: [2, 6, -2] }, // pays 2d6-2
      docks:    { label: 'Docks',     income: 2, locals: 2, passable: true, recruitCost: 2 },        // cheap goons: contested
      precinct: { label: 'Precinct',  income: 0, locals: 5, passable: true, heatDecay: 2, takeHeat: 3 }, // buy the cops
      bridge:   { label: 'Bridge',    income: 0, locals: 0, passable: true },
      hq:       { label: 'HQ',        income: 3, locals: 0, passable: true },
      park:     { label: 'Park',      income: 0, locals: 0, passable: false },
    },

    turns: { rotate: false },      // true: the first seat moves one place each night. Tested in round 3: it did not fix
                                   // seat 1's edge (that comes from its HQ sitting diagonally opposite you) and it
                                   // cost the human seat its first-mover edge (normal vs 3x easy 41% -> 31%).

    start: { cash: 16, hqGoons: 7, seatCash: [0, 1, 3, 4] }, // later seats get catch-up cash (moving first is an edge)

    economy: {
      recruitCost: 3,              // $ per goon (docks are cheaper)
      overheadFrom: 20,            // Payroll: each block past this many costs overhead $ a night
      overhead: 3,
      connectedOnly: true,         // only blocks connected to your HQ pay (cut rivals off!)
    },

    combat: {
      // Each side rolls one die: attack = goons sent + die, defence = defenders + bonus + die.
      // Attacker needs strictly more (ties: defender). Winner keeps the margin (max its crew).
      die: 6,
      momentumMargin: 4,           // win by this much -> survivors stay fresh ("on a roll")
      keepOne: true,               // "Hold the corner": a block's last goon never leaves it
      hqBonus: 6,                  // defence bonus of a boss's HQ
    },

    // One business per block: the economy-vs-strength choice.
    business: {
      racket:    { label: 'Racket',    key: 'K', cost: 8, incomeMult: 2, loot: 8, text: '2× income. Raids shut it, and whoever takes the block loots $8.' },
      safehouse: { label: 'Safehouse', key: 'S', cost: 6, defense: 2, text: '+2 defence' },
    },

    heat: {
      max: 10,
      raidChancePerHeat: 0.04,     // end of your night: raid chance = heat x this
      takeNeutral: 0,              // grabbing unowned blocks is quiet; heat comes from hitting rivals
      hitRival: 2,
      hitHQ: 3,
      decay: 2,                    // per night (+ precincts you own)
      raidStacks: 3,               // a raid halves your N biggest crews
      raidRackets: 2,              // ...and shuts down your N richest rackets
      raidResetTo: 2,
      bribeCost: 5,                // pay off the cops once a night...
      bribeAmount: 4,              // ...and your heat drops by this much
      bribesPerNight: 1,
    },

    // Street news: one event per night, announced a night ahead. weight = [era1, era2, era3]
    // (the deck escalates). Modifiers: attackBonus, heatMult, incomeMult, fedsRaid, contract.
    events: [
      { id: 'quiet',     weight: [4, 2, 1], label: 'Quiet night', text: 'Nothing moving tonight.' },
      { id: 'contract',  weight: [3, 3, 2], label: 'Contract',    text: 'Whoever holds the marked block at dawn collects $10 and 1 point.', contract: { cash: 10, points: 1 } },
      { id: 'boom',      weight: [2, 2, 1], label: 'Boom times',  text: 'The money is flowing. All income +50%.', incomeMult: 1.5 },
      { id: 'gangwar',   weight: [1, 2, 3], label: 'Gang war',    text: 'Blood in the streets: +1 to every attack roll.', attackBonus: 1 },
      { id: 'crackdown', weight: [1, 2, 2], label: 'Crackdown',   text: 'Cops on every corner. Heat gains are doubled.', heatMult: 2 },
      { id: 'feds',      weight: [0, 1, 2], label: 'The Feds',    text: 'At dawn the Feds raid whoever has the most heat.', fedsRaid: true },
    ],

    // Three eras; at the end of each, bosses score points by rank. Most points after the last era wins.
    eras: {
      nights: 8, count: 3,         // 24 nights in all
      turf:   [5, 3, 1, 0],        // points for 1st..4th most blocks
      income: [4, 2, 1, 0],        // points for 1st..4th income (the economic path)
      names: ['Prohibition', 'The Roaring Years', 'The Reckoning'],
    },

    // When an HQ falls the boss is NOT out: the attacker loots and grabs the surroundings,
    // the boss flees to their strongest block. Out only when they own nothing.
    hqFall: {
      points: 2,                   // points for taking a rival HQ
      cashShare: 0.5,              // share of the victim's cash looted
      flipRadius: 1,               // victim's blocks this many steps from the HQ flip to the attacker
      goonsKept: 0.5,
    },

    victory: {
      dominance: 0.7,              // own this share of all walkable blocks = instant win (paint the city!)
    },

    players: [
      { name: 'You',          color: '#e8b730', ai: null },
      { name: 'Mama Rosa',    color: '#d8434a', ai: 'aggressive' },
      { name: 'Silk Malone',  color: '#3f8fd9', ai: 'greedy' },
      { name: 'The Deacon',   color: '#3fae6a', ai: 'cautious' },
    ],
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
  else root.CONFIG = CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
