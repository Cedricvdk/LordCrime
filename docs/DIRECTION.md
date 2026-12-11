# TURF: direction

> **Superseded.** Direction now lives in [docs/director/](director/) (reviews and work orders). This file is kept for history and is no longer updated. Its numbers (30 minutes, 24 nights, the Feds, heat) are out of date.

Owned by the design critic. This is the living document: rewrite sections, don't append forever.
Last review: round 6 research and systems audit (2026-12-07), against commit 55cdc18. Round 4 playtest review against 46fc4e8. **This is the handover document for the next session.**

## 1. North star
TURF should feel like **running a crew, not a spreadsheet**. On your first night you should understand the whole game in one sentence: *grab blocks, hold them, outscore three bosses.* Every other system (rackets, payroll, street news, the Feds, contracts, HQ falls) arrives as a story beat when it first matters, and each one forces a choice you can see on the map. A 30-minute game that a newcomer can play from the first click, and that a veteran still thinks about on night 20.

## 2. Design principles
Check every change against these.
1. **One sentence to start.** Night 1 needs no more than: select a block, send goons, end the night. Anything else waits.
2. **Teach on contact.** A mechanic (and its UI) appears the first time it affects you, with a single one-line hint. You never see it before then, and you never miss it when it happens.
3. **One idea per night.** The first game introduces at most one new idea a night.
4. **The map is the UI.** If it changes a decision, it shows on the block. Panels summarise; they never hold the only copy of a fact.
5. **One gesture, one meaning.** Left click looks and selects. Right click acts. Nothing else moves goons.
6. **Every cost has a visible cause.** When cash, heat or blocks change, the player can point at what did it before and after.
7. **No dominated choices.** If an option is always right or never right, cut it or fix it (sim numbers decide this).
8. **Remove before you add.** A new overlay, badge or popup must replace one or pay for its screen space. One big overlay at a time.

## 3. Feedback log
| # | Source | Feedback | Verdict | Status |
|---|---|---|---|---|
| F1 | Director r5 | Too much information on the first playthrough. | **Agree.** Start card has 3 bullets, the night-1 HUD has about 15 readouts, and the board shows about 14 labelled blocks (`nb/02-night1`). | done |
| F2 | Director r5 | Heat isn't clear. | **Agree.** "Raid N%" plus "Bribe $5: raid N%→M%" in the top bar; seen in play (r3 `gN9/11`, r4 `g7/21`). | done |
| F3 | Director r5 | Loves the street news. | **Agree.** Keep it. The coach introduces it on night 2 (`nb/08-hired`). | keep |
| F4 | Director r5 | Left click selects, right click moves or attacks. | **Agree.** Built and consistent. | done |
| F5 | Director r5 | Are fronts worth it? | **Agree.** Fronts removed. | done |
| F6 | Owner | AI profiles show play styles. | **Done for review purposes.** `--every` now captures each night start and the era card; grabber plays through contact, hits, payroll and an HQ fall. | done |
| F7 | Owner | Onboarding isn't good; ease players in. | **Nights 1–3: good.** One idea per night: ① ② ③ select/send on n1, street news n2, racket/safehouse n3 (`nb/06`, `nb/08`, `nb/10`); no precinct line before heat. **Nights 4–8: half done.** The era card always lands, payroll is announced. But: (a) the HQ keep slows a newcomer's opening (see P6), and (b) the HQ can still fall unannounced (see P7). | partly → R4-1, R4-2 |
| P1 | Critic r1 | Cut-off poverty trap. | **Back in a new form.** Cut-off is fine alone, but payroll now counts cut-off blocks, so a stranded block costs $4 and pays $0. `g7/21` (Easy, seed 7, n10): 19 blocks, "+5 next night −$13 cut off −$12 payroll". | open → R4-3 |
| P3 | Critic r2 | Aggressive seat wins too often vs a weak player. | **Fixed by payroll.** `--p0=dumb` seat 1: 33.3% (seed 12345) and 29.3% (seed 5000), down from 42.8/38.0. | done |
| P4 | Critic r3 | Era card hidden by Skip. | **Fixed.** `g42/19-overlay-n9` and `g7/19-overlay-n9`: the card shows after skipped AI turns; no END OF ERA banner. | done |
| P5 | Critic r3 | Overlays stack. | **Mostly fixed.** No float on the cash readout in any r4 frame. HQ fall still stacks the "YOUR HQ FALLS — YOU FLEE" banner, a "+$2 +2★" float and the threat line (`gN7/16-start-n6`). | partly → R4-4 |
| P6 | Critic r4 | HQ keep-3 costs the newcomer the opening. | **New.** On night 1 no rival is within reach, but the HQ sends 4 of 7, not 6. The newbie (Easy, seed 42) sits on 3 blocks for nights 1–4, has 6 at night 6 (r3: 13) and 8 vs 20/18 at night 8 (`nb/11-end-of-night8`). Also `Math.max(1, …)` in the send default means repeat sends drain the HQ to 1 anyway: the grabber's HQ shows "1" from night 3 to 12 (`g42/12`…`23`). The keep is wrong both ways. | open → R4-1 |
| F8 | Owner r6 | A raid feels absent until it suddenly happens. | **Agree, and the sims say heat isn't needed.** A 4–12% roll can't be seen coming; it mostly taxes the naive player (3.4 raids a game vs 2.1 for the bots) and hits the turf leader only 38% of the time. Payroll is the real anti-snowball. Cut heat; keep one police beat, the Feds, aimed at the leader and announced a night ahead. See Round 6. | open → R6-1, R6-2 |
| F9 | Owner r6 | Don't overbalance with feature creep. | **Agree.** About 20 rules today. Six of them can go with no measurable balance cost (Round 6 audit). | open → R6-1, R6-3 |
| P7 | Critic r4 | HQ notice didn't fire before a fall. | **New.** Normal seed 7: at the start of n5 the HQ holds 2 with green crews beside it, no ⚠ on the HQ, and the bar says "⚠ 1 of your block is under threat" about another block (`gN7/15`); the HQ falls that night (`gN7/16`). The two-step estimate ignores the attacker's cash (the Deacon had just cashed a $10 contract and hires before attacking). The notice also competes with the nightly threat line for the same bar. The HQ's real defence (+6) is still not on the block. | open → R4-2 |

### Sim evidence, round 4 (payroll 16/$4)
| Run | Result |
|---|---|
| `sim 400 --p0=dumb` seed 12345 | dumb 18.3 / **aggressive 33.3** / greedy 26.0 / cautious 22.5 |
| `sim 400 5000 --p0=dumb` | dumb 17.8 / **aggressive 29.3** / greedy 28.8 / cautious 24.3 |
| `sim 300 --rotate` seed 12345 / 5000 | seats 20–31% / 24–26%; owns-the-city wins 9%; avg 23.6 nights; lead over 2nd 6.9 |
| `sim --test` | PASS: 46.5% vs easy (>32), 17.0% vs hard (<20) |
Matches the round 3 prediction exactly. Note: the seed is positional (`sim.js 400 5000`); `--seed=` is silently ignored.

## 4. Roadmap

### Now (round 6, in priority order; R4 items below are done or closed, see Round 5)
**R6-1. Cut heat, raids-by-chance, bribes and precincts.** Heat stays at 0. No raid roll, no bribe button, no `B` key, no heat meter, no precinct tiles. The Crackdown event goes too.
**R6-2. The Feds raid the boss with the most blocks.** Feds weight `[0, 2, 3]`. The street news names the target a night ahead, and the map marks what will be hit. A slow, staged raid animation. Full spec in Round 6.
**R6-3. One business: the racket.** Cut safehouses. Docks keep their spot on the map but lose the $2 hire.
- *Done when:* `sim --p0=dumb` dumb ≥ 18% on both seeds, aggressive seat 1 ≤ 32%, `--test` passes (Hard AI `cashBonus` 3→4). The rules page loses three bullets.

### Done or closed (round 4 items)
**R4-1. The HQ keep follows the threat, and it is a real floor.** No keep before a rival is within two steps of the HQ (night 1–3 the HQ sends all but 1, as in r3). Once a rival is near, keep 3, and if the HQ has ≤3 the default send from it is 0, with the send panel saying "HQ keeps 3 · + to send anyway". Drop the `Math.max(1, …)`.
- *Done when:* newbie seed 42 Easy has ≥10 blocks at night 6 again, and the grabber's HQ never shows "1" after first contact unless the player pressed +.

**R4-2. Warn before the HQ falls, on the HQ.** Show the HQ's real defence on the block ("2 +6" or a shield). Add the rival's hire potential (cash ÷ hire cost) to the HQ threat. When the HQ is threatened, it owns the bottom bar ("⚠ The Deacon can take your HQ tonight (41%). Hire here: R"), and the HQ gets a ⚠. The "N blocks under threat" line yields to it.
- *Done when:* in `grabber --diff=normal --seed=7 --every`, `start-n5` shows the HQ warning.

**R4-3. Payroll counts paying blocks only.** In `incomeOf`, use `pay.length` (connected) instead of `owned().length` for payroll. A stranded block already pays $0; it should not also cost $4.
- *Done when:* `g7`-style frames never show cut-off and payroll both above $10; rerun `--p0=dumb` on both seeds and confirm seat 1 ≤ 34%.

**R4-4. Small fixes.** HQ fall: banner only, no "+$2 +2★" float, no threat line underneath. Grammar: "⚠ 1 of your block is under threat" → "⚠ 1 of your blocks is under threat" (`ui.js:832`). Make `sim.js --seed=N` work or error.

### Next
- **Mid-game threat noise.** From night 6 the bar says "⚠ 3…8 of your blocks are under threat" every night (`g42/16`…`23`) and red ⚠ badges cover the frontier. A constant warning is no warning: show the count only when it rises, and badge only blocks you would lose >50%.
- **Mid-game cut-off cascades.** On both Easy seeds the grabber ends era 2 with 10+ striped blocks after one rival cuts the middle (`g42/23`, `g7/25`). After R4-3, check whether this is still a death spiral or a readable "retake the link" decision.
- Leader readout once era 1 ends (★ and an arrow on the leader's row).
- Era 2 and 3 each announce one new idea in the paper.
- Retire the coach with a closing line on night 4 ("You're on your own. `H` for rules.").
- Easy difficulty check with a human-like seat: the newbie bot trails 8 vs 20 by night 8 on Easy. Confirm with a `--p0=dumb` run against `--all=easy`-style rivals after R4-1.

### Later
- Touch input: long-press to select, tap a target to act.
- Eliminations in era 2: good drama or a dead quarter of the map?

## 5. Review rounds
### Round 1
18 rules on the start card, 40+ night-1 readouts, heat 5 after a peaceful night, cut-off poverty trap, End Night clipped at 1280 px, left click moving goons. Result: N1–N5.

### Round 2
Input, start card, HUD and header fixed. Notices never appeared, the coach regressed, Normal crushed first-timers, the board was the biggest load. Result: R2-1–R2-5.

### Round 3
Nights 1–3 eased a newcomer in; heat clear in play. Problems moved to nights 5–8: HQ stripped and falling unwarned, era card hidden by Skip, aggressive seat runaway. Result: R3-1–R3-5.

### Round 4 (2026-12-07)
- **Played:** `newbie --fresh` 1280×720, 8 nights (Easy, seed 42); `grabber --fresh --every` 1366×768, 12 nights, Easy seeds 42 and 7; `grabber --every --diff=normal --seed=7`, 10 nights. 0 console errors in all four runs.
- **Round 3 items:** R3-1 era card: **done** (both `19-overlay-n9`). R3-2 HQ: **partly**: keep-3 works on the first send but is a floor of 1 on repeat sends; Easy seed 42 HQ now survives to night 12 (r3: fell n7); notice never seen in any frame; on Normal seed 7 the HQ fell unwarned on n5; defence still not on the block. R3-3 payroll: **done**, numbers hold. R3-4: **mostly done** (precinct gated, nights 1–3 one idea each, floats off the cash readout; HQ-fall stacking remains). R3-5 `--every`: **done**.
- **Saw:** a clean, paced first three nights; the era card is a real beat ("You 7 · Mama Rosa 6" in `g42/19`). New costs: the HQ keep halves the newcomer's opening, payroll stacks on cut-off blocks, and the threat line has become nightly noise.
- **Verdict:** ready for a small external playtest (3–5 players, Easy, first game) once R4-1 and R4-2 land; both are small.

### Round 5 (build only, no critic review yet)
- **R4-1, done.** The HQ keeps 3 goons home only while a rival is within two steps, and then the floor holds: the default send can be 0, with an "HQ GUARD" tooltip, and scrolling up overrides it. Newbie, 1280×720: 13 blocks at night 6 (target ≥ 10).
- **R4-2, done.** Every HQ shows its defence bonus (+6) on the block. The HQ threat adds half of what the rival can hire. When the HQ is threatened, the HQ warning replaces the "N blocks under threat" line after the rivals' turns. Normal, seed 7: the HQ held 6 goons at night 5 and survived to night 7 (it fell on night 5 in round 4).
- **R4-3, tried and rejected.** Charging payroll only on paying blocks let seat 1 snowball again: 41.3% on seed 12345 against `--p0=dumb`, with `overheadFrom` 14 or 12 not doing better than the current rule (33.3% / 29.3%). Payroll still counts every owned block. The "cut-off blocks cost payroll" sting remains open. Maybe make it visible instead.
- **R4-4, done.** An HQ fall shows only its banner. Fixed the grammar of the "1 of your blocks is under threat" line. `sim.js --seed=N` now works.

### Round 6: research and systems audit (2026-12-07)
Owner items 3 (raids) and 4 (feature creep). Sims only, no playtest. Every run: 300 games, seeds 12345 and 5000, `--p0=dumb`, fixed seats (dumb / aggressive / greedy / cautious) and `--rotate`, plus `--test`. One run's noise is about ±2.5 points, so I only trust gaps above 3 points or ones that show on both seeds. Two variants needed engine patches, which I made in a scratch copy only: a threshold raid (`heat.raidAt`) and Feds aimed at the leader (`heat.fedsTarget`).

**What heat does today.** Very little for balance.
| Variant | dumb win, fixed s1/s2 · rotated s1/s2 | aggressive, fixed | greedy, rotated | lead over 2nd | hits per player | `--test` easy/hard |
|---|---|---|---|---|---|---|
| base | 19.0/16.3 · 19.7/17.0 (avg **18.0**) | 35.3/27.7 | 34.3/35.0 | 7.4/6.7 | 17.8/17.1 | 49.0/17.0 |
| no raids (`raidChancePerHeat=0`) | 11.7/14.3 · 17.3/16.0 (15.0) | 33.0/31.0 | 40.0/36.7 | 6.6/7.0 | 18.9 | 55.0/19.7 |
| no heat at all | 14.7/18.0 · 16.0/14.7 (15.9) | 33.0/29.7 | 36.3/40.7 | 6.9/7.1 | 19.8/19.5 | 53.0/16.7 |
| no bribes | 18.3/19.0 · 15.7/19.3 (18.1) | 33.3/34.7 | 33.3/27.3 | 6.4/7.0 | 18.4 | 47.3/17.3 |
| raid always at heat ≥ 6 | 14.3/20.3 · 20.3/17.7 (18.2) | 31.0/29.3 | 32.3/35.0 | 6.8/7.2 | 17.7 | 49.7/15.3 |
| raid always at heat ≥ 8, no bribes | 17.3/17.3 · 21.3/16.3 (18.1) | 34.7/32.7 | 27.7/31.0 | 6.3/7.2 | 18.9 | 42.0/13.7 |
| **no payroll** (for contrast) | 16.0/19.0 · 19.7/16.7 | **45.3/40.0** | 25.0/24.0 | **11.9/11.7** | 15.9 | 34.0/10.0 |
- Heat **does not check the leader.** Raids land on the boss with the most blocks only 38% of the time, against 25% by chance. The lead over 2nd place doesn't move without heat (7.0 → 7.0). Payroll is what checks snowballing: without it, the aggressive seat wins 45/40% and the lead grows to 11.8.
- Heat **taxes the naive player.** The dumb (human-like) seat gets raided 3.4 times a game; the bots 1.8–2.6. Bots price heat and bribe on time; a newcomer doesn't. That is exactly the owner's "absent, then suddenly".
- Heat **damps hitting a little** (hits +11% without it) and **slows rackets**: greedy gains about 4 points without raids, because raids shut rackets.
- "Remove raids but keep heat" is the worst option: the naive seat still pays for bribes and falls to 15.0%.
- A deterministic threshold works for balance (18.1–18.2%), but it is another meter, another number and another rule. The bots don't even read it yet: they still get 4–5 raids a game.

**Research: how other games handle police, heat and runaway leaders.** Sources are listed below. Note that WebFetch was blocked in this session, so these come from search-result summaries and the rulebooks they quote.
- *Telegraphed, scheduled pressure beats a random roll.* El Grande scores on a fixed schedule, every third round, so everyone plays toward a known moment. Blood Rage destroys one province per age, and that province is known in advance, so players can choose to be there or not. TURF's era scoring and its night-ahead street news already work this way. Raids are the one punishment that doesn't.
- *Police as a public, shared track, not a private dice roll.* In Mob Ties, a shared heat meter rises as mobsters get killed or pinched; it clears the prison and ends the game. Blades in the Dark turns heat into a "wanted level" at a fixed 9-box threshold, a deterministic step. In The Godfather: Corleone's Empire, the police are not a punishment track at all. The Police Chief is an ally you use against others, and the end-of-act "Tribute to the Don" (discard down to a hand limit) is the check on hoarding. Omerta: City of Gangsters (digital) uses heat with bribes and scapegoats, and reviewers say paying coin to cool heat makes the pressure feel weak. That matches our "bribe solves it" problem from round 5.
- *Anti-snowball should be structural, not a lottery.* The League of Gamemakers argues that a game that needs a catch-up mechanic has a runaway-leader problem; better a headwind or several paths to victory. Brandon the Game Dev warns that one blunt catch-the-leader tool overcorrects (his example is Colony). Kemet makes holding temples worth only temporary points, so turtling can't win. Small World's decline lets a stalled player reset, but reviewers say newcomers misjudge it. Classic Risk's escalating card sets reward aggression and snowball, which is the opposite of what we want. TURF already has two structural headwinds: payroll (overextension, like Root's Marquise spreading thin) and two-axis era scoring (turf and income).
- *Point the remaining police at the leader, and say so ahead of time.* In Inis, a player who meets a victory condition takes a public pretender token, so the whole table sees who is about to win. The Feds card is TURF's version: a street-news beat everyone sees a night ahead.

**Recommendation for heat and raids: (a), cut them.** Turn the existing Feds event into the only police. It now hits the boss with the most blocks (ties go to the most points), not the hottest one.
| Variant | dumb avg (4 runs) | aggressive, fixed | greedy, rotated | lead | Feds raids per game | `--test` easy/hard |
|---|---|---|---|---|---|---|
| no heat + Feds on the turf leader, base weight `[0,1,2]` | 15.5 | 32.0/30.7 | 35.3/39.3 | 6.6/6.7 | 2.1 | 54.3/17.3 |
| …Feds weight `[0,2,3]` + no precinct, safehouse or docks hire (**"lean"**) | **19.7** | **30.3/28.3** | 38.0/29.7 | 6.4/6.5 | 3.2 (100% on the leader) | 55.7/20.3 → **55.7/15.0** with Hard `cashBonus 4` (seed 5000: 52.0/12.7) |
| same with weight `[1,2,3]` | 20.7 | 30.0/29.0 | 37.7/27.3 | 7.0/6.1 | 3.7 | 52.7/20.3 |
"Lean" is as good as today or better on every check: the human-like seat goes 18.0 → 19.7, the aggressive seat 31.5 → 29.3 and the lead 7.0 → 6.5. The only cost is that the Hard AI loses its edge in pricing heat, so Hard needs `cashBonus` 3 → 4.

**If Feds raids stay, the UI must make them big, slow and foreseen.** The owner asked for this.
1. *The night before (street news):* the card reads "🕴 THE FEDS: at dawn they raid the boss with the most blocks. Right now that's **Mama Rosa (19)**." The target's row in the standings gets a 🕴 tag.
2. *The map shows what will be hit, all night:* the target's 3 biggest crews get a red dashed outline and a "½" badge showing the result ("8→4"). Their 2 richest rackets get a "SHUT" badge. If the target is you, the bottom bar says: "🕴 Feds hit you at dawn: Docks 8→4, Mill St 6→3, Casino racket shut. Spread your crews or fall to 2nd in blocks." Spreading crews and losing a block are real dodges, so the raid becomes a decision.
3. *At dawn, a staged sequence of about 3 s that the player can't miss (Skip still works):* the map dims and a banner reads "🕴 FEDS RAID MAMA ROSA". Then one block at a time, 500 ms each: a camera flash, the goon count ticks down (8 → 4), and a "–4" falls off. Each racket then cracks with a "SHUT" stamp. It ends on a one-line summary card: "Mama Rosa lost 9 goons and 1 racket." The current one-line news ticker isn't enough.
4. The rules page has one bullet: "Feds (era 2–3 street news): the boss with the most blocks loses half of their 3 biggest crews and their 2 richest rackets."

**Systems audit: what a new player must learn.** Today there are about 20 rules: move/attack, the dice fight, hold the corner, on a roll, hiring, docks hire, connected income, payroll, casinos 2d6−2, racket, safehouse, heat, raid chance, bribe, precinct, street news, Crackdown, Feds, contracts, eras (turf + income), HQ +6 and the HQ guard, HQ fall, the 70% instant win. Bridges and parks are geography, not rules.
| Cut | Balance effect (dumb avg / test) | Verdict |
|---|---|---|
| Heat, raid roll, bribes, Crackdown | see above | **cut** (R6-1) |
| Precincts | dumb 13.7–17.0, and the Hard test fails (21.7) **on its own**, but fine inside "lean" | **cut** with heat; they only exist to cool heat |
| Safehouse | dumb 18.3–20.7, test 50.7/16.0: no measurable role | **cut** (R6-3); the build menu becomes one button |
| Docks $2 hire | dumb 17.7–20.0, test 53.0/15.0: no effect | **cut the rule**; keep the tile (it still sits between HQs for early contact) |
| Contracts | dumb 17.3–19.7: no effect | keep: it's street news, which the owner loves |
| Casinos | dumb drops to 14.0–15.0 without them | keep; maybe pay a flat $5 later (untested) |
| Payroll | aggressive 45/40% without it | **keep**: it's the anti-snowball |
| HQ fall, eras, hold the corner, on a roll | not tested; they're the story | keep |
| River off | citygen fails (`city generation failed`) | not testable; keep |
Result: **about 20 rules → 13.** The heat meter, the bribe button, `B`, the End Night raid %, the precinct intro and the safehouse button all leave the screen.

**Engine and config changes (for the main session).**
- `config.js`: `heat.hitRival=0`, `hitHQ=0`, `raidChancePerHeat=0`, `bribesPerNight=0` (or delete the `heat` block, keeping `raidStacks: 3`, `raidRackets: 2` under a new `feds` block). `map.precincts=0`, and delete `tiles.precinct`. Delete `business.safehouse`. Delete `tiles.docks.recruitCost`. Events: Feds `weight: [0, 2, 3]`, text "At dawn the Feds raid the boss with the most blocks."; delete `crackdown` (an untested near no-op; give its weight to `quiet`).
- `engine.js` `dawn()`: the Feds target is the alive player with the most `owned()` blocks, ties going to the most points (the patch I simmed). Remove the raid roll from `endTurn`, and remove `bribe`, `heatForecast`, `addHeat` and the heat in `previewMove`. Keep `raid()`, `raidStackTiles` and `raidRacketTiles` so the UI can preview the Feds hit.
- `ai.js`: Hard `cashBonus` 3 → 4. Drop `heatCost` and `wantBribe`. Add a small term so the Feds target spreads its crews when `nextEvent` is the Feds (optional).
- `sim.js` needs no change. Recheck the `--p0=dumb` numbers above on both seeds after the build.

**Sources**
- El Grande scoring and the King/castillo: https://en.wikipedia.org/wiki/El_Grande · https://images.zmangames.com/filer_public/ec/f8/ecf8e954-59b8-4ed4-9b7e-37ebb3458c65/zm7560_el_grande_rules.pdf
- Blood Rage, Ragnarok and the ages: https://rules.dized.com/blood-rage/rule/ragnarok-phase/ragnarok-phase · https://www.cmon.com/wp-content/uploads/2023/06/BLR001-Rulebook.pdf
- Mob Ties heat meter: https://rulespal.com/mob-ties/rulebook · https://boardgameguys.com/?p=46778
- Blades in the Dark heat and wanted level: https://roll20.net/compendium/BITD/Rules:Heat · https://bladesinthedark.com/heat
- The Godfather: Corleone's Empire, Tribute to the Don and the Police Chief ally: https://cdn.1j1ju.com/medias/93/dd/10-the-godfather-corleones-empire-rulebook.pdf · http://www.nerdly.co.uk/2017/08/16/the-godfather-corleones-empire-board-game-review/
- Omerta: City of Gangsters, heat and bribes: https://gamesbeat.com/omerta-city-of-gangsters-review/ · Omertà: The Five Families, cop tokens: https://dicetower.com/board-game/406933
- Heat that a coin cancels feels weak (an RPG design thread): https://www.enworld.org/goto/post?id=8485916
- Small World decline: https://babel.speldesign.uu.se/?p=6250 · https://www.boardgamequest.com/small-world-review/
- Kemet, temporary vs permanent points: https://www.miniaturemarket.com/reviewcorner/kemet-review · https://zatu.com/kemet-review/
- Inis pretender tokens: https://www.orderofgamers.com/games/inis/ · https://www.meeplemountain.com/reviews/inis/
- Root, Marquise and Vagabond hostility: https://m102.nthu.edu.tw/~s102061202/ROOT/Root_Learn-to-Play_Rulebook_%28for_BGG%29.pdf · https://spritesanddice.com/posts/strategy-root/
- Risk escalating card sets and Risk Legacy: https://media.wizards.com/2015/downloads/ah/Risk_rules.pdf · https://media.wizards.com/2015/rules/risk_legacy_rules.pdf
- Twilight Imperium agendas (voting power from planets; no built-in leader check): https://www.fantasyflightgames.com/en/news/2017/9/13/a-galactic-council/
- Catch-up and runaway-leader design: https://leagueofgamemakers.com/ask-the-league-should-games-have-a-catch-up-mechanic · https://brandonthegamedev.com/colony-letting-leaders-lead/ · https://www.gamesprecipice.com/positional-balance · https://mechanicsbg.com/mechanics/catch-the-leader/
- Not found: a BoardGameGeek design thread on "police" or "heat" tracks. Chinatown (pure negotiation, no catch-up) didn't come up in results.
