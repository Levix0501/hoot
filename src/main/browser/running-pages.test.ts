import net, { type AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import {
  parseLsof,
  parseProcesses,
  runningPages,
  serverCommand,
  shownCommand,
} from './running-pages'

describe('parseLsof', () => {
  it('gives the names it lists for each process', () => {
    const text = ['p501', 'f12', 'n127.0.0.1:5173', 'f13', 'n[::1]:5173', 'p612', 'n*:3000', '']
    expect([...parseLsof(text.join('\n'))]).toEqual([
      [501, ['127.0.0.1:5173', '[::1]:5173']],
      [612, ['*:3000']],
    ])
    expect(parseLsof('').size).toBe(0)
  })
})

describe('parseProcesses', () => {
  it('reads the processes ps lists', () => {
    const text = [
      '    1     0     1 /sbin/launchd',
      ' 8411   812  8411 node /x/vite.js --port 1 ',
      '',
    ]
    expect([...parseProcesses(text.join('\n'))]).toEqual([
      [1, { parent: 0, group: 1, command: '/sbin/launchd' }],
      [8411, { parent: 812, group: 8411, command: 'node /x/vite.js --port 1' }],
    ])
  })
})

describe('shownCommand', () => {
  it('writes a command as it is typed', () => {
    for (const [command, shown] of [
      ['node /usr/local/bin/pnpm dev', 'pnpm dev'],
      [
        '/opt/homebrew/bin/node /x/node_modules/.bin/../vite/bin/vite.js --port 3000',
        'vite --port 3000',
      ],
      ['node node_modules/vite/bin/vite.js', 'vite'],
      ['node server.mjs', 'node server.mjs'],
      ['/opt/homebrew/bin/node src/server.js 3000', 'node src/server.js 3000'],
      ['npm run dev', 'npm run dev'],
      ['bun run dev', 'bun run dev'],
      ['/usr/bin/python3 -m http.server 8000', 'python3 -m http.server 8000'],
      ['python3.12 manage.py runserver', 'python3.12 manage.py runserver'],
      ['node', 'node'],
      ['./target/debug/app serve', 'app serve'],
    ]) {
      expect(shownCommand(command!)).toBe(shown)
    }
  })
})

describe('serverCommand', () => {
  const processes = parseProcesses(
    [
      // An agent's shell, which runs the command it was given.
      '10 1 10 claude',
      '20 10 20 /bin/zsh -c eval "pnpm dev"',
      '21 20 20 node /usr/local/bin/pnpm dev',
      '22 21 20 sh -c vite --port 5173',
      '23 22 20 node /work/node_modules/.bin/vite --port 5173',
      // Typed into a shell: a process group of its own.
      '30 1 30 -zsh',
      '31 30 31 python3 -m http.server',
      '40 1 40 /Applications/Docker.app/Contents/MacOS/com.docker.backend services',
    ].join('\n'),
  )

  it('gives the outermost command of its process group, past the shells', () => {
    expect(serverCommand(23, processes)).toBe('pnpm dev')
    expect(serverCommand(21, processes)).toBe('pnpm dev')
    expect(serverCommand(31, processes)).toBe('python3 -m http.server')
  })

  it('gives none for a process not there, or for Docker', () => {
    expect(serverCommand(99, processes)).toBeNull()
    expect(serverCommand(40, processes)).toBeNull()
  })
})

const stop = (server: net.Server) =>
  new Promise<void>((resolve) => {
    server.close(() => resolve())
  })

describe('runningPages', () => {
  const servers: net.Server[] = []

  /** Starts a server, and gives the address of its page. */
  const serve = async () => {
    const server = net.createServer((socket) => socket.destroy())
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/`
  }
  afterEach(async () => {
    await Promise.all(servers.splice(0).map(stop))
  })

  it('gives the pages served now, in the order they were named', async () => {
    const first = await serve()
    const second = await serve()
    const gone = await serve()
    await stop(servers.pop()!)
    expect(await runningPages([second, gone, first], null)).toEqual([
      { url: second, command: null },
      { url: first, command: null },
    ])
    expect(await runningPages([], null)).toEqual([])
  })

  it.runIf(process.platform === 'darwin')(
    'leaves out on macOS those of a server that runs elsewhere',
    async () => {
      const url = await serve()
      const asked: string[] = []
      const running = (elsewhere: boolean) =>
        runningPages([url], async (directory) => {
          asked.push(directory)
          return elsewhere
        })
      expect(await running(false)).toEqual([{ url, command: expect.any(String) }])
      expect(asked).toEqual([process.cwd()])
      expect(await running(true)).toEqual([])
    },
  )
})
