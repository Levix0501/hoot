import { View } from 'react-native'
import Svg, { G, Path } from 'react-native-svg'
import type { ToolId } from '../../../src/shared/tools'
import {
  ANTIGRAVITY,
  CLAUDE,
  CODEX,
  DEEPSEEK,
  OPENCODE_ON_DARK,
  OPENCODE_ON_LIGHT,
  PI,
  type Mark,
} from './brand-marks'
import { Icon } from './icon'
import { useColors } from './theme'

/**
 * The mark of a session's agent, as the desktop shows it; a Terminal
 * session's is a square terminal. Dimmed for a session that is closed.
 */
export function AgentIcon({
  toolId,
  size = 16,
  dim = false,
}: {
  toolId: ToolId
  size?: number
  dim?: boolean
}) {
  const colors = useColors()
  const marks: Record<Exclude<ToolId, 'shell'>, Mark> = {
    claude: CLAUDE,
    codex: CODEX,
    opencode: colors.scheme === 'dark' ? OPENCODE_ON_DARK : OPENCODE_ON_LIGHT,
    antigravity: ANTIGRAVITY,
    pi: PI,
    deepseek: DEEPSEEK,
  }
  if (toolId === 'shell') {
    return (
      <View style={dim && { opacity: 0.4 }}>
        <Icon name="square-terminal" size={size} color={colors.foreground} />
      </View>
    )
  }
  const mark = marks[toolId]
  return (
    <View style={dim && { opacity: 0.4 }}>
      <Svg width={size} height={size} viewBox={mark.viewBox}>
        <G transform={mark.translateX ? `translate(${mark.translateX}, 0)` : undefined}>
          {mark.paths.map(({ d, fill }) => (
            <Path key={d} d={d} fill={fill ?? colors.foreground} />
          ))}
        </G>
      </Svg>
    </View>
  )
}
