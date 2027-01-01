// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import { createElement, type KeyboardEvent, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EMPTY_CHAT_VIEW, type ChatViewRow } from '../../../shared/chat-view'
import {
  setChatDraft,
  setChatRecalled,
  useChatViews,
  type ChatView,
} from '../../store/chat-view-store'
import { MessageBox } from './composer'
import { MessageDock } from './message-dock'

const { api } = vi.hoisted(() => {
  const known = {
    listFiles: async () => ({
      files: ['src/app.ts', 'src/ui/button.tsx', 'docs/my notes.md'],
      changed: [] as string[],
    }),
    pathForFile: () => '',
    droppedPathQuoting: 'posix',
    primaryModifier: 'ctrl',
    testHooks: false,
  }
  return {
    api: new Proxy(known, {
      get(target, prop, receiver) {
        if (prop in target) return Reflect.get(target, prop, receiver)
        if (typeof prop === 'string' && prop.startsWith('on')) return () => () => {}
        return () => {}
      },
    }),
  }
})

vi.mock('../../lib/api', () => ({ api }))

const PLACE = 'history-box'
const FOLDER = { projectRoot: '/work', worktreePath: null }

function editorOf(field: HTMLElement): Editor {
  const editor = (field as HTMLElement & { editor?: Editor }).editor
  if (editor === undefined) throw new Error('The field has no editor.')
  return editor
}

function linesOf(field: HTMLElement): string[] {
  return [...field.querySelectorAll('p')].map((line) => line.textContent ?? '')
}

const row = (id: string, text: string): ChatViewRow => ({ id, role: 'user', text })

function chat(rows: ChatViewRow[]): ChatView {
  return {
    tool: 'claude',
    starting: null,
    railClosingAt: null,
    content: { ...EMPTY_CHAT_VIEW, rows },
    rows: 400,
    sending: [],
    retracted: [],
    added: [],
    said: [],
    answered: null,
    replaced: null,
  }
}

function showBox({
  history = true,
  onPageKey,
}: {
  history?: boolean
  onPageKey?: (event: KeyboardEvent) => boolean
} = {}) {
  const onSend = vi.fn<() => void>()
  render(
    createElement(
      MessageDock,
      { tray: null } as { tray: ReactNode; children: ReactNode },
      createElement(MessageBox, {
        place: PLACE,
        folder: FOLDER,
        placeholder: 'Message',
        listCommands: async () => [],
        takesAllCommands: false,
        onSend,
        onFiles: () => {},
        onPageKey,
        historySessionId: history ? PLACE : undefined,
      }),
    ),
  )
  const field = screen.getByTestId('chat-composer')
  return { field, editor: editorOf(field), onSend }
}

function type(editor: Editor, text: string): void {
  act(() => {
    editor.chain().focus().insertContent(text).run()
  })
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
  Element.prototype.getClientRects = rects
  Element.prototype.getBoundingClientRect = () => rect as DOMRect
  Range.prototype.getClientRects = rects
  Range.prototype.getBoundingClientRect = () => rect as DOMRect
  setChatDraft(PLACE, '')
  setChatRecalled(PLACE, null)
  useChatViews.setState({
    views: {
      [PLACE]: chat([row('1', 'First message'), row('2', 'Second message')]),
    },
  })
})
afterEach(() => {
  cleanup()
  setChatDraft(PLACE, '')
  setChatRecalled(PLACE, null)
  useChatViews.setState({ views: {} })
})

it('recalls the latest message with Up, and walks back with Down', async () => {
  const { field } = showBox()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  expect(screen.getByTestId('chat-history').textContent).toBe('History 2/2')
  expect(useChatViews.getState().drafts[PLACE]).toBeUndefined()

  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['First message']))
  expect(screen.getByTestId('chat-history').textContent).toBe('History 1/2')

  fireEvent.keyDown(field, { key: 'ArrowDown' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
})

it('puts the draft back on Down past the newest, with its quotes and pictures', async () => {
  const written = '> the cache\n\nWhy? @/me/a.png'
  act(() => setChatDraft(PLACE, written))
  const { field } = showBox()
  await waitFor(() => expect(screen.getByTestId('chat-quote').textContent).toBe('the cache'))
  act(() => {
    editorOf(field).commands.setTextSelection(1)
  })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  expect(useChatViews.getState().drafts[PLACE]).toBe(written)

  fireEvent.keyDown(field, { key: 'ArrowDown' })
  await waitFor(() => expect(screen.getByTestId('chat-quote').textContent).toBe('the cache'))
  expect(linesOf(field)).toEqual(['Why?'])
  expect(screen.getByTestId('chat-draft-pictures')).toBeTruthy()
  expect(useChatViews.getState().drafts[PLACE]).toBe(written)
  expect(screen.queryByTestId('chat-history')).toBeNull()
})

it('leaves Up in the middle of a draft to the caret', async () => {
  act(() => setChatDraft(PLACE, 'hello'))
  const { field, editor } = showBox()
  await waitFor(() => expect(linesOf(field)).toEqual(['hello']))
  act(() => {
    editor.commands.setTextSelection(3)
  })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(linesOf(field)).toEqual(['hello'])
  expect(useChatViews.getState().drafts[PLACE]).toBe('hello')
  expect(screen.queryByTestId('chat-history')).toBeNull()
})

it('writes the draft and leaves history once a recalled message is edited', async () => {
  const { field, editor } = showBox()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  type(editor, '!')
  expect(useChatViews.getState().drafts[PLACE]).toBe('Second message!')
  expect(useChatViews.getState().recalled[PLACE]).toBeUndefined()
  expect(screen.queryByTestId('chat-history')).toBeNull()
})

it('still gives Up to the page when the box is empty', () => {
  const onPageKey = vi.fn<(event: KeyboardEvent) => boolean>(() => true)
  const { field } = showBox({ onPageKey })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(onPageKey).toHaveBeenCalled()
  expect(linesOf(field)).toEqual([''])
  expect(screen.queryByTestId('chat-history')).toBeNull()
})

it('lets an open mention menu take Up', async () => {
  const { field, editor } = showBox()
  type(editor, '@app')
  await waitFor(() => expect(screen.getByTestId('chat-files')).toBeTruthy())
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(screen.getByTestId('chat-files')).toBeTruthy()
  expect(screen.queryByTestId('chat-history')).toBeNull()
  expect(useChatViews.getState().recalled[PLACE]).toBeUndefined()
})

it('does not recall another session from a box without history', async () => {
  const { field } = showBox({ history: false })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(linesOf(field)).toEqual([''])
  expect(screen.queryByTestId('chat-history')).toBeNull()
})

it('puts the draft back on Escape, without sending', async () => {
  act(() => setChatDraft(PLACE, 'draft'))
  const { field, onSend } = showBox()
  await waitFor(() => expect(linesOf(field)).toEqual(['draft']))
  act(() => {
    editorOf(field).commands.setTextSelection(1)
  })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  fireEvent.keyDown(field, { key: 'Escape' })
  await waitFor(() => expect(linesOf(field)).toEqual(['draft']))
  expect(useChatViews.getState().drafts[PLACE]).toBe('draft')
  expect(useChatViews.getState().recalled[PLACE]).toBeUndefined()
  expect(onSend).not.toHaveBeenCalled()
})

it('sends a recalled message, and leaves the draft as it was until then', async () => {
  act(() => setChatDraft(PLACE, 'draft'))
  const { field, onSend } = showBox()
  await waitFor(() => expect(linesOf(field)).toEqual(['draft']))
  act(() => {
    editorOf(field).commands.setTextSelection(1)
  })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  expect(useChatViews.getState().drafts[PLACE]).toBe('draft')
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onSend).toHaveBeenCalledOnce()
})

it('keeps walking after a message on its way takes its place in the conversation', async () => {
  useChatViews.setState({
    views: {
      [PLACE]: {
        ...chat([row('1', 'First message')]),
        sending: [{ id: 7, text: 'Second message', waits: false }],
      },
    },
  })
  const { field } = showBox()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))
  expect(useChatViews.getState().recalled[PLACE]?.id).toBe('sending:7')

  act(() => {
    useChatViews.setState({
      views: {
        [PLACE]: chat([row('1', 'First message'), row('2', 'Second message')]),
      },
    })
  })
  await waitFor(() => expect(useChatViews.getState().recalled[PLACE]?.id).toBe('2'))
  expect(screen.getByTestId('chat-history').textContent).toBe('History 2/2')

  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['First message']))
  expect(screen.getByTestId('chat-history').textContent).toBe('History 1/2')
})

it('keeps Up with history while a recalled message is shown, even if the page would take it', async () => {
  const onPageKey = vi.fn<(event: KeyboardEvent) => boolean>(() => true)
  const { field } = showBox({ onPageKey })
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  expect(onPageKey).toHaveBeenCalledOnce()
  expect(screen.queryByTestId('chat-history')).toBeNull()

  onPageKey.mockReturnValue(false)
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['Second message']))

  onPageKey.mockReturnValue(true)
  onPageKey.mockClear()
  fireEvent.keyDown(field, { key: 'ArrowUp' })
  await waitFor(() => expect(linesOf(field)).toEqual(['First message']))
  expect(onPageKey).not.toHaveBeenCalled()
})
