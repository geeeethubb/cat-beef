---
name: phone-playtest
description: Verify portrait touch gameplay, timing fairness, frame pacing and replay quality.
---
Run the production build locally. Use Playwright or equivalent at 360×800, 390×844 and 430×932. Enable touch. Record the viewport and actual browser engine.

- Use a controlled clock to test releases at both boundaries and 1 ms beyond each. Simulate 30, 60 and 120 Hz. Expect identical outcomes.
- Exercise tap, long hold, second finger, drag outside, cancel, background, resume, timeout tie, win, loss and ten consecutive retries. Watch for duplicate audio and handlers.
- Capture idle, maximum tilt, contact, recovery and result. Review pixels and video. Check safe areas, readable eye lines, readable cues above the thumb and restart under one second.
- On available real phones record a 30-second trace after warmup. Report median and p95 frame interval, long frames over 33 ms, model and browser. Label emulation separately. Check sound after silent start.
- Save before/after evidence and list failures with reproduction steps. Retest fixes. Avoid claiming real-phone performance from desktop emulation.
