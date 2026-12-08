import { structuredAgentSessionSendBody } from '../../../../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { structuredAgentSessionPayloadFingerprint } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import { promptSkillRefs } from '../editor/native-chat-prompt-document'
import { readNativeChatComposerDraft } from '../../drafts/native-chat-composer-draft-store'
import { settleNativeChatNewChatDraft } from '../../drafts/native-chat-new-chat-held-draft'
import type { NativeChatPendingNewChatSend } from '../../drafts/native-chat-pending-new-chat-send'
import {
  queryWorkspaceAgentSessionMessage,
  startWorkspaceAgentSessionWithMessage,
  type ResolvedWorkspaceAction
} from '../../../bots/workspace-agent-target'

export async function recoverNativeChatNewChatSubmission(
  source: string,
  pending: NativeChatPendingNewChatSend,
  resolved: ResolvedWorkspaceAction,
  replay: boolean
) {
  const held = readNativeChatComposerDraft(pending.heldDraftScope)
  if (!held.text && held.images.length === 0) {
    return {
      sessionId: pending.sessionId,
      messageOutcome: 'unknown' as const,
      reason: 'The submitted draft is unavailable. Keep this pending reference and check the host.'
    }
  }
  const body = structuredAgentSessionSendBody(
    held.text,
    held.images.map((image) => ({ path: image.path, previewUri: image.path })),
    promptSkillRefs(held.document)
  )
  const params = {
    message: { clientMessageId: pending.clientMessageId, body },
    messageStart: { sessionId: pending.sessionId, clientOperationId: pending.clientOperationId }
  }
  if (
    structuredAgentSessionPayloadFingerprint({
      method: 'bots.session.start',
      sessionId: pending.sessionId,
      fields: { botId: pending.botId, message: params.message }
    }) !== pending.fingerprint
  ) {
    return {
      sessionId: pending.sessionId,
      messageOutcome: 'unknown' as const,
      reason: 'The held draft no longer matches this submission. Do not replay it.'
    }
  }
  const captured = {
    ...resolved,
    target: pending.target,
    agent: { ...resolved.agent, id: pending.botId },
    workspaceId: pending.workspaceId
  }
  const outcome = await (replay
    ? startWorkspaceAgentSessionWithMessage(captured, params)
    : queryWorkspaceAgentSessionMessage(captured, params))
  settleNativeChatNewChatDraft(source, pending, outcome.messageOutcome)
  return outcome
}
