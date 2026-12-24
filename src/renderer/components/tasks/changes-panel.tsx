import { XIcon } from 'lucide-react'
import { useCallback, useEffect, useRef } from 'react'
import { useMessages } from '../../lib/messages'
import { focusCurrentTerminal } from '../../store/app-store'
import { Button } from '../ui/button'
import { AreaPanel } from './area-panel'
import { rowOf } from './fly'
import { ChangesTitle, ChangesView, useItemChanges } from './work-changes'
import { useWorkItem } from './work-panel'

/** The attribute the changes' panel has, which what happens on the page around it goes by. */
export const CHANGES_PANEL = 'data-changes-panel'

/**
 * An issue's changes (see `ChangesView`) over the main area (see
 * `AreaPanel`). A press anywhere else closes the panel and goes on to what it
 * pressed, but for those in menus, which lie outside the window's root, as
 * its own do. Esc closes it too, but not while a menu is open, and the
 * keyboard goes back to the issue's row on the Tasks page, or to what any
 * other page shows. It closes once its issue is done, as once merged, or its
 * worktree goes.
 */
export function ChangesPanel({ issueId, onClose }: { issueId: number; onClose(): void }) {
  const t = useMessages()
  const item = useWorkItem(issueId)
  const changes = useItemChanges(item)
  const panelRef = useRef<HTMLDivElement>(null)

  /** Closes it, the keyboard going back to its issue's row, or to what the page shows. */
  const close = useCallback(() => {
    const row = rowOf(issueId)
    onClose()
    if (row === null) focusCurrentTerminal()
    else row.querySelector('button')?.focus({ preventScroll: true })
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

  const gone = item === null || item.worktree === null || item.worktree.deleting
  useEffect(() => {
    if (gone) onClose()
  }, [gone, onClose])

  return (
    <AreaPanel
      ref={panelRef}
      aria-label={item?.issue.title}
      className="flex-col"
      {...{ [CHANGES_PANEL]: issueId }}
      testId="changes-panel"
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
              aria-label={t.common.close}
              className="ms-0.5"
              data-testid="changes-panel-close"
            >
              <XIcon />
            </Button>
          }
        />
      )}
    </AreaPanel>
  )
}
