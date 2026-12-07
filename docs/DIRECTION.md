# TURF: direction

Owned by the design critic. This is the living document: rewrite sections, don't append forever.
Last review: round 3 (2026-12-07), against commit 04b577d (notice queue, paced coach, Easy first game, calm board).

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
8. **Remove before you add.** A new overlay, badge or popup must replace one or pay for its screen space. One big overlay at a time.

## 3. Feedback log
| # | Source | Feedback | Verdict | Status |
|---|---|---|---|---|
| F1 | Director r5 | Too much information on the first playthrough. | **Agree.** Start card 3 bullets, night-1 HUD about 15 readouts, and since r3 the night-1 board shows about 14 labelled blocks instead of about 100 (`newbie/02-night1`). | done |
| F2 | Director r5 | Heat isn't clear. | **Agree; now seen in play.** `gN6/11` (Normal, seed 7, 1280×720): first hit fires the 🔥 notice, the top bar reads "Raid 8%" and "Bribe $5: raid 8%→0%". `gN9/11`: "Raid 32%", the bribe button shows 32%→16%, End Night turns red "· raid 32%". One cause, one number, one fix. | done |
| F3 | Director r5 | Loves the street news. | **Agree.** Keep it. The coach now introduces it on night 2 whether or not you build. | keep |
| F4 | Director r5 | Left click selects, right click moves or attacks. | **Agree.** Built and consistent. | done |
| F5 | Director r5 | Are fronts worth it? | **Agree.** Fronts removed, bribe −4. | done |
| F6 | Owner | AI profiles show play styles. | **Partly.** `grabber --diff=normal --seed=7` now hits rivals from night 5, so heat, bribes and an elimination got coverage. Gap is now the bot's camera, not its play: it only shoots nights 1–3 and the last night, and it presses Skip, which hides the era card (R3-1, R3-5). | partly done |
| F7 | Owner (mid-r1) | Onboarding isn't good; ease players in. | **Nights 1–3: achieved.** The coach reads ①→②→③ with no regression (`newbie/05`), the board is calm, notices now surface (precinct n1, docks n2, cut-off n6), Easy is preselected, and the newbie ends night 6 with 13 blocks at +$20 (was 6 blocks at +$4). **Nights 4–8: not yet.** Contact arrives and the game teaches nothing about defending: coach ③ "keep taking blocks while you have fresh goons" plus the default "send 10/10" leaves the HQ on 1 goon, and on Easy seed 42 the grabber's HQ falls on night 7 with no warning (`g42n7/11`), then it drops from 13 blocks (n5) to 4 (n10). Two notices also arrive too early: the night-1 precinct line talks about heat before heat exists, and night 2 stacks docks + hiring + paper (3 ideas). | open → R3-2, R3-4 |
| P1 | Critic r1 | Cut-off poverty trap. | **Done.** The notice fires on time (`newbie/11`: "Striped blocks are cut off… −$4 a night. Take back the link.") and the newbie stays solvent. | done |
| P3 | Critic r2 | Aggressive at 42% vs dumb seat 0. | **Re-diagnosed; not a diagonal-seat effect.** See sim evidence below: it's a *pair* effect from the river plus aggressive painting unchecked. Fix: payroll (R3-3). Rotation stays off. | open → R3-3 |
| P4 | Critic r3 | Era card never shows if you press Skip or hold Space on the era's last night. | **Bug.** `flush()` calls `showEra` only when `!(fast \|\| spaceHeld)`, and Skip sets `fast`. The era's scoring is the win condition, and it is reduced to one log line (`gN9/11`: "★ END OF ERA 1: The Deacon +9…"). | open → R3-1 |
| P5 | Critic r3 | Float clutter. | "+$2" still lands on the cash readout (`g42n7/11`, `grabber/11`). On an HQ fall, the paper card, a "+$3 +2★" float and the "YOUR HQ FALLS" banner all sit on the board at once (`g42n7/11`). "UPSET! 83%" and "+$2/night" stack over the same block (`gN9/11`). | open → R3-4 |

### Sim evidence, round 3 (400 games per run unless noted, seeds 12345 / 5000)
**What the seat-1 edge is.** The river runs west–east, so seats split into pairs: north = you (NW) + seat 3 (NE), south = seat 1 (SE) + seat 2 (SW), linked by 3 bridges.
| Run | Seat 0 / 1 / 2 / 3 |
|---|---|
| `--all=greedy` (no weak seat) | 24.8/26.0/22.3/27.0 and 28.0/27.3/24.0/20.8: no seat effect |
| `--seats=dumb,greedy,greedy,greedy` | 16.0/**32.5/31.8**/19.8 and 12.8/**36.0/31.8**/19.5: the **south pair** gains, seat 3 (your land neighbour) loses with you |
| `--p0=dumb` (default lineup) | 12.8/**42.8**/25.5/19.0 and 15.3/**38.0**/24.8/22.0 |
So the fight between you and your neighbour feeds the pair across the river, and inside the south pair aggressive out-paints greedy.

**Levers tried** (`--p0=dumb`, seat-1 aggressive %):
| Lever | Seat 1 | Verdict |
|---|---|---|
| AI leader multiplier ×2, or ×3 with threshold +1 (patched copy in scratch) | 41.8/37.3, 41.3/43.0 | no effect: the leader is across the river, out of reach |
| `map.bridges` 4 / 5 / 6 | 39.0/35.3, 31.8/33.3, 33.5/40.5 | noisy, not reliable |
| flatter eras (`turf=4/3/2/0, income=3/2/1/0`) | 41.8/39.3 | no effect |
| `economy.overheadFrom=14` | 32.8/31.8 | works |
| **`economy.overheadFrom=16, overhead=4`** | **33.3/29.3** (dumb 18.3/17.8, up from 12.8/15.3) | **works; recommended** |
With 16/$4: `--test` PASS (49.0% vs easy, 17.0% vs hard). `--rotate`: seats 20–31% and 24–26%; greedy 29/27, aggressive 21/22, cautious 21/24; "owns the city" wins fall from 35% to 7–9%, so games go the full 24 nights (avg 23.6) with a closer finish (lead over 2nd 6.9–7.2, was 8.9). Easy vs dumb is unchanged (37.5/40.8). The residual pair effect stays (all-greedy south pair 35/31); it is geography, and it's fine *if the player can see who leads* (R3-5 era card does that).

## 4. Roadmap

### Now (next build, in priority order)
**R3-1. The era card always shows.** Queue the `era` event in `flush()` and show the card when `runAI()` finishes, whatever `fast`/`spaceHeld` are. In a first game, add one line: who leads, by how much, and which bridge/neighbour leads to them.
- *Done when:* `grabber --nights=9` (which presses Skip) saves an `overlay-n9` era screenshot.

**R3-2. Teach the HQ when it is first at risk.**
- Show the HQ's real defence on the block (for example "1 +6" or a shield value), so "1" no longer reads as defenceless or safe.
- `threatened()` checks only adjacent goons. For the HQ, use the AI's two-step `hqThreat` (crews on a roll chain in). The first time the HQ is threatened, one notice: "⚠ Your HQ can fall tonight. Lose it and the attacker takes half your cash and 2★. Hire here (R)."
- Coach ③ becomes "Keep taking blocks. Leave a few goons at home." From the HQ, the default send keeps 3 at home (the AI keeps a garrison too).
- *Done when:* `grabber --seed=42` (Easy) still has its first HQ at night 8, or the notice is on screen the night before it falls.

**R3-3. Payroll brakes the runaway.** `economy.overheadFrom` 20→16, `economy.overhead` 3→4. The top bar already shows "−$X payroll". Add a one-time notice the first time you pass 16 blocks. Delete `turns.rotate` and its code; it didn't help.
- *Done when:* `--p0=dumb` seat 1 ≤ 34% on both seeds and `--test` passes (verified above: 33.3/29.3, PASS).

**R3-4. One overlay at a time, one idea per night.**
- Floats never land on the top bar. When a banner (HQ falls, YOUR NIGHT) plays, hide the paper flyover and the floats.
- Gate the precinct notice behind the heat notice (show it after heat first appears), and move the docks notice off night 2 in a first game (night 3+, or when you first hire next to one).
- *Done when:* `g42n7`-style HQ-fall frames show one overlay, and nights 1–3 each add one idea.

**R3-5. A playtest camera for the mid-game** (tooling, but it blocks reviews): `--every` saves the start of every night plus every overlay. Stop pressing Skip on an era's last night.

### Next
- Leader readout in mid-game: the turf bar already ranks blocks; add ★ and an arrow on the leader's row once era 1 ends.
- Era 2 and 3 each announce one new idea in the paper ("The Roaring Years: the Feds now raid the hottest boss").
- Retire the coach with a closing line on night 4 ("You're on your own. `H` for rules.").
- Eliminations in era 2 (Silk Malone out by night 10 on Normal seed 7): check whether a finished boss before era 3 is good drama or a dead quarter of the map.

### Later
- Touch input: long-press to select, tap a target to act.

## 5. Review rounds
### Round 1 (2026-12-07)
18 rules on the start card, 40+ night-1 readouts, heat 5 after a peaceful night, cut-off poverty trap, End Night clipped at 1280 px, left click moving goons. Result: N1–N5.

### Round 2 (2026-12-07)
Input, start card, HUD and the 1280 px header fixed. Notices never appeared (coach priority + cleared at night start), the coach regressed after the first capture, Normal crushed first-timers, the board was the biggest load, heat untested. Result: R2-1–R2-5.

### Round 3 (2026-12-07)
- **Played:** `newbie --fresh` at 1366×768 and 1280×720 (6 nights, Easy), `grabber --fresh` Easy seed 42 (7 and 10 nights), `grabber --diff=normal --seed=7` (6 nights at 1280×720, 9 and 10 nights at 1366×768). No console errors in any run.
- **Round 2 items:** R2-1 notices: done. R2-2 Easy first game: done. R2-3 one idea per night: mostly (night 2 still carries docks + hiring + paper). R2-4 calm board: done (about 14 labelled blocks on night 1). R2-5 rotation: dropped, replaced by R3-3. Small fixes: done except the float over the cash readout.
- **Saw:** nights 1–3 now ease a newcomer in. Heat UI is clear in play. The first-game problem has moved to nights 5–8: the HQ is stripped by default and falls without warning, the era card can vanish, and on Easy seed 42 the Deacon reaches 28 blocks and 12★ by night 10 while you drop to 4 blocks.
- **Verdict:** the first-game opening is in good shape. Focus shifts to mid-game clarity: HQ under threat, the era beat, and who is winning.
