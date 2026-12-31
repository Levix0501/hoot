/**
 * Extracts the messages the phone app shows from the desktop's 12 language
 * files into `core/assets/i18n-catalog.json`, and writes the permission
 * strings for iOS and Android from `scripts/locales/`.
 *
 * Run from the desktop's folder: `node_modules/.bin/jiti mobile/scripts/sync-i18n.ts`
 * Pass `--check` to only verify that the generated files are up to date.
 */
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ALL_MESSAGES } from '../../src/shared/i18n/all-messages'
import { LANGUAGES, type Language } from '../../src/shared/i18n/languages'

const here = dirname(fileURLToPath(import.meta.url))
const mobileDir = resolve(here, '..')
const check = process.argv.includes('--check')

/** The namespaces the phone app shows, and the keys it takes within them. */
const ROOTS = [
  'common',
  'sidebar',
  'sessions',
  'chatView',
  'projects',
  'computers',
  'phone',
] as const
const ROOT_KEYS: Partial<Record<(typeof ROOTS)[number], string[]>> = {
  common: undefined,
  sidebar: ['needsYou', 'projects'],
  projects: ['missing'],
  sessions: undefined,
  chatView: undefined,
  computers: undefined,
  phone: undefined,
}

/** Keys below `settings` that are taken. */
const SETTINGS_KEYS = ['agents.yolo']

/** Functions of one count, told apart by the word's form. */
const PLURAL_KEYS = new Set([
  'chatView.times.run',
  'chatView.times.agent',
  'chatView.times.search',
  'chatView.times.fetch',
  'chatView.times.other',
  'chatView.now.running',
  'chatView.now.reading',
  'chatView.now.editing',
  'chatView.now.fetching',
  'chatView.done',
  'chatView.failures',
  'sessions.summed.waiting',
  'sessions.summed.ended-unexpectedly',
  'sessions.summed.error',
  'sessions.summed.ended',
  'sessions.summed.done',
  'sessions.summed.working',
  'sessions.summed.starting',
  'sessions.summed.offline',
  'sessions.summed.idle',
  'sessions.summed.running',
])

/** Functions of a name and a count, told apart by the word's form. */
const PLURAL_WITH_ARG = new Set(['chatView.andMore'])

const SAMPLE: Record<'one' | 'few' | 'many' | 'other', number> = {
  one: 1,
  few: 3,
  many: 5,
  other: 0,
}

type CatalogValue = string | { t: string } | { p: Record<string, string> }

const mark = (index: number): string => String.fromCharCode(0xe000 + index)

function sentinel(index: number): string {
  return `__ARG${index}__`
}

/** Turns what a function returned into a template with `{N}` for its arguments. */
function templateOf(
  result: unknown,
  replacements: { sentinelIndex: number; count?: number; countIndex?: number }[],
): string {
  const text = Array.isArray(result) ? result : [result]
  const mapped = text.map((part) => {
    const found = replacements.find((r) => part === sentinel(r.sentinelIndex))
    if (found !== undefined) return mark(found.sentinelIndex)
    if (typeof part === 'number') {
      const byCount = replacements.find((r) => r.count !== undefined && part === r.count)
      if (byCount !== undefined) return mark(byCount.countIndex!)
    }
    return String(part)
  })
  let joined = mapped.join('')
  for (const r of replacements) {
    joined = joined.split(sentinel(r.sentinelIndex)).join(mark(r.sentinelIndex))
    if (r.count !== undefined && r.countIndex !== undefined) {
      joined = joined.split(String(r.count)).join(mark(r.countIndex))
    }
  }
  return joined.replace(/[\ue000-\ue0ff]/g, (char) => `{${char.charCodeAt(0) - 0xe000}}`)
}

function valueOf(key: string, value: unknown): CatalogValue | null {
  if (typeof value === 'string') return value
  if (typeof value !== 'function') return null
  const fn = value as (...args: unknown[]) => unknown
  if (PLURAL_WITH_ARG.has(key)) {
    const forms: Record<string, string> = {}
    for (const [form, count] of Object.entries(SAMPLE)) {
      const result = fn(sentinel(0), count)
      forms[form] = templateOf(result, [
        { sentinelIndex: 0 },
        { sentinelIndex: 1, count, countIndex: 1 },
      ])
    }
    return { p: forms }
  }
  if (PLURAL_KEYS.has(key)) {
    const forms: Record<string, string> = {}
    for (const [form, count] of Object.entries(SAMPLE)) {
      const result = fn(count)
      forms[form] = templateOf(result, [{ sentinelIndex: 0, count, countIndex: 0 }])
    }
    return { p: forms }
  }
  const arity = Math.max(fn.length, 0)
  const args = Array.from({ length: arity }, (_, index) => sentinel(index))
  const result = fn(...args)
  return {
    t: templateOf(
      result,
      args.map((_, index) => ({ sentinelIndex: index })),
    ),
  }
}

function walk(target: Record<string, CatalogValue>, prefix: string, node: unknown): void {
  if (typeof node !== 'object' || node === null) return
  for (const [key, child] of Object.entries(node)) {
    const path = prefix === '' ? key : `${prefix}.${key}`
    if (typeof child === 'string' || typeof child === 'function') {
      const extracted = valueOf(path, child)
      if (extracted !== null) target[path] = extracted
    } else if (typeof child === 'object' && child !== null) {
      walk(target, path, child)
    }
  }
}

function pick(root: unknown, keys: string[] | undefined): unknown {
  if (keys === undefined) return root
  const out: Record<string, unknown> = {}
  const source = root as Record<string, unknown>
  for (const key of keys) out[key] = source[key]
  return out
}

function catalogOf(messages: unknown): Record<string, CatalogValue> {
  const out: Record<string, CatalogValue> = {}
  const source = messages as Record<string, unknown>
  for (const root of ROOTS) walk(out, root, pick(source[root], ROOT_KEYS[root]))
  const settings = source.settings as Record<string, unknown> | undefined
  const agents = settings?.agents as Record<string, unknown> | undefined
  for (const key of SETTINGS_KEYS) {
    const [namespace, name] = key.split('.') as [string, string]
    const node = namespace === 'agents' ? agents : undefined
    if (node !== undefined) {
      const value = valueOf(`settings.${key}`, node[name])
      if (value !== null) out[`settings.${key}`] = value
    }
  }
  const sorted: Record<string, CatalogValue> = {}
  for (const key of Object.keys(out).toSorted()) sorted[key] = out[key]!
  return sorted
}

const catalog: Record<string, Record<string, CatalogValue>> = {}
for (const language of LANGUAGES) catalog[language] = catalogOf(ALL_MESSAGES[language as Language])

const generated: { path: string; content: string }[] = []

generated.push({
  path: join(mobileDir, 'core/assets/i18n-catalog.json'),
  content: `${JSON.stringify(catalog, null, 2)}\n`,
})

/** The languages' own locales, with the English default for the two strings iOS asks for. */
interface PermissionStrings {
  camera: string
  localNetwork: string
}
const english: PermissionStrings = {
  camera: 'Hoot scans the QR code your computer shows to pair with it.',
  localNetwork: 'Hoot connects to Hoot on your computers on this network.',
}
const localeFiles: [string, string][] = readdirSync(join(here, 'locales'))
  .filter((name) => name.endsWith('.json'))
  .map((name) => [name.slice(0, -5), join(here, 'locales', name)])

function permissionsOf(file: string): PermissionStrings {
  const parsed = JSON.parse(readFileSync(file, 'utf8')) as {
    ios?: { NSCameraUsageDescription?: string; NSLocalNetworkUsageDescription?: string }
  }
  return {
    camera: parsed.ios?.NSCameraUsageDescription ?? english.camera,
    localNetwork: parsed.ios?.NSLocalNetworkUsageDescription ?? english.localNetwork,
  }
}

function stringsOf(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')
}

function xmlOf(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/'/g, "\\'")
}

const iosLocales: [string, PermissionStrings][] = [
  ['en', english],
  ...localeFiles.map(([name, file]): [string, PermissionStrings] => [name, permissionsOf(file)]),
]
for (const [name, strings] of iosLocales) {
  generated.push({
    path: join(mobileDir, 'ios/Hoot/Resources', `${name}.lproj`, 'InfoPlist.strings'),
    content:
      `"NSCameraUsageDescription" = "${stringsOf(strings.camera)}";\n` +
      `"NSLocalNetworkUsageDescription" = "${stringsOf(strings.localNetwork)}";\n`,
  })
}

/** Android's resource qualifiers for the locales. */
const ANDROID_QUALIFIER: Record<string, string> = {
  de: 'de',
  es: 'es',
  fr: 'fr',
  it: 'it',
  ja: 'ja',
  ko: 'ko',
  'pt-BR': 'pt-rBR',
  ru: 'ru',
  tr: 'tr',
  'zh-Hans': 'zh-rCN',
  'zh-Hant': 'zh-rTW',
}

function androidStrings(strings: PermissionStrings): string {
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<resources>\n' +
    '  <string name="app_name" translatable="false">Hoot</string>\n' +
    `  <string name="camera_permission">${xmlOf(strings.camera)}</string>\n` +
    '</resources>\n'
  )
}

generated.push({
  path: join(mobileDir, 'android/app/src/main/res/values/strings.xml'),
  content: androidStrings(english),
})
for (const [name, file] of localeFiles) {
  const qualifier = ANDROID_QUALIFIER[name]
  if (qualifier === undefined) continue
  generated.push({
    path: join(mobileDir, 'android/app/src/main/res', `values-${qualifier}`, 'strings.xml'),
    content: androidStrings(permissionsOf(file)),
  })
}

let drifted = false
for (const { path, content } of generated) {
  const current = existsSync(path) ? readFileSync(path, 'utf8') : null
  if (current === content) continue
  if (check) {
    drifted = true
    console.error(`out of date: ${path}`)
    continue
  }
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}
if (check && drifted) process.exit(1)
