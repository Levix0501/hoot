import { describe, expect, it } from 'vitest'
import {
  browserLink,
  HOOT_NEW_ISSUE_URL,
  HOOT_REPOSITORY_URL,
  markdownLink,
  releaseNotesUrl,
  siteOf,
} from './links'

describe('browserLink', () => {
  it('opens http and https addresses', () => {
    expect(browserLink('https://example.com/path')).toBe('https://example.com/path')
    expect(browserLink('http://example.com')).toBe('http://example.com/')
    expect(browserLink('HTTPS://Example.com/a b')).toBe('https://example.com/a%20b')
  })

  it('opens nothing for other links', () => {
    const others = [
      'mailto:someone@example.com',
      'docs/readme.md',
      '/etc/hosts',
      '#heading',
      'file:///etc/hosts',
      'javascript:alert(1)',
      'ftp://example.com',
      '',
    ]
    expect(others.map(browserLink)).toEqual(others.map(() => null))
  })
})

describe('markdownLink', () => {
  it('writes a link, whatever its text and its address have in them', () => {
    expect(markdownLink('The docs', 'https://a.dev/b')).toBe('[The docs](https://a.dev/b)')
    expect(markdownLink('a[0]\n is', 'https://a.dev/b_(c)')).toBe(
      String.raw`[a\[0\] is](<https://a.dev/b_(c)>)`,
    )
  })
})

describe('siteOf', () => {
  it('names a site by what it is registered under', () => {
    const sites = {
      'https://github.com/Levix0501/hoot': 'github.com',
      'https://docs.github.com/pages': 'github.com',
      'https://www.example-shop.com.': 'example-shop.com',
      'https://news.bbc.co.uk/1': 'bbc.co.uk',
      'https://a.b.gov.cn': 'b.gov.cn',
      'https://octocat.github.io/notes': 'octocat.github.io',
      'https://zh.wikipedia.org/wiki/A': 'wikipedia.org',
      'https://t.co/abc': 't.co',
      'http://例子.中国': 'xn--fsqu00a.xn--fiqs8s',
    }
    expect(Object.keys(sites).map(siteOf)).toEqual(Object.values(sites))
  })

  it('tells a part of a site with an icon of its own from the rest', () => {
    expect(siteOf('https://developer.mozilla.org/en-US/')).toBe('developer.mozilla.org')
    expect(siteOf('https://support.mozilla.org/en-US/')).toBe('mozilla.org')
  })

  it('leaves out what anyone could write into the name of a host', () => {
    expect(siteOf('https://c2VjcmV0.part-two.evil.com/x?y=z')).toBe('evil.com')
  })

  it('has none for what is on this computer or its network', () => {
    const local = [
      'http://localhost:5173/',
      'http://shop.localhost',
      'http://127.0.0.1:3000',
      'http://192.168.1.20',
      'http://[::1]:8080/',
      'http://nas.local',
      'https://wiki.corp',
      'http://printer',
    ]
    expect(local.map(siteOf)).toEqual(local.map(() => null))
  })
})

describe("Hoot's links", () => {
  it('are addresses the default browser opens', () => {
    for (const link of [
      HOOT_REPOSITORY_URL,
      HOOT_NEW_ISSUE_URL,
      releaseNotesUrl('0.1.0-alpha.2'),
    ]) {
      expect(browserLink(link)).toBe(link)
    }
  })

  it("point at Hoot's repository, its new issue page, and the release of a version", () => {
    expect(HOOT_REPOSITORY_URL).toBe('https://github.com/Levix0501/hoot')
    expect(HOOT_NEW_ISSUE_URL).toBe('https://github.com/Levix0501/hoot/issues/new')
    expect(releaseNotesUrl('0.1.0-alpha.2')).toBe(
      'https://github.com/Levix0501/hoot/releases/tag/v0.1.0-alpha.2',
    )
  })
})
