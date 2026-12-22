// Entry point: the Marlin Deli encounter.
import { startApp } from './game/app.ts'

startApp().catch((err: unknown) => {
  console.error(err)
  const el = document.getElementById('hud')
  if (el) el.textContent = 'Cat Beef failed to start. Reload to try again.'
})
