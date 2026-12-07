# TURF: direction

Owned by the design critic. This is the living document: rewrite sections, don't append forever.
Last review: round 2 (2026-12-07), against commit 891d8e0 (right-click input, no fronts, first-game coach).

## 1. North star
TURF should feel like **running a crew, not a spreadsheet**. On your first night you should understand the whole game in one sentence: *grab blocks, hold them, outscore three bosses.* Every other system (businesses, heat, docks, precincts, contracts) arrives as a story beat when it first matters, and each one forces a choice you can see on the map. A 30-minute game that a newcomer can play from the first click, and that a veteran still thinks about on night 20.

## 2. Design principles
Check every change against these.
1. **One sentence to start.** Night 1 needs no more than: select a block, send goons, end the night. Anything else waits.
2. **Teach on contact.** A mechanic (and its UI) appears the first time it affects you, with a single one-line hint. You never see it before then, and you never miss it when it happens.
3. **One idea per night.** The first game introduces at most one new idea a night. The ramp is about pacing as well as hiding things.
4. **The map is the UI.** If it changes a decision, it shows on the block. Panels summarise; they never hold the only copy of a fact.
5. **One gesture, one meaning.** Left click looks and selects. Right click acts. Nothing else moves goons.
6. **Every cost has a visible cause.** When cash, heat or blocks change, the player can point at what did it before and after.
7. **No dominated choices.** If an option is always right or never right, cut it or fix it (sim numbers decide this).
8. **Remove before you add.** A new overlay, badge or popup must replace one or pay for its screen space. Protect the street news from clutter.

## 3. Feedback log
| # | Source | Feedback | Verdict | Status |
|---|---|---|---|---|
| F1 | Director r5 | Too much information on the first playthrough. | **Agree.** Round 1 counted 18 rules on the start card and 40+ HUD readouts. Round 2: the start card has 3 bullets and the night-1 HUD has about 15 readouts (`newbie/02-night1`). The **board** is untouched, though: about 100 blocks, each with a type icon, a $ tier and a local count (about 300 glyphs), plus the "61 blocks = instant win" marker. The board is now the biggest load (R2-4). | partly done |
| F2 | Director r5 | Heat isn't clear. | **Agree.** Fixed in config (neutral grabs cost 0 heat, bribe −4) and in the HUD ("Raid X%", the bribe delta, a red End Night). **Not seen in play:** no profile hit a rival in 6 nights, so heat stayed 0 in all 4 runs. The heat notice is also swallowed while the coach runs (R2-1). | done, unverified |
| F3 | Director r5 | Loves the street news. | **Agree.** Keep it. Problem: the coach step that introduces the paper only appears if you've built something by night 3. The newbie run never built, so it never saw the step (R2-3). | keep |
| F4 | Director r5 | Left click should select, right click move or attack. | **Agree.** Built. The bot plays with right click, and its screenshots show left click selecting with no accidental moves. The tutorial and cheat sheet match. | done |
| F5 | Director r5 | Are fronts worth it? The bribe solves heat. | **Agree.** Fronts are removed and the bribe is −4. Raids per player are 1.9–2.4 a game (was 1.55). Leftover: `tools/playtest.js` builder still lists `'f'`. | done |
| F6 | Owner | AI profiles show play styles. | **Agree.** Still missing a profile that hits rivals early. None of the 3 profiles exercised heat, bribes or raids in 6 nights. | partly done |
| F7 | Owner (mid-r1) | Onboarding isn't good; players need to ease into it more. | **Partly achieved.** Good: the 3-line start card, the night-1 coach (① select → ② right-click → ④ End Night reads clearly), heat hidden until it matters, build buttons from night 2. Not good: (a) every one-off notice raised in nights 1–3, or during a rival's turn, is **lost for good** (bug, R2-1); (b) the coach goes back to ① after your first win (`newbie/05-after-fight`); (c) after night 1 the coach becomes a shopping list (hire, build) and never teaches what actually beats you: rivals cut your chain, and your HQ is left with 1 goon; (d) a first game starts on **Normal**, where the dumb seat wins 13–15% and the newbie is at 6 blocks, +$4/night and −$7 cut off by night 6. Easing in needs a gentler opponent as well as fewer words (R2-2). | open |
| P1 | Critic r1 | Cut-off poverty trap from night 3. | **Readout done, trap remains.** The top bar now shows "−$7 cut off" (`newbie/11`) and "−$10 cut off" (`grabber/11`). But the explanation notice never fires (R2-1), and both profiles still end night 6 at +$3–4/night. Keep `connectedOnly`: turning it off only moves dumb from 13.3% to 17.3% (seed 12345). | partly done |
| P2 | Critic r1 | End Night clipped at 1280 px. | Fixed: `newbie720/*` and `builder720/*` show the full button. | done |
| C1 | Copy-editor | Selected-block hint no longer mentions U/undo. | **Disagree; leave it out.** The Undo button sits in the top bar. The hint bar should name the next action only. | dropped |
| C2 | Copy-editor | "2d6−2 (avg 5)" is hardcoded in the tile tooltip and legend. | **Agree.** Derive it from `tiles.casino.incomeDice`. The same applies to the hardcoded `'~$5'` in the legend and cash tooltip. Small but real. | open |
| P3 | Critic r2 | Aggressive at 42% vs dumb seat 0. | **It's the seat, not the personality.** Swapping seats (`--seats=dumb,greedy,cautious,aggressive`): seat 1 greedy wins 37.7% / 34.7%, aggressive in seat 3 wins 23.7% / 23.3%. The bot that moves right after the human harvests them. Don't nerf aggressive (`heat.hitRival=3` only moves it 42.3 → 38.3); fix turn order (R2-5). | open |

### Sim evidence, round 2
300 games each, seeds 12345 / 5000.
| Run | Result |
|---|---|
| `--rotate` | greedy 24.0 / 22.8, aggressive 27.0 / 29.7, cautious 25.0 / 24.7. Raids 1.95 / 1.91 per player. Healthy. |
| `--p0=dumb` (Normal) | dumb 13.3 / 15.0, **seat-1 aggressive 42.3 / 36.3**, greedy 25.3 / 26.0, cautious 19.0 / 22.7 |
| `--seats=dumb,greedy,cautious,aggressive` | dumb 11.7 / 10.0, **seat-1 greedy 37.7 / 34.7**, cautious 27.0 / 32.0, aggressive 23.7 / 23.3 |
| `--p0=dumb --difficulty=easy --d0=normal` | **dumb 37.7 / 42.7**. Rival share of captures in nights 3–4 drops from 17–19% to 7–10%. |
| `--test` | PASS: 41.5% vs easy, 10.0% vs hard |

## 4. Roadmap

### Now (next build, in priority order)
**R2-1. Fix the notice pipeline, and the coach's stale step.**
- `introduce()` sets `reveal[key]` immediately, `renderHint` shows the coach line instead of any notice, and `nightStart` clears `notice`. So notices raised in nights 1–3, or during a rival's turn (which is when cut-offs happen), are never seen.
- Fix: queue notices. Mark one as revealed only once it has been shown on the player's turn. A pending notice takes the hint bar ahead of the coach (or shows as a second line). Don't clear unseen notices at night start.
- `flush()` calls `render()` before it bumps `coach.took`, so the first capture shows "① Left-click your HQ". Update the coach counters first, or call `renderHint()` again after the loop.
- *Done when:* in `newbie --fresh`, the cut-off notice is visible by night 4–6, the precinct, docks or casino notice appears in nights 1–3, and `05-after-fight` shows step ③.

**R2-2. A first game starts on Easy.** While `turf.coach.v1` isn't `done`, preselect Easy on the start card. The player can still switch.
- Evidence: dumb seat 0 wins 13–15% on Normal and 38–43% on Easy, and rivals take far fewer of your blocks in nights 3–4.
- *Done when:* `newbie --fresh --diff=easy` ends night 6 with no fewer blocks than it had on night 3.

**R2-3. One idea per night in the coach.** Fixed order:
- Night 1: take blocks (as now).
- Night 2: the street news ("📰 Tomorrow's event is in the paper. Plan for it.") and hiring.
- Night 3: racket or safehouse.
- From then on, contextual only: the first ⚠ threatened block ("A rival can take this. Hire here or move goons in."), first cut-off, first heat.
- Drop the n≤3 build nag that holds back the paper step.
- *Done when:* the coach lines in the night 1, 2 and 3 screenshots are all different, and the paper step appears in a run that never builds.

**R2-4. Calm the night-1 board.** In the first game, blocks more than 2 steps from your turf show only their shape and colour. The icon, $ tier and locals appear when you hover them or get near them. Hide the "61 blocks = instant win" marker until someone holds 40 or more.
- *Done when:* `newbie/02-night1` shows fewer than 100 glyphs on the board (about 300 now).

**R2-5. Rotate turn order each night** (or randomise the seats around the human), so no bot always moves right after you.
- *Done when:* `--p0=dumb` on both seeds has no seat above 32%.

**Small fixes (bundle them):**
- In the paper, "TOMORROW" runs into the event title ("TOMORROWQUIET NIGHT").
- The floating "+$3" overlaps the cash readout (`02-night1`).
- A stale dice box stays over blocks (`builder720/12`).
- "Safeho…" is truncated in the action panel.
- The log uses 3 random verbs for a neutral capture, and "leaned on" reads like a failed shakedown. Use one verb.
- "UPSET!" in big text for a 58% loss is too strong. Show it only when the odds were ≥ 70%.
- C2 (casino dice text from config).
- Remove `'f'` from the playtest builder profile.

### Next
- A "first-timer" playtest profile that attacks a rival by night 3, so heat, the bribe, a raid and the red End Night get screenshot coverage.
- Retire the coach with a closing line on night 4 ("You're on your own. `H` for rules.").
- The paper as the tutor: a first-game "Tomorrow" slot that announces the next mechanic.

### Later
- Era 2 and era 3 each add one new idea, announced in the paper.
- Touch input: long-press to select, tap a target to act.

## 5. Review rounds
### Round 1 (2026-12-07)
- **Saw:**
  - 18 rules on the start card and 40+ readouts on night 1.
  - Heat 5 after a peaceful night 1.
  - A cut-off poverty trap from night 3.
  - End Night clipped at 1280 px.
  - A left click on your own neighbour moved goons.
- **Result:** roadmap N1–N5.

### Round 2 (2026-12-07)
- **Played:** `newbie --fresh` at 1366×768 and 1280×720, `grabber --fresh` at 1366×768 and `builder --fresh --seed=7` at 1280×720, 6 nights each, plus all 9 tutorial pages. No console errors.
- **Round 1 items:**
  - N1 input: done.
  - N2 disclosure: start card and HUD done; the board is not.
  - N3 heat: config and HUD done, but not seen in play.
  - N4 cut-off: readout done; the notice is broken.
  - N5 header: done.
  - The tutorial matches the new rules (right click, no fronts, −4 bribe, no heat for neutral grabs).
- **Saw:**
  - The night-1 coach is clear and the start card is calm.
  - The coach briefly goes back to ① after the first capture.
  - No one-off notice ever appeared in any run. Cause: the coach takes priority, and notices are cleared at night start.
  - On Normal, newbie and grabber still collapse by night 6 (+$4 and +$3 a night, 4 of 6 blocks cut off). The builder on seed 7 is healthy (+$20, 9 blocks).
  - Heat stayed 0 in every run.
  - The "aggressive 42%" result is a seat-1 effect.
- **Still wrong:** see R2-1 to R2-5.
