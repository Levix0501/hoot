import type { Active, DndContextProps, Over } from '@dnd-kit/core'
import type { Messages } from '../../shared/i18n/messages'

/**
 * What a screen reader says of things as they are dragged, by the names
 * `nameOf` gives them, in the language the page shows in: dnd-kit's own words
 * are English, and call things by their ids. Nothing is said of a place
 * without a name.
 */
export function dragAccessibility(
  t: Messages,
  nameOf: (thing: Active | Over) => string | undefined,
): DndContextProps['accessibility'] {
  const { canceled, dropped, howTo, movedOver, pickedUp } = t.common.dragging
  const say = (thing: Active, message: (name: string) => string) => {
    const name = nameOf(thing)
    return name === undefined ? undefined : message(name)
  }
  return {
    screenReaderInstructions: { draggable: howTo },
    announcements: {
      onDragStart: ({ active }) => say(active, pickedUp),
      onDragOver: ({ active, over }) => {
        const place = over === null ? undefined : nameOf(over)
        return place === undefined ? undefined : say(active, (name) => movedOver(name, place))
      },
      onDragEnd: ({ active }) => say(active, dropped),
      onDragCancel: ({ active }) => say(active, canceled),
    },
  }
}
