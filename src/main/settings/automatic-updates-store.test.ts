import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { AutomaticUpdatesStore } from './automatic-updates-store'
import { SidebarStateStore } from './sidebar-state-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-automatic-updates-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('AutomaticUpdatesStore', () => {
  it('is on when nothing was saved, without writing anything', () => {
    expect(new AutomaticUpdatesStore(directory).on).toBe(true)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('stays off across instances once turned off', () => {
    const first = new AutomaticUpdatesStore(directory)
    first.setOn(false)
    expect(first.on).toBe(false)
    expect(saved()).toEqual({ automaticUpdates: false })
    expect(new AutomaticUpdatesStore(directory).on).toBe(false)
  })

  it('keeps nothing once turned on again', () => {
    const store = new AutomaticUpdatesStore(directory)
    store.setOn(false)
    store.setOn(true)
    expect(store.on).toBe(true)
    expect(saved()).toEqual({})
    expect(new AutomaticUpdatesStore(directory).on).toBe(true)
  })

  it('leaves the other settings in the file as they are', () => {
    new SidebarStateStore(directory).setOpen(false)
    new AutomaticUpdatesStore(directory).setOn(false)
    expect(saved()).toEqual({ sidebarCollapsed: true, automaticUpdates: false })
    expect(new SidebarStateStore(directory).open).toBe(false)
  })
})
