import {
  structuredAgentLaunchSupport,
  type AgentLaunchRoutingInput
} from '@/lib/agent-session/launch/routing/agent-launch-routing'
import { STRUCTURED_AGENT_SESSION_REGISTERED_AGENTS_RUNTIME_CAPABILITY as CATALOG } from '../../../../../../shared/agent-session/capabilities/structured-agent-session-surface-capabilities'

import type { HostChatAnswer } from '../../../../../../shared/agent-launch/picker/agent-launch-picker-rows'
const PROVIDER_CONTRACT_UNVERIFIED: Record<string, true> = {
  doubao: true,
  trae: true,
  dbcode: true
}

export function hostChatAnswer(input: AgentLaunchRoutingInput): HostChatAnswer {
  const support = structuredAgentLaunchSupport(input)
  if (support.supported) {
    return 'yes'
  }
  switch (support.blocker) {
    case 'runtime-capability-unknown':
      return 'not-yet-known'
    case 'agent-without-structured-session':
      if (Object.hasOwn(PROVIDER_CONTRACT_UNVERIFIED, input.agent)) {
        return 'provider-contract'
      }
      return !input.hostStructuredAgents && input.hostCapabilities?.includes(CATALOG) !== false
        ? 'not-yet-known'
        : 'not-on-host'
    case 'remote-execution-host':
      return 'ssh'
    case 'project-runtime':
      return 'wsl'
    case 'runtime-capability':
    case 'client-capability':
      return 'no-chats'
    case 'custom-start-directory':
      return 'subfolder'
    case 'reused-terminal':
      return 'yes'
  }
}
