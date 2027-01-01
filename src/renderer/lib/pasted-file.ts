import type { ClipboardEvent } from 'react'
import { api } from './api'

/** The path of the file that is pasted, when one was copied in Finder or File Explorer; empty otherwise. */
export function pastedFilePath(event: ClipboardEvent): string {
  const [file] = event.clipboardData.files
  return file === undefined ? '' : api.pathForFile(file)
}

/**
 * Whether files are what is pasted in a message: those that were copied, or a
 * picture. What is copied elsewhere, such as cells of a sheet, can come as a
 * picture beside its text, which is pasted then.
 */
export function pastesFiles(data: DataTransfer): boolean {
  const files = Array.from(data.files)
  if (files.length === 0) return false
  return data.getData('text/plain') === '' || files.some((file) => api.pathForFile(file) !== '')
}
