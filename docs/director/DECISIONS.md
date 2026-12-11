# Director decisions

The lasting calls from the game-director, newest first. Each one links to the review it came from.

## 2026-12-11 12:04 · [review](reviews/2026-12-11-1204.md)
- **The intents and tip-off overhaul is closed.** No overhaul is in flight.
- **Keep the tip-off broad (race plus rumour) at $6.** It's worth +5.0 points to a simple player. Next run, it gets a second cost so it's a choice and not a shield.
- **First game on Easy: a rival races or strikes you by night 3** when the map allows it (`intents.firstGameRace`). The sim leaves it off.
- **No keyboard words on a touch device.**
- **A tipped rival's row stays at the top of the paper** with "instead", for both a redirect and a rumour.
- **Proposed next overhaul: the map art** (newsprint city). The owner can veto it.

## 2026-12-11 11:01 · [review](reviews/2026-12-11-1101.md)
- **Keep the tip-off.** It's worth about +6 points of win rate to a simple player.
- **The tip-off reaches night 2** (amends 10:05). It also turns away a rival racing you for an open block next to you. With no other boss in reach, the tipped rival chases an open block that doesn't border you ("a rumour"). The target is a first legal tip on median night ≤ 3 (it was night 6).
- **One newsprint overlay at a time.** A stamp never covers the arrow it's about.
- **The tip-off is taught on the first night it's legal.**

## 2026-12-11 10:05 · [review](reviews/2026-12-11-1005.md)
- **Overhaul step 2: the tip-off.** Once a night, the player can pay cash (start at $6) to turn a rival's intent off their own block and onto another boss's block (11:01 widened it to races and a "rumour" fallback). The paper becomes something you play, not just read. AI bosses don't tip yet.
- **Keep the intents** (overhaul step 1). Their tune-up continues: on nights 1–3, rivals prefer open blocks that border the player, and each personality's signature reasons reach at least 50% of its intents.
- **Every block has a unique, seeded name.** The paper never prints two blocks with the same name.
- **The paper is about the player first:** rows aimed at you go first, far-off grabs share one "Elsewhere" line, and each row is a headline only.
- **Every successful defence gets a payoff:** CALLED IT when the rival fails, SCARED OFF when it backs off.
- **The coach never names a block the player can't reach.**
- **Deferred:** a map art overhaul, and AI bosses tipping each other.

## 2026-12-11 09:07 · [review](reviews/2026-12-11-0907.md)
- **Overhaul in flight: "the paper prints the rivals' next move".** (Step 1 shipped. Step 2 is now the tip-off, see 10:05.)
  - Every rival commits, a night ahead and in public, to one target block. It's shown in the paper and as an arrow on the map, and the rival carries it out.
  - Each personality picks its targets differently (the tell): Rosa hunts HQs and the leader, Silk hunts income, the Deacon hunts contracts.
  - Step 1: engine and AI, the paper and coach, and map arrows (shipped).
- **Closed: the session-length overhaul.** 12 nights, contact by night 2 and a 7–9 minute match are all measured. Faster rival turns are now a tweak: at most about 3 s a rival, except for fights on your blocks.
- **The event deck stays as the paper's second story.** Intents are the lead.
- **Phone portrait shows the city rotated 90°**, filling the height. It's the same city and seed.
- **Neutral blocks are visually quiet.** Owned blocks and intents read first.
- **The "10 minutes" tagline stays a fixed string.** It's true.

## 2026-12-11 08:09 · [review](reviews/2026-12-11-0809.md)
- **The match is 12 nights (3 eras × 4) on a 20×14 city.** This overrides DESIGN.md's "30 minutes, 24 nights".
- **The hook is the street news**, and every system serves it. Refined on 09:07: the news now leads with rival intents.
- **Cut: the Feds, heat, raids, bribes and precincts.** Payroll is the only anti-snowball. The sims show the Feds have no effect (lead over 2nd 6.4 vs 6.5 without them).
- **Mobile is a first-class target.** Portrait, map-first layout and tap-to-act input. Desktop keeps left-click to select and right-click to act.
- **Retention without a server:** a Daily City (UTC date seed), `?seed=` links and a copyable result line.
- **Keep:** the first-game coach (one idea per night), payroll, contracts, era scoring, and the newspaper visual style.
- `docs/DIRECTION.md` (the old critic's doc) is superseded by `docs/director/`.
