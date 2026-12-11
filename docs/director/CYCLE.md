# Director cycle (runs hourly)

The main Claude session runs this cycle every hour, on a scheduled task, and whenever the owner asks for a review. The **game-director** (`.claude/agents/game-director.md`) decides. The crew builds. Nobody else changes direction.

## 1. Review
- Run the `game-director` agent. If that agent type isn't available, run a general-purpose agent told to read `.claude/agents/game-director.md` and act as it.
- He plays the build and writes `docs/director/reviews/<UTC date-time>.md`. That report ends with at most 6 work orders.
- If the last cycle's work orders aren't finished yet, tell him so. He can re-issue them, change them or drop them.

## 2. Delegate
Hand out each work order to the crew agent for its category, passing the order's text and the review's path:

| Category | Agent | Owns |
|---|---|---|
| `systems` | `systems-designer` | `js/config.js`, `js/engine.js`, `js/ai.js`, `js/citygen.js`, `tools/sim.js` |
| `ux` | `ux-designer` | `js/ui.js` (flows, HUD, input), `js/tutorial.js`, `index.html` |
| `art` | `art-director` | `css/`, `js/fx.js`, map drawing in `js/ui.js` |
| `copy` | `copy-editor` | player-facing text, README, docs |
| `tech` | `engineer` | `tools/`, bugs, performance, mobile |

- Agents whose files don't overlap run **in parallel**. Agents that touch the same files run **one after another**, in priority order: P1 first, and `systems` before `ux` before `art` before `copy` when priorities tie.
- Give each agent only its own orders.
- If the agent type isn't available yet, run a general-purpose agent told to read its `.md`.

## 3. Verify
- `node --check` on every JS file in `js/` and `tools/`.
- `node tools/sim.js --test`.
- `node tools/playtest.js --fresh --nights=6 --profile=newbie` must show 0 console errors.
- If the build is broken and a quick fix doesn't work, revert only the change that broke it (`git checkout -- <file>`), and record the order as not done.

## 4. Ship
- Have the `git-committer` commit, with the work-order IDs in the messages, and push to `claude/hopeful-goldberg-bs7vxl`.
- Then tell the owner in a few lines: the score, the top problems, what shipped, what didn't, and the director's owner notes.

## Guardrails
- At most 6 work orders per cycle, and at most one overhaul in flight.
- The owner outranks the director. Owner feedback in `docs/feedback-*.md` is binding.
- The game stays a static HTML/CSS/JS page with no build step, and it stays original.
