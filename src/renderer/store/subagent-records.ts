import { useEffect } from 'react'
import { create } from 'zustand'
import type { ChatViewSubagent, ChatViewTool, ToolCall } from '../../shared/chat-view'
import { api } from '../lib/api'

interface SubagentRecordEntry {
  data: ChatViewSubagent | null
  loaded: boolean
}

interface SubagentRecordsState {
  records: Readonly<Record<string, SubagentRecordEntry | undefined>>
}

const useSubagentRecordsStore = create<SubagentRecordsState>()(() => ({ records: {} }))

const inFlight = new Set<string>()
const POLL_CARD_MS = 1_500
const POLL_OPEN_MS = 900

function recordKey(sessionId: string, toolUseId: string): string {
  return `${sessionId}:${toolUseId}`
}

async function fetchSubagent(
  sessionId: string,
  toolUseId: string,
  agentId?: string,
): Promise<void> {
  const key = recordKey(sessionId, toolUseId)
  if (inFlight.has(key)) return
  inFlight.add(key)
  try {
    const data = await api.readChatViewSubagent?.(sessionId, {
      toolUseId,
      ...(agentId !== undefined && { agentId }),
    })
    useSubagentRecordsStore.setState((state) => ({
      records: {
        ...state.records,
        [key]: { data: data ?? null, loaded: true },
      },
    }))
  } catch {
    useSubagentRecordsStore.setState((state) => ({
      records: {
        ...state.records,
        [key]: { data: state.records[key]?.data ?? null, loaded: true },
      },
    }))
  } finally {
    inFlight.delete(key)
  }
}

/**
 * Formats a raw model id into a compact label for subagent cards, e.g.
 * `claude-haiku-4-5-20251001` -> `Haiku 4.5`, `claude-opus-5-6` -> `Opus 5.6`.
 */
export function shortModelLabel(model: string | undefined): string {
  if (!model) return ''
  const trimmed = model.trim()
  if (trimmed === '' || trimmed === 'inherit' || trimmed === 'default') return ''
  const claude = /^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?(?:-\d{8})?(?:\[.*\])?$/i.exec(
    trimmed,
  )
  if (claude !== null) {
    const family = claude[1]!.charAt(0).toUpperCase() + claude[1]!.slice(1).toLowerCase()
    const version = claude[3] !== undefined ? `${claude[2]}.${claude[3]}` : claude[2]!
    return `${family} ${version}`
  }
  const simple = /^(opus|sonnet|haiku|fable)$/i.exec(trimmed)
  if (simple !== null) {
    return simple[1]!.charAt(0).toUpperCase() + simple[1]!.slice(1).toLowerCase()
  }
  return trimmed
}

/**
 * Reads a subagent's own conversation and metadata on demand (currently backed by
 * Claude Code's subagent transcript files). Polls lightly while running and stops
 * once settled.
 */
export function useSubagentRecord(
  sessionId: string,
  tool: ChatViewTool,
  call: ToolCall,
  /** Whether the user currently has this subagent's detail view open. */
  isOpen: boolean,
): ChatViewSubagent | null {
  const key = recordKey(sessionId, call.id)
  const entry = useSubagentRecordsStore((state) => state.records[key])
  const agentId = call.subagent?.id
  const supported = tool === 'claude' && !call.writing
  const isRunning = call.status === 'running' || entry?.data?.running === true
  const needsInitial =
    !entry?.loaded ||
    (isOpen && entry.data === null && agentId !== undefined) ||
    (call.status !== 'running' && entry.data?.running === true)

  useEffect(() => {
    if (!supported) return
    if (needsInitial || isOpen || isRunning) {
      void fetchSubagent(sessionId, call.id, agentId)
    }
    if (!isRunning) return
    const timer = setInterval(
      () => void fetchSubagent(sessionId, call.id, agentId),
      isOpen ? POLL_OPEN_MS : POLL_CARD_MS,
    )
    return () => clearInterval(timer)
  }, [supported, sessionId, call.id, agentId, isRunning, isOpen, needsInitial])

  return entry?.data ?? null
}
