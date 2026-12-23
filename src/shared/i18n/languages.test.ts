import { describe, expect, it } from 'vitest'
import { isLanguageChoice, languageFor, LANGUAGES } from './languages'

describe('languageFor', () => {
  it('is the language picked, whatever the system prefers', () => {
    expect(languageFor('en', ['zh-Hans-CN'])).toBe('en')
    expect(languageFor('zh-CN', ['en-US'])).toBe('zh-CN')
  })

  it('follows the system to the first of its languages that Hoot comes in', () => {
    expect(languageFor('system', ['en-GB'])).toBe('en')
    expect(languageFor('system', ['zh-Hans-CN', 'en-CN'])).toBe('zh-CN')
    expect(languageFor('system', ['en-CN', 'zh-Hans-CN'])).toBe('en')
    expect(languageFor('system', ['sv-SE', 'ja-JP', 'en-US'])).toBe('ja')
  })

  it('takes a language whatever the region, such as that of Portugal for the one of Brazil', () => {
    expect(languageFor('system', ['de-AT', 'en-US'])).toBe('de')
    expect(languageFor('system', ['es-419', 'en-US'])).toBe('es')
    expect(languageFor('system', ['fr-CA', 'en-CA'])).toBe('fr')
    expect(languageFor('system', ['pt-PT', 'en-US'])).toBe('pt-BR')
    expect(languageFor('system', ['tr-CY', 'en-US'])).toBe('tr')
  })

  it('tells the two ways of writing Chinese apart in the tags of macOS, Windows, iOS and Android', () => {
    for (const tag of ['zh-Hans-CN', 'zh-CN', 'zh-Hans', 'zh', 'zh_CN', 'zh-SG', 'zh-Hans-HK']) {
      expect(languageFor('system', [tag, 'en-US'])).toBe('zh-CN')
    }
    for (const tag of ['zh-Hant-TW', 'zh-TW', 'zh-HK', 'zh_MO', 'zh-Hant']) {
      expect(languageFor('system', [tag, 'en-US'])).toBe('zh-TW')
    }
  })

  it('is English when the system prefers no language Hoot comes in', () => {
    expect(languageFor('system', ['sv-SE', 'ar-EG'])).toBe('en')
    expect(languageFor('system', [])).toBe('en')
    expect(languageFor('system', [''])).toBe('en')
  })
})

describe('isLanguageChoice', () => {
  it('takes the system and the languages Hoot comes in, and nothing else', () => {
    for (const choice of ['system', ...LANGUAGES]) expect(isLanguageChoice(choice)).toBe(true)
    for (const value of ['sv', 'zh', '', null, undefined, 1]) {
      expect(isLanguageChoice(value)).toBe(false)
    }
  })
})
