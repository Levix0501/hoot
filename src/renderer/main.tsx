import '@xterm/xterm/css/xterm.css'
import './index.css'
import { ThemeProvider } from 'next-themes'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { terminalFontOf } from '../shared/fonts'
import { App } from './App'
import { DatabaseErrorPage } from './components/database-error-page'
import { loadDescriptionEditor } from './components/issues/description-editor'
import { WindowControls } from './components/window-controls'
import { WindowControlsPlaceholder } from './components/window-controls-placeholder'
import { api } from './lib/api'
import { watchScrollbars } from './lib/scrollbars'
import { useAppStore } from './store/app-store'
import { startAutoStart } from './store/auto-start'
import { useBuiltins } from './store/builtins-store'
import { startChatViews } from './store/chat-view-store'
import { useFontStore } from './store/font-store'
import { useLanguageStore } from './store/language-store'
import { useRemoteStore } from './store/remote-store'
import { loadTerminalFont } from './terminal/terminal-font'

function render(content: ReactNode): void {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {/*
        The interface takes the appearance in effect: the one picked in the
        settings, or macOS's. The main process applies it to the window, whose
        `prefers-color-scheme` follows it; index.html sets it before the first
        paint, and the provider keeps it up when it changes.
      */}
      <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
        {content}
        <WindowControlsPlaceholder />
        <WindowControls />
      </ThemeProvider>
    </StrictMode>,
  )
}

/** Shows the page, in its language: a function, as a module may not wait for that (see `setLanguage`). */
async function start(): Promise<void> {
  const [startup] = await Promise.all([
    api.getStartupState(),
    useLanguageStore.getState().initialize(),
    useFontStore.getState().initialize(),
  ])
  if (startup.kind === 'database-error') {
    render(<DatabaseErrorPage message={startup.message} path={startup.path} />)
    return
  }
  // Terminals measure their cells with their font when they open, and the
  // sidebar opens as it was left, with the other computers' groups.
  await Promise.all([
    loadTerminalFont(terminalFontOf(useFontStore.getState().settings)),
    useAppStore.getState().initializeWindow(),
    useRemoteStore.getState().initialize(),
  ])
  render(<App />)
  startAutoStart()
  startChatViews()
  useBuiltins
    .getState()
    .initialize()
    .catch((error: unknown) => console.error('Could not read the prompts and skills:', error))
  requestIdleCallback(() => void loadDescriptionEditor())
}

// The top row leaves room at its right end for the window's own buttons (index.css).
document.documentElement.dataset.windowControls = api.windowControls
watchScrollbars()
void start()
