import { describe, expect, it } from 'vitest'
import { coversPattern, matchesGlob, matchesUrl } from './match-pattern'

describe('matchesUrl', () => {
  it('takes a site with those under it by *., and without it the site alone', () => {
    const under = ['*://*.example.com/*']
    expect(matchesUrl(under, 'https://example.com/')).toBe(true)
    expect(matchesUrl(under, 'http://a.b.example.com/page?q=1')).toBe(true)
    expect(matchesUrl(under, 'https://notexample.com/')).toBe(false)
    expect(matchesUrl(['https://example.com/*'], 'https://www.example.com/')).toBe(false)
  })

  it("takes the scheme it names, and the web's by *", () => {
    expect(matchesUrl(['https://example.com/*'], 'http://example.com/')).toBe(false)
    expect(matchesUrl(['*://example.com/*'], 'wss://example.com/')).toBe(true)
    expect(matchesUrl(['*://*/*'], 'file:///etc/hosts')).toBe(false)
    expect(matchesUrl(['file:///*'], 'file:///etc/hosts')).toBe(true)
  })

  it('takes every site by <all_urls>, but no page of an extension', () => {
    expect(matchesUrl(['<all_urls>'], 'https://example.com/')).toBe(true)
    expect(matchesUrl(['<all_urls>'], 'chrome-extension://abc/page.html')).toBe(false)
    expect(matchesUrl(['<all_urls>'], 'about:blank')).toBe(false)
  })

  it('takes the path, with what is asked after it, as it says', () => {
    expect(matchesUrl(['https://example.com/docs/*'], 'https://example.com/docs/a')).toBe(true)
    expect(matchesUrl(['https://example.com/docs/*'], 'https://example.com/other')).toBe(false)
    expect(matchesUrl(['https://example.com/a?b=*'], 'https://example.com/a?b=1#c')).toBe(true)
  })

  it('takes any port, unless it names one', () => {
    expect(matchesUrl(['http://localhost/*'], 'http://localhost:5173/')).toBe(true)
    expect(matchesUrl(['http://localhost:5173/*'], 'http://localhost:5173/')).toBe(true)
    expect(matchesUrl(['http://localhost:5173/*'], 'http://localhost:3000/')).toBe(false)
  })

  it('takes nothing by what is no pattern, nor what is no address', () => {
    for (const pattern of ['example.com', 'https://example.com', 'https://*example.com/*', '']) {
      expect(matchesUrl([pattern], 'https://example.com/')).toBe(false)
    }
    expect(matchesUrl(['<all_urls>'], 'example.com')).toBe(false)
  })
})

describe('matchesGlob', () => {
  it('takes any text for each *', () => {
    expect(matchesGlob('Pull*#*', 'Pull request #12')).toBe(true)
    expect(matchesGlob('*', '')).toBe(true)
    expect(matchesGlob('a*b*c', 'a-b-b-c')).toBe(true)
    expect(matchesGlob('a*b*c', 'a-c')).toBe(false)
    expect(matchesGlob('same', 'same')).toBe(true)
    expect(matchesGlob('same', 'not the same')).toBe(false)
  })

  it('takes no text twice', () => {
    expect(matchesGlob('ab*ba', 'aba')).toBe(false)
    expect(matchesGlob('a*b*b', 'ab')).toBe(false)
  })
})

describe('coversPattern', () => {
  it('has the patterns that take nothing more', () => {
    expect(coversPattern('<all_urls>', 'https://*.example.com/*')).toBe(true)
    expect(coversPattern('*://*.example.com/*', 'https://a.example.com/docs/*')).toBe(true)
    expect(coversPattern('*://*.example.com/*', '*://*.a.example.com/*')).toBe(true)
  })

  it('has none that take more', () => {
    expect(coversPattern('https://example.com/*', '*://example.com/*')).toBe(false)
    expect(coversPattern('https://example.com/*', 'https://*.example.com/*')).toBe(false)
    expect(coversPattern('https://example.com/docs/*', 'https://example.com/*')).toBe(false)
    expect(coversPattern('*://*/*', '<all_urls>')).toBe(false)
    expect(coversPattern('*://*/*', 'example.com')).toBe(false)
  })
})
