import { MODIFIER_KEYS } from '../lib/shortcuts'
import { Kbd, KbdGroup } from './ui/kbd'

/**
 * The keys that submit what a footer belongs to, at the end of the room
 * between the controls at its start and the buttons at its end. Where that
 * room is less than they take, they wrap to a line under it, out of sight,
 * and leave all of it to the controls and the buttons.
 */
export function SubmitHint() {
  return (
    <div className="flex h-5 flex-1 flex-wrap justify-end overflow-hidden" aria-hidden>
      {/* The first of a line stays on it, however little room there is. */}
      <span className="h-5" />
      <KbdGroup className="mr-1.5">
        <Kbd>{MODIFIER_KEYS.mod}</Kbd>
        <Kbd>↵</Kbd>
      </KbdGroup>
    </div>
  )
}
