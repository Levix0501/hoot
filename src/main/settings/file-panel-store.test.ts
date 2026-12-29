import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { FILE_TREE_WIDTH } from '../../shared/file-panel'
import { removeTestFolder } from '../test-support'
import { FilePanelStore } from './file-panel-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-file-panel-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

describe('FilePanelStore', () => {
  it('defaults to open and the default tree width without writing anything', () => {
    expect(new FilePanelStore(directory).layout).toEqual({
      open: true,
      treeWidth: FILE_TREE_WIDTH.default,
    })
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves whether the file panel is open, and keeps it across instances', () => {
    const first = new FilePanelStore(directory)
    first.setOpen(false)
    expect(first.layout.open).toBe(false)
    expect(saved()).toEqual({ filePanelOpen: false })
    expect(new FilePanelStore(directory).layout.open).toBe(false)

    first.setOpen(true)
    expect(first.layout.open).toBe(true)
    expect(saved()).toEqual({ filePanelOpen: true })
    expect(new FilePanelStore(directory).layout.open).toBe(true)
  })

  it('defaults to open when the saved value is not a boolean or the file is malformed', () => {
    writeSettings({ filePanelOpen: 'no' })
    expect(new FilePanelStore(directory).layout.open).toBe(true)

    writeSettings('{ not json')
    const store = new FilePanelStore(directory)
    expect(store.layout.open).toBe(true)
    store.setOpen(false)
    expect(saved()).toEqual({ filePanelOpen: false })
  })

  it('saves the tree width clamped to its limits', () => {
    const store = new FilePanelStore(directory)
    store.setTreeWidth(320.4)
    expect(store.layout.treeWidth).toBe(320)
    expect(saved()).toEqual({ fileTreeWidth: 320 })
    expect(new FilePanelStore(directory).layout.treeWidth).toBe(320)

    store.setTreeWidth(50)
    expect(store.layout.treeWidth).toBe(FILE_TREE_WIDTH.min)
    store.setTreeWidth(9999)
    expect(store.layout.treeWidth).toBe(FILE_TREE_WIDTH.max)
  })
})
