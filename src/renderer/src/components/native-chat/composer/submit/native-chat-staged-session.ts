import type { BotSessionStartAttachmentOwner } from '../../../../../../shared/bots/bot-session-start-message'
export type NativeChatStagedSession = {
  sessionId: string
  runtimeEnvironmentId: string | null
  worktreeId?: string
  botMessageOwner?: BotSessionStartAttachmentOwner
}
