import { createFileTreeIconResolver, getBuiltInSpriteSheet } from '@pierre/trees'
import { useLayoutEffect } from 'react'
import { cn } from '../lib/utils'
import './file-type-icon.css'

const { resolveIcon } = createFileTreeIconResolver()

/** The shapes of the icons, which those that show refer to. */
let shapes: HTMLElement | null = null

/** Puts the shapes into the page, once. */
function addShapes(): void {
  if (shapes !== null) return
  shapes = document.createElement('div')
  shapes.className = 'absolute size-0 overflow-hidden'
  shapes.innerHTML = getBuiltInSpriteSheet('complete')
  document.body.append(shapes)
}

/** The icon of a file by its name, as in the file panel's tree. */
export function FileTypeIcon({ name, className }: { name: string; className?: string }) {
  useLayoutEffect(addShapes, [])
  const { name: shape, token } = resolveIcon('file-tree-icon-file', name)
  return (
    <svg
      viewBox="0 0 16 16"
      className={cn('file-type-icon size-4 shrink-0', className)}
      aria-hidden
      data-type={token}
    >
      <use href={`#${shape}`} />
    </svg>
  )
}
