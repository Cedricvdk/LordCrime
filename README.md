# TURF (v4)

A 10-minute mob-boss strategy game for the browser. You play against three AI bosses on a generated city of winding streets: 12 nights in three eras, most points wins. Every block has its own name, and every dawn the paper prints which one each rival will hit that night ("Mama Rosa brings bats to the Velvet Room"), so you can dig in or hit first. Once a night you can pay $6 to tip off the paper when a rival is coming for one of your blocks, or racing you for an open block next to yours. The rival turns on another boss in its reach, or, if there's none, chases a rumour to an open block away from you. Either way it leaves you alone that night.

Every day brings a new **Daily City**: everyone gets the same map that day. **New city** gives you a random one, a `?seed=N` link opens a shared city, and the end screen has **Copy result** to share your finish. It plays on a phone too: tap your block, tap a glowing block for the odds, tap again to attack.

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
  - [docs/director/](docs/director/): the director's reviews and work orders (current direction).

## Controls
| Key | Action |
|---|---|
| Left-click your block | Select it |
| Right-click a glowing neighbour | Send goons (win % shown) |
| Tap your block, then tap a glowing one twice | Same, on a phone |
| Wheel or `+` / `−` | Change how many goons to send |
| `R` / `Shift+R` | Hire 1 / 5 goons |
| `K` | Build a racket |
| `U` or `Ctrl+Z` | Undo (not after a fight) |
| `Space` | End the night (hold it to fast-forward rivals) |
| `M` | Mute |
| `H` | Rules |
| `Esc` | Deselect |
