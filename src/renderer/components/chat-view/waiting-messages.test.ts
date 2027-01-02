// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement, type ReactNode } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { EMPTY_CHAT_VIEW } from '../../../shared/chat-view'
import { useChatViews, type ChatView } from '../../store/chat-view-store'
import { MessageDock } from './message-dock'
import { WaitingMessages } from './waiting-messages'

const { api } = vi.hoisted(() => {
  const known = {
    primaryModifier: 'ctrl',
    testHooks: false,
    steerChatViewMessage: vi.fn<(sessionId: string, text: string) => Promise<'sent'>>(
      async () => 'sent',
    ),
    retractChatViewMessage: vi.fn<
      (sessionId: string, text: string) => Promise<{ isBack: boolean; rest: string }>
    >(async () => ({ isBack: true, rest: '' })),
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

const ID = 'waiting-test'

function show(waiting: { text: string; canGo: boolean }[], turn: string | null) {
  useChatViews.setState({
    views: {
      [ID]: {
        tool: 'pi',
        starting: null,
        railClosingAt: null,
        content: {
          ...EMPTY_CHAT_VIEW,
          turn,
          queued: waiting.map(({ text }) => text),
          retractable: 2,
        },
        rows: 400,
        sending: [],
        retracted: [],
        added: [],
        said: [],
        answered: null,
        replaced: null,
      } satisfies ChatView,
    },
  })
  render(
    createElement(
      MessageDock,
      { tray: null } as { tray: ReactNode; children: ReactNode },
      createElement(WaitingMessages, { sessionId: ID, waiting }),
    ),
  )
}

beforeEach(() => {
  api.steerChatViewMessage.mockClear()
})

afterEach(() => {
  cleanup()
  useChatViews.setState({ views: {} })
})

it('shows Send now beside take-back and delete while a turn runs', async () => {
  show(
    [
      { text: 'First', canGo: true },
      { text: 'Second', canGo: true },
    ],
    't1',
  )
  fireEvent.focus(screen.getByTestId('chat-waiting'))
  await waitFor(() => expect(screen.getAllByTestId('chat-send-now')).toHaveLength(2))
  expect(screen.getAllByTestId('chat-take-back')).toHaveLength(2)
  expect(screen.getAllByTestId('chat-drop-waiting')).toHaveLength(2)
  fireEvent.click(screen.getAllByTestId('chat-send-now')[1]!)
  await waitFor(() =>
    expect(api.steerChatViewMessage).toHaveBeenCalledExactlyOnceWith(ID, 'Second'),
  )
})

it('hides Send now while no turn runs, and hides every action while a message is on its way', async () => {
  show([{ text: 'First', canGo: true }], null)
  fireEvent.focus(screen.getByTestId('chat-waiting'))
  await waitFor(() => expect(screen.getByTestId('chat-take-back')).toBeTruthy())
  expect(screen.queryByTestId('chat-send-now')).toBeNull()
})

it('hides every action while a message is still on its way', () => {
  show([{ text: 'On its way', canGo: false }], 't1')
  fireEvent.focus(screen.getByTestId('chat-waiting'))
  expect(screen.queryByTestId('chat-send-now')).toBeNull()
  expect(screen.queryByTestId('chat-take-back')).toBeNull()
})
