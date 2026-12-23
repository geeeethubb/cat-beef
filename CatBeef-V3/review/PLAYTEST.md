# V2 live review • December 23

Automated desktop inputs on the selected localhost tab, Reduced motion selected, with observations checked against the claude/cat-beef source at 63b0df5. The tab's build SHA was not exposed. The initial paused loss and a click that opened replay after a window resize are excluded. Browser transport adds variable delay. One batch crossed a rematch boundary. Treat these as qualitative trials, not a win-rate study, touch latency measurement or a human playtest.

| Trial | Input | What I saw |
|---|---|---|
| 1 | A after starting | Too early, then Cash's white paw raised in the same frame. A player can read that as a contradiction. |
| 2 | Duck pad repeatedly | Perfect duck, Stay up and Too early all appeared. The center responds. |
| 3 | Bap only | Quick slap, Clack, Whiff. Cash won. |
| 4 | Alternating pad clicks | An opening Duck registered early. Cash won. |
| 5 | A then Space | Similar early feedback with keys. |
| 6 | Pad attempts based on status | The instruction to duck was followed by Too early. Status can lag the current phase. |
| 7 | Keyboard attempts based on status | Saw Wobbly, Clack, Whiff. This trial crossed a result transition. Exclude from outcome comparisons. |
| 8 | Lower-left Duck clicks, center Duck, Bap | One more, Perfect duck, then Big Slap. Cash later won. |
| 9 | Timed A and Space | Too early, Whiff, then a forward guard. |
| 10 | Timed pad centers | Too early, Whiff. A later tap started another fight after the result. |
| 11 | Closely spaced Duck clicks | Too early then Wobbly, followed by a wait-for-the-swoosh instruction. |

## Diagnosis

The V2 driver uses pointerdown. The old resolver refused Duck while off balance. A normal early Duck could trigger a pounce in 100–150 ms and lock defense for 1000 ms. Add the 850 ms warning and the entire opportunity could be gone before Mango recovered. A new press could extend that penalty by another 1300 ms from the press. A second Duck during the reply also forfeited it.

The GitHub patch makes defense independent of attack recovery. Each fresh press during a valid warning can dodge. A successful dodge clears attack recovery. A duplicate in the reply keeps the existing deadline, with no extra point or dodge. Holding a button is still one press. An early duck alone still cannot avoid a later swat. The first timed swat and the second still require separate presses. This favors accessibility. Check whether repeated inputs trivialize defense before adding new difficulty. Do not reintroduce a hidden cooldown.

## Art diagnosis

At the sampled 298 px wide playfield, the blank space above the heads and windshield dominate the screen. Mango often reads like one long striped neck. Cash's lower muzzle and bib form a single light column. Tiny dark eyes disappear into the coat. On the attack frame Mango's long straight leg and upright body look suspended. The two pads are easier to discover than V1, but text and icons nearly touch the slanted edges. Result cards split attention across a portrait, coaching diagram, central cat and a second headline. See the concept sequence for a simpler hierarchy.

This review did not include direct audio playback, real phone testing, or a confirmed live reload of the patch.
