import './prose.css'
import { Tick02Icon } from '@hugeicons/core-free-icons'
import { createElement, Fragment, memo, useMemo, type ReactNode } from 'react'
import { browserLink } from '../../../shared/links'
import { fileMention, linkedFile, withMentions, type FileMention } from '../../lib/file-mentions'
import { isPictureFile } from '../../lib/chat-pictures'
import { CALLOUTS, markdownHtml } from '../../lib/markdown-html'
import { cellsOf, columnWidths } from '../../lib/tables'
import { cn } from '../../lib/utils'
import { useNamedFile } from '../../store/named-files'
import { Icon } from '../icon'
import { Callout } from './callout'
import { useChatSession } from './chat-session'
import { CodeBlock } from './code-block'
import { FileLink, NamedFile, PageLink } from './named'
import { WrittenPicture } from './pictures'
import { WrittenTable } from './written-table'

/** The elements of an HTML text. */
export function elementsOf(html: string): Element[] {
  const template = document.createElement('template')
  template.innerHTML = html
  return [...template.content.children]
}

/** What the text can go on in, but for code on lines of its own. */
const GOES_ON = 'p, h1, h2, h3, h4, h5, h6, ul, ol, li, blockquote, table, thead, tbody, tr, th, td'

/** Where white space is only between the elements. */
const HOLDS_ELEMENTS = 'ul, ol, blockquote, section, table, thead, tbody, tr'

/** What an element is in. */
interface Place {
  /** What goes where the text ends that the element ends with, if it does. */
  end?: ReactNode
  /** Whether the agent goes on to write at its end. */
  writing?: boolean
  /** Whether it is in a link, which holds no other. */
  inLink?: boolean
}

/** Code among text, or the file it names. */
function InlineCode({ text }: { text: string }) {
  const mention = useMemo(() => fileMention(text), [text])
  const code = <code>{text}</code>
  return mention === null ? code : <NamedFile mention={mention} otherwise={code} />
}

/** A link: to a page, or to a file, which is what else an agent links to; what leads nowhere is text. */
function Link({ element, end }: { element: Element; end: ReactNode }) {
  const href = element.getAttribute('href') ?? ''
  const address = browserLink(href)
  const text = element.textContent
  const label = childrenOf(element, { inLink: true, end })
  if (address !== null) {
    return (
      <PageLink address={address} text={text}>
        {label}
      </PageLink>
    )
  }
  const mention = linkedFile(href)
  if (mention === null) return label
  const { path, place } = mention
  // By its name where that is all the link says, or its path.
  const isNamed = [path, `${path}${place}`, path.slice(path.lastIndexOf('/') + 1)].includes(text)
  return (
    <NamedFile mention={mention} otherwise={label}>
      {isNamed ? undefined : label}
    </NamedFile>
  )
}

/** A picture in a file, by how an agent names that; what it says of it, or the name, while no such file is there. */
function FilePicture({ mention, says }: { mention: FileMention; says: string }) {
  const { id } = useChatSession()
  const file = useNamedFile(id, mention.path)
  if (file === null) return says === '' ? <code>{mention.path}</code> : says
  if (isPictureFile(file)) return <WrittenPicture file={file} says={says} />
  return (
    <FileLink file={file} mention={mention}>
      {says === '' ? undefined : says}
    </FileLink>
  )
}

/** A picture: the one in a file of this computer, or a link to any other, so that nothing loads by itself. */
function Picture({ element }: { element: Element }) {
  const src = element.getAttribute('src') ?? ''
  const says = element.getAttribute('alt') ?? ''
  const address = browserLink(src)
  if (address !== null) {
    const text = says === '' ? src : says
    return (
      <PageLink address={address} text={text}>
        {text}
      </PageLink>
    )
  }
  const mention = linkedFile(src)
  return mention === null ? says : <FilePicture mention={mention} says={says} />
}

/** The box of a task, with a tick in it once that is done, and a dot while it is being done, which is `mixed`. */
export function TaskBox({
  checked,
  className,
}: {
  checked: boolean | 'mixed'
  className?: string
}) {
  return (
    <span
      className={cn('chat-task', className)}
      role="checkbox"
      aria-checked={checked}
      aria-disabled
    >
      {checked === true && <Icon icon={Tick02Icon} strokeWidth={3} />}
    </span>
  )
}

/** A table by itself (see `WrittenTable`), whose columns are no narrower than what is in them can be read in. */
export function Table({ element, place = {} }: { element: Element; place?: Place }) {
  const widths = useMemo(() => columnWidths(cellsOf(element)), [element])
  return (
    <table>
      <colgroup>
        {widths.map((width, index) => (
          <col key={index} style={{ minWidth: `calc(${width}em + 1.25 * var(--content-rem))` }} />
        ))}
      </colgroup>
      {childrenOf(element, place)}
    </table>
  )
}

/** An element of Markdown (see `markdownHtml`), as the chat shows it. */
function Shown({ element, place }: { element: Element; place: Place }): ReactNode {
  const { localName: name } = element
  switch (name) {
    case 'a':
      return <Link element={element} end={place.end} />
    case 'code':
      return <InlineCode text={element.textContent} />
    case 'pre': {
      const [, says = ''] = /^language-(.+)$/.exec(element.firstElementChild?.className ?? '') ?? []
      return <CodeBlock says={says} code={element.textContent} writing={place.writing === true} />
    }
    case 'img':
      return place.inLink === true ? element.getAttribute('alt') : <Picture element={element} />
    case 'table':
      return (
        <WrittenTable table={element}>
          <Table element={element} place={place} />
        </WrittenTable>
      )
    case 'input':
      return <TaskBox checked={element.hasAttribute('checked')} />
    case 'br':
    case 'hr':
      return createElement(name)
    case 'p': {
      const shown = childrenOf(element, place)
      if (element.querySelector('img') === null) {
        return createElement(name, attributesOf(element), ...shown)
      }
      const isWords = element.textContent.trim() !== ''
      // A paragraph of HTML holds no picture that has words of its own under it.
      return createElement(
        'div',
        { className: cn('chat-p', !isWords && 'flex flex-wrap gap-2') },
        ...shown,
      )
    }
    case 'blockquote': {
      const kind = CALLOUTS.find((each) => each === element.getAttribute('data-callout'))
      const quoted = childrenOf(element, place)
      return kind === undefined ? (
        <blockquote>{quoted}</blockquote>
      ) : (
        <Callout kind={kind}>{quoted}</Callout>
      )
    }
    default:
      return createElement(name, attributesOf(element), ...childrenOf(element, place))
  }
}

/** The attributes of an element that say how it shows: Markdown's, and those of `planChanges`. */
const KEPT = ['start', 'align', 'value', 'data-same', 'data-gone', 'data-gap']

function attributesOf(element: Element): Record<string, string> {
  const kept = KEPT.flatMap((name) => {
    const value = element.getAttribute(name)
    return value === null ? [] : [[name, value]]
  })
  return Object.fromEntries(kept)
}

/** The element of `parent` that its text ends in: of a row, the last cell that has some, as those that are still to come are there too. */
function endOf(parent: Element): Element | null {
  const last = parent.lastElementChild
  if (parent.localName !== 'tr') return last
  return [...parent.children].findLast(({ textContent }) => textContent !== '') ?? last
}

/** What is in an element of Markdown. */
function childrenOf(parent: Element, { end, writing, inLink }: Place): ReactNode[] {
  const last = endOf(parent)
  const goesOn = last?.matches(GOES_ON) === true
  const shown = [...parent.childNodes].flatMap((node, index): ReactNode[] => {
    if (node instanceof Element) {
      const isLast = node === last
      const place = { inLink, end: goesOn && isLast ? end : undefined, writing: writing && isLast }
      return [<Shown key={index} element={node} place={place} />]
    }
    let text = node.textContent ?? ''
    if (parent.matches(HOLDS_ELEMENTS) && text.trim() === '') return []
    // The box of a task keeps what comes after it at its own distance.
    if (node.previousSibling instanceof HTMLInputElement) text = text.trimStart()
    return inLink === true ? [text] : [<Words key={index} text={text} />]
  })
  // A caret has no place in code whose last line is ended.
  if (end !== undefined && !goesOn && last?.matches('pre, hr') !== true) {
    shown.push(<Fragment key="end">{end}</Fragment>)
  }
  return shown
}

/** Text, in which files can be named. */
function Words({ text }: { text: string }): ReactNode {
  const parts = useMemo(() => withMentions(text), [text])
  return parts.map((part, index) =>
    typeof part === 'string' ? (
      part
    ) : (
      <NamedFile key={index} mention={part} otherwise={`${part.path}${part.place}`} />
    ),
  )
}

/**
 * One block of a Markdown text, by its HTML: only the last one changes while
 * an agent writes. The caret at its end, if it has one, starts its blinking
 * anew, so that it stays lit until no more text comes.
 */
const Block = memo(function Block({ html, writing }: { html: string; writing: boolean }) {
  const [element] = useMemo(() => elementsOf(html), [html])
  const end = writing ? <span key={html.length} className="chat-caret" /> : undefined
  return element === undefined ? null : <Shown element={element} place={{ end, writing }} />
})

/** What stands before a line of Markdown so that it starts no block, such as a list, and is taken out again. */
const NO_BLOCK = '\u00a0'

/** A line of what an agent writes, in Markdown, to go among other text. */
export const ProseLine = memo(function ProseLine({ text }: { text: string }) {
  const [element] = useMemo(() => {
    const html = markdownHtml(NO_BLOCK + text.trim().replace(/\s+/g, ' '))
    return elementsOf(html.replace(NO_BLOCK, ''))
  }, [text])
  return element === undefined ? null : childrenOf(element, {})
})

interface ProseProps {
  /** Whether more of it comes, which a caret at its end says. */
  writing?: boolean
  className?: string
}

/** What an agent writes, in Markdown. */
export const Prose = memo(function Prose({ text, ...props }: ProseProps & { text: string }) {
  const blocks = useMemo(
    () => elementsOf(markdownHtml(text)).map((element) => element.outerHTML),
    [text],
  )
  return <ProseBlocks blocks={blocks} {...props} />
})

/** What is in Markdown, by the HTML of its blocks. */
export function ProseBlocks({
  blocks,
  writing = false,
  className,
}: ProseProps & { blocks: readonly string[] }) {
  return (
    <div
      className={cn('chat-prose', className)}
      data-user-text=""
      data-chat-quote=""
      data-testid="chat-prose"
    >
      {blocks.map((html, index) => (
        <Block key={index} html={html} writing={writing && index === blocks.length - 1} />
      ))}
      {writing && blocks.length === 0 && <span className="chat-caret" />}
    </div>
  )
}
