import { describe, expect, it } from 'vitest'
import {
  givenMediaNames,
  isIssueMediaName,
  issueMediaExtension,
  issueMediaName,
  issueMediaNameOf,
  issueMediaNames,
  issueMediaReference,
  issueMediaType,
  issueMediaUrl,
  issueMediaUrlSlot,
  withMediaPaths,
  withMediaReferences,
  withMediaRenamed,
} from './issue-media'
import { remoteId } from './remote'

const PICTURE = '0123456789abcdef01234567.png'
const VIDEO = 'fedcba9876543210fedcba98.mov'

describe('issueMediaExtension', () => {
  it('keeps pictures and videos the window shows, by their type', () => {
    expect(issueMediaExtension('image/png')).toBe('png')
    expect(issueMediaExtension('IMAGE/JPEG')).toBe('jpg')
    expect(issueMediaExtension('image/svg+xml')).toBe('svg')
    expect(issueMediaExtension('video/quicktime')).toBe('mov')
    expect(issueMediaExtension('video/webm')).toBe('webm')
  })

  it('keeps nothing else', () => {
    expect(issueMediaExtension('image/heic')).toBeNull()
    expect(issueMediaExtension('video/x-msvideo')).toBeNull()
    expect(issueMediaExtension('text/plain')).toBeNull()
    expect(issueMediaExtension('')).toBeNull()
  })
})

describe('names', () => {
  it('are random digits and the extension of the type, which says how a file shows', () => {
    const name = issueMediaName('0123456789abcdef0123456789abcdef', 'mov')
    expect(name).toBe('0123456789abcdef01234567.mov')
    expect(isIssueMediaName(name)).toBe(true)
    expect(issueMediaType(name)).toBe('video/quicktime')
    expect(issueMediaType(PICTURE)).toBe('image/png')
  })

  it('are nothing that could leave the folder', () => {
    expect(isIssueMediaName(`../${PICTURE}`)).toBe(false)
    expect(isIssueMediaName('0123456789ABCDEF01234567.png')).toBe(false)
    expect(isIssueMediaName('0123456789abcdef0123456.png')).toBe(false)
    expect(isIssueMediaName('0123456789abcdef01234567.exe')).toBe(false)
    expect(isIssueMediaName(`${PICTURE}/x`)).toBe(false)
  })

  it('are what references refer to', () => {
    expect(issueMediaReference(PICTURE)).toBe(`hoot-media:${PICTURE}`)
    expect(issueMediaNameOf(`hoot-media:${PICTURE}`)).toBe(PICTURE)
    expect(issueMediaNameOf(PICTURE)).toBeNull()
    expect(issueMediaNameOf('hoot-media:../x.png')).toBeNull()
    expect(issueMediaNameOf('https://example.com/a.png')).toBeNull()
  })
})

describe('issueMediaNames', () => {
  it('gives the files a description refers to, each once, in order', () => {
    const markdown = [
      `![shot](hoot-media:${PICTURE})`,
      '',
      `<video src="hoot-media:${VIDEO}" controls></video>`,
      '',
      `Again: ![](hoot-media:${PICTURE}), and see hoot-media:${VIDEO}.`,
    ].join('\n')
    expect(issueMediaNames(markdown)).toEqual([PICTURE, VIDEO])
  })

  it('leaves out longer names and other addresses', () => {
    expect(issueMediaNames(`hoot-media:${PICTURE}.bak hoot-media:${PICTURE}x`)).toEqual([])
    expect(issueMediaNames(`![a](${PICTURE}) ![b](https://example.com/${PICTURE})`)).toEqual([])
  })
})

describe('issueMediaUrl', () => {
  it("is this computer's for this computer's places, and the slot's for another's", () => {
    expect(issueMediaUrl(null, PICTURE)).toBe(`hoot-media://local/${PICTURE}`)
    expect(issueMediaUrl(12, PICTURE)).toBe(`hoot-media://local/${PICTURE}`)
    expect(issueMediaUrl(remoteId(3, 12), PICTURE)).toBe(`hoot-media://c3/${PICTURE}`)
  })

  it('tells the computer from the host', () => {
    expect(issueMediaUrlSlot(new URL(issueMediaUrl(null, PICTURE)).hostname)).toBeNull()
    expect(issueMediaUrlSlot(new URL(issueMediaUrl(remoteId(3, 1), PICTURE)).hostname)).toBe(3)
    expect(issueMediaUrlSlot('3')).toBeUndefined()
    expect(issueMediaUrlSlot('c')).toBeUndefined()
    expect(issueMediaUrlSlot('cx')).toBeUndefined()
    expect(issueMediaUrlSlot('example.com')).toBeUndefined()
  })
})

/** The paths of copies in `.hoot/tmp/media` of `folder`, by name. */
const at = (folder: string) => (name: string) => `${folder}/.hoot/tmp/media/${name}`
/** The paths of copies in a folder of Windows, by name. */
const windows = (name: string) => `C:\\Users\\jo\\app\\.hoot\\tmp\\media\\${name}`
/** Says Hoot keeps every file. */
const kept = () => true

describe('withMediaPaths', () => {
  it('puts the paths of the copies in place of the references', () => {
    const markdown = `![shot](hoot-media:${PICTURE})\n\n<video src="hoot-media:${VIDEO}" controls></video>`
    expect(withMediaPaths(markdown, at('/work/app'))).toBe(
      `![shot](/work/app/.hoot/tmp/media/${PICTURE})\n\n` +
        `<video src="/work/app/.hoot/tmp/media/${VIDEO}" controls></video>`,
    )
  })

  it('writes each path as where it stands needs it', () => {
    const folder = `/Users/Jo Doe/My (app) & "co"`
    expect(withMediaPaths(`![shot](hoot-media:${PICTURE})`, at(folder))).toBe(
      `![shot](<${folder}/.hoot/tmp/media/${PICTURE}>)`,
    )
    expect(withMediaPaths(`<video src="hoot-media:${VIDEO}"></video>`, at(folder))).toBe(
      `<video src="/Users/Jo Doe/My (app) &amp; &quot;co&quot;/.hoot/tmp/media/${VIDEO}"></video>`,
    )
    expect(withMediaPaths(`<video src='hoot-media:${VIDEO}'></video>`, at("/it's"))).toBe(
      `<video src='/it&#39;s/.hoot/tmp/media/${VIDEO}'></video>`,
    )
    expect(withMediaPaths(`![](hoot-media:${PICTURE})`, at("/it's"))).toBe(
      `![](</it's/.hoot/tmp/media/${PICTURE}>)`,
    )
    expect(withMediaPaths(`See hoot-media:${PICTURE}.`, at('/work/app'))).toBe(
      `See /work/app/.hoot/tmp/media/${PICTURE}.`,
    )
  })

  it('keeps the paths of Windows as they are', () => {
    expect(withMediaPaths(`![](hoot-media:${PICTURE})`, windows)).toBe(
      `![](C:\\Users\\jo\\app\\.hoot\\tmp\\media\\${PICTURE})`,
    )
  })

  it('leaves a reference it is given no path for', () => {
    const markdown = `![a](hoot-media:${PICTURE}) ![b](hoot-media:${VIDEO})`
    expect(withMediaPaths(markdown, (name) => (name === VIDEO ? `/v/${name}` : null))).toBe(
      `![a](hoot-media:${PICTURE}) ![b](/v/${VIDEO})`,
    )
  })
})

describe('withMediaReferences', () => {
  it('brings back what withMediaPaths gave', () => {
    const markdown = [
      `# Bug`,
      '',
      `![shot](hoot-media:${PICTURE})`,
      '',
      `<video src="hoot-media:${VIDEO}" controls></video>`,
      '',
      `<video src='hoot-media:${VIDEO}'></video>`,
      '',
      `As hoot-media:${PICTURE} shows.`,
    ].join('\n')
    for (const folder of ['/work/app', '/Users/Jo Doe/My (app) & "co"', "/it's"]) {
      const given = withMediaPaths(markdown, (name) => `${folder}/.hoot/tmp/media/${name}`)
      expect(given).not.toContain('hoot-media:')
      const back = withMediaReferences(given, kept).split('\n')
      // But for a bare path with spaces or quotes, in the last line, which stays as it is.
      const whole = !/[\s'"]/.test(folder)
      expect(back.slice(0, -1)).toEqual(markdown.split('\n').slice(0, -1))
      expect(back.at(-1)).toBe(whole ? markdown.split('\n').at(-1) : given.split('\n').at(-1))
    }
  })

  it('takes paths of Windows, relative ones and those in code', () => {
    expect(
      withMediaReferences(
        [
          `![](C:\\Users\\jo\\app\\.hoot\\tmp\\media\\${PICTURE})`,
          `See .hoot/tmp/media/${PICTURE}, ./.hoot/tmp/media/${VIDEO} and ~/app/.hoot/tmp/media/${VIDEO}.`,
          `\`/work/app/.hoot/tmp/media/${PICTURE}\``,
          `"C:/Users/Jo Doe/app/.hoot/tmp/media/${VIDEO}"`,
        ].join('\n'),
        kept,
      ),
    ).toBe(
      [
        `![](hoot-media:${PICTURE})`,
        `See hoot-media:${PICTURE}, hoot-media:${VIDEO} and hoot-media:${VIDEO}.`,
        `\`hoot-media:${PICTURE}\``,
        `"hoot-media:${VIDEO}"`,
      ].join('\n'),
    )
  })

  it('takes no part of a bare path with spaces', () => {
    const markdown = `See /Users/Jo Doe/app/.hoot/tmp/media/${PICTURE} and C:\\Users\\Jo Doe\\.hoot\\tmp\\media\\${VIDEO}`
    expect(withMediaReferences(markdown, kept)).toBe(markdown)
    expect(givenMediaNames(markdown)).toEqual([])
  })

  it('takes only what Hoot keeps, and only its copies', () => {
    const markdown = `![a](/w/.hoot/tmp/media/${PICTURE}) ![b](/w/.hoot/tmp/media/${VIDEO}) ![c](/w/media/${PICTURE}) ![d](/w/.hoot/tmp/media/${PICTURE}.bak)`
    expect(givenMediaNames(markdown)).toEqual([PICTURE, VIDEO])
    expect(withMediaReferences(markdown, (name) => name === VIDEO)).toBe(
      `![a](/w/.hoot/tmp/media/${PICTURE}) ![b](hoot-media:${VIDEO}) ![c](/w/media/${PICTURE}) ![d](/w/.hoot/tmp/media/${PICTURE}.bak)`,
    )
  })
})

describe('withMediaRenamed', () => {
  it('refers to files by their new names, and to the others as before', () => {
    const renamed = new Map([[PICTURE, '76543210fedcba9876543210.png']])
    expect(
      withMediaRenamed(
        `![](hoot-media:${PICTURE}) <video src="hoot-media:${VIDEO}"></video> hoot-media:${PICTURE}`,
        renamed,
      ),
    ).toBe(
      '![](hoot-media:76543210fedcba9876543210.png) ' +
        `<video src="hoot-media:${VIDEO}"></video> hoot-media:76543210fedcba9876543210.png`,
    )
  })
})
