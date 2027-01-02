import { useMemo } from 'react'
import { api } from '../../lib/api'
import { codeBlock, type CodeBlock as Block } from '../../lib/code-blocks'
import { useOnCard } from './card'
import { Command, CommandButtons } from './command'
import { frame, Program, WRITTEN_HEIGHT } from './code-program'
import { MermaidBlock } from './mermaid-block'

/** Commands, which can be written in a terminal. */
function Commands({ text, language }: Extract<Block, { kind: 'command' }>) {
  const onCard = useOnCard()
  return (
    <div className={frame(onCard)} data-command={text} data-testid="chat-code-block">
      <Command text={text} language={language} highest={onCard ? undefined : WRITTEN_HEIGHT}>
        <CommandButtons text={text} />
      </Command>
    </div>
  )
}

/** Code on lines of its own, by what it `says` it is in, if anything. */
export function CodeBlock({
  says,
  code,
  writing,
}: {
  says: string
  code: string
  /** Whether the agent goes on to write it. */
  writing: boolean
}) {
  const block = useMemo(() => codeBlock(says, code, api.platform === 'win32'), [says, code])
  if (block.kind === 'command') return <Commands {...block} />
  if (block.kind === 'mermaid') return <MermaidBlock text={block.text} writing={writing} />
  return <Program block={block} writing={writing} />
}
