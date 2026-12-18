import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { chatFileKind, chatMediaKind, type ChatMedia } from '../../shared/issue-chat'
import { removeTestFolder } from '../test-support'
import {
  attachDialogProperties,
  ChatMediaStore,
  MAX_THUMBNAIL_BYTES,
  type MakeThumbnail,
} from './chat-media'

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

  it('attaches a dropped file as it is, copying nothing, and never removes it', async () => {
    const source = path.join(root, 'notes.txt')
    fs.writeFileSync(source, 'hello')
    const saved = await store.save({ name: 'notes.txt', type: '', path: source, bytes: null })
    expect(saved).toEqual({ id: saved.id, path: source, name: 'notes.txt', kind: 'file' })
    const clip = path.join(root, 'Screen recording.MOV')
    fs.writeFileSync(clip, 'moving')
    expect(
      await store.save({ name: 'Screen recording.MOV', type: '', path: clip, bytes: null }),
    ).toMatchObject({ path: clip, kind: 'video' })
    expect(fs.existsSync(path.join(root, 'media'))).toBe(false)
    await store.discard([source, clip])
    expect(fs.readFileSync(source, 'utf8')).toBe('hello')
    expect(fs.readFileSync(clip, 'utf8')).toBe('moving')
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

  it('shows its own copies and pictures and videos where they are, and removes only its copies', async () => {
    const saved = await store.save({ name: 'a', type: '', path: '', bytes: new Uint8Array([7]) })
    const other = path.join(root, 'secret.txt')
    fs.writeFileSync(other, 'no')
    const shot = path.join(root, 'shot.png')
    fs.writeFileSync(shot, Buffer.from([8, 9]))
    expect(store.owns(saved.path)).toBe(true)
    expect(store.owns(other)).toBe(false)
    expect(store.owns(shot)).toBe(false)
    expect(store.owns(path.join(root, 'media', '..', 'secret.txt'))).toBe(false)
    expect([...((await store.read(saved.path)) ?? [])]).toEqual([7])
    expect([...((await store.read(shot)) ?? [])]).toEqual([8, 9])
    expect(await store.read(other)).toBeNull()
    expect(await store.read('shot.png')).toBeNull()
    await store.discard([saved.path, other, shot])
    expect(fs.existsSync(saved.path)).toBe(false)
    expect(fs.existsSync(other)).toBe(true)
    expect(fs.existsSync(shot)).toBe(true)
  })
})

/** What a thumbnail is made as in these tests. */
const PNG = 'data:image/png;base64,AA=='
/** A store that makes thumbnails with `make`, giving up on one after 50 ms. */
const thumbnailing = (make: MakeThumbnail) => new ChatMediaStore(path.join(root, 'media'), make, 50)
/** Keeps a copy of a one-byte file named `name`. */
const save = (into: ChatMediaStore, name: string): Promise<ChatMedia> =>
  into.save({ name, type: '', path: '', bytes: new Uint8Array([1]) })

describe('ChatMediaStore thumbnails', () => {
  it('makes none where the system makes none', async () => {
    const saved = await save(store, 'notes.txt')
    expect(await store.thumbnail(saved.path)).toBeNull()
  })

  it('makes them of files by their whole paths, and not of one too large or gone', async () => {
    const made: string[] = []
    const thumbnails = thumbnailing(async (file) => {
      made.push(file)
      return PNG
    })
    const saved = await save(thumbnails, 'notes.txt')
    const large = await save(thumbnails, 'disk.dmg')
    fs.truncateSync(large.path, MAX_THUMBNAIL_BYTES + 1)
    const dropped = path.join(root, 'report.pdf')
    fs.writeFileSync(dropped, '%PDF')
    expect(await thumbnails.thumbnail(saved.path)).toBe(PNG)
    expect(await thumbnails.thumbnail(dropped)).toBe(PNG)
    expect(await thumbnails.thumbnail(large.path)).toBeNull()
    expect(await thumbnails.thumbnail('report.pdf')).toBeNull()
    expect(await thumbnails.thumbnail(path.join(root, 'media', `${'0'.repeat(24)}.txt`))).toBeNull()
    expect(made).toEqual([saved.path, dropped])
  })

  it('makes one at a time', async () => {
    let making = 0
    let most = 0
    const thumbnails = thumbnailing(async (file) => {
      making += 1
      most = Math.max(most, making)
      await new Promise((resolve) => setTimeout(resolve, 5))
      making -= 1
      return `data:${path.extname(file)}`
    })
    const saved = await Promise.all(
      ['a.txt', 'b.csv', 'c.md'].map((name) => save(thumbnails, name)),
    )
    const made = await Promise.all(saved.map((media) => thumbnails.thumbnail(media.path)))
    expect(made).toEqual(['data:.txt', 'data:.csv', 'data:.md'])
    expect(most).toBe(1)
  })

  it('gives up on one that fails or takes too long, and goes on to the next', async () => {
    const thumbnails = thumbnailing((file) => {
      if (file.endsWith('.bad')) return Promise.reject(new Error('Not a picture'))
      if (file.endsWith('.slow')) return new Promise<string>(() => {})
      return Promise.resolve(PNG)
    })
    const bad = await save(thumbnails, 'x.bad')
    const slow = await save(thumbnails, 'x.slow')
    const fine = await save(thumbnails, 'x.txt')
    const made = await Promise.all(
      [bad, slow, fine].map((media) => thumbnails.thumbnail(media.path)),
    )
    expect(made).toEqual([null, null, PNG])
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

describe('chatFileKind', () => {
  it('goes by the extension, in any case', () => {
    expect(chatFileKind('Report.PDF')).toBe('pdf')
    expect(chatFileKind('L2-资源账单.csv')).toBe('spreadsheet')
    expect(chatFileKind('deck.key')).toBe('presentation')
    expect(chatFileKind('letter.docx')).toBe('document')
    expect(chatFileKind('README.md')).toBe('document')
    expect(chatFileKind('saltline (1).html')).toBe('web')
    expect(chatFileKind('operator.json')).toBe('code')
    expect(chatFileKind('bills.tar.gz')).toBe('archive')
    expect(chatFileKind('voice.m4a')).toBe('audio')
    expect(chatFileKind('take.MOV')).toBe('video')
    expect(chatFileKind('shot.heic')).toBe('image')
    expect(chatFileKind('chair.glb')).toBe('model')
    expect(chatFileKind('MisterDownload.dmg')).toBe('other')
  })

  it('knows names that are all extension, and some without one', () => {
    expect(chatFileKind('.env')).toBe('document')
    expect(chatFileKind('.gitignore')).toBe('document')
    expect(chatFileKind('Makefile')).toBe('code')
    expect(chatFileKind('Dockerfile')).toBe('code')
    expect(chatFileKind('LICENSE')).toBe('other')
    expect(chatFileKind('notes.')).toBe('other')
  })
})
