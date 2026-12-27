import type { Messages } from '../../../src/shared/i18n/messages'
import type { LinkState } from '../remote/computer-link'
import type { PairError } from '../state/hoot'

/** Why pairing failed, as the desktop's Add Computer dialog says it. */
export function pairErrorText(
  error: PairError,
  address: string,
  { computers: { problems }, phone }: Messages,
): string {
  switch (error) {
    case 'invalid-address':
      return problems.invalidAddress
    case 'invalid-link':
      return problems.invalidLink
    case 'unreachable':
      return problems.unreachable(address)
    case 'local-network':
      return problems.needsLocalNetwork
    case 'not-sharing':
      return problems.notSharing(address)
    case 'not-hoot':
    case 'wrong-computer':
      return problems.notHoot(address)
    case 'update-here':
      return phone.updateHere
    case 'update-there':
      return phone.updateThere
    case 'wrong-code':
      return problems.wrongCode
    case 'expired':
      return problems.expired
    case 'locked':
      return problems.locked
  }
}

/** How a computer's connection is going, unless it is connected, as the desktop's sidebar says it. */
export function linkText(
  link: Exclude<LinkState, 'connected'>,
  { computers, phone }: Messages,
): string {
  return link === 'local-network' ? phone.needsLocalNetwork : computers.states[link]
}
