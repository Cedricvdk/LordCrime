# Research round 2: answers to the owner's playtest feedback

This follows on from `research.md` and does not repeat it. Items marked **(unverified)** come from memory and were not confirmed in a source during this round.

## A. Games that drew similar criticism, and what their designers did

| Game | Similar criticism | How it was fixed or addressed | Source |
|---|---|---|---|
| Risk → Risk 2210 A.D. | Pure dice-and-territory, with no economy | Added energy as a spent resource for commanders. Four random territories are destroyed each game, so maps vary. There is a fixed 5-year length, and the win goes to the most territory at the end. | https://www.wikipedia.com/wiki/Risk_2210 ; https://www.meeplemountain.com/boardgame/risk-2210-ad/ |
| Risk Legacy | "Solved" game, every session the same | Daviau chose Risk *because* it is solved, so the effect of each change is legible. The map changes permanently (cities, scars). | https://gamedeveloper.com/design/what-if-you-can-t-take-it-back-i-risk-legacy-i-and-permanence |
| Vinci → Small World | Vinci's map was too big for 3 players, so expansion was uncontested | Small World uses one map per player count, each deliberately cramped, so contact is forced from turn 1 | https://en.wikipedia.org/wiki/Small_World_(board_game) |
| Kemet | Area control drifts into turtling | Permanent VP only for the attacker who wins a battle. Temple VP are temporary, earned only while held. The result is that you cannot win by turtling. | https://www.therewillbe.games/articles-boardgame-reviews/7983-kemet-review/amp |
| Blood Rage | Losing a fight is a dead turn | Glory for winning, for pillaging, for quests, and for units dying in battle. Three Ages end when every province is pillaged, so the pace is self-timed. | https://en.wikipedia.org/wiki/Blood_Rage_(board_game) |
| Dune: Imperium | Combat versus engine: why fight? | A Conflict card is revealed each round with stated stakes. 2nd and 3rd place also get paid. Troops committed are lost. Spice can be converted to troops, an explicit economy-to-military trade. The big 2-VP battles are seeded at the bottom of the deck, so fights escalate. | https://news.direwolfdigital.com/dune-imperium-designer-diary-3-conflicts/ |
| Scythe | "Not really a wargame"; combat is mixed | Hitting enemy workers costs *popularity*, the end-game score multiplier. Workers on the front line become a deterrent, and the economic engine is the main path to winning. | https://www.meeplelikeus.co.uk/scythe-2016/ ; https://www.cardboardherald.com/reviews/2017/1/29/scythe-of-mechs-and-men |
| Northgard | RTS: rushing dominates | Territory tiles plus rising colonisation cost stop rushes. Lore, Trade and Fame victories sit alongside Domination, which is the hardest path. Some maps have special win sites. | https://gamedeveloper.com/design/crafting-the-multiple-victory-states-of-the-rts-i-northgard-i- |
| Empire of Sin | Easy combat makes the racket and economy layer "inconsequential"; too many shallow layers | Patches added auto-resolve and combat AI fixes. Reviewers asked for focus on one or two layers. | https://www.pcgamesn.com/empire-of-sin/review ; https://www.nme.com/reviews/empire-of-sin-2828161 |
| Root | Asymmetric balance was hard. The Marquise is called a "Euro economy faction" yet needs economy, military and area control together. | Long playtesting. Leder's "Hard Cuts" diary says sharp edges were softened over development. The map is clearings joined by paths, not a grid. | https://ledergames.com/blogs/news/root-hard-cuts-the-continued-development-of-root ; https://britwargamereviews.blogspot.com/2019/02 |
| Polytopia (Perfection) | 4X too long | A hard cap of 30 turns, a score from exploring, building and fighting, and a fixed 256-tile map. Economy and military are both viable routes to score. | https://polytopia.fandom.com/wiki/Singleplayer |
| Lords of Vegas | Is it economy or "take-that"? | Casinos pay money and points when Strip cards come up. Casinos can be taken over by "reorganising" (a dice gamble) or by sprawl. Owning casinos is both an engine and a target. | https://www.meeplelikeus.co.uk/lords-vegas-2010/ |
| El Grande, Inis **(unverified)** | Area control without Risk attrition | El Grande: majority scoring at set intervals, with no dice. Inis: combat is optional and costs cards, and there are three win conditions (spread, sanctuaries, leadership). | memory |
| Twilight Imperium 4 **(unverified)** | Very long games | Public objectives revealed in stages, so scoring escalates across rounds. Fixed 10-VP race (14 optional). Speaker turn order. | memory |

## B to D. Principles

1. **A board is a connectivity graph.** Only adjacency matters, so design the degree of each region (2 to 6 neighbours), not its shape. (Pulsipher, gamedeveloper.com/design/characteristics-of-boards; boardgameanalysis.com Cthulhu Wars graph analysis)
2. **Square grids give uniform degree,** so tactics collapse into "build a wall". Irregular maps create chokepoints, open fields and bridges. (Pulsipher; Risk's Australia, which has a single entrance **(unverified as a design intent)**)
3. **Make the map too small on purpose** so first contact is early and fixed. (Small World vs Vinci)
4. **Rising expansion cost** slows land-grabbing and rushing alike. (Northgard)
5. **Pay for attacking, not only for holding;** score from held sites is temporary. (Kemet)
6. **Pay the loser something,** so fighting is never pure loss. (Blood Rage, Dune 2nd/3rd place, Cosmic Encounter via League of Gamemakers)
7. **Announce the stakes before the fight.** Revealed objectives turn every round into "fight here or build?" (Dune Conflict deck)
8. **Make aggression cost the score track, not just the army.** (Scythe popularity)
9. **Give convertible resources an explicit exchange rate** (spice → troops) so the economy-to-military trade is a priced decision. (Dune Heighliner)
10. **Offer multiple win paths, with conquest the hardest.** (Northgard; Inis **(unverified)**)
11. **Escalate in Ages or a stacked deck** so the end is louder than the start. (Blood Rage Ages, Dune's major battles at the bottom of the deck)
12. **Use a hard turn cap with score,** not elimination, to fix length. (Polytopia's 30 turns, Risk 2210's 5 years)

## Applied to TURF (ranked; feedback point in brackets)

1. **Organic city graph without a new renderer [2].** Keep the 10×10 cells, but merge them into 1–3-cell "blocks" (random domino or L merges). Cut one river or rail line across the map, with 2–3 bridges. Replace 4-way mirroring with a fairness check: equal BFS distance from each HQ to the nearest casino, plus equal neutral income within 3 steps, regenerated until both pass. That gives varying degree, real chokepoints and a city that looks like streets. The sim (`tools/sim.js`) can verify fairness.
2. **Announced "Contracts" in the street-event deck [1, 3].** About one night in three, the news names a block (the docks, a casino, the rail yard) and posts a payout such as $10 + 1 Respect at dawn to whoever holds it, with $3 for any boss adjacent to it. This creates early contact with rivals instead of with neutrals, and it uses the existing "announced a night ahead" UI (from Dune).
3. **Respect: a second score track [3].** Respect comes from rackets running at dawn (+1 each), contracts and casino nights. Hits on rival blocks that hold a racket cost −1 Respect, Scythe-style. Nightfall is won on turf + Respect, so a racket-heavy boss can win without the biggest map.
4. **Fronts versus rackets [3].** Add a "Front" (legit business, $6). It gives +$1, −1 heat per night and +1 Respect at nightfall, but it has a −1 defence modifier and no loot. A racket pays more and is lootable but draws raids. This is a clean economy-not-military option, and the raid rules stay unchanged.
5. **Smaller neutral belt, rising locals [1].** Cut neutral blocks by about 30%, or add +1 local defender to every neutral block from night 6 on. First contact should come by night 3–4, so rivals become the cheaper target sooner (Small World, Northgard).
6. **Three acts in the event deck [4].** Nights 1–8 are Prohibition (quiet and boom cards), 9–16 are War (gang war, contracts worth double) and 17–24 are Feds (crackdown and Feds cards; precincts raise heat further). Stack the deck so it escalates, as Dune does. Cap the game at 24 nights with a score finish, and raise the 60% threshold to 65%, so median length moves toward 25–30 minutes, with more decisions per night rather than more filler.
7. **Pay the loser [1].** A lost attack still gives +$2 "reputation" and the defender +1 heat (Blood Rage, Cosmic). That makes poking a rival a real early option versus grabbing neutral land.
8. **Explicit exchange rate [3].** A once-per-night "Call in favours" action turns $10 into 4 goons on the HQ, but adds +2 heat. Pricing cash into muscle makes the casino's swing matter militarily too (Dune's Heighliner).
9. **Alternative win: "Untouchable" [3, 4].** Hold all 4 casinos at two consecutive dawns, *or* end a night with $60 and 0 heat. Conquest stays the default, but a hard economic route exists (Northgard). Check its win rate in the sim so it stays under about 20%.

Order of work: 2, 3 and 6 are config and event-deck changes, the cheapest. 1 touches map generation only. 4, 5, 7 and 8 are single rules. 9 is the last, after the sim confirms balance.
