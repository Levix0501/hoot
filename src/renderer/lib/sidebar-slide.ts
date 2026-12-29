/**
 * The transitions of the sidebar and of the space it takes beside the main
 * area, none where it comes out over that, which run while the sidebar slides
 * in or out, or slides to a new width.
 */
export function sidebarSlide(): Animation[] {
  const parts = document.querySelectorAll(
    '[data-slot="sidebar-gap"], [data-slot="sidebar-container"]',
  )
  return [...parts].flatMap((part) => part.getAnimations())
}

/**
 * The slides of the main area's right side, which run while it or its file
 * tree slides in or out at the window's right edge, or goes to a new width.
 */
export function rightSideSlide(): Animation[] {
  const side = document.querySelector('[data-right-side]')
  const cards = side?.querySelectorAll('[data-right-panes], [data-file-tree], [data-file-panel]')
  return [side, ...(cards ?? [])].flatMap((card) => card?.getAnimations() ?? [])
}

/** Resolves once `slide` runs no more, also when it turned back half way. */
async function slideEnded(slide: () => Animation[]): Promise<void> {
  for (let running = slide(); running.length > 0; running = slide()) {
    await Promise.allSettled(running.map((animation) => animation.finished))
  }
}

/** Resolves once the sidebar has stopped sliding, also when it turned back half way. */
export function sidebarSlideEnded(): Promise<void> {
  return slideEnded(sidebarSlide)
}

/** Resolves once the main area's right side has stopped sliding, also when it turned back half way. */
export function rightSideSlideEnded(): Promise<void> {
  return slideEnded(rightSideSlide)
}
