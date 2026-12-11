// =====================================================================
//  TURF — all tunable numbers live here. Change a value, reload, play.
//  The balance sim (node tools/sim.js) reads this same file.
// =====================================================================
(function (root) {
  const CONFIG = {
    map: {
      cols: 20, rows: 14,          // fine cell grid; districts are grown on it (WO-20261211-0809-1: was 26x18)
      blockSizes: [1, 2, 2, 3, 3, 3, 4, 4, 5, 6], // cells per district (random pick)
      river: true, bridges: 3,     // a river splits the city; bridges are chokepoints
      casinos: 3,                  // the richest districts nearest the centre
      parks: 6,                    // impassable districts
      hqInset: 0.28,               // HQs sit this far in from each corner
      minHqDistance: 4,            // steps between neighbouring HQs (at least; was 5)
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
      docks:    { label: 'Docks',     income: 2, locals: 2, passable: true },                        // round 6: the $2-hire rule made no difference
      bridge:   { label: 'Bridge',    income: 0, locals: 0, passable: true },
      hq:       { label: 'HQ',        income: 3, locals: 0, passable: true },
      park:     { label: 'Park',      income: 0, locals: 0, passable: false },
    },

    // WO-20261211-0809-1 (12 nights, small city): was cash 16, hqGoons 7, seatCash [0,1,3,4]. On the small map
    // catch-up cash made seat 3 the favourite (31%); equal cash puts every seat at 24-27% (--rotate, 600 games).
    start: { cash: 24, hqGoons: 8, seatCash: [0, 0, 0, 0] },

    economy: {
      recruitCost: 3,              // $ per goon (docks are cheaper)
      overheadFrom: 12,            // payroll: each block past this many costs `overhead` $ a night (was 16 on the 26x18 city)
      overhead: 4,                 // round 4: earlier, steeper payroll stops a sheltered boss snowballing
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

    // Businesses: one per block. Round 6 cut the safehouse (no measurable effect in the sims).
    business: {
      racket:    { label: 'Racket',    key: 'K', cost: 10, incomeMult: 2, loot: 8, text: '2× income. Whoever takes the block loots $8.' },
    },

    // Street news: one event per night, announced a night ahead. weight = [era1, era2, era3]
    // WO-20261211-0809-1: 4-night eras draw only 3 headlines in era 1, so quiet nights are rare and
    // contracts lead era 1 (was quiet 5/4/3, contract 3/3/2): ~92% of games see an era-1 contract.
    // (the deck escalates). Modifiers: attackBonus, incomeMult, contract.
    events: [
      { id: 'quiet',     weight: [1, 1, 1], label: 'Quiet night', text: 'Nothing moving tonight.' },
      { id: 'contract',  weight: [5, 3, 2], label: 'Contract',    text: 'Whoever holds the marked block at dawn collects $10 and 1 point.', contract: { cash: 10, points: 1 } },
      { id: 'boom',      weight: [2, 2, 1], label: 'Boom times',  text: 'The money is flowing. All income +50%.', incomeMult: 1.5 },
      { id: 'gangwar',   weight: [1, 2, 3], label: 'Gang war',    text: 'Blood in the streets: +1 to every attack roll.', attackBonus: 1 },
    ],

    // Rival intents (WO-20261211-0907-1): at dawn every rival publicly names ONE block next to its turf,
    // and that night it builds up for it and attacks it before anything else. Data shape: js/engine.js header.
    intents: {
      enabled: true,
      humanShareEasy: 0.4,         // Easy: chance a rival that borders you names one of YOUR blocks (others pick freely too)
      priority: 'first',           // 'first' = right after guarding its HQ; 'afterBuild' = after a fast-payback racket
      commitP: 0.4,                // a rival attacks its intent at these odds or better (else it drops it); odds come in 1/36 steps
      comfortP: 0.55,              // ...and recruits up to these odds when it can afford to (0.55 -> 21/36: a real gamble, so defending pays)
      pickP: 0.6,                  // it names a block it could take at these odds at dawn, if it has one
      // WO-20261211-1005-1 tip-off: once a night, pay the paper to turn a rival's strike on you onto another boss.
      // WO-20261211-1101-1: also a race (open block next to you); with no other boss in reach, a rumour (open block away from you).
      tipCost: 6,                  // $ (two goons). The sim turns it off with --override=intents.tipCost=999
      // WO-20261211-1005-3: on nights 1..raceNights a rival prefers open blocks that border it AND the human (a race)
      raceNights: 3, raceBonus: 4, // score multiplier for such a block
      // ...and each boss's targets give it away (score multipliers in AI.pickIntent; reasons in the sim's tells line):
      //  aggressive: rival block x rival, HQ x hq, the points leader's block x leader ('hq'/'leader')
      //  greedy: blocks paying $3+ or with a racket x income ('income')
      //  cautious: rival block within `near` steps of its HQ x threat; open block within `lineNear` steps that a
      //  rival borders x line (both 'threat'); the marked contract block always ('contract')
      tells: {
        // top: 'leader' = the strongest OTHER boss (Rosa hunts whoever is ahead of the rest, even when she leads);
        // pickP: she names rival blocks at lower odds than the others (CONFIG.intents.pickP) would.
        // WO-20261211-1005-3 (was rival 2.2, hq 2.5, leader 1.6, top off; cautious near 2, threat 2.2):
        // rotated 300 tells went hq+leader 39% -> 53%, threat+contract 45% -> 58%; Silk's income was already 70%.
        aggressive: { rival: 3, hq: 4, leader: 8, top: true, pickP: 0.5 },
        greedy:     { income: 1 },
        cautious:   { near: 3, threat: 2.5, lineNear: 0, line: 1 },
      },
      // Headline copy for the paper. Key = intent.headline (today the picker sets it to intent.reason).
      // Placeholders: {boss} rival name, {block} block name (tile.name, article included: "the Lucky Seven", "Pier 9";
      // so no "the {block}" / "your {block}" in templates), {owner} target owner ("you", a rival's name, or "nobody").
      // {owner} is filled when the paper renders, so it can read "you" even under a 'hit' key: no "{owner} is/has".
      // Upper-case placeholders ({BLOCK}) give upper-case values. The paper shows one line, about 40 characters.
      // Per reason: a list of variants. ui.js headlineFor() uses the first until a seeded pick is wired up.
      // hq/leader come only from Rosa, income only from Silk, contract/threat only from the Deacon; hit/grab from anyone.
      headlines: {
        hq:       ['{boss} marches on {owner}\'s HQ', '{boss} wants {owner}\'s head', '{boss} vows to burn {owner} out', '{boss} goes for {owner}\'s throat'],
        leader:   ['{boss} takes aim at {owner}', '{boss} picks a fight with {owner}', '{boss} wants {owner} off the top', '{boss} sends {owner} a message'],
        hit:      ['{boss} has a beef with {owner}', '{boss} makes a play for {block}', '{boss} wants {block} off {owner}', 'Trouble brews at {block}'],
        income:   ['{boss} smells profit at {block}', '{boss} wants a cut of {block}', '{boss} counts the take at {block}', '{boss} has a price on {block}'],
        contract: ['{boss} prays over {block} (marked)', '{boss} claims {block} (marked)', '{boss} passes the plate at {block}', '{boss} blesses {block} (marked)'],
        threat:   ['{boss}: {owner} came too close', '{boss} wants {owner} off his step', '{boss} will cast {owner} out', '{boss} draws a line at {block}'],
        grab:     ['{boss} eyes {block}', '{boss} moves on {block}', '{boss} wants {block}', '{boss} sends the boys to {block}'],
        // WO-20261211-1005-1: a tipped strike (intent.tipped): the player sold the rival a new target. {owner} is
        // always another boss here (a tip only points at owned blocks), never "you" or "nobody".
        tipped:   ['{boss} hears {owner} talked', '{boss} turns on {owner}', 'A tip sends {boss} to {block}', '{boss} changes plans: {block}'],
        // WO-20261211-1101-1: a rumour (intent.headline 'rumour', intent.mode 'rumour'): no other boss was in reach, so the
        // tip sent the rival after an OPEN block away from you. {owner} is "nobody" here: use {boss} and {block} only.
        // PLACEHOLDERS for the copy-editor (ui.js headlineFor must pick the 'rumour' slot when it.mode === 'rumour').
        rumour:   ['{boss} chases a rumour to {block}', 'A tip sends {boss} to {block}', '{boss} hears {block} is easy', '{boss} heads off to {block}'],
        // One voice per personality (CONFIG.players[].ai), by target: take = open block, hit = a rival's block,
        // you = the player's block, hitHQ = a boss's HQ. Not read yet: the picker needs to set the key and pick a
        // variant with s.rand so the Daily City reads the same for everyone.
        aggressive: { // Mama Rosa: blunt, violent
          take:  ['{boss} swears {block} is hers', '{boss} sends the boys to {block}', '{boss} wants {block}. Tonight.', '{boss} puts {block} on her list'],
          hit:   ['{boss} gunning for {owner}', '{boss} brings bats to {block}', '{boss} vows to bust {owner}', '{boss} to {owner}: get out'],
          you:   ['{boss} gunning for {block}', '{boss} swears you lose {block}', '{boss} to you: hand it over', '{boss} names you. You\'re next'],
          hitHQ: ['{boss} marches on {owner}\'s HQ', '{boss} wants {owner}\'s head', '{boss} vows to burn {owner} out', '{boss} goes for {owner}\'s throat'],
          tipped: ['{boss} hears {owner} talked. Bats out.', '{boss} turns her boys on {block}', 'A tip about {owner}. {boss} is coming', '{boss} swings round to {block}'],
          rumour: ['{boss} chases a rumour to {block}', '{boss} heads off to {block}', '{boss} hears {block} is easy', 'A tip sends {boss} to {block}'], // placeholder
        },
        greedy: { // Silk Malone: money
          take:  ['{boss} smells profit at {block}', '{boss} prices up {block}', '{boss} counts the take at {block}', '{boss} has a buyer for {block}'],
          hit:   ['{boss} wants a cut of {block}', '{boss} calls in {owner}\'s debts', '{boss} audits {owner}\'s books', '{boss} says {owner} owes him'],
          you:   ['{boss} wants a cut of {block}', '{boss} calls in {block}', '{boss} says you owe him', '{boss} has a price on {block}'],
          hitHQ: ['{boss} forecloses on {owner}\'s HQ', '{boss} wants {owner}\'s safe', '{boss} calls in {owner}\'s HQ', '{boss} closes {owner}\'s account'],
          tipped: ['{boss} hears {owner} is short', '{boss} shops at {block} instead', '{boss} calls in {owner} instead', '{boss} finds a bargain at {block}'],
          rumour: ['{boss} chases a rumour to {block}', '{boss} hears {block} is cheap', '{boss} heads off to {block}', 'A tip sends {boss} to {block}'], // placeholder
        },
        cautious: { // The Deacon: pious, patient
          take:  ['{boss} prays over {block}', '{boss} lays hands on {block}', '{boss} vows to save {block}', '{boss} waited. Now {block}'],
          hit:   ['{boss} preaches against {owner}', '{boss} will save {block}', '{boss} casts {owner} out', '{boss} lights a candle for {owner}'],
          you:   ['{boss} prays for {block}', '{boss} lights a candle for you', '{boss} forgives you. Not {block}', '{boss} will cast you out'],
          hitHQ: ['{boss} reads {owner} the last rites', '{boss} calls {owner} to judgment', '{boss} knocks at {owner}\'s door', '{boss} says {owner}\'s house falls'],
          tipped: ['{boss} hears {owner} has sinned', 'A confession sends {boss} to {block}', '{boss} turns his eyes to {block}', '{boss} will judge {owner} tonight'],
          rumour: ['{boss} chases a rumour to {block}', '{boss} is called to {block}', '{boss} heads off to {block}', 'A tip sends {boss} to {block}'], // placeholder
        },
      },
    },

    // WO-20261211-1005-3: every block gets its own name at city generation (tile.name, seeded, unique per city).
    // A name with {n} is a numbered stem ("Pier {n}" -> "Pier 9") and can be used again with another number;
    // when a list runs out only its stems are reused (no stem: the name gets a number). Names carry their own
    // article ("the Velvet Room", "Pier 9"). Sized to the most a 20x14 city deals (2000 seeds): tenement 29,
    // shop 23, club 22, park 6, docks 4, hq 4, casino 3, bridge 3. Keep names short: a paper row cuts at ~45 chars.
    names: {
      tenement: ['Tanner\'s Row', 'Coldwater Court', 'Brickyard Lane', 'Saint Jude\'s Row', 'the Rookery', 'Ashgate Flats',
        'Hollis Yard', 'Cinder Alley', 'Larkspur Terrace', 'the Warrens', 'Gallows Court', 'Pickett Street', 'Soot Street',
        'Kettle Lane', 'Rag Row', 'Paddock Street', 'Orphan\'s Court', 'Ironmonger Row', 'Dray Lane', 'the Tenters',
        'Hob Lane', 'Widow\'s Walk', 'Lamplighter Row', 'Cooper\'s Yard', 'Rookwood Flats', 'Greyfriar Court',
        'Bellwether Lane', 'Tallow Street', 'Mission Row', 'Ward {n}'],
      shop:     ['Kessler\'s Corner', 'the Arcade', 'Market Cross', 'Haberdasher Row', 'Dunmore Street', 'the Bazaar',
        'Copper Street', 'the Cigar Store', 'Button Row', 'Gilt Street', 'Pawnbroker\'s Row', 'Fenwick\'s Drugs', 'Ostrow\'s Deli',
        'the Five & Dime', 'Bergman\'s Furs', 'Lacey\'s Hats', 'Corso Street', 'the Corn Exchange', 'Tobacco Row',
        'Novak\'s Butchers', 'Grogan\'s Tools', 'Clipper Row', 'Weller\'s Fish', 'Spice Row', '{n} Market St'],
      club:     ['the Velvet Room', 'the Copper Kettle', 'the Gilded Cage', 'the Starlight', 'the Crow\'s Nest', 'the Blackbird',
        'the Moth & Lantern', 'the Low Note', 'the Peacock', 'the Back Door', 'the Tin Whistle', 'the Red Lantern',
        'the Blue Hour', 'the Hush Room', 'the Gin Cellar', 'the Night Owl', 'the Jade Door', 'the Tuxedo', 'the Sly Fox',
        'the Half Moon', 'the Ruby Lounge', 'the Brass Rail', 'the Swan Song', 'the Quiet Word', 'Club {n}'],
      casino:   ['the Lucky Seven', 'the Golden Wheel', 'the Crown & Dice', 'the High Card', 'the Meridian', 'the Ace of Clubs',
        'the Double Eagle', 'the Last Chance', 'the Royal Palm', 'the Gilt Edge', 'the Fortune House', 'the Long Shot'],
      docks:    ['Salt Wharf', 'the Coal Quay', 'Tarry Landing', 'Barrow Wharf', 'the Fish Market', 'Customs Quay',
        'Rope Walk', 'the Boatyard', 'Grain Pier', 'Gull Point', 'Pier {n}'],
      bridge:   ['the Iron Bridge', 'the Old Span', 'the Toll Bridge', 'Weaver\'s Bridge', 'Saint Ann\'s Span', 'the Swing Bridge',
        'the Ferry Bridge', 'the Drawbridge', 'the Rail Bridge', 'the Stone Arch', 'the Chain Bridge', 'the High Bridge'],
      hq:       ['the Mansion', 'the Townhouse', 'the Back Office', 'the Big House', 'the Brownstone', 'the Villa',
        'the Penthouse', 'the Manor', 'the Counting House', 'the Old Hotel', 'the Funeral Home', 'the Bakery'],
      park:     ['Founders\' Green', 'the Commons', 'Willow Park', 'Holloway Gardens', 'the Old Cemetery', 'the Rail Yard',
        'the Gasworks', 'Mercy Gardens', 'the Quarry', 'the Bandstand', 'the Reservoir', 'the Orchard'],
    },

    // Three eras; at the end of each, bosses score points by rank. Most points after the last era wins.
    eras: {
      nights: 4, count: 3,         // 12 nights in all (WO-20261211-0809-1: was 8 -> 24)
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
