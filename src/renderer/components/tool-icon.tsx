import { ComputerTerminal01Icon } from '@hugeicons/core-free-icons'
import type { ToolId } from '../../shared/tools'
import antigravityMark from '../assets/provider-icons/antigravity-color.svg'
import ClaudeCodeIcon from '../assets/brand-icons/claude-code.svg?react'
import CodexIcon from '../assets/brand-icons/codex.svg?react'
import OpenCodeOnDarkIcon from '../assets/brand-icons/opencode-on-dark.svg?react'
import OpenCodeOnLightIcon from '../assets/brand-icons/opencode-on-light.svg?react'
import PiIcon from '../assets/brand-icons/pi.svg?react'
import DeepSeekIcon from '../assets/provider-icons/deepseek-color.svg?react'
import XAIIcon from '../assets/provider-icons/xai.svg?react'
import { cn } from '../lib/utils'
import { Icon } from './icon'

export function ToolIcon({ toolId, className }: { toolId: ToolId; className?: string }) {
  const props = { className, 'data-tool-icon': toolId }
  switch (toolId) {
    case 'claude':
      // Claude Code's own mark in its own orange, without the title its file has, which
      // would show as a tooltip.
      return <ClaudeCodeIcon {...props} title="" aria-hidden />
    case 'codex':
      // The blossom is one color, which is the text's.
      return <CodexIcon {...props} aria-hidden />
    case 'opencode':
      // opencode's logo comes in two sets of grays, one for each kind of background.
      return (
        <>
          <OpenCodeOnLightIcon {...props} className={cn(className, 'dark:hidden')} aria-hidden />
          <OpenCodeOnDarkIcon
            {...props}
            className={cn(className, 'hidden dark:block')}
            aria-hidden
          />
        </>
      )
    case 'antigravity':
      // Antigravity's mark is drawn with a mask and blurs, by ids that its
      // copies on a page would share, so it is drawn as an image of its own.
      return <img {...props} src={antigravityMark} alt="" draggable={false} aria-hidden />
    case 'pi':
      // Pi's mark in its own colors, which show on either background.
      return <PiIcon {...props} aria-hidden />
    case 'deepseek':
      // DeepSeek's mark in its own blue, without its file's title, as Claude Code's.
      return <DeepSeekIcon {...props} title="" aria-hidden />
    case 'grok':
      // Grok's mark in the text's color, without its file's title, as DeepSeek's.
      return <XAIIcon {...props} title="" aria-hidden />
    case 'shell':
      return <Icon icon={ComputerTerminal01Icon} {...props} />
  }
}
