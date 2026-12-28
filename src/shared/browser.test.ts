import { describe, expect, it } from 'vitest'
import {
  agentsMayBrowse,
  browserKeyOf,
  isBrowserAddress,
  isDevToolsKey,
  isFileAddress,
  isHtmlFileLink,
  isLoopbackLink,
  isMissingFile,
  notesParts,
  BROWSER_COMMANDS_HINT,
  BROWSER_SKILL,
  pageTitle,
  pasteSafe,
  shownAddress,
  typedAddress,
  withFileAddresses,
} from './browser'
import type { PageNote } from './browser-page'

describe('isBrowserAddress', () => {
  it('takes http and https addresses only', () => {
    expect(isBrowserAddress('http://localhost:5173/')).toBe(true)
    expect(isBrowserAddress('https://example.com/a')).toBe(true)
    for (const other of ['file:///etc/hosts', 'javascript:alert(1)', 'about:blank', 'x', '']) {
      expect(isBrowserAddress(other)).toBe(false)
    }
  })
})

/** Where the page of a file runs, whose folder's site has this name. */
const SITE = `hoot-file://${'0123456789abcdef'.repeat(2)}`

describe('the addresses of files', () => {
  it('are told from others', () => {
    for (const file of ['file:///Users/me/a.html', `${SITE}/Users/me/a.html`]) {
      expect(isFileAddress(file)).toBe(true)
    }
    for (const other of ['http://localhost/file:///a.html', 'hoot-media://local/a.png', '', 'a']) {
      expect(isFileAddress(other)).toBe(false)
    }
  })

  it('are shown and told by where the file is, wherever its page runs', () => {
    expect(withFileAddresses(`${SITE}/Users/me/My%20Page.html?a=1#b`)).toBe(
      'file:///Users/me/My%20Page.html?a=1#b',
    )
    expect(withFileAddresses(`${SITE}/C:/Users/me/a.html`)).toBe('file:///C:/Users/me/a.html')
    expect(withFileAddresses(`Uncaught at ${SITE}/a/x.js:3 and ${SITE}/a/y.js:9`)).toBe(
      'Uncaught at file:///a/x.js:3 and file:///a/y.js:9',
    )
    for (const other of ['http://localhost:5173/', 'file:///a.html', 'hoot-file://a/b', '']) {
      expect(withFileAddresses(other)).toBe(other)
    }
  })

  it('say that there is no such file, unlike a server', () => {
    expect(isMissingFile(`${SITE}/a.html`, 404)).toBe(true)
    expect(isMissingFile(`${SITE}/a.html`, 200)).toBe(false)
    expect(isMissingFile('http://localhost/a.html', 404)).toBe(false)
  })

  it('are links to HTML files by their names', () => {
    for (const link of ['file:///a/b.html', 'file:///a/b.HTM', 'file:///C:/a/b.xhtml?c#d']) {
      expect(isHtmlFileLink(link)).toBe(true)
    }
    for (const link of [
      'file:///etc/hosts',
      'file:///a/b.html/c',
      'file:///a/notes.txt?b.html',
      'http://localhost/a.html',
      '/a/b.html',
      `${SITE}/a/b.html`,
      '',
    ]) {
      expect(isHtmlFileLink(link)).toBe(false)
    }
  })
})

describe('shownAddress', () => {
  it('leaves out the scheme, and the slash at the end', () => {
    expect(shownAddress('http://localhost:5173/')).toBe('localhost:5173')
    expect(shownAddress('https://example.com/docs/')).toBe('example.com/docs')
    expect(shownAddress('https://example.com/a?b=/c')).toBe('example.com/a?b=/c')
    expect(shownAddress('')).toBe('')
  })

  it('names a file', () => {
    expect(shownAddress('file:///Users/me/My%20Page.html?a=1#b')).toBe('My Page.html')
    expect(shownAddress('file:///Users/me/%E6%8A%A5%E5%91%8A.html')).toBe('报告.html')
    expect(shownAddress('file:///Users/me/100%.html')).toBe('100%.html')
  })
})

describe('pageTitle', () => {
  it('is none for the address Chromium gives a page without one', () => {
    for (const url of ['http://localhost:5173/', 'https://example.com/a', `${SITE}/a/b.html`]) {
      expect(pageTitle(url, url)).toBe('')
      expect(pageTitle(url.replace(/^.*?:\/\//, ''), url)).toBe('')
      expect(pageTitle('Gamma', url)).toBe('Gamma')
    }
    expect(pageTitle('localhost:5173', 'http://localhost:5173/')).toBe('')
  })
})

describe('isLoopbackLink', () => {
  it("takes the addresses of this computer's servers", () => {
    for (const link of [
      'http://localhost:5173/',
      'https://127.0.0.1:8443/a',
      'http://[::1]:3000',
      'http://0.0.0.0:8080',
      'http://app.localhost',
    ]) {
      expect(isLoopbackLink(link)).toBe(true)
    }
    for (const link of ['https://example.com', 'http://192.168.1.2:3000', 'file:///tmp', 'x']) {
      expect(isLoopbackLink(link)).toBe(false)
    }
  })
})

describe('typedAddress', () => {
  it('keeps http and https addresses', () => {
    expect(typedAddress('https://example.com/a b')).toBe('https://example.com/a%20b')
    expect(typedAddress(' HTTP://Localhost:3000/x ')).toBe('http://localhost:3000/x')
  })

  it('goes to this computer by http and elsewhere by https', () => {
    expect(typedAddress('localhost:5173')).toBe('http://localhost:5173/')
    expect(typedAddress('localhost')).toBe('http://localhost/')
    expect(typedAddress('127.0.0.1:8080/admin?tab=1')).toBe('http://127.0.0.1:8080/admin?tab=1')
    expect(typedAddress('app.localhost:3000')).toBe('http://app.localhost:3000/')
    expect(typedAddress('[::1]:4000')).toBe('http://[::1]:4000/')
    expect(typedAddress('192.168.1.20:3000')).toBe('http://192.168.1.20:3000/')
    expect(typedAddress('example.com')).toBe('https://example.com/')
    expect(typedAddress('docs.example.com/guide#top')).toBe('https://docs.example.com/guide#top')
    expect(typedAddress('bücher.example')).toBe('https://xn--bcher-kva.example/')
  })

  it('takes nothing else', () => {
    for (const other of ['', '   ', 'two words', 'readme', 'file:///etc/hosts', 'javascript:x']) {
      expect(typedAddress(other)).toBeNull()
    }
    for (const file of ['.env', './index.html', '../docs/a.md', '"a.ts"', '*.ts', '1.2.3']) {
      expect(typedAddress(file)).toBeNull()
    }
  })
})

describe('pasteSafe', () => {
  it('keeps escape and control characters out of a paste', () => {
    expect(pasteSafe('a\u001b[201~b')).toBe('a\u241b[201~b')
    expect(pasteSafe('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
    expect(pasteSafe('a\u0003b\u0007c\td\u009be')).toBe('abc\tde')
  })
})

describe('notesParts', () => {
  const save: PageNote = {
    id: 1,
    text: ' Make it a secondary button \n\n and smaller ',
    element: {
      label: 'button.save',
      text: 'Save changes',
      selector: 'main.settings > div.actions > button.save',
      size: '123×36',
      styles: 'color #ffffff · background #1447e6',
    },
  }
  const logo: PageNote = {
    id: 2,
    text: '',
    element: { label: 'svg', text: '', selector: 'header > svg', size: '24×24', styles: '' },
  }

  it('pastes the address on a line of its own, then the notes', () => {
    expect(notesParts('http://localhost:5173/settings', [save, logo])).toEqual([
      '\nhttp://localhost:5173/settings',
      [
        '',
        '',
        '1. button.save “Save changes”',
        '   main.settings > div.actions > button.save · 123×36',
        '   color #ffffff · background #1447e6',
        '   Make it a secondary button',
        '   and smaller',
        '',
        '2. svg',
        '   header > svg · 24×24',
      ].join('\n'),
    ])
  })

  it('ends with how to look at the page for an agent not told of it', () => {
    expect(notesParts('http://localhost/', [logo], true)).toEqual([
      '\nhttp://localhost/',
      `\n\n1. svg\n   header > svg · 24×24${BROWSER_COMMANDS_HINT}`,
    ])
  })

  it('makes what the page gave safe to paste', () => {
    const note = { ...save, text: 'a\u001b[201~b', element: { ...save.element, text: 'x\u0003' } }
    const pasted = notesParts('http://localhost/', [note]).join('')
    // oxlint-disable-next-line no-control-regex
    expect(pasted).not.toMatch(/[\u0000-\u0008\u001b]/)
  })
})

const press = (
  key: string,
  code: string,
  keys: Partial<Record<'meta' | 'control' | 'alt' | 'shift', boolean>> = {},
) => ({
  key,
  code,
  meta: false,
  control: false,
  alt: false,
  shift: false,
  ...keys,
})

describe('browserKeyOf', () => {
  it("takes the window's session shortcuts", () => {
    expect(browserKeyOf(press('1', 'Digit1', { meta: true }), 'meta')).toEqual({
      kind: 'shortcut',
      shortcut: { kind: 'select', index: 0 },
    })
    expect(browserKeyOf(press('w', 'KeyW', { meta: true }), 'meta')).toEqual({
      kind: 'shortcut',
      shortcut: { kind: 'close' },
    })
  })

  it('reloads the page and goes to the address bar', () => {
    expect(browserKeyOf(press('r', 'KeyR', { meta: true }), 'meta')).toEqual({ kind: 'reload' })
    expect(browserKeyOf(press('L', 'KeyL', { meta: true }), 'meta')).toEqual({ kind: 'address' })
    expect(browserKeyOf(press('r', 'KeyR', { control: true }), 'ctrl')).toEqual({ kind: 'reload' })
  })

  it('leaves the page every other key', () => {
    for (const input of [
      press('r', 'KeyR'),
      press('r', 'KeyR', { control: true }),
      press('r', 'KeyR', { meta: true, shift: true }),
      press('c', 'KeyC', { meta: true }),
      press('b', 'KeyB', { meta: true }),
      press('Escape', 'Escape'),
    ]) {
      expect(browserKeyOf(input, 'meta')).toBeNull()
    }
  })
})

describe('agentsMayBrowse', () => {
  const text = { description: 'Looks at pages.', instructions: 'Run it.' }
  const skill = (name: string, installed: boolean) => ({ name, installed, text, builtIn: text })

  it('is whether the skill of the browser commands is installed', () => {
    expect(agentsMayBrowse({ skills: [skill(BROWSER_SKILL, true)] })).toBe(true)
    expect(agentsMayBrowse({ skills: [skill('other', true), skill(BROWSER_SKILL, false)] })).toBe(
      false,
    )
  })

  it('is so where Hoot has no such skill to uninstall', () => {
    expect(agentsMayBrowse({ skills: [skill('other', false)] })).toBe(true)
  })
})

describe('isDevToolsKey', () => {
  it("is Chrome's key for them on each system", () => {
    const mac = press('ˆ', 'KeyI', { meta: true, alt: true })
    const windows = press('I', 'KeyI', { control: true, shift: true })
    expect(isDevToolsKey(mac, 'meta')).toBe(true)
    expect(isDevToolsKey(windows, 'ctrl')).toBe(true)
    expect(isDevToolsKey(windows, 'meta')).toBe(false)
    expect(isDevToolsKey(mac, 'ctrl')).toBe(false)
    expect(isDevToolsKey(press('i', 'KeyI', { meta: true }), 'meta')).toBe(false)
    expect(isDevToolsKey(press('ç', 'KeyC', { meta: true, alt: true }), 'meta')).toBe(false)
  })
})
