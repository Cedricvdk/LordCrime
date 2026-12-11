# TURF — design doc (v4)

**Pitch:** You're a mob boss in a city of winding streets. Take it block by block and outscore three rival bosses over three eras. Every dawn the paper prints where each rival will strike that night.
**Target:** about 10 minutes, 12 nights in 3 eras, on a 20×14 city. **Mode:** 1 player vs 3 AI bosses (Easy/Normal/Hard).
**Daily City:** the default game uses the day's seed, so everyone plays the same city. "New city" is random, `?seed=N` opens a shared city, and the end screen copies your result to share.
v3 (the 10×10 grid with elimination) is archived in `archive/v3/` and still playable.

## Why v4 (owner feedback, critic report, research)
Sources: `docs/feedback-r4.md` (critic) and `docs/research-r2.md` (comparable games).
| Feedback | Response |
|---|---|
| "Risk on a square grid", symmetric blockades, an inorganic city | A generated **district graph** of irregular blocks with 2–8 neighbours each. A river with bridges gives natural chokepoints. HQs are placed by a fairness check instead of mirroring (Small World and Risk-style region maps). |
| The early game is solitaire | **Docks** (cheap goons) sit halfway between neighbouring HQs. **Contracts** mark a block that sits between two bosses. Both create contact from night 2–3 (Dune: Imperium's revealed stakes). |
| Aggression gains the most | **Era scoring** ranks turf AND income. **Payroll** taxes big turf: it is the only check on the leader. Several ways to win, with conquest not the only one (Northgard). |
| The player needs economic vs strength choices | **Rackets:** double income, but looted when the block is taken. Fronts (round 5), safehouses, precincts and personal heat (round 6), and the police raids (December 2026) were cut: they made no measurable difference and cost rules to learn. |
| A short game with depth | Three eras of 4 nights, an escalating event deck, and an HQ that **falls** rather than knocking a boss out (an escalating ages structure, as in Blood Rage). |

## Core loop (one night)
1. **Collect.** Income from blocks connected to your HQ. Casinos pay 2d6−2. Payroll costs $4 a night for every block past 12.
2. **Spend.**
   - Hire goons: $3 each.
   - Build a racket: $10.
3. **Move and hit.**
   - **The fight:** attack = goons sent + d6, defence = defenders + bonus + d6 (HQ +6). You win only with a higher total; the odds are shown before you commit.
   - **Hold the corner:** the last goon never leaves its block.
   - **On a roll:** win by 4 or more and your crew can strike again.
4. **Dawn.** Contracts pay out, eras are scored, and the next street news arrives (announced a night ahead, escalating by era).
   - **The paper names each rival's target.** Every rival picks one block next to its turf, and the paper prints it under "Tonight on the street", in that boss's voice. You move first. Each rival then hits its named block before anything else, once, unless its odds have got too long. So you can stack goons there, hit the rival first, or take the block before they do.
   - **The tip-off.** Once a night, for $6 (`intents.tipCost`), you can turn away one rival that is striking one of your blocks or racing you for an open block next to yours. It goes for another boss's block in its reach; if there is none, it chases a rumour to an open block that doesn't border you. That rival leaves you alone that night, and the paper reprints its headline.
   - **Named blocks.** Every block gets a name at city generation ("the Velvet Room", "Salt Wharf", from `CONFIG.names` by block type, seeded, never repeated in a city), so the paper and the log point at places, not block types.

## Winning
- **End of each era (nights 4, 8, 12):** points for turf rank (5/3/1/0) and income rank (4/2/1/0).
- **Other points:** +1 for each contract held at dawn, +2 for taking a rival's HQ.
- **After night 12,** most points wins. On a tie, more blocks wins, then more net income.
- **Instant win:** own 70% of the walkable city, or be the last boss standing.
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
| `js/fx.js`, `css/fx.css` | Animations and synthesized sound. They only listen to engine events. |
| `tools/sim.js` | Headless balance runs: `node tools/sim.js 300`, `--p0=dumb`, `--override=a.b=1`, `--test`. |
