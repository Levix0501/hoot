import { XIcon } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '../ui/button'
import { WORK_SCROLL } from './fly'
import { EDGE, PANEL_PAD } from './panel-place'
import { ChangesTitle, ChangesView, useItemChanges } from './work-changes'
import { boxIn, useWorkItem } from './work-panel'

/** The attribute the changes' panel has, which what happens on the page around it goes by. */
export const CHANGES_PANEL = 'data-changes-panel'

/**
 * Where the panel's top goes on `page`: where the issue's panel stops going
 * up, the work list's top less the panel's padding; `null` while the list
 * does not show, as on a page too narrow for it beside the chat.
 */
function ceilingIn(page: Element): number | null {
  const scroll = page.querySelector(`[${WORK_SCROLL}]`)
  if (scroll === null || scroll.getClientRects().length === 0) return null
  return boxIn(scroll, page).top - PANEL_PAD
}

/**
 * An issue's changes (see `ChangesView`) over the Tasks page, the window
 * dimmed around them: as wide as the page, from the work list's top to the
 * page's bottom. A press anywhere else closes it and goes on to what it
 * pressed, but for those in menus, which lie outside the window's root, as
 * its own do; the window has no drag area while it is open, so a press on
 * the top row closes it as well. Esc closes it too, but not while a menu is
 * open. It closes once its issue is done, as once merged, or its worktree
 * goes.
 */
export function ChangesPanel({ issueId, onClose }: { issueId: number; onClose(): void }) {
  const item = useWorkItem(issueId)
  const changes = useItemChanges(item)
  const panelRef = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(EDGE)

  // Under the page's top, before the window paints, and again as the page
  // changes size; where it was while the list does not show.
  useLayoutEffect(() => {
    const page = panelRef.current?.offsetParent
    if (page === null || page === undefined) return
    const lay = () => {
      const ceiling = ceilingIn(page)
      if (ceiling !== null) setTop(ceiling)
    }
    lay()
    const observer = new ResizeObserver(lay)
    observer.observe(page)
    return () => observer.disconnect()
  }, [])

  /** Closes it, the keyboard going back to its issue's row. */
  const close = useCallback(() => {
    const row = panelRef.current?.offsetParent?.querySelector<HTMLElement>(
      `[data-testid=work-row][data-issue-id="${issueId}"]`,
    )
    onClose()
    row?.focus({ preventScroll: true })
  }, [issueId, onClose])

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Element) || panelRef.current?.contains(target)) return
      if (target.closest('#root') === null) return
      close()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      const open = `[role=menu], [role=listbox], [role=dialog]:not([${CHANGES_PANEL}])`
      if (document.querySelector(open) !== null) return
      close()
    }
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [close])

  // The keyboard goes to the panel, from where Tab goes into it.
  useEffect(() => {
    panelRef.current?.focus({ preventScroll: true })
  }, [])

  const gone = item === null || item.worktree === null
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  return (
    <>
      <div
        className="pointer-events-none fixed inset-0 z-40 bg-black/15 dark:bg-black/40"
        data-testid="changes-panel-dim"
      />
      {/*
        The top row is the window's drag area, where a press goes to the
        system and never reaches the page. This takes it away while the panel
        is open. It comes last in the document, after every drag area, since a
        later one, such as the navigation's, would win over it.
      */}
      {createPortal(
        <div className="pointer-events-none fixed inset-0 [app-region:no-drag]" />,
        document.body,
      )}
      <div
        ref={panelRef}
        role="dialog"
        aria-label={item?.issue.title}
        tabIndex={-1}
        className="absolute z-50 flex flex-col overflow-hidden rounded-xl bg-background shadow-[0_24px_60px_-18px_rgb(0_0_0/0.35),0_8px_20px_-8px_rgb(0_0_0/0.12)] ring-1 ring-foreground/10 outline-none [app-region:no-drag]"
        style={{ top, left: EDGE, right: EDGE, bottom: EDGE }}
        {...{ [CHANGES_PANEL]: issueId }}
        data-testid="changes-panel"
        data-issue-id={issueId}
      >
        {item !== null && (
          <ChangesView
            item={item}
            changes={changes}
            lead={<ChangesTitle item={item} />}
            end={
              <Button
                variant="ghost"
                size="icon-sm"
                onClick={close}
                aria-label="Close"
                className="ms-0.5"
                data-testid="changes-panel-close"
              >
                <XIcon />
              </Button>
            }
          />
        )}
      </div>
    </>
  )
}
