import type { ClipboardEvent } from 'react'
import { api } from './api'

/** The path of the file that is pasted, when one was copied in Finder or File Explorer; empty otherwise. */
export function pastedFilePath(event: ClipboardEvent): string {
  const [file] = event.clipboardData.files
  return file === undefined ? '' : api.pathForFile(file)
}
