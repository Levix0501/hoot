/** What a notice says, and what can be done about it. */
export interface NoticeContent {
  text: string
  /** Why, in the words of who said so. */
  reason?: string
  /** What else it offers beside closing it. */
  action?: { label: string; run: () => void }
  /** What the button that closes it is called, for those who do not see it. */
  close: string
  /** The user closed it. */
  onClose?: () => void
  /** How long it is shown when nobody closes it; without it, as long as nobody does. */
  lastsMs?: number
}

/** As Hoot's own popovers look (see src/renderer/index.css), in the colors of the system rather than of the page. */
const STYLE = `
  :host {
    all: initial;
    position: fixed;
    inset: auto 0 24px;
    display: flex;
    align-items: center;
    gap: 12px;
    box-sizing: border-box;
    width: max-content;
    max-width: min(480px, calc(100vw - 32px));
    margin: 0 auto;
    padding: 8px 8px 8px 16px;
    border-radius: 12px;
    box-shadow: 0 8px 24px rgb(0 0 0 / 18%), 0 0 0 1px light-dark(rgb(0 0 0 / 8%), rgb(255 255 255 / 12%));
    background: light-dark(oklch(1 0 0), oklch(0.297 0 0));
    color: light-dark(oklch(0.226 0.007 258.365), oklch(1 0 0));
    color-scheme: light dark;
    font: 14px/20px -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 4px 0;
    overflow-wrap: anywhere;
  }
  small {
    display: block;
    opacity: 0.6;
    font-size: 13px;
  }
  button {
    display: flex;
    align-items: center;
    flex: none;
    height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: 8px;
    outline: none;
    background: light-dark(oklch(0.226 0.007 258.365 / 7%), oklch(1 0 0 / 10%));
    color: inherit;
    font: inherit;
    font-weight: 500;
  }
  button:hover {
    background: light-dark(oklch(0.226 0.007 258.365 / 12%), oklch(1 0 0 / 16%));
  }
  button:focus-visible {
    box-shadow: 0 0 0 3px oklch(0.626 0.188 259.456 / 50%);
  }
  button.close {
    padding: 0 6px;
    background: none;
  }
  svg {
    width: 16px;
    height: 16px;
    fill: none;
    stroke: currentColor;
    stroke-width: 2;
    stroke-linecap: round;
  }
`

/** The one notice over a page, which none of the page's own styles reach. */
export class Notice {
  private host: HTMLElement | null = null
  private hiding = 0

  get isShown(): boolean {
    return this.host !== null
  }

  show({ text, reason, action, close, onClose, lastsMs }: NoticeContent): void {
    this.hide()
    const host = document.createElement('hoot-notice')
    // Over everything else in the page, whatever is on top there.
    host.popover = 'manual'
    host.role = 'status'
    const root = host.attachShadow({ mode: 'closed' })
    const style = new CSSStyleSheet()
    style.replaceSync(STYLE)
    root.adoptedStyleSheets = [style]

    const said = document.createElement('p')
    said.textContent = text
    if (reason !== undefined && reason !== '') {
      const why = document.createElement('small')
      why.textContent = reason
      said.append(why)
    }
    const button = (run: () => void): HTMLButtonElement => {
      const made = document.createElement('button')
      made.type = 'button'
      made.addEventListener('click', () => {
        this.hide()
        run()
      })
      return made
    }
    root.append(said)
    if (action !== undefined) {
      const act = button(action.run)
      act.textContent = action.label
      root.append(act)
    }
    const end = button(() => onClose?.())
    end.className = 'close'
    end.ariaLabel = close
    const cross = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    cross.setAttribute('viewBox', '0 0 24 24')
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', 'M18 6 6 18M6 6l12 12')
    cross.append(path)
    end.append(cross)
    root.append(end)

    // Beside the body, whose changes are followed.
    document.documentElement.append(host)
    host.showPopover()
    this.host = host
    if (lastsMs !== undefined) this.hiding = setTimeout(() => this.hide(), lastsMs)
  }

  hide(): void {
    clearTimeout(this.hiding)
    this.host?.remove()
    this.host = null
  }
}
