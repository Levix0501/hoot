// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { Editor } from '@tiptap/core'
import { undo } from '@tiptap/pm/history'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { setChatDraft, useChatViews } from '../../store/chat-view-store'
import { MessageBox, takesOwnClick } from './composer'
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

const PLACE = 'box-test'
const FOLDER = { projectRoot: '/work', worktreePath: null }

/** The editor Tiptap keeps on the field, for what a test does as typing does. */
function editorOf(field: HTMLElement): Editor {
  const editor = (field as HTMLElement & { editor?: Editor }).editor
  if (editor === undefined) throw new Error('The field has no editor.')
  return editor
}

/** The lines of the field, empty ones too. */
function linesOf(field: HTMLElement): string[] {
  return [...field.querySelectorAll('p')].map((line) => line.textContent ?? '')
}

/** The message box, with what it would send. */
function showBox() {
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
      }),
    ),
  )
  const field = screen.getByTestId('chat-composer')
  return { field, editor: editorOf(field), onSend }
}

/** Types `text` at the caret, as the keys would. */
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
})
afterEach(() => {
  cleanup()
  setChatDraft(PLACE, '')
})

it('puts a picked file in as text, with a space on either side and the caret after them', async () => {
  const { field, editor } = showBox()
  type(editor, 'See @app')
  await waitFor(() => expect(screen.getByTestId('chat-files')).toBeTruthy())
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(useChatViews.getState().drafts[PLACE]).toBe('See @src/app.ts ')
  expect(editor.state.selection.from).toBe(editor.state.doc.content.size - 1)
  expect(editor.state.selection.from).toBe(editor.state.selection.to)
})

it('keeps several lines, empty ones and one at the end, as they are written and read', async () => {
  const { field } = showBox()
  const written = 'one\n\ntwo\n'
  act(() => setChatDraft(PLACE, written))
  await waitFor(() => expect(linesOf(field)).toEqual(['one', '', 'two', '']))
  expect(useChatViews.getState().drafts[PLACE]).toBe(written)
})

it('takes a draft written from elsewhere, which undo does not bring the old one back from', async () => {
  const { field, editor } = showBox()
  type(editor, 'hello')
  expect(useChatViews.getState().drafts[PLACE]).toBe('hello')
  act(() => setChatDraft(PLACE, 'world'))
  await waitFor(() => expect(linesOf(field)).toEqual(['world']))
  act(() => {
    undo(editor.state, editor.view.dispatch)
  })
  expect(linesOf(field)).toEqual(['world'])
  expect(useChatViews.getState().drafts[PLACE]).toBe('world')
})

it('shows the quotes a draft opens with, and keeps them as the rest is written', async () => {
  const { field, editor } = showBox()
  act(() => setChatDraft(PLACE, '> the cache\n\nWhy?'))
  await waitFor(() => expect(screen.getByTestId('chat-quote').textContent).toBe('the cache'))
  expect(linesOf(field)).toEqual(['Why?'])
  type(editor, ' now')
  expect(useChatViews.getState().drafts[PLACE]).toBe('> the cache\n\nWhy? now')
  fireEvent.click(screen.getByTestId('chat-quote-remove'))
  expect(useChatViews.getState().drafts[PLACE]).toBe('Why? now')
  expect(screen.queryByTestId('chat-quote')).toBeNull()
})

it('leaves a click in the field to the field, so the page does not take the caret back', () => {
  const { field } = showBox()
  const word = field.querySelector('p') ?? field
  expect(takesOwnClick(word)).toBe(true)
  expect(takesOwnClick(field)).toBe(true)
  expect(takesOwnClick(document.body)).toBe(false)
})

it('takes the picked file on Enter while the menu is open, and closes the menu on Escape', async () => {
  const { field, editor, onSend } = showBox()
  type(editor, '@app')
  await waitFor(() => expect(screen.getByTestId('chat-files')).toBeTruthy())
  expect(field.getAttribute('aria-activedescendant')).toBeTruthy()
  type(editor, '.')
  expect(field.getAttribute('aria-activedescendant')).toBeTruthy()
  fireEvent.keyDown(field, { key: 'Enter' })
  expect(onSend).not.toHaveBeenCalled()
  expect(useChatViews.getState().drafts[PLACE]).toBe('@src/app.ts ')

  type(editor, '@but')
  await waitFor(() => expect(screen.getByTestId('chat-files')).toBeTruthy())
  fireEvent.keyDown(field, { key: 'Escape' })
  expect(screen.queryByTestId('chat-files')).toBeNull()
  expect(onSend).not.toHaveBeenCalled()
  expect(useChatViews.getState().drafts[PLACE]).toBe('@src/app.ts @but')
})

it('sends now on Ctrl+Enter, and keeps the round button as Send or Stop', async () => {
  const onSend = vi.fn<() => void>()
  const onSendNow = vi.fn<() => void>()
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
        works: true,
        onSend,
        onSendNow,
        onStop: () => {},
        onFiles: () => {},
      }),
    ),
  )
  const field = screen.getByTestId('chat-composer')
  expect(screen.getByTestId('chat-stop')).toBeTruthy()
  expect(screen.queryByTestId('chat-send-now')).toBeNull()
  act(() => setChatDraft(PLACE, 'Later'))
  await waitFor(() => expect(screen.getByTestId('chat-send')).toBeTruthy())
  fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true })
  expect(onSendNow).toHaveBeenCalledOnce()
  expect(onSend).not.toHaveBeenCalled()
})
