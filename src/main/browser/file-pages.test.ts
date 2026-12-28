import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { withFileAddresses } from '../../shared/browser'
import { removeTestFolder } from '../test-support'
import { FilePages, type PageRequest } from './file-pages'

/** The types Chromium gives the test's files. */
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.png': 'image/png',
}

let root: string
let home: string
let project: string
let pages: FilePages

/** Writes a file at a path from the test's folder, and gives its full path. */
function write(file: string, content: string | Uint8Array = ''): string {
  const full = path.join(root, file)
  fs.mkdirSync(path.dirname(full), { recursive: true })
  fs.writeFileSync(full, content)
  return full
}

/** Reads a file as Chromium does: whole or a part, and either with the status 200. */
async function read(address: string, part: string | null): Promise<Response> {
  const file = fileURLToPath(address)
  const [start = 0, end = Infinity] = part?.match(/\d+/g)?.map(Number) ?? []
  return new Response(fs.readFileSync(file).subarray(start, end + 1), {
    headers: { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' },
  })
}

/** A request for `url`, which the page at the site `from` makes, or Hoot when it is not given. */
function request(url: string, from?: string, range?: string): PageRequest {
  const made = new Request(url, range === undefined ? {} : { headers: { range } })
  return from === undefined ? made : Object.assign(made, { initiatorOrigin: from })
}

/** Where the page of a file runs, once the user goes to it. */
async function open(file: string, rest = ''): Promise<string> {
  const response = await pages.open(request(`${pathToFileURL(file).href}${rest}`))
  expect(response.status).toBe(302)
  return response.headers.get('location')!
}

/** The answer to the page of a file, once the user goes to it, or to a part of the file (`bytes=0-99`). */
async function answer(file: string, range?: string): Promise<Response> {
  return pages.serve(request(await open(file), undefined, range))
}

/** The status a file has for the page at `address`, by its full path. */
async function statusFor(address: string, file: string): Promise<number> {
  const site = siteOf(address)
  const { pathname } = pathToFileURL(file)
  return (await pages.serve(request(`${site}${pathname}`, site))).status
}

const siteOf = (address: string) => /^hoot-file:\/\/[\da-f]{32}/.exec(address)![0]

beforeEach(() => {
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-file-pages-')))
  home = path.join(root, 'home')
  project = path.join(home, 'project')
  fs.mkdirSync(project, { recursive: true })
  pages = new FilePages({
    home,
    folderOf: async (file) => (file.startsWith(`${project}${path.sep}`) ? project : null),
    read,
  })
})

afterEach(async () => {
  await removeTestFolder(root)
})

describe('the address of a file', () => {
  it("leads to where its page runs, on the site of its project's folder", async () => {
    const file = write('home/project/docs/My Page.html')
    const address = await open(file, '?tab=1')
    expect(address).toMatch(/^hoot-file:\/\/[\da-f]{32}\/.*\/docs\/My%20Page\.html\?tab=1$/)
    expect(withFileAddresses(address)).toBe(`${pathToFileURL(file).href}?tab=1`)
    expect(siteOf(await open(write('home/project/a.html')))).toBe(siteOf(address))
    expect(siteOf(await open(write('home/other/a.html')))).not.toBe(siteOf(address))
  })

  it('is the same each time, so that what its pages store lasts', async () => {
    const file = write('home/project/a.html')
    const first = await open(file)
    pages = new FilePages({ home, folderOf: async () => project, read })
    expect(await open(file)).toBe(first)
  })

  it('leads no page anywhere', async () => {
    const file = pathToFileURL(write('home/project/a.html')).href
    for (const from of ['https://example.com', 'null', siteOf(await open(fileURLToPath(file)))]) {
      expect((await pages.open(request(file, from))).type).toBe('error')
    }
  })
})

describe('the files of a page', () => {
  it('are those of its project', async () => {
    const page = await open(write('home/project/docs/index.html', '<p>Hi</p>'))
    expect(await (await pages.serve(request(page))).text()).toBe('<p>Hi</p>')
    expect(await statusFor(page, write('home/project/docs/style.css'))).toBe(200)
    expect(await statusFor(page, write('home/project/shared/logo.png'))).toBe(200)
    expect(await statusFor(page, write('home/other/a.css'))).toBe(404)
    expect(await statusFor(page, write('home/project-2/a.css'))).toBe(404)
    expect(await statusFor(page, path.join(project, 'none.css'))).toBe(404)
    expect(await statusFor(page, path.join(project, 'docs'))).toBe(404)
  })

  it('are those around it, in no project', async () => {
    const page = await open(write('home/downloads/site/index.html'))
    expect(await statusFor(page, write('home/downloads/site/css/a.css'))).toBe(200)
    expect(await statusFor(page, write('home/downloads/a.css'))).toBe(404)
  })

  it('are none that are hidden, unless the page is with them', async () => {
    const page = await open(write('home/project/index.html'))
    expect(await statusFor(page, write('home/project/.env'))).toBe(404)
    expect(await statusFor(page, write('home/project/.git/config'))).toBe(404)
    const built = await open(write('home/project/.output/public/index.html'))
    expect(await statusFor(built, write('home/project/.output/public/a.css'))).toBe(200)
    expect(await statusFor(built, write('home/project/.output/server/a.css'))).toBe(404)
    expect(await statusFor(built, write('home/project/a.css'))).toBe(404)
  })

  it('are none but itself in the home folder, or around it', async () => {
    for (const file of ['home/index.html', 'index.html']) {
      const page = await open(write(file))
      expect((await pages.serve(request(page))).status).toBe(200)
      expect(await statusFor(page, write('home/notes.css'))).toBe(404)
      expect(await statusFor(page, write('home/project/a.css'))).toBe(404)
    }
    // Not even when the home folder is a project.
    pages = new FilePages({ home, folderOf: async () => home, read })
    const page = await open(write('home/site/index.html'))
    expect(await statusFor(page, write('home/site/a.css'))).toBe(200)
    expect(await statusFor(page, write('home/notes.css'))).toBe(404)
  })

  it.skipIf(process.platform === 'win32')('are none a symbolic link leads to outside', async () => {
    const page = await open(write('home/project/index.html'))
    const secret = write('home/other/secret.css')
    fs.symlinkSync(secret, path.join(project, 'out.css'))
    fs.symlinkSync(write('home/project/shared/a.css'), path.join(project, 'in.css'))
    expect(await statusFor(page, path.join(project, 'out.css'))).toBe(404)
    expect(await statusFor(page, path.join(project, 'in.css'))).toBe(200)
    // The page's folder is where it really is, whatever way led to it.
    fs.symlinkSync(path.dirname(secret), path.join(root, 'way'))
    write('home/other/index.html')
    const linked = await open(path.join(root, 'way', 'index.html'))
    expect(await statusFor(linked, path.join(root, 'way', 'secret.css'))).toBe(200)
  })

  it('are of no other site', async () => {
    const page = await open(write('home/project/index.html'))
    for (const from of ['https://example.com', 'null', 'http://localhost:5173']) {
      expect((await pages.serve(request(page, from))).type).toBe('error')
    }
    const other = await open(write('home/other/index.html'))
    expect((await pages.serve(request(page, siteOf(other)))).type).toBe('error')
    const unknown = page.replace(siteOf(page), `hoot-file://${'0'.repeat(32)}`)
    expect((await pages.serve(request(unknown))).status).toBe(404)
  })

  it('come once they are there, for a page that was not', async () => {
    const file = path.join(project, 'later.html')
    const page = await open(file)
    expect((await pages.serve(request(page))).status).toBe(404)
    write('home/project/later.html', 'here')
    expect(await (await pages.serve(request(page))).text()).toBe('here')
  })
})

describe('the answer with a file', () => {
  it('says its type, and to ask for it again', async () => {
    const response = await answer(write('home/project/a.png', new Uint8Array([1, 2, 3])))
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3]))
  })

  it('says that a text is UTF-8 when it is', async () => {
    const chinese = await answer(write('home/project/a.html', '<p>你好</p>'))
    expect(chinese.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await chinese.text()).toBe('<p>你好</p>')
    // 你好 in GBK, which the page says itself.
    const gbk = await answer(write('home/project/b.html', new Uint8Array([0xc4, 0xe3, 0xba, 0xc3])))
    expect(gbk.headers.get('content-type')).toBe('text/html')
  })

  it('is the part a range asks for, as a video is read', async () => {
    const file = write('home/project/a.png', '0123456789')
    for (const [range, part, says] of [
      ['bytes=0-', '0123456789', 'bytes 0-9/10'],
      ['bytes=2-4', '234', 'bytes 2-4/10'],
      ['bytes=-3', '789', 'bytes 7-9/10'],
    ] as const) {
      const response = await answer(file, range)
      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe(says)
      expect(response.headers.get('content-length')).toBe(String(part.length))
      expect(await response.text()).toBe(part)
    }
    const past = await answer(file, 'bytes=10-')
    expect(past.status).toBe(416)
    expect(past.headers.get('content-range')).toBe('bytes */10')
  })
})
