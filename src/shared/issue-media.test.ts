import { describe, expect, it } from 'vitest'
import {
  givenMediaNames,
  isIssueMediaName,
  issueMediaExtension,
  issueMediaFileOf,
  issueMediaMarkdown,
  issueMediaName,
  issueMediaNameOf,
  issueMediaNames,
  issueMediaPaths,
  issueMediaPathType,
  issueMediaReference,
  issueMediaType,
  issueMediaUrl,
  issueMediaUrlSlot,
  withMediaAtEnd,
  withMediaKept,
  withMediaPaths,
  withMediaReferences,
  withMediaRenamed,
  withMediaReplaced,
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

describe('issueMediaPathType', () => {
  it('is the type of a picture or a video by its whole path, by the extension in any case', () => {
    expect(issueMediaPathType('/Users/me/Desktop/Shot 1.PNG')).toBe('image/png')
    expect(issueMediaPathType('/Users/me/Desktop/录屏2026-12-18 13.31.10.mov')).toBe(
      'video/quicktime',
    )
    expect(issueMediaPathType('C:\\Users\\jo\\Desktop\\clip.mp4')).toBe('video/mp4')
    expect(issueMediaPathType('C:/Users/jo/photo.jpeg')).toBe('image/jpeg')
    expect(issueMediaPathType('\\\\server\\share\\take.webm')).toBe('video/webm')
    expect(issueMediaPathType('/Users/me/take.m4v')).toBe('video/mp4')
  })

  it('is none for a path that is not whole, an address, or a file the window does not show', () => {
    for (const src of [
      'Desktop/shot.png',
      './shot.png',
      '~/shot.png',
      '//example.com/shot.png',
      'https://example.com/shot.png',
      `hoot-media:${PICTURE}`,
      '/Users/me/photo.heic',
      '/Users/me/notes.txt',
      '/Users/me.png/notes',
      '/Users/me/shot.png\nmore',
    ]) {
      expect(issueMediaPathType(src)).toBeNull()
    }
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

  it('is of a file by its path, encoded, which reads back whole', () => {
    const shot = '/Users/me/Desktop/截图 1 (2).png'
    const url = issueMediaUrl(null, shot)
    expect(url).toBe(`hoot-media://local/path/${encodeURIComponent(shot)}`)
    expect(issueMediaFileOf(new URL(url).pathname)).toBe(shot)
    const there = issueMediaUrl(remoteId(3, 12), 'C:\\Users\\jo\\clip.mov')
    expect(new URL(there).hostname).toBe('c3')
    expect(issueMediaFileOf(new URL(there).pathname)).toBe('C:\\Users\\jo\\clip.mov')
    expect(issueMediaFileOf(new URL(issueMediaUrl(null, PICTURE)).pathname)).toBe(PICTURE)
  })

  it('reads back nothing but a name kept or the path of a picture or a video', () => {
    expect(issueMediaFileOf(`/path/${encodeURIComponent('/Users/me/.ssh/id_ed25519')}`)).toBeNull()
    expect(issueMediaFileOf(`/path/${encodeURIComponent('shot.png')}`)).toBeNull()
    expect(issueMediaFileOf('/path/%E0%A4%A')).toBeNull()
    expect(issueMediaFileOf('/notes.txt')).toBeNull()
    expect(issueMediaFileOf(`/../${PICTURE}`)).toBeNull()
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

  it('takes the paths of the files where Hoot keeps them, as agents are given them now', () => {
    const store = '/Users/Jo Doe/Library/Application Support/Hoot/data/issue-media'
    const markdown = withMediaPaths(
      `![shot](hoot-media:${PICTURE})\n\n<video src="hoot-media:${VIDEO}" controls></video>`,
      (name) => `${store}/${name}`,
    )
    expect(markdown).toBe(
      `![shot](<${store}/${PICTURE}>)\n\n<video src="${store}/${VIDEO}" controls></video>`,
    )
    expect(givenMediaNames(markdown)).toEqual([PICTURE, VIDEO])
    expect(withMediaReferences(markdown, () => true)).toBe(
      `![shot](hoot-media:${PICTURE})\n\n<video src="hoot-media:${VIDEO}" controls></video>`,
    )
    expect(
      withMediaReferences(
        `![](C:\\Users\\jo\\AppData\\Roaming\\Hoot\\data\\issue-media\\${PICTURE})`,
        () => true,
      ),
    ).toBe(`![](hoot-media:${PICTURE})`)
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

describe('issueMediaMarkdown', () => {
  it('shows a picture as a picture and a video as a video', () => {
    expect(issueMediaMarkdown(`hoot-media:${PICTURE}`, 'shot.png')).toBe(
      `![shot.png](hoot-media:${PICTURE})`,
    )
    expect(issueMediaMarkdown(`hoot-media:${VIDEO}`, 'clip.mov')).toBe(
      `<video src="hoot-media:${VIDEO}" controls></video>`,
    )
  })

  it('writes a path as Markdown and HTML read it back whole', () => {
    expect(issueMediaMarkdown('/Users/me/shot.png', 'shot.png')).toBe(
      '![shot.png](/Users/me/shot.png)',
    )
    expect(issueMediaMarkdown('/Users/me/Desktop/截图 1.png', 'a')).toBe(
      '![a](</Users/me/Desktop/截图 1.png>)',
    )
    expect(issueMediaMarkdown('/Users/me/shot (1.png')).toBe('![](</Users/me/shot (1.png>)')
    expect(issueMediaMarkdown('C:\\Users\\jo\\.hoot\\shot.png')).toBe(
      '![](C:\\Users\\jo\\\\.hoot\\shot.png)',
    )
    expect(issueMediaMarkdown('/Users/me/a "b" & c.MOV')).toBe(
      '<video src="/Users/me/a &quot;b&quot; &amp; c.MOV" controls></video>',
    )
  })
})

describe('withMediaAtEnd', () => {
  it('puts each at the end, on a line of its own', () => {
    expect(withMediaAtEnd('Text.\n', ['![](a)', '![](b)'])).toBe('Text.\n\n![](a)\n\n![](b)')
    expect(withMediaAtEnd('', ['![](a)'])).toBe('![](a)')
    expect(withMediaAtEnd('Text.\n', [])).toBe('Text.\n')
  })
})

describe('withMediaKept', () => {
  const picture = `![shot \\[1\\].png](hoot-media:${PICTURE})`
  const video = `<video src="hoot-media:${VIDEO}" controls></video>`

  it('puts back at the end what the new text left out, as it was shown', () => {
    const before = `Text.\n\n${picture}\n\n${video}`
    expect(withMediaKept(before, 'New text.')).toBe(`New text.\n\n${picture}\n\n${video}`)
    expect(withMediaKept(before, `${video}\n\nNew text.`)).toBe(
      `${video}\n\nNew text.\n\n${picture}`,
    )
  })

  it('leaves what the new text still shows where it is', () => {
    const before = `Text.\n\n${picture}`
    expect(withMediaKept(before, `${picture}\n\nNew text.`)).toBe(`${picture}\n\nNew text.`)
  })

  it('keeps pictures of a size of their own, and titles', () => {
    const sized = `<img src="hoot-media:${PICTURE}" alt="shot" width="320">`
    expect(withMediaKept(`Text.\n\n${sized}`, 'New.')).toBe(`New.\n\n${sized}`)
    const titled = `![shot](hoot-media:${PICTURE} "A title")`
    expect(withMediaKept(titled, 'New.')).toBe(`New.\n\n${titled}`)
  })

  it('puts back nothing that was not shown, such as a link', () => {
    expect(withMediaKept(`See [the shot](hoot-media:${PICTURE}).`, 'New.')).toBe('New.')
  })

  it('puts back pictures and videos shown by their paths, however the new text writes them', () => {
    const shot = '![shot 1.png](</Users/me/Desktop/shot 1.png>)'
    const clip = '<video src="/Users/me/a &amp; b.mov" controls></video>'
    const before = `Text.\n\n${shot}\n\n${clip}`
    expect(withMediaKept(before, 'New.')).toBe(`New.\n\n${shot}\n\n${clip}`)
    expect(withMediaKept(before, `New.\n\n<img src="/Users/me/Desktop/shot 1.png">`)).toBe(
      `New.\n\n<img src="/Users/me/Desktop/shot 1.png">\n\n${clip}`,
    )
    expect(withMediaKept(before, 'New: /Users/me/a & b.mov')).toBe(
      `New: /Users/me/a & b.mov\n\n${shot}`,
    )
  })

  it('puts back only what Hoot shows, not pictures on the web', () => {
    expect(withMediaKept('![](https://example.com/a.png)', 'New.')).toBe('New.')
  })
})

describe('withMediaReplaced', () => {
  it('shows what it gives in place of the files a description shows, written as before', () => {
    const markdown = [
      '![shot](</Users/me/Desktop/shot 1.png> "A title")',
      `<img src="hoot-media:${PICTURE}" alt="x" width="320">`,
      "<video src='/Users/me/clip.mov' controls></video>",
      '![web](https://example.com/a.png) and [a link](/Users/me/notes.png)',
    ].join('\n\n')
    const given = new Map([
      ['/Users/me/Desktop/shot 1.png', `hoot-media:${PICTURE}`],
      [`hoot-media:${PICTURE}`, '/Users/me/new name.png'],
      ['/Users/me/clip.mov', `hoot-media:${VIDEO}`],
      ['https://example.com/a.png', '/x.png'],
    ])
    expect(withMediaReplaced(markdown, (src) => given.get(src) ?? null)).toBe(
      [
        `![shot](hoot-media:${PICTURE} "A title")`,
        '<img src="/Users/me/new name.png" alt="x" width="320">',
        `<video src="hoot-media:${VIDEO}" controls></video>`,
        '![web](https://example.com/a.png) and [a link](/Users/me/notes.png)',
      ].join('\n\n'),
    )
  })
})

describe('issueMediaPaths', () => {
  it('gives the files a description shows by their paths, each once, in order', () => {
    const markdown = [
      '![a](</Users/me/Desktop/shot 1.png>)',
      `![b](hoot-media:${PICTURE})`,
      '<video src="/Users/me/clip.mov" controls></video>',
      '![c](/Users/me/Desktop/shot\\ 1.png) [d](/Users/me/notes.png) ![e](</Users/me/Desktop/shot 1.png>)',
    ].join('\n\n')
    expect(issueMediaPaths(markdown)).toEqual([
      '/Users/me/Desktop/shot 1.png',
      '/Users/me/clip.mov',
    ])
  })
})
