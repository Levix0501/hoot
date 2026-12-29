import { ArrowLeft02Icon, SettingsIcon } from '@hugeicons/core-free-icons'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { BROWSER_PARTITION } from '../../../shared/browser'
import { popupSize, type ExtensionButton, type PopupSize } from '../../../shared/browser-extensions'
import { api } from '../../lib/api'
import { contentsIdOf } from '../../lib/browser-requests'
import { useMessages } from '../../lib/messages'
import { cn } from '../../lib/utils'
import { focusAfterOverlay } from '../../store/app-store'
import { contentsIdIn, type BrowserTab, type WebviewElement } from '../../store/browser-store'
import { turnExtension, useExtensionStore } from '../../store/extension-store'
import { Icon } from '../icon'
import { Button } from '../ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '../ui/popover'
import { Switch } from '../ui/switch'
import { ExtensionIcon, PuzzleIcon, useExtensions } from './extension-list'

const ROW =
  'flex h-9 w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2 text-left outline-none hover:bg-accent focus-visible:bg-accent'

/** An extension that is on, as its button is on the tab with the web contents `contentsId`. */
function ExtensionRow({
  button,
  contentsId,
  onPress,
}: {
  button: ExtensionButton
  /** `null` for a tab without a page, on which it does nothing. */
  contentsId: number | null
  onPress: () => void
}) {
  const look = { ...button, ...(contentsId !== null && button.tabs[contentsId]) }
  const { badge, badgeColor, badgeTextColor } = look
  return (
    <button
      type="button"
      className={cn(ROW, 'disabled:pointer-events-none disabled:opacity-50')}
      disabled={contentsId === null || !look.enabled}
      onClick={onPress}
      data-testid="extension"
      data-extension-id={button.id}
    >
      <ExtensionIcon icon={look.icon} />
      <span className="min-w-0 flex-1 truncate">{button.name}</span>
      {badge !== '' && (
        <span
          className="rounded-sm bg-foreground px-1 text-[10px] leading-4 font-medium text-background"
          style={
            badgeColor === null
              ? undefined
              : {
                  backgroundColor: badgeColor,
                  color: badgeTextColor ?? `contrast-color(${badgeColor})`,
                }
          }
          data-testid="extension-badge"
        >
          {badge}
        </span>
      )}
    </button>
  )
}

/** Every extension there is, each with a switch that turns it on or off. */
function ExtensionSwitches() {
  const t = useMessages()
  const extensions = useExtensions()
  return (
    <div className="flex max-h-96 min-h-0 flex-col overflow-y-auto px-1 fade-y-2/popover before:-mb-1 after:-mt-1">
      {extensions?.map((extension) => (
        <label key={extension.id} className={ROW}>
          <ExtensionIcon icon={extension.icon} />
          <span className="min-w-0 flex-1 truncate">{extension.name}</span>
          <Switch
            size="sm"
            checked={extension.on}
            onCheckedChange={(on) => void turnExtension(extension, on)}
            data-testid="extension-switch"
            data-extension-id={extension.id}
          />
        </label>
      ))}
      {extensions?.every(({ own }) => own) && (
        <p className="px-2 py-2 text-muted-foreground">{t.browser.extensions.none}</p>
      )}
    </div>
  )
}

/**
 * The page that opens from an extension's button, at `url`: as large as its
 * content, and unseen until it says how large that is.
 */
function ExtensionPopup({
  url,
  size,
  onSize,
  onClose,
}: {
  url: string
  size: PopupSize | null
  onSize: (size: PopupSize) => void
  onClose: () => void
}) {
  const ref = useRef<WebviewElement | null>(null)
  const resize = useEffectEvent(onSize)
  const close = useEffectEvent(onClose)

  useEffect(() => {
    const webview = ref.current
    if (webview === null) return
    const stopRequests = api.onExtensionPopupRequested((contentsId, request) => {
      if (contentsId !== contentsIdIn(webview)) return
      if (request.kind === 'close') close()
      else resize(popupSize(request))
    })
    const focus = () => webview.focus()
    const end = () => close()
    webview.addEventListener('dom-ready', focus)
    // The page closed itself, or did not load.
    webview.addEventListener('close', end)
    webview.addEventListener('did-fail-load', end)
    return () => {
      stopRequests()
      webview.removeEventListener('dom-ready', focus)
      webview.removeEventListener('close', end)
      webview.removeEventListener('did-fail-load', end)
    }
  }, [])

  return (
    <webview
      ref={(node) => {
        ref.current = node as WebviewElement | null
      }}
      src={url}
      partition={BROWSER_PARTITION}
      // Present, so that what the page opens reaches Hoot, which opens it in a tab.
      {...({ allowpopups: '' } as unknown as { allowpopups?: boolean })}
      className={cn(
        size === null
          ? 'pointer-events-none absolute size-px opacity-0'
          : 'max-h-(--available-height) max-w-(--available-width)',
      )}
      style={size ?? undefined}
      data-testid="extension-popup"
    />
  )
}

/**
 * The puzzle piece in a browser tab's toolbar, and what it opens: the
 * extensions that are on, each of which opens its page in the list's place or
 * does its work at once; and from there, or first when none is on, every
 * extension there is, to turn on: those that come with Hoot, and those the
 * user has in Chrome.
 */
export function ExtensionsMenu({ tab }: { tab: BrowserTab }) {
  const t = useMessages()
  const buttons = useExtensionStore((state) => state.buttons)
  const [open, setOpen] = useState(false)
  const [managing, setManaging] = useState(false)
  /** The address of the page that opens from the button pressed, and its size once it has one. */
  const [popup, setPopup] = useState<string | null>(null)
  const [size, setSize] = useState<PopupSize | null>(null)
  const contentsId = contentsIdOf(tab.id)

  const close = () => setOpen(false)
  const press = async ({ id }: ExtensionButton) => {
    if (contentsId === null || popup !== null) return
    const url = await api.pressExtensionButton(id, contentsId)
    if (url === null) close()
    else setPopup(url)
  }

  return (
    // Modal, so that a press on a web page below it closes it too.
    <Popover
      modal
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        if (!next) return
        setManaging(buttons.length === 0)
        setPopup(null)
        setSize(null)
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={t.browser.extensions.title}
            data-testid="browser-extensions"
          />
        }
      >
        <PuzzleIcon aria-hidden />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        className={cn(
          'max-h-(--available-height) gap-0 p-0',
          size === null ? 'w-72' : 'w-auto overflow-hidden rounded-md',
        )}
        finalFocus={focusAfterOverlay}
        aria-label={t.browser.extensions.title}
        data-testid="extensions-menu"
      >
        {popup !== null && (
          <ExtensionPopup url={popup} size={size} onSize={setSize} onClose={close} />
        )}
        {size === null && managing && (
          <>
            <div className="shrink-0 border-b p-1">
              {buttons.length === 0 ? (
                <p className="flex h-9 items-center px-2 font-medium">
                  {t.browser.extensions.manage}
                </p>
              ) : (
                <button
                  type="button"
                  className={cn(ROW, 'font-medium')}
                  onClick={() => setManaging(false)}
                  data-testid="extensions-back"
                >
                  <Icon icon={ArrowLeft02Icon} className="size-4 text-muted-foreground" />
                  {t.browser.extensions.manage}
                </button>
              )}
            </div>
            <ExtensionSwitches />
          </>
        )}
        {size === null && !managing && (
          <>
            <div className="flex max-h-96 min-h-0 flex-col overflow-y-auto px-1 fade-y-2/popover before:-mb-1 after:-mt-1">
              {buttons.map((button) => (
                <ExtensionRow
                  key={button.id}
                  button={button}
                  contentsId={contentsId}
                  onPress={() => void press(button)}
                />
              ))}
            </div>
            <div className="shrink-0 border-t p-1">
              <button
                type="button"
                className={ROW}
                onClick={() => setManaging(true)}
                data-testid="extensions-manage"
              >
                <Icon icon={SettingsIcon} className="size-4 text-muted-foreground" />
                {t.browser.extensions.manage}
              </button>
            </div>
          </>
        )}
      </PopoverContent>
    </Popover>
  )
}
