import { describe, expect, it } from 'vitest'
import { keptHosts, MAX_HOSTS, readComputers } from '../src/state/paired'

const ID = 'ab'.repeat(32)

describe('readComputers', () => {
  it('reads computers with all of their addresses, and their relays', () => {
    const computer = { id: ID, name: 'Mac mini', hosts: ['192.168.1.20', '100.101.102.103'] }
    const computers = [
      { ...computer, port: 4668, relay: { host: 'relay.example.com', port: 4678 } },
      { ...computer, port: 4668, relay: null },
    ]
    expect(readComputers(JSON.stringify(computers))).toEqual(computers)
  })

  it('reads a computer as an earlier app kept it, with the address it was paired at, or without a relay', () => {
    const kept = [
      { id: ID, name: 'Mac mini', host: '192.168.1.20', port: 4668 },
      { id: ID, name: 'Mac mini', hosts: ['192.168.1.20'], port: 4668 },
    ]
    const computer = { id: ID, name: 'Mac mini', hosts: ['192.168.1.20'], port: 4668, relay: null }
    expect(readComputers(JSON.stringify(kept))).toEqual([computer, computer])
  })

  it('passes over what it cannot read', () => {
    const computers = [
      { id: ID, name: 'Mac mini', hosts: [], port: 4668 },
      { id: 'not an id', name: 'Mac mini', hosts: ['192.168.1.20'], port: 4668 },
      { id: ID, name: 'Mac mini', hosts: ['192.168.1.20'], port: 0 },
      'Mac mini',
      { id: ID, name: 'Mac mini', hosts: ['192.168.1.20'], port: 4668 },
    ]
    expect(readComputers(JSON.stringify(computers))).toHaveLength(1)
    expect(readComputers('{')).toEqual([])
    expect(readComputers('{}')).toEqual([])
  })
})

describe('keptHosts', () => {
  it('keeps the address it was reached at, those it told, and names typed before', () => {
    expect(
      keptHosts(
        ['192.168.0.5', 'mac-mini.local', 'fd00::5'],
        ['192.168.1.20', '100.101.102.103'],
        '192.168.1.20',
      ),
    ).toEqual(['192.168.1.20', '100.101.102.103', 'mac-mini.local'])
  })

  it('keeps an address it was reached at that it did not tell, as one typed', () => {
    expect(keptHosts(['fd00::5'], ['192.168.1.20'], 'fd00::5')).toEqual(['fd00::5', '192.168.1.20'])
  })

  it('keeps those it told, and names typed before, when it was reached through its relay', () => {
    expect(keptHosts(['192.168.0.5', 'mac-mini.local'], ['10.1.2.3'], null)).toEqual([
      '10.1.2.3',
      'mac-mini.local',
    ])
    // A computer without an address other computers reach it at tells none.
    expect(keptHosts(['192.168.0.5'], [], null)).toEqual(['192.168.0.5'])
  })

  it('keeps so many', () => {
    const told = Array.from({ length: MAX_HOSTS + 4 }, (_, index) => `10.0.0.${index}`)
    expect(keptHosts([], told, '10.0.0.0')).toHaveLength(MAX_HOSTS)
  })
})
