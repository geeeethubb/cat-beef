# Zuyu Arcade studio

Build games around one recognizable observation. Make a stranger understand the joke with audio muted, then reward sound-on play. Start in motion. Put controls under a thumb and faces above it. Preserve expressive timing across devices.

## Production order

1. Inspect the target. Write down the camera, silhouettes, palette and one thing players must notice in two seconds.
2. Build one portrait scene with a live camera and adjustable poses. Use Vite, strict TypeScript, Three.js and a lightweight HTML HUD. Keep game state separate from rendering, input and sound. Use original authored geometry or locally licensed GLB assets with provenance. Never use concept art as a flattened playable scene.
3. Deliver a ten-second acting loop first. Inspect it at normal speed and quarter speed. Continue to input, opponent, win/loss and instant replay in the same session. Defer city traversal, shops and menus until this scene works.
4. Give input immediate feedback. Use time-based curves for anticipation, impact, follow-through and recovery. Expose tuning values in one file. Keep simulation deterministic and testable with a seeded clock. Schedule sound from game events. Unlock audio on user input and provide mute and reduced motion.
5. Fit safe areas and dynamic viewport height. Use pointer capture and keyboard equivalents. Pause on visibility loss. Cap pixel ratio initially at 1.5. Measure before adding effects. Prefer baked shadows, shared textures and batched scenery. Target 60 fps on phones. Reduce render resolution before sacrificing input or timing.
6. Record the actual experience. Audit five weaknesses, fix the highest-impact ones, capture again. Report tested devices, measured results, unresolved risks and the next creative decision. Never count a build pass as visual review.

## Art sign-off

Score art direction /20, acting /20, responsiveness /15, humor /15, replay /10, audio /10, performance /5 and short-form readability /5. Attach evidence for each. Mark unknowns untested. Aim for 85 before release. Broken touch, clipped faces or unreliable restart block release regardless of score.
