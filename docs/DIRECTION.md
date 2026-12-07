# TURF: direction

Owned by the design critic. This is the living document: rewrite sections, don't append forever.
Last review: round 1 (2026-12-07), against v4 with the illustrated tutorial.

## 1. North star
TURF should feel like **running a crew, not a spreadsheet**. On your first night you should understand the whole game in one sentence: *grab blocks, hold them, outscore three bosses.* Every other system (businesses, heat, docks, precincts, contracts) arrives as a story beat when it first matters, and each one forces a choice you can see on the map. A 30-minute game that a newcomer can play from the first click, and that a veteran still thinks about on night 20.

## 2. Design principles
Check every change against these.
1. **One sentence to start.** Night 1 needs no more than: select a block, send goons, end the night. Anything else waits.
2. **Teach on contact.** A mechanic (and its UI) appears the first time it affects you, with a single one-line hint. You never see it before then.
3. **The map is the UI.** If it changes a decision, it shows on the block. Panels summarise; they never hold the only copy of a fact.
4. **One gesture, one meaning.** Left click looks and selects. Right click acts. Nothing else moves goons.
5. **Every cost has a visible cause.** When cash, heat or blocks change, the player can point at what did it before and after.
6. **No dominated choices.** If an option is always right or never right, cut it or fix it (sim numbers decide this).
7. **Remove before you add.** A new overlay, badge or popup must replace one or pay for its screen space.
8. **Keep the street news.** The paper is the director's favourite system: one event a night, announced a night ahead. Protect it from clutter.

## 3. Feedback log
| # | Source | Feedback | Verdict | Status |
|---|---|---|---|---|
| F1 | Director r5 | Too much information on the first playthrough. | **Agree.** Counted on `newbie/01-start` and `02-night1` (1366×768): the start card names about 18 rules (dice, win %, on a roll, 3 eras, turf rank, income rank, HQ capture, the 70% instant win, 3 businesses, hiring, docks, precincts, bridges, connected-only income, heat, raid %, bribes, contracts). The night-1 HUD has 11 top-bar controls, a turf bar, 4 rival cards with 5 numbers each, a two-event paper, a log, a "YOUR NIGHT" banner and about 100 blocks that each show an icon, a $ tier and a goon count. That's 40+ readouts before the first click. Fix with progressive disclosure (roadmap N2). Depth stays; it just shows up later. | open |
| F2 | Director r5 | Heat isn't clear. | **Agree, and it's partly a rules problem, not only a UI one.** In both bot runs the player picks up **heat 5 (20% raid) on night 1 without touching a rival** (`newbie/06-end-of-night1`), because each neutral grab costs +1. So the core verb, painting, is punished by a hidden meter. The readout `5/10 · raid 20% −2/night` and the rival-card `heat 3·12%` are three numbers where one would do. Simplify: heat only from violence, the bribe cools rather than wipes, and show **raid %** as the headline number (roadmap N3). | open |
| F3 | Director r5 | Loves the street news. | **Agree.** It's the best one-new-idea-per-night device in the game. Keep it, keep it on screen, and keep it short. Use it to announce new mechanics too (principle 2). | keep |
| F4 | Director r5 | Left click should select, right click move or attack; clicking another block sometimes moves goons by accident. | **Agree, confirmed in code.** `js/ui.js` board click handler: if a block is selected and you left-click any valid target, *including your own neighbouring block*, it calls `doMove`. So "select my other block" and "move goons there" are the same gesture. On top of that, `Shift`+click switches, double-click hires and right click deselects: four meanings across three gestures. Adopt the RTS convention (roadmap N1). | open |
| F5 | Director r5 | Is a front worth it? Can we remove it? A $5 bribe that wipes all heat already solves heat. | **Agree on both counts; the numbers back it.** See the sim table below. Fronts change nothing measurable, so cut them. The bribe is load-bearing (it powers the AI's HQ assaults), so nerf it rather than remove it. | open |
| F6 | Owner | AI profiles playing the game to show play styles. | **Agree, and it's already useful.** `tools/playtest.js --profile=` exposed the cut-off poverty trap (P1 below). Next: add a profile that plays *badly but plausibly* (attacks at 60%, never reinforces), since that's our real first-timer. | partly done |
| P1 | Critic r1 playtest | Both newbie and grabber stall from night 3: 6–9 blocks but **+$3 a night**, cash stuck at $6–9, one action a night, while The Deacon reaches 14 blocks and about $48 a night (`newbie/11-end-of-night6`, `grabber/11-end-of-night6`). The cause is hatched "cut off" blocks that pay $0 because one rival block broke the chain to HQ. The only signal is the hatching plus a ⚠ icon. | **Cause and effect are invisible** (principle 5). Keep the rule: with `economy.connectedOnly=false`, aggressive wins 46% (dumb seat-0 run). Fix the feedback instead (roadmap N4). | open |
| P2 | Critic r1 playtest | At 1280×720 the top bar overflows and **End Night is clipped to "End"** (`newbie720/04`, `11`). It's the primary button. | Layout bug. | open |

### Sim evidence for F2 and F5
`node tools/sim.js 300 --rotate`, seed 12345 unless noted. Noise: across two seeds the *baseline* personality rates moved by up to 6 points (cautious 19.7% vs 26.0%), so read the per-game counts, not 1–3 point win-rate shifts.

| Variant | Personality wins (greedy / aggr / cautious) | Raids per player | Bribes per player | Fronts built | HQ falls per game |
|---|---|---|---|---|---|
| Baseline | 25.7 / 29.0 / 19.7 (seed 5000: 23.2 / 27.7 / 26.0) | 1.55 | 5.49 | 1.47 | 4.2 |
| No fronts (`business.front.cost=99`) | 26.7 / 28.0 / 18.7 | 1.58 | 5.34 | 0 | 4.1 |
| Bribe removes 4 (`heat.bribeAmount=4`) | 24.7 / 27.7 / 23.0 | 2.52 | 6.09 | 1.70 | 4.0 |
| Bribe $8 (`heat.bribeCost=8`) | 21.2 / 33.0 / 24.7 | 2.13 | 4.03 | 1.20 | 4.1 |
| No bribes (`heat.bribeCost=99`) | 24.7 / 26.0 / 24.7 (seat 1: 35.3%) | 3.78 | 0 | 0.92 | **1.0** |
| No fronts + bribe −4 | 25.0 / 25.0 / 25.0 (seed 5000: 25.7 / 28.7 / 20.0) | 2.68 | 6.19 | 0 | 4.0 |
| No fronts + bribe −4 + neutral grabs cost 0 heat | 24.0 / 27.0 / 25.0 | 1.95 | 4.80 | 0 | 4.0 |

Human-like `--p0=dumb` seat-0 win rate: baseline 10.7%, no fronts 11.7%, bribe −4 12.0%, all three changes 13.3% (but aggressive rises to 42.3% in that run, so watch it). **With no bribes at all, the dumb policy wins 39.7%**: the bots are built around bribing, so removing bribes breaks the AI. `--test` passes with no fronts + bribe −4 (44.5% vs easy, 16.5% vs hard) and with all three changes (41.5% / 10.0%).

Reading:
- **Fronts are dead weight.** About 1.5 per player per game, and removing them moves no metric beyond noise in either the rotated or the dumb runs. Cut the business, its key (`F`), its tutorial panel and its line on the start card.
- **The bribe dominates heat.** A $5 wipe at heat 6 removes a 24% raid chance. Raids happen only about 1.5 times a game, so heat barely bites. At −4 per bribe, raids rise to about 2.5 a game (heat now matters), bribes are still used about 6 times a game (still a real tool), and the difficulty test still passes. A pricier bribe ($8) does less for raids and pushes aggressive to 33%. Change the amount, not the price.

## 4. Roadmap

### Now (next build, in priority order)
**N1. Input: left selects, right acts.**
- *Left click* on your own block selects it, every time, and never moves goons. Left click on any other block shows its info.
- *Right click* on a glowing target, with a block selected, sends goons: a move if it's your block, an attack otherwise. Right click on anything else deselects.
- Remove `Shift`+click (no longer needed) and double-click-to-hire (`R` and the panel cover it).
- On a Mac, `Ctrl`+click already fires `contextmenu`, so it works there too.
- Change the tooltip footer to "Right-click to send 10" and the hint bar to "Right-click a glowing block to send 10". Update the tutorial picture for the gesture.
- *Done when:* in a playtest, a left click on a neighbouring owned block selects it with no goons moved, and the action log shows no "moved in" entry from a left click.

**N2. First game: progressive disclosure.** On a player's first game (a localStorage flag, like the existing `howtoKey`), hide the following until it matters:
- **Start card:** 3 lines. "You're a mob boss. Select your block, right-click a neighbour to take it: bigger crew + a die wins. Most ★ after 24 nights wins." Keep the difficulty picker, New game and 📖 How to play. The current 5 bullets move into the How-to-play guide.
- **Heat meter and Bribe button:** hidden until your first heat point. Then they slide in with one hint in the paper or as a flash: "The cops noticed. Each heat = 4% raid chance when you end the night."
- **Build buttons (racket, safehouse):** hidden until night 2, or until cash ≥ $8.
- **Rival cards:** name, blocks and ★ only. Cash, income, heat and "era now" show on hover. "Era now" comes back automatically for the last 3 nights of each era.
- **Attack tooltip:** show "WIN %" and the target name. Hide "keep 2–10", "92% on a roll" and the send-ladder row (`6→83% 7→92%…`) until era 2, or show them while `Alt` is held.
- **Special blocks (docks, precinct, bridge):** explain each in a one-line flash the first time one is next to your turf.
- Drop the "YOUR NIGHT" banner after night 1 of the first game. It covers the board while the action panel is open (`newbie/08-hired`).
- *Done when:* the first screen (start card plus night-1 HUD) shows 15 or fewer readouts (now 40+), and the newbie bot still finishes 6 nights with no errors.

**N3. Heat: fewer sources, one number.**
- Config: `heat.takeNeutral` 1 → 0, `heat.bribeAmount` 10 → 4, and remove `business.front` (and the front branch in `js/ai.js`). Heat then means "how hard you've hit rivals" (rival +2, HQ +3, precinct +3).
- **Top bar:** show **"Raid 24%"** as the main readout, with the pips next to it. Move "−2/night" into the tooltip.
- **Bribe button:** "Bribe $5: raid 24% → 8%".
- **Attack tooltip:** replace "+1 heat" with the raid delta, e.g. "raid 8% → 16%".
- **End Night:** when the raid chance is ≥ 20%, the button reads "End night · raid 24%" in the warning colour.
- **Rival cards:** show heat only as a 🔥 when that rival leads in heat (it matters for the Feds event).
- **When a raid happens:** one card naming what was lost ("Raid! Crews at X and Y halved, racket at Z shut").
- *Done when:* `--test` passes, raids per player land at 2–3 per game, no personality is above 32% on two seeds, and a newbie playtest shows heat 0 at the end of night 1.

**N4. Make "cut off" a visible cost.**
- When a capture cuts off any of your blocks, flash on the map "Cut off: −$11/night", and log "The Deacon cut off 3 of your blocks (−$11/night)".
- While a cut-off block is hovered, draw the shortest path back to your HQ and mark the enemy block in the way.
- The income readout becomes "+$3 next night (−$11 cut off)".
- Keep `connectedOnly`.
- *Done when:* in `grabber` night 3–6 screenshots, the cut-off loss shows in the top bar and the log.

**N5. Fix the 1280×720 header.** End Night must be fully visible from 1280 px wide.
- Let the top bar wrap or shrink: drop "(1/24)", put "−2/night" in the tooltip, and shrink the Undo, sound and ? buttons to icon-only.
- *Done when:* `--w=1280 --h=720` screenshots show the whole End Night button.

### Next
- A "plausible first-timer" playtest profile: attacks at ≥ 60%, never reinforces the HQ, builds one racket.
- Turn order: rotate who moves first each night (see `docs/BALANCE.md`, seat fairness).
- Re-check the `aggressive` personality after N3. It reached 42% in one dumb-seat run.
- The paper as the tutor: a first-game "Tomorrow" slot that introduces the next mechanic ("Tomorrow: rackets open for business").

### Later
- Era 2 and era 3 each add one new idea, announced in the paper.
- Touch input: long-press to select, tap a target to act.

## 5. Review rounds
### Round 1 (2026-12-07)
- **Played:** `newbie --fresh` and `grabber`, 6 nights each, at 1366×768 and 1280×720 (seed 42). No console errors.
- **Sims:** 15 runs of 200–300 games (table above).
- **Saw:**
  - First-screen overload: about 18 rules on the start card and 40+ readouts on night 1.
  - Heat 5 (20% raid) after a peaceful night 1.
  - The two profiles play almost the same night 1, and both fall into a cut-off poverty trap (+$3/night) by night 3.
  - End Night is clipped at 1280 px.
  - A left click on your own neighbour moves goons (confirmed in the code).
- **Changed:** created this document, with roadmap N1–N5.
- **Still wrong:** all of the above. Nothing has been built yet.
