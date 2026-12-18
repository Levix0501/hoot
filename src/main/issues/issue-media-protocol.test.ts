import { describe, expect, it } from 'vitest'
import { issueMediaUrl } from '../../shared/issue-media'
import { remoteId } from '../../shared/remote'
import { issueMediaResponse, type IssueMediaRead } from './issue-media-protocol'

const VIDEO = '0123456789abcdef01234567.mp4'

/** What reads one file of these bytes, kept under `VIDEO`, with the reads it was asked for. */
function readerOf(bytes: Uint8Array) {
  const reads: Array<[number, number]> = []
  const read: IssueMediaRead = async (name, start, length) => {
    if (name !== VIDEO) return null
    reads.push([start, length])
    return { bytes: bytes.slice(start, start + length), size: bytes.byteLength }
  }
  return { read, reads }
}

function request(url: string, range?: string): Request {
  return new Request(url, range === undefined ? {} : { headers: { range } })
}

const BYTES = new Uint8Array(Array.from({ length: 10 }, (_, index) => index))

describe('issueMediaResponse', () => {
  it('answers with the whole file, which says it can be read in parts', async () => {
    const { read } = readerOf(BYTES)
    const response = await issueMediaResponse(request(issueMediaUrl(null, VIDEO)), () => read)
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('video/mp4')
    expect(response.headers.get('content-length')).toBe('10')
    expect(response.headers.get('accept-ranges')).toBe('bytes')
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES)
  })

  it('answers with the part a range asks for', async () => {
    const { read } = readerOf(BYTES)
    const url = issueMediaUrl(null, VIDEO)
    for (const [range, start, end] of [
      ['bytes=2-5', 2, 5],
      ['bytes=4-', 4, 9],
      ['bytes=-3', 7, 9],
      ['bytes=8-100', 8, 9],
    ] as const) {
      const response = await issueMediaResponse(request(url, range), () => read)
      expect(response.status).toBe(206)
      expect(response.headers.get('content-range')).toBe(`bytes ${start}-${end}/10`)
      expect(response.headers.get('content-length')).toBe(String(end - start + 1))
      expect(new Uint8Array(await response.arrayBuffer())).toEqual(BYTES.slice(start, end + 1))
    }
  })

  it('refuses a range past the end', async () => {
    const { read } = readerOf(BYTES)
    const response = await issueMediaResponse(
      request(issueMediaUrl(null, VIDEO), 'bytes=10-'),
      () => read,
    )
    expect(response.status).toBe(416)
    expect(response.headers.get('content-range')).toBe('bytes */10')
  })

  it('reads a large file a part at a time', async () => {
    const large = new Uint8Array(2.5 * 1024 * 1024).map((_, index) => index % 251)
    const { read, reads } = readerOf(large)
    const response = await issueMediaResponse(request(issueMediaUrl(null, VIDEO)), () => read)
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(large)
    expect(reads.slice(1).map(([, length]) => length)).toEqual([1048576, 1048576, 524288])
  })

  it("reads another computer's files from that computer", async () => {
    const { read } = readerOf(BYTES)
    const asked: Array<number | null> = []
    const response = await issueMediaResponse(
      request(issueMediaUrl(remoteId(4, 9), VIDEO)),
      (slot) => {
        asked.push(slot)
        return read
      },
    )
    expect(response.status).toBe(200)
    expect(asked).toEqual([4])
  })

  it('reads a picture or a video by its path, on this computer or another', async () => {
    const clip = '/Users/me/Desktop/Screen recording 1.MOV'
    const asked: Array<[number | null, string]> = []
    const readerFor =
      (slot: number | null): IssueMediaRead =>
      async (file, start, length) => {
        asked.push([slot, file])
        return { bytes: BYTES.slice(start, start + length), size: BYTES.byteLength }
      }
    const here = await issueMediaResponse(request(issueMediaUrl(null, clip)), readerFor)
    expect(here.status).toBe(200)
    expect(here.headers.get('content-type')).toBe('video/quicktime')
    expect(new Uint8Array(await here.arrayBuffer())).toEqual(BYTES)
    const there = await issueMediaResponse(
      request(issueMediaUrl(remoteId(4, 9), 'C:\\Users\\jo\\Desktop\\shot.png'), 'bytes=0-1'),
      readerFor,
    )
    expect(there.status).toBe(206)
    expect(there.headers.get('content-type')).toBe('image/png')
    expect(asked.map(([slot, file]) => `${slot}:${file}`)).toEqual([
      `null:${clip}`,
      `null:${clip}`,
      '4:C:\\Users\\jo\\Desktop\\shot.png',
      '4:C:\\Users\\jo\\Desktop\\shot.png',
    ])
  })

  it('finds nothing for other names, other hosts, files no longer kept and computers no longer added', async () => {
    const { read } = readerOf(BYTES)
    const missing = async (url: string, readerFor = () => read as IssueMediaRead | null) =>
      (await issueMediaResponse(request(url), readerFor)).status
    expect(await missing('hoot-media://local/..%2Fsecret.mp4')).toBe(404)
    expect(await missing('hoot-media://local/notes.txt')).toBe(404)
    // Only pictures and videos are read by their paths, and only by whole paths.
    expect(await missing(issueMediaUrl(null, '/Users/me/.ssh/id_ed25519'))).toBe(404)
    expect(await missing(issueMediaUrl(null, 'Desktop/shot.png'))).toBe(404)
    expect(await missing('hoot-media://local/path/%E0%A4%A')).toBe(404)
    expect(await missing(`hoot-media://elsewhere/${VIDEO}`)).toBe(404)
    expect(await missing(issueMediaUrl(null, '76543210fedcba9876543210.mp4'))).toBe(404)
    expect(await missing(issueMediaUrl(remoteId(4, 9), VIDEO), () => null)).toBe(404)
  })
})
