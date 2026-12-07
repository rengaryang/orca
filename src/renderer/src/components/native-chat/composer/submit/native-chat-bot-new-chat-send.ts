import { isBotAgent, type Bot } from '../../../../../../shared/bot-types'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'
import { structuredAgentSessionSendBody } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { createNonSecureContextUuid } from '../../../../../../shared/identifiers/non-secure-context-uuid'
import {
  resolveWorkspaceAction,
  startWorkspaceAgentSession
} from '@/components/bots/workspace-agent-target'
import { openBotChatTab } from '@/components/bots/bot-session-open'
import { activateAiVaultStructuredSession } from '@/lib/agent-session/open/activate-ai-vault-structured-session'

export function nativeChatBotOffersNewChatSend(
  bot: Bot | null | undefined,
  agent: string,
  isWorking: boolean
): boolean {
  return bot != null && isBotAgent(agent) && isWorking
}

export function nativeChatBotNewChatSend(
  bot: Bot,
  workspaceId: string | undefined,
  agent: Bot['agent'],
  onPending: (pending: boolean) => void
): NonNullable<NativeChatStructuredComposerTransport['sendNewChat']> {
  let pending = false
  return (text, attachments, request) => {
    if (pending) {
      return false
    }
    pending = true
    onPending(true)
    return (async () => {
      try {
        const resolved = resolveWorkspaceAction(bot, workspaceId)
        const input = {
          text,
          attachments: attachments.map(({ path }) => ({ path, previewUri: path }))
        }
        const prepared = request?.prepareAttachments
          ? await request.prepareAttachments(input, () => true)
          : input
        const sessionId = await startWorkspaceAgentSession(
          resolved.agent,
          {
            agent,
            message: {
              clientMessageId: createNonSecureContextUuid(),
              body: structuredAgentSessionSendBody(
                prepared.text,
                prepared.attachments ?? [],
                request?.skills
              )
            }
          },
          resolved.workspaceId
        )
        // A tab-open failure must not return an admitted message to the composer for a duplicate send.
        try {
          await (resolved.isOwnWorkspace
            ? openBotChatTab(resolved.agent, sessionId)
            : activateAiVaultStructuredSession(
                { structuredSession: { workspaceId: resolved.workspaceId, sessionId } },
                undefined,
                resolved.activationTarget
              ))
        } catch (error) {
          console.error('[native-chat] new bot chat could not open:', error)
        }
        return true
      } finally {
        pending = false
        onPending(false)
      }
    })()
  }
}
