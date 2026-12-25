import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { removeTestFolder } from '../test-support'
import { BuiltinsStore } from './builtins-store'
import { SidebarStateStore } from './sidebar-state-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-builtins-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

const BROWSER = { description: 'Looks at pages.', instructions: 'Run it.' }

/** What a Hoot comes with, `browser` being its text of the one skill. */
const own = (changes: { merge?: string; browser?: Partial<typeof BROWSER> } = {}) => ({
  prompts: {
    'issue-namer': 'Name issues.',
    'issue-writer': 'Write issues.',
    merge: changes.merge ?? 'Merge it.',
  },
  skills: [{ name: 'browser', builtIn: { ...BROWSER, ...changes.browser } }],
})

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('BuiltinsStore', () => {
  it('has what Hoot comes with when nothing was saved, without writing anything', () => {
    const store = new BuiltinsStore(directory, own())
    expect(store.all()).toEqual({
      prompts: [
        { id: 'issue-namer', text: 'Name issues.', builtIn: 'Name issues.' },
        { id: 'issue-writer', text: 'Write issues.', builtIn: 'Write issues.' },
        { id: 'merge', text: 'Merge it.', builtIn: 'Merge it.' },
      ],
      skills: [{ name: 'browser', installed: true, text: BROWSER, builtIn: BROWSER }],
    })
    expect(store.prompt('merge')).toBe('Merge it.')
    expect(fs.existsSync(file)).toBe(false)
  })

  it("saves the user's text of a prompt, keeps it across instances, and forgets it once Hoot's is back", () => {
    const store = new BuiltinsStore(directory, own())
    const changed = vi.fn<() => void>()
    store.on('changed', changed)
    store.setPrompt('merge', 'Squash it.\n')
    expect(store.prompt('merge')).toBe('Squash it.')
    expect(saved()).toEqual({ prompts: { merge: 'Squash it.' } })
    expect(changed).toHaveBeenCalledTimes(1)
    expect(new BuiltinsStore(directory, own()).prompt('merge')).toBe('Squash it.')

    // Blank, or as it is.
    store.setPrompt('merge', ' ')
    store.setPrompt('merge', 'Squash it.')
    expect(changed).toHaveBeenCalledTimes(1)

    store.setPrompt('merge', 'Merge it.')
    expect(saved()).toEqual({})
    expect(new BuiltinsStore(directory, own()).prompt('merge')).toBe('Merge it.')
  })

  it('saves of a skill only what the user changed, and keeps their text while it is uninstalled', () => {
    const store = new BuiltinsStore(directory, own())
    store.setSkill('browser', { ...BROWSER, instructions: 'My way.' })
    expect(saved()).toEqual({ skills: { browser: { instructions: 'My way.' } } })
    store.setSkillInstalled('browser', false)
    expect(saved()).toEqual({ skills: { browser: { installed: false, instructions: 'My way.' } } })
    const next = new BuiltinsStore(directory, own())
    expect(next.all().skills).toEqual([
      {
        name: 'browser',
        installed: false,
        text: { ...BROWSER, instructions: 'My way.' },
        builtIn: BROWSER,
      },
    ])
    next.setSkillInstalled('browser', true)
    next.setSkill('browser', BROWSER)
    expect(saved()).toEqual({})
  })

  it("follows a newer Hoot's text of what the user left as it was", () => {
    const store = new BuiltinsStore(directory, own())
    store.setSkill('browser', { ...BROWSER, description: 'Mine.' })
    const newer = own({ merge: 'Merge it well.', browser: { instructions: 'Run it well.' } })
    const next = new BuiltinsStore(directory, newer)
    expect(next.prompt('merge')).toBe('Merge it well.')
    expect(next.all().skills[0]?.text).toEqual({
      description: 'Mine.',
      instructions: 'Run it well.',
    })
  })

  it('takes what is no text of the user’s as not there, and keeps what this Hoot does not know', () => {
    writeSettings({
      prompts: { merge: 3, 'issue-writer': ' ', later: 'Say it.' },
      skills: { browser: { installed: 'no', description: null }, later: { installed: false } },
    })
    const store = new BuiltinsStore(directory, own())
    expect(store.all()).toEqual(new BuiltinsStore(path.join(directory, 'other'), own()).all())
    store.setPrompt('merge', 'Squash it.')
    store.setSkillInstalled('browser', false)
    expect(saved()).toEqual({
      prompts: { later: 'Say it.', merge: 'Squash it.' },
      skills: { later: { installed: false }, browser: { installed: false } },
    })
    writeSettings({ prompts: ['Merge it.'], skills: 'none' })
    expect(new BuiltinsStore(directory, own()).prompt('merge')).toBe('Merge it.')
  })

  it('leaves the other settings in the file as they are', () => {
    new SidebarStateStore(directory).setOpen(false)
    new BuiltinsStore(directory, own()).setPrompt('merge', 'Squash it.')
    expect(saved()).toEqual({ sidebarCollapsed: true, prompts: { merge: 'Squash it.' } })
  })
})
