import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { SendBody } from '../rpc-contract/structured-agent-session/structured-agent-session-message-params'
import { parseAgentSessionOperationTimestamp } from '../agent-session/lifecycle/operations/agent-session-host-authority'

export const BOTS_SESSION_START_MESSAGE_RUNTIME_CAPABILITY = 'bots.session.start.message.v1'

export type BotSessionStartMessageOutcome = {
  sessionId: string
  messageOutcome: 'accepted' | 'refused' | 'unknown'
  reason?: string
}

export const BotSessionStartMessage = lazyZodSchema(() =>
  z.object({ clientMessageId: z.string().min(1).max(128), body: SendBody }).strict()
)

export const BotSessionStartMessageIdentity = lazyZodSchema(() =>
  z
    .object({
      sessionId: z.string().min(1).max(128),
      clientOperationId: z
        .string()
        .min(1)
        .max(128)
        .refine((id) => parseAgentSessionOperationTimestamp(id) !== null)
    })
    .strict()
)

export type BotSessionStartMessageParams = {
  message: z.infer<typeof BotSessionStartMessage>
  messageStart: z.infer<typeof BotSessionStartMessageIdentity>
}

export const BotSessionStartAttachmentOwnerSchema = lazyZodSchema(() =>
  z
    .object({
      botId: z.string().min(1).max(128),
      clientMessageId: z.string().min(1).max(128),
      messageStart: BotSessionStartMessageIdentity
    })
    .strict()
)
export type BotSessionStartAttachmentOwner = z.infer<typeof BotSessionStartAttachmentOwnerSchema>

export function botSessionStartAttachmentOwnerMatchesSession(
  owner: BotSessionStartAttachmentOwner,
  sessionId: string
): boolean {
  return owner.messageStart.sessionId === sessionId
}
