import { create } from 'zustand'
import {
  chatCodeFontMetrics,
  DEFAULT_FONT_SETTINGS,
  diffFontMetrics,
  editorFontMetrics,
  rootFontSizePx,
  sameFontSettings,
  UI_FONT_SIZE,
  withFontSettingsChange,
  type FontSettings,
  type FontSettingsChange,
} from '../../shared/fonts'
import { api } from '../lib/api'
import { codeFontFamily, uiFontFamily } from '../terminal/terminal-font'

/** Applies the chosen interface and code font families and sizes to the document root. */
export function applyFontsToDocument(settings: FontSettings): void {
  const root = document.documentElement.style
  const editor = editorFontMetrics(settings.codeFontSize)
  const diff = diffFontMetrics(settings.codeFontSize)
  const chatCode = chatCodeFontMetrics(settings.codeFontSize)

  root.setProperty('--ui-font-family', uiFontFamily(settings.uiFont))
  root.setProperty('--code-font-family', codeFontFamily(settings.codeFont))
  root.setProperty('--code-font-size', `${settings.codeFontSize}px`)
  root.setProperty('--editor-font-size', `${editor.fontSize}px`)
  root.setProperty('--editor-line-height', `${editor.lineHeight}px`)
  root.setProperty('--diff-font-size', `${diff.fontSize}px`)
  root.setProperty('--diff-line-height', `${diff.lineHeight}px`)
  root.setProperty('--chat-code-font-size', `${chatCode.fontSize}px`)
  root.setProperty('--chat-code-line-height', `${chatCode.lineHeight}px`)
  root.fontSize =
    settings.uiFontSize === UI_FONT_SIZE.default ? '' : `${rootFontSizePx(settings.uiFontSize)}px`
}

interface FontStoreState {
  settings: FontSettings
  /** Applies the saved font settings and follows changes. Runs before the page first draws. */
  initialize(): Promise<void>
  /** Updates one or more font settings, which apply at once and are saved for the next start. */
  update(change: FontSettingsChange): void
  /** Restores all interface and code font settings to Hoot's defaults. */
  reset(): void
}

/** The font families and sizes active in the window, synced with the main process. */
export const useFontStore = create<FontStoreState>((set, get) => {
  const apply = (settings: FontSettings) => {
    set({ settings })
    applyFontsToDocument(settings)
  }
  return {
    settings: { ...DEFAULT_FONT_SETTINGS },

    async initialize() {
      api.onFontsChanged(apply)
      apply(await api.getFonts())
    },

    update(change) {
      const next = withFontSettingsChange(get().settings, change)
      if (sameFontSettings(next, get().settings)) return
      apply(next)
      api.setFonts(change)
    },

    reset() {
      get().update(DEFAULT_FONT_SETTINGS)
    },
  }
})
