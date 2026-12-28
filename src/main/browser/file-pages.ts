import { isUtf8 } from 'node:buffer'
import { createHash } from 'node:crypto'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { FILE_PAGE_SCHEME, withFileAddresses } from '../../shared/browser'
import { parentPath } from '../../shared/files'
import { requestedRange } from '../byte-range'
import { entryIn } from '../files/file-places'

/** How the scheme of files' pages may be used: as an address of the web's. */
export const FILE_PAGE_PRIVILEGES = {
  scheme: FILE_PAGE_SCHEME,
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
}

/** A request of a page's, or for one, as Electron gives it. */
export type PageRequest = Request & {
  /** The site of the page that made it; none for one Hoot made, as when the user goes to an address. */
  initiatorOrigin?: string
}

export interface FilePagesOptions {
  /** The user's home folder. */
  home: string
  /** The project's folder or the worktree that a file is in, by its real path; `null` when it is in none. */
  folderOf(file: string): Promise<string | null>
  /** Reads a file by its `file://` address, as Chromium does, which tells its type: whole, or a part (`bytes=0-99`). */
  read(address: string, part: string | null): Promise<Response>
}

/**
 * The files of this computer that browser tabs show, such as an HTML file
 * with the scripts, styles and pictures it names. The user goes to one by
 * its `file://` address, which leads to one of Hoot's own scheme, where its
 * page runs, as Electron asks for local pages: Chromium would let a page at
 * a `file://` address read every file on the computer, and every site as the
 * user, and send them anywhere.
 *
 * At its own address, a page is of a site of its own, which has the files of
 * one folder: of the project's folder or the worktree the page is in, or
 * else of the folder right around it; but never of the home folder or one
 * around that, where a page has only itself. It has none that a symbolic
 * link leads to outside of the folder, nor hidden ones, such as `.env` and
 * those in `.git`. No other site can load or read them. The same folder is
 * the same site each time, so that what its pages store lasts.
 */
export class FilePages {
  /** What each site has the files of: a folder, or a file alone; by the name its addresses have for it. */
  private readonly roots = new Map<string, string>()

  constructor(private readonly options: FilePagesOptions) {}

  /** Answers a request for a file by its `file://` address, which only Hoot may make: with where its page runs. */
  async open(request: PageRequest): Promise<Response> {
    if (request.initiatorOrigin !== undefined) return Response.error()
    const { pathname, search } = new URL(request.url)
    const root = await this.rootFor(await realPath(fileURLToPath(request.url)))
    const site = createHash('sha256').update(root).digest('hex').slice(0, 32)
    this.roots.set(site, root)
    const location = `${FILE_PAGE_SCHEME}://${site}${pathname}${search}`
    return new Response(null, { status: 302, headers: { Location: location } })
  }

  /** What the site of a page has the files of, by the real path of the page's file. */
  private async rootFor(file: string): Promise<string> {
    const home = await realPath(this.options.home)
    const folder = await this.options.folderOf(file)
    const entry = folder === null ? null : entryIn(folder, file)
    const folders = [path.dirname(file)]
    // A page in a hidden folder, as in `.output/public`, has the files next to it there.
    if (folder !== null && entry !== null && !isHidden(parentPath(entry))) folders.unshift(folder)
    return folders.find((root) => root !== home && entryIn(root, home) === null) ?? file
  }

  /** Answers a request at the address of a file's page, or of a file it loads: with the file. */
  async serve(request: PageRequest): Promise<Response> {
    const { host } = new URL(request.url)
    const { initiatorOrigin } = request
    if (initiatorOrigin !== undefined && initiatorOrigin !== `${FILE_PAGE_SCHEME}://${host}`) {
      return Response.error()
    }
    const found = await fileIn(this.roots.get(host), withFileAddresses(request.url))
    if (found === null) return new Response(null, { status: 404, statusText: 'Not Found' })
    const { file, size } = found
    const range = requestedRange(request.headers.get('range'), size)
    if (range === 'unsatisfiable') {
      return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
    }
    const part = range === null ? null : `bytes=${range.start}-${range.end}`
    const read = await this.options.read(pathToFileURL(file).href, part)
    const type = read.headers.get('content-type') ?? 'application/octet-stream'
    // Without `no-cache`, a page that is reloaded has its styles, scripts and pictures as they were.
    const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-cache' }
    if (range !== null) {
      return new Response(read.body, {
        status: 206,
        headers: {
          ...headers,
          'Content-Length': String(range.end - range.start + 1),
          'Content-Range': `bytes ${range.start}-${range.end}/${size}`,
        },
      })
    }
    if (!type.startsWith('text/')) return new Response(read.body, { headers })
    // Chromium looks for UTF-8 in a text that does not say its encoding only at `file://` addresses.
    const text = new Uint8Array(await read.arrayBuffer())
    return new Response(text, {
      headers: isUtf8(text) ? { ...headers, 'Content-Type': `${type}; charset=utf-8` } : headers,
    })
  }
}

/** The real path of a file, without symbolic links; of one that is not there, that of its folder with its name. */
async function realPath(file: string): Promise<string> {
  const folder = path.dirname(file)
  return fs
    .realpath(file)
    .catch(async () =>
      path.join(await fs.realpath(folder).catch(() => folder), path.basename(file)),
    )
}

/** Whether a file or a folder is hidden, by its path from the folder it is in: whether a part of it starts with a dot. */
function isHidden(entry: string): boolean {
  return entry.split('/').some((part) => part.startsWith('.'))
}

/**
 * The file at a `file://` address that a site with the files of `root` has,
 * by its real path, with its size; `null` for none.
 */
async function fileIn(
  root: string | undefined,
  address: string,
): Promise<{ file: string; size: number } | null> {
  if (root === undefined) return null
  try {
    const file = await fs.realpath(fileURLToPath(address))
    const entry = entryIn(root, file)
    if (file !== root && (entry === null || isHidden(entry))) return null
    const stats = await fs.stat(file)
    return stats.isFile() ? { file, size: stats.size } : null
  } catch {
    return null
  }
}
