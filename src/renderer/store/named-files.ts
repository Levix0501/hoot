import { useEffect } from 'react'
import { create } from 'zustand'
import { api } from '../lib/api'
import { usedAs } from '../lib/file-mentions'
import { filesInChat, useChatViews } from './chat-view-store'

/** The full paths of files, by what an agent names them; `null` for a name that no file has. */
type NamedFiles = Readonly<Record<string, string | null>>

/** What the agents of the sessions name, as far as it was looked for. */
const useNamedFiles = create<Readonly<Record<string, NamedFiles>>>()(() => ({}))

/** The names to look for, by session: those of all that comes into a chat at once go together. */
const wanted = new Map<string, Set<string>>()

/** How many names go together at most. */
const MOST_NAMES = 1_000

/** The files that `names` name for a session: at those paths, or used by its agent (see `usedAs`). */
async function find(sessionId: string, names: readonly string[]): Promise<NamedFiles> {
  const found = await api.findNamedFiles(sessionId, names)
  const files = new Map(names.map((name, index) => [name, found[index] ?? null]))
  const used = filesInChat(sessionId)
  const others = names.flatMap((name) => {
    const file = files.get(name) === null ? usedAs(name, used) : null
    return file === null ? [] : [{ name, file }]
  })
  if (others.length > 0) {
    // They can be gone since.
    const there = await api.findNamedFiles(
      sessionId,
      others.map(({ file }) => file),
    )
    others.forEach(({ name }, index) => files.set(name, there[index] ?? null))
  }
  return Object.fromEntries(files)
}

/** Looks for all that is wanted. */
function findWanted(): void {
  const all = [...wanted]
  wanted.clear()
  for (const [sessionId, names] of all) {
    const list = [...names]
    for (let at = 0; at < list.length; at += MOST_NAMES) {
      find(sessionId, list.slice(at, at + MOST_NAMES)).then(
        (files) =>
          useNamedFiles.setState((state) => ({ [sessionId]: { ...state[sessionId], ...files } })),
        (error: unknown) => console.error('Could not look for files:', error),
      )
    }
  }
}

function want(sessionId: string, names: readonly string[]): void {
  if (names.length === 0) return
  if (wanted.size === 0) queueMicrotask(findWanted)
  wanted.set(sessionId, new Set([...(wanted.get(sessionId) ?? []), ...names]))
}

/** The full path of the file that a session's agent names `name`; `null` where none is there, or until that is known. */
export function useNamedFile(sessionId: string, name: string): string | null {
  const file = useNamedFiles((state) => state[sessionId]?.[name])
  useEffect(() => {
    if (file === undefined) want(sessionId, [name])
  }, [sessionId, name, file])
  return file ?? null
}

/** What `useNamedFile` has for a name, as far as it was looked for. */
export function knownFile(sessionId: string, name: string): string | null {
  return useNamedFiles.getState()[sessionId]?.[name] ?? null
}

/** Looks again for what a session's agent named that was not there, as it can have made that since. */
export function findNamedFilesAgain(sessionId: string): void {
  const files = useNamedFiles.getState()[sessionId] ?? {}
  want(
    sessionId,
    Object.keys(files).filter((name) => files[name] === null),
  )
}

useChatViews.subscribe(({ views }) => {
  const files = useNamedFiles.getState()
  const left = Object.entries(files).filter(([sessionId]) => views[sessionId] !== undefined)
  if (left.length < Object.keys(files).length) {
    useNamedFiles.setState(Object.fromEntries(left), true)
  }
})
