import './mermaid.css'
import {
  ArrowExpand01Icon,
  Download04Icon,
  Flowchart01Icon,
  SourceCodeIcon,
  TextWrapIcon,
} from '@hugeicons/core-free-icons'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { messages } from '../../../shared/i18n/messages'
import { api } from '../../lib/api'
import { MERMAID_REVEAL_EVENT } from '../../lib/chat-find'
import { mermaidRenderer, standaloneMermaidSvg, useMermaidReady } from '../../lib/mermaid'
import { useMessages } from '../../lib/messages'
import { toast } from '../../lib/toast'
import { cn } from '../../lib/utils'
import { CardButton, CardScroll, CopyButton, PartHead, useOnCard } from './card'
import { useChatSession } from './chat-session'
import { CodeLines, frame, Program, WRITTEN_HEIGHT } from './code-program'

/** Has the user save a diagram's SVG where they like. */
async function saveDiagram(svgXml: string): Promise<void> {
  const { unnamed, couldNotSave } = messages().chatView.diagram
  try {
    await api.saveFile(`${unnamed}.svg`, new TextEncoder().encode(svgXml))
  } catch (error) {
    console.error('Could not save a diagram:', error)
    toast.error(couldNotSave)
  }
}

type View = 'diagram' | 'code'

/**
 * A Mermaid code block of a chat: its source while the agent writes it and
 * while it loads, then its diagram, with a switch to the source, a way to
 * copy it or save it as an SVG, and a click to show it large.
 */
export function MermaidBlock({ text, writing }: { text: string; writing: boolean }) {
  const { chatView, tasks } = useMessages()
  const { showDiagram } = useChatSession()
  const onCard = useOnCard()
  const canvas = useRef<HTMLSpanElement>(null)
  const id = useId()
  const idPrefix = useMemo(() => `mermaid-${id.replace(/[^\w-]/g, '')}`, [id])
  const streamed = writing || text.trim() === ''
  const ready = useMermaidReady(text, !streamed)
  const [view, setView] = useState<View>('diagram')
  const [wraps, setWraps] = useState(false)
  const [loadFailure, setLoadFailure] = useState<{ text: string; error: unknown } | null>(null)
  const failedToLoad = loadFailure !== null && loadFailure.text === text

  useEffect(() => {
    if (streamed || ready) return
    let alive = true
    mermaidRenderer.load(text).catch((error: unknown) => {
      if (alive) setLoadFailure({ text, error })
    })
    return () => {
      alive = false
    }
  }, [streamed, ready, text])

  /** Switches to the source when find steps onto a match inside the diagram. */
  const listen = useCallback((element: HTMLDivElement | null) => {
    if (element === null) return undefined
    const reveal = () => setView('code')
    element.addEventListener(MERMAID_REVEAL_EVENT, reveal)
    return () => element.removeEventListener(MERMAID_REVEAL_EVENT, reveal)
  }, [])

  const drawn = useMemo(() => {
    if (streamed || !ready) return null
    try {
      return { ok: true as const, value: mermaidRenderer.render(text, idPrefix) }
    } catch (error) {
      return { ok: false as const, error }
    }
  }, [streamed, ready, text, idPrefix])

  if (streamed) {
    return (
      <Program block={{ kind: 'code', text, language: 'mermaid', file: null }} writing={writing} />
    )
  }

  const rendered = drawn?.ok === true ? drawn.value : null
  const failed = drawn !== null ? !drawn.ok : failedToLoad
  const showingDiagram = rendered !== null && view === 'diagram'
  const pendingDiagram = !failed && rendered === null && view === 'diagram'

  const liveSvg = () => canvas.current?.querySelector<SVGSVGElement>('svg') ?? null
  const enlarge = () => {
    const svg = liveSvg()
    if (svg !== null) showDiagram(standaloneMermaidSvg(svg))
  }
  const download = () => {
    const svg = liveSvg()
    if (svg !== null) void saveDiagram(standaloneMermaidSvg(svg))
  }
  const toggle = () => setView(view === 'diagram' ? 'code' : 'diagram')
  const wrapButton = (
    <CardButton
      icon={TextWrapIcon}
      label={tasks.changes.wrap}
      pressed={wraps}
      onClick={() => setWraps(!wraps)}
      testId="chat-wrap"
    />
  )
  const toggleButton = (
    <CardButton
      icon={view === 'diagram' ? SourceCodeIcon : Flowchart01Icon}
      label={view === 'diagram' ? chatView.diagram.showCode : chatView.diagram.showDiagram}
      pressed={view === 'code'}
      onClick={toggle}
      testId="chat-mermaid-toggle"
    />
  )
  let buttons: ReactNode
  if (rendered !== null) {
    buttons = (
      <>
        {showingDiagram ? (
          <>
            <CardButton
              icon={ArrowExpand01Icon}
              label={chatView.diagram.enlarge}
              onClick={enlarge}
              testId="chat-mermaid-enlarge"
            />
            <CardButton
              icon={Download04Icon}
              label={chatView.diagram.downloadSvg}
              onClick={download}
              testId="chat-mermaid-download"
            />
          </>
        ) : (
          wrapButton
        )}
        {toggleButton}
        <CopyButton text={text} />
      </>
    )
  } else {
    buttons = (
      <>
        {wrapButton}
        <CopyButton text={text} />
      </>
    )
  }

  const source = (
    <CodeLines
      text={text}
      language="mermaid"
      wraps={wraps}
      behind={onCard ? 'bg-(--fade)' : undefined}
    />
  )

  return (
    <div
      ref={listen}
      className={cn(frame(onCard), onCard && '[--mermaid-bg:var(--fade)]')}
      data-testid="chat-mermaid-block"
      data-view={showingDiagram ? 'diagram' : 'code'}
      data-state={failed ? 'error' : undefined}
      data-find-mermaid={showingDiagram ? '' : undefined}
      data-find-mermaid-pending={pendingDiagram ? '' : undefined}
    >
      <PartHead
        label={chatView.diagram.title}
        problem={failed ? chatView.diagram.invalid : undefined}
      >
        {buttons}
      </PartHead>
      {showingDiagram && rendered !== null ? (
        <>
          <div
            data-mermaid-svg=""
            data-find-ignore=""
            className="chat-mermaid border-t border-border/60"
          >
            <div className="max-h-[min(28rem,60vh)] overflow-auto px-4 py-3">
              <button
                type="button"
                aria-label={chatView.diagram.enlarge}
                className="mx-auto block w-fit max-w-full cursor-zoom-in rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                onClick={enlarge}
              >
                <span
                  ref={canvas}
                  className="flex justify-center"
                  dangerouslySetInnerHTML={{ __html: rendered.svg }}
                />
              </button>
            </div>
          </div>
          <pre data-find-mermaid-source="" hidden aria-hidden="true">
            {text}
          </pre>
        </>
      ) : onCard ? (
        // The scrollbar is in the room under the lines.
        <div className="overflow-x-scroll pt-1.5">{source}</div>
      ) : (
        <CardScroll className={WRITTEN_HEIGHT}>{source}</CardScroll>
      )}
    </div>
  )
}
