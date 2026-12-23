import { PointerSensor, type PointerSensorProps } from '@dnd-kit/core'

/**
 * dnd-kit's pointer sensor, with Escape cancelling a drag wherever the
 * keyboard focus is. dnd-kit's own listens for Escape on the document, which
 * the key does not reach from a focused terminal: the terminal takes it, and
 * sends it to its program, which an agent takes for an interrupt. Once a drag
 * is cancelled, the sensor goes on following the pointer until it is let go
 * of, telling nothing more.
 */
export class DragSensor extends PointerSensor {
  /**
   * A finger drags nothing: it scrolls what it moves on, which would cancel
   * its drag as soon as it started.
   */
  static activators: typeof PointerSensor.activators = PointerSensor.activators.map(
    ({ eventName, handler }) => ({
      eventName,
      handler: (event, options) =>
        event.nativeEvent.pointerType !== 'touch' && handler(event, options),
    }),
  )

  constructor(props: PointerSensorProps) {
    let ended = false
    const end = (tell: () => void) => {
      window.removeEventListener('keydown', onKeyDown, true)
      if (ended) return
      ended = true
      tell()
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      end(props.onCancel)
    }
    super({
      ...props,
      onStart: (coordinates) => {
        window.addEventListener('keydown', onKeyDown, true)
        props.onStart(coordinates)
      },
      onMove: (coordinates) => {
        if (!ended) props.onMove(coordinates)
      },
      onEnd: () => end(props.onEnd),
      onCancel: () => end(props.onCancel),
    })
  }
}
