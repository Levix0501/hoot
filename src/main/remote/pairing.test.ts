import { describe, expect, it } from 'vitest'
import { cleanName, MAX_NAME_LENGTH } from './pairing'

describe('cleanName', () => {
  it('drops control characters and the spaces around a name', () => {
    expect(cleanName(' Mac\u0007 mini\n')).toBe('Mac mini')
    expect(cleanName('\u001b[31mMac mini')).toBe('[31mMac mini')
  })

  it('drops the characters that turn text around', () => {
    expect(cleanName('Mac\u202e inim\u202c')).toBe('Mac inim')
    expect(cleanName('\u2066Mac\u2069 mini\u200f\u2028')).toBe('Mac mini')
  })

  it('gives a blank name one', () => {
    expect(cleanName(' \n\t\u0085')).toBe('Computer')
  })

  it('cuts a long name without cutting a character in two', () => {
    expect(cleanName('🦉'.repeat(MAX_NAME_LENGTH + 1))).toBe('🦉'.repeat(MAX_NAME_LENGTH))
  })

  it.each([
    { kind: 'a short name', name: 'Mac mini' },
    { kind: 'a name cut where a space falls', name: `${'a'.repeat(MAX_NAME_LENGTH - 1)} b` },
    { kind: 'a name cut at a control character', name: `${'a'.repeat(MAX_NAME_LENGTH)}\u0007 b` },
    { kind: 'a long name of emoji', name: ` \u0085${'🦉'.repeat(MAX_NAME_LENGTH)}` },
    { kind: 'a blank name', name: '' },
  ])('cleans $kind once for good', ({ name }) => {
    const clean = cleanName(name)
    expect(cleanName(clean)).toBe(clean)
  })
})
