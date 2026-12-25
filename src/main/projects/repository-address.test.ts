import { describe, expect, it } from 'vitest'
import { parseRepositoryAddress } from './repository-address'

describe('parseRepositoryAddress', () => {
  it.each([
    // As Git takes them.
    ['https://github.com/owner/repo.git', 'https://github.com/owner/repo.git', 'repo'],
    ['https://example.com/team/sub/repo', 'https://example.com/team/sub/repo', 'repo'],
    ['ssh://git@example.com:2222/repo.git', 'ssh://git@example.com:2222/repo.git', 'repo'],
    ['git@github.com:owner/repo.git', 'git@github.com:owner/repo.git', 'repo'],
    ['work:repo.git', 'work:repo.git', 'repo'],
    ['file:///srv/git/repo.git', 'file:///srv/git/repo.git', 'repo'],
    // With spaces around, as pasted.
    ['  https://github.com/owner/repo \n', 'https://github.com/owner/repo', 'repo'],
    // Pages of a repository, as copied from a browser.
    ['https://github.com/owner/repo/', 'https://github.com/owner/repo', 'repo'],
    ['https://github.com/owner/repo/tree/main/src', 'https://github.com/owner/repo', 'repo'],
    ['https://github.com/owner/repo?tab=readme#start', 'https://github.com/owner/repo', 'repo'],
    ['https://gitlab.com/group/sub/repo/-/tree/main', 'https://gitlab.com/group/sub/repo', 'repo'],
    // Without what goes without saying.
    ['github.com/owner/repo', 'https://github.com/owner/repo', 'repo'],
    ['owner/repo', 'https://github.com/owner/repo', 'repo'],
    ['owner/repo.js', 'https://github.com/owner/repo.js', 'repo.js'],
    // Commands that clone.
    [
      'git clone --depth 1 https://github.com/owner/repo.git mine',
      'https://github.com/owner/repo.git',
      'repo',
    ],
    ['git clone git@github.com:owner/repo.git', 'git@github.com:owner/repo.git', 'repo'],
    ['gh repo clone owner/repo', 'https://github.com/owner/repo', 'repo'],
    // A name of other letters.
    [
      'https://example.com/%E9%A1%B9%E7%9B%AE.git',
      'https://example.com/%E9%A1%B9%E7%9B%AE.git',
      '项目',
    ],
  ])('reads %s', (text, url, name) => {
    expect(parseRepositoryAddress(text)).toEqual({ url, name })
  })

  it.each([
    [''],
    ['repo'],
    ['https://'],
    ['https://github.com'],
    // An owner's page.
    ['https://github.com/owner'],
    ['please clone owner/repo'],
    ['git clone'],
    ['git pull https://github.com/owner/repo'],
    // Nothing that a program Git runs could take for an option, or that runs one.
    ['ssh://-oProxyCommand=x/repo'],
    ['-oProxyCommand=x:repo'],
    ['--upload-pack=x'],
    ['ext::sh -c x'],
    ['ext::x'],
    // Folders of this computer.
    ['/Users/me/code/repo'],
    ['~/code/repo'],
    ['../repo'],
    ['C:\\code\\repo'],
    ['C:/code/repo'],
    // Names that are none.
    ['https://example.com/..'],
    ['https://example.com/.git'],
  ])('takes %s for no repository', (text) => {
    expect(parseRepositoryAddress(text)).toBeNull()
  })
})
