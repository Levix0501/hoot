import fs from 'node:fs/promises'
import path from 'node:path'
import type {
  ChatViewRow,
  ChatViewSubagent,
  ChatViewToolResult,
  ChatViewToolUse,
} from '../../shared/chat-view'
import { fieldsOf, printed, shortened, textOf } from '../../shared/conversation-parts'

/** Only safe filename characters are accepted for an agent id. */
const SAFE_AGENT_ID = /^[A-Za-z0-9_-]{1,128}$/
/** Maximum bytes read from a single subagent transcript file. */
const MAX_SUBAGENT_BYTES = 16 * 1024 * 1024
/** Maximum number of `.meta.json` files scanned when looking up by `toolUseId`. */
const MAX_META_FILES = 128

interface SubagentMetaFile {
  agentType?: string
  isFork?: boolean
  toolUseId?: string
  model?: string
  pickedEffortModel?: string
  finished?: boolean
}

interface ContentBlock {
  type?: string
  text?: string
  thinking?: string
  signature?: string
  id?: string
  name?: string
  input?: unknown
  tool_use_id?: string
  content?: unknown
  is_error?: boolean
}

interface SubagentLine {
  type?: string
  uuid?: string
  timestamp?: string
  isMeta?: boolean
  requestedModel?: string
  toolInputStreamMs?: number
  toolUseResult?: unknown
  message?: {
    role?: string
    model?: string
    content?: string | ContentBlock[]
  }
}

/** Whether a thinking block is a user-facing narration update rather than hidden reasoning. */
function isNarration(blocks: readonly ContentBlock[]): boolean {
  const signature = blocks[0]?.signature ?? ''
  return signature !== '' && Buffer.from(signature.slice(0, 64), 'base64').includes('narration')
}

/** Converts a tool result's raw content (string or content blocks) into plain text. */
function resultText(content: unknown): string {
  if (typeof content === 'string') return shortened(content)
  if (Array.isArray(content)) return shortened(printed(content))
  return ''
}

/** Keeps the small structured fields Hoot uses from `toolUseResult` (patches, answers, metadata). */
function compactResult(value: unknown): unknown {
  if (value === undefined || value === null || typeof value !== 'object') return undefined
  const fields = fieldsOf(value)
  const kept: Record<string, unknown> = {}
  for (const key of [
    'structuredPatch',
    'status',
    'isAsync',
    'agentId',
    'agentType',
    'resolvedModel',
    'totalToolUseCount',
    'totalTokens',
    'totalDurationMs',
    'content',
    'answers',
    'plan',
  ]) {
    if (fields[key] !== undefined) kept[key] = fields[key]
  }
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** Locates the subagents folder next to a Claude Code session transcript file. */
export function claudeSubagentsDir(transcriptFile: string): string {
  const base = transcriptFile.endsWith('.jsonl') ? transcriptFile.slice(0, -6) : transcriptFile
  return path.join(base, 'subagents')
}

async function readMeta(file: string): Promise<SubagentMetaFile | null> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as SubagentMetaFile
  } catch {
    return null
  }
}

/** Resolves the `.jsonl` and `.meta.json` files for a subagent by `agentId` or `toolUseId`. */
async function locateSubagent(
  transcriptFile: string,
  request: { toolUseId: string; agentId?: string },
): Promise<{ jsonl: string; meta: SubagentMetaFile | null } | null> {
  const dir = claudeSubagentsDir(transcriptFile)
  if (request.agentId !== undefined && SAFE_AGENT_ID.test(request.agentId)) {
    const jsonl = path.join(dir, `agent-${request.agentId}.jsonl`)
    const meta = await readMeta(path.join(dir, `agent-${request.agentId}.meta.json`))
    try {
      await fs.access(jsonl)
      return { jsonl, meta }
    } catch {
      // Fall through to scanning by toolUseId if the agentId file is not present yet.
    }
  }
  let entries: string[]
  try {
    entries = await fs.readdir(dir)
  } catch {
    return null
  }
  const metas = entries.filter((name) => name.endsWith('.meta.json')).slice(0, MAX_META_FILES)
  for (const name of metas) {
    const meta = await readMeta(path.join(dir, name))
    if (meta?.toolUseId !== request.toolUseId) continue
    const jsonl = path.join(dir, name.replace(/\.meta\.json$/, '.jsonl'))
    try {
      await fs.access(jsonl)
      return { jsonl, meta }
    } catch {
      return null
    }
  }
  return null
}

/** Reads up to `MAX_SUBAGENT_BYTES` from a subagent JSONL file. */
async function readJsonlText(file: string): Promise<string | null> {
  let handle: fs.FileHandle | undefined
  try {
    handle = await fs.open(file, 'r')
    const { size } = await handle.stat()
    if (size === 0) return ''
    const start = Math.max(0, size - MAX_SUBAGENT_BYTES)
    const length = size - start
    const buf = Buffer.alloc(length)
    await handle.read(buf, 0, length, start)
    const text = buf.toString('utf8')
    // If truncated at the front, drop the partial first line.
    if (start > 0) {
      const nl = text.indexOf('\n')
      return nl === -1 ? '' : text.slice(nl + 1)
    }
    return text
  } catch {
    return null
  } finally {
    await handle?.close()
  }
}

/** Picks a concrete model id, ignoring placeholders like `inherit`. */
function concreteModel(...candidates: (string | undefined)[]): string | undefined {
  for (const candidate of candidates) {
    const trimmed = candidate?.trim()
    if (trimmed && trimmed !== 'inherit' && trimmed !== 'default') return trimmed
  }
  return undefined
}

/**
 * Reads a Claude Code subagent's own conversation from `subagents/agent-<id>.jsonl`
 * and converts it into standard `ChatViewRow[]` so the chat view can render its
 * thoughts, tool calls and replies with the same components as the main chat.
 */
export async function readClaudeSubagent(
  transcriptFile: string,
  request: { toolUseId: string; agentId?: string },
): Promise<ChatViewSubagent | null> {
  const found = await locateSubagent(transcriptFile, request)
  if (found === null) return null
  const raw = await readJsonlText(found.jsonl)
  if (raw === null) return null

  const { meta } = found
  const rows: ChatViewRow[] = []
  const callRows = new Map<string, ChatViewToolUse>()
  const pendingTools = new Set<string>()
  let lastTimestamp: number | undefined
  let began: number | undefined
  let ended: number | undefined
  let actualModel: string | undefined
  let requestedModel: string | undefined
  let toolCalls = 0
  let skippedInitialPrompt = false
  let rowIndex = 0
  const skippedToolUses = new Set<string>([request.toolUseId])

  for (const rawLine of raw.split('\n')) {
    const trimmed = rawLine.trim()
    if (trimmed === '') continue
    let line: SubagentLine
    try {
      line = JSON.parse(trimmed) as SubagentLine
    } catch {
      continue
    }
    if (line.isMeta === true) continue
    if (line.type !== 'assistant' && line.type !== 'user') continue

    const parsedTs = Date.parse(line.timestamp ?? '')
    const at = Number.isNaN(parsedTs) ? undefined : parsedTs
    const id = line.uuid || `sub-${(rowIndex += 1)}`
    const content = line.message?.content

    if (line.type === 'assistant') {
      const blocks = Array.isArray(content) ? content : []
      // Fork subagents replay the parent's launching Agent tool_use as their first assistant row.
      if (
        meta?.isFork === true &&
        rows.length === 0 &&
        blocks.length > 0 &&
        blocks.every((b) => b.type === 'tool_use' && (b.name === 'Agent' || b.name === 'Task'))
      ) {
        for (const block of blocks) {
          if (typeof block.id === 'string') skippedToolUses.add(block.id)
        }
        if (at !== undefined && began === undefined) began = at
        continue
      }
      if (at !== undefined) {
        if (began === undefined) began = at
        ended = at
      }
      actualModel = concreteModel(actualModel, line.message?.model)
      requestedModel = concreteModel(requestedModel, line.requestedModel)

      if (typeof content === 'string') {
        if (content.trim() !== '') rows.push({ id, role: 'assistant', text: content })
        lastTimestamp = at ?? lastTimestamp
        continue
      }

      const thinkingBlocks = blocks.filter((b) => b.type === 'thinking')
      if (thinkingBlocks.length > 0 && thinkingBlocks.length === blocks.length) {
        const text = thinkingBlocks
          .map((b) => b.thinking ?? '')
          .join('\n\n')
          .trim()
        if (text !== '') {
          if (isNarration(thinkingBlocks)) {
            rows.push({ id, role: 'assistant', text })
          } else {
            rows.push({
              id,
              role: 'thought',
              text,
              ...(lastTimestamp !== undefined && { began: lastTimestamp }),
              ...(at !== undefined && { ended: at }),
            })
          }
        }
        lastTimestamp = at ?? lastTimestamp
        continue
      }

      const textParts: string[] = []
      const uses: ChatViewToolUse[] = []
      for (const block of blocks) {
        if (block.type === 'text' && typeof block.text === 'string') {
          textParts.push(block.text)
        } else if (block.type === 'tool_use' && typeof block.id === 'string' && block.name) {
          const callBegan = at !== undefined ? at - (line.toolInputStreamMs ?? 0) : undefined
          const use: ChatViewToolUse = {
            id: block.id,
            name: block.name,
            input: block.input ?? {},
            ...(callBegan !== undefined && { began: callBegan }),
          }
          uses.push(use)
          callRows.set(block.id, use)
          pendingTools.add(block.id)
          toolCalls += 1
        }
      }
      const text = textParts.join('\n').trim()
      if (text !== '' || uses.length > 0) {
        rows.push({
          id,
          role: 'assistant',
          text,
          ...(uses.length > 0 && { uses }),
        })
      }
      lastTimestamp = at ?? lastTimestamp
      continue
    }

    // User rows inside a subagent: either the initial prompt (already shown in the header)
    // or tool_result payloads returning from tool calls.
    if (at !== undefined) {
      if (began === undefined) began = at
      ended = at
    }
    if (typeof content === 'string') {
      if (!skippedInitialPrompt && rows.length === 0) {
        skippedInitialPrompt = true
        lastTimestamp = at ?? lastTimestamp
        continue
      }
      if (content.trim() !== '') {
        rows.push({ id, role: 'user', text: content, ...(at !== undefined && { at }) })
      }
      lastTimestamp = at ?? lastTimestamp
      continue
    }

    const blocks = Array.isArray(content) ? content : []
    const results: ChatViewToolResult[] = []
    let hasForkBoilerplate = false
    const plainTexts: string[] = []

    for (const block of blocks) {
      if (block.type === 'tool_result' && typeof block.tool_use_id === 'string') {
        if (skippedToolUses.has(block.tool_use_id)) {
          hasForkBoilerplate = true
          continue
        }
        const matched = callRows.get(block.tool_use_id)
        if (matched !== undefined && at !== undefined) matched.ended = at
        pendingTools.delete(block.tool_use_id)
        const resultData = compactResult(line.toolUseResult)
        results.push({
          id: block.tool_use_id,
          text: resultText(block.content),
          isError: block.is_error === true,
          ...(resultData !== undefined && { result: resultData }),
          ...(matched?.began !== undefined && { began: matched.began }),
          ...(at !== undefined && { ended: at }),
        })
      } else if (block.type === 'text' && typeof block.text === 'string') {
        if (block.text.includes('<fork-boilerplate>')) {
          hasForkBoilerplate = true
          continue
        }
        plainTexts.push(block.text)
      }
    }

    if (hasForkBoilerplate && results.length === 0) {
      skippedInitialPrompt = true
      lastTimestamp = at ?? lastTimestamp
      continue
    }

    const text = plainTexts.join('\n').trim()
    if (results.length > 0) {
      rows.push({ id, role: 'user', text: '', results })
    } else if (text !== '') {
      if (!skippedInitialPrompt && rows.length === 0) {
        skippedInitialPrompt = true
      } else {
        rows.push({ id, role: 'user', text, ...(at !== undefined && { at }) })
      }
    }
    lastTimestamp = at ?? lastTimestamp
  }

  const model = concreteModel(actualModel, meta?.model, requestedModel, meta?.pickedEffortModel)
  const running =
    meta?.finished === true ? false : meta?.finished === false || pendingTools.size > 0
  return {
    rows,
    ...(model !== undefined && { model }),
    ...(textOf(meta?.agentType) !== '' && { type: textOf(meta?.agentType) }),
    running,
    toolCalls,
    ...(began !== undefined && { began }),
    ...(!running && ended !== undefined && { ended }),
  }
}
