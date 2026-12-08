# TURF (v4)

A 30-minute mob-boss strategy game. You play against three AI bosses in a generated city of winding streets. Take it block by block and outscore your rivals over three eras.

- **Play online:** https://cedricvdk.github.io/LordCrime/
- **Play locally:** open `index.html` in a browser. No build step and no installs. The older v3 (10×10 grid, about 15 minutes) is still playable at `archive/v3/index.html`.
- **Rules:** click **📖 How to play** on the start screen for an illustrated guide, press `H` in the game, or read [docs/DESIGN.md](docs/DESIGN.md).
- **Tune:** every number is in `js/config.js`. The city generator's settings are under `map`.
- **Balance check:**
  - `node tools/sim.js 300` runs a batch of bot games.
  - `--rotate` puts every personality in every seat.
  - `--p0=dumb` plays seat 0 with a simple fixed strategy.
  - `--test` runs the difficulty tests.
  - The experiment log is in [docs/BALANCE.md](docs/BALANCE.md).
- **Design history:**
  - [docs/research.md](docs/research.md): crime games market research.
  - [docs/research-r2.md](docs/research-r2.md): games that got similar feedback.
  - [docs/feedback-r4.md](docs/feedback-r4.md): the critic's report.

## Controls
| Key | Action |
|---|---|
| Left-click your block | Select it |
| Right-click a glowing neighbour | Send goons (win % shown) |
| Wheel or `+` / `−` | Change how many goons to send |
| `R` / `Shift+R` | Hire 1 / 5 goons |
| `K` | Build a racket |
| `U` or `Ctrl+Z` | Undo (not after a fight) |
| `Space` | End the night (hold it to fast-forward rivals) |
| `M` | Mute |
| `H` | Rules |
| `Esc` | Deselect |
