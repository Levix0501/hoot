// As the main window's page, so that the stylesheet the two pages share has
// the same rules in the same order: the terminal's, then the interface's.
import '@xterm/xterm/css/xterm.css'
import './index.css'
import { ThemeProvider } from 'next-themes'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { entryName } from '../shared/files'
import { DocumentWindow } from './components/document-window'
import { WindowControls } from './components/window-controls'
import { WindowControlsPlaceholder } from './components/window-controls-placeholder'
import { api } from './lib/api'
import { Toasts } from './lib/toast'
import { setFileOpener } from './store/files-store'

// The page of a document window (see `document-window.tsx`).

// The top row leaves room at its right end for the window's own buttons (index.css).
document.documentElement.dataset.windowControls = api.windowControls

// The files the document's links lead to open where Hoot opens a file it is
// asked to: in a tab of the main window, in a window of their own, or in
// Finder (see `HootApi.openLinkedFile`).
setFileOpener((folder, path) => api.openLinkedFile(folder, path))

const file = await api.getDocument()
if (file !== null) {
  document.title = entryName(file.entry)
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {/* The appearance in effect, as in the main window (see main.tsx). */}
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        <DocumentWindow folder={file.folder} entry={file.entry} />
        <WindowControlsPlaceholder />
        <WindowControls />
        <Toasts />
      </ThemeProvider>
    </StrictMode>,
  )
}
