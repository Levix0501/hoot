import { useEffect } from 'react'
import type { BrowserExtension } from '../../../shared/browser-extensions'
import PuzzleIcon from '../../assets/chromium-icons/extension.svg?react'
import { cn } from '../../lib/utils'
import { readExtensions, useExtensionStore } from '../../store/extension-store'

/** The puzzle piece that stands for extensions in Chrome's toolbar. */
export { PuzzleIcon }

/** An extension's icon, or the puzzle piece for one that has none. */
export function ExtensionIcon({ icon, className }: { icon: string | null; className?: string }) {
  if (icon === null) return <PuzzleIcon className={cn('size-4 shrink-0', className)} aria-hidden />
  return (
    <img
      src={icon}
      alt=""
      draggable={false}
      className={cn('size-4 shrink-0 object-contain', className)}
    />
  )
}

/**
 * The extensions there are, on or off; `null` until they were read. They are
 * read as what shows them opens, and as the window gets the focus again, such
 * as from Chrome, where the user may have added one.
 */
export function useExtensions(): readonly BrowserExtension[] | null {
  useEffect(() => {
    const read = () => void readExtensions()
    read()
    window.addEventListener('focus', read)
    return () => window.removeEventListener('focus', read)
  }, [])
  return useExtensionStore((state) => state.extensions)
}
