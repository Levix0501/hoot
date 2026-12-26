import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ webFrameMain: {} }))

const { onlyFragmentChanged } = await import('./extension-navigation')

describe('onlyFragmentChanged', () => {
  it('tells going to a place in the page from going to another', () => {
    expect(onlyFragmentChanged('https://a.com/b', 'https://a.com/b#c')).toBe(true)
    expect(onlyFragmentChanged('https://a.com/b#c', 'https://a.com/b#d')).toBe(true)
    expect(onlyFragmentChanged('https://a.com/b#c', 'https://a.com/b')).toBe(true)
    expect(onlyFragmentChanged('https://a.com/b', 'https://a.com/b')).toBe(false)
    expect(onlyFragmentChanged('https://a.com/b', 'https://a.com/c#d')).toBe(false)
    expect(onlyFragmentChanged('https://a.com/b', 'https://a.com/b?c')).toBe(false)
  })
})
