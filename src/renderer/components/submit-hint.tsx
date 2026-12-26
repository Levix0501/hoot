import { MODIFIER_KEYS } from '../lib/shortcuts'
import { Kbd, KbdGroup } from './ui/kbd'

/** The keys that submit. */
export function SubmitKeys({ className }: { className?: string }) {
  return (
    <KbdGroup className={className} aria-hidden>
      <Kbd>{MODIFIER_KEYS.mod}</Kbd>
      <Kbd>↵</Kbd>
    </KbdGroup>
  )
}
