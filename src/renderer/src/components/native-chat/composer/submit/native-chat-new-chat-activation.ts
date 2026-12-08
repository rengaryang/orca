import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'
import { refreshBotHost } from '@/lib/bot-catalog'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import type { BotChatTreeRead } from '../../../../../../shared/bots/bot-chat-tree'

export async function activateNativeChatAcceptedNewChat(
  scope: {
    workspaceId: string
    target: RuntimeClientTarget | null
    catalogHostId?: ExecutionHostId
    agent?: { id: string }
  },
  admittedSessionId: string
): Promise<boolean> {
  if (!scope.target) {
    return false
  }
  if (scope.catalogHostId) {
    await refreshBotHost(scope.catalogHostId)
  }
  if (scope.agent) {
    const tree = await callRuntimeRpc<BotChatTreeRead>(scope.target, 'bots.chatTree', {
      botId: scope.agent.id
    })
    if (!tree.chats.some((chat) => chat.chatId === admittedSessionId)) {
      throw new Error('The accepted chat is not yet listed by its Bot host. Open it from Chats.')
    }
  }
  return activateAiVaultStructuredSession(
    { structuredSession: { workspaceId: scope.workspaceId, sessionId: admittedSessionId } },
    undefined,
    scope.target
  )
}
