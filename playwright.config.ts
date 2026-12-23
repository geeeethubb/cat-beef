// Phone playtests (e2e/): portrait touch, timing fairness, pause, flows, readability, frame pacing and
// review captures. Run with `npm run e2e` (the Vite dev server on :5173 is reused when it is already up).
// Headless Microsoft Edge renders WebGL on the GPU here through ANGLE D3D11 (see tools/capture.mjs).
// One worker: every page shares the one GPU, and the frame-pacing numbers must not compete with other tests.
import { defineConfig } from '@playwright/test'

const gpuArgs = ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=d3d11']

// The production build (the phone-playtest skill: "Run the production build locally"), built into the
// git-ignored captures folder and served by `vite preview` for the prod-390 project. A port of its own, never
// reused, so a stale build or someone's `npm run preview` (4173) is never what gets tested.
const PROD_PORT = 4179
const PROD_DIR = 'captures/playtest/prod-dist'

const phone = (width: number, height: number) => ({
  viewport: { width, height },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 2,
  channel: 'msedge',
  launchOptions: { args: gpuArgs },
})

export default defineConfig({
  testDir: 'e2e',
  outputDir: 'captures/playtest/test-results',
  timeout: 90_000,
  expect: { timeout: 5_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['json', { outputFile: 'captures/playtest/report.json' }]],
  use: {
    baseURL: 'http://localhost:5173',
    headless: true,
    trace: 'off',
    video: 'off',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'npx vite --port 5173 --strictPort',
      url: 'http://localhost:5173',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    {
      command: `npx vite build --outDir ${PROD_DIR} --emptyOutDir --logLevel warn && npx vite preview --outDir ${PROD_DIR} --port ${PROD_PORT} --strictPort`,
      url: `http://localhost:${PROD_PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
  projects: [
    { name: 'phone-360', use: phone(360, 800), testIgnore: ['**/framerate.spec.ts', '**/v2-hz.spec.ts'] },
    { name: 'phone-390', use: phone(390, 844), testIgnore: ['**/framerate.spec.ts', '**/v2-hz.spec.ts'] },
    { name: 'phone-430', use: phone(430, 932), testIgnore: ['**/framerate.spec.ts', '**/v2-hz.spec.ts'] },
    // The touch frame-rate matrix replays every boundary at 30/60/120 Hz; the sim does not depend on the
    // viewport, so it runs once (390 x 844) instead of three times. v2-hz: the beginner duel's fixed sequence.
    { name: 'hz-390', use: phone(390, 844), testMatch: ['**/framerate.spec.ts', '**/v2-hz.spec.ts'] },
    // The same game from the production bundle: boot and emulation, every timing boundary, the touch
    // gestures, the late-delivery paths, real-clock pacing and restart, and the release to bap.
    {
      name: 'prod-390',
      use: { ...phone(390, 844), baseURL: `http://localhost:${PROD_PORT}` },
      testMatch: ['**/boot.spec.ts', '**/timing.spec.ts', '**/gestures.spec.ts', '**/delivery.spec.ts', '**/performance.spec.ts', '**/bap.spec.ts', '**/v2.spec.ts'],
    },
  ],
})
