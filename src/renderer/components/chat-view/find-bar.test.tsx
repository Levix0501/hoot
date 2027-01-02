// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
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
const prose = (id: string, text: string): ChatViewRow => ({ id, role: 'assistant', text })

const bashUse = (id: string, command: string, description?: string) => ({
  id,
  name: 'Bash',
  input: description === undefined ? { command } : { command, description },
})
const useRow = (id: string, ...uses: ReturnType<typeof bashUse>[]): ChatViewRow => ({
  id,
  role: 'assistant',
  text: '',
  uses,
})
const resultRow = (
  id: string,
  ...results: { id: string; text: string; isError?: boolean; result?: unknown }[]
): ChatViewRow => ({
  id,
  role: 'user',
  text: '',
  results: results.map((result) => ({
    isError: false,
    ...result,
  })),
})

function show(id: string, view: ChatViewState): void {
  useChatViews.setState({ views: { [id]: view } })
}

function open(id: string, view: ChatViewState, focused = true) {
  show(id, view)
  const result = render(<ChatView session={session(id)} focused={focused} />)
  return { ...result, id }
}

function findInput(): HTMLInputElement {
  return screen.getByTestId('chat-find-input') as HTMLInputElement
}

function selectText(element: Element, text: string): void {
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const at = node.data.indexOf(text)
    if (at === -1) continue
    const range = document.createRange()
    range.setStart(node, at)
    range.setEnd(node, at + text.length)
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(range)
    return
  }
  throw new Error(`No text “${text}” inside the element.`)
}

function openFind(container: HTMLElement): HTMLInputElement {
  fireEvent.keyDown(container, { key: 'f', ctrlKey: true })
  return findInput()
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
  api.stopChatView.mockClear()
  api.answerChatView.mockClear()
  api.openChatView.mockClear()
  toastError.mockClear()
  useChatViews.setState({ views: {}, rewinds: {} })
})

afterEach(() => {
  cleanup()
  window.getSelection()?.removeAllRanges()
  vi.unstubAllGlobals()
  useChatViews.setState({ views: {}, rewinds: {} })
})

describe('find bar shortcuts', () => {
  it('opens with Ctrl+F, focuses the input, and counts matches', async () => {
    const { id } = open(
      'find-open',
      chat([user('u1', 'first needle'), prose('a1', 'second needle')]),
    )
    expect(screen.queryByTestId('chat-find')).toBeNull()
    const view = screen.getByTestId('chat-view')
    fireEvent.keyDown(view, { key: 'f', ctrlKey: true })
    const input = findInput()
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(screen.getByTestId('chat-find-count').textContent).toBe('1/2'))
    expect(highlightRanges('chat-find')).toHaveLength(1)
    expect(highlightRanges('chat-find-current')).toHaveLength(1)
    expect(id).toBe('find-open')
  })

  it('leaves a pane that is not focused alone', async () => {
    useChatViews.setState({
      views: {
        'find-pane-a': chat([user('u1', 'needle one'), user('u2', 'other one')]),
        'find-pane-b': chat([user('u1', 'needle two'), user('u2', 'other two')]),
      },
    })
    const result = render(
      <>
        <ChatView session={session('find-pane-a')} focused />
        <ChatView session={session('find-pane-b')} focused={false} />
      </>,
    )
    const panes = screen.getAllByTestId('chat-view')
    const [paneA, paneB] = panes as [HTMLElement, HTMLElement]
    fireEvent.keyDown(paneB, { key: 'f', ctrlKey: true })
    expect(within(paneB).queryByTestId('chat-find')).toBeNull()
    fireEvent.keyDown(paneA, { key: 'f', ctrlKey: true })
    const inputA = within(paneA).getByTestId('chat-find-input') as HTMLInputElement
    await waitFor(() => expect(document.activeElement).toBe(inputA))
    fireEvent.change(inputA, { target: { value: 'needle' } })
    await waitFor(() =>
      expect(within(paneA).getByTestId('chat-find-count').textContent).toBe('1/1'),
    )
    // The other pane opens its own find bar once it has the keyboard, and both highlight their own matches.
    result.rerender(
      <>
        <ChatView session={session('find-pane-a')} focused={false} />
        <ChatView session={session('find-pane-b')} focused />
      </>,
    )
    fireEvent.keyDown(paneB, { key: 'f', ctrlKey: true })
    const inputB = within(paneB).getByTestId('chat-find-input') as HTMLInputElement
    await waitFor(() => expect(document.activeElement).toBe(inputB))
    fireEvent.change(inputB, { target: { value: 'needle' } })
    await waitFor(() =>
      expect(within(paneB).getByTestId('chat-find-count').textContent).toBe('1/1'),
    )
    expect(within(paneA).getByTestId('chat-find-count').textContent).toBe('1/1')
    expect(highlightRanges('chat-find')).toHaveLength(0)
    expect(highlightRanges('chat-find-current')).toHaveLength(2)
    // Ctrl+F in the unfocused pane does not move focus there.
    fireEvent.keyDown(paneA, { key: 'f', ctrlKey: true })
    expect(document.activeElement).toBe(inputB)
  })

  it('fills the find bar from a short selection, and only from one', async () => {
    const { id } = open(
      'find-selection',
      chat([
        user('u1', 'alpha needle beta\nsecond line'),
        user('u2', 'gamma keep delta'),
        user('u3', `long ${'x'.repeat(120)}`),
      ]),
    )
    const first = screen.getByText(/alpha needle beta/)
    selectText(first, 'needle')
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(input.value).toBe('needle')
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 6])
    await waitFor(() => expect(countText()).toBe('1/1'))
    fireEvent.change(input, { target: { value: 'keep' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    // A selection that spans lines is not a find query.
    window.getSelection()!.removeAllRanges()
    selectText(first, 'needle beta\nsecond')
    fireEvent.keyDown(input, { key: 'f', ctrlKey: true })
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(input.value).toBe('keep')
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4])
    // Neither is a selection longer than a short query.
    window.getSelection()!.removeAllRanges()
    const third = screen.getByText(/long x/)
    selectText(third, 'x'.repeat(120))
    fireEvent.keyDown(input, { key: 'f', ctrlKey: true })
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(input.value).toBe('keep')
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 4])
    expect(id).toBe('find-selection')
  })

  it('steps through matches with Enter and the next buttons, wrapping around', async () => {
    open(
      'find-step',
      chat([user('u1', 'needle one'), user('u2', 'needle two'), user('u3', 'needle three')]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    expect(screen.queryByTestId('chat-find-count')).toBeNull()
    const prev = screen.getByTestId('chat-find-prev') as HTMLButtonElement
    const next = screen.getByTestId('chat-find-next') as HTMLButtonElement
    expect(prev.disabled).toBe(true)
    expect(next.disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'nothing' } })
    await waitFor(() => expect(countText()).toBe('No matches'))
    expect(next.disabled).toBe(true)
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/3'))
    expect(next.disabled).toBe(false)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/3'))
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(countText()).toBe('1/3'))
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    await waitFor(() => expect(countText()).toBe('3/3'))
    fireEvent.click(next)
    await waitFor(() => expect(countText()).toBe('1/3'))
    fireEvent.click(prev)
    await waitFor(() => expect(countText()).toBe('3/3'))
    fireEvent.keyDown(view, { key: 'g', ctrlKey: true })
    await waitFor(() => expect(countText()).toBe('1/3'))
    fireEvent.keyDown(view, { key: 'G', ctrlKey: true, shiftKey: true })
    await waitFor(() => expect(countText()).toBe('3/3'))
    fireEvent.keyDown(view, { key: 'F3' })
    await waitFor(() => expect(countText()).toBe('1/3'))
    fireEvent.keyDown(view, { key: 'F3', shiftKey: true })
    await waitFor(() => expect(countText()).toBe('3/3'))
  })

  it('ignores Enter while an input method composes text', async () => {
    open('find-ime', chat([user('u1', 'needle one'), user('u2', 'needle two')]))
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(countText()).toBe('1/2')
  })

  it('closes on Escape before stopping a running turn', async () => {
    open(
      'find-escape-turn',
      chat([user('u1', 'needle one')], {}, { status: 'busy', turn: 'turn-1' }),
    )
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('chat-find')).toBeNull()
    expect(api.stopChatView).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByTestId('chat-view'), { key: 'Escape' })
    await waitFor(() => expect(api.stopChatView).toHaveBeenCalledWith('find-escape-turn'))
  })

  it('closes on Escape before denying the ask card', async () => {
    open(
      'find-escape-ask',
      chat(
        [user('u1', 'needle one')],
        {},
        {
          status: 'waiting',
          asks: [
            {
              id: 7,
              tool: 'Bash',
              input: { command: 'echo hi' },
              agent: null,
              suggestions: [],
            },
          ],
        },
      ),
    )
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(screen.queryByTestId('chat-find')).toBeNull()
    expect(api.answerChatView).not.toHaveBeenCalled()
    fireEvent.keyDown(screen.getByTestId('chat-view'), { key: 'Escape' })
    await waitFor(() =>
      expect(api.answerChatView).toHaveBeenCalledWith(
        'find-escape-ask',
        7,
        expect.objectContaining({ allow: false }),
      ),
    )
  })

  it('closes with the close button, keeps the query, and reopens with it selected', async () => {
    open('find-reopen', chat([user('u1', 'needle one')]))
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    fireEvent.click(screen.getByTestId('chat-find-close'))
    expect(screen.queryByTestId('chat-find')).toBeNull()
    await waitFor(() =>
      expect(document.activeElement).toBe(view.querySelector('[data-chat-field]')),
    )
    expect(highlightRanges('chat-find')).toHaveLength(0)
    expect(highlightRanges('chat-find-current')).toHaveLength(0)
    fireEvent.keyDown(view, { key: 'f', ctrlKey: true })
    const again = findInput()
    await waitFor(() => expect(document.activeElement).toBe(again))
    expect(again.value).toBe('needle')
    expect([again.selectionStart, again.selectionEnd]).toEqual([0, 6])
    await waitFor(() => expect(countText()).toBe('1/1'))
  })

  it('restores the open find bar for a session without taking focus, and clears highlights on unmount', async () => {
    const { unmount, id } = open(
      'find-restore',
      chat([user('u1', 'needle one'), prose('a1', 'needle two')]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    unmount()
    expect(highlightRanges('chat-find')).toHaveLength(0)
    expect(highlightRanges('chat-find-current')).toHaveLength(0)
    const result = render(<ChatView session={session(id)} focused />)
    expect(findInput().value).toBe('needle')
    await waitFor(() => expect(countText()).toBe('1/2'))
    expect(document.activeElement).not.toBe(findInput())
    expect(document.activeElement).toBe(result.container.querySelector('[data-chat-field]'))
    expect(highlightRanges('chat-find')).toHaveLength(1)
    expect(highlightRanges('chat-find-current')).toHaveLength(1)
    fireEvent.keyDown(result.container.querySelector('[data-chat-field]')!, {
      key: 'f',
      ctrlKey: true,
    })
    await waitFor(() => expect(document.activeElement).toBe(findInput()))
    expect([findInput().selectionStart, findInput().selectionEnd]).toEqual([0, 6])
  })

  it('ignores Ctrl+F while focus is inside a dialog', async () => {
    open('find-dialog', chat([user('u1', 'needle one')]))
    const view = screen.getByTestId('chat-view')
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    const button = document.createElement('button')
    button.textContent = 'OK'
    dialog.append(button)
    view.append(dialog)
    button.focus()
    fireEvent.keyDown(button, { key: 'f', ctrlKey: true })
    expect(screen.queryByTestId('chat-find')).toBeNull()
  })

  it('keeps the active match anchored when the conversation streams in more rows', async () => {
    const { id } = open('find-stream', chat([user('u1', 'needle one'), user('u2', 'needle two')]))
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: {
          [id]: {
            ...current,
            content: {
              ...current.content,
              rows: [...(current.content.rows ?? []), user('u3', 'needle three')],
            },
          },
        },
      })
    })
    await waitFor(() => expect(countText()).toBe('2/3'))
    const range = highlightRanges('chat-find-current')[0]!
    const item = (
      range.startContainer.parentElement?.closest('[data-find-item]') as HTMLElement | null
    )?.dataset.findItem
    expect(item).toBe('u2')
    expect(highlightRanges('chat-find')).toHaveLength(2)
  })

  it('caps the count and highlights at MAX_MATCHES', async () => {
    open('find-cap', chat([user('u1', 'a'.repeat(5_001))]))
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'a' } })
    await waitFor(() => expect(countText()).toBe('1/5000+'), { timeout: 3000 })
    expect(highlightRanges('chat-find')).toHaveLength(4_999)
    expect(highlightRanges('chat-find-current')).toHaveLength(1)
  })

  it('keeps focus in the find bar when it is clicked', async () => {
    const { id } = open('find-click', chat([user('u1', 'needle one')]))
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    const bar = screen.getByTestId('chat-find')
    expect(takesOwnClick(bar)).toBe(true)
    expect(takesOwnClick(input)).toBe(true)
    expect(fireEvent.mouseDown(bar)).toBe(false)
    expect(document.activeElement).toBe(input)
    input.blur()
    expect(document.activeElement).not.toBe(input)
    fireEvent.mouseDown(bar)
    expect(document.activeElement).toBe(input)
    fireEvent.click(bar)
    expect(document.activeElement).toBe(input)
    expect(id).toBe('find-click')
  })
})

describe('find in folded content', () => {
  it('opens a collapsed Steps group and a closed StepRow when stepping onto folded matches', async () => {
    open(
      'find-steps',
      chat([
        user('u1', 'needle visible'),
        useRow(
          'a1',
          bashUse('use1', 'echo needle cmd', 'run script'),
          bashUse('use2', 'second needle move'),
        ),
        resultRow(
          'r1',
          { id: 'use1', text: 'needle out' },
          { id: 'use2', text: 'second needle output' },
        ),
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/6'))
    const steps = () => view.querySelector('[data-testid="chat-steps"]')!
    const row = (stepId: string) => view.querySelector(`[data-find-step="${stepId}"]`)!
    expect(steps().hasAttribute('data-open')).toBe(false)
    expect(row('use1')).toBeNull()
    expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle')
    // The first folded match is the command of the first step, which unfolds the group and that step.
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/6'))
    await waitFor(() => expect(steps().hasAttribute('data-open')).toBe(true))
    await waitFor(() => expect(row('use1').hasAttribute('data-open')).toBe(true))
    expect(row('use2').hasAttribute('data-open')).toBe(false)
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
    // Stepping further reaches a match inside the still-closed second step, which opens it.
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('3/6'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('4/6'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('5/6'))
    await waitFor(() => expect(row('use2').hasAttribute('data-open')).toBe(true))
    expect(row('use1').hasAttribute('data-open')).toBe(true)
    // What find opened stays open once find closes.
    fireEvent.keyDown(input, { key: 'Escape' })
    expect(steps().hasAttribute('data-open')).toBe(true)
    expect(row('use1').hasAttribute('data-open')).toBe(true)
    expect(row('use2').hasAttribute('data-open')).toBe(true)
  })

  it('opens a collapsed approved Plan when stepping onto its folded match', async () => {
    const plan = '# Plan\n\nDo the needle thing.'
    open(
      'find-plan',
      chat([
        user('u1', 'needle before'),
        useRow('a1', { id: 'plan-use', name: 'ExitPlanMode', input: { plan } } as never),
        resultRow('r1', { id: 'plan-use', text: '', result: { plan } }),
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    const card = () => view.querySelector('[data-testid="chat-plan"]')!
    expect(card().hasAttribute('data-open')).toBe(false)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    await waitFor(() => expect(card().hasAttribute('data-open')).toBe(true))
    expect(within(card() as HTMLElement).getByText(/Do the needle thing/)).toBeTruthy()
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
  })

  it('opens a collapsed Compacted summary when stepping onto its folded match', async () => {
    open(
      'find-compacted',
      chat([
        user('u1', 'needle visible'),
        { id: 'c1', role: 'compacted', text: 'Summary about needle stuff' },
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    const item = () => view.querySelector('[data-find-item="c1"]')!
    expect(item().hasAttribute('data-open')).toBe(false)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/2'))
    await waitFor(() => expect(item().hasAttribute('data-open')).toBe(true))
    expect(within(item() as HTMLElement).getByText(/Summary about needle stuff/)).toBeTruthy()
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
  })

  it('does not search rows hidden by a rewind', async () => {
    const id = 'find-rewind'
    const view = chat([user('u1', 'needle one'), user('u2', 'needle two')])
    useChatViews.setState({
      views: { [id]: view },
      rewinds: {
        [id]: { id: 'u2', text: 'needle two', draft: '', last: 'u2' } as Rewind,
      },
    })
    render(<ChatView session={session(id)} focused />)
    expect(screen.queryByText(/needle two/)).toBeNull()
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle')
  })
})

describe('find over earlier messages', () => {
  it('loads earlier rows and selects a match that arrives with them', async () => {
    const id = 'find-earlier'
    open(
      id,
      chat(
        [user('u1', 'current text only')],
        { rows: 400 },
        {
          earlier: true,
          rows: [user('u1', 'current text only')],
        },
      ),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'oldneedle' } })
    await waitFor(() => expect(countText()).toBe('No matches'))
    const earlier = screen.getByTestId('chat-find-earlier') as HTMLButtonElement
    expect(earlier.disabled).toBe(false)
    fireEvent.click(earlier)
    expect(api.openChatView).toHaveBeenCalledWith(id, 800)
    expect(earlier.disabled).toBe(true)
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: {
          [id]: {
            ...current,
            rows: 800,
            content: {
              ...current.content,
              rows: [user('u0', 'oldneedle here'), user('u1', 'current text only')],
            },
          },
        },
      })
    })
    await waitFor(() => expect(countText()).toBe('1/1'))
    expect(screen.getByTestId('chat-find-earlier')).toBeTruthy()
    expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('oldneedle')
  })

  it('says so when earlier rows do not come', async () => {
    const id = 'find-earlier-fail'
    open(
      id,
      chat(
        [user('u1', 'current text only')],
        { rows: 400 },
        {
          earlier: true,
          rows: [user('u1', 'current text only')],
        },
      ),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'oldneedle' } })
    await waitFor(() => expect(countText()).toBe('No matches'))
    fireEvent.click(screen.getByTestId('chat-find-earlier'))
    expect(api.openChatView).toHaveBeenCalledWith(id, 800)
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: { [id]: { ...current, content: { ...current.content, earlier: false } } },
      })
    })
    await waitFor(() => expect(toastError).toHaveBeenCalledWith('Could not load earlier messages.'))
    expect(screen.queryByTestId('chat-find-earlier')).toBeNull()
  })

  it('keeps focus in the find input when clicking step or earlier buttons, and handles shortcuts when focus is on body', async () => {
    const id = 'find-focus-buttons'
    open(
      id,
      chat(
        [user('u1', 'needle one'), user('u2', 'needle two')],
        { rows: 400 },
        { earlier: true, rows: [user('u1', 'needle one'), user('u2', 'needle two')] },
      ),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/2'))
    // Clicking Next / Load earlier calls preventDefault on mousedown so focus stays in the input.
    expect(fireEvent.mouseDown(screen.getByTestId('chat-find-next'))).toBe(false)
    fireEvent.click(screen.getByTestId('chat-find-next'))
    await waitFor(() => expect(countText()).toBe('2/2'))
    expect(document.activeElement).toBe(input)
    expect(fireEvent.mouseDown(screen.getByTestId('chat-find-earlier'))).toBe(false)
    expect(document.activeElement).toBe(input)
    // Shift+Escape does not close the find bar.
    fireEvent.keyDown(input, { key: 'Escape', shiftKey: true })
    expect(screen.queryByTestId('chat-find')).not.toBeNull()
    // Even if focus drops to document.body while the pane is focused, Ctrl+G and Escape still work.
    input.blur()
    expect(document.activeElement).toBe(document.body)
    fireEvent.keyDown(document.body, { key: 'g', ctrlKey: true })
    await waitFor(() => expect(countText()).toBe('1/2'))
    fireEvent.keyDown(document.body, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByTestId('chat-find')).toBeNull())
    // Window fallback does not open find while a dialog is present in the document.
    const dialog = document.createElement('div')
    dialog.setAttribute('role', 'dialog')
    document.body.append(dialog)
    try {
      fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true })
      expect(screen.queryByTestId('chat-find')).toBeNull()
    } finally {
      dialog.remove()
    }
  })

  it('cancels in-flight earlier loading cleanly on unmount without leaking highlights or toasts', async () => {
    const id = 'find-unmount-earlier'
    const { unmount } = open(
      id,
      chat(
        [user('u1', 'current text only')],
        { rows: 400 },
        { earlier: true, rows: [user('u1', 'current text only')] },
      ),
    )
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'oldneedle' } })
    await waitFor(() => expect(countText()).toBe('No matches'))
    fireEvent.click(screen.getByTestId('chat-find-earlier'))
    unmount()
    act(() => {
      const current = useChatViews.getState().views[id]!
      useChatViews.setState({
        views: {
          [id]: {
            ...current,
            rows: 800,
            content: {
              ...current.content,
              earlier: false,
              rows: [user('u0', 'oldneedle here'), user('u1', 'current text only')],
            },
          },
        },
      })
    })
    await new Promise((resolve) => setTimeout(resolve, 40))
    expect(toastError).not.toHaveBeenCalled()
    expect(highlightRanges('chat-find')).toHaveLength(0)
    expect(highlightRanges('chat-find-current')).toHaveLength(0)
  })

  it('still re-indexes streaming rows despite frequent updates inside ignored chrome', async () => {
    const { id } = open('find-throttle', chat([user('u1', 'needle one')]))
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
    // Simulate a 100ms-like ticker mutating a data-find-ignore node inside the scroller.
    const ticker = document.createElement('span')
    ticker.setAttribute('data-find-ignore', '')
    ticker.textContent = '0.1s'
    view.querySelector('[data-find-item="u1"]')!.append(ticker)
    let ticks = 1
    const timer = window.setInterval(() => {
      ticks += 1
      ticker.textContent = `0.${ticks}s`
    }, 50)
    try {
      act(() => {
        const current = useChatViews.getState().views[id]!
        useChatViews.setState({
          views: {
            [id]: {
              ...current,
              content: {
                ...current.content,
                rows: [...(current.content.rows ?? []), user('u2', 'needle two')],
              },
            },
          },
        })
      })
      await waitFor(() => expect(countText()).toBe('1/2'), { timeout: 600 })
    } finally {
      window.clearInterval(timer)
    }
  })

  it('ignores approval action buttons when searching inside an ask card', async () => {
    open(
      'find-ask-ignore',
      chat(
        [user('u1', 'plain text')],
        {},
        {
          status: 'waiting',
          asks: [
            {
              id: 9,
              tool: 'Bash',
              input: { command: 'echo hello' },
              agent: null,
              suggestions: [],
            },
          ],
        },
      ),
    )
    const input = openFind(screen.getByTestId('chat-view'))
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'Allow' } })
    await waitFor(() => expect(countText()).toBe('No matches'))
    fireEvent.change(input, { target: { value: 'echo hello' } })
    await waitFor(() => expect(countText()).toBe('1/1'))
  })

  it('does not force open a disabled step row with no body when its header matches', async () => {
    open(
      'find-disabled-step',
      chat([
        user('u1', 'needle first'),
        useRow(
          'a1',
          { id: 'empty-use', name: 'Read', input: { file_path: '/work/needle-file.ts' } } as never,
          bashUse('use2', 'echo other'),
        ),
        resultRow('r1', { id: 'empty-use', text: '' }, { id: 'use2', text: 'done' }),
      ]),
    )
    const view = screen.getByTestId('chat-view')
    const input = openFind(view)
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'needle' } })
    // 1 in u1, 1 in the collapsed Steps summary header, and 1 in the folded Read step header.
    await waitFor(() => expect(countText()).toBe('1/3'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('2/3'))
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(countText()).toBe('3/3'))
    const step = view.querySelector('[data-find-step="empty-use"]')!
    expect(step).not.toBeNull()
    expect(step.hasAttribute('data-open')).toBe(false)
    await waitFor(() => expect(highlightRanges('chat-find-current')[0]?.toString()).toBe('needle'))
  })
})
