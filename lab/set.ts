// Street-set preview in the real renderer. Query: ?shot=combat|intro|overShoulder|koFront|sleeper&cats=0|1&files=a.glb,b.glb
import { createStage, applyShot, shot, type ShotName } from '../src/render/stage.ts'
import { loadSet, SET_FILES } from '../src/render/set/loadSet.ts'
import { addPlaceholderCats } from '../src/render/placeholder.ts'

const q = new URLSearchParams(location.search)
const canvas = document.getElementById('view') as HTMLCanvasElement
const stage = createStage(canvas)
const files = q.get('files')?.split(',') ?? [...SET_FILES]
if (q.get('cats') !== '0') addPlaceholderCats(stage.scene)
applyShot(stage.camera, shot((q.get('shot') as ShotName) ?? 'combat'))
stage.resize()
window.addEventListener('resize', () => stage.resize())

// Vite serves public/ at the site root.
const handles = await loadSet(stage.scene, new URL('/assets/set/', location.origin).href, files)

function frame(): void {
  stage.render()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)

declare global {
  interface Window {
    __lab?: { ready: boolean; info: () => unknown; setShot: (n: ShotName) => void; handles: unknown }
  }
}
window.__lab = {
  ready: true,
  info: () => ({ ...stage.info(), loaded: handles.loaded, missing: handles.missing, named: [...handles.named.keys()] }),
  setShot: (n: ShotName) => {
    applyShot(stage.camera, shot(n))
    stage.resize()
  },
  handles,
}
