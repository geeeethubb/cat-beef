# Verification matrix

Run locally against the actual game after pulling. The included test log covers the simulation and input units only.

| Exercise | Required behavior |
|---|---|
| Early Duck, retry at warning start, +1 ms, +849 ms in separate runs | The second fresh Duck succeeds each time. |
| Warning +850 ms | The attack has already landed. |
| Bap whiff or clack then valid Duck | No defensive lockout. |
| Duck, Duck, Bap in reply | One dodge, one counter, original expiry. |
| Double swipe | Independent presses for both warnings; an extra tap between them cannot block the second. |
| Held key / second pointer on held pad | No automatic repeated scoring. Fresh down after release works. |
| Pause, resize, cancel, drag away, left-handed mode | No stuck pointer or ghost action. |
| Early Duck without retry | No permanent invulnerability. |
| Mash only Duck | May evade strikes, never damages Cash. Compare timeout draws against intentional play. |
| Reduced motion and full motion at 30/60/120 Hz | Outcomes identical on the same event timestamps. Keep feedback visible. |

Run at 360×800, 390×844 and 430×932. On a real device measure event-to-next-paint and event-to-first-animation-frame separately. Include p50, p95, missed events and sample size. A camera filming the thumb and display is needed for physical touch-to-photon timing. Never use browser automation wall time as that metric.
