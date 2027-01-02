// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { codexConversationRows } from '../../../shared/codex-conversation'
import { EMPTY_CHAT_VIEW, type ChatViewRow } from '../../../shared/chat-view'
import type { UiSession } from '../../store/app-store'
import {
  useChatViews,
  type ChatView as ChatViewState,
  type Rewind,
} from '../../store/chat-view-store'
import { ChatView } from './chat-view'
import { takesOwnClick } from './composer'

const { api, toastError } = vi.hoisted(() => {
  const error = vi.fn<(message: unknown) => void>()
  const known = {
    primaryModifier: 'ctrl',
    testHooks: false,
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

/** A Claude TodoWrite call with its result. */
function claudeTodo(id: string, todos: { content: string; status: string }[]): ChatViewRow[] {
  return [
    {
      id: `${id}-use`,
      role: 'assistant',
      text: '',
      uses: [{ id, name: 'TodoWrite', input: { todos } }],
    },
    {
      id: `${id}-res`,
      role: 'user',
      text: '',
      results: [{ id, text: '', isError: false }],
    },
  ]
}

/** Six tasks whose one being done is at `nowAt`, the rest done before it and pending after. */
function stepsOf(nowAt: number) {
  return Array.from({ length: 6 }, (_, index) => ({
    content: `Step ${index + 1}`,
    status: index < nowAt ? 'completed' : index === nowAt ? 'in_progress' : 'pending',
  }))
}

/** A chat of one session with a single task of its list in progress. */
function viewWithTask(id: string, text: string): ChatViewState {
  return chat([
    user('u1', 'Go'),
    ...claudeTodo(`${id}-t`, [{ content: text, status: 'in_progress' }]),
  ])
}

/** A Codex turn with a todo list. */
function codexTodos(steps: { step: string; status: string }[]): ChatViewRow[] {
  return codexConversationRows([
    {
      id: 'u1',
      status: 'completed',
      items: [
        { type: 'userMessage', id: 'm1', content: [{ type: 'text', text: 'Go' }] },
        { type: 'todoList', id: 'p1', steps },
      ],
    },
  ])
}

function show(id: string, view: ChatViewState): void {
  useChatViews.setState({ views: { [id]: view } })
}

function open(id: string, view: ChatViewState, focused = true) {
  show(id, view)
  const result = render(<ChatView session={session(id)} focused={focused} />)
  return { ...result, id }
}

function toggle(scope: HTMLElement = document.body): HTMLButtonElement {
  return within(scope).getByTestId('chat-live-tasks-toggle') as HTMLButtonElement
}

function list(): HTMLElement | null {
  return screen.queryByTestId('chat-live-tasks-list')
}

function countText(): string {
  return screen.getByTestId('chat-live-tasks-count').textContent ?? ''
}

function currentText(): string {
  return screen.getByTestId('chat-live-tasks-current').textContent ?? ''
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
  useChatViews.setState({ views: {}, rewinds: {} })
})

afterEach(() => {
  cleanup()
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
  useChatViews.setState({ views: {}, rewinds: {} })
})

describe('the docked task list', () => {
  it('sits above the message box collapsed, for Claude TodoWrite and Codex todoList', () => {
    open(
      'tasks-render-claude',
      chat([
        user('u1', 'Do it'),
        ...claudeTodo('t1', [
          { content: 'Inspect `chat-find.ts` **scroll**', status: 'in_progress' },
          { content: 'Write tests', status: 'pending' },
          { content: 'Report', status: 'completed' },
        ]),
      ]),
    )
    const card = screen.getByTestId('chat-live-tasks')
    expect(card.dataset.state).toBe('active')
    expect(card.className).toContain('mb-2')
    const dock = document.querySelector('[data-chat-composer]')!
    expect(card.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(toggle().getAttribute('aria-label')).toBe('Show task list')
    expect(toggle().getAttribute('aria-description')).toBe(
      '1 of 3 tasks completed. Inspect chat-find.ts scroll',
    )
    expect(toggle().className).toContain('rounded-xl')
    expect(currentText()).toBe('Inspect chat-find.ts scroll')
    expect(countText()).toBe('1/3')
    expect(screen.getByTestId('chat-live-tasks-count').getAttribute('aria-label')).toBe(
      '1 of 3 tasks completed',
    )
    expect(list()).toBeNull()
    const bar = screen.getByTestId('chat-live-tasks-bar')
    expect([...bar.children].map((segment) => (segment as HTMLElement).dataset.status)).toEqual([
      'now',
      'open',
      'done',
    ])
    cleanup()

    open(
      'tasks-render-codex',
      chat(
        codexTodos([
          { step: 'Look', status: 'completed' },
          { step: 'Change', status: 'inProgress' },
        ]),
        { tool: 'codex' },
      ),
    )
    expect(currentText()).toBe('Change')
    expect(countText()).toBe('1/2')
    expect([...screen.getByTestId('chat-live-tasks-bar').children]).toHaveLength(2)
  })

  it('opens on click with inline Markdown and dropped styling, and leaves the composer focus alone', async () => {
    open(
      'tasks-toggle',
      chat([
        user('u1', 'Do it'),
        ...claudeTodo('t1', [
          { content: 'Fix `chat-find.ts` **scroll**', status: 'in_progress' },
          { content: 'Ship it', status: 'pending' },
          { content: 'Read the code', status: 'completed' },
          { content: 'Old plan', status: 'cancelled' },
        ]),
      ]),
    )
    const card = screen.getByTestId('chat-live-tasks')
    const field = document.querySelector('[data-chat-field]') as HTMLElement
    field.focus()
    expect(document.activeElement).toBe(field)
    // The header keeps the keyboard in the composer.
    expect(fireEvent.mouseDown(toggle())).toBe(false)
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(toggle().getAttribute('aria-label')).toBe('Hide task list')
    expect(toggle().className).toContain('rounded-t-xl')
    const box = list()!
    expect(within(box).getByText('Ship it')).toBeTruthy()
    expect(box.querySelector('code')?.textContent).toBe('chat-find.ts')
    expect(box.querySelector('strong')?.textContent).toBe('scroll')
    expect(document.activeElement).toBe(field)

    const nowRow = box.querySelector('li[data-status="now"]')!
    expect(nowRow.getAttribute('aria-current')).toBe('step')
    expect(nowRow.querySelector('.sr-only')?.textContent).toBe('In progress: ')
    expect(nowRow.querySelector('.chat-task')?.getAttribute('aria-checked')).toBe('mixed')
    expect(nowRow.querySelector('[data-user-text]')?.className).toContain('chat-prose')
    expect(nowRow.querySelector('[data-user-text]')?.className).toContain('tool-prose')
    expect(nowRow.querySelector('code')?.textContent).toBe('chat-find.ts')
    expect(nowRow.querySelector('strong')?.textContent).toBe('scroll')
    expect(
      box.querySelector('li[data-status="done"] .chat-task')?.getAttribute('aria-checked'),
    ).toBe('true')
    expect(
      box.querySelector('li[data-status="open"] .chat-task')?.getAttribute('aria-checked'),
    ).toBe('false')
    const dropped = box.querySelector('li[data-status="dropped"]')!
    expect(dropped.querySelector('.chat-task')).toBeNull()
    expect(dropped.querySelector('[data-user-text]')?.className).toContain('line-through')
    expect(within(dropped as HTMLElement).getByText('Old plan')).toBeTruthy()

    // A click inside the card is its own, so the page does not bounce focus to the composer.
    expect(takesOwnClick(card)).toBe(true)
    expect(takesOwnClick(within(box).getByText('Ship it'))).toBe(true)
    field.blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.click(within(box).getByText('Ship it'))
    expect(document.activeElement).toBe(document.body)

    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    await waitFor(() => expect(list()).toBeNull())
  })

  it('opens framed around the current step, matching the Todos card', () => {
    const todos = Array.from({ length: 8 }, (_, index) => ({
      content: `Step ${index + 1}`,
      status: index < 4 ? 'completed' : index === 4 ? 'in_progress' : 'pending',
    }))
    open('tasks-initial-target', chat([user('u1', 'Go'), ...claudeTodo('t1', todos)]))
    fireEvent.click(toggle())
    const rows = [...list()!.querySelectorAll('li')]
    expect(rows).toHaveLength(8)
    const marked = rows.filter((row) => row.className.includes('scroll-initial-target'))
    expect(marked).toEqual([rows[2]])
  })

  it('brings the current step into view when it moves forward or backward, but not on session switch', async () => {
    const id = 'tasks-follow-now'
    const other = 'tasks-follow-other'
    useChatViews.setState({
      views: {
        [id]: chat([user('u1', 'Go'), ...claudeTodo('t1', stepsOf(2))]),
        [other]: chat([user('u1', 'Go'), ...claudeTodo('o1', stepsOf(4))]),
      },
    })
    const view = render(<ChatView session={session(id)} focused />)
    fireEvent.click(toggle())
    const box = list()!
    Object.defineProperty(box, 'scrollHeight', { value: 400, configurable: true })
    Object.defineProperty(box, 'clientHeight', { value: 160, configurable: true })
    const scrolled = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>()
    Element.prototype.scrollIntoView = scrolled
    const setRows = (rows: ChatViewRow[]) =>
      act(() => {
        const current = useChatViews.getState().views[id]!
        useChatViews.setState({
          views: {
            ...useChatViews.getState().views,
            [id]: { ...current, content: { ...current.content, rows } },
          },
        })
      })
    setRows([user('u1', 'Go'), ...claudeTodo('t2', stepsOf(3))])
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(1))
    expect(scrolled).toHaveBeenLastCalledWith({ block: 'nearest' })
    expect(scrolled.mock.contexts.at(-1)).toBe(box.querySelector('li[aria-current="step"]'))
    expect(box.querySelector('li[aria-current="step"] [data-user-text]')?.textContent).toBe(
      'Step 4',
    )

    // Moving backward (e.g. a rewind or a fresh shorter list) scrolls the new active step into view too.
    setRows([user('u1', 'Go'), ...claudeTodo('t3', stepsOf(1))])
    await waitFor(() => expect(scrolled).toHaveBeenCalledTimes(2))
    expect(box.querySelector('li[aria-current="step"] [data-user-text]')?.textContent).toBe(
      'Step 2',
    )

    // Open the second session once so its remembered state is open, then switch in place.
    view.rerender(<ChatView session={session(other)} focused />)
    fireEvent.click(toggle())
    scrolled.mockClear()
    view.rerender(<ChatView session={session(id)} focused />)
    view.rerender(<ChatView session={session(other)} focused />)
    expect(scrolled).not.toHaveBeenCalled()
  })

  it('remembers open state per session across remounts and split panes', async () => {
    const a = 'tasks-memory-a'
    const b = 'tasks-memory-b'

    const first = open(a, viewWithTask(a, 'Alpha step'))
    fireEvent.click(toggle())
    expect(list()).not.toBeNull()
    first.unmount()

    useChatViews.setState({
      views: { [a]: viewWithTask(a, 'Alpha step'), [b]: viewWithTask(b, 'Beta step') },
    })
    const second = render(<ChatView session={session(a)} focused />)
    expect(within(second.container).getByTestId('chat-live-tasks-list')).toBeTruthy()
    second.unmount()

    const panes = render(
      <>
        <ChatView session={session(a)} focused />
        <ChatView session={session(b)} focused={false} />
      </>,
    )
    const [paneA, paneB] = screen.getAllByTestId('chat-view') as [HTMLElement, HTMLElement]
    expect(within(paneA).getByTestId('chat-live-tasks-list')).toBeTruthy()
    expect(within(paneB).queryByTestId('chat-live-tasks-list')).toBeNull()
    fireEvent.click(toggle(paneB))
    expect(within(paneB).getByTestId('chat-live-tasks-list')).toBeTruthy()
    expect(within(paneA).getByTestId('chat-live-tasks-list')).toBeTruthy()
    expect(panes.container.querySelectorAll('[data-chat-tasks]')).toHaveLength(2)
  })

  it('falls back to one continuous bar for more than thirty active items', () => {
    const many = Array.from({ length: 31 }, (_, index) => ({
      content: `Step ${index + 1}`,
      status: index < 15 ? 'completed' : 'pending',
    }))
    open('tasks-many', chat([user('u1', 'Go'), ...claudeTodo('t1', many)]))
    const bar = screen.getByTestId('chat-live-tasks-bar')
    expect(bar.children).toHaveLength(1)
    const fill = bar.firstElementChild as HTMLElement
    expect(parseFloat(fill.style.width)).toBeCloseTo((15 / 31) * 100, 3)
    expect(countText()).toBe('15/31')
    cleanup()

    const thirty = many.slice(0, 30)
    open('tasks-thirty', chat([user('u1', 'Go'), ...claudeTodo('t1', thirty)]))
    expect(screen.getByTestId('chat-live-tasks-bar').children).toHaveLength(30)
  })

  it('stays above the message box with queued follow-ups', () => {
    open(
      'tasks-waiting',
      chat(
        [user('u1', 'Go'), ...claudeTodo('t1', [{ content: 'Look', status: 'in_progress' }])],
        {},
        { queued: ['One more thing'], retractable: 0 },
      ),
    )
    const card = screen.getByTestId('chat-live-tasks')
    const waiting = screen.getByTestId('chat-waiting')
    const dock = document.querySelector('[data-chat-composer]')!
    expect(card.contains(waiting)).toBe(false)
    expect(card.compareDocumentPosition(waiting) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(dock.contains(waiting)).toBe(true)
    expect(card.compareDocumentPosition(dock) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('follows a rewind back through snapshots and comes back when it is undone', () => {
    const id = 'tasks-rewind'
    const rows: ChatViewRow[] = [
      user('u1', 'First'),
      ...claudeTodo('t1', [
        { content: 'Alpha', status: 'completed' },
        { content: 'Beta', status: 'in_progress' },
      ]),
      user('u2', 'Second'),
      ...claudeTodo('t2', [
        { content: 'Alpha', status: 'completed' },
        { content: 'Beta', status: 'completed' },
        { content: 'Gamma', status: 'in_progress' },
      ]),
    ]
    open(id, chat(rows))
    expect(countText()).toBe('2/3')
    expect(currentText()).toBe('Gamma')

    const rewindTo = (message: string) =>
      act(() => {
        useChatViews.setState({
          rewinds: {
            [id]: { id: message, text: 'Second', draft: '', last: 'u2' } as Rewind,
          },
        })
      })
    rewindTo('u2')
    expect(countText()).toBe('1/2')
    expect(currentText()).toBe('Beta')
    rewindTo('u1')
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()

    act(() => {
      useChatViews.setState({ rewinds: {} })
    })
    expect(countText()).toBe('2/3')
    expect(currentText()).toBe('Gamma')
  })

  it('keeps a completed list until the next turn starts, then hides it', () => {
    const id = 'tasks-completed'
    const rows: ChatViewRow[] = [
      user('u1', 'Go'),
      ...claudeTodo('t1', [
        { content: 'Alpha', status: 'completed' },
        { content: 'Beta', status: 'completed' },
      ]),
    ]
    open(id, chat(rows))
    const card = screen.getByTestId('chat-live-tasks')
    expect(card.dataset.state).toBe('done')
    expect(countText()).toBe('2/2')
    expect(currentText()).toBe('All tasks completed')

    // A message on its way that the agent does not wait for starts the next turn already.
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: { [id]: { ...current, sending: [{ id: 1, text: 'Next', waits: false }] } },
      })
    })
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()

    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: {
          [id]: {
            ...current,
            sending: [],
            content: {
              ...current.content,
              rows: [...(current.content.rows ?? []), user('u2', 'Next')],
            },
          },
        },
      })
    })
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()
  })

  it('hides an unfinished list after three turns, and when cleared or fully dropped', () => {
    const id = 'tasks-stale'
    const rows: ChatViewRow[] = [
      user('u1', 'Go'),
      ...claudeTodo('t1', [{ content: 'Alpha', status: 'in_progress' }]),
    ]
    open(id, chat(rows))
    expect(screen.getByTestId('chat-live-tasks')).toBeTruthy()
    const append = (row: ChatViewRow) =>
      act(() => {
        const current = useChatViews.getState().views[id]!
        useChatViews.setState({
          views: {
            [id]: {
              ...current,
              content: { ...current.content, rows: [...(current.content.rows ?? []), row] },
            },
          },
        })
      })
    append(user('u2', 'Second'))
    expect(screen.getByTestId('chat-live-tasks')).toBeTruthy()
    append(user('u3', 'Third'))
    expect(screen.getByTestId('chat-live-tasks')).toBeTruthy()
    append(user('u4', 'Fourth'))
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()
    cleanup()

    open(
      'tasks-cleared',
      chat([
        user('u1', 'Go'),
        ...claudeTodo('t0', [{ content: 'Alpha', status: 'in_progress' }]),
        ...claudeTodo('t1', []),
      ]),
    )
    // A completed TodoWrite with no todos left cleared the list it had before.
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()
    cleanup()

    open(
      'tasks-dropped',
      chat([user('u1', 'Go'), ...claudeTodo('t1', [{ content: 'Gone', status: 'cancelled' }])]),
    )
    expect(screen.queryByTestId('chat-live-tasks')).toBeNull()
  })

  it('is not counted by the find bar, which still counts the task text in Steps', async () => {
    open(
      'tasks-find',
      chat([
        user('u1', 'Please start'),
        ...claudeTodo('t1', [
          { content: 'Read the **needle** file', status: 'completed' },
          { content: 'Fix the needle bug', status: 'in_progress' },
        ]),
      ]),
    )
    fireEvent.click(toggle())
    expect(list()).not.toBeNull()
    const view = screen.getByTestId('chat-view')
    fireEvent.keyDown(view, { key: 'f', ctrlKey: true })
    const input = screen.getByTestId('chat-find-input') as HTMLInputElement
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    // The card holds the headline and both tasks, but find only counts what Steps has: one match
    // in its line at the top, which is highlighted, and two folded away under it.
    await waitFor(() => expect(screen.getByTestId('chat-find-count').textContent).toBe('1/3'))
    expect(highlightRanges('chat-find')).toHaveLength(0)
    expect(highlightRanges('chat-find-current')).toHaveLength(1)
  })
})
