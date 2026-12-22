import '@xterm/xterm/css/xterm.css'
import './index.css'
import { ThemeProvider } from 'next-themes'
import { StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { DatabaseErrorPage } from './components/database-error-page'
import { WindowControls } from './components/window-controls'
import { WindowControlsPlaceholder } from './components/window-controls-placeholder'
import { api } from './lib/api'
import { useAppStore } from './store/app-store'
import { startAutoStart } from './store/auto-start'
import { useBuiltins } from './store/builtins-store'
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

// The top row leaves room at its right end for the window's own buttons (index.css).
document.documentElement.dataset.windowControls = api.windowControls

const startup = await api.getStartupState()
if (startup.kind === 'database-error') {
  render(<DatabaseErrorPage message={startup.message} path={startup.path} />)
} else {
  // Terminals measure their cells with their font when they open, and the
  // sidebar opens as it was left, with the other computers' groups.
  await Promise.all([
    loadTerminalFont(),
    useAppStore.getState().initializeWindow(),
    useRemoteStore.getState().initialize(),
  ])
  render(<App />)
  startAutoStart()
  useBuiltins
    .getState()
    .initialize()
    .catch((error: unknown) => console.error('Could not read the prompts and skills:', error))
}
