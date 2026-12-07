# TURF: direction

Owned by the design critic. This is the living document: rewrite sections, don't append forever.
Last review: round 4 (2026-12-07), against commit 46fc4e8 (era card queued, HQ keep and notice, payroll 16/$4, `--every`). **This is the handover document for the next session.**

## 1. North star
TURF should feel like **running a crew, not a spreadsheet**. On your first night you should understand the whole game in one sentence: *grab blocks, hold them, outscore three bosses.* Every other system (businesses, heat, docks, precincts, contracts) arrives as a story beat when it first matters, and each one forces a choice you can see on the map. A 30-minute game that a newcomer can play from the first click, and that a veteran still thinks about on night 20.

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

### Now (next build, in priority order)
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
