import { describe, expect, it } from 'vitest'
import { mayUseCookie } from './extension-cookies'

describe('mayUseCookie', () => {
  it('has the cookies of the sites an extension may reach', () => {
    const extension = { hosts: ['*://*.example.com/*'] }
    expect(mayUseCookie(extension, { domain: '.example.com', path: '/' })).toBe(true)
    expect(mayUseCookie(extension, { domain: 'www.example.com', path: '/a' })).toBe(true)
    expect(mayUseCookie(extension, { domain: 'other.com', path: '/' })).toBe(false)
    expect(mayUseCookie({ hosts: [] }, { domain: 'example.com', path: '/' })).toBe(false)
  })

  it('has none of a site and those under it for the site alone, nor a secure one without https', () => {
    expect(mayUseCookie({ hosts: ['https://a.com/*'] }, { domain: '.com', path: '/' })).toBe(false)
    const plain = { hosts: ['http://example.com/*'] }
    expect(mayUseCookie(plain, { domain: 'example.com', path: '/', secure: false })).toBe(true)
    expect(mayUseCookie(plain, { domain: 'example.com', path: '/', secure: true })).toBe(false)
  })
})
