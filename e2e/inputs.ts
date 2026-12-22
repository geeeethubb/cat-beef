// Scripted touch exchanges and late-delivery emulation, shared by edges / delivery / framerate specs.
//
// Late delivery: under Playwright's clock, Event.timeStamp is the fake performance.now() at the event's
// first read, i.e. its handling time. Real input on a paused clock is therefore always stamped exactly when
// it is handled, and no real-input test can tell a driver that honours PointerEvent.timeStamp from one that
// stamps input at handling time. These helpers dispatch synthetic events whose timeStamp is set to an
// earlier sim instant, delivered later (e.g. on the next 30 Hz frame), on the element the game listens on.
import type { Page } from '@playwright/test'
import { flickLeft, gamePoint, waitEvent, type Chew, type FakeClock, type Touch, type GameWindow, type Ev } from './helpers.ts'

/**
 * Dispatch a synthetic PointerEvent on #frame whose timeStamp is sim time `stampSim` (converted with the
 * page's sim/performance.now() offset, so only while the game is not paused).
 */
export async function synthPointer(
  page: Page,
  type: 'pointermove' | 'pointerup',
  o: { pointerId: number; x: number; y: number; stampSim: number },
): Promise<void> {
  await page.evaluate(
    ({ type, pointerId, x, y, stampSim }) => {
      const cb = (window as unknown as GameWindow).__catbeef!
      if (cb.paused()) throw new Error('synthPointer: the game is paused (sim/page clock offset unknown)')
      const ts = performance.now() - (cb.now() - stampSim)
      const up = type === 'pointerup'
      const e = new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        composed: true,
        pointerId,
        pointerType: 'touch',
        isPrimary: true,
        clientX: x,
        clientY: y,
        button: up ? 0 : -1,
        buttons: up ? 0 : 1,
      })
      Object.defineProperty(e, 'timeStamp', { value: ts })
      document.getElementById('frame')!.dispatchEvent(e)
    },
    { type, ...o },
  )
}

/** Dispatch a synthetic KeyboardEvent on window whose timeStamp is sim time `stampSim`. */
export async function synthKey(page: Page, type: 'keydown' | 'keyup', code: string, stampSim: number): Promise<void> {
  await page.evaluate(
    ({ type, code, stampSim }) => {
      const cb = (window as unknown as GameWindow).__catbeef!
      if (cb.paused()) throw new Error('synthKey: the game is paused')
      const ts = performance.now() - (cb.now() - stampSim)
      const key = code === 'Space' ? ' ' : code
      const e = new KeyboardEvent(type, { code, key, bubbles: true, cancelable: true })
      Object.defineProperty(e, 'timeStamp', { value: ts })
      window.dispatchEvent(e)
    },
    { type, code, stampSim },
  )
}

/** One exchange played with one finger, all times relative to its chew / tell / dodge / window open. */
export interface ExScript {
  /** Growl: finger down at chew + `at` (default 60) for `ms`. */
  growl?: { ms: number; at?: number }
  /** Dodge flick whose 32 px crossing lands at tell + swipeAt (48 px flick, lifted 32 ms later). */
  swipeAt?: number
  /** Counter taps, ms after the dodge (each held 30 ms, or until 1 ms before the next). */
  taps?: number[]
  /** Finisher: press `at` ms after the window opens (= the second tap), held `hold` ms. */
  finisher?: { at: number; hold: number }
}

export interface Played {
  dodgeT: number
  openT: number
  /** The exchangeEnd of this exchange. */
  end: Ev<'exchangeEnd'>
}

/** Play `s` on `chew` with real CDP touch at exact page-clock times, then advance to the exchange's end. */
export async function playExchange(page: Page, clock: FakeClock, touch: Touch, chew: Chew, s: ExScript): Promise<Played> {
  const p = gamePoint(page)
  const f = gamePoint(page, 0.7)
  if (s.growl) {
    const at = chew.t + (s.growl.at ?? 60)
    await clock.to(at)
    await touch.down(p.x, p.y)
    await clock.to(at + s.growl.ms)
    await touch.up()
  }
  let dodgeT = Number.NaN
  let openT = Number.NaN
  if (s.swipeAt !== undefined) {
    dodgeT = chew.tellStart + s.swipeAt
    await flickLeft(clock, touch, { ...f, crossAt: dodgeT })
    const taps = s.taps ?? []
    for (let i = 0; i < taps.length; i++) {
      const at = dodgeT + taps[i]!
      const next = taps[i + 1]
      await clock.to(at)
      await touch.down(p.x, p.y)
      await clock.to(Math.min(at + 30, next === undefined ? Number.POSITIVE_INFINITY : dodgeT + next - 1))
      await touch.up()
    }
    if (s.finisher) {
      if (taps.length < 2) throw new Error('a finisher needs two counter taps')
      openT = dodgeT + taps[1]!
      await clock.to(openT + s.finisher.at)
      await touch.down(p.x, p.y)
      await clock.to(openT + s.finisher.at + s.finisher.hold)
      await touch.up()
    }
  }
  const end = await waitEvent(page, clock, 'exchangeEnd', { since: chew.t, step: 16, maxMs: 6000 })
  return { dodgeT, openT, end }
}
