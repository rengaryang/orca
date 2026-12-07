import { randomUUID } from 'node:crypto'
import { BotSessionStart } from '../../../shared/rpc-contract/bots-params'
import { newSharedBotChatId, SHARED_BOT_HOST_ERRORS } from '../../../shared/bots/shared-bot-hosts'
import { structuredAgentSessionMessageSendMutation } from '../../../shared/agent-session/requests/structured-agent-session-send-mutation'
import type { RuntimeRpcResponse } from '../../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import type { SharedBotHostEntry, SharedBotHostStore } from './shared-bot-host-store'
import { sharedBotHeldChatId } from './shared-bot-pairing'
import { sharedBotOffline } from './shared-bot-host-answers'

export async function startHeldBotSession(
  params: unknown,
  hold: (params: unknown) => Promise<RuntimeRpcResponse<unknown> | null>,
  offline: () => RuntimeRpcResponse<unknown>,
  runtimeId: string
): Promise<RuntimeRpcResponse<unknown>> {
  const start = BotSessionStart.safeParse(params).data
  if (!start || start.newChatId) {
    return offline()
  }
  const sessionId = newSharedBotChatId(randomUUID())
  if (start.message) {
    // The held-message protocol has no skill references; never silently drop them.
    if (start.message.body.skills?.length) {
      return offline()
    }
    const held = await hold(
      structuredAgentSessionMessageSendMutation({
        sessionId,
        clientOperationId: start.message.clientMessageId,
        expectedRuntimeFence: null,
        body: start.message.body
      })
    )
    if (!held || held.ok) {
      return offline()
    }
    if (held.error.code !== SHARED_BOT_HOST_ERRORS.held) {
      return { ...held, id: 'bots.session.start' }
    }
  }
  return {
    id: 'bots.session.start',
    ok: true,
    result: { sessionId },
    _meta: { runtimeId }
  }
}

export async function startHeldBotSessionOnce(
  starts: Map<string, Promise<RuntimeRpcResponse<unknown>>>,
  store: SharedBotHostStore,
  entry: SharedBotHostEntry,
  params: unknown,
  hold: (params: unknown) => Promise<RuntimeRpcResponse<unknown> | null>
): Promise<RuntimeRpcResponse<unknown>> {
  const messageId = BotSessionStart.safeParse(params).data?.message?.clientMessageId
  const key = messageId ? `${entry.shareId}:${messageId}` : undefined
  const running = key ? starts.get(key) : undefined
  if (running) {
    return await running
  }
  const existing = messageId
    ? store.get(entry.shareId)?.held.find((held) => held.clientMessageId === messageId)
    : undefined
  if (existing) {
    await store.putDurably(store.get(entry.shareId) ?? entry)
    return {
      id: 'bots.session.start',
      ok: true,
      result: { sessionId: sharedBotHeldChatId(existing) },
      _meta: { runtimeId: entry.environmentId }
    }
  }
  const started = startHeldBotSession(
    params,
    hold,
    () => sharedBotOffline(entry, 'bots.session.start'),
    entry.environmentId
  )
  if (key) {
    starts.set(key, started)
  }
  try {
    return await started
  } finally {
    if (key) {
      starts.delete(key)
    }
  }
}
