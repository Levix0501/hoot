import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../shared/i18n/languages'
import { englishName, isIn, isTarget, ownName, targetFor, TARGETS } from './languages'

describe('the languages pages are translated into', () => {
  it('have those Hoot shows in, each in the way it is written there', () => {
    expect(targetFor('zh-CN')).toBe('zh-Hans')
    expect(targetFor('zh-TW')).toBe('zh-Hant')
    expect(targetFor('pt-BR')).toBe('pt-BR')
    for (const language of LANGUAGES) expect(isTarget(targetFor(language))).toBe(true)
    expect(isTarget('zh-CN')).toBe(false)
    expect(isTarget(undefined)).toBe(false)
  })

  it('go by a name of their own, and one in English', () => {
    expect(ownName('fr')).toBe('Français')
    expect(ownName('zh-Hans')).toBe('简体中文')
    expect(englishName('zh-Hant')).toBe('Traditional Chinese')
    expect(englishName('pt-BR')).toBe('Brazilian Portuguese')
    // Each a name, rather than its tag, and none twice.
    expect(new Set(TARGETS.map(ownName)).size).toBe(TARGETS.length)
    for (const target of TARGETS) expect(englishName(target)).not.toBe(target)
  })
})

describe('isIn', () => {
  it('goes by the language Chromium takes a text for', () => {
    expect(isIn('Bonjour tout le monde', 'fr', 'fr')).toBe(true)
    expect(isIn('Hello, world', 'en', 'fr')).toBe(false)
    expect(isIn('Olá, mundo', 'pt', 'pt-BR')).toBe(true)
    // Its old names of some.
    expect(isIn('שלום עולם', 'iw', 'he')).toBe(true)
    expect(isIn('Hei på deg', 'no', 'nb')).toBe(true)
  })

  it('tells the two ways Chinese is written apart by the characters', () => {
    const [simplified, traditional] = ['这是给开发者的说明。', '這是給開發者的說明。']
    expect(isIn(simplified, 'zh', 'zh-Hans')).toBe(true)
    expect(isIn(simplified, 'zh', 'zh-Hant')).toBe(false)
    expect(isIn(traditional, 'zh-Hant', 'zh-Hant')).toBe(true)
    expect(isIn(traditional, 'zh', 'zh-Hans')).toBe(false)
    // Written the same way in both.
    expect(isIn('你好', 'zh', 'zh-Hans')).toBe(true)
    expect(isIn('你好', 'zh', 'zh-Hant')).toBe(true)
  })
})
