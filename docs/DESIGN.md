# TURF — design doc (v4)

**Pitch:** You're a mob boss in a city that grew rather than one that was drawn on a grid. Paint it in your colour, build a criminal economy, and outscore three rival bosses over three eras.
**Target:** about 30 minutes, 24 nights in 3 eras. **Mode:** 1 player vs 3 AI bosses (Easy/Normal/Hard).
v3 (the 10×10 grid with elimination) is archived in `archive/v3/` and still playable.

## Why v4 (owner feedback, critic report, research)
Sources: `docs/feedback-r4.md` (critic) and `docs/research-r2.md` (comparable games).
| Feedback | Response |
|---|---|
| "Risk on a square grid", symmetric blockades, an inorganic city | A generated **district graph** of irregular blocks with 2–8 neighbours each. A river with bridges gives natural chokepoints. HQs are placed by a fairness check instead of mirroring (Small World and Risk-style region maps). |
| The early game is solitaire | **Docks** (cheap goons) sit halfway between neighbouring HQs. **Contracts** mark a block that sits between two bosses. Both create contact from night 2–3 (Dune: Imperium's revealed stakes). |
| Aggression gains the most | **Era scoring** ranks turf AND income. A raid shuts down rackets, so aggression draws heat. Several ways to win, with conquest not the only one (Northgard). |
| The player needs economic vs strength choices | **One business per block:** racket (income, but looted when the block is taken), safehouse (defence) or front (a little income, cooler heat). The **precinct** can be taken to buy the cops. |
| A 30-minute game, more depth | Three eras of 8 nights, an escalating event deck, and an HQ that **falls** rather than knocking a boss out (an escalating ages structure, as in Blood Rage). |

## Core loop (one night)
1. **Collect.** Income from blocks connected to your HQ. Casinos pay 2d6−2, and payroll costs $1 for every block past 30.
2. **Spend.**
   - Hire goons: $3 each, or $2 at the docks.
   - Build a business: racket $8, safehouse $6 or front $6.
   - Bribe once a night: $5 puts heat back to 0.
3. **Move and hit.**
   - **The fight:** attack = goons sent + d6, defence = defenders + bonus + d6 (HQ +4, safehouse +2). You win only with a higher total; the odds are shown before you commit.
   - **Hold the corner:** the last goon never leaves its block.
   - **On a roll:** win by 4 or more and your crew can strike again.
4. **Heat.**
   - Taking a block costs +1, hitting a rival +2, hitting an HQ +3, and taking a precinct +3.
   - When your night ends, the raid chance is heat × 4%. A raid halves your 3 biggest crews and shuts your 2 richest rackets.
   - Heat falls by 2 a night, plus 2 for each precinct and 1 for each front you own.
5. **Dawn.** The Feds raid, contracts pay out, eras are scored, and the next street news arrives (announced a night ahead, escalating by era).

## Winning
- **End of each era (nights 8, 16, 24):** points for turf rank (5/3/1/0) and income rank (4/2/1/0).
- **Other points:** +1 for each contract held at dawn, +2 for taking a rival's HQ.
- **After night 24,** most points wins.
- **Instant win:** paint 55% of the walkable city, or be the last boss standing.
- **When an HQ falls:**
  - The attacker loots half the boss's cash and scores +2 points.
  - The boss's blocks next to the HQ flip to the attacker.
  - The boss moves its HQ to its strongest block. A boss is out only when it owns nothing.

## Architecture
| File | Role |
|---|---|
| `js/config.js` | **Every number:** the map generator, tile types, businesses, events (weighted by era), eras and HQ falls. |
| `js/citygen.js` | Organic city generator: district growth, river and bridges, special-block placement, fairness. |
| `js/engine.js` | Pure rules with no DOM. Produces events that the UI and effects consume. |
| `js/ai.js` | Bot personalities: aggressive (turf and hits), greedy (economy), cautious (defence and contracts). |
| `js/ui.js`, `css/`, `index.html` | SVG city map and input. |
| `js/tutorial.js` | Illustrated "How to play" guide (inline SVG pictures, numbers read from `CONFIG`). Opened from the start card and the `H` rules card. |
| `js/fx.js`, `css/fx.css` | Juice and synthesized sound. They only listen to engine events. |
| `tools/sim.js` | Headless balance runs: `node tools/sim.js 300`, `--p0=dumb`, `--override=a.b=1`, `--test`. |
