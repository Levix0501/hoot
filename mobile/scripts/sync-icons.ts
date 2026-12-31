/**
 * Exports the 34 Hugeicons free icons the phone app draws as template SVG
 * assets for iOS and Android VectorDrawables, from the installed Hugeicons
 * package (`@hugeicons/core-free-icons`).
 *
 * Run from the desktop's folder:
 *   node_modules/.bin/jiti mobile/scripts/sync-icons.ts [path-to-core-free-icons]
 * Pass `--check` to only verify that the generated files are up to date.
 */
import { mkdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const mobileDir = resolve(here, '..')
const check = process.argv.includes('--check')
const packageDir =
  process.argv.find((arg) => arg.includes('core-free-icons')) ??
  '/tmp/hoot-mobile-rn-ref/node_modules/@hugeicons/core-free-icons'
const esmDir = join(packageDir, 'dist/esm')

/** The app's icon names, and the Hugeicons each draws. */
const ICONS: Record<string, string> = {
  plus: 'PlusSignIcon',
  'arrow-up': 'ArrowUp02Icon',
  'arrow-down': 'ArrowDown02Icon',
  x: 'Cancel01Icon',
  'git-branch': 'WorkflowCircle05Icon',
  folder: 'Folder01Icon',
  'square-terminal': 'ComputerTerminal01Icon',
  'loader-circle': 'LoaderCircleIcon',
  'scan-qr-code': 'QrCodeScanIcon',
  square: 'StopIcon',
  check: 'Tick02Icon',
  'chevron-down': 'ArrowDown01Icon',
  'chevron-right': 'ArrowRight01Icon',
  'chevron-up': 'ArrowUp01Icon',
  'file-text': 'FileTextIcon',
  'circle-check': 'CheckmarkCircle02Icon',
  'alert-circle': 'AlertCircleIcon',
  brain: 'Brain03Icon',
  bot: 'BotIcon',
  edit: 'Edit03Icon',
  trash: 'Delete02Icon',
  search: 'Search01Icon',
  globe: 'InternetIcon',
  'list-todo': 'ListTodoIcon',
  'check-list': 'CheckListIcon',
  question: 'MessageCircleQuestionMarkIcon',
  sparkles: 'SparklesIcon',
  wrench: 'Wrench01Icon',
  shield: 'Shield01Icon',
  pencil: 'PencilEdit02Icon',
  wand: 'MagicWand01Icon',
  zap: 'ZapIcon',
  clock: 'Clock01Icon',
  image: 'Image01Icon',
}

type SvgNode = [string, Record<string, string>]

/** The stroke width each icon draws with, as the app calls it. */
function strokeOf(name: string): number {
  return name === 'chevron-down' ? 2.4 : 2
}

function resourceName(name: string): string {
  return `ic_${name.replace(/-/g, '_')}`
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`
}

function pathDataOf([tag, attrs]: SvgNode): string {
  if (tag === 'path') return attrs.d ?? ''
  const n = (key: string, fallback = 0) => Number(attrs[key] ?? fallback)
  if (tag === 'circle') {
    const r = n('r')
    return ellipsePath(n('cx'), n('cy'), r, r)
  }
  if (tag === 'ellipse') return ellipsePath(n('cx'), n('cy'), n('rx'), n('ry'))
  throw new Error(`Unsupported icon element: ${tag}`)
}

function svgOf(nodes: SvgNode[], strokeWidth: number): string {
  const body = nodes
    .map(([tag, attrs]) => {
      const stroke = `fill="none" stroke="#000000" stroke-width="${strokeWidth}" stroke-linecap="round" stroke-linejoin="round"`
      if (tag === 'path') return `  <path d="${attrs.d}" ${stroke}/>`
      const n = (key: string, fallback = 0) => attrs[key] ?? String(fallback)
      if (tag === 'circle') {
        return `  <circle cx="${n('cx')}" cy="${n('cy')}" r="${n('r')}" ${stroke}/>`
      }
      if (tag === 'ellipse') {
        return `  <ellipse cx="${n('cx')}" cy="${n('cy')}" rx="${n('rx')}" ry="${n('ry')}" ${stroke}/>`
      }
      throw new Error(`Unsupported icon element: ${tag}`)
    })
    .join('\n')
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none">\n' +
    `${body}\n</svg>\n`
  )
}

function vectorXmlOf(nodes: SvgNode[], strokeWidth: number): string {
  const body = nodes
    .map((node) => {
      const stroke = `android:fillColor="#00000000" android:strokeColor="#FF000000" android:strokeWidth="${strokeWidth}" android:strokeLineCap="round" android:strokeLineJoin="round"`
      return `  <path android:pathData="${pathDataOf(node)}" ${stroke}/>`
    })
    .join('\n')
  return (
    '<?xml version="1.0" encoding="utf-8"?>\n' +
    '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n' +
    '  android:width="24dp"\n' +
    '  android:height="24dp"\n' +
    '  android:viewportWidth="24"\n' +
    '  android:viewportHeight="24">\n' +
    `${body}\n</vector>\n`
  )
}

const generated: { path: string; content: string }[] = []

const iosCatalog = join(mobileDir, 'ios/Hoot/Resources/Icons.xcassets')
generated.push({
  path: join(iosCatalog, 'Contents.json'),
  content: `${JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2)}\n`,
})

for (const [name, moduleName] of Object.entries(ICONS)) {
  const file = join(esmDir, `${moduleName}.js`)
  const loaded = (await import(pathToFileURL(file).href)) as { default: SvgNode[] }
  const nodes = loaded.default
  const resource = resourceName(name)
  const stroke = strokeOf(name)
  const imageset = join(iosCatalog, `${resource}.imageset`)
  generated.push({ path: join(imageset, `${resource}.svg`), content: svgOf(nodes, stroke) })
  generated.push({
    path: join(imageset, 'Contents.json'),
    content:
      JSON.stringify(
        {
          images: [{ filename: `${resource}.svg`, idiom: 'universal' }],
          info: { author: 'xcode', version: 1 },
          properties: {
            'preserves-vector-representation': true,
            'template-rendering-intent': 'template',
          },
        },
        null,
        2,
      ) + '\n',
  })
  generated.push({
    path: join(mobileDir, 'android/app/src/main/res/drawable', `${resource}.xml`),
    content: vectorXmlOf(nodes, stroke),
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
