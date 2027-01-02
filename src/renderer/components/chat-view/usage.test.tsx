// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { EMPTY_CHAT_VIEW, type ChatViewUsage } from '../../../shared/chat-view'
import type { InfoBarReport } from '../../../shared/info-bar'
import { useAppStore, type UiSession } from '../../store/app-store'
import { useChatViews, type ChatView as ChatViewState } from '../../store/chat-view-store'
import { MessageDock } from './message-dock'
import { allocateContextCells, CONTEXT_CELLS, formatBudgetTokens } from './token-budget'
import { Usage } from './usage'

const { api } = vi.hoisted(() => {
  const known = {
    getInfoBarReport: vi.fn<(sessionId: string) => Promise<InfoBarReport | null>>(async () => null),
    getChatViewUsage: vi.fn<(sessionId: string) => Promise<ChatViewUsage | null>>(async () => null),
    compactChatView: vi.fn<(sessionId: string) => Promise<boolean>>(async () => true),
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

function makeSession(overrides: Partial<UiSession> = {}): UiSession {
  return {
    id: 'session-1',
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
    ...overrides,
  } as unknown as UiSession
}

function makeView(overrides: Partial<ChatViewState['content']> = {}): ChatViewState {
  return {
    tool: 'claude',
    starting: null,
    railClosingAt: null,
    rows: 400,
    sending: [],
    retracted: [],
    added: [],
    said: [],
    answered: null,
    replaced: null,
    content: {
      ...EMPTY_CHAT_VIEW,
      ...overrides,
    },
  }
}

function renderUsage(session: UiSession | null, model?: string | null) {
  return render(
    <MessageDock tray={<Usage session={session} model={model} />}>
      <div />
    </MessageDock>,
  )
}

beforeEach(() => {
  api.getInfoBarReport.mockReset().mockResolvedValue(null)
  api.getChatViewUsage.mockReset().mockResolvedValue(null)
  api.compactChatView.mockReset().mockResolvedValue(true)
  useChatViews.setState({ views: {}, drafts: {}, rewinds: {}, recalled: {} })
  useAppStore.setState({ savedSessions: [] })
})

afterEach(() => {
  cleanup()
})

describe('formatBudgetTokens', () => {
  it('formats token counts compactly across units', () => {
    expect(formatBudgetTokens(0)).toBe('0')
    expect(formatBudgetTokens(650)).toBe('650')
    expect(formatBudgetTokens(4_200)).toBe('4.2k')
    expect(formatBudgetTokens(14_000)).toBe('14k')
    expect(formatBudgetTokens(159_000)).toBe('159k')
    expect(formatBudgetTokens(999_499)).toBe('999k')
    expect(formatBudgetTokens(1_000_000)).toBe('1M')
    expect(formatBudgetTokens(1_240_000)).toBe('1.2M')
  })
})

describe('allocateContextCells', () => {
  it('maps ordered segments onto the 200-cell grid and fills the rest as free', () => {
    const owners = allocateContextCells(
      [
        { part: 'system', tokens: 6_000 },
        { part: 'tools', tokens: 10_000 },
        { part: 'memory', tokens: 4_000 },
        { part: 'messages', tokens: 30_000 },
      ],
      200_000,
      25,
    )
    expect(owners).toHaveLength(CONTEXT_CELLS)
    expect(owners.filter((p) => p === 'system')).toHaveLength(6)
    expect(owners.filter((p) => p === 'tools')).toHaveLength(10)
    expect(owners.filter((p) => p === 'memory')).toHaveLength(4)
    expect(owners.filter((p) => p === 'messages')).toHaveLength(30)
    expect(owners.filter((p) => p === 'free')).toHaveLength(150)
  })

  it('falls back to percent fill when no breakdown segments are provided', () => {
    const owners = allocateContextCells([], 0, 42)
    expect(owners).toHaveLength(CONTEXT_CELLS)
    expect(owners.filter((p) => p === 'used')).toHaveLength(84)
    expect(owners.filter((p) => p === 'free')).toHaveLength(116)
  })
})

describe('Usage', () => {
  it('renders only context without memory in the tray and shows the Cells card on click', async () => {
    const session = makeSession({ id: 's-claude', toolId: 'claude' })
    api.getInfoBarReport.mockResolvedValue({
      model: 'claude-opus-4-5',
      modelLabel: null,
      effort: 'high',
      context: { percent: 25, tokens: 50_000, window: 200_000 },
    })
    api.getChatViewUsage.mockResolvedValue({
      parts: [
        { kind: 'messages', tokens: 30_000 },
        { kind: 'tools', tokens: 10_000 },
        { kind: 'system', tokens: 6_000 },
        { kind: 'memory', tokens: 4_000 },
      ],
      limits: [{ minutes: 300, percent: 40, resets: null }],
      cost: 1.25,
    })

    renderUsage(session)

    await waitFor(() => {
      expect(screen.getByTestId('chat-context').textContent).toContain('25%')
    })
    expect(screen.queryByTestId('chat-memory')).toBeNull()

    fireEvent.click(screen.getByTestId('chat-usage'))

    const details = await screen.findByTestId('chat-usage-details')
    expect(within(details).getByTestId('chat-context-subtitle').textContent).toBe(
      'Opus 4.5 · 200k window',
    )
    expect(within(details).getByTestId('chat-usage-cost').textContent).toBe('$1.25')
    expect(within(details).getByTestId('chat-usage-limits')).toBeTruthy()
    expect(within(details).queryByText('Memory')).toBeNull()

    await waitFor(() => {
      const cells = within(details).getByTestId('chat-context-cells')
      expect(cells.querySelectorAll('[data-part="system"]')).toHaveLength(6)
      expect(cells.querySelectorAll('[data-part="tools"]')).toHaveLength(10)
      expect(cells.querySelectorAll('[data-part="memory"]')).toHaveLength(4)
      expect(cells.querySelectorAll('[data-part="messages"]')).toHaveLength(30)
      expect(cells.querySelectorAll('[data-part="free"]')).toHaveLength(150)
    })

    const cells = within(details).getByTestId('chat-context-cells')
    const toolCell = cells.querySelector('[data-part="tools"]')!
    fireEvent.pointerEnter(toolCell)

    const focus = within(details).getByTestId('chat-context-focus')
    expect(focus.textContent).toContain('Tools')
    expect(focus.textContent).toContain('10k')
    expect(focus.textContent).toContain('5%')
    expect(cells.querySelector('[data-part="system"]')?.getAttribute('data-active')).toBe('false')
    expect(toolCell.getAttribute('data-active')).toBe('true')

    fireEvent.pointerLeave(cells)
    expect(within(details).queryByTestId('chat-context-focus')).toBeNull()

    fireEvent.click(within(details).getByTestId('chat-compact'))
    expect(api.compactChatView).toHaveBeenCalledWith('s-claude')
  })

  it('renders used and free cells when the agent reports no breakdown parts', async () => {
    const session = makeSession({ id: 's-codex', toolId: 'codex' })
    useChatViews.setState({
      views: {
        's-codex': makeView({
          context: { percent: 42, tokens: 84_000, window: 200_000 },
          settings: {
            model: { provider: 'openai', id: 'gpt-5.4' },
            effort: 'high',
            mode: null,
            modes: [],
          },
        }),
      },
    })

    renderUsage(session)
    expect(screen.getByTestId('chat-context').textContent).toContain('42%')

    fireEvent.click(screen.getByTestId('chat-usage'))
    const details = await screen.findByTestId('chat-usage-details')

    expect(within(details).getByTestId('chat-context-subtitle').textContent).toBe(
      'gpt-5.4 · 200k window',
    )
    const cells = within(details).getByTestId('chat-context-cells')
    expect(cells.querySelectorAll('[data-part="used"]')).toHaveLength(84)
    expect(cells.querySelectorAll('[data-part="free"]')).toHaveLength(116)

    const legend = within(details).getByTestId('chat-context-legend')
    expect(legend.textContent).toContain('Used')
    expect(legend.textContent).toContain('84k')
    expect(legend.textContent).toContain('Free')
    expect(legend.textContent).toContain('116k')
  })

  it('squeezes message cells and disables compact while compacting', async () => {
    const session = makeSession({ id: 's-compact', toolId: 'codex' })
    useChatViews.setState({
      views: {
        's-compact': makeView({
          compacting: true,
          context: { percent: 80, tokens: 160_000, window: 200_000 },
        }),
      },
    })

    renderUsage(session)
    fireEvent.click(screen.getByTestId('chat-usage'))

    const details = await screen.findByTestId('chat-usage-details')
    const cells = within(details).getByTestId('chat-context-cells')
    expect(cells.querySelector('[data-part="used"]')?.getAttribute('data-squeeze')).toBe('true')
    expect((within(details).getByTestId('chat-compact') as HTMLButtonElement).disabled).toBe(true)
  })

  it('renders an empty 0% cells grid without compact footer on the new-session page', async () => {
    renderUsage(null, 'Opus 4.5')
    expect(screen.getByTestId('chat-context').textContent).toContain('0%')
    expect(screen.queryByTestId('chat-memory')).toBeNull()

    fireEvent.click(screen.getByTestId('chat-usage'))
    const details = await screen.findByTestId('chat-usage-details')

    expect(within(details).getByTestId('chat-context-subtitle').textContent).toBe('Opus 4.5')
    const cells = within(details).getByTestId('chat-context-cells')
    expect(cells.querySelectorAll('[data-part="free"]')).toHaveLength(CONTEXT_CELLS)
    expect(within(details).queryByTestId('chat-compact')).toBeNull()
  })
})
