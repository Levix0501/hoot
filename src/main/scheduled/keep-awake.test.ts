import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarStateStore } from '../settings/sidebar-state-store'
import { removeTestFolder } from '../test-support'
import { KeepAwake } from './keep-awake'

let directory: string
let file: string
/** Whether any task runs by itself. */
let needed: boolean

/** What holds the computer awake now, by their ids. */
const held = new Set<number>()
let lastId = 0
const power = {
  start: vi.fn<(type: 'prevent-app-suspension' | 'prevent-display-sleep') => number>(() => {
    held.add(++lastId)
    return lastId
  }),
  stop: vi.fn<(id: number) => boolean>((id) => held.delete(id)),
}

const make = () => new KeepAwake(directory, { power, needed: () => needed })
const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-keep-awake-')), 'nested')
  file = path.join(directory, 'settings.json')
  needed = true
  held.clear()
  vi.clearAllMocks()
})

afterEach(() => removeTestFolder(path.dirname(directory)))

describe('KeepAwake', () => {
  it('is off until the user turns it on, and lets the computer sleep', () => {
    const keepAwake = make()
    keepAwake.update()
    expect(keepAwake.on).toBe(false)
    expect(power.start).not.toHaveBeenCalled()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('holds the computer awake, but not its display, until it is turned off', () => {
    const keepAwake = make()
    keepAwake.turn(true)
    keepAwake.update()
    expect(power.start.mock.calls).toEqual([['prevent-app-suspension']])
    expect(held.size).toBe(1)
    keepAwake.turn(false)
    keepAwake.update()
    expect(held.size).toBe(0)
    expect(power.stop).toHaveBeenCalledTimes(1)
  })

  it('holds it only while a task runs by itself', () => {
    needed = false
    const keepAwake = make()
    keepAwake.turn(true)
    expect(held.size).toBe(0)
    needed = true
    keepAwake.update()
    expect(held.size).toBe(1)
    needed = false
    keepAwake.update()
    expect(held.size).toBe(0)
    expect(keepAwake.on).toBe(true)
  })

  it('keeps the choice across instances, beside the other settings', () => {
    new SidebarStateStore(directory).setOpen(false)
    make().turn(true)
    expect(saved()).toEqual({ sidebarCollapsed: true, keepAwake: true })
    const next = make()
    expect(next.on).toBe(true)
    next.turn(false)
    expect(saved()).toEqual({ sidebarCollapsed: true })
    expect(make().on).toBe(false)
  })
})
