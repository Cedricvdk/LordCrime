# TURF balance log

Tool: `node tools/sim.js [games] [seed] [--p0=|--all=|--seats=] [--difficulty=|--d0=] [--override=a.b=1,c.d=2] [--test]`.
All four seats are bots. The default line-up is greedy, aggressive, greedy, cautious, all on 'normal'.
Targets: no seat above 35% or below 15%, nightfall at most 40%, first elimination on nights 8-16, median end on nights 18-24, raids 1-3 per player per game, casinos matter, turtling loses.

## Experiments (variant -> key stats -> verdict)

| # | Variant | Win % by seat (g/a/g/c) | Median night | Nightfall | First elim | Raids / bribes per player | Verdict |
|---|---|---|---|---|---|---|---|
| 0 | Original config, AI v1 | 24/37/32/7 | 14 | 10% | night 7.7 | 0.98 / 16.9 | Far too fast. HQs were left with 0 goons. Bribe spam. |
| 1 | Engine fix: raid check after decay (see below) | 25/41/26/9 | 13 | 10% | 7.8 | 0.89 / 16.6 | The raid now actually fires. Still too fast. |
| 2 | Engine fix: heat no longer capped at max, AI v2 (min HQ garrison, threat includes rival income) | 20/54/22/4 | 25 | 78-83% | 14 | 2.8 / 32 | Stalemate. Three AI bugs: risk counted the bot's own stack as a threat; "defend" recruited onto blocks with no threat; banking piled all spare cash on one 180-goon block. |
| 3 | AI v3 (risk = "will it be retaken", bank only up to the next attack's deficit, bribe before attacking) | 20/38/18/24 | 16 | 18% | 11.4 | 1.8 / 34 | Decisive, but a bit short, and there are about 2 bribes a night. |
| 4 | v3 + `recruitCost=4` | 23/37/16/25 | 19 | 19% | 13.4 | 1.6 / 32 | Good length. |
| 5 | v3 + `bribeCost=6, bribeAmount=4` | 20/31/16/32 | 15 | 9% | 10.8 | 1.4 / 16.8 | Halves the number of bribes, about the same heat economy. |
| 6 | #4 + #5, all seats cautious | 12/66/14/8 | 25 | **100%** | none | 0 / 8.6 | Cautious AI never attacked. Income was valued over only 3 nights, goons cost a flat $3 regardless of recruitCost, and rival cash made every block look "threatened". Fixed: income valued over a horizon of up to 6 nights, goons priced at recruitCost, retake risk counts goons on hand only. |
| 7 | #6 fixed (AI v4) | 23/36/20/21 | 16 | 6% | 10.8 | 1.5 / 12.3 | All-cautious now 26/26/22/26 with 4% nightfall. Games end a little early. |
| 8 | v4 + `victory.dominance=0.65` | 23/36/20/21 | 17 | 6% | 10.8 | 1.5 / 12.8 | Just turns "owns the city" wins into "last boss" wins. Rejected. |
| 9 | v4 + `tiles.hq.defenseBonus=3` | 23/34/23/19 | 17 | 8% | 11.5 | 1.6 / 13.2 | Small slowdown with good seat spread. Kept. |
| 10 | v4 + `recruitCost=5` (+ `start.cash=10` so night 1 still buys 2 goons) | 20/36/19/24 | 19 | 7-8% | 13.2 | 1.1 / 12.3 | Hits the length target. Kept. |
| 11 | #10 + HQ bonus 3 | 19/35/18/29 | 19 | 12% | 14.1 | 1.3 / 14.0 | Kept. Greedy and aggressive weights nudged (greedy hit 2 -> 2.5, aggressive heat 0.7 -> 0.8). |
| 12 | Casino locals 5 / 4 / 3 | similar | 19 / 19 / 18 | 9-12% | ~13.5 | ~1.2 | With locals 5, almost nobody held a casino by night 10 (5% of bosses). With locals 4, 2+ casinos after night 13 gives a 51% win rate against a 21% baseline. Kept 4. |
| 13 | Turtle baseline (`--p0=turtle`: never hits, huge garrisons) | turtle 7% | 19 | 15% | 15.4 | - | Turtling loses. |

## Final values (js/config.js)

| Key | Old | New | Why |
|---|---|---|---|
| `economy.recruitCost` | 3 | **5** | The main pacing knob. At 3, bots took 34 tiles by night 10 and games ended around night 15. |
| `start.cash` | 6 | **10** | Keeps a 2-goon opening at the new price. |
| `tiles.hq.defenseBonus` | 2 | **3** | Pushes the first elimination from about night 11 to about night 14 without causing stalemates. |
| `heat.bribeCost` / `bribeAmount` | 4 / 2 | **6 / 4** | Same rough $/heat. Half as many bribe clicks (about 0.7 per night instead of 2). |
| `tiles.casino.locals` | 5 | **4** | Makes the centre a mid-game fight instead of a late-game afterthought. |

## Final stats (500 games, seed 2026)

| Line-up | Seat win % | Median / avg night | Nightfall | First elim (median) | Raids / bribes / hits per player |
|---|---|---|---|---|---|
| greedy, aggressive, greedy, cautious | 22.6 / 34.2 / 16.4 / 26.8 | 19 / 19.8 | 13.6% | 13 | 1.34 / 13.6 / 20.4 |
| all greedy | 29.4 / 27.2 / 21.0 / 22.4 | 19 / 19.5 | 10.8% | 13 | - |
| all aggressive | 26.2 / 28.8 / 22.6 / 22.4 | 19 / 19.3 | 10.6% | 12 | - |
| all cautious | 26.4 / 24.6 / 21.2 / 27.8 | 19 / 19.6 | 12.4% | 14 | - |
| turtle in seat 0 | 7.0 / 26 / 24 / 43 | 19 | 15% | 15 | - |

- Win reasons (mixed line-up): 58% own the city, 28% last boss standing, 14% nightfall.
- Leader turf by night: 8.5 at night 5, 18 at night 10, 34 at night 15, 49 at night 20, 54 at night 25. Of 88 walkable blocks, 53 wins.
- Average 4.8 actions per AI turn, max 30. The 60-action cap is never hit.
- Casinos: bosses holding 2+ casinos after night 13 win 51% of games, against 21% for bosses holding none.
- Difficulty (`--test`, 400 games): a normal seat 0 wins 50% against 3 easy bots and 13% against 3 hard bots.

## Notes / open issues
- Aggressive is the strongest personality in mixed line-ups (about 34%) and greedy the weakest (about 19%). Both are inside the 15-35% band.
- Seat 2 (bottom-left) shares borders with seat 0 and the aggressive seat 1, which is why it sits at 16% in the mixed line-up. It is fine when all seats use the same personality.
- An elimination is a big snowball (whole turf plus half the goons). That is intended as the colour-sweep moment. `elimination.goonsKept` barely matters (tested at 0.25).

---

# Round 2: dice, rackets, events (supersedes the final values above)

New rules from the coordinator: d6 combat with momentum, rackets, raid chance of heat × p, events, and a once-per-night bribe.
I rewrote AI v5 to play on expected value. Each personality has a `minP` (aggressive 0.55, greedy 0.58, cautious 0.62), and a bot only attacks if `winP × value + momentum value − E[goons lost] − heat cost − hit-back risk > 0`.
New sim metrics follow the critic's script (m1/m2). They include a `--p0=dumb` seat that runs the critic's naive policy, plus captures per boss per night broken down by event.

Engine bug fixed: `addHeat` multiplied by the event's `heatMult` again, on top of `previewMove`'s heat, which had already applied it. A Crackdown quadrupled heat instead of doubling it.

## Experiments (200-600 games each; m = mixed line-up g/a/g/c)

| # | Variant | Key stats | Verdict |
|---|---|---|---|
| R0 | Coordinator config, AI v1-dice | m 26/24/28/23. Median 15. Raids 4.4. Seat-0 caps/night 1.4 (n2-10). 0.35 goons/block, 80% of hits on 0-goon blocks. Leader@10 wins 62% | Too slow early, too many raids, and boards are empty. |
| R1 | AI: HQ threat looks 2 steps out (momentum chains); plug empty rival-facing blocks before attacking | 0.47 goons/block, 71% hits on 0-goon blocks | HQs were dying with 0 goons because a momentum chain came from 2 steps away. This helped a little. |
| R2 | recruitCost 3 / 2 | Caps 2.0 / 3.6, but median 12 / 9 | Faster conquest. Rejected. |
| R3 | Elimination tiles go neutral; dominance 0.7; HQ bonus 5 | Median +1 night at most; leader@10 still wins 75-83% | The snowball comes from income compounding, not from the sweep. Rejected (kept the design's colour sweep). |
| R4 | heat.perTiles 6/8, upkeepPerGoon 0.5 | No change; raids barely matter on thin stacks | Rejected. |
| R5 | 12×12 map | Caps 2.3, median 14 | Not worth a new map. Rejected. |
| R6 | heat.decay 2 + raidChancePerHeat 0.05/0.06 | Raids 4.4 → 2.8 | Kept. |
| R7 | shop locals 1, club locals 4 → 3, start hqGoons 7 | Night-1 caps 3.1, n3-15 caps 2.0 | Kept. |
| R8 | combat.momentumMargin 3 → 4 (UI playtest note) | Median 14 → 16, 0-goon hits 68% → 57%, caps 2.1 → 1.9 | Kept. Chains are rarer but still happen. |
| R9 | `--p0=dumb` vs bots | Dumb won 29-31% against cautious/greedy bots | Bots were too careful. Lowered greedy/cautious minP, risk and goon weights, and let plain blocks commit all their goons. Dumb now wins 24%. |
| R10 | Rackets before attacks when payback is under ~3 nights; lower bribe thresholds | Rackets 0.1 → 5.2/player, loots 2.4, caps 2.5 | Kept. Rackets now matter and get looted. |
| R11 | takeNeutral 0 | Raids 2.1, but dumb 32%, cautious 14.5%, and the hard test fails | Rejected. Used raidChancePerHeat 0.04 instead (raids 2.9). |
| R12 | Crackdown reaction softened (minP +0.04, heat ×1.2) | Crackdown 1.9 caps/boss/night vs quiet 2.1 | Bots lie low but don't freeze. |
| R13 | Hard difficulty cashBonus 2 → 3 | Normal vs 3 hard: 22.8% → 15.8% | Kept. |

## Round-2 config changes (on top of the coordinator's config)
| Key | Was | Now |
|---|---|---|
| tiles.shop.locals | 2 | 1 |
| tiles.club.locals | 4 | 3 |
| tiles.hq.defenseBonus | 3 | 4 |
| start.hqGoons | 5 | 7 |
| combat.momentumMargin | 3 | 4 |
| heat.raidChancePerHeat | 0.08 | 0.04 |
| heat.decay | 1 | 2 |
| victory.dominance | 0.6 | 0.65 |

## Final stats (600 games, seed 2026, mixed line-up)
- **Win rate by seat:** 25.5 / 32.3 / 21.0 / 21.2. Same personality everywhere: greedy 21-29, aggressive 20-28, cautious 19-34 (seat 0 runs a little high).
- **Game length:** median 14, avg 15.4. Nightfall 5.8%. First elimination median night 9.
- **Seat-0 captures per night:** 2.1 (night 1), 2.0 (nights 2-10), 2.5 (nights 3-15).
- **Board:** 0.55 goons per owned block. 90% of blocks hold 0-1 goons. 65% of rival hits land on 0-goon blocks.
- **Dice:** 34% of attacks launched below 75% odds, 22% upsets. The night-10 leader wins 64%.
- **Per player per game:** raids 2.94, bribes 1.1, rackets 5.2, loots 2.5.
- **AI turns:** 6.8 actions on average, max 51 (cap 60).
- **Dumb policy in seat 0:** 24.0% (seed 2026), 24.3% (seed 99). Turtle: 11%.
- **Difficulty test:** normal wins 46% against easy and 15.8% against hard. PASS.

## Targets missed and why
- **Goons per block ≥ 0.8 (got 0.55) and < 30% of hits on empty blocks (got 65%).** No number moved these much: recruitCost, upkeep and locals all left goons per block at 0.35-0.6. Goons are the only currency, and every capture spends them, so owned blocks thin out. Needs a rule, for example "a captured neutral block keeps 1 local as your goon", or "each block connected to your HQ that has 0 goons gets 1 goon at dawn".
- **Median night 17-20 (got 14-16).** More captures per night and longer games pull in opposite directions on an 88-block map. The dominance win comes from compounding income, and nothing tried here changed that: dominance 0.7/0.75, neutral elimination, HQ bonus 5, perTiles heat, upkeep. Needs an anti-snowball rule, such as income per block falling off past ~20 blocks, or a raid that hits *blocks* (unrest) instead of stacks.
- **Night-10 leader wins < 60% (got 64-75%).** Same cause. Stronger ganging up (leader ×2.5) didn't help.

## Round 3 (coordinator, after critic round 2)
The critic prototyped two rules, and both were adopted:
- **Hold the corner** (`combat.keepOne`).
- **Payroll** (`economy.overheadFrom: 20`, `overhead: 1`).

Other changes in the same pass:
- `recruitCost` 4 → 3.
- `dominance` 0.65 → 0.6.
- The Election and Shipment events were removed.
- The bribe now costs $5 and resets heat to 0 (`bribeAmount: 10`).
- The dead perTiles/precinctAura heat code was removed.

300 games on seed 2026, seats greedy, aggressive, greedy and cautious:

**Win rate by seat:** 27 / 32 / 23 / 18%.

**Game length**
| Metric | Result |
|---|---|
| Median end | night 17 |
| Games that reach nightfall | 19% |
| First elimination (median) | night 10 |

**Board and captures**
| Metric | Result |
|---|---|
| Goons per owned block | 1.37 |
| Rival hits on 0-goon blocks | 9% (was 65%) |
| Captures per night for seat 0 | 1.9 on night 1, 1.9 on nights 2–10, 2.2 on nights 3–15 |

**Dice**
| Metric | Result |
|---|---|
| Attacks taken below 75% odds | 32% |
| Upsets | 21% |
| Night-10 leader goes on to win | 59% |

**Heat:** 1.44 raids and 5.3 bribes per player per game.

**Strategy checks:** the dumb policy in seat 0 wins 16.7% (was 24–36%). The difficulty test passes: a normal seat 0 wins 53.5% against three easy bots and 17.5% against three hard bots.

## Round 4: critic round 3, exploit hunt
The critic found no degenerate strategy:
- A wall of 1-goon blocks wins 11.7%.
- Stopping at 20 blocks and building rackets wins 1.3%.
- Bribing every night wins 24%.

The one gap: never bribing paid off (27–30%), because raids barely hurt. The fix is `heat.raidRackets: 2`, so a raid also shuts down your 2 richest rackets. The AI now prices that into raid losses.

Re-run on 400 games, seed 2026:
- **Win rate by seat:** 23 / 30 / 25 / 23%.
- **Game length:** median end night 17, 19% of games reach nightfall.
- **Board:** 9% of rival hits land on 0-goon blocks; 1.33 goons per owned block.
- **Heat:** 1.45 raids and 4.9 bribes per player per game.
- **Strategy checks:** the dumb policy wins 19.3%. The difficulty test passes, at 44.5% against easy and 19.5% against hard.

---

# v4: district city, businesses, eras, HQ fall (supersedes everything above)

AI v4 (`js/ai.js`) plays on expected value with `Engine.fightOdds`. The three personalities follow different strategies:

- **Aggressive** chases turf rank and rival HQs. It has the highest turf and HQ appetite and builds little.
- **Greedy** chases the income rank. It builds rackets only deep inside its own turf, plus fronts, and puts safehouses on exposed valuables.
- **Cautious** guards and goes for contracts. It has the highest contract appetite, builds the most safehouses, keeps the strongest garrisons and bribes early.

All three go for docks, contracts (tonight's in full, tomorrow's at 40%) and precincts when running hot. They push for turf in the last two nights of each era, gang up on the points leader, and keep a share of their army in the HQ.

**Sim.** `tools/sim.js` now adds:
- `--rotate` (each personality plays every seat)
- array overrides (`eras.income=5/3/1/0`)
- first-contact night
- the share of captures taken from rivals, by night
- builds per kind
- contracts, HQ falls and eliminations
- winner's points and lead over 2nd place
- how often the winner was not the era-1 turf leader
- average actions per dumb (human-like) turn

Run sizes were 150-600 games. Personality numbers come from `--rotate` unless noted.

| # | Variant | Key stats | Verdict |
|---|---|---|---|
| V0 | Coordinator v4 config, AI v4 | Paint wins 93%, contact night 7, aggressive 37-43%, 11 rackets + 11 fronts per player, loots 6 | AI over-built, the economy snowballed and painting decided everything. |
| V1 | Dominance 0.65 / 0.7 / 0.75 | Paint stays 79-87%; the same boss wins at every threshold | The threshold is not the lever. |
| V2 | Overhead past 20 blocks at $3 (was past 30 at $1) | Paint 76%, median 17 | Kept (anti-snowball). |
| V3 | hqInset 0.12 → 0.28, start cash 10 → 16 | Nearest rival HQ 7 → 5 steps; contact night 7 → 4 | Kept. |
| V4 | AI: no builds at all (probe) | Personalities 25/29/22, 78% decided on points | Showed that over-building drove the snowball. |
| V5 | AI: rackets only deep inside own turf (2 steps from any rival) | Loots 6 → 2.6; greedy 17 → 22% | Kept. |
| V6 | AI: build value discounted (future $ at 60%, a front's heat value small) | Greedy 25-35%, cautious 16-22%, paint 20-40% | Kept. Then cautious got risk 0.5 and garrison 1.2. |
| V7 | hqBonus 4 → 6 | HQ falls 6.3 → 4.7, last boss standing 18 → 7% | Kept. |
| V8 | flipRadius 0 | Paint 41% → ~25% | Reverted at the coordinator's request (the colour sweep is the hook). Back to 1. goonsKept has no effect (flipped blocks hold 1 goon anyway). |
| V9 | Dominance 0.65 → 0.7 (with flipRadius 1) | Paint 40 → 36% | Kept. |
| V10 | Income-rank points 5/3/1 or 6/3/1 | No change to greedy's win rate | Rejected. |
| V11 | Front cost 8 / 10, racket 10 | Fronts disappear, aggressive jumps | Front stays at $6, racket at $8. |
| V12 | Aggressive minP 0.55 → 0.58, hq 1.5 → 1.2, hit 4 → 3, turf 6 → 5.5; cautious minP 0.54 | Aggressive 30-32 → 28% | Kept. |

## v4 config changes (on top of the coordinator's v4 config)
| Key | Was | Now |
|---|---|---|
| map.hqInset | 0.12 | 0.28 |
| start.cash | 10 | 16 |
| economy.overheadFrom / overhead | 30 / 1 | 20 / 3 |
| combat.hqBonus | 4 | 6 |
| victory.dominance | 0.55 | 0.7 |
| hqFall.flipRadius | 1 | 1 (unchanged; probed at 0) |

## Final stats (seed 2026; 600 games default line-up, 400 rotated)
| Metric | Result | Target |
|---|---|---|
| Win rate by seat (greedy, aggressive, greedy, cautious) | 24.8 / 32.5 / 18.7 / 24.0 | 18-32: aggressive seat slightly over |
| Rotated: by seat / by personality | 30.0 / 23.8 / 26.8 / 19.5; greedy 23.6, aggressive 28.0, cautious 24.8 | 18-32 / 20-30: OK |
| One of each personality + a 4th (rotated) | aggressive 28.3, greedy 21-26, cautious 22-23 | 20-30: OK |
| Same personality in every seat | greedy 29/29/21/19, aggressive 27/29/21/23, cautious 20/27/30/23 | OK |
| Win reasons | points 62%, paint 35%, last boss standing 2.3% | Paint 15-35: at the top edge |
| Painted after night 16 | 26.7% of games | Painting happens late, as intended |
| Game length | median night 24, avg 21.9 | OK |
| First rival contact | median night 4 | ≤ 4: OK |
| Share of captures taken from rivals, by nights | 1-2: 1%, 3-4: 14%, 5-8: 40%, 9-16: 66%, 17-24: 83% | Contact starts early |
| Raids / bribes per player | 1.55 / 5.4 | Raids 1-3: OK |
| Builds per player | racket 5.1, safehouse 3.2, front 1.4 | |
| Per game | 3.7 contracts paid, 4.0 HQ falls, 0.96 eliminations | |
| Winner was not the era-1 turf leader | 46% | |
| Winner's points / lead over 2nd | 26.5 / 9.3 | |
| Actions per turn | AI 5.2 (max 54, cap 60); dumb (human-like) 5.5 | |
| Dumb policy in seat 0 | 15.3% | ≤ 20: OK |
| Turtle in seat 0 | 0% | |
| Difficulty test | Normal beats 3 easy 51.5%, 3 hard 13.3% | PASS |

## Seat fairness
- In all-greedy runs, seats 0 and 1 win 28-30% and seats 2 and 3 win 18-24%. The cause is turn order, not position.
- I checked position directly: with seats 0 and 2 swapping HQs, the win rates stayed with the seat number (31.7 / 31.0 / 18.3 / 19.0). The city's fairness check works.
- Turn-order advantage is a rule-level issue. Two fixes would work:
  - **Rotate who moves first each night (a speaker token).** The cleanest option.
  - **Seat compensation** such as `start.seatCash = [0, 0, 2, 4]`.
- Both need a few lines in the engine, so I did not make the change.

## Director review 2026-12-11 08:09: WO-20261211-0809-1 (12 nights, small city) and WO-20261211-0809-2 (Feds cut)

All runs are 300 games, 'normal' bots. "dumb" = the critic's fixed policy in seat 0 (`--p0=dumb`).

**WO-2, the Feds cut, measured alone on the old 26×18 / 24-night city:**

| Run | Before (c11e913) | After (no Feds, no heat/bribe code) |
|---|---|---|
| `--rotate` lead over 2nd · greedy / aggr / caut | 6.5 · 28.8 / 21.3 / 21.0 | 6.4 · 30.7 / 20.3 / 18.3 |
| `--p0=dumb` seed 12345 / 5000 | 22.7 / 18.7 | 22.7 / 18.7 |
| `--test` easy / hard | 57.5 / 13.5 | 53.5 / 10.5 |

Removed: the `feds` event, the `heat` block (except a UI flag stub), the `precinct` tile and its generator code, all raid/heat/bribe rules in the engine, heat and bribe pricing in the AI, the raid/bribe counters in the sim. With heat already off, the AI removal is behaviour-neutral. Only the Feds raid itself changed play, and the dumb seat is identical on both seeds.

**WO-1 sweep** (dumb seat 0, 300 games each on seeds 12345 / 5000 / 777, mean):

| # | Variant (on top of 20×14, minHqDistance 4, eras.nights 4) | dumb % | Verdict |
|---|---|---|---|
| 1 | map only (director's override) | 14.7 / 16.0 / – | Starved. |
| 2 | overheadFrom 10 / 11 / 12 / 13 | 13-16 / 15-19 | Noise. Lower payroll hits the dumb seat, whose strength is grabbing turf. |
| 3 | seatCash 0/0/0/0 | 18.7 / 18.3 | Catch-up cash made seat 3 the favourite (31% rotated); equal cash is fair: 24.5 / 27.2 / 24.5 / 23.8 (600 rotated). Kept. |
| 4 | #3 + deck quiet 1/1/1, contract 5/3/2 | 21.3 / 15.0 / 17.3 → 17.9 | The deck is needed for era-1 contracts (61% of games → 93%), but it costs the dumb seat, which ignores contracts. |
| 5 | #4 + AI era push on the last quarter of an era (1 of 4 nights; was "last 2 nights") | 20.7 / 15.0 / 17.3 → 17.7 | Proper scaling for 4-night eras. Kept; neutral. |
| 6 | #5 + cash 24, hqGoons 8, racket cost 10 | 22.0 / 23.0 / 22.3 → 22.4 | The dumb seat never builds rackets and was losing the income race to greedy. Kept. |
| 7 | #6 + overheadFrom 12 (**shipped**) | 19.0 / 20.0 / 21.3 → 20.1 | Puts payroll back in play on a ~50-block city (16 was out of reach). Kept, per the order's 10-12. |
| – | #7 with hard stipend 4 | `--test` hard 23.0% FAIL | Cash 24 dilutes the hard bots' +$4. Hard stipend 4 → 5: 14.0% (seed 5000: 14.5%). |

**Shipped values:** map 20×14, minHqDistance 4, eras 3 × 4 nights; start cash 24, hqGoons 8, seatCash 0/0/0/0; overheadFrom 12 (overhead 4); racket cost 10; events quiet 1/1/1, contract 5/3/2; AI hard cashBonus 5; AI era push = last quarter of an era. City generation: 0 failures on 400 seeds, walkable blocks 43-57 (median 50).

**Final stats (seed 12345 unless noted):**

| Metric | Before (24 nights) | After (12 nights) |
|---|---|---|
| `--rotate` median / avg nights | 24 / 23.6 | 12 / 12.0 |
| First rival contact, median (rotate) | night 4 | night 2 |
| Rival share of captures, nights 3-4 | 13% | 42% |
| Rotated by seat | 20.7 / 22.7 / 25.0 / 31.7 | 24.0 / 23.3 / 27.3 / 25.3 |
| Rotated greedy / aggressive / cautious | 28.8 / 21.3 / 21.0 | 32.3 / 20.3 / 15.0 |
| Lead over 2nd (rotate) | 6.5 | 6.9 |
| Winner was not era-1 turf leader | 50% | 45% |
| Games with an era-1 contract | – | 93% |
| Win by painting the city | 8.7% | 1.7% |
| `--p0=dumb` seed 12345 / 5000 | 22.7 / 18.7 | 19.0 / 20.0 |
| `--test` easy / hard | 57.5 / 13.5 | 47.5 / 14.0 |

**Open:** greedy (32% rotated) is now over the 30% band and cautious (15%) under it. Greedy wins the income ranking with rackets. The next lever is the AI's personality table (`build.racket`, `contract`), not the economy. The dumb seat clears 18% on the two graded seeds with about 1-2 points of margin. Seed 777 gives 21.3.
