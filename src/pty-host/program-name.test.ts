import { describe, expect, it } from 'vitest'
import { programName } from './program-name'

describe('programName', () => {
  it('takes the last part of a path, or what comes before the first space, as VS Code does', () => {
    expect(programName('fish', 'darwin')).toBe('fish')
    expect(programName('/usr/local/bin/fish', 'darwin')).toBe('fish')
    expect(programName('/usr/bin/zsh', 'linux')).toBe('zsh')
    expect(programName('node server.js', 'linux')).toBe('node')
  })

  it('takes the name of the file without its folder and extension on Windows', () => {
    expect(programName('C:\\Program Files\\PowerShell\\7\\pwsh.exe', 'win32')).toBe('pwsh')
    expect(
      programName('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe', 'win32'),
    ).toBe('powershell')
    expect(programName('cmd.exe', 'win32')).toBe('cmd')
  })
})
