import { isStructuredAgentSessionHostCommand } from '../../../../../../shared/agent-session/view/structured-agent-session-composer'
import type { AgentType } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'

export function nativeChatHostCommand(
  text: string,
  transport: NativeChatStructuredComposerTransport,
  agent: AgentType
) {
  return isStructuredAgentSessionHostCommand(
    text,
    transport.threadGoal !== undefined,
    agent,
    transport.optionSnapshot,
    transport.mcpPanel !== undefined
  )
}
