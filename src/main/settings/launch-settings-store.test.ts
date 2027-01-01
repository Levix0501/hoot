import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defaultLaunchSettings, type LaunchSettings } from '../../shared/launch-settings'
import { CODING_TOOL_IDS } from '../../shared/tools'
import { removeTestFolder } from '../test-support'
import { LaunchSettingsStore } from './launch-settings-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-launch-settings-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('LaunchSettingsStore', () => {
  it('starts with YOLO mode on, without writing anything', () => {
    const store = new LaunchSettingsStore(directory)
    expect(store.all()).toEqual(defaultLaunchSettings())
    expect(store.earlierOrder()).toBeNull()
    store.dropEarlierOrder()
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves YOLO mode for later instances', () => {
    new LaunchSettingsStore(directory).setYoloMode(false)
    expect(saved()).toEqual({ launchSettings: { yoloMode: false } })
    const reopened = new LaunchSettingsStore(directory)
    expect(reopened.all()).toEqual({ yoloMode: false })
    expect(reopened.earlierOrder()).toBeNull()
  })

  it('keeps the default agent and the order of the harnesses of an earlier Hoot until they are dropped', () => {
    writeSettings({
      launchSettings: {
        defaultAgentId: 'agent-1',
        yoloMode: false,
        harnessOrder: ['codex', 'antigravity', 'claude'],
      },
    })
    const store = new LaunchSettingsStore(directory)
    expect(store.all()).toEqual({ yoloMode: false })
    const earlier = {
      defaultAgent: 'agent-1',
      harnessOrder: ['codex', 'antigravity', 'claude', 'opencode', 'pi', 'deepseek', 'grok'],
    }
    expect(store.earlierOrder()).toEqual(earlier)
    // Kept while other settings change.
    store.setYoloMode(true)
    expect(new LaunchSettingsStore(directory).earlierOrder()).toEqual(earlier)

    store.dropEarlierOrder()
    expect(store.earlierOrder()).toBeNull()
    expect(saved()).toEqual({ launchSettings: { yoloMode: true } })
    expect(new LaunchSettingsStore(directory).earlierOrder()).toBeNull()
  })

  it('reads what it can of an earlier order: no default agent, and every harness once', () => {
    writeSettings({
      launchSettings: { defaultAgentId: 4, harnessOrder: ['opencode', 'gone', 3, 'opencode'] },
    })
    expect(new LaunchSettingsStore(directory).earlierOrder()).toEqual({
      defaultAgent: null,
      harnessOrder: ['opencode', 'claude', 'codex', 'antigravity', 'pi', 'deepseek', 'grok'],
    })
    writeSettings({ launchSettings: { defaultAgentId: null, harnessOrder: 'codex' } })
    expect(new LaunchSettingsStore(directory).earlierOrder()).toEqual({
      defaultAgent: null,
      harnessOrder: [...CODING_TOOL_IDS],
    })
  })

  it('ignores the rest of what earlier versions saved', () => {
    writeSettings({
      permissionLevels: { claude: 'plan', codex: 'read-only' },
      launchSettings: {
        defaultAgent: 'codex',
        confirmClose: false,
        agents: { codex: { enabled: false, model: 'x', effort: 'high', extraArgs: ['--foo'] } },
      },
    })
    const store = new LaunchSettingsStore(directory)
    expect(store.all()).toEqual(defaultLaunchSettings())
    // A tool was the default agent then, by its id.
    expect(store.earlierOrder()).toBeNull()
    store.setYoloMode(false)
    expect(saved()).toEqual({
      permissionLevels: { claude: 'plan', codex: 'read-only' },
      launchSettings: { yoloMode: false },
    })
  })

  it('replaces a saved value that YOLO mode cannot be with the default', () => {
    writeSettings({ launchSettings: { yoloMode: 'yes' } })
    expect(new LaunchSettingsStore(directory).all()).toEqual({ yoloMode: true })
    writeSettings({ launchSettings: ['yoloMode'] })
    expect(new LaunchSettingsStore(directory).all()).toEqual({ yoloMode: true })
  })

  it('reports each change once, and writes nothing when a change changes nothing', () => {
    const store = new LaunchSettingsStore(directory)
    const changes: LaunchSettings[] = []
    store.on('changed', (settings) => changes.push(settings))
    store.setYoloMode(true)
    expect(fs.existsSync(file)).toBe(false)
    store.setYoloMode(false)
    store.setYoloMode(false)
    expect(changes).toEqual([{ yoloMode: false }])
  })
})
