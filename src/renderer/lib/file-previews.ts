import { create } from 'zustand'
import type { FilePreview } from '../../shared/files'
import { issueMediaPathType } from '../../shared/issue-media'
import { api } from './api'

/** A place in a file that a preview shows. */
export interface FilePlace {
  /** Its full path. */
  file: string
  /** The line, from 1; `null` for its start. */
  line: number | null
}

/** How many of them are kept, the last ones. */
const KEPT = 8

const usePreviews = create<ReadonlyMap<string, FilePreview | null>>()(() => new Map())

const keyOf = ({ file, line }: FilePlace) => `${line ?? ''}:${file}`

/** Whether a file is a picture that shows as one. */
export function isPictureFile(file: string): boolean {
  return issueMediaPathType(file)?.startsWith('image/') === true
}

/** Reads what the preview of a file shows, as it may be about to. */
export async function readPreview(place: FilePlace): Promise<void> {
  if (isPictureFile(place.file)) return
  const preview = await api.previewNamedFile(place.file, place.line)
  const key = keyOf(place)
  const others = [...usePreviews.getState()].filter(([other]) => other !== key)
  usePreviews.setState(new Map([...others.slice(1 - KEPT), [key, preview]]), true)
}

/** What the preview of a file shows; `null` for one without text, or until it is read. */
export function usePreview(place: FilePlace): FilePreview | null {
  return usePreviews((state) => state.get(keyOf(place)) ?? null)
}
