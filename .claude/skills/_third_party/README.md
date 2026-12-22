# Third-party skills: provenance and project overrides

Installed 2026-12-21 after a static review (no third-party code was executed during review). Every file was
verified byte-identical to upstream at the pinned commit (git blob SHA-1 per file in `MANIFEST.tsv`).
Each copied folder keeps its upstream `LICENSE` (and `NOTICE` for Apache-2.0).

| Folders | Upstream | Commit | License |
|---|---|---|---|
| threejs-animation, threejs-asset-pipeline, threejs-performance, threejs-loaders, threejs-lighting, threejs-shaders, threejs-materials | https://github.com/CloudAI-X/threejs-skills | 208aaaf983468db1eb9d110ad3cb53afbd0039eb | MIT |
| blender-core, blender-sculpting, blender-retopology-uv, blender-character-rigging, blender-facial-shapekeys, blender-animation, blender-texture-baking, blender-pbr-materials, blender-export-pipelines, blender-asset-qa, blender-game-optimization, blender-hardsurface-modeling | https://github.com/EL4CTEO/blender-skills | 164b01d081a3a45920402b527c0dddb4b02a3b14 | MIT |
| web-game-playtest | https://github.com/gamedev-skills/awesome-gamedev-agent-skills (skills/web-engines/web-game-playtest) | 2edd54a2af7234030770e862b155057df79988be | Apache-2.0 + NOTICE |

None of these declares `allowed-tools`, hooks or network access. Not installed (reviewed and rejected or adapted only):
playwright-cli (pre-approves attaching to a real browser profile), gamedev-skills game-feel (name collision; ideas
folded into our own skills), openai develop-web-game and game-studio (no licence / Codex-specific), game-creator
(no licence), majidmanzarpour game skills (paid generation services, credential probing), anthropics webapp-testing.

## Cat Beef overrides (project rules beat skill defaults)

* Pixel ratio cap 1.5, deterministic sim clock, outcomes from the sim clock only, baked lighting (AGENTS.md).
* three.js Quick Starts use uncapped `setPixelRatio(devicePixelRatio)`: never copy that.
* `threejs-asset-pipeline`: never run `gltf-transform optimize` with its defaults on characters. Use
  `--flatten false --join false --instance false --palette false --simplify false` (the rig contract is name-based),
  and never `validate --ignore ACCESSOR_WEIGHTS_NON_NORMALIZED`.
* Blender tools: set `BLENDER_EXE` to the portable build (outside the repo), run from the repo root as
  `python .claude/skills/blender-core/scripts/run_in_blender.py ...`, default factory mode. Export with
  `export_def_bones=false` (socket/root/tail_tip bones are non-deform but required by `assets-src/cat_contract.json`),
  keep only the Armature modifier on bodies so shape keys survive, and export loose edges/points for `chain_guide`.
* `web-game-playtest`: journey and smoke checks only (real-time waits). Millisecond window tests live in `e2e/`
  with Playwright's `page.clock`. Write output to a new folder under `captures/` (ignored by git).
