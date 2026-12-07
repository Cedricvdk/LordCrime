// =====================================================================
//  TURF — all tunable numbers live here. Change a value, reload, play.
//  The balance sim (node tools/sim.js) reads this same file.
// =====================================================================
(function (root) {
  const CONFIG = {
    map: {
      width: 10, height: 10,       // must be even (map is mirrored 4 ways for fairness)
      parksPerQuadrant: 2,         // impassable filler (parks / rail yards)
      precinctsPerQuadrant: 1,     // impassable, raise heat of neighbours
      hqPos: [1, 1],               // HQ position in the top-left quadrant
    },

    // Tile types. income = $ per night for the owner. locals = neutral defenders.
    tiles: {
      tenement: { label: 'Tenements', income: 1, locals: 1, weight: 6, passable: true },
      shop:     { label: 'Shops',     income: 2, locals: 1, weight: 3, passable: true },
      club:     { label: 'Nightclub', income: 3, locals: 3, weight: 1, passable: true },
      // casino pays incomeDice (2d6-2 = avg 5, swingy). centre 2x2 only
      casino:   { label: 'Casino',    income: 5, locals: 4, weight: 0, passable: true, incomeDice: [2, 6, -2] },
      hq:       { label: 'HQ',        income: 3, locals: 0, weight: 0, passable: true, defenseBonus: 4 },
      precinct: { label: 'Precinct',  income: 0, locals: 0, weight: 0, passable: false },
      park:     { label: 'Park',      income: 0, locals: 0, weight: 0, passable: false },
    },

    start: { cash: 10, hqGoons: 7 },   // sim: 5 goons -> one capture on night 1, then a stall

    economy: {
      recruitCost: 3,              // $ per goon
      overheadFrom: 20,            // Payroll: each block past this many costs overhead $ a night
      overhead: 1,
      upkeepPerGoon: 0,            // $ per goon per night (0 = off)
      connectedOnly: true,         // only blocks connected to your HQ pay (cut rivals off!)
    },

    combat: {
      // Each side rolls one die: attack = goons sent + die, defence = defenders + bonus + die.
      // Attacker needs strictly more (ties: defender). Winner keeps the margin (max its crew).
      die: 6,
      momentumMargin: 4,
      keepOne: true,               // "Hold the corner": a block's last goon never leaves it           // win by this much -> survivors stay fresh ("on a roll")
    },

    rackets: {
      cost: 8,                     // set up a racket on an owned block
      incomeMult: 2,               // racket doubles the block's income
      loot: 8,                     // a rival who takes the block loots this and wrecks it
    },

    heat: {
      max: 10,                     // heat cap
      raidChancePerHeat: 0.04,     // end of your night: raid chance = heat x this (10 heat = 40%; 0.08 gave ~4 raids per player)
      takeNeutral: 1,
      hitRival: 2,
      hitHQ: 3,
      nearPrecinct: 1,             // extra heat for taking a block next to a precinct
      decay: 2,                    // per night (1: heat mostly left via raids)
      raidStacks: 3,               // raid halves your N biggest crews
      raidRackets: 2,              // ...and shuts down your N richest rackets (makes ignoring heat cost something)
      raidResetTo: 2,
      bribeCost: 5,                // pay off the precinct...
      bribeAmount: 10,             // ...and your heat is wiped clean
      bribesPerNight: 1,
    },

    // One street event per night, announced a night ahead. Fields are modifiers the engine reads:
    // attackBonus, bribeMult, heatMult, incomeMult, underdogCash, fedsRaid.
    events: [
      { id: 'quiet',     weight: 4, label: 'Quiet night',     text: 'Nothing special on the streets.' },
      { id: 'gangwar',   weight: 2, label: 'Gang war',        text: 'Blood in the streets: +1 to every attack roll.', attackBonus: 1 },
      { id: 'crackdown', weight: 2, label: 'Crackdown',       text: 'Cops on every corner: all heat gained is doubled.', heatMult: 2 },
      { id: 'boom',      weight: 2, label: 'Boom times',      text: 'Money flows: all income +50%.', incomeMult: 1.5 },
      { id: 'feds',      weight: 1, label: 'The Feds',        text: 'At dawn the Feds raid whoever has the most heat.', fedsRaid: true },
    ],

    elimination: {
      tilesGoTo: 'captor',         // 'captor' | 'neutral'
      goonsKept: 0.5,              // fraction of the fallen boss's crews that defect to you
      takeCash: true,
    },

    victory: {
      maxNights: 25,               // then most turf wins
      dominance: 0.6,             // own this share of all walkable blocks = instant win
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
