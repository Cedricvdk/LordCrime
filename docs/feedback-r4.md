# TURF — playtest feedback, round 4 (design-problem report)

**Sources:** the owner's playtest of the current build. The numbers come from 300 + 2×200 bot games (seed 2026) using the current `js/` files, run by the scratch script `m5.js`.

**Baseline:**
- Median game: 17 nights.
- First time two bosses' blocks touch: night 6 (median).
- First hit on a rival block: also night 6 (median).

---

## 1. "Early game is independent from your opponent, and aggression gains the most"

**(a) Problem.** The opening is solitaire. Each boss paints their own quadrant of neutral blocks, and nothing they do affects anyone else until contact on about night 6. That is a third of the game with no interaction. After contact, the only way to interact is to attack. Bosses compete for nothing except blocks, so the fastest painter wins.

**(b) Evidence.**

| Night | 1–2 | 3 | 4 | 5 | 6 | 8 | 10 | 12 |
|---|---|---|---|---|---|---|---|---|
| Share of captures taken from rivals | 0% | 2% | 4–6% | 12% | 18% | 37–41% | 56–58% | 64–68% |

Win rate by personality, across 3 line-ups with every bot on normal:

| Personality | Win rate |
|---|---|
| Aggressive | 29.7–35.5% |
| Greedy | 21.5–24.0% |
| Cautious | 21.5–23.5% |

Aggressive is the top personality in every line-up. The map is a 4-way mirror of a 5×5 quadrant, and each HQ sits at (1,1). Neutral blocks are the only early target, and their locals equal their income, so every block's return is the same. No resource can be reached from two quadrants before night 6. The centre casinos are 4 or more steps from every HQ.

**(c) Directions.**
1. **Shared early prizes.** Place 2–4 "hot spots" (docks, a rail yard) one or two steps from two HQs each, so neighbours collide on night 2–3.
   - Tradeoff: if those spots sit near the HQs, early raids on HQs become possible.
   - Cost: small. It is map generation in `engine.js`, plus the AI values them as casinos.
2. **Non-violent competition.** Neutral blocks can be *bought* ("pay off the owner") instead of fought for. The price rises each time someone bids, so rivals race for the same block with money.
   - Tradeoff: adds an action.
   - Cost: medium. A new action across engine, AI and UI.
3. **Hard to take, valuable to hold.** Make neutral blocks pricier and richer (locals > income), so rival blocks become the cheaper target and contact matters early.
   - Cost: config only, but it only shifts the problem.

**Recommended:** direction 1, together with point 2's map (contested resources fall out naturally from an irregular map).

## 2. "This is Risk on a square grid: symmetrical blockades, an inorganic city"

**(a) Problem.** With 4-neighbour adjacency on a mirrored grid, every map plays the same way. Chokepoints come from random parks and precincts, which are walls that are also mirrored. Nothing gives a block a tactical identity (bridge, hub, dead end). Every decision reduces to "goons plus a die versus goons plus a die" on interchangeable squares.

**(b) Evidence.** Out of 50 maps, walkable blocks have this many neighbours:

| Neighbours | 1 | 2 | 3 | 4 |
|---|---|---|---|---|
| Share of blocks | 1% | 16% | 47% | 37% |

- That is a near-uniform grid: no block has more than 4 links, and no hubs exist.
- The quadrant (5×5) holds 3 random walls. Mirroring guarantees fairness but also guarantees the four sides look the same.
- Combat (`engine.js` `previewMove`) treats every block the same apart from the HQ bonus.

**(c) Directions.**
1. **District graph.** Districts are 30–50 irregular polygons (Voronoi cells or hand-drawn templates) with 2–6 neighbours each and different sizes. Rivers and rail lines act as edges with few crossings, and bridges become natural chokepoints. Fairness comes from rotational symmetry of the seeds, or from 3–4 handmade city layouts.
   - Tradeoff: biggest change by far.
   - Cost: large in `ui.js` (polygon rendering, hit testing, pan). Small to medium in `engine.js`, which already works through `neighbors()`. `ai.js` mostly works as is.
2. **Keep the grid, add a terrain layer.** Add streets as edges with types: bridges with a −1 attack roll, and alleys that allow a move of 2. Merge some cells into large districts.
   - Cost: medium. It looks better but still reads as a grid.
3. **Hex grid with irregular masks (coastline, river).**
   - Cost: medium, with cheap rendering. Still uniform.

**Recommended:** direction 1 with **handmade templates first** (2–3 fixed city maps, symmetric for 4 players). This avoids a procedural generator and makes the city feel authored.

## 3. "Events, heat and the casino are fun. The player needs more input on choices that pay off economically but not strength-wise"

**(a) Problem.** There is one currency (cash) and essentially one sink (goons). A racket is the only economic investment. Choices rarely trade *now-strength* against *later-income*, *safety* or *position*.

**(b) Evidence.** Bot spending:

| Sink | Share of spending |
|---|---|
| Hiring goons | 82% |
| Rackets | 12% |
| Bribes | 6% |

- Actions: about 45% hire, 46% move, 6.5% racket, 5% bribe.
- Today there are 3 "build" choices, and blocks differ only by income. Their only abilities are the HQ bonus and the casino dice.

**(c) Directions.**
1. **Block abilities instead of plain income.** Each block type gives one asymmetric perk:
   - Docks: +$ income and you may hire there.
   - Warehouse: stores goons safe from raids.
   - Speakeasy: −1 heat a night.
   - Precinct: becomes a block you can *buy* (instead of a wall); owning it makes you immune to raids, but every rival gets +1 heat when they hit you.
   - Tradeoff: more rules to learn. Show each perk as an icon on the block.
   - Cost: medium. Each perk is about 5 lines in `engine.js`, plus one AI valuation per perk and UI icons.
2. **Upgrade track on owned blocks.** A block can be a racket ($), a safehouse (+2 defence) or a front (−heat). Each block takes one upgrade only, so you choose between economy and strength.
   - Tradeoff: little added complexity, because it extends rackets.
   - Cost: small to medium.
3. **Lieutenants.** One or two special pieces per boss: an enforcer (+1 die), an accountant (+income where stationed), a fixer (bribes cheaper).
   - Tradeoff: needs a new unit model.
   - Cost: medium to large.

**Recommended:** direction 2, which is the cheapest way to make the economy-versus-strength choice explicit. Add direction 1's precinct as the single interactable special block.

## 4. "Aim for half an hour; we're sacrificing depth"

**(a) Problem.** The arc is short: contact on night 6, first elimination on night 10, end on night 17. Once two bosses are in contact, the mid-game lasts only about 4 nights before an elimination snowballs. The first eliminator wins about 75% of games (rounds 2–3). Longer games will not add depth unless the middle has more to do.

**(b) Evidence.**
- Median end: 16–18 nights. Actions per night: about 7 for the bots.
- Earlier experiments show that lengthening through defence or numbers alone produced stalemates and nightfall: defMult 2 gave 30% nightfall, and fullPay 15 gave 50%.
- With 88 walkable blocks and a 60% win, the city is too small for 30 minutes of expansion.

**(c) Directions.**
1. **Three eras** (Prohibition → Boom → Crackdown) of about 8 nights each. Each era changes the rules and the event deck: new block types unlock, and in the last era the Feds lock blocks to shrink the board. Scoring happens at the end of each era (Small World / El Grande style), so the game is not "first HQ kill wins".
   - Cost: medium. It is config plus an era hook in `endTurn`.
2. **A bigger organic map** (45–60 districts, which have more neighbours than squares) and 30–35 nights.
   - Cost: arrives with point 2's map.
3. **Eliminations don't end a boss outright.** A boss whose HQ falls relocates to another block and loses half their turf, and victory comes from points.
   - Cost: small to medium.
   - This directly targets the 75% first-eliminator snowball.

**Recommended:** directions 1 and 3 on top of the new map. Eras give the 30-minute arc *shape*, and era scoring with HQ relocation keeps all four bosses in play.

---

## Open questions only the owner can answer
1. Is victory still "paint the city / take HQs", or are you open to **era scoring by points**? Most directions depend on this answer.
2. Are handmade city maps acceptable, or must every game be a new procedural city?
3. Should players be eliminated at all in a 30-minute game, or should a boss be crippled but stay in?
4. Is a 30-minute game for **this** session length (single sitting, 1 human vs 3 bots), or do you want saves/resume?
5. How many block types with abilities can a new player absorb? Is 4–5 icons the ceiling?
6. Should non-violent routes (buying blocks, bribing the precinct) be able to *win*, or only support violence?
7. Is it fine for the AI to lag behind a bigger rules set for a round? Every new ability needs AI valuation.

---

## Round 5 verdict (v4 review)

All numbers are 300 games on seed 2026, against the current `js/`. The scratch scripts are `m6.js` (eras and pacing) and `m7.js`, which plays seat 0 as greedy with its build appetite changed.

**1. Solitaire opening and aggression: mostly fixed.**
- Contact happens on night 4.
- Rival captures are 13% of all captures on nights 3–4 and 41% on nights 5–8.
- The early lull is still there: about 8.6 captures across the table on night 1, then 4.6–4.8 on nights 2–3.
- In seat 0, aggressive wins 19.3%, greedy 25.7% and cautious 21.0%, so aggression is no longer dominant.

**2. Organic map: fixed.**

| Neighbours | 1 | 2 | 3 | 4 | 5 | 6 | 7+ |
|---|---|---|---|---|---|---|---|
| Share of districts (was capped at 4 on the grid) | 2% | 11% | 19% | 26% | 25% | 13% | 4% |

- Hubs and dead ends exist, and the river and bridges create real chokepoints.

**3. Economy versus strength: the choice is shallow.**

| Seat-0 build policy | Seat-0 win % |
|---|---|
| Current builds | 25.7 |
| No businesses at all | 22.7 |
| No rackets | 21.7 |
| No fronts | 25.7 |
| Fronts pushed (17 a game) | **16.7** |
| Fronts paying $2 | 21.3 |
| Safehouses pushed (11 a game) | **29.0** |

- The front is a trap: never building one costs nothing.
- The safehouse is under-picked.
- The racket is the default build: 11.5 opened per game, against 3.7 for each of the others.
- Building nothing at all costs only about 3 points of win rate.

**4. A 30-minute arc, with a dead third act.**
- Captures per night (games still running) peak at 8.3 on nights 9–10, then sink to 4.0 by nights 23–24.
- **The points leader after era 2 wins 81%**, and the era-1 leader wins 59%.
- So era 3 (about 10 minutes) mostly confirms the result.
- Five levers left this at 78–85%:
  - escalating era points (×1/2/3 and ×1/1/2);
  - flatter rank points (3/2/1);
  - payroll at $5, or from block 16;
  - HQ fall worth 5 points;
  - the Feds targeting the points leader, including a heavier deck in era 3.
- The points follow board strength, so recomputing points can't fix it.

**New dominant line:** expand fast, put rackets deep inside your turf, keep the turf lead into era 2, then coast. That same boss also wins most of the paint finishes (35–39% of games).

### Tweaks (at most 3)
1. **Remove the front.** Measured as free to cut: 25.7% with fronts and 25.7% without. It is one less button. Move its heat relief onto the precinct, which already has it.
2. **Make the safehouse the explicit counter to the racket.** A racket next to your own safehouse cannot be looted. Measured part: when the AI simply builds more safehouses, seat 0 wins 29.0% against 25.7%, so the build is good but under-valued. The no-loot rule is untested; the AI's build appetites need retuning after it.
3. **A secret objective for era 3 (rule, untested).** At the start of era 3, each boss draws a hidden "job" worth 4–6 points: hold 2 bridges, own a precinct, hit a given rival's HQ, or have the most rackets. Points shown to a player who is behind can't be overtaken, and hidden points can. It needs a 5-card deck, about 20 lines in the engine, a valuation hook in the AI and one UI panel.
   - Success metric: the era-2 leader wins under 65%, and captures on nights 17–24 stay at 6 or more.

**Keep:** the district map, docks, capturable precincts, the HQ fall with relocation, contracts, and the escalating event deck.
