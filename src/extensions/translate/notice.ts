import { CONTENTS, icon, styledRoot, SURFACE } from './look'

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

const STYLE = `
  ${CONTENTS}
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
    ${SURFACE}
  }
  p {
    flex: 1;
    min-width: 0;
    margin: 4px 0;
    overflow-wrap: anywhere;
  }
  button.close {
    padding: 0 6px;
    background: none;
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
    const root = styledRoot(host, STYLE)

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
    end.append(icon('cross'))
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
