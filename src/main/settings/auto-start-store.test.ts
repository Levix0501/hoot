import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { AutoStartStore } from './auto-start-store'
import { SidebarStateStore } from './sidebar-state-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-auto-start-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('AutoStartStore', () => {
  it('is off when nothing was saved, without writing anything', () => {
    expect(new AutoStartStore(directory).limit).toBe(0)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves the limit and keeps it across instances', () => {
    const first = new AutoStartStore(directory)
    first.setLimit(3)
    expect(first.limit).toBe(3)
    expect(saved()).toEqual({ autoStartLimit: 3 })
    expect(new AutoStartStore(directory).limit).toBe(3)
  })

  it('forgets the limit once off', () => {
    const store = new AutoStartStore(directory)
    store.setLimit(2)
    store.setLimit(0)
    expect(store.limit).toBe(0)
    expect(saved()).toEqual({})
    expect(new AutoStartStore(directory).limit).toBe(0)
  })

  it('takes a limit it does not offer as off', () => {
    const store = new AutoStartStore(directory)
    store.setLimit(2)
    store.setLimit(6)
    expect(store.limit).toBe(0)
    store.setLimit(2)
    store.setLimit(1.5)
    expect(store.limit).toBe(0)
  })

  it('reads a saved limit it does not offer as off', () => {
    writeSettings({ autoStartLimit: 12 })
    expect(new AutoStartStore(directory).limit).toBe(0)
    writeSettings({ autoStartLimit: '2' })
    expect(new AutoStartStore(directory).limit).toBe(0)
  })

  it('leaves the other settings in the file as they are', () => {
    new SidebarStateStore(directory).setOpen(false)
    new AutoStartStore(directory).setLimit(4)
    expect(saved()).toEqual({ sidebarCollapsed: true, autoStartLimit: 4 })
    expect(new SidebarStateStore(directory).open).toBe(false)
  })
})
