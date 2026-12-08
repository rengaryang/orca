import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { BotSessionStartAttachmentOwnerSchema } from '../../../shared/bots/bot-session-start-message'

const Text = lazyZodSchema(() => z.string().min(1))

export const SharedBotHeldMessage = lazyZodSchema(() =>
  z.looseObject({
    clientMessageId: Text,
    chat: z.union([z.looseObject({ sessionId: Text }), z.looseObject({ newChatId: Text })]),
    startedAs: Text.optional(),
    text: z.string().default(''),
    attachments: z.array(z.looseObject({ name: Text, contentBase64: z.string() })).optional(),
    sentAt: z.number().int().nonnegative()
  })
)
export type SharedBotHeldMessage = z.infer<typeof SharedBotHeldMessage>

export const SharedBotFirstMessageStart = lazyZodSchema(() =>
  z.looseObject({
    clientMessageId: Text,
    sessionId: Text,
    requestedSessionId: Text,
    clientOperationId: Text,
    payloadFingerprint: Text,
    outcome: z.enum(['accepted', 'refused', 'unknown']),
    reason: z.string().optional(),
    held: SharedBotHeldMessage.optional()
  })
)
export type SharedBotFirstMessageStart = z.infer<typeof SharedBotFirstMessageStart>

export const SharedBotFirstMessageUpload = lazyZodSchema(() =>
  z.looseObject({
    uploadId: z.string().uuid(),
    owner: BotSessionStartAttachmentOwnerSchema,
    name: Text,
    byteLength: z.number().int().nonnegative(),
    contentBase64: z.string(),
    path: Text.optional()
  })
)
export type SharedBotFirstMessageUpload = z.infer<typeof SharedBotFirstMessageUpload>
