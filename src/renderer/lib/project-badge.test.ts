import { describe, expect, it } from 'vitest'
import { projectHue, projectInitials } from './project-badge'

describe('projectInitials', () => {
  it('takes the first character of each of the first two parts of a name, in upper case', () => {
    expect(projectInitials('payments-api')).toBe('PA')
    expect(projectInitials('design_system')).toBe('DS')
    expect(projectInitials('My App')).toBe('MA')
  })

  it('counts the parts that start with a letter before numbers, as a version', () => {
    expect(projectInitials('hoot-0.1.0-alpha.0')).toBe('HA')
    expect(projectInitials('hoot-0.1.0')).toBe('Ho')
    expect(projectInitials('2048-game')).toBe('Ga')
    expect(projectInitials('web3-app')).toBe('WA')
    expect(projectInitials('2048')).toBe('20')
    expect(projectInitials('1-2')).toBe('12')
  })

  it('takes the first two characters of a name in one part, the first in upper case', () => {
    expect(projectInitials('storefront')).toBe('St')
    expect(projectInitials('infra')).toBe('In')
    expect(projectInitials('海图')).toBe('海图')
    expect(projectInitials('.dotfiles')).toBe('Do')
  })

  it('keeps characters outside the Basic Multilingual Plane whole', () => {
    expect(projectInitials('𝒜lpha')).toBe('𝒜l')
    expect(projectInitials('𝒜lpha 𝒷eta')).toBe('𝒜𝒷')
  })

  it('makes do with a name of one character, or of neither letters nor digits', () => {
    expect(projectInitials('x')).toBe('X')
    expect(projectInitials('---')).toBe('-')
    expect(projectInitials('')).toBe('')
  })
})

describe('projectHue', () => {
  it('sets the hues of projects added one after another far apart', () => {
    const hues = [1, 2, 3, 4, 5].map(projectHue)
    for (const [index, hue] of hues.entries()) {
      for (const other of hues.slice(index + 1)) {
        const apart = Math.abs(hue - other)
        expect(Math.min(apart, 360 - apart)).toBeGreaterThan(30)
      }
    }
  })

  it('gives a root the same hue each time, within a circle', () => {
    const root = 'hoot-remote://ab:/Users/dev/infra'
    expect(projectHue(root)).toBe(projectHue(root))
    for (const key of [0, 7, 1_000, root, '']) {
      expect(projectHue(key)).toBeGreaterThanOrEqual(0)
      expect(projectHue(key)).toBeLessThan(360)
    }
  })
})
