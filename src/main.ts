// Entry point. Scaffold stage: renders the placeholder set in the combat shot.
import { createStage } from './render/stage.ts'
import { addPlaceholderSet } from './render/placeholder.ts'

const canvas = document.getElementById('view') as HTMLCanvasElement
const stage = createStage(canvas)
addPlaceholderSet(stage.scene)

window.addEventListener('resize', () => stage.resize())

function frame(): void {
  stage.render()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

declare global {
  interface Window {
    __catbeef?: { ready: boolean; info: () => unknown }
  }
}
window.__catbeef = { ready: true, info: () => stage.info() }
