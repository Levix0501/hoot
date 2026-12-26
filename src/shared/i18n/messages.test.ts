import { afterEach, describe, expect, it, vi } from 'vitest'
import { ALL_MESSAGES } from './all-messages'
import { en } from './en'
import { DEFAULT_LANGUAGE, LANGUAGES } from './languages'
import { currentLanguage, messages, onLanguageChanged } from './messages'
import { parts } from './parts'
import { ru } from './ru'
import { setLanguage } from './set-language'
import { zhCN } from './zh-cn'

afterEach(() => setLanguage(DEFAULT_LANGUAGE))

describe('setLanguage', () => {
  it('puts the messages in a language, and tells who listens when it is another', async () => {
    const listener = vi.fn<() => void>()
    const stop = onLanguageChanged(listener)
    expect(currentLanguage()).toBe('en')
    expect(messages().common.cancel).toBe('Cancel')

    await setLanguage('zh-CN')
    expect(currentLanguage()).toBe('zh-CN')
    expect(messages().common.cancel).toBe('取消')
    await setLanguage('zh-CN')
    expect(listener).toHaveBeenCalledTimes(1)

    stop()
    await setLanguage('en')
    expect(messages().common.cancel).toBe('Cancel')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('goes by the language asked for last, however long one before it takes to load', async () => {
    const loading = setLanguage('ja')
    await setLanguage('en')
    await loading
    expect(currentLanguage()).toBe('en')
  })
})

describe('parts', () => {
  it('keeps the values as they are, between the texts that are not empty', () => {
    const name = { bold: 'notes.md' }
    expect(parts`${name} will be moved to the ${'Trash'}.`).toEqual([
      name,
      ' will be moved to the ',
      'Trash',
      '.',
    ])
  })
})

/** Each message by its path, such as `common.cancel`. */
function messagesIn(group: object, path: string[] = []): [string, unknown][] {
  return Object.entries(group).flatMap(([key, value]): [string, unknown][] => {
    const at = [...path, key]
    return typeof value === 'object' ? messagesIn(value, at) : [[at.join('.'), value]]
  })
}

/**
 * Which of its values a message says. Each stands here for a name, a number
 * and a list alike, which an array of one text can be shown as.
 */
function valuesSaid(message: unknown): string[] {
  if (typeof message !== 'function') return []
  const values = ['«1»', '«2»', '«3»', '«4»', '«5»']
  const said = [message(...values.map((value) => [value]))].flat(Infinity).join('')
  return values.filter((value) => said.includes(value))
}

describe.each(LANGUAGES)('the messages in %s', (language) => {
  it('say each thing English says, with the same names and numbers in it', async () => {
    await setLanguage(language)
    const said = messagesIn(messages()).map(([path, message]) => [path, valuesSaid(message)])
    const inEnglish = messagesIn(en).map(([path, message]) => [path, valuesSaid(message)])
    expect(Object.fromEntries(said)).toEqual(Object.fromEntries(inEnglish))
  })

  it('are the ones the main process has at hand', async () => {
    await setLanguage(language)
    expect(ALL_MESSAGES[language]).toBe(messages())
  })

  it('name a new file as Windows and macOS both let one be named', async () => {
    await setLanguage(language)
    expect(messages().files.untitled).toMatch(
      /^[^\\/:*?"<>|.\s](?:[^\\/:*?"<>|]*[^\\/:*?"<>|.\s])?$/,
    )
  })

  it('leave none empty but the gap between sentences', async () => {
    await setLanguage(language)
    const empty = messagesIn(messages()).filter(([, message]) => message === '')
    expect(empty.map(([path]) => path).filter((path) => path !== 'common.sentenceGap')).toEqual([])
  })
})

describe('the messages in Chinese', () => {
  it('have a space around a name in other letters, and none around one in Chinese', () => {
    const { agents, settings } = zhCN
    expect(agents.failures.exited('npm', 1)).toBe('npm 已退出，退出代码为 1')
    expect(agents.failures.exited(agents.failures.installer, 1)).toBe(
      '安装程序已退出，退出代码为 1',
    )
    expect(settings.agent.notListed('claude-opus-5-5')).toBe('claude-opus-5-5 未列出此项')
    expect(settings.agent.notListed(null)).toBe('此模型未列出此项')
  })
})

describe('the messages in Russian', () => {
  it.each([
    ['сессия', [1, 21, 101]],
    ['сессии', [2, 4, 22, 104]],
    ['сессий', [5, 11, 12, 14, 20, 111]],
  ])('have %s after the numbers it goes with', (word, counts) => {
    for (const count of counts) {
      expect(ru.sessions.summed.offline(count)).toBe(`${count} ${word} не в сети`)
    }
  })
})
