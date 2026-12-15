import type { LinkState } from '../remote/computer-link'
import type { PairError } from '../state/hoot'

/** Why pairing failed, as the desktop's Add Computer dialog says it. */
export function pairErrorText(error: PairError, address: string): string {
  switch (error) {
    case 'invalid-address':
      return 'Not an address.'
    case 'unreachable':
      return `Couldn’t reach ${address}.`
    case 'local-network':
      return 'Hoot needs Local Network access.'
    case 'not-sharing':
      return `Hoot isn’t sharing at ${address}.`
    case 'not-hoot':
    case 'wrong-computer':
      return `Something other than Hoot answered at ${address}.`
    case 'update-here':
      return 'The computer runs a newer Hoot. Update this app first.'
    case 'update-there':
      return 'The computer runs an older Hoot. Update it first.'
    case 'wrong-code':
      return 'Wrong code.'
    case 'expired':
      return 'This code has expired.'
    case 'locked':
      return 'Too many wrong codes.'
  }
}

/** How a computer's connection is going, unless it is connected, as the desktop's sidebar says it. */
export const LINK_TEXT: Record<Exclude<LinkState, 'connected'>, string> = {
  connecting: 'Connecting',
  offline: 'Offline',
  unpaired: 'Unpaired',
  'local-network': 'Needs Local Network access',
  'update-here': 'Update Hoot here',
  'update-there': 'Update Hoot there',
}
