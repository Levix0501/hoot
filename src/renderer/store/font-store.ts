import { create } from 'zustand'
import {
  chatCodeLineHeight,
  DEFAULT_FONT_SETTINGS,
  diffLineHeight,
  editorLineHeight,
  rootFontSizePx,
  sameFontSettings,
  withFontSettingsChange,
  type FontSettings,
  type FontSettingsChange,
} from '../../shared/fonts'
import { api } from '../lib/api'
import { codeFontFamily, contentFontFamily, uiFontFamily } from '../terminal/terminal-font'

/** Applies the chosen font families and sizes of the interface, content and code to the document root. */
export function applyFontsToDocument(settings: FontSettings): void {
  const root = document.documentElement.style
  root.setProperty('--ui-font-family', uiFontFamily(settings.uiFont))
  root.setProperty('--content-font-family', contentFontFamily(settings.contentFont))
  root.setProperty('--content-font-size', `${settings.contentFontSize}px`)
  root.setProperty('--code-font-family', codeFontFamily(settings.codeFont))
  root.setProperty('--code-font-size', `${settings.codeFontSize}px`)
  root.setProperty('--editor-line-height', `${editorLineHeight(settings.codeFontSize)}px`)
  root.setProperty('--diff-line-height', `${diffLineHeight(settings.codeFontSize)}px`)
  root.setProperty('--chat-code-line-height', `${chatCodeLineHeight(settings.codeFontSize)}px`)
  root.fontSize = `${rootFontSizePx(settings.uiFontSize)}px`
}

interface FontStoreState {
  settings: FontSettings
  /** Applies the saved font settings and follows changes. Runs before the page first draws. */
  initialize(): Promise<void>
  /** Updates one or more font settings, which apply at once and are saved for the next start. */
  update(change: FontSettingsChange): void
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
  }
})
