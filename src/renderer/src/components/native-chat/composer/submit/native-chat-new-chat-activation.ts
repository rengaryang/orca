import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { refreshBotHost } from '@/lib/bot-catalog'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export async function activateNativeChatAcceptedNewChat(
  scope: {
    workspaceId: string
    target: RuntimeClientTarget | null
    catalogHostId?: ExecutionHostId
  },
  admittedSessionId: string
): Promise<boolean> {
  if (!scope.target) {
    return false
  }
  if (scope.catalogHostId) {
    await refreshBotHost(scope.catalogHostId)
  }
  return activateAiVaultStructuredSession(
    { structuredSession: { workspaceId: scope.workspaceId, sessionId: admittedSessionId } },
    undefined,
    scope.target
  )
}
