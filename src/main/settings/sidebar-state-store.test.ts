import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { removeTestFolder } from '../test-support'
import { LaunchSettingsStore } from './launch-settings-store'
import { SidebarStateStore } from './sidebar-state-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-sidebar-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('SidebarStateStore', () => {
  it('is expanded when nothing was saved, without writing anything', () => {
    expect(new SidebarStateStore(directory).open).toBe(true)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves whether the sidebar is collapsed, and keeps it across instances', () => {
    const first = new SidebarStateStore(directory)
    first.setOpen(false)
    expect(first.open).toBe(false)
    expect(saved()).toEqual({ sidebarCollapsed: true })
    expect(new SidebarStateStore(directory).open).toBe(false)

    first.setOpen(true)
    expect(saved()).toEqual({ sidebarCollapsed: false })
    expect(new SidebarStateStore(directory).open).toBe(true)
  })

  it('reports each change once', () => {
    const store = new SidebarStateStore(directory)
    const changes: boolean[] = []
    store.on('changed', (open) => changes.push(open))
    store.setOpen(true)
    store.setOpen(false)
    store.setOpen(false)
    store.setOpen(true)
    expect(changes).toEqual([false, true])
  })

  it('shares settings.json with the launch settings without overwriting them', () => {
    const launch = new LaunchSettingsStore(directory)
    const sidebar = new SidebarStateStore(directory)
    launch.setYoloMode(false)
    sidebar.setOpen(false)
    launch.setDefaultAgent('agent-1')
    expect(saved()).toMatchObject({
      launchSettings: { yoloMode: false, defaultAgentId: 'agent-1' },
      sidebarCollapsed: true,
    })
    expect(new LaunchSettingsStore(directory).all().defaultAgent).toBe('agent-1')
    expect(new SidebarStateStore(directory).open).toBe(false)
  })

  it('is expanded when the saved value is not a boolean or the file is malformed', () => {
    writeSettings({ sidebarCollapsed: 'yes' })
    expect(new SidebarStateStore(directory).open).toBe(true)
    writeSettings('{ not json')
    const store = new SidebarStateStore(directory)
    expect(store.open).toBe(true)
    store.setOpen(false)
    expect(saved()).toEqual({ sidebarCollapsed: true })
  })
})

describe('SidebarStateStore: width', () => {
  it('is 275 pixels wide when nothing was saved, without writing anything', () => {
    expect(new SidebarStateStore(directory).width).toBe(275)
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves the width, and keeps it across instances', () => {
    const first = new SidebarStateStore(directory)
    first.setWidth(320)
    expect(first.width).toBe(320)
    expect(saved()).toEqual({ sidebarWidth: 320 })
    expect(new SidebarStateStore(directory).width).toBe(320)
  })

  it('saves a width brought within 240 to 520 pixels, in whole pixels', () => {
    const store = new SidebarStateStore(directory)
    store.setWidth(900)
    expect(store.width).toBe(520)
    expect(saved()).toEqual({ sidebarWidth: 520 })
    store.setWidth(100)
    expect(saved()).toEqual({ sidebarWidth: 240 })
    store.setWidth(300.4)
    expect(saved()).toEqual({ sidebarWidth: 300 })
  })

  it('writes nothing when the width does not change', () => {
    const store = new SidebarStateStore(directory)
    store.setWidth(275)
    expect(fs.existsSync(file)).toBe(false)
    store.setWidth(330)
    fs.writeFileSync(file, JSON.stringify({ sidebarWidth: 330, marker: true }))
    store.setWidth(330.2)
    expect(saved()).toEqual({ sidebarWidth: 330, marker: true })
  })

  it('reads a saved width outside the limits as the nearest limit, and one that is not a number as the default', () => {
    writeSettings({ sidebarWidth: 2000 })
    expect(new SidebarStateStore(directory).width).toBe(520)
    writeSettings({ sidebarWidth: 'wide' })
    expect(new SidebarStateStore(directory).width).toBe(275)
  })

  it('shares settings.json with the rest of the sidebar state', () => {
    const sidebar = new SidebarStateStore(directory)
    sidebar.setOpen(false)
    sidebar.setWidth(400)
    expect(saved()).toEqual({ sidebarCollapsed: true, sidebarWidth: 400 })
    const reopened = new SidebarStateStore(directory)
    expect(reopened.open).toBe(false)
    expect(reopened.width).toBe(400)
  })
})

describe('SidebarStateStore: shown project', () => {
  it('shows the first project when nothing was saved, without writing anything', () => {
    expect(new SidebarStateStore(directory).project).toBeNull()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves the project shown, and keeps it across instances', () => {
    const first = new SidebarStateStore(directory)
    first.setProject('/Users/dev/storefront')
    expect(first.project).toBe('/Users/dev/storefront')
    expect(saved()).toEqual({ sidebarProject: '/Users/dev/storefront' })
    expect(new SidebarStateStore(directory).project).toBe('/Users/dev/storefront')
  })

  it('leaves alone which projects an earlier version kept collapsed', () => {
    writeSettings({ collapsedProjects: [2], collapsedComputers: ['ab'.repeat(32)] })
    new SidebarStateStore(directory).setProject('/Users/dev/storefront')
    expect(saved()).toEqual({
      collapsedProjects: [2],
      collapsedComputers: ['ab'.repeat(32)],
      sidebarProject: '/Users/dev/storefront',
    })
  })

  it('shows it also where an earlier version left its Chats tab chosen', () => {
    writeSettings({ sidebarTab: 'chats', sidebarProject: '/Users/dev/storefront' })
    expect(new SidebarStateStore(directory).project).toBe('/Users/dev/storefront')
  })

  it('reads a saved value that is not a root as no project, and writes nothing needlessly', () => {
    writeSettings({ sidebarProject: 3 })
    expect(new SidebarStateStore(directory).project).toBeNull()
    writeSettings({ sidebarProject: '' })
    expect(new SidebarStateStore(directory).project).toBeNull()
    fs.writeFileSync(file, JSON.stringify({ sidebarProject: '/Users/dev/infra', marker: true }))
    const store = new SidebarStateStore(directory)
    store.setProject('/Users/dev/infra')
    expect(saved()).toEqual({ sidebarProject: '/Users/dev/infra', marker: true })
  })
})

describe('SidebarStateStore: hidden tabs', () => {
  it('has every project’s tab shown when nothing was saved, without writing anything', () => {
    expect(new SidebarStateStore(directory).hiddenProjects).toEqual([])
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves which projects’ tabs are hidden, apart from the one shown, across instances', () => {
    const first = new SidebarStateStore(directory)
    first.setProject('/Users/dev/storefront')
    first.setHiddenProjects(['/Users/dev/infra', '/Users/dev/docs'])
    expect(first.hiddenProjects).toEqual(['/Users/dev/infra', '/Users/dev/docs'])
    expect(saved()).toEqual({
      sidebarProject: '/Users/dev/storefront',
      hiddenProjects: ['/Users/dev/infra', '/Users/dev/docs'],
    })
    const reopened = new SidebarStateStore(directory)
    expect(reopened.hiddenProjects).toEqual(['/Users/dev/infra', '/Users/dev/docs'])

    reopened.setHiddenProjects([])
    expect(new SidebarStateStore(directory).hiddenProjects).toEqual([])
  })

  it('leaves out saved values that are not roots', () => {
    writeSettings({ hiddenProjects: ['/Users/dev/infra', '', 3, null] })
    expect(new SidebarStateStore(directory).hiddenProjects).toEqual(['/Users/dev/infra'])
    writeSettings({ hiddenProjects: 'all' })
    expect(new SidebarStateStore(directory).hiddenProjects).toEqual([])
  })
})

describe('SidebarStateStore: session tabs', () => {
  it('knows of none when nothing was saved, without writing anything', () => {
    expect(new SidebarStateStore(directory).sessionTabs).toBeNull()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves which sessions have tabs, in their order, also none, across instances', () => {
    const first = new SidebarStateStore(directory)
    first.setSessionTabs(['s2', 's1'])
    expect(first.sessionTabs).toEqual(['s2', 's1'])
    expect(saved()).toEqual({ sessionTabs: ['s2', 's1'] })
    const reopened = new SidebarStateStore(directory)
    expect(reopened.sessionTabs).toEqual(['s2', 's1'])
    reopened.setSessionTabs([])
    expect(new SidebarStateStore(directory).sessionTabs).toEqual([])
  })

  it('leaves out saved values that are not keys', () => {
    writeSettings({ sessionTabs: ['s1', 3, null] })
    expect(new SidebarStateStore(directory).sessionTabs).toEqual(['s1'])
    writeSettings({ sessionTabs: 'all' })
    expect(new SidebarStateStore(directory).sessionTabs).toBeNull()
  })
})
