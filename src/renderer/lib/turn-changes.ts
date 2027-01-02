import type { ToolCall } from '../../shared/chat-view'
import { perFile } from '../../shared/conversation-parts'
import { callWords, pathIn, splitPath } from './call-words'
import { callsIn, type ShownItem } from './steps'

/** How a file changed over the course of a single assistant turn. */
export type TurnFileKind = 'created' | 'modified' | 'deleted' | 'renamed'

/** One file touched during an assistant turn, aggregated across all steps in that turn. */
export interface TurnChangedFile {
  /** Normalized POSIX-style path relative to the session folder. */
  path: string
  /** Original path from the tool call, passed to `openNamedFile`. */
  fullPath: string
  /** Basename of the file. */
  name: string
  /** Relative parent directory (empty when at the folder root). */
  folder: string
  /** Previous relative path when the file was moved or renamed in this turn. */
  oldPath: string | null
  kind: TurnFileKind
  added: number
  removed: number
}

/** Aggregated file changes for a single assistant turn. */
export interface TurnChanges {
  /** Stable arrival/key identifier for this turn's summary card. */
  id: string
  files: readonly TurnChangedFile[]
  added: number
  removed: number
}

/** Anchor key used when a finished turn's summary belongs at the end of `items`. */
export const TURN_CHANGES_TAIL = '__tail__'

const MOVED = ' → '

function toPosix(path: string): string {
  return path.replaceAll('\\', '/')
}

function collectTurnFiles(items: readonly ShownItem[], folder: string): TurnChangedFile[] {
  const byPath = new Map<string, TurnChangedFile>()
  const order: string[] = []

  const addEntry = (key: string, entry: TurnChangedFile) => {
    if (!byPath.has(key)) order.push(key)
    byPath.set(key, entry)
  }

  for (const item of items) {
    if (item.kind !== 'steps') continue
    for (const raw of callsIn(item.steps)) {
      for (const call of perFile(raw)) {
        applyCall(call, folder, byPath, order, addEntry)
      }
    }
  }

  return order.map((key) => byPath.get(key)!).filter(Boolean)
}

function applyCall(
  call: ToolCall,
  folder: string,
  byPath: Map<string, TurnChangedFile>,
  order: string[],
  addEntry: (key: string, entry: TurnChangedFile) => void,
): void {
  if (call.status !== 'done') return
  const words = callWords(call, folder)
  if (words.verb !== 'create' && words.verb !== 'edit' && words.verb !== 'delete') return
  const filePath = call.file ?? words.what
  if (filePath === '') return

  let relPath = toPosix(pathIn(folder, filePath))
  let oldRelPath: string | null = null
  if (call.subject.includes(MOVED)) {
    const [fromRaw, toRaw] = call.subject.split(MOVED)
    if (fromRaw && toRaw) {
      oldRelPath = toPosix(pathIn(folder, fromRaw))
      relPath = toPosix(pathIn(folder, toRaw))
    }
  }

  const added = call.lines?.added ?? 0
  const removed = call.lines?.removed ?? 0
  const existing = (oldRelPath !== null ? byPath.get(oldRelPath) : undefined) ?? byPath.get(relPath)

  if (existing === undefined) {
    const { name, place } = splitPath(relPath)
    const kind: TurnFileKind =
      oldRelPath !== null
        ? 'renamed'
        : words.verb === 'create'
          ? 'created'
          : words.verb === 'delete'
            ? 'deleted'
            : 'modified'
    addEntry(relPath, {
      path: relPath,
      fullPath: filePath,
      name,
      folder: place,
      oldPath: oldRelPath,
      kind,
      added,
      removed,
    })
    return
  }

  if (oldRelPath !== null && oldRelPath !== relPath && byPath.has(oldRelPath)) {
    byPath.delete(oldRelPath)
    const index = order.indexOf(oldRelPath)
    if (index !== -1) order[index] = relPath
  }

  if (words.verb === 'delete') {
    if (existing.kind === 'created') {
      byPath.delete(relPath)
      const index = order.indexOf(relPath)
      if (index !== -1) order.splice(index, 1)
      return
    }
    existing.kind = 'deleted'
  } else if (oldRelPath !== null) {
    if (existing.kind !== 'created') {
      existing.kind = 'renamed'
      existing.oldPath = existing.oldPath ?? oldRelPath
    }
  } else if (words.verb === 'create' && existing.kind === 'deleted') {
    existing.kind = 'modified'
  }

  const { name, place } = splitPath(relPath)
  existing.path = relPath
  existing.fullPath = filePath
  existing.name = name
  existing.folder = place
  existing.added += added
  existing.removed += removed
  byPath.set(relPath, existing)
}

/**
 * Aggregates changed files per finished assistant turn and maps each summary to
 * the item id immediately before which the card should render (or
 * `TURN_CHANGES_TAIL` for the final finished turn).
 */
export function turnChangesMap(
  items: readonly ShownItem[],
  folder: string,
  latestFinished: boolean,
): Map<string, TurnChanges> {
  const result = new Map<string, TurnChanges>()
  let turnStart = 0

  const flushTurn = (start: number, endExclusive: number, anchorId: string, turnKey: string) => {
    const files = collectTurnFiles(items.slice(start, endExclusive), folder)
    if (files.length === 0) return
    result.set(anchorId, {
      id: `turn-changes:${turnKey}`,
      files,
      added: files.reduce((sum, file) => sum + file.added, 0),
      removed: files.reduce((sum, file) => sum + file.removed, 0),
    })
  }

  for (let index = 0; index < items.length; index += 1) {
    const item = items[index]!
    if (item.kind === 'message' && index > turnStart) {
      const previous = items[index - 1]!
      const hasEnd = previous.kind === 'ended' || previous.kind === 'stopped'
      const anchor = hasEnd ? previous.id : item.id
      const turnKey = items[turnStart]?.id ?? String(turnStart)
      flushTurn(turnStart, index, anchor, turnKey)
      turnStart = index
    }
  }

  if (latestFinished && turnStart < items.length) {
    const last = items.at(-1)!
    const hasEnd = last.kind === 'ended' || last.kind === 'stopped'
    const anchor = hasEnd ? last.id : TURN_CHANGES_TAIL
    const turnKey = items[turnStart]?.id ?? String(turnStart)
    flushTurn(turnStart, items.length, anchor, turnKey)
  }

  return result
}
