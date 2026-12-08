import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { parseAgentSessionOperationTimestamp } from '../../../../../shared/agent-session/lifecycle/operations/agent-session-host-authority'
import * as z from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'

export type NativeChatPendingNewChatSend = {
  sessionId: string
  clientOperationId: string
  clientMessageId: string
  target: RuntimeClientTarget
  botId: string
  workspaceId: string
  heldDraftScope: string
  fingerprint: string
  state: 'pending' | 'unknown'
}

const PendingNewChatSendSchema = lazyZodSchema(() => {
  const reference = z.string().min(1).max(512)
  return z.object({
    sessionId: reference,
    clientOperationId: reference.refine((id) => parseAgentSessionOperationTimestamp(id) !== null),
    clientMessageId: reference,
    botId: reference,
    workspaceId: reference,
    heldDraftScope: reference,
    fingerprint: z.string().regex(/^[0-9a-f]{64}$/),
    state: z.enum(['pending', 'unknown']),
    target: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('local') }),
      z.object({ kind: z.literal('environment'), environmentId: z.string().min(1) })
    ])
  })
})

export function parseNativeChatPendingNewChatSend(
  value: unknown
): NativeChatPendingNewChatSend | null {
  const parsed = PendingNewChatSendSchema.safeParse(value)
  return parsed.success ? parsed.data : null
}
