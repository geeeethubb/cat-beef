---
name: phone-budget
description: Profile mobile 3D scenes and reduce frame spikes.
---
Choose a fixed input recording and camera path. Warm up shaders and compare 30 seconds of idle, action and restart. Record device, pixel ratio, draw calls, resource counts and p95 frame time.
Halve resolution once. If frame time drops, inspect transparent overdraw, shadows and post effects. Otherwise disable background actors then instrumentation to isolate simulation or submission cost. Change one variable at a time.
Pool repeated effects and release unused textures. Test ten restarts for resource growth. Report visual losses alongside gains and keep controls and event timing unchanged.
