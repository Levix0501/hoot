import { getFiletypeFromFileName, type FileContents } from '@pierre/diffs'
import { MultiFileDiff, PatchDiff, type FileDiffOptions } from '@pierre/diffs/react'
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { isDrawing, showCode } from '../../lib/code-colors'
import { translateDiff } from '../../lib/code-words'
import { coloredPieces } from '../../lib/colored-text'
import type { NumberedLines } from '../../lib/numbered-lines'
import { cn } from '../../lib/utils'
import scrollbarCss from '../../scrollbars.css?inline'

/** The language of a file's code, by its name. */
export const languageOf = getFiletypeFromFileName

/** Code, in the colors of `language`, if it is in one; the lines of a drawing are as close as those of a terminal, to meet. */
export function Code({
  text,
  language,
  className,
}: {
  text: string
  language: string | null
  className?: string
}) {
  const code = useRef<HTMLElement>(null)
  useLayoutEffect(() => showCode(code.current!, text, language), [text, language])
  return (
    <code
      ref={code}
      className={cn(language === null && isDrawing(text) && 'block leading-[1.3]', className)}
      data-user-text=""
    />
  )
}

/** The class of a text whose lines go on in the next where they do not fit. */
export const WRAPS = 'wrap-anywhere whitespace-pre-wrap'

/**
 * Lines of code beside their numbers, which stay in sight as it scrolls
 * sideways, on the background `behind` they are on; or, where it `wraps`, lines
 * numbered from 1 that go on in the next where they do not fit.
 */
export function Lines({
  numbers,
  text,
  language,
  behind = 'bg-card',
  wraps = false,
}: NumberedLines & { language: string | null; behind?: string; wraps?: boolean }) {
  if (wraps) {
    const digits = { '--digits': numbers.at(-1)?.length } as CSSProperties
    return (
      <pre className={cn('tool-code wrapped-lines pr-3', WRAPS)} style={digits}>
        <Code text={text} language={language} />
      </pre>
    )
  }
  return (
    <div className="tool-code flex w-max min-w-full">
      <pre
        className={cn(
          'sticky left-0 pr-4 pl-3 text-right text-muted-foreground/60 select-none',
          behind,
        )}
        aria-hidden
      >
        {numbers.join('\n')}
      </pre>
      <pre className="pr-3">
        <Code text={text} language={language} />
      </pre>
    </div>
  )
}

/** What a command printed, in the colors it gave that; its lines are as it broke them, for columns to stay. */
export function Printed({ text }: { text: string }) {
  const pieces = useMemo(() => coloredPieces(text), [text])
  return (
    <pre className="tool-code w-max min-w-full px-3 text-foreground/75" data-user-text="">
      {pieces.map(({ text: piece, color, background, bold, dim, italic, underline }, index) => {
        const style = {
          ...(color && { '--code-light': color.light, '--code-dark': color.dark }),
          ...(background && { '--on-light': background.light, '--on-dark': background.dark }),
        } as CSSProperties
        const isPlain = color === null && background === null
        const look = cn(
          bold && 'font-semibold',
          dim && 'opacity-60',
          italic && 'italic',
          underline && 'underline',
        )
        if (isPlain && look === '') return piece
        return (
          <span
            key={index}
            className={look || undefined}
            style={isPlain ? undefined : style}
            data-on={background === null ? undefined : ''}
          >
            {piece}
          </span>
        )
      })}
    </pre>
  )
}

const DIFF_CSS = `
${scrollbarCss}
:host,
pre {
  --diffs-font-family: var(--code-font-family);
  --diffs-font-size: var(--code-font-size);
  --diffs-line-height: var(--chat-code-line-height);
  --diffs-gap-block: 0px;
  --diffs-light-bg: var(--card) !important;
  --diffs-dark-bg: var(--card) !important;
  --diffs-addition-color-override: var(--changes-added);
  --diffs-deletion-color-override: var(--changes-removed);
}
::highlight(chat-find) {
  background-color: var(--chat-find-match);
}
::highlight(chat-find-current) {
  background-color: var(--chat-find-current);
  color: var(--foreground);
}
`

const DIFF_OPTIONS: FileDiffOptions<undefined, undefined> = {
  theme: { dark: 'pierre-dark', light: 'pierre-light' },
  themeType: 'system',
  diffStyle: 'unified',
  diffIndicators: 'bars',
  lineDiffType: 'word-alt',
  hunkSeparators: 'simple',
  overflow: 'wrap',
  disableFileHeader: true,
  unsafeCSS: DIFF_CSS,
  onPostRender: translateDiff,
}

/** The same for lines whose numbers nobody told. */
const EDIT_OPTIONS: FileDiffOptions<undefined, undefined> = {
  ...DIFF_OPTIONS,
  disableLineNumbers: true,
}

/** Lines from somewhere in a file, the last one ended like the others: a diff says of one without an end that the file has none. */
function wholeLines(text: string): string {
  return text === '' || text.endsWith('\n') ? text : `${text}\n`
}

/** A text of the file `name` that takes the place of another; with `null` for one of them, all of a file that is new, or gone. */
export function Edit({
  name,
  before,
  after,
}: {
  name: string
  before: string | null
  after: string | null
}) {
  // New objects only when the text changes: the diff is worked out again for new ones.
  const oldFile = useMemo<FileContents>(
    () => ({ name, contents: wholeLines(before ?? '') }),
    [name, before],
  )
  const newFile = useMemo<FileContents>(
    () => ({ name, contents: wholeLines(after ?? '') }),
    [name, after],
  )
  return (
    <MultiFileDiff
      oldFile={oldFile}
      newFile={newFile}
      options={before === null || after === null ? DIFF_OPTIONS : EDIT_OPTIONS}
      disableWorkerPool
    />
  )
}

/** What changed in a file, by its unified patch. */
export function Patch({ patch }: { patch: string }) {
  return <PatchDiff patch={patch} options={DIFF_OPTIONS} disableWorkerPool />
}
