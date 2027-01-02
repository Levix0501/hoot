import { describe, expect, it } from 'vitest'
import { codeBlock } from './code-blocks'

const text = (code: string) => ({ kind: 'code', text: code, language: null, file: null })
const command = (code: string) => ({ kind: 'command', text: code, language: 'sh' })

describe('codeBlock', () => {
  it('has code in the language it says, without the end of its last line', () => {
    expect(codeBlock('ts', 'const a = 1\n', false)).toEqual({
      kind: 'code',
      text: 'const a = 1',
      language: 'ts',
      file: null,
    })
    expect(codeBlock('c++', 'int a;\n', false)).toMatchObject({ language: 'c++', file: null })
  })

  it('takes a path for the file whose code it is', () => {
    expect(codeBlock('src/app.ts', 'a\n', false)).toMatchObject({ file: 'src/app.ts' })
    expect(codeBlock('src/app.ts:12', 'a\n', false)).toMatchObject({ file: 'src/app.ts' })
  })

  it('has a text where it says no language', () => {
    expect(codeBlock('', 'src\n└── app.ts\n', false)).toEqual(text('src\n└── app.ts'))
    expect(codeBlock('Text', 'a\n', false)).toEqual(text('a'))
  })

  it('has commands in the language of a shell, without the prompt before each', () => {
    expect(codeBlock('bash', '# all\nnpm test\nnpm run build\n', false)).toEqual(
      command('# all\nnpm test\nnpm run build'),
    )
    expect(codeBlock('sh', '$ npm test \\\n  --run\n$ npm run build\n', false)).toEqual(
      command('npm test \\\n  --run\nnpm run build'),
    )
    expect(codeBlock('console', '$ npm test\n', false)).toEqual(command('npm test'))
  })

  it('has no command in what a terminal shows, nor in a script', () => {
    const shown = '$ node -v\nv24.15.0'
    expect(codeBlock('bash', `${shown}\n`, false)).toEqual(text(shown))
    expect(codeBlock('console', 'v24.15.0\n', false)).toEqual(text('v24.15.0'))
    expect(codeBlock('bash', '#!/bin/bash\nnpm test\n', false)).toMatchObject({
      kind: 'code',
      language: 'bash',
    })
    expect(codeBlock('bash', '', false)).toMatchObject({ kind: 'code', text: '' })
  })

  it('takes Mermaid fences as diagrams, without the end of their last line', () => {
    expect(codeBlock('mermaid', 'flowchart LR\n  A --> B\n', false)).toEqual({
      kind: 'mermaid',
      text: 'flowchart LR\n  A --> B',
    })
    expect(codeBlock('Mermaid', 'pie\n  "Dogs": 3\n\n', false)).toEqual({
      kind: 'mermaid',
      text: 'pie\n  "Dogs": 3',
    })
  })

  it('has commands for PowerShell where that is the shell', () => {
    expect(codeBlock('powershell', 'Get-Item a\n', true)).toEqual({
      kind: 'command',
      text: 'Get-Item a',
      language: 'ps1',
    })
    expect(codeBlock('powershell', 'Get-Item a\n', false)).toMatchObject({
      kind: 'code',
      language: 'powershell',
    })
  })
})
