import { useEffect } from 'react'
import { isMarkdownPath } from '../../shared/files'
import { api } from './api'

/** Whether a drag carries files, as one from Finder does. */
function carriesFiles(event: DragEvent): boolean {
  return event.dataTransfer?.types.includes('Files') === true
}

/**
 * Opens the Markdown files dropped on the window where nothing on it takes
 * them, as a session's terminal takes their paths: each where Hoot opens it
 * (see `HootApi.openFiles`). Files of other kinds are left alone.
 */
export function useMarkdownDrops(): void {
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (event.defaultPrevented || !carriesFiles(event)) return
      event.preventDefault()
      event.dataTransfer!.dropEffect = 'copy'
    }
    const onDrop = (event: DragEvent) => {
      if (event.defaultPrevented || !carriesFiles(event)) return
      event.preventDefault()
      const paths = Array.from(event.dataTransfer!.files)
        .filter((file) => isMarkdownPath(file.name))
        .map((file) => api.pathForFile(file))
        .filter((path) => path !== '')
      if (paths.length > 0) api.openFiles(paths)
    }
    window.addEventListener('dragover', onDragOver)
    window.addEventListener('drop', onDrop)
    return () => {
      window.removeEventListener('dragover', onDragOver)
      window.removeEventListener('drop', onDrop)
    }
  }, [])
}
