// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import DOMPurify from 'dompurify'
import * as pele from 'pele/lazy'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_CHAT_VIEW, type ChatViewRow } from '../../../shared/chat-view'
import { setMermaidLoaderForTests, type MermaidEngine } from '../../lib/mermaid'
import type { UiSession } from '../../store/app-store'
import { useChatViews, type ChatView as ChatViewState } from '../../store/chat-view-store'
import { usePictureSizes } from '../../store/picture-sizes'
import { ChatView } from './chat-view'

const { api, toastError, saveFile, writeClipboardText } = vi.hoisted(() => {
  const error = vi.fn<(message: unknown) => void>()
  const save = vi.fn<(name: string, bytes: Uint8Array) => Promise<void>>(async () => {})
  const copy = vi.fn<(text: string) => void>()
  const known = {
    platform: 'linux',
    primaryModifier: 'ctrl',
    testHooks: false,
    saveFile: save,
    writeClipboardText: copy,
    writeClipboardPicture: vi.fn<(png: Uint8Array) => Promise<void>>(async () => {}),
    stopChatView: vi.fn<(sessionId: string) => Promise<string>>(async () => ''),
    answerChatView: vi.fn<(sessionId: string, askId: number, answer: unknown) => void>(),
    openChatView: vi.fn<(sessionId: string, rows: number) => void>(),
    closeChatView: vi.fn<(sessionId: string) => void>(),
    getChatViewDraft: vi.fn<() => Promise<null>>(async () => null),
    setChatViewDraft: vi.fn<() => Promise<boolean>>(async () => true),
    listFiles: vi.fn<() => Promise<{ files: []; changed: [] }>>(async () => ({
      files: [],
      changed: [],
    })),
    findNamedFiles: vi.fn<(_: string, names: readonly string[]) => Promise<null[]>>(
      async (_sessionId, names) => names.map(() => null),
    ),
    listChatViewCommands: vi.fn<() => Promise<[]>>(async () => []),
    getSystemMemory: vi.fn<() => Promise<{ used: number; total: number }>>(async () => ({
      used: 1,
      total: 10,
    })),
    getInfoBarReport: vi.fn<() => Promise<null>>(async () => null),
    pathForFile: () => '',
    droppedPathQuoting: 'posix',
  }
  return {
    api: new Proxy(known, {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver)
        if (typeof prop === 'string' && prop.startsWith('on')) return () => () => {}
        return () => {}
      },
    }),
    toastError: error,
    saveFile: save,
    writeClipboardText: copy,
  }
})

vi.mock('../../lib/api', () => ({ api }))
vi.mock('../../lib/toast', () => ({
  toast: {
    error: toastError,
    info: vi.fn<() => void>(),
    success: vi.fn<() => void>(),
    warning: vi.fn<() => void>(),
    dismiss: vi.fn<() => void>(),
  },
}))

class FakeHighlight {
  readonly ranges: Range[]
  priority = 0
  constructor(...ranges: Range[]) {
    this.ranges = ranges
  }
}

let highlights: Map<string, FakeHighlight>

function highlightRanges(name: string): Range[] {
  return highlights.get(name)?.ranges ?? []
}

let createdUrls: string[]
let createObjectURL: ReturnType<typeof vi.fn<(blob: Blob) => string>>
let revokeObjectURL: ReturnType<typeof vi.fn<(url: string) => void>>

function session(id: string): UiSession {
  return {
    id,
    projectRoot: '/work',
    worktreePath: null,
    savedSessionId: null,
    toolId: 'claude',
    agentId: null,
    providerId: null,
    issueId: null,
    status: 'running',
    exit: null,
    title: 'Session',
    program: null,
    workingSince: null,
    attention: null,
    turns: [],
    failure: null,
  } as unknown as UiSession
}

function chat(
  rows: ChatViewRow[],
  rest: Partial<ChatViewState> = {},
  content: Partial<ChatViewState['content']> = {},
): ChatViewState {
  return {
    tool: 'claude',
    starting: null,
    railClosingAt: null,
    content: { ...EMPTY_CHAT_VIEW, rows, ...content },
    rows: 400,
    sending: [],
    retracted: [],
    added: [],
    said: [],
    answered: null,
    replaced: null,
    ...rest,
  }
}

const user = (id: string, text: string): ChatViewRow => ({ id, role: 'user', text })
const prose = (id: string, text: string): ChatViewRow => ({ id, role: 'assistant', text })

const fence = (source: string): string => `\`\`\`mermaid\n${source}\n\`\`\``
const FLOW = 'flowchart LR\n  A[Start] --> B[End]'
const NAMED = 'flowchart LR\n  A[needle] --> B[End]'

function show(id: string, view: ChatViewState): void {
  useChatViews.setState({ views: { [id]: view } })
}

function open(id: string, view: ChatViewState, focused = true) {
  show(id, view)
  const result = render(<ChatView session={session(id)} focused={focused} />)
  return { ...result, id }
}

function mermaidCards(): HTMLElement[] {
  return screen.queryAllByTestId('chat-mermaid-block')
}

function buttonOf(card: HTMLElement, testId: string): HTMLButtonElement {
  return within(card).getByTestId(testId) as HTMLButtonElement
}

function openFind(container: HTMLElement): HTMLInputElement {
  fireEvent.keyDown(container, { key: 'f', ctrlKey: true })
  return screen.getByTestId('chat-find-input') as HTMLInputElement
}

function countText(): string {
  return screen.getByTestId('chat-find-count').textContent ?? ''
}

beforeEach(() => {
  const rect = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    top: 0,
    left: 0,
    bottom: 0,
    right: 0,
    toJSON: () => ({}),
  }
  const rects = () => [rect] as unknown as DOMRectList
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  Element.prototype.getClientRects = rects
  Element.prototype.getBoundingClientRect = () => rect as DOMRect
  Range.prototype.getClientRects = rects
  Range.prototype.getBoundingClientRect = () => rect as DOMRect
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }))
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  )
  highlights = new Map()
  vi.stubGlobal('Highlight', FakeHighlight)
  vi.stubGlobal(
    'KeyframeEffect',
    class {
      target: Element | null = null
    },
  )
  Object.defineProperty(CSS, 'highlights', {
    value: highlights,
    configurable: true,
    writable: true,
  })
  createdUrls = []
  createObjectURL = vi.fn<(blob: Blob) => string>((blob) => {
    void blob
    const url = `blob:diagram-${createdUrls.length + 1}`
    createdUrls.push(url)
    return url
  })
  revokeObjectURL = vi.fn<(url: string) => void>()
  Object.defineProperty(URL, 'createObjectURL', {
    value: createObjectURL,
    configurable: true,
    writable: true,
  })
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: revokeObjectURL,
    configurable: true,
    writable: true,
  })
  saveFile.mockReset()
  saveFile.mockImplementation(async () => {})
  writeClipboardText.mockClear()
  toastError.mockClear()
  useChatViews.setState({ views: {}, rewinds: {} })
  usePictureSizes.setState({})
})

afterEach(() => {
  cleanup()
  setMermaidLoaderForTests(null)
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
  useChatViews.setState({ views: {}, rewinds: {} })
})

describe('MermaidBlock', () => {
  it('streams as source while the agent writes, then renders the diagram once complete', async () => {
    const id = 'mermaid-stream'
    const answer = { id: 1, text: fence(FLOW) }
    open(id, chat([user('u1', 'draw a flow')], {}, { answer }))
    expect(screen.queryByTestId('chat-mermaid-block')).toBeNull()
    expect(screen.getAllByTestId('chat-code-block').length).toBeGreaterThan(0)
    expect(document.querySelector('svg.pele')).toBeNull()
    // The answer joins the rows once complete.
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: {
          [id]: {
            ...current,
            content: {
              ...current.content,
              rows: [...(current.content.rows ?? []), prose('a1', fence(FLOW))],
              answer: null,
            },
          },
        },
      })
    })
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    expect(card.getAttribute('data-view')).toBe('diagram')
    expect(card.hasAttribute('data-find-mermaid')).toBe(true)
    expect(card.querySelector('[data-mermaid-svg] svg')).not.toBeNull()
    expect(card.querySelector('[data-find-mermaid-source]')?.textContent).toBe(FLOW)
    expect(within(card).getByText('Mermaid')).toBeTruthy()
    expect(buttonOf(card, 'chat-mermaid-enlarge')).toBeTruthy()
    expect(buttonOf(card, 'chat-mermaid-download')).toBeTruthy()
    expect(buttonOf(card, 'chat-mermaid-toggle')).toBeTruthy()
    expect(within(card).queryByTestId('chat-wrap')).toBeNull()
    expect(card.getAttribute('data-state')).toBeNull()
  })

  it('toggles between Diagram and Source, wraps source, and copies the raw source', async () => {
    const { id } = open('mermaid-toggle', chat([prose('a1', fence(FLOW))]))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    const toggle = buttonOf(card, 'chat-mermaid-toggle')
    expect(toggle.getAttribute('aria-label')).toBe('Show code')
    expect(toggle.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(toggle)
    expect(card.getAttribute('data-view')).toBe('code')
    expect(card.querySelector('svg.pele')).toBeNull()
    expect(card.hasAttribute('data-find-mermaid')).toBe(false)
    expect(card.textContent).toContain('flowchart LR')
    expect(card.textContent).toContain('A[Start] --> B[End]')
    const toggleBack = buttonOf(card, 'chat-mermaid-toggle')
    expect(toggleBack.getAttribute('aria-label')).toBe('Show diagram')
    expect(toggleBack.getAttribute('aria-pressed')).toBe('true')
    const wrap = buttonOf(card, 'chat-wrap')
    expect(wrap.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(wrap)
    expect(buttonOf(card, 'chat-wrap').getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(buttonOf(card, 'chat-mermaid-toggle'))
    expect(card.getAttribute('data-view')).toBe('diagram')
    expect(card.querySelector('svg.pele')).not.toBeNull()
    expect(within(card).queryByTestId('chat-wrap')).toBeNull()

    fireEvent.click(buttonOf(card, 'chat-copy'))
    expect(writeClipboardText).toHaveBeenCalledWith(FLOW)
    expect(id).toBe('mermaid-toggle')
  })

  it('downloads a self-contained SVG and toasts when saving fails', async () => {
    const { id } = open('mermaid-download', chat([prose('a1', fence(FLOW))]))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    await act(async () => {
      fireEvent.click(buttonOf(card, 'chat-mermaid-download'))
    })
    await waitFor(() => expect(saveFile).toHaveBeenCalledTimes(1))
    const [name, bytes] = saveFile.mock.calls[0]!
    expect(name).toBe('Diagram.svg')
    expect(ArrayBuffer.isView(bytes)).toBe(true)
    const xml = new TextDecoder().decode(bytes)
    expect(xml).toContain('<svg')
    expect(xml).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(xml).toContain('width=')
    expect(xml).toContain('height=')
    expect(xml).toContain('<rect')
    expect(xml).toContain('Start')

    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    saveFile.mockRejectedValueOnce(new Error('disk full'))
    await act(async () => {
      fireEvent.click(buttonOf(card, 'chat-mermaid-download'))
    })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not save the diagram.'))
    logged.mockRestore()
    expect(id).toBe('mermaid-download')
  })

  it('enlarges into PictureViewer alone, and revokes blob URLs on replace and unmount', async () => {
    const { unmount } = open('mermaid-large', chat([prose('a1', fence(FLOW))]))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())

    // A click on the diagram itself.
    fireEvent.click(card.querySelector('[data-mermaid-svg] svg')!)
    const viewer = await screen.findByTestId('chat-picture-viewer')
    expect(createObjectURL).toHaveBeenCalledTimes(1)
    expect(createObjectURL.mock.calls[0]![0].type).toBe('image/svg+xml')
    expect(viewer.getAttribute('aria-label')).toBe('Diagram')
    const large = within(viewer).getByTestId('chat-picture-large')
    expect(large.getAttribute('alt')).toBe('Diagram')
    expect(large.getAttribute('src')).toBe(createdUrls[0])
    // No arrows to other pictures of the chat.
    expect(within(viewer).queryByRole('button', { name: 'Previous Image' })).toBeNull()
    expect(within(viewer).queryByRole('button', { name: 'Next Image' })).toBeNull()

    fireEvent.click(within(viewer).getByRole('button', { name: 'Close' }))
    await waitFor(() => expect(screen.queryByTestId('chat-picture-viewer')).toBeNull())
    // Kept alive through the fade-out.
    expect(revokeObjectURL).not.toHaveBeenCalled()

    // The header's Enlarge button opens a fresh URL and revokes the old one.
    fireEvent.click(buttonOf(card, 'chat-mermaid-enlarge'))
    await screen.findByTestId('chat-picture-viewer')
    expect(createObjectURL).toHaveBeenCalledTimes(2)
    expect(revokeObjectURL).toHaveBeenCalledWith(createdUrls[0])
    const second = within(screen.getByTestId('chat-picture-viewer')).getByTestId(
      'chat-picture-large',
    )
    expect(second.getAttribute('src')).toBe(createdUrls[1])

    unmount()
    expect(revokeObjectURL).toHaveBeenCalledWith(createdUrls[1])
  })

  it('falls back to source with a header note on invalid syntax', async () => {
    const broken = 'flowchart LR\n  A --> '
    open('mermaid-invalid', chat([prose('a1', fence(broken))]))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.getAttribute('data-state')).toBe('error'))
    expect(card.getAttribute('data-view')).toBe('code')
    expect(card.textContent).toContain('Mermaid')
    expect(card.textContent).toContain('Could not render diagram')
    expect(card.textContent).toContain('A -->')
    expect(card.querySelector('svg.pele')).toBeNull()
    expect(card.hasAttribute('data-find-mermaid')).toBe(false)
    expect(buttonOf(card, 'chat-wrap')).toBeTruthy()
    expect(buttonOf(card, 'chat-copy')).toBeTruthy()
    expect(within(card).queryByTestId('chat-mermaid-toggle')).toBeNull()
    expect(within(card).queryByTestId('chat-mermaid-enlarge')).toBeNull()
    expect(within(card).queryByTestId('chat-mermaid-download')).toBeNull()
    fireEvent.click(buttonOf(card, 'chat-copy'))
    expect(writeClipboardText).toHaveBeenCalledWith(broken)
  })

  it('gives identical diagrams in the same chat distinct SVG IDs', async () => {
    const titled = 'flowchart LR\n  accTitle: Shared\n  accDescr: Shared too\n  A --> B'
    open('mermaid-ids', chat([prose('a1', fence(titled)), prose('a2', fence(titled))]))
    await waitFor(() => expect(mermaidCards()).toHaveLength(2))
    for (const card of mermaidCards()) {
      await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    }
    const ids = mermaidCards().map((card) =>
      card.querySelector('svg [id$="-title"]')?.getAttribute('id'),
    )
    expect(ids[0]).toBeTruthy()
    expect(ids[1]).toBeTruthy()
    expect(ids[0]).not.toBe(ids[1])
  })

  it('renders inside a Plan card with the nested card style', async () => {
    const plan = `# Plan\n\n${fence(FLOW)}`
    open(
      'mermaid-plan',
      chat([
        user('u1', 'make a plan'),
        {
          id: 'a1',
          role: 'assistant',
          text: '',
          uses: [{ id: 'plan-use', name: 'ExitPlanMode', input: { plan } }],
        },
        {
          id: 'r1',
          role: 'user',
          text: '',
          results: [{ id: 'plan-use', text: '', isError: false, result: { plan } }],
        },
      ]),
    )
    const planCard = screen.getByTestId('chat-plan')
    expect(planCard.hasAttribute('data-open')).toBe(false)
    fireEvent.click(within(planCard).getByTestId('chat-plan-toggle'))
    await waitFor(() => expect(planCard.hasAttribute('data-open')).toBe(true))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    expect(planCard.contains(card)).toBe(true)
    expect(card.className).toContain('tool-command')
    expect(card.className).toContain('[--mermaid-bg:var(--fade)]')
    expect(card.getAttribute('data-view')).toBe('diagram')
  })

  it('shows wrap and copy without a misleading Show code toggle while loading', async () => {
    let finish!: (engine: MermaidEngine) => void
    setMermaidLoaderForTests(
      () =>
        new Promise<MermaidEngine>((resolve) => {
          finish = resolve
        }),
    )
    open('mermaid-loading', chat([prose('a1', fence(FLOW))]))
    const card = await screen.findByTestId('chat-mermaid-block')
    expect(card.getAttribute('data-view')).toBe('code')
    expect(card.hasAttribute('data-find-mermaid-pending')).toBe(true)
    expect(buttonOf(card, 'chat-wrap')).toBeTruthy()
    expect(buttonOf(card, 'chat-copy')).toBeTruthy()
    expect(within(card).queryByTestId('chat-mermaid-toggle')).toBeNull()
    expect(within(card).queryByTestId('chat-mermaid-enlarge')).toBeNull()
    expect(within(card).queryByTestId('chat-mermaid-download')).toBeNull()

    await pele.load('flowchart')
    await act(async () => {
      finish({ pele, purify: DOMPurify })
    })
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    expect(card.getAttribute('data-view')).toBe('diagram')
    expect(card.hasAttribute('data-find-mermaid-pending')).toBe(false)
    expect(buttonOf(card, 'chat-mermaid-toggle')).toBeTruthy()
  })
})

describe('MermaidBlock and FindBar', () => {
  it('counts matches in a visible diagram and flips only the matched card to Source view', async () => {
    open(
      'mermaid-find-visible',
      chat([
        prose('a1', `Intro text\n\n${fence(NAMED)}`),
        prose('a2', `Another\n\n${fence('flowchart LR\n  C[other] --> D')}`),
      ]),
    )
    await waitFor(() => expect(mermaidCards()).toHaveLength(2))
    for (const card of mermaidCards()) {
      await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    }
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))

    // Searching outside a diagram leaves every diagram as it is.
    fireEvent.change(input, { target: { value: 'Intro' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    expect(mermaidCards().every((card) => card.getAttribute('data-view') === 'diagram')).toBe(true)

    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    const [first, second] = mermaidCards()
    await waitFor(() => expect(first!.getAttribute('data-view')).toBe('code'))
    expect(first!.hasAttribute('data-find-mermaid')).toBe(false)
    expect(second!.getAttribute('data-view')).toBe('diagram')
    expect(second!.hasAttribute('data-find-mermaid')).toBe(true)
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
    expect(first!.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(true)
  })

  it('counts and reveals a match in a collapsed Plan diagram', async () => {
    const plan = `# Plan\n\n${fence(NAMED)}`
    open(
      'mermaid-find-plan',
      chat([
        user('u1', 'needle before'),
        {
          id: 'a1',
          role: 'assistant',
          text: '',
          uses: [{ id: 'plan-use', name: 'ExitPlanMode', input: { plan } }],
        },
        {
          id: 'r1',
          role: 'user',
          text: '',
          results: [{ id: 'plan-use', text: '', isError: false, result: { plan } }],
        },
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    const planCard = () => view.querySelector<HTMLElement>('[data-testid="chat-plan"]')!
    expect(planCard().hasAttribute('data-open')).toBe(false)

    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    await waitFor(() => expect(planCard().hasAttribute('data-open')).toBe(true))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.getAttribute('data-view')).toBe('code'))
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
    expect(card.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(true)
  })

  it('highlights the diagram match instead of trailing text in the same message', async () => {
    open('mermaid-find-order', chat([prose('a1', `${fence(NAMED)}\n\nTrailing needle text`)]))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.querySelector('svg.pele')).not.toBeNull())
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))

    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    await waitFor(() => expect(card.getAttribute('data-view')).toBe('code'))
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
    expect(card.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(true)

    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    await waitFor(() =>
      expect(card.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(false),
    )
    expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle')
  })

  it('keeps a collapsed Plan diagram in source view when the chunk loads after reveal', async () => {
    let finish!: (engine: MermaidEngine) => void
    setMermaidLoaderForTests(
      () =>
        new Promise<MermaidEngine>((resolve) => {
          finish = resolve
        }),
    )
    const plan = `# Plan\n\n${fence(NAMED)}`
    open(
      'mermaid-find-plan-pending',
      chat([
        user('u1', 'needle before'),
        {
          id: 'a1',
          role: 'assistant',
          text: '',
          uses: [{ id: 'plan-use', name: 'ExitPlanMode', input: { plan } }],
        },
        {
          id: 'r1',
          role: 'user',
          text: '',
          results: [{ id: 'plan-use', text: '', isError: false, result: { plan } }],
        },
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))

    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    const card = await screen.findByTestId('chat-mermaid-block')
    await waitFor(() => expect(card.hasAttribute('data-find-mermaid-pending')).toBe(false))
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
    expect(card.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(true)

    // Resolving the loader afterward keeps the revealed card in source view and preserves the highlight.
    await pele.load('flowchart')
    await act(async () => {
      finish({ pele, purify: DOMPurify })
    })
    await waitFor(() => expect(within(card).getByTestId('chat-mermaid-toggle')).toBeTruthy())
    expect(card.getAttribute('data-view')).toBe('code')
    expect(card.querySelector('svg.pele')).toBeNull()
    expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle')
    expect(card.contains(highlightRanges('chat-find-current')[0]!.startContainer)).toBe(true)
  })
})
