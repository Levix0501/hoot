import { describe, expect, it } from 'vitest'
import { LANGUAGES } from '../../shared/i18n/languages'
import {
  englishName,
  isForeign,
  isIn,
  isTarget,
  isWrittenAs,
  ownName,
  targetFor,
  TARGETS,
} from './languages'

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

describe('isWrittenAs', () => {
  it('knows the letters of every language there is to pick', () => {
    for (const target of TARGETS)
      expect([target, isWrittenAs(ownName(target), target)]).toEqual([target, true])
  })

  it('tells what has none of them', () => {
    expect(isWrittenAs('bank', 'zh-Hans')).toBe(false)
    expect(isWrittenAs('河岸', 'en')).toBe(false)
    expect(isWrittenAs('1234 — 5', 'en')).toBe(false)
    // Japanese and Korean have some of the characters of Chinese.
    expect(isWrittenAs('日本に行く', 'zh-Hans')).toBe(false)
    expect(isWrittenAs('漢字를 읽다', 'zh-Hant')).toBe(false)
    expect(isWrittenAs('日本', 'ja')).toBe(true)
  })

  it('takes nothing for the language of a page that names none', () => {
    expect(isWrittenAs('bank', 'en-US')).toBe(true)
    for (const tag of ['', 'en_US', 'english']) expect(isWrittenAs('bank', tag)).toBe(false)
  })
})

describe('isForeign', () => {
  const [english, chinese] = ['The bank was steep and muddy.', '河岸又陡又泥泞。']

  it('goes by the letters of a word first, whatever is around it', () => {
    expect(isForeign('bank', `这里的 bank 指${chinese}`, [null, 'zh', 'zh-CN'], 'zh-Hans')).toBe(
      true,
    )
    // Chinese in an English page.
    expect(isForeign('河岸', `${english}${chinese}`, [null, 'en', 'en'], 'zh-Hans')).toBe(false)
    expect(isForeign('강둑', english, [null, 'en', 'en'], 'ko')).toBe(false)
  })

  it('then by its own language, that around it and that of its page', () => {
    expect(isForeign('Bank', 'Die Bank am Fluss', [null, 'de', 'en'], 'en')).toBe(true)
    expect(isForeign('Bank', 'Die Bank am Fluss', [null, 'de', 'en'], 'de')).toBe(false)
    expect(isForeign(english, english, ['en', 'de', 'de'], 'en')).toBe(false)
    expect(isForeign('bank', 'bank', [null, null, 'en-US'], 'en')).toBe(false)
    // Characters of Chinese in a page in Japanese.
    expect(isForeign('会社概要', '会社概要 採用情報', [null, null, 'ja'], 'zh-Hans')).toBe(true)
  })

  it('tells the two ways Chinese is written apart by what is around a word', () => {
    expect(isForeign('河岸', '這是給開發者的河岸', [null, null, 'en'], 'zh-Hans')).toBe(true)
    expect(isForeign('河岸', '這是給開發者的河岸', [null, null, 'en'], 'zh-Hant')).toBe(false)
  })

  it('has a word translated when nothing tells', () => {
    expect(isForeign('bank', 'bank', [null, null, ''], 'en')).toBe(true)
  })
})
