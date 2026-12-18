import {
  ISSUE_MEDIA_SCHEME,
  issueMediaFileOf,
  issueMediaType,
  issueMediaUrlSlot,
} from '../../shared/issue-media'

/**
 * How the window's scheme of issues' pictures and videos may be used: as an
 * address of the web's, which pictures and videos load from, a part at a
 * time for a video, so that it plays and seeks without being read whole.
 */
export const ISSUE_MEDIA_PRIVILEGES = {
  scheme: ISSUE_MEDIA_SCHEME,
  privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true },
}

/** How many bytes are read at a time while a file is sent to the window. */
const PART_BYTES = 1024 * 1024

/**
 * Reads up to `length` bytes of a picture or a video, from `start`, with the
 * file's size: of the file kept under `file`, or of the file at `file`, a
 * path; `null` when there is none.
 */
export type IssueMediaRead = (
  file: string,
  start: number,
  length: number,
) => Promise<{ bytes: Uint8Array; size: number } | null>

/** The byte range a request asks for, of a file of `size` bytes; `null` for none; `'unsatisfiable'` for none in the file. */
function requestedRange(
  header: string | null,
  size: number,
): { start: number; end: number } | null | 'unsatisfiable' {
  if (header === null) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim())
  // Several ranges, or another unit: the whole file answers it.
  if (match === null) return null
  const [, first, last] = match
  if (first === '' && last === '') return null
  let start: number
  let end: number
  if (first === '') {
    // The last `last` bytes.
    start = Math.max(0, size - Number(last))
    end = size - 1
  } else {
    start = Number(first)
    end = last === '' ? size - 1 : Math.min(Number(last), size - 1)
  }
  if (start >= size || start > end) return 'unsatisfiable'
  return { start, end }
}

/**
 * Answers the window's request for a picture or a video of an issue, at an
 * address `issueMediaUrl` made, of a file kept or of one by its path: with
 * the whole file, or the part a `Range` header asks for, read a part at a
 * time as the window takes it.
 * `readerOf` gives what reads the files of this computer (`null`) or of
 * another, by its slot; `null` for one no longer added.
 */
export async function issueMediaResponse(
  request: Request,
  readerOf: (slot: number | null) => IssueMediaRead | null,
): Promise<Response> {
  const url = new URL(request.url)
  const file = issueMediaFileOf(url.pathname)
  const slot = issueMediaUrlSlot(url.hostname)
  const read = slot === undefined ? null : readerOf(slot)
  if (read === null || file === null) return new Response(null, { status: 404 })
  const first = await read(file, 0, 0).catch(() => null)
  if (first === null) return new Response(null, { status: 404 })
  const { size } = first
  const range = requestedRange(request.headers.get('range'), size)
  if (range === 'unsatisfiable') {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
  }
  const start = range?.start ?? 0
  const end = range?.end ?? size - 1
  let next = start
  const body = new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next > end) {
        controller.close()
        return
      }
      const part = await read(file, next, Math.min(PART_BYTES, end - next + 1))
      if (part === null || part.bytes.byteLength === 0) {
        controller.error(new Error('The file is gone or shorter than it was.'))
        return
      }
      next += part.bytes.byteLength
      controller.enqueue(part.bytes)
    },
  })
  const headers = {
    'Content-Type': issueMediaType(file),
    'Content-Length': String(Math.max(0, end - start + 1)),
    'Accept-Ranges': 'bytes',
  }
  if (range === null) return new Response(size === 0 ? null : body, { status: 200, headers })
  return new Response(body, {
    status: 206,
    headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}` },
  })
}
