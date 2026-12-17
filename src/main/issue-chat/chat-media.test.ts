import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatMediaKind } from '../../shared/issue-chat'
import { removeTestFolder } from '../test-support'
import { attachDialogProperties, ChatMediaStore } from './chat-media'

let root: string
let store: ChatMediaStore

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-chat-media-'))
  store = new ChatMediaStore(path.join(root, 'media'))
})

afterEach(async () => {
  await removeTestFolder(root)
})

describe('ChatMediaStore', () => {
  it('keeps a copy of a pasted file, named as an issue’s media are', async () => {
    const saved = await store.save({
      name: 'Shot.PNG',
      type: 'image/png',
      path: '',
      bytes: new Uint8Array([1, 2, 3]),
    })
    expect(saved).toMatchObject({ name: 'Shot.PNG', kind: 'image' })
    expect(path.basename(saved.path)).toBe(`${saved.id}.png`)
    expect(saved.id).toMatch(/^[0-9a-f]{24}$/)
    expect([...fs.readFileSync(saved.path)]).toEqual([1, 2, 3])
    expect([...((await store.read(saved.path)) ?? [])]).toEqual([1, 2, 3])
  })

  it('keeps a copy of a dropped file', async () => {
    const source = path.join(root, 'notes.txt')
    fs.writeFileSync(source, 'hello')
    const saved = await store.save({ name: 'notes.txt', type: '', path: source, bytes: null })
    expect(saved.kind).toBe('file')
    expect(fs.readFileSync(saved.path, 'utf8')).toBe('hello')
  })

  it('attaches a folder as it is, and never removes it', async () => {
    const designs = path.join(root, 'designs')
    fs.mkdirSync(designs)
    fs.writeFileSync(path.join(designs, 'a.txt'), 'a')
    const saved = await store.save({ name: 'x', type: '', path: designs, bytes: null })
    expect(saved).toEqual({ id: saved.id, path: designs, name: 'designs', kind: 'folder' })
    expect(fs.existsSync(path.join(root, 'media'))).toBe(false)
    expect(store.owns(saved.path)).toBe(false)
    await store.discard([saved.path])
    expect(fs.readFileSync(path.join(designs, 'a.txt'), 'utf8')).toBe('a')
  })

  it('attaches what was picked, telling what could not be', async () => {
    const source = path.join(root, 'notes.txt')
    fs.writeFileSync(source, 'hello')
    const gone = path.join(root, 'gone.txt')
    const done = await store.saveAll([source, root, gone])
    expect(done.attached.map((media) => [media.name, media.kind])).toEqual([
      ['notes.txt', 'file'],
      [path.basename(root), 'folder'],
    ])
    expect(done.failed).toEqual([
      { name: 'gone.txt', message: 'Only files and folders can be attached.' },
    ])
  })

  it('shows and removes only its own copies', async () => {
    const saved = await store.save({ name: 'a', type: '', path: '', bytes: new Uint8Array([7]) })
    const other = path.join(root, 'secret.txt')
    fs.writeFileSync(other, 'no')
    expect(store.owns(saved.path)).toBe(true)
    expect(store.owns(other)).toBe(false)
    expect(store.owns(path.join(root, 'media', '..', 'secret.txt'))).toBe(false)
    expect(await store.read(other)).toBeNull()
    await store.discard([saved.path, other])
    expect(fs.existsSync(saved.path)).toBe(false)
    expect(fs.existsSync(other)).toBe(true)
  })
})

describe('attachDialogProperties', () => {
  it('picks files and folders in one dialog on macOS only', () => {
    expect(attachDialogProperties('any', 'darwin')).toEqual([
      'openFile',
      'openDirectory',
      'multiSelections',
    ])
    expect(attachDialogProperties('any', 'win32')).toEqual(['openFile', 'multiSelections'])
    expect(attachDialogProperties('files', 'darwin')).toEqual(['openFile', 'multiSelections'])
    expect(attachDialogProperties('folders', 'linux')).toEqual(['openDirectory', 'multiSelections'])
  })
})

describe('chatMediaKind', () => {
  it('goes by the media type, else by the extension', () => {
    expect(chatMediaKind('image/webp', 'x')).toBe('image')
    expect(chatMediaKind('video/quicktime', 'x')).toBe('video')
    expect(chatMediaKind('', 'Clip.MOV')).toBe('video')
    expect(chatMediaKind('', 'shot.jpeg')).toBe('image')
    expect(chatMediaKind('application/pdf', 'a.pdf')).toBe('file')
    expect(chatMediaKind('', 'README')).toBe('file')
  })
})
