import { describe, expect, it } from 'vitest'
import { searchable } from './search'

const finds = (typed: string, text: string): boolean => searchable(text).includes(searchable(typed))

describe('searchable', () => {
  it('finds a text whatever the case of either', () => {
    expect(finds('readme', 'docs/README.md')).toBe(true)
    expect(finds('ÜBER', 'Über Hoot')).toBe(true)
    expect(finds('ПРОВЕРИТЬ', 'Проверить сборку')).toBe(true)
    expect(finds('license', 'docs/README.md')).toBe(false)
  })

  it('finds Turkish by either case of its two letters i', () => {
    for (const typed of ['inceleme', 'İnceleme', 'İNCELEME', 'INCELEME']) {
      expect(finds(typed, 'İnceleme')).toBe(true)
    }
    for (const typed of ['ışık', 'Işık', 'IŞIK']) expect(finds(typed, 'Işık')).toBe(true)
  })

  it('takes a capital İ of two characters too, as macOS writes it in the names of files', () => {
    expect(finds('inceleme', 'İnceleme.md'.normalize('NFD'))).toBe(true)
  })

  it('leaves the letters of other languages as they are', () => {
    expect(searchable('Ünïcode é')).toBe('ünïcode é')
    expect(searchable('简体中文 日本語 한국어')).toBe('简体中文 日本語 한국어')
  })
})
