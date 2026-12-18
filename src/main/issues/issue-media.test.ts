import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { issueMediaNameOf } from '../../shared/issue-media'
import { removeTestFolder } from '../test-support'
import {
  givenIssueMedia,
  issueMediaFolder,
  IssueMediaStore,
  UNREFERENCED_GRACE_MS,
  writtenIssueMedia,
  type IssueMediaSource,
} from './issue-media'

let directory: string
let store: IssueMediaStore

beforeEach(() => {
  directory = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-issue-media-')))
  store = new IssueMediaStore(issueMediaFolder(path.join(directory, 'user-data')))
})

afterEach(async () => {
  await removeTestFolder(directory)
})

/** Keeps `bytes` as a file of the type `type`, and gives its name. */
async function added(type: string, bytes: Uint8Array): Promise<string> {
  const result = await store.add(type, bytes)
  if (result.kind !== 'added') throw new Error(result.message)
  return issueMediaNameOf(result.reference)!
}

describe('IssueMediaStore', () => {
  it("keeps pictures and videos in no file in the user data's folder, under names of their types", async () => {
    const picture = await added('image/png', new Uint8Array([1, 2, 3]))
    expect(picture).toMatch(/^[0-9a-f]{24}\.png$/)
    expect(
      fs.readFileSync(path.join(directory, 'user-data', 'data', 'issue-media', picture)),
    ).toEqual(Buffer.from([1, 2, 3]))
    const video = await added('video/quicktime', new Uint8Array([4, 5]))
    expect(video).toMatch(/^[0-9a-f]{24}\.mov$/)
    expect(video).not.toBe(picture)
    expect(await store.size(video)).toBe(2)
  })

  it('shows a file of this computer where it is, by its path, copying nothing', async () => {
    const source = path.join(directory, 'Screen recording 1.MOV')
    fs.writeFileSync(source, 'moving')
    expect(await store.inPlace(source)).toEqual({ kind: 'added', reference: source })
    expect(fs.existsSync(store.folder)).toBe(false)
    expect(fs.readFileSync(source, 'utf8')).toBe('moving')
  })

  it('refuses what the window cannot show, and what is no file', async () => {
    expect(await store.add('image/heic', new Uint8Array([1]))).toEqual({
      kind: 'error',
      message: 'Files of the type "image/heic" cannot be added to an issue.',
    })
    const heic = path.join(directory, 'photo.heic')
    fs.writeFileSync(heic, 'x')
    expect(await store.inPlace(heic)).toEqual({
      kind: 'error',
      message: '"photo.heic" cannot be shown in an issue.',
    })
    const folder = path.join(directory, 'folder.png')
    fs.mkdirSync(folder)
    expect(await store.inPlace(folder)).toEqual({
      kind: 'error',
      message: `"${folder}" is not a file.`,
    })
    expect((await store.inPlace(path.join(directory, 'gone.png'))).kind).toBe('error')
    expect((await store.inPlace('shot.png')).kind).toBe('error')
    expect(fs.existsSync(store.folder) ? fs.readdirSync(store.folder) : []).toEqual([])
  })

  it('reads a part of a file, with its size', async () => {
    const name = await added('video/mp4', new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))
    expect(await store.read(name, 0, 0)).toEqual({ bytes: new Uint8Array([]), size: 10 })
    expect(await store.read(name, 2, 3)).toEqual({ bytes: new Uint8Array([2, 3, 4]), size: 10 })
    expect(await store.read(name, 8, 100)).toEqual({ bytes: new Uint8Array([8, 9]), size: 10 })
    expect(await store.read(name, 20, 5)).toEqual({ bytes: new Uint8Array([]), size: 10 })
    expect(await store.read('0123456789abcdef01234567.mp4', 0, 1)).toBeNull()
    expect(await store.read('../secret.mp4', 0, 1)).toBeNull()
    expect(await store.size('../secret.mp4')).toBeNull()
  })

  it('reads a picture or a video by its path, and nothing else', async () => {
    const clip = path.join(directory, 'clip.webm')
    fs.writeFileSync(clip, Buffer.from([5, 6, 7]))
    expect(await store.read(clip, 1, 5)).toEqual({ bytes: new Uint8Array([6, 7]), size: 3 })
    const notes = path.join(directory, 'notes.txt')
    fs.writeFileSync(notes, 'secret')
    expect(await store.read(notes, 0, 6)).toBeNull()
    expect(await store.read('clip.webm', 0, 1)).toBeNull()
    expect(await store.read(path.join(directory, 'gone.png'), 0, 1)).toBeNull()
    const folder = path.join(directory, 'folder.mp4')
    fs.mkdirSync(folder)
    expect(await store.read(folder, 0, 1)).toBeNull()
  })

  it('removes what no description refers to, after a day', async () => {
    const referenced = await added('image/png', new Uint8Array([1]))
    const unreferenced = await added('image/png', new Uint8Array([2]))
    const now = Date.now()
    expect(await store.removeUnreferenced(new Set([referenced]), now)).toBe(0)
    expect(
      await store.removeUnreferenced(new Set([referenced]), now + UNREFERENCED_GRACE_MS + 60_000),
    ).toBe(1)
    expect(await store.size(referenced)).toBe(1)
    expect(await store.size(unreferenced)).toBeNull()
  })

  it('removes nothing when it has kept nothing yet', async () => {
    expect(await store.removeUnreferenced(new Set(), Date.now())).toBe(0)
  })
})

describe('givenIssueMedia', () => {
  it('gives the paths of the files this computer keeps where they are, copying nothing', async () => {
    // As in macOS's "Application Support", with a space.
    store = new IssueMediaStore(
      issueMediaFolder(path.join(directory, 'Application Support', 'Hoot')),
    )
    const picture = await added('image/png', new Uint8Array([1, 2]))
    const video = await added('video/webm', new Uint8Array([3, 4, 5]))
    const cwd = path.join(directory, 'My work')
    fs.mkdirSync(cwd)
    const shown = path.join(directory, 'Desktop', 'shot 2.png')
    const markdown = [
      `![shot](hoot-media:${picture})`,
      `<video src="hoot-media:${video}" controls></video>`,
      `![dropped](<${shown}>)`,
    ].join('\n\n')
    const given = await givenIssueMedia(markdown, cwd, store)
    expect(given).toBe(
      [
        `![shot](<${path.join(store.folder, picture)}>)`,
        `<video src="${path.join(store.folder, video)}" controls></video>`,
        `![dropped](<${shown}>)`,
      ].join('\n\n'),
    )
    expect(fs.existsSync(path.join(cwd, '.hoot'))).toBe(false)
    // An agent that writes them back writes them as they were.
    expect(await writtenIssueMedia(given, store)).toBe(markdown)
  })

  it("gives copies of another computer's files in .hoot/tmp/media of the agent's folder, which Git ignores", async () => {
    const picture = await added('image/png', new Uint8Array([1, 2]))
    const there: IssueMediaSource = {
      size: (name) => store.size(name),
      copy: (name, destination) => store.copy(name, destination),
    }
    const given = await givenIssueMedia(`![shot](hoot-media:${picture})`, directory, there)
    const media = path.join(directory, '.hoot', 'tmp', 'media')
    expect(given).toBe(`![shot](${path.join(media, picture)})`)
    expect(fs.readFileSync(path.join(media, picture))).toEqual(Buffer.from([1, 2]))
    expect(fs.readFileSync(path.join(directory, '.hoot', 'tmp', '.gitignore'), 'utf8')).toContain(
      '\n*\n',
    )
  })

  it('copies a file once, and again only when the copy is not as large', async () => {
    const picture = await added('image/png', new Uint8Array([1, 2, 3]))
    const copied: string[] = []
    const source: IssueMediaSource = {
      size: (name) => store.size(name),
      copy: async (name, destination) => {
        copied.push(name)
        await store.copy(name, destination)
      },
    }
    const markdown = `![a](hoot-media:${picture}) ![b](hoot-media:${picture})`
    await givenIssueMedia(markdown, directory, source)
    await givenIssueMedia(markdown, directory, source)
    expect(copied).toEqual([picture])
    fs.writeFileSync(path.join(directory, '.hoot', 'tmp', 'media', picture), 'x')
    await givenIssueMedia(markdown, directory, source)
    expect(copied).toEqual([picture, picture])
    expect(fs.readFileSync(path.join(directory, '.hoot', 'tmp', 'media', picture))).toEqual(
      Buffer.from([1, 2, 3]),
    )
  })

  it('leaves a description without pictures and videos, and those no longer kept, as they are', async () => {
    expect(await givenIssueMedia('# Plain', directory, store)).toBe('# Plain')
    expect(fs.existsSync(path.join(directory, '.hoot'))).toBe(false)
    const gone = `![](hoot-media:0123456789abcdef01234567.png)`
    expect(await givenIssueMedia(gone, directory, store)).toBe(gone)
  })

  it('says what went wrong when a copy cannot be made', async () => {
    const picture = await added('image/png', new Uint8Array([1]))
    const failing: IssueMediaSource = {
      size: (name) => store.size(name),
      copy: async () => {
        throw new Error('The disk is full.')
      },
    }
    await expect(givenIssueMedia(`![](hoot-media:${picture})`, directory, failing)).rejects.toThrow(
      "Could not give the agent the issue's pictures and videos: The disk is full.",
    )
  })
})

describe('writtenIssueMedia', () => {
  it('refers again to the files Hoot keeps whose paths an agent was given', async () => {
    const picture = await added('image/png', new Uint8Array([1]))
    const video = await added('video/mp4', new Uint8Array([2]))
    const given = await givenIssueMedia(`![shot](hoot-media:${picture})`, directory, store)
    const copied = path.join(directory, '.hoot', 'tmp', 'media', video)
    const unknown = path.join(directory, '.hoot', 'tmp', 'media', '0123456789abcdef01234567.png')
    const written = `${given}\n\n<video src="${copied}" controls></video>\n\nAlso ![](${unknown})`
    expect(await writtenIssueMedia(written, store)).toBe(
      `![shot](hoot-media:${picture})\n\n<video src="hoot-media:${video}" controls></video>\n\nAlso ![](${unknown})`,
    )
  })
})
