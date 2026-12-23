import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LanguageState } from '../../shared/i18n/languages'
import { removeTestFolder } from '../test-support'
import { AppearanceStore } from './appearance-store'
import { LanguageStore } from './language-store'

let directory: string
let file: string

beforeEach(() => {
  directory = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hoot-language-')), 'nested')
  file = path.join(directory, 'settings.json')
})

afterEach(() => removeTestFolder(path.dirname(directory)))

function writeSettings(content: unknown): void {
  fs.mkdirSync(directory, { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}

const saved = () => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown

/** The store on a system set to the given languages. */
const on = (...preferred: string[]) => new LanguageStore(directory, () => preferred)

describe('LanguageStore', () => {
  it("is in the system's language when nothing was saved, without writing anything", () => {
    expect(on('zh-Hans-CN', 'en-US').state).toEqual({ choice: 'system', language: 'zh-CN' })
    expect(on('sv-SE', 'fr-FR').state).toEqual({ choice: 'system', language: 'fr' })
    expect(on('sv-SE').state).toEqual({ choice: 'system', language: 'en' })
    expect(fs.existsSync(file)).toBe(false)
  })

  it('saves the language picked, and keeps it across instances whatever the system uses', () => {
    const first = on('zh-Hans-CN')
    first.select('en')
    expect(first.state).toEqual({ choice: 'en', language: 'en' })
    expect(saved()).toEqual({ language: 'en' })
    expect(on('zh-Hans-CN').state).toEqual({ choice: 'en', language: 'en' })

    first.select('system')
    expect(first.state).toEqual({ choice: 'system', language: 'zh-CN' })
    expect(saved()).toEqual({ language: 'system' })
  })

  it('reports each change once', () => {
    const store = on('zh-Hans-CN')
    const changes: LanguageState[] = []
    store.on('changed', (state) => changes.push(state))
    store.select('system')
    store.select('zh-CN')
    store.select('zh-CN')
    store.select('en')
    expect(changes).toEqual([
      { choice: 'zh-CN', language: 'zh-CN' },
      { choice: 'en', language: 'en' },
    ])
  })

  it('shares settings.json with the other settings without overwriting them', () => {
    const appearance = new AppearanceStore(directory)
    const language = on('en-US')
    appearance.select('dark')
    language.select('zh-CN')
    expect(saved()).toEqual({ appearance: 'dark', language: 'zh-CN' })
  })

  it("is in the system's language when the saved value names none or the file is malformed", () => {
    writeSettings({ language: 'tlh' })
    expect(on('zh-CN').state).toEqual({ choice: 'system', language: 'zh-CN' })
    writeSettings({ language: 1 })
    expect(on('zh-CN').state).toEqual({ choice: 'system', language: 'zh-CN' })
    writeSettings('{ not json')
    expect(on('zh-CN').state).toEqual({ choice: 'system', language: 'zh-CN' })
  })
})
